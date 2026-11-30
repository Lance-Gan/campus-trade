import { useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api, dateTime, explain, useSession } from './api'
import { accessKey, titleCase } from './catalogue'
import { Icon, PageIntro, SignInLink, Status } from './ui'
import { TrustOwnCases } from './TrustCasework'
import type { TrustRole as Role, TrustSummary as Summary, HistoryPage } from './reputation-wire.generated'
import type { PublicVerifiedReview as Feedback } from './casework-wire.generated'
import './trust-profile.css'

const dimensions: Record<string, string> = {
  FULFILLMENT: 'Following through',
  AS_DESCRIBED: 'Item as described',
  MEETUP: 'Meetup reliability',
}
const strength: Record<Summary['strength'], string> = {
  MORE_HISTORY: 'More history',
  LIMITED: 'Limited evidence',
  INSUFFICIENT: 'Not enough trading history',
}
const metrics = [['estimate', 'Adjusted estimate'], ['raw', 'Observed results']] as const
const date = new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium', timeZone: 'UTC' })
const shortDate = (day: string) => date.format(new Date(day + 'T00:00:00Z'))
const percent = (value: number) => Math.round(value * 100) + '%'

function EvidenceChart({ data }: { data: Summary }) {
  const [metric, setMetric] = useState<(typeof metrics)[number][0]>('estimate')
  const [selection, select] = useState('')
  const readout = useId()
  const active = data.dimensions.find((entry) => entry.dimension === selection) ?? data.dimensions[0]
  const adjusted = metric === 'estimate'
  if (!active) return <p className="subtle">No eligible observations in this period.</p>

  return <div className="trust-figure">
    <div className="trust-chart">
      <div className="trust-switch" role="group" aria-label="Evidence view">
        {metrics.map(([key, text]) => <button key={key} type="button" aria-pressed={metric === key} onClick={() => setMetric(key)}>{text}</button>)}
      </div>
      <ul className="trust-plot" aria-label={adjusted ? 'Adjusted estimates by dimension' : 'Observed results by dimension'}>
        {data.dimensions.map(entry => <li key={entry.dimension}>
          <button type="button" className="trust-dimension" aria-pressed={active.dimension === entry.dimension}
            aria-controls={readout} onClick={() => select(entry.dimension)}>
            <span><strong>{dimensions[entry.dimension] ?? titleCase(entry.dimension)}</strong>
              <small>{entry.positives} of {entry.observations} favourable</small></span>
            <span className="trust-track" aria-hidden="true"><span style={{ width: percent(entry[metric]) }} /></span>
            <span className="trust-value">{percent(entry[metric])}</span>
          </button>
        </li>)}
      </ul>
      <div className="trust-scale" aria-hidden="true"><span>0%</span><span>50%</span><span>100%</span></div>
    </div>
    <aside id={readout} className="trust-readout" aria-live="polite" aria-atomic="true">
      <h4>{dimensions[active.dimension] ?? titleCase(active.dimension)}</h4>
      <dl>
        <div><dt>{adjusted ? 'Adjusted estimate' : 'Observed share'}</dt><dd>{percent(active[metric])}</dd></div>
        <div><dt>Eligible observations</dt><dd>{active.observations}</dd></div>
      </dl>
      <p>{adjusted
        ? 'This estimate includes the rule’s starting values to account for small samples.'
        : 'This share reflects favourable outcomes among the recorded observations.'}</p>
    </aside>
  </div>
}

