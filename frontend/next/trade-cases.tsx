import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api, ApiError, dateTime, queryClient, useSession } from './api'
import { accessKey, australianTime, titleCase } from './catalogue'
import { useTradeCommand } from './trade-domain'
import type { CaseDecision, TradeCase } from './trade-wire.generated'
import { Icon, Modal, PageIntro, Status } from './ui'

const queuePath = '/ops/trade-disputes'
const casePath = (id: string) => '/review/trade-cases/' + id

function CaseUnavailable() {
  return <section className="empty-panel narrow"><h1>Trade case unavailable</h1><p>Open a case assigned to you from the trade cases queue.</p><Link className="button" to="/review/trade-cases">Trade cases</Link></section>
}

export function TradeCases() {
  const session = useSession()
  const viewer = session.data?.viewer
  const command = useTradeCommand()
  const navigate = useNavigate()
  const identity = accessKey(viewer)
  const cases = useQuery({
    queryKey: ['trade-cases', identity], queryFn: ({ signal }) => api<TradeCase[]>(queuePath, { signal }),
    enabled: !!viewer?.staff, refetchInterval: 5000,
  })
  const escalations = useQuery({
    queryKey: ['trade-escalations', identity], queryFn: async ({ signal }) => {
      try { return await api<TradeCase[]>(queuePath + '/escalations', { signal }) }
      catch (failure) {
        if (failure instanceof ApiError && failure.status === 404) return null
        throw failure
      }
    },
    enabled: !!viewer?.staff, refetchInterval: 5000,
  })
  if (session.isPending) return <Status>Checking moderator access</Status>
  if (!viewer?.staff) return <section className="empty-panel narrow"><h1>Trade cases</h1><p>This workspace requires a trade-case grant.</p><Link className="button" to="/">Browse listings</Link></section>
  const queue = cases.isSuccess ? cases.data : []
  const leadQueue = escalations.isSuccess ? escalations.data : null

  async function assign(item: TradeCase) {
    const assigned = await command.run<TradeCase>(queuePath + '/' + item.id + '/assign', item.version, {})
    if (assigned) {
      void queryClient.invalidateQueries({ queryKey: ['trade-cases', identity] })
      void queryClient.invalidateQueries({ queryKey: ['trade-escalations', identity] })
      navigate(casePath(item.id))
    }
  }

  function entries(items: TradeCase[]) {
    return <ul className="offers-list">{items.map((item) => <li className="panel offer-card" key={item.id}>
      <div className="form-stack"><div className="tag-row"><h3>{titleCase(item.issue)} case</h3><span className="label-pill">{titleCase(item.state)}</span></div>
        {item.historical && <span className="subtle">Historical trade</span>}<p className="subtle">Opened {dateTime(item.openedAt)} · Review due {dateTime(item.reviewDueAt)}</p>
        <span className="subtle">Case {item.id}</span>
      </div>
      {item.assignedToMe ? <Link className="button" to={casePath(item.id)}>Open assigned case</Link>
        : !item.assigned && item.state === 'OPEN' ? <button className="button" disabled={command.pending || command.conflict} onClick={() => void assign(item)}>
          {command.pending ? 'Assigning…' : 'Assign trade case to me'}
        </button> : <p className="subtle">Assigned to another reviewer</p>}
    </li>)}</ul>
  }

  return <section className="narrow workspace-page">
    <Link className="back-link" to="/review"><Icon name="back" />Listing review</Link>
    <PageIntro title="Trade cases" description="Review the cases in your scope and assign a case before recording a decision." />
    {cases.isError && <Status tone="danger">The trade cases queue is unavailable to this account.</Status>}
    {cases.isPending && <Status>Loading trade cases</Status>}
    {cases.isSuccess && !queue.length && <div className="panel"><h2>No trade cases in view</h2></div>}
    {command.error && <Status tone="danger">{command.error}</Status>}
    {leadQueue && <section className="panel form-stack" aria-label="Lead escalations">
      <h2>Lead escalations</h2>
      <p className="subtle">Overdue cases in your lead scope. Claim an unassigned case to view evidence.</p>
      {leadQueue.length ? entries(leadQueue) : <p>No lead escalations in view.</p>}
    </section>}
    {queue.length > 0 && <section aria-label="Trade case queue"><h2>Trade case queue</h2>{entries(queue)}</section>}
  </section>
}

