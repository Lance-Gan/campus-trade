import { useCallback, useRef, useState, useSyncExternalStore } from 'react'
import type { FormEvent, ReactNode, RefObject } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { api, ApiError, dateTime, explain, queryClient, useSession } from './api'
import { accessKey, titleCase } from './catalogue'
import { useTradeCommand } from './trade-domain'
import { Icon, PageIntro, SignInLink, Status } from './ui'
import type {
  ActivitySignal, EvidenceAttachment as Attachment, EvidenceOption as RecordOption, ReviewWindow,
  TrustCaseAck as Ack, TrustCaseAssignmentAccess, TrustCaseDetail as CaseDetail, TrustCaseSummary as CaseSummary,
  VerifiedFeedback as Feedback,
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
  FULFILLMENT: 'Fulfilment', MEETUP: 'Meetup reliability', AS_DESCRIBED: 'Item as described',
}
const label = (code: string) => labels[code] ?? titleCase(code)
const refresh = () => queryClient.invalidateQueries({ queryKey: ['trust-casework'] })

function usePrivateRead<T>(path: string, enabled = true, poll = false) {
  const { data } = useSession()
  return useQuery({
    queryKey: ['trust-casework', accessKey(data?.viewer), path],
    queryFn: ({ signal }) => api<T>(path, { signal }),
    enabled: enabled && !!data?.viewer, refetchInterval: poll ? 5000 : false, gcTime: 0,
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
    <div><strong>{label(row.issue)}</strong><p>Case {row.id.slice(0, 8)} · {label(row.state)} · <time dateTime={row.openedAt}>{dateTime(row.openedAt)}</time></p></div>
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
  return <section className="trust-file-section form-stack trust-casework"><h2>Your cases and appeals</h2>
    {rows.isPending ? <Status>Loading your cases</Status> : rows.isError ? <>
      <Status tone="danger">{explain(rows.error)}</Status><button type="button" className="button" onClick={() => void rows.refetch()}>Retry cases</button>
    </> : rows.data.length ? <CaseList rows={rows.data} staff={false} /> : <p className="subtle">No reports or case decisions to show.</p>}
  </section>
}

export function TrustCaseOperations() {
  const { data: session } = useSession()
  const rows = usePrivateRead<CaseSummary[]>('/ops/trust-cases', !!session?.viewer?.staff, true)
  return <section className="workspace-page trust-casework trust-operations">
    <PageIntro title="Trust casework" description="Take a scoped assignment to review submitted evidence. Appeals require a different reviewer." />
    {!session?.viewer?.staff ? <Status>Staff access is required.</Status> : rows.isPending ? <Status>Loading case queue</Status>
      : rows.isError ? <><Status tone="danger">{explain(rows.error)}</Status><button type="button" className="button" onClick={() => void rows.refetch()}>Retry queue</button></>
        : <section className="trust-file-section form-stack"><h2>Case queue</h2>
          {rows.data.length > 0 ? <CaseList rows={rows.data} staff /> : <p className="subtle">No cases in your scope.</p>}</section>}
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
  return <section className="trust-file-section form-stack"><h2>Activity requiring human review</h2>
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

function actionHeading(item: CaseDetail) {
  if (item.staff) return item.outcomes.length ? 'Record a decision' : null
  if (item.canAppeal) return 'Request an independent appeal'
  return item.canAttach ? 'Add evidence' : null
}

function CaseActions({ item, heading, evidence, setEvidence, evidenceRef }: {
  item: CaseDetail; heading: string; evidence: string; setEvidence: (id: string) => void
  evidenceRef: RefObject<HTMLSelectElement | null>
}) {
  const [reason, setReason] = useState('')
  const [outcome, setOutcome] = useState('')
  const [dimension, setDimension] = useState('')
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
  return <form className="trust-file-section trust-action-form form-stack" id="case-action" aria-labelledby="case-action-heading"
    onSubmit={(event) => void submit(event)}>
    <h2 id="case-action-heading">{heading}</h2>
    {item.staff && <><label>Outcome<select required value={outcome} onChange={(event) => setOutcome(event.target.value)}>
      <option value="">Choose an outcome</option>{item.outcomes.map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></label>
      {outcome === 'CORRECT' && <label>Corrected primary dimension<select required value={dimension} onChange={(event) => setDimension(event.target.value)}>
        <option value="">Choose a dimension</option>{['FULFILLMENT', 'MEETUP', ...(item.subjectRole === 'SELLER' ? ['AS_DESCRIBED'] : [])]
          .map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></label>}
      <label>Evidence for this decision<select ref={evidenceRef} required value={evidence} onChange={(event) => setEvidence(event.target.value)}>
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

function CaseEvidence({ records, staff, onUseEvidence }: {
  records: CaseDetail['evidence']; staff: boolean; onUseEvidence?: (id: string) => void
}) {
  const [selected, setSelected] = useState('')
  const current = records.find(entry => entry.id === selected) ?? records[0]
  return <section className="trust-file-section form-stack" id="case-evidence">
    <header className="trust-file-title">
      <h2>{staff ? 'Case evidence' : 'Your submitted evidence'}</h2>
      {records.length > 1 && <span className="subtle">{records.length} records</span>}
    </header>
    {current ? <div className={records.length > 1 ? 'trust-evidence-browser' : ''}>
      {records.length > 1 && <ul className="trust-evidence-index" aria-label="Evidence records">{records.map(record =>
        <li key={record.id}><button type="button" aria-pressed={current.id === record.id} aria-controls="case-evidence-excerpt"
          onClick={() => setSelected(record.id)}>
          <strong>{label(record.kind)}</strong><time dateTime={record.createdAt}>{dateTime(record.createdAt)}</time>
        </button></li>
      )}</ul>}
      <article className="trust-excerpt" id="case-evidence-excerpt">
        <div aria-live="polite" aria-atomic="true">
          <h3>{label(current.kind)}</h3>
          <time dateTime={current.createdAt}>{dateTime(current.createdAt)}</time>
          <p>{current.excerpt ?? 'The evidence retention period has ended.'}</p>
        </div>
        {current.excerpt && onUseEvidence && <button type="button" className="button" onClick={() => onUseEvidence(current.id)}>
          Use in decision<Icon name="forward" />
        </button>}
      </article>
    </div> : <p className="subtle">{staff ? 'No evidence is available for this assignment.' : 'No evidence submitted by you.'}</p>}
  </section>
}

function CaseFile({ data, staff }: { data: CaseDetail; staff: boolean }) {
  const { summary } = data
  const [choice, setChoice] = useState<{ id: string; version: number }>()
  const evidenceRef = useRef<HTMLSelectElement>(null)
  const heading = actionHeading(data)
  const evidence = choice?.version === summary.version && data.evidence.some(entry => entry.excerpt && entry.id === choice.id) ? choice.id : ''
  function chooseEvidence(id: string) {
    setChoice({ id, version: summary.version })
  }

  return <section className="workspace-page trust-casework trust-file">
    {staff ? <Link className="back-link" to="/review/trust-cases"><Icon name="back" />Trust case queue</Link>
      : <Link className="back-link" to={'/trades/' + data.tradeId}><Icon name="back" />Trade details</Link>}
    <PageIntro title={label(summary.issue) + ' case'} description={'Case ' + summary.id.slice(0, 8) + ' · Opened ' + dateTime(summary.openedAt)}>
      <span className="label-pill">{label(summary.state)}</span>
    </PageIntro>
    {data.staff && <p className="subtle trust-assignment"><Icon name="lock" />Your evidence access expires {dateTime(data.assignedUntil)}.</p>}
    {data.needsHumanReview && <Status tone="info">Private activity patterns have been flagged for human review.</Status>}
    <nav className="trust-file-navigation" aria-label="In this case">
      <a href="#case-evidence">Evidence</a>
      {data.rulings.length > 0 && <a href="#case-decisions">Decision history</a>}
      {staff && <a href="#case-custody">Custody history</a>}
      {heading && <a href="#case-action">{heading}</a>}
    </nav>
    <div className="trust-file-content">
      <CaseEvidence records={data.evidence} staff={staff} onUseEvidence={data.staff && heading ? id => {
        chooseEvidence(id)
        evidenceRef.current?.focus()
      } : undefined} />
      {data.rulings.length > 0 && <section className="trust-file-section form-stack" id="case-decisions">
        <h2>Decision history</h2>
        <ol className="trust-timeline">{data.rulings.map(ruling => <li key={ruling.id}>
          <strong>{titleCase(ruling.outcome)}</strong><p>{ruling.reason}</p>
          <time dateTime={ruling.decidedAt}>{dateTime(ruling.decidedAt)} · Rule {ruling.ruleVersion}</time>
        </li>)}</ol>
      </section>}
      {staff && <div className="trust-file-section" id="case-custody"><Disclosure title="Evidence custody history">
        {data.custody.length ? <ol className="trust-timeline">{data.custody.map((entry, index) =>
          <li key={index}>{titleCase(entry.action)} · {entry.purpose}<time dateTime={entry.occurredAt}>{dateTime(entry.occurredAt)}</time></li>
        )}</ol> : <p className="subtle">No custody records are available for this assignment.</p>}
      </Disclosure></div>}
    </div>
    {heading && <CaseActions key={summary.version} item={data} heading={heading}
      evidence={evidence} setEvidence={chooseEvidence} evidenceRef={evidenceRef} />}
  </section>
}

const assignmentPollMs = 2_000
const assignmentFreshMs = 5_000

interface CheckedAssignment extends TrustCaseAssignmentAccess {
  hardDeadline: number
  freshThrough: number
}

async function readAssignment(path: string, signal: AbortSignal): Promise<CheckedAssignment> {
  const started = performance.now()
  const access = await api<TrustCaseAssignmentAccess>(path + '/access', {
    signal: AbortSignal.any([signal, AbortSignal.timeout(assignmentFreshMs)]),
  })
  const hardDeadline = Date.parse(access.assignedUntil)
  if (!Number.isFinite(hardDeadline) || !Number.isSafeInteger(access.version) || access.version < 1) {
    throw new Error('The case assignment could not be verified.')
  }
  return { ...access, hardDeadline, freshThrough: started + assignmentFreshMs }
}

function useCurrentAssignment(assignment: CheckedAssignment | undefined) {
  const hardDeadline = assignment?.hardDeadline ?? 0
  const freshThrough = assignment?.freshThrough ?? 0
  const subscribe = useCallback((changed: () => void) => {
    const delay = Math.min(hardDeadline - Date.now(), freshThrough - performance.now())
    if (delay <= 0) return () => {}
    const timer = window.setTimeout(changed, Math.ceil(delay))
    return () => window.clearTimeout(timer)
  }, [hardDeadline, freshThrough])
  return useSyncExternalStore(subscribe, () => Date.now() < hardDeadline && performance.now() < freshThrough)
}

function CaseUnavailable({ children, retry }: { children: ReactNode; retry?: () => void }) {
  return <section className="empty-panel narrow">
    <h1>Case unavailable</h1>
    <Status tone="danger">{children}</Status>
    {retry && <button type="button" className="button" onClick={retry}>Retry case access</button>}
  </section>
}

function AssignedCase({ path, id, identity, assignment }: {
  path: string; id: string; identity: string; assignment: CheckedAssignment
}) {
  // Version changes refresh audited content. Lease renewals check metadata alone.
  const item = useQuery({
    queryKey: ['assigned-trust-case', identity, id, assignment.version, assignment.assignedUntil],
    queryFn: ({ signal }) => api<CaseDetail>(path, { signal }), staleTime: Infinity, gcTime: 0,
  })
  if (item.isPending) return <Status>Loading case details</Status>
  if (item.isError) return <CaseUnavailable retry={() => void item.refetch()}>{explain(item.error)}</CaseUnavailable>
  const detail = item.data
  if (!detail.staff || detail.summary.id !== id.toLowerCase() || detail.summary.version !== assignment.version
      || detail.assignedUntil !== assignment.assignedUntil) return <Status>Checking the latest case assignment</Status>
  return <CaseFile data={detail} staff />
}

function StaffCaseDetail({ id, identity }: { id: string; identity: string }) {
  const path = '/ops/trust-cases/' + encodeURIComponent(id)
  const access = useQuery({
    queryKey: ['trust-casework', identity, path + '/access'],
    queryFn: ({ signal }) => readAssignment(path, signal), gcTime: 0,
    refetchInterval: query => query.state.error instanceof ApiError && [403, 404].includes(query.state.error.status)
      ? false : assignmentPollMs,
  })
  const current = useCurrentAssignment(access.data)
  if (access.isPending) return <Status>Checking access to the case</Status>
  if (access.isError || !current) return <CaseUnavailable retry={() => void access.refetch()}>
    {access.isError ? explain(access.error) : 'The case assignment could not be verified.'}
  </CaseUnavailable>
  return <AssignedCase key={access.data.version + '/' + access.data.assignedUntil}
    id={id} identity={identity} path={path} assignment={access.data} />
}

function ParticipantCaseDetail({ id }: { id: string }) {
  const item = usePrivateRead<CaseDetail>('/cases/' + encodeURIComponent(id))
  if (item.isPending) return <Status>Loading case details</Status>
  if (item.isError) return <CaseUnavailable>{explain(item.error)}</CaseUnavailable>
  return <CaseFile data={item.data} staff={false} />
}

export function TrustCaseDetail() {
  const { id = '' } = useParams()
  const { data: session } = useSession()
  const location = useLocation()
  if (session?.revalidating) return <Status>Checking access to the case</Status>
  if (!session?.viewer) return <section className="empty-panel narrow"><h1>Case details</h1><SignInLink destination={location.pathname} /></section>
  const identity = accessKey(session.viewer)
  const key = identity + '/' + id
  if (!location.pathname.startsWith('/review/')) return <ParticipantCaseDetail key={key} id={id} />
  if (!session.viewer.staff) return <CaseUnavailable>This record is unavailable.</CaseUnavailable>
  return <StaffCaseDetail key={key} id={id} identity={identity} />
}
