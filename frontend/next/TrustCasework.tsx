import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { api, ApiError, dateTime, explain, queryClient, useSession } from './api'
import { accessKey, titleCase } from './catalogue'
import { useTradeCommand } from './trade-domain'
import { PageIntro, SignInLink, Status } from './ui'
import type {
  ActivitySignal, EvidenceAttachment as Attachment, EvidenceOption as RecordOption, ReviewWindow,
  TrustCaseAck as Ack, TrustCaseDetail as CaseDetail, TrustCaseSummary as CaseSummary, VerifiedFeedback as Feedback,
} from './casework-wire.generated'
import './TrustCasework.css'

const labels: Record<string, string> = {
  SMOOTH: 'Smooth exchange', MIXED: 'Mixed experience', DIFFICULT: 'Difficult exchange',
  AS_DISCLOSED: 'As described', DISCREPANCY: 'Material discrepancy', NOT_ASSESSED: 'Description not assessed',
  MISSED_MEETUP: 'Missed agreed meetup', MISDESCRIPTION: 'Item description', REFUSAL: 'Agreement not honoured',
  REVIEW_CONTENT: 'Review content', CONFIRM: 'Confirm a finding', DISMISS: 'Dismiss the report',
  UPHOLD: 'Uphold the decision', CORRECT: 'Correct the finding', OVERTURN: 'Overturn the finding',
  REOPEN: 'Reopen for fresh evidence', REDACT: 'Redact review text', ROOM_EXCERPT: 'Room excerpt',
  RELEASED_REVIEW: 'Released review', TRADE_EVENT: 'Trade record', APPEALED: 'Under appeal',
  FULFILLMENT: 'Fulfilment', MEETUP: 'Meetup reliability',
}
const label = (code: string) => labels[code] ?? titleCase(code)
const refresh = () => queryClient.invalidateQueries({ queryKey: ['trust-casework'] })

function usePrivateRead<T>(path: string, enabled = true, poll = false) {
  const { data } = useSession()
  return useQuery({
    queryKey: ['trust-casework', accessKey(data?.viewer), path],
    queryFn: ({ signal }) => api<T>(path, { signal }),
    enabled: enabled && !!data?.viewer, refetchInterval: poll ? 5000 : false,
  })
}

function CommandError({ command }: { command: ReturnType<typeof useTradeCommand> }) {
  return command.error ? <Status tone="danger">{command.error}</Status> : null
}

function FeedbackItem({ heading, feedback }: { heading: string; feedback: Feedback }) {
  return <div className="trust-feedback"><h3>{heading}</h3><p>{label(feedback.experience)}
    {feedback.description !== 'NOT_ASSESSED' && ' · ' + label(feedback.description)}</p>
    {feedback.note && <blockquote>{feedback.note}</blockquote>}
  </div>
}

function ReviewEditor({ data, tradeId }: { data: ReviewWindow; tradeId: string }) {
  const command = useTradeCommand()
  const [experience, setExperience] = useState<string>(data.mine?.experience ?? '')
  const [description, setDescription] = useState<string>(data.mine?.description ?? 'NOT_ASSESSED')
  const [note, setNote] = useState(data.mine?.note ?? '')
  const [publicNote, setPublicNote] = useState(data.mine?.publicNote ?? false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    await command.run<Ack>('/trades/' + tradeId + '/reviews', data.version, {
      experience, description, note: data.canAddNote ? note.trim() || null : null,
      publicNote: data.canPublishNote && !!note.trim() && publicNote,
    })
    await refresh()
  }
  return <form className="form-stack" onSubmit={(event) => void submit(event)}>
    <label>How did the exchange go?<select required value={experience} onChange={(event) => setExperience(event.target.value)}>
      <option value="">Select your experience</option>{['SMOOTH', 'MIXED', 'DIFFICULT'].map((v) => <option value={v} key={v}>{label(v)}</option>)}
    </select></label>
    {data.authorRole === 'BUYER' && <label>Item description<select value={description} onChange={(event) => setDescription(event.target.value)}>
      {['NOT_ASSESSED', 'AS_DISCLOSED', 'DISCREPANCY'].map((v) => <option key={v} value={v}>{label(v)}</option>)}
    </select></label>}
    {data.canAddNote && <label>Optional review note<textarea rows={3} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} /></label>}
    {data.canPublishNote && <label className="trust-consent"><input type="checkbox" checked={publicNote} disabled={!note.trim()}
      onChange={(event) => setPublicNote(event.target.checked)} />Publish this note on the member’s public profile after release</label>}
    <p className="subtle">Both reviews open together when both people submit. A single review opens at the deadline. You can edit yours while it is sealed.</p>
    <CommandError command={command} />
    <button className="button primary" disabled={command.pending || command.conflict}>{command.pending ? 'Saving…' : data.mine ? 'Update sealed review' : 'Submit sealed review'}</button>
  </form>
}