export function TradeCaseDetail() {
  const { id = '' } = useParams()
  const session = useSession()
  const identity = accessKey(session.data?.viewer)
  const [dialog, setDialog] = useState(false)
  const [feedback, setFeedback] = useState('')
  const current = useQuery({
    queryKey: ['trade-case', identity, id],
    queryFn: ({ signal }) => api<TradeCase>(queuePath + '/' + encodeURIComponent(id), { signal }),
    enabled: !!session.data?.viewer?.staff,
  })
  if (session.isPending) return <Status>Checking moderator access</Status>
  if (!session.data?.viewer?.staff) return <CaseUnavailable />
  if (current.isPending) return <Status>Loading assigned trade case</Status>
  if (!current.isSuccess || !current.data.assignedToMe) return <CaseUnavailable />
  const item = current.data
  return <section className="narrow workspace-page">
    <Link className="back-link" to="/review/trade-cases"><Icon name="back" />Trade cases</Link>
    <PageIntro title={titleCase(item.issue) + ' case'} description={'Case ' + item.id}><span className="label-pill">{titleCase(item.state)}</span></PageIntro>
    {feedback && <Status tone="success">{feedback}</Status>}
    <section className="panel form-stack">
      <h2>Case details</h2>
      <p>Opened {dateTime(item.openedAt)}. Review due {dateTime(item.reviewDueAt)}.</p>
      <p>Assigned to you.</p>
      {item.historical && <p>Historical case. Record findings without changing the trade.</p>}
      {item.outcome && <dl className="detail-attributes">
        <div><dt>Outcome</dt><dd>{titleCase(item.outcome)}</dd></div>
        {item.basis && <div><dt>Basis</dt><dd>{titleCase(item.basis)}</dd></div>}
        {item.reason && <div><dt>Reason</dt><dd>{item.reason}</dd></div>}
        {item.evidenceNote && <div><dt>Evidence note</dt><dd>{item.evidenceNote}</dd></div>}
      </dl>}
      {!item.outcome && item.state === 'OPEN' && <button className="button primary" type="button" onClick={() => setDialog(true)}>Record case decision</button>}
    </section>
    {dialog && <DecisionDialog item={item} close={() => setDialog(false)} onSave={(resolved) => {
      queryClient.setQueryData(['trade-case', identity, id], resolved)
      void queryClient.invalidateQueries({ queryKey: ['trade-cases', identity] })
      void queryClient.invalidateQueries({ queryKey: ['trade-escalations', identity] })
      setDialog(false)
      setFeedback('Case decision recorded.')
    }} />}
  </section>
}

const decisionOptions: [CaseDecision['outcome'], string][] = [
  ['RECORD_ONLY', 'Record findings'],
  ['RESUME', 'Resume reservation'],
  ['COMPLETE', 'Complete verified handoff'],
  ['CANCEL', 'Cancel and release item'],
]
const basisOptions: Record<CaseDecision['outcome'], [CaseDecision['basis'], string][]> = {
  RECORD_ONLY: [['DOCUMENTED_REVIEW', 'Documented review']],
  RESUME: [['DOCUMENTED_REVIEW', 'Documented review']],
  COMPLETE: [['VERIFIED_HANDOFF', 'Verified handoff']],
  CANCEL: [['VERIFIED_NON_HANDOFF', 'Verified non-handoff'], ['VERIFIED_RETURN', 'Verified return']],
}

function DecisionDialog({ item, close, onSave }: { item: TradeCase; close: () => void; onSave: (value: TradeCase) => void }) {
  const [outcome, setOutcome] = useState<CaseDecision['outcome']>('RECORD_ONLY')
  const [invalid, setInvalid] = useState('')
  const command = useTradeCommand()
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const newDeadline = outcome === 'RESUME' ? australianTime(String(form.get('newDeadline'))) : null
    if (outcome === 'RESUME' && (newDeadline === null || Date.parse(newDeadline) <= Date.now())) {
      setInvalid('Choose a future Melbourne deadline for the resumed trade.')
      return
    }
    setInvalid('')
    const body = {
      outcome,
      basis: form.get('basis') as CaseDecision['basis'],
      reason: String(form.get('reason')).trim(),
      evidenceNote: String(form.get('evidenceNote')).trim(),
      newDeadline,
    } satisfies CaseDecision
    const saved = await command.run<TradeCase>(queuePath + '/' + item.id + '/resolve', item.version, body)
    if (saved) onSave(saved)
  }
  return <Modal title="Record case decision" onClose={close}>
    <form className="form-stack" onSubmit={submit}>
      <label>Outcome<select value={outcome} onChange={(event) => setOutcome(event.target.value as CaseDecision['outcome'])}>
        {decisionOptions.filter(([candidate]) => !item.historical || candidate === 'RECORD_ONLY').map(([candidate, label]) => <option key={candidate} value={candidate}>{label}</option>)}
      </select></label>
      <label>Evidence basis<select key={outcome} name="basis">{basisOptions[outcome].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      {outcome === 'RESUME' && <label>New deadline (Melbourne)<input type="datetime-local" name="newDeadline" required /></label>}
      <label>Decision reason<textarea name="reason" required maxLength={500} rows={3} /></label>
      <label>Evidence note<textarea name="evidenceNote" required maxLength={2000} rows={3} /></label>
      {invalid && <Status tone="danger">{invalid}</Status>}
      {command.error && <Status tone={command.uncertain ? 'warning' : 'danger'}>{command.error}</Status>}
      <div className="button-row"><button className="button" type="button" onClick={close}>{command.conflict ? 'Close' : 'Back'}</button>
        {!command.conflict && <button className="button primary" disabled={command.pending}>{command.pending ? 'Saving decision…' : command.uncertain ? 'Retry same decision' : 'Confirm case decision'}</button>}
      </div>
    </form>
  </Modal>
}
