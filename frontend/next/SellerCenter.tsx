import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { MouseEvent, ReactNode, RefObject } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query'
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router-dom'
import { api, dateTime, explain, price, useSession } from './api'
import { accessKey, titleCase } from './catalogue'
import { forgetBrowsePosition, pendingBrowseReturn, rememberBrowsePosition, restoreBrowsePosition } from './navigation'
import type { SellerEvidencePage, SellerInventoryItem, SellerInventoryPage, SellerInventoryStage, SellerMetric, SellerReport } from './seller-wire.generated'
import { sellerRecordKeys } from './trade-domain'
import { TradePageMore } from './trade-pagination'
import { Icon, PageIntro, SignInLink, Status } from './ui'
import './SellerCenter.css'

const stages = {
  drafts: 'Drafts & review', listed: 'Listed', reserved: 'Reserved', sold: 'Sold', inactive: 'Inactive',
} satisfies Record<SellerInventoryStage, string>

const metricLabels = {
  'published-listings': 'Published listings',
  'accepted-reservations': 'Accepted reservations',
  'completed-trades': 'Completed trades',
  'cohort-accepted': 'Cohort acceptances',
  'cohort-completed': 'Cohort completions',
  'items-recirculated': 'Items recirculated',
} satisfies Record<SellerMetric, string>

const recordLabels = {
  'published-listings': 'Published listing records',
  'accepted-reservations': 'Reservation acceptance records',
  'completed-trades': 'Completed trade records',
  'cohort-accepted': 'Cohort acceptance records',
  'cohort-completed': 'Cohort completion records',
  'items-recirculated': 'Recirculated item records',
} satisfies Record<SellerMetric, string>

const metricTiles = [
  { metric: 'published-listings', field: 'publishedListings', detail: 'One count per listing' },
  { metric: 'accepted-reservations', field: 'acceptedReservations', detail: 'Exclusive buyer claims' },
  { metric: 'completed-trades', field: 'completedTrades', detail: 'Includes completion by case decision' },
  { metric: 'items-recirculated', field: 'itemsRecirculated', detail: 'From mutually confirmed trades' },
] as const