function AttachmentPicker({ tradeId, value, change }: { tradeId: string; value: Attachment | null; change: (v: Attachment | null) => void }) {
  const options = usePrivateRead<RecordOption[]>('/trades/' + tradeId + '/trust-evidence-options')
  return <div className="form-stack">
    <label>Evidence from this trade<select value={value?.sourceId ?? ''} onChange={(event) => {
      const selected = options.data?.find((entry) => entry.sourceId === event.target.value)
      change(selected ? { kind: selected.kind, sourceId: selected.sourceId, consent: false } : null)
    }}><option value="">Choose a record (optional)</option>{options.data?.map((entry) =>
      <option key={entry.sourceId} value={entry.sourceId}>{label(entry.kind)} · {entry.label}</option>)}</select></label>
    {options.isError && <Status tone="danger">{explain(options.error)}</Status>}
    {value && <label className="trust-consent"><input required type="checkbox" checked={value.consent}
      onChange={(event) => change({ ...value, consent: event.target.checked })} />Share this excerpt with the assigned case reviewer</label>}
  </div>
}

function ReportForm({ tradeId, buyer }: { tradeId: string; buyer: boolean }) {
  const [issue, setIssue] = useState('')
  const [statement, setStatement] = useState('')
  const [attachment, setAttachment] = useState<Attachment | null>(null)
  const command = useTradeCommand()
  const navigate = useNavigate()
  async function submit(event: FormEvent) {
    event.preventDefault()
    const result = await command.run<Ack>('/reports', 0, { tradeId, issue, statement, attachment })
    if (result) { await refresh(); navigate('/trust/cases/' + result.id) }
  }
  return <form className="form-stack" onSubmit={(event) => void submit(event)}>
    <p>A moderator reviews your statement and the evidence you choose to share. A reputation finding requires corroboration and a recorded decision.</p>
    <label>Report reason<select required value={issue} onChange={(event) => setIssue(event.target.value)}>
      <option value="">Choose a reason</option>{['MISSED_MEETUP', ...(buyer ? ['MISDESCRIPTION'] : []), 'REFUSAL', 'REVIEW_CONTENT']
        .map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></label>
    <label>What happened?<textarea required minLength={8} maxLength={1000} rows={3} value={statement}
      onChange={(event) => setStatement(event.target.value)} /></label>
    <AttachmentPicker tradeId={tradeId} value={attachment} change={setAttachment} />
    <CommandError command={command} /><button disabled={command.pending || command.conflict} className="button">Send report</button>
  </form>
}

function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return <details className="trust-disclosure" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>{title}</summary>{open && <div className="trust-disclosure-body">{children}</div>}
  </details>
}

export function TrustTradePanel({ tradeId }: { tradeId: string }) {
  const { data: session } = useSession()
  const window = usePrivateRead<ReviewWindow>('/trades/' + tradeId + '/reviews', true, true)
  if (!session?.viewer) return null
  if (window.isPending) return <Status>Checking the review window</Status>
  if (!window.isSuccess) return <Status tone="danger">{explain(window.error)}</Status>
  const data = window.data
  return <section key={accessKey(session.viewer) + tradeId} className="panel form-stack trust-casework">
    <h2>Feedback and support</h2>
    {data.state === 'INELIGIBLE' ? <p>Verified reviews open after the seller records handoff and the buyer confirms receipt on a native trade.</p>
      : <>
        <p>{data.state === 'SEALED' ? 'Your review is sealed.' : data.state === 'CLOSED' ? 'The review window has closed.'
          : data.state === 'RELEASED' ? 'Verified feedback has been released.' : 'You can leave a verified review.'}
          {data.canWrite && ' Deadline ' + dateTime(data.deadline) + '.'}</p>
        {data.mine && <FeedbackItem heading="Your review" feedback={data.mine} />}
        {data.received && <FeedbackItem heading="Review you received" feedback={data.received} />}
        {data.canWrite && <Disclosure title={data.mine ? 'Edit your sealed review' : 'Write a verified review'}>
          <ReviewEditor key={data.version} tradeId={tradeId} data={data} /></Disclosure>}
      </>}
    <Disclosure title="Report a trade concern"><ReportForm tradeId={tradeId} buyer={data.authorRole === 'BUYER'} /></Disclosure>
  </section>
}

