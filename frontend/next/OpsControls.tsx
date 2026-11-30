import { useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api, ApiError, currentSessionGeneration, dateTime, explain, queryClient, useSession } from './api'
import { accessKey, titleCase } from './catalogue'
import { Icon, Modal, Status } from './ui'
import type {
  CategoryCreate, CategoryEdit, ContainedCase, ControlReceipt, ManagedCategory, ManagedNotice,
  NoticeInput, NoticeState, OperationsControls, SessionEndInput,
} from './ops-controls-wire.generated'
import './OpsControls.css'

type Audience = { scope: 'public' | 'campus'; communityId?: string | null }
type Editor = { type: 'notice'; row?: ManagedNotice } | { type: 'category'; row?: ManagedCategory } | { type: 'sessions'; row: ContainedCase }
type Input = NoticeInput | CategoryCreate | CategoryEdit | SessionEndInput
type Submit = (route: string, body: Input, message: string, version?: number) => Promise<void>

function audienceQuery({ scope, communityId }: Audience) {
  const params = new URLSearchParams({ scope })
  if (scope === 'campus' && communityId) params.set('communityId', communityId)
  return params.toString()
}

export function OpsControls(props: Audience) {
  const session = useSession().data
  if (!session?.viewer?.staff || session.revalidating || (props.scope === 'campus' && !props.communityId)) return null
  return <Controls key={accessKey(session.viewer) + audienceQuery(props)} audience={props} identity={accessKey(session.viewer)} csrf={session.csrfToken} />
}