const number = new Intl.NumberFormat('en-AU')
const percentage = new Intl.NumberFormat('en-AU', { style: 'percent', maximumFractionDigits: 1 })
const reportingClock = new Intl.DateTimeFormat('en-AU', {
  timeZone: 'UTC', timeZoneName: 'short', day: 'numeric', month: 'short', year: 'numeric',
  hour: 'numeric', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

type Destination = (changes: Record<string, string>) => string

export function SellerCenter() {
  const session = useSession()
  const viewer = session.data?.viewer
  const [search, setSearch] = useSearchParams()
  const analytics = search.get('view') === 'analytics'
  const rawStage = search.get('stage') as SellerInventoryStage | null
  const stage = rawStage && Object.hasOwn(stages, rawStage) ? rawStage : 'listed'
  const rawMetric = search.get('metric') as SellerMetric | null
  const metric = rawMetric && Object.hasOwn(metricLabels, rawMetric) ? rawMetric : 'published-listings'
  const requestedDays = Number(search.get('days'))
  const days = requestedDays === 90 || requestedDays === 180 ? requestedDays : 30
  const destination: Destination = (changes) => {
    const next = new URLSearchParams(search)
    Object.entries(changes).forEach(([name, value]) => next.set(name, value))
    return '/seller?' + next.toString()
  }

  if (session.isPending) return <Status>Loading seller access</Status>
  if (!viewer) return <section className="empty-panel narrow"><h1>Seller Centre</h1><p>Sign in to manage your listings and see your selling activity.</p><SignInLink destination={'/seller' + (search.size ? '?' + search.toString() : '')} /></section>
  if (viewer.staff) return <section className="empty-panel narrow"><h1>Seller Centre</h1><p>Seller Centre is available to member accounts.</p><Link className="button" to="/operations">Operations Centre</Link></section>
  const identity = accessKey(viewer)

  return <div className="seller-center">
    <PageIntro title="Seller Centre" description="Manage your listings and follow your selling activity.">
      <div className="button-row seller-center-actions">
        {viewer.demo && <span className="demo-tag">Demo account</span>}
        <Link className="button" to="/offers">View offers</Link>
        <Link className="button" to="/trades">Trade history</Link>
        <Link className="button primary" to="/studio">Listing Studio <Icon name="forward" /></Link>
      </div>
    </PageIntro>
    <nav aria-label="Seller workspace" className="seller-center-navigation">
      <Link aria-current={!analytics ? 'page' : undefined} to={destination({ view: 'inventory' })}><Icon name="items" /> Inventory</Link>
      <Link aria-current={analytics ? 'page' : undefined} to={destination({ view: 'analytics' })}><Icon name="trade" /> Analytics</Link>
    </nav>
    {analytics ? <SellerAnalytics identity={identity} days={days} metric={metric} destination={destination}
      selectDays={(value) => setSearch((current) => { const next = new URLSearchParams(current); next.set('days', value); return next })} />
      : <SellerInventory identity={identity} stage={stage} destination={destination} />}
  </div>
}

export default SellerCenter

function ordinaryActivation(event: MouseEvent<HTMLAnchorElement>) {
  return event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
}

function useSellerReturnFocus<T>(query: UseInfiniteQueryResult<InfiniteData<T>>, heading: RefObject<HTMLHeadingElement | null>) {
  const location = useLocation()
  const navigation = useNavigationType()
  const route = location.pathname + location.search
  const pending = navigation === 'POP' ? pendingBrowseReturn(route) : null
  const started = useRef<typeof pending>(null)
  const [checked, setChecked] = useState<typeof pending>(null)
  const { hasNextPage, isFetchingNextPage, fetchNextPage, refetch } = query
  const hasData = query.data !== undefined
  const depth = query.data?.pages.length ?? 0
  const ready = query.isSuccess && query.isFetchedAfterMount && !query.isRefetching &&
    (!pending || checked === pending)

  useLayoutEffect(() => {
    if (!pending || started.current === pending) return
    started.current = pending
    // A quick Back can reveal a query that stayed mounted while the detail route suspended.
    // Refresh its existing pages from fresh server cursors before showing or focusing any row.
    const validation = hasData ? refetch() : Promise.resolve()
    void validation.finally(() => { if (started.current === pending) setChecked(pending) })
  }, [hasData, pending, refetch])

  useEffect(() => {
    if (!ready || !pending) return
    if (depth < pending.pageDepth && hasNextPage) {
      if (!isFetchingNextPage) void fetchNextPage({ cancelRefetch: false })
      return
    }
    if (!restoreBrowsePosition(pending)) {
      heading.current?.focus()
      forgetBrowsePosition()
    }
  }, [depth, fetchNextPage, hasNextPage, heading, isFetchingNextPage, pending, ready])
  return ready
}

function SellerRecordLink({ id, pageDepth, to, className, children }: {
  id: string; pageDepth: number; to: string; className?: string; children: ReactNode;
}) {
  const location = useLocation()
  return <span id={'card-seller-' + id}><Link className={className} to={to} onClick={(event) => {
    if (ordinaryActivation(event)) rememberBrowsePosition(location.pathname + location.search, 'seller-' + id, window.scrollY, pageDepth)
  }}>{children}</Link></span>
}

function SellerInventory({ identity, stage, destination }: { identity: string; stage: SellerInventoryStage; destination: Destination }) {
  const heading = useRef<HTMLHeadingElement>(null)
  const query = useInfiniteQuery({
    queryKey: [sellerRecordKeys.inventory, identity, stage], initialPageParam: '',
    queryFn: ({ signal, pageParam }) => api<SellerInventoryPage>('/me/seller/inventory?' + new URLSearchParams({
      stage, limit: '12', ...(pageParam ? { before: pageParam } : {}),
    }), { signal }),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    gcTime: 0, refetchOnMount: 'always',
  })
  const ready = useSellerReturnFocus(query, heading)
  const loading = !ready && !query.isError
  const pages = ready ? query.data?.pages ?? [] : []
  const hasRows = pages.some((page) => page.items.length > 0)
  return <section className="seller-center-region" aria-label="Your inventory">
    <nav className="seller-stages" aria-label="Inventory stages">
      {(Object.entries(stages) as [SellerInventoryStage, string][]).map(([value, title]) => <Link key={value}
        to={destination({ stage: value })} className="button" aria-current={stage === value ? 'page' : undefined}>{title}</Link>)}
    </nav>
    <div className="panel seller-record-panel" aria-busy={loading || query.isFetchingNextPage}>
      <div className="seller-section-heading"><h2 ref={heading} tabIndex={-1}>{stages[stage]}</h2></div>
      {loading && <Status>Loading inventory</Status>}
      {query.isError && <><Status tone="danger">{explain(query.error)}</Status><button className="button" onClick={() => void query.refetch()}>Retry inventory</button></>}
      {ready && !hasRows && <div className="seller-empty">
        <Icon name="items" size="medium" /><p>No {stage === 'drafts' ? 'drafts or listings in review' : stage + ' listings'}.</p>
        {stage === 'listed' || stage === 'drafts' ? <Link className="button" to="/studio">Open Listing Studio</Link> : null}
      </div>}
      {hasRows && <ul className="seller-records" aria-label={stages[stage] + ' listings'}>
        {pages.flatMap((page, index) => page.items.map((item) => <li className="seller-record" key={item.id}>
          <div className="seller-record-title"><SellerRecordLink id={item.id} pageDepth={index + 1} to={'/studio/' + item.id}>{item.title || 'Untitled listing'}</SellerRecordLink><span className={'label-pill' + (stage === 'sold' || stage === 'listed' ? ' positive' : '')}>{inventoryState(item, stage)}</span></div>
          <div className="seller-record-values"><strong>{item.priceMinor === null ? 'No price set' : price(item.priceMinor)}</strong><span className="subtle">Updated {dateTime(item.updatedAt)}</span></div>
          {item.tradeId && <SellerRecordLink id={item.tradeId} pageDepth={index + 1} className="button" to={'/trades/' + item.tradeId}>Trade details <Icon name="forward" /></SellerRecordLink>}
        </li>))}
      </ul>}
      {ready && <TradePageMore next={query.hasNextPage} loadedMore={pages.length > 1} loading={query.isFetchingNextPage}
        load={() => void query.fetchNextPage()} noun="listings" />}
    </div>
  </section>
}

function inventoryState(item: SellerInventoryItem, stage: SellerInventoryStage) {
  if (stage === 'drafts') return item.editorial === 'pending' ? 'Pending review' : titleCase(item.editorial)
  if (stage !== 'inactive') return stages[stage]
  if (item.editorial === 'removed' || item.editorial === 'hidden') return titleCase(item.editorial)
  if (item.availability !== 'listed') return titleCase(item.availability)
  if (item.availableUntil && Date.parse(item.availableUntil) <= Date.now()) return 'Pickup deadline passed'
  return 'Unavailable for discovery'
}

function ReportTime({ instant }: { instant: string }) {
  return <time dateTime={instant} title={instant}>{reportingClock.format(new Date(instant))}</time>
}

function SellerAnalytics({ identity, days, metric, destination, selectDays }: {
  identity: string; days: number; metric: SellerMetric; destination: Destination; selectDays: (value: string) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const query = useQuery({
    queryKey: ['seller-report', identity, days], queryFn: ({ signal }) => api<SellerReport>('/me/seller/metrics?days=' + days, { signal }),
    staleTime: Infinity,
  })
  const report = query.isSuccess ? query.data : null
  const refresh = () => { if (!query.isFetching) void query.refetch() }
  const moveToEvidence = (event: MouseEvent<HTMLAnchorElement>) => {
    if (ordinaryActivation(event)) heading.current?.focus()
  }
  return <section className="seller-center-region" aria-label="Selling analytics">
    <div className="seller-analytics-controls">
      <div><h2>Selling activity</h2><p className="subtle">Select a metric to see the records behind it.</p></div>
      <div className="seller-analytics-filters">
        <label>Reporting period<select value={days} onChange={(event) => selectDays(event.target.value)}>
          <option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={180}>Last 180 days</option>
        </select></label>
        <button type="button" className="button" onClick={refresh} aria-disabled={query.isFetching}>{query.isFetching && report ? 'Refreshing…' : 'Refresh report'}</button>
      </div>
    </div>
    {query.isPending && <Status>Loading selling activity</Status>}
    {query.isError && <Status tone="danger">{explain(query.error)} Use Refresh report to try again.</Status>}
    {report && <>
      <dl className="seller-report-window">
        <div><dt>Window start</dt><dd><ReportTime instant={report.windowStart} /></dd></div>
        <div><dt>Observation cutoff</dt><dd><ReportTime instant={report.observationCutoff} /></dd></div>
      </dl>
      <ul className="seller-metric-grid" aria-label="Activity metrics">
        {metricTiles.map(({ metric: key, field, detail }) => <li key={key}>
          <Link className="seller-metric-tile" aria-current={key === metric ? 'true' : undefined} aria-controls="seller-evidence"
            to={destination({ metric: key })} onClick={moveToEvidence}>
            <span className="seller-metric-name">{metricLabels[key]} <Icon name={key === metric ? 'check' : 'forward'} /></span>
            <strong>{number.format(report[field])}</strong><span className="seller-metric-caption">{detail}</span>
          </Link>
        </li>)}
      </ul>
      <section className="seller-cohort panel" aria-labelledby="seller-cohort-title">
        <div className="seller-cohort-score">
          <h2 id="seller-cohort-title">Completion rate</h2>
          {report.cohortAccepted > 0 ? <strong>{percentage.format(report.cohortCompleted / report.cohortAccepted)}</strong> : <p>No acceptances in this cohort</p>}
        </div>
        <div className="seller-cohort-detail">
          <p>The cohort covers reservations accepted from the window start until <ReportTime instant={report.cohortEnd} />. Each had at least {report.minimumObservationDays} days to complete. Cancelled, expired and unresolved reservations count toward the total accepted.</p>
          <div className="button-row">
            <Link className="button" aria-current={metric === 'cohort-accepted' ? 'true' : undefined} aria-controls="seller-evidence"
              to={destination({ metric: 'cohort-accepted' })} onClick={moveToEvidence}>{number.format(report.cohortAccepted)} accepted</Link>
            <Link className="button" aria-current={metric === 'cohort-completed' ? 'true' : undefined} aria-controls="seller-evidence"
              to={destination({ metric: 'cohort-completed' })} onClick={moveToEvidence}>{number.format(report.cohortCompleted)} completed by cutoff</Link>
          </div>
        </div>
      </section>
      <section id="seller-evidence" className="panel seller-record-panel seller-evidence" aria-labelledby="seller-evidence-title">
        <div className="seller-section-heading"><h2 id="seller-evidence-title" ref={heading} tabIndex={-1}>{recordLabels[metric]}</h2></div>
        <SellerEvidence identity={identity} days={days} cutoff={report.observationCutoff} metric={metric} heading={heading} />
      </section>
    </>}
  </section>
}

function SellerEvidence({ identity, days, cutoff, metric, heading }: {
  identity: string; days: number; cutoff: string; metric: SellerMetric; heading: RefObject<HTMLHeadingElement | null>;
}) {
  const query = useInfiniteQuery({
    queryKey: [sellerRecordKeys.evidence, identity, days, cutoff, metric], initialPageParam: '',
    queryFn: ({ signal, pageParam }) => api<SellerEvidencePage>('/me/seller/metrics/' + metric + '?' + new URLSearchParams({
      days: String(days), observationCutoff: cutoff, limit: '12', ...(pageParam ? { before: pageParam } : {}),
    }), { signal }),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    gcTime: 0, refetchOnMount: 'always',
  })
  const ready = useSellerReturnFocus(query, heading)
  const loading = !ready && !query.isError
  const pages = ready ? query.data?.pages ?? [] : []
  const hasRows = pages.some((page) => page.items.length > 0)
  return <div aria-busy={loading || query.isFetchingNextPage}>
    {loading && <Status>Loading metric records</Status>}
    {query.isError && <><Status tone="danger">{explain(query.error)}</Status><button className="button" onClick={() => void query.refetch()}>Retry records</button></>}
    {ready && !hasRows && <div className="seller-empty"><Icon name="items" size="medium" /><p>No matching records in this period.</p></div>}
    {hasRows && <ul className="seller-records" aria-label={recordLabels[metric]}>
      {pages.flatMap((page, index) => page.items.map((record) => <li className="seller-record" key={record.id}>
        <div className="seller-record-title">
          {record.materialRevision !== null && <span className="subtle">Current listing title</span>}
          <strong>{record.hidden ? 'Hidden trade' : record.title || 'Untitled listing'}</strong>
          {record.materialRevision !== null && <span className="subtle">Published revision {record.materialRevision}</span>}
          {metric === 'items-recirculated' && <span className="label-pill">{number.format(record.quantity)} {record.quantity === 1 ? 'item' : 'items'}</span>}
        </div>
        <div className="seller-record-values"><ReportTime instant={record.occurredAt} />
          {metric === 'cohort-accepted' && <span className="subtle">{record.completedAt ? 'Completed by cutoff' : 'No completion recorded by cutoff'}</span>}
          {metric === 'cohort-completed' && record.acceptedAt && <span className="subtle">Accepted <ReportTime instant={record.acceptedAt} /></span>}
        </div>
        {record.tradeId ? <SellerRecordLink id={record.id} pageDepth={index + 1} className="button" to={'/trades/' + record.tradeId}>Trade details <Icon name="forward" /></SellerRecordLink>
          : record.listingId && <SellerRecordLink id={record.id} pageDepth={index + 1} className="button" to={'/studio/' + record.listingId}>Listing details <Icon name="forward" /></SellerRecordLink>}
      </li>))}
    </ul>}
    {ready && <TradePageMore next={query.hasNextPage} loadedMore={pages.length > 1} loading={query.isFetchingNextPage}
      load={() => void query.fetchNextPage()} noun="records" />}
  </div>
}