function CaseList({ rows, staff }: { rows: CaseSummary[]; staff: boolean }) {
  const command = useTradeCommand()
  const navigate = useNavigate()
  async function claim(row: CaseSummary) {
    const result = await command.run<Ack>('/ops/trust-cases/' + row.id + '/assign', row.version, {})
    await refresh()
    if (result) navigate('/review/trust-cases/' + row.id)
  }
  return <><CommandError command={command} /><ul className="trust-records">{rows.map((row) => <li key={row.id}>
    <div><strong>{label(row.issue)}</strong><p>Case {row.id.slice(0, 8)} · {label(row.state)} · {dateTime(row.openedAt)}</p></div>
    {row.canOpen && <Link className="button" to={(staff ? '/review/trust-cases/' : '/trust/cases/') + row.id}>Open case</Link>}
    {!row.canOpen && row.canAssign && <button type="button" className="button" disabled={command.pending || command.conflict}
      onClick={() => void claim(row)}>Take assignment</button>}
    {!row.canOpen && !row.canAssign && <span className="subtle">Assigned</span>}
  </li>)}</ul></>
}

export function TrustOwnCases() {
  const rows = usePrivateRead<CaseSummary[]>('/me/trust/cases')
  const { data } = useSession()
  if (!data?.viewer) return null
  return <section className="panel form-stack trust-casework"><h2>Your cases and appeals</h2>
    {rows.isPending ? <Status>Loading your cases</Status> : !rows.isSuccess ? <Status tone="danger">{explain(rows.error)}</Status>
      : rows.data.length ? <CaseList rows={rows.data} staff={false} /> : <p>No reports or case decisions to show.</p>}
  </section>
}

export function TrustCaseOperations() {
  const { data: session } = useSession()
  const rows = usePrivateRead<CaseSummary[]>('/ops/trust-cases', !!session?.viewer?.staff, true)
  return <section className="narrow workspace-page trust-casework">
    <PageIntro title="Trust casework" description="Take a scoped assignment to review submitted evidence. Appeals require a different reviewer." />
    {!session?.viewer?.staff ? <Status>Staff access is required.</Status> : rows.isPending ? <Status>Loading case queue</Status>
      : !rows.isSuccess ? <Status tone="danger">{explain(rows.error)}</Status> : !rows.data.length ? <p>No cases in your scope.</p>
      : <section className="panel"><CaseList rows={rows.data} staff /></section>}
    {session?.viewer?.staff && rows.isSuccess && <SignalTriage />}
  </section>
}

function SignalTriage() {
  const queue = usePrivateRead<ActivitySignal[]>('/ops/trust-signals', true, true)
  const command = useTradeCommand()
  if (queue.error instanceof ApiError && queue.error.status === 404) return null
  const items = new Map<string, { kinds: string[]; until: string }>()
  for (const signal of queue.data ?? []) {
    const item = items.get(signal.id) ?? { kinds: [], until: signal.reviewUntil }
    item.kinds.push(titleCase(signal.kind))
    items.set(signal.id, item)
  }
  async function review(id: string, disposition: string) {
    await command.run<Ack>('/ops/trust-signals/' + id + '/review', 1, { disposition })
    await refresh()
  }
  return <section className="panel form-stack"><h2>Activity requiring human review</h2>
    <p className="subtle">These private signals can have ordinary explanations. Reviewers record their assessment here.</p>
    <CommandError command={command} />
    {queue.isPending ? <Status>Loading activity</Status> : queue.isError ? <Status tone="danger">{explain(queue.error)}</Status>
      : items.size === 0 ? <p>No activity awaiting review in your scope.</p>
      : <ul className="trust-records">{Array.from(items, ([id, item]) => <li key={id}><div><strong>{item.kinds.join(' · ')}</strong>
        <p>Retained until {dateTime(item.until)}</p></div><div className="button-row">
          <button className="button" disabled={command.pending} onClick={() => void review(id, 'CLEARED')}>Clear signal</button>
          <button className="button" disabled={command.pending} onClick={() => void review(id, 'MONITOR')}>Record for monitoring</button>
        </div></li>)}</ul>}
  </section>
}