function Controls({ audience, identity, csrf }: { audience: Audience; identity: string; csrf: string }) {
  const [page, setPage] = useState(0)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [success, setSuccess] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const inFlight = useRef(false)
  const retry = useRef<{ terms: string; key: string } | null>(null)
  const params = audienceQuery(audience)
  const read = useQuery({ queryKey: ['ops-controls', identity, params, page], gcTime: 0,
    queryFn: ({ signal }) => api<OperationsControls>('/ops/controls?' + params + '&noticePage=' + page, { signal }) })

  function open(next: Editor) {
    setSuccess(''); setError(''); setUncertain(false); retry.current = null; setEditor(next)
  }

  const submit: Submit = async (route, body, message, version) => {
    if (inFlight.current) return
    const terms = JSON.stringify([route, body, version])
    if (uncertain && retry.current?.terms !== terms) {
      setError('Retry the original change or close the form and check the current record.')
      return
    }
    if (retry.current?.terms !== terms) retry.current = { terms, key: crypto.randomUUID() }
    const generation = currentSessionGeneration()
    inFlight.current = true
    setPending(true); setError('')
    try {
      const method = version !== undefined && !route.endsWith('/end-sessions') ? 'PATCH' : 'POST'
      await api<ControlReceipt>('/ops/controls/' + route + '?' + params, {
        method, csrf, revision: version, body, idempotencyKey: retry.current.key,
      })
      if (generation !== currentSessionGeneration()) return
      retry.current = null
      setUncertain(false); setEditor(null); setSuccess(message)
      if (route === 'notices') setPage(0)
      await Promise.all(['ops-controls', 'ops-audit', 'community-notices', 'catalog-options', 'want-board'].map(
        key => queryClient.invalidateQueries({ queryKey: [key] })))
    } catch (cause) {
      if (generation !== currentSessionGeneration()) return
      if (!(cause instanceof ApiError) || cause.status >= 500) {
        setUncertain(true)
        setError('The service did not confirm your change. Retry with the same details to check its receipt.')
      } else {
        retry.current = null
        setUncertain(false); setError(explain(cause))
        if ([403, 404, 409, 412].includes(cause.status)) void read.refetch()
      }
    } finally {
      inFlight.current = false
      if (generation === currentSessionGeneration()) setPending(false)
    }
  }

  if (read.isPending) return <Status>Loading content and access controls</Status>
  if (!read.isSuccess) return <div className="ops-panel"><Status tone="danger">{explain(read.error)}</Status>
    <button className="button" onClick={() => void read.refetch()}>Retry controls</button></div>
  const data = read.data
  const feedback = <>{error && <Status tone="danger">{error}</Status>}</>
  const close = () => { if (!inFlight.current) { setEditor(null); if (uncertain) void read.refetch() } }
  return <div className="ops-controls">
    {success && <Status tone="success">{success}</Status>}
    {data.canManageNotices && <section className="ops-panel"><header className="ops-section-head"><div>
      <h2>Community notices</h2><p>{audience.scope === 'campus' ? 'Publications reach active members of this campus.' : 'Publications appear in Explore and Nearby.'}</p></div>
      <button className="button" onClick={() => open({ type: 'notice' })}><Icon name="plus" />New notice</button></header>
      {!data.notices.length && <p>No notices on this page.</p>}
      <ul className="ops-control-rows">{data.notices.map(row => <li key={row.id}>
        <div><strong>{row.title}</strong><small>{titleCase(row.state)} · {dateTime(row.changedAt)}</small></div>
        <button className="button" aria-label={'Edit notice ' + row.title} onClick={() => open({ type: 'notice', row })}>Edit</button></li>)}</ul>
      {(data.moreNotices || page > 0) && <nav aria-label="Notice pages" className="button-row">
        <button className="button" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous notices</button><span>Page {page + 1}</span>
        <button className="button" disabled={!data.moreNotices} onClick={() => setPage(page + 1)}>Next notices</button></nav>}
    </section>}
    {data.canManageTaxonomy && <section className="ops-panel"><header className="ops-section-head"><div>
      <h2>Listing categories</h2><p>Display order is shared by discovery, Listing Studio and the Want Board.</p></div>
      <button className="button" onClick={() => open({ type: 'category' })}><Icon name="plus" />New category</button></header>
      <ol className="ops-control-rows">{data.categories.map(row => <li key={row.id}>
        <div><strong>{row.position}. {row.name}</strong><small>{row.active ? 'Active' : 'Retired'} · {row.code}</small></div>
        <button className="button" aria-label={'Edit category ' + row.name} onClick={() => open({ type: 'category', row })}>Edit</button></li>)}</ol>
    </section>}
    {data.canEndSessions && <section className="ops-panel"><header><h2>Account sessions</h2>
      <p>Current sessions may be ended once for an effective finding in a public case assigned to you.</p></header>
      {!data.cases.length && <p>No assigned case currently qualifies for a session reset.</p>}
      <ul className="ops-control-rows">{data.cases.map(row => <li key={row.id}><div>
        <Link to={'/review/trust-cases/' + row.id}>Case {row.id.slice(0, 8)}</Link><small>Decided {dateTime(row.decidedAt)}</small></div>
        {row.sessionsEnded ? <span>Sessions ended</span> : <button className="button" onClick={() => open({ type: 'sessions', row })}>End current sessions</button>}
      </li>)}</ul></section>}
    {editor?.type === 'notice' && data.canManageNotices && <Modal title={editor.row ? 'Edit notice' : 'New notice'} onClose={close}>
      <NoticeForm row={editor.row} submit={submit} pending={pending} feedback={feedback} /></Modal>}
    {editor?.type === 'category' && data.canManageTaxonomy && <Modal title={editor.row ? 'Edit category' : 'New category'} onClose={close}>
      <CategoryForm row={editor.row} submit={submit} pending={pending} feedback={feedback} size={data.categories.length} /></Modal>}
    {editor?.type === 'sessions' && data.canEndSessions && <Modal title="End current sessions" onClose={close}>
      <SessionForm row={editor.row} submit={submit} pending={pending} feedback={feedback} /></Modal>}
  </div>
}

type FormProps = { submit: Submit; pending: boolean; feedback: ReactNode }