export function TrustProfile({ id, identity, initialRole }: { id: string; identity: string; initialRole: Role }) {
  const [role, setRole] = useState<Role>(initialRole)
  const key = ['trust-profile', identity, id, role]
  const path = '/members/' + encodeURIComponent(id) + '/trust'
  const summary = useQuery({ queryKey: [...key, 'summary'], queryFn: ({ signal }) => api<Summary>(path + '?role=' + role, { signal }), refetchInterval: 5000, gcTime: 0 })
  const reviews = useQuery({ queryKey: [...key, 'reviews'], queryFn: ({ signal }) => api<Feedback[]>(path + '/reviews?role=' + role, { signal }), refetchInterval: 5000, gcTime: 0 })
  const data = summary.isSuccess ? summary.data : null

  return <section className="trust-profile" aria-label="Trading reputation">
    <header className="trust-heading">
      <h2>Trading reputation</h2>
      <div className="trust-switch" role="group" aria-label="Trading role">
        {(['SELLER', 'BUYER'] as const).map(side => <button key={side} type="button"
          aria-pressed={side === role} onClick={() => setRole(side)}>As a {side.toLowerCase()}</button>)}
      </div>
    </header>
    {summary.isPending && <Status>Loading trading evidence</Status>}
    {summary.isError && <><Status tone="danger">{explain(summary.error)}</Status><button type="button" className="button" onClick={() => void summary.refetch()}>Retry evidence</button></>}
    {data && <>
      <div className="trust-overview">
        <div className={'trust-score' + (data.score === null ? ' trust-score-unrated' : '')}>
          <span>{data.score === null ? 'Trading history' : titleCase(data.role) + ' score'}</span>
          <strong>{data.score === null ? 'New member' : <>{data.score}<small> / 100</small></>}</strong>
          <p>{strength[data.strength]}</p>
        </div>
        <dl className="trust-counts">{([
          ['Verified trades', data.verifiedTrades], ['Eligible trades', data.eligibleTrades],
          ['Distinct trading partners', data.counterparties], ['Released verified reviews', data.verifiedReviews],
        ] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </div>
      <div className="trust-evidence">
        <header className="trust-evidence-title">
          <h3>What contributed</h3>
          <p>Evidence from {shortDate(data.windowStart)} to {shortDate(data.asOf)} (exclusive, UTC)</p>
        </header>
        <EvidenceChart key={data.role} data={data} />
        <details className="trust-method">
          <summary>How this score works</summary>
          <p>A score requires at least five eligible trades, three different partners and an observed dimension. Each partner contributes up to two trades over the last 365 full UTC days. Missing observations carry no weight.</p>
          <p>Rule {data.ruleVersion} adds {data.prior.positive} favourable and {data.prior.negative} unfavourable observations to each measured dimension before applying the role weights. Evidence strength describes the sample.</p>
        </details>
      </div>
    </>}
    <div className="trust-evidence trust-reviews"><h3>Verified reviews</h3>
      {reviews.isPending && <Status>Loading reviews</Status>}
      {reviews.isError && <><Status tone="danger">{explain(reviews.error)}</Status><button type="button" className="button" onClick={() => void reviews.refetch()}>Retry reviews</button></>}
      {reviews.isSuccess && (reviews.data.length ? <ul>{reviews.data.map((review, index) => <li key={review.month + '-' + index}>
        <div><strong>{titleCase(review.experience)}</strong><small>{review.month} · Verified exchange</small></div>
        {review.description !== 'NOT_ASSESSED' && <p>{titleCase(review.description)}</p>}
        {review.note && <blockquote>{review.note}</blockquote>}
      </li>)}</ul> : <p className="subtle">No released reviews in this role.</p>)}
    </div>
  </section>
}

export function TrustHistory() {
  const session = useSession()
  const viewer = session.data?.viewer
  if (session.isPending) return <Status>Loading your trust history</Status>
  if (!viewer) return <section className="narrow empty-panel"><PageIntro title="Your Trust History" /><SignInLink destination="/account/trust" /></section>
  const identity = accessKey(viewer)
  return <MemberTrustHistory key={identity} id={viewer.id} identity={identity} />
}

function MemberTrustHistory({ id, identity }: { id: string; identity: string }) {
  const [pages, setPages] = useState<string[]>([])
  const cursor = pages.at(-1)
  const feed = useQuery({ queryKey: ['trust-history', identity, cursor], refetchInterval: 5000, gcTime: 0,
    queryFn: ({ signal }) => api<HistoryPage>('/me/trust/history' + (cursor ? '?before=' + encodeURIComponent(cursor) : ''), { signal }) })
  const next = feed.data?.next

  return <section className="workspace-page trust-history">
    <PageIntro title="Your Trust History" description="Private trading evidence and decisions.">
      <Link className="button" to={'/profiles/' + id}>View public profile <Icon name="forward" /></Link>
    </PageIntro>
    <TrustOwnCases />
    <section className="trust-evidence trust-history-evidence" aria-labelledby="trust-evidence-timeline">
      <h2 id="trust-evidence-timeline">Evidence timeline</h2>
      {feed.isPending && <Status>Loading evidence history</Status>}
      {feed.isError && <><Status tone="danger">{explain(feed.error)}</Status><button type="button" className="button" onClick={() => void feed.refetch()}>Retry history</button></>}
      {feed.isSuccess && (feed.data.items.length ? <ol className="trust-history-records">{feed.data.items.map(entry => <li key={entry.eventId}>
        <time dateTime={entry.effectiveAt}>{dateTime(entry.effectiveAt)}</time>
        <div>
          <h3>{entry.operation === 'CASE_REVERSED' ? 'Ruling overturned' : titleCase(entry.reason.replace(/\.v\d+$/, '').replace(/([a-z])([A-Z])/g, '$1 $2'))}</h3>
          <p>{titleCase(entry.role)} · {dimensions[entry.dimension] ?? 'Verified review'} · Rule {entry.ruleVersion}</p>
          {entry.caseId && <Link to={'/trust/cases/' + entry.caseId}>View decision and appeal options <Icon name="forward" /></Link>}
        </div>
      </li>)}</ol> : <p className="subtle">No trading evidence has been recorded.</p>)}
      {(pages.length > 0 || next) && <nav className="button-row" aria-label="Evidence pages">
        {pages.length > 0 && <button type="button" className="button" onClick={() => setPages(previous => previous.slice(0, -1))}><Icon name="previous" />Newer evidence</button>}
        {next && <button type="button" className="button" onClick={() => setPages(previous => [...previous, next])}>Older evidence<Icon name="next" /></button>}
      </nav>}
    </section>
  </section>
}