function CaseActions({ item }: { item: CaseDetail }) {
  const [reason, setReason] = useState('')
  const [outcome, setOutcome] = useState('')
  const [dimension, setDimension] = useState('')
  const [evidence, setEvidence] = useState('')
  const [attachment, setAttachment] = useState<Attachment | null>(null)
  const command = useTradeCommand()
  const { summary } = item
  async function submit(event: FormEvent) {
    event.preventDefault()
    const path = item.staff ? '/ops/cases/' + summary.id + '/decisions' : '/cases/' + summary.id + (item.canAppeal ? '/appeals' : '/evidence')
    const body = item.staff ? { outcome, reason, evidenceId: evidence, dimension: outcome === 'CORRECT' ? dimension : null }
      : item.canAppeal ? { reason, attachment } : attachment
    if (body) { await command.run<Ack>(path, summary.version, body); await refresh() }
  }
  if (item.staff && !item.outcomes.length || !item.staff && !item.canAppeal && !item.canAttach) return null
  return <form className="panel form-stack" onSubmit={(event) => void submit(event)}>
    <h2>{item.staff ? 'Record a decision' : item.canAppeal ? 'Request an independent appeal' : 'Add evidence'}</h2>
    {item.staff && <><label>Outcome<select required value={outcome} onChange={(event) => setOutcome(event.target.value)}>
      <option value="">Choose an outcome</option>{item.outcomes.map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></label>
      {outcome === 'CORRECT' && <label>Corrected primary dimension<select required value={dimension} onChange={(event) => setDimension(event.target.value)}>
        <option value="">Choose a dimension</option>{['FULFILLMENT', 'MEETUP', ...(item.subjectRole === 'SELLER' ? ['AS_DESCRIBED'] : [])]
          .map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></label>}
      <label>Evidence for this decision<select required value={evidence} onChange={(event) => setEvidence(event.target.value)}>
        <option value="">Choose an attached record</option>{item.evidence.filter((entry) => entry.excerpt).map((entry) =>
          <option key={entry.id} value={entry.id}>{label(entry.kind)} · {entry.excerpt?.slice(0, 95)}</option>)}</select></label></>}
    {(item.staff || item.canAppeal) && <label>{item.staff ? 'Reason shared with the members' : 'Why should the decision be reviewed?'}
      <textarea required minLength={8} maxLength={item.staff ? 500 : 1000} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} /></label>}
    {!item.staff && <AttachmentPicker tradeId={item.tradeId} value={attachment} change={setAttachment} />}
    <CommandError command={command} /><button className="button primary" disabled={command.pending || command.conflict || (!item.staff && !item.canAppeal && !attachment?.consent)}>
      {item.staff ? 'Record decision and notify member' : item.canAppeal ? 'Submit appeal' : 'Attach evidence'}
    </button>
  </form>
}

export function TrustCaseDetail() {
  const { id = '' } = useParams()
  const { data: session } = useSession()
  const location = useLocation()
  const staff = location.pathname.startsWith('/review/')
  const item = usePrivateRead<CaseDetail>((staff ? '/ops/trust-cases/' : '/cases/') + encodeURIComponent(id))
  const expires = item.data?.assignedUntil
  useEffect(() => {
    if (!expires) return
    const timer = window.setTimeout(() => { void refresh() }, Math.max(0, Date.parse(expires) - Date.now()) + 50)
    return () => window.clearTimeout(timer)
  }, [expires])
  if (!session?.viewer) return <section className="empty-panel narrow"><h1>Case details</h1><SignInLink destination={location.pathname} /></section>
  if (item.isPending) return <Status>Loading case details</Status>
  if (!item.isSuccess) return <section className="empty-panel narrow"><h1>Case unavailable</h1><Status tone="danger">{explain(item.error)}</Status></section>
  const data = item.data
  return <section key={accessKey(session.viewer) + id} className="narrow workspace-page trust-casework">
    {staff ? <Link className="back-link" to="/review/trust-cases">Trust case queue</Link> : <Link className="back-link" to={'/trades/' + data.tradeId}>Trade details</Link>}
    <PageIntro title={label(data.summary.issue) + ' case'} description={'Case ' + id.slice(0, 8) + ' · Opened ' + dateTime(data.summary.openedAt)}>
      <span className="label-pill">{label(data.summary.state)}</span></PageIntro>
    {data.staff && <p className="subtle">Your evidence access expires {dateTime(data.assignedUntil)}.</p>}
    {data.needsHumanReview && <Status tone="info">Private activity patterns have been flagged for human review.</Status>}
    {data.rulings.length > 0 && <section className="panel form-stack"><h2>Decision history</h2>
      <ol className="trust-timeline">{data.rulings.map((r) => <li key={r.id}><strong>{titleCase(r.outcome)}</strong><p>{r.reason}</p>
        <span>{dateTime(r.decidedAt)} · Rule {r.ruleVersion}</span></li>)}</ol></section>}
    <section className="panel form-stack"><h2>{staff ? 'Case evidence' : 'Your submitted evidence'}</h2>
      {data.evidence.length ? <ol className="trust-timeline">{data.evidence.map((e) => <li key={e.id}><strong>{label(e.kind)}</strong>
        <p>{e.excerpt ?? 'The evidence retention period has ended.'}</p><span>{dateTime(e.createdAt)}</span></li>)}</ol> : <p>No evidence submitted by you.</p>}
    </section>
    {staff && <Disclosure title="Evidence custody history"><ol className="trust-timeline">{data.custody.map((entry, i) =>
      <li key={i}>{titleCase(entry.action)} · {entry.purpose}<span>{dateTime(entry.occurredAt)}</span></li>)}</ol></Disclosure>}
    <CaseActions key={data.summary.version} item={data} />
  </section>
}