function NoticeForm({ row, submit, pending, feedback }: FormProps & { row?: ManagedNotice }) {
  const [state, setState] = useState<NoticeState>(row?.state === 'WITHDRAWN' ? 'DRAFT' : row?.state ?? 'DRAFT')
  const verb = { DRAFT: 'Save draft', PUBLISHED: 'Publish notice', WITHDRAWN: 'Withdraw notice' }[state]
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const body: NoticeInput = { title: String(fields.get('title')), body: String(fields.get('body')), state }
    void submit(row ? 'notices/' + row.id : 'notices', body,
      { DRAFT: 'Notice saved as a draft.', PUBLISHED: 'Notice published.', WITHDRAWN: 'Notice withdrawn.' }[state], row?.version)
  }
  return <form className="form-stack" onSubmit={save}><label>Notice title<input name="title" required maxLength={96} defaultValue={row?.title} /></label>
    <label>Notice text<textarea name="body" rows={4} required maxLength={600} defaultValue={row?.body} /></label>
    <label>Publication status<select value={state} onChange={e => setState(e.target.value as NoticeState)}>
      {row?.state !== 'PUBLISHED' && <option value="DRAFT">Draft</option>}<option value="PUBLISHED">Published</option>
      {row?.state === 'PUBLISHED' && <option value="WITHDRAWN">Withdrawn</option>}</select></label>
    {state === 'WITHDRAWN' && <p>This removes the notice from discovery for its audience.</p>}
    {feedback}<button className="button primary" disabled={pending}>{pending ? 'Saving…' : verb}</button></form>
}

function CategoryForm({ row, size, submit, pending, feedback }: FormProps & { row?: ManagedCategory; size: number }) {
  const [active, setActive] = useState(row?.active ?? true)
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const name = String(fields.get('name'))
    if (row) void submit('categories/' + row.id, { name, position: Number(fields.get('position')), active },
      active ? 'Category updated.' : 'Category retired.', row.version)
    else void submit('categories', { code: String(fields.get('code')), name }, 'Category created.')
  }
  return <form className="form-stack" onSubmit={save}><label>Category name<input name="name" required maxLength={64} defaultValue={row?.name} /></label>
    {row ? <><label>Display position<input name="position" type="number" min={1} max={size} required defaultValue={row.position} /></label>
      <label>Status<select value={active ? 'active' : 'retired'} onChange={e => setActive(e.target.value === 'active')}>
        <option value="active">Active</option><option value="retired">Retired</option></select></label>
      {!active && <p>Existing records keep this category. New listings and requests must use an active category.</p>}</>
      : <label>Permanent category code<input name="code" required minLength={2} maxLength={40} pattern="[a-z][a-z\-]{1,39}" placeholder="e.g. art-supplies" /></label>}
    {feedback}<button className="button primary" disabled={pending}>{pending ? 'Saving…' : row ? active ? 'Save category' : 'Retire category' : 'Create category'}</button></form>
}

function SessionForm({ row, submit, pending, feedback }: FormProps & { row: ContainedCase }) {
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const reason = fields.get('reason')
    if (reason !== 'ACCOUNT_ACCESS_REVIEW' && reason !== 'CASE_SAFEGUARD') return
    void submit('cases/' + row.id + '/end-sessions', { confirmed: fields.has('confirmed'), reasonCode: reason },
      'Current sessions ended. The member can sign in again.', row.version)
  }
  return <form className="form-stack" onSubmit={save}><p>Case {row.id.slice(0, 8)}. This signs the subject out on all current devices.
    They can sign in again to access their account and appeal.</p><label>Purpose<select name="reason" defaultValue="" required>
      <option value="" disabled>Choose a purpose</option><option value="ACCOUNT_ACCESS_REVIEW">Account access review</option>
      <option value="CASE_SAFEGUARD">Case safeguard</option></select></label>
    <label className="ops-control-confirm"><input type="checkbox" name="confirmed" required />I reviewed this case and confirm the session reset.</label>
    {feedback}<button className="button primary" disabled={pending}>{pending ? 'Ending sessions…' : 'Confirm session reset'}</button></form>
}
