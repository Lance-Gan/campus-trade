import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, currentSessionGeneration, dateTime, explain, price, queryClient, useSession } from './api'
import type { Session } from './api'
import { accessKey, listingHref, titleCase } from './catalogue'
import { useTradeCommand } from './trade-domain'
import type { DealRoom } from './trade-wire.generated'
import { Icon, Modal, SignInLink, Status } from './ui'
import { wantPath } from './WantBoardData'
import type { WantAlert, WantAlertList, WantConsent, WantCriteria, WantMatch, WantMatchPage, WantOptions, WantProposal, WantProposalInput,
  WantRequest, WantRequestList, WantSellerRequest, WantSellerRequestList } from './want-board-wire.generated'
import { WantBoardForm } from './WantBoardForm'
import './WantBoard.css'

const views = [['requests', 'My requests'], ['selling', 'For sellers'], ['digest', 'Match digest']] as const
type View = typeof views[number][0]
const live = { refetchInterval: 5_000, gcTime: 0 }
const distance = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 1 })

function requestLink(id: string) {
  return wantPath + '?request=' + encodeURIComponent(id)
}

export function WantBoard() {
  const session = useSession()
  const data = session.data
  if (session.isPending || data?.revalidating) return <Status>Checking access to the Want Board</Status>
  if (session.isError) return <section className="narrow empty-panel"><h1>Want Board</h1>
    <Status tone="danger">{explain(session.error)}</Status><button type="button" className="button" onClick={() => void session.refetch()}>Retry connection</button>
  </section>
  if (!data?.viewer) return <section className="narrow empty-panel"><h1>Want Board</h1>
    <p>Sign in to request an item or propose one of your listings.</p><SignInLink destination={wantPath} />
  </section>
  if (data.viewer.staff) return <section className="narrow empty-panel"><h1>Want Board</h1><p>The board is available to member accounts.</p></section>
  const identity = accessKey(data.viewer)
  return <MemberWantBoard key={identity} identity={identity} csrf={data.csrfToken} />
}

function MemberWantBoard({ identity, csrf }: { identity: string; csrf: Session['csrfToken'] }) {
  const [params, setParams] = useSearchParams()
  const selectedView = views.find(([id]) => id === params.get('view'))?.[0] ?? 'requests'
  const requestedId = params.get('request')
  const [editing, setEditing] = useState<'new' | WantRequest | null>(null)
  const [closing, setClosing] = useState<WantRequest | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const cache = ['want-board', identity] as const
  const own = useQuery({ queryKey: [...cache, 'requests'], enabled: selectedView === 'requests', ...live,
    queryFn: ({ signal }) => api<WantRequestList>(wantPath + '/requests', { signal }) })
  const ownItems = own.isSuccess ? own.data.items : []
  const current = ownItems.find((item) => item.id === requestedId) ?? ownItems[0]
  const options = useQuery({ queryKey: [...cache, 'options'], enabled: selectedView === 'requests', gcTime: 0,
    queryFn: ({ signal }) => api<WantOptions>(wantPath + '/options', { signal }) })
  const choices = useQuery({ queryKey: [...cache, 'matches', current?.id, current?.revision], ...live,
    enabled: selectedView === 'requests' && current?.state === 'open',
    queryFn: ({ signal }) => api<WantMatchPage>(wantPath + '/requests/' + current!.id + '/matches', { signal }) })
  const seller = useQuery({ queryKey: [...cache, 'selling'], enabled: selectedView === 'selling', ...live,
    queryFn: ({ signal }) => api<WantSellerRequestList>(wantPath + '/selling', { signal }) })
  const digest = useQuery({ queryKey: [...cache, 'digest'], enabled: selectedView === 'digest', ...live,
    queryFn: ({ signal }) => api<WantAlertList>(wantPath + '/alerts', { signal }) })

  function switchView(view: View) {
    setMessage('')
    setError('')
    const next = new URLSearchParams()
    if (view !== 'requests') next.set('view', view)
    const request = current?.id ?? requestedId
    if (request) next.set('request', request)
    setParams(next)
  }

  function selectRequest(id: string) {
    setParams({ request: id })
    setMessage('')
    setError('')
  }

  function remember(updated: WantRequest) {
    queryClient.setQueryData<WantRequestList>([...cache, 'requests'], (previous) => ({
      items: [updated, ...(previous?.items.filter((item) => item.id !== updated.id) ?? [])],
    }))
  }

  async function command(target: WantRequest, action: 'close' | 'consent') {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    setMessage('')
    const generation = currentSessionGeneration()
    const path = wantPath + '/requests/' + target.id
    try {
      if (action === 'close') {
        await api(path, { method: 'DELETE', csrf, revision: target.revision })
        if (generation !== currentSessionGeneration()) return
        setClosing(null)
        remember({ ...target, state: 'closed', criteria: { ...target.criteria, alertsEnabled: false } })
        setMessage('Request closed.')
      } else {
        const body: WantConsent = { alertsEnabled: !target.criteria.alertsEnabled }
        const updated = await api<WantRequest>(path + '/consent', { method: 'PUT', csrf, revision: target.revision, body })
        if (generation !== currentSessionGeneration()) return
        remember(updated)
        setMessage(updated.criteria.alertsEnabled ? 'Match digest turned on.' : 'Match digest turned off.')
      }
    } catch (cause) {
      if (generation === currentSessionGeneration()) setError(explain(cause))
    } finally {
      lock.current = false
      setBusy(false)
      if (generation === currentSessionGeneration()) await queryClient.invalidateQueries({ queryKey: cache })
    }
  }

  return <div className="want-board">
    <header className="want-heading">
      <h1>Want Board</h1>
      <button type="button" className="button primary" onClick={() => { switchView('requests'); setEditing('new') }}><Icon name="plus" />New request</button>
      <p>Tell sellers what you need and see listings that meet your request.</p>
    </header>
    <div className="want-tabs" role="group" aria-label="Want Board views">
      {views.map(([id, label]) => <button type="button" key={id} aria-pressed={selectedView === id} onClick={() => switchView(id)}>{label}</button>)}
    </div>
    {message && <Status tone="success">{message}</Status>}
    {error && !closing && <Status tone="danger">{error}</Status>}

    {selectedView === 'requests' && <>
      {own.isPending && <Status>Loading requests</Status>}
      {own.isError && <WantReadError error={own.error} retry={() => void own.refetch()} />}
      {own.isSuccess && !current && <section className="want-no-results"><h2>No requests yet</h2><p>Start with the item you need, a budget and a pickup area.</p></section>}
      {current && <div className="want-workspace">
        <section className="want-requests" aria-labelledby="want-requests-heading">
          <h2 id="want-requests-heading">Your requests</h2>
          <label className="want-request-select">Current request
            <select value={current.id} onChange={event => selectRequest(event.target.value)}>
              {ownItems.map(item => <option key={item.id} value={item.id}>{item.criteria.title}{item.state === 'open' ? '' : ' · ' + titleCase(item.state)}</option>)}
            </select>
          </label>
          <ul className="want-request-list">{ownItems.map(item => <li key={item.id}>
            <button type="button" aria-pressed={item.id === current.id} onClick={() => selectRequest(item.id)}>
              <strong>{item.criteria.title}</strong><span>{item.state === 'open' ? budget(item.criteria) : titleCase(item.state)}</span>
            </button>
          </li>)}</ul>
        </section>
        <div className="want-detail">
          <section className="want-criteria" aria-label="Request details" key={current.id}>
            <div className="want-row"><h2>{current.criteria.title}</h2><span className="want-request-state">{titleCase(current.state)}</span></div>
            <dl className="want-primary-criteria">
              <div><dt>Budget</dt><dd>{budget(current.criteria)}</dd></div>
              <div><dt>Accepted condition</dt><dd>{current.criteria.conditions.map(titleCase).join(' · ')}</dd></div>
            </dl>
            <RequestConditions criteria={current.criteria} options={options.data} />
            {current.state !== 'closed' && <div className="button-row">
              <button type="button" className="button" disabled={busy} onClick={() => setEditing(current)}>Edit request</button>
              <button type="button" className="button" disabled={busy || (current.state !== 'open' && !current.criteria.alertsEnabled)} onClick={() => void command(current, 'consent')}>
                <Icon name="notification" />{current.criteria.alertsEnabled ? 'Turn off digest' : 'Turn on digest'}</button>
              <button type="button" className="button minimal" disabled={busy} onClick={() => { setError(''); setClosing(current) }}>Close request</button>
            </div>}
          </section>
          {current.state === 'open' && <section className="want-results" aria-labelledby="want-match-heading">
            <h2 id="want-match-heading">Smart Match</h2>
            {choices.isPending && <Status>Finding matching listings</Status>}
            {choices.isError && <WantReadError error={choices.error} retry={() => void choices.refetch()} />}
            {choices.isSuccess && <MatchResults key={current.id + '/' + current.revision} data={choices.data} request={current} />}
          </section>}
          {current.state === 'expired' && <Status>The deadline has passed. Edit the request to reopen it.</Status>}
          {current.state === 'closed' && <Status>This request is closed.</Status>}
        </div>
      </div>}
    </>}

    {selectedView === 'selling' && <section className="want-seller" aria-labelledby="want-seller-heading">
      <h2 id="want-seller-heading">Requests matching your listings</h2>
      {seller.isPending && <Status>Loading requests</Status>}
      {seller.isError && <WantReadError error={seller.error} retry={() => void seller.refetch()} />}
      {seller.isSuccess && !seller.data.items.length && <div className="want-no-results"><p>No buyer requests match your open listings right now.</p><Link className="button" to="/studio">Listing Studio</Link></div>}
      {seller.isSuccess && seller.data.items.length > 0 && <ul className="want-seller-list">{seller.data.items.map((target) => <SellerRow key={target.id + '/' + target.revision} target={target} csrf={csrf} refresh={() => seller.refetch()} />)}</ul>}
    </section>}

    {selectedView === 'digest' && <section className="want-results" aria-labelledby="want-digest-heading">
      <h2 id="want-digest-heading">Match digest</h2>
      {digest.isPending && <Status>Loading your match digest</Status>}
      {digest.isError && <WantReadError error={digest.error} retry={() => void digest.refetch()} />}
      {digest.isSuccess && !digest.data.items.length && <div className="want-no-results"><p>No current alerts. Turn on digests in a request to receive matching listings here.</p></div>}
      {digest.isSuccess && digest.data.items.length > 0 && <Digest alerts={digest.data.items} />}
    </section>}

    {editing && options.isSuccess && <WantBoardForm current={editing === 'new' ? undefined : editing} options={options.data} csrf={csrf} onClose={() => setEditing(null)} onSave={(saved) => {
      remember(saved)
      setEditing(null)
      setParams({ request: saved.id })
      setError('')
      setMessage(editing === 'new' ? 'Request posted.' : 'Request updated.')
      void queryClient.invalidateQueries({ queryKey: cache })
    }} />}
    {editing && !options.isSuccess && <Modal title="Request options" onClose={() => setEditing(null)}>
      {options.isPending ? <Status>Loading categories and pickup areas</Status> : <>
        <Status tone="danger">{explain(options.error)}</Status><button type="button" className="button" onClick={() => void options.refetch()}>Try again</button>
      </>}
    </Modal>}
    {closing && <Modal title="Close request" onClose={() => { if (!lock.current) { setClosing(null); setError('') } }}>
      <p>Close this request and stop matching and digests for it?</p>
      {error && <Status tone="danger">{error}</Status>}
      <div className="button-row">
        <button type="button" className="button danger-button" disabled={busy} onClick={() => void command(closing, 'close')}>{busy ? 'Closing…' : 'Close request'}</button>
        <button type="button" className="button" disabled={busy} onClick={() => { setClosing(null); setError('') }}>Cancel</button>
      </div>
    </Modal>}
  </div>
}

function WantReadError({ error, retry }: { error: unknown; retry: () => void }) {
  return <div className="want-read-error"><Status tone="danger">{explain(error)}</Status>
    <button type="button" className="button" onClick={retry}>Try again</button></div>
}

function budget(criteria: Pick<WantCriteria, 'minPriceMinor' | 'maxPriceMinor'>) {
  return criteria.minPriceMinor === criteria.maxPriceMinor ? price(criteria.minPriceMinor)
    : price(criteria.minPriceMinor) + ' – ' + price(criteria.maxPriceMinor)
}

function names(ids: string[], options: WantOptions['categories'] | undefined) {
  const labels = ids.flatMap(id => {
    const entry = options?.find(option => option.id === id)
    return entry ? [entry.name] : []
  })
  if (labels.length < ids.length) labels.push('Unavailable selection')
  return labels.join(' · ')
}

function RequestConditions({ criteria, options }: { criteria: WantCriteria; options?: WantOptions }) {
  const scopes = [criteria.publicScope && 'Public listings', names(criteria.campusIds, options?.campuses)].filter(Boolean).join(' · ')
  const pickup = criteria.radiusZoneId && criteria.radiusKm !== null
    ? criteria.radiusKm + ' km from ' + names([criteria.radiusZoneId], options?.zones)
    : names(criteria.pickupZoneIds, options?.zones)
  return <details className="want-conditions">
    <summary>All request conditions</summary>
    <dl>
      <div><dt>Categories</dt><dd>{names(criteria.categoryIds, options?.categories) || 'Any category'}</dd></div>
      <div><dt>Keywords</dt><dd>{criteria.keywords || 'Any keywords'}</dd></div>
      <div><dt>Listing scopes</dt><dd>{scopes}</dd></div>
      <div><dt>Pickup</dt><dd>{pickup}</dd></div>
      <div><dt>Deadline</dt><dd><time dateTime={criteria.deadline}>{dateTime(criteria.deadline)}</time></dd></div>
      <div><dt>Match digest</dt><dd>{criteria.alertsEnabled ? 'On' : 'Off'}</dd></div>
    </dl>
  </details>
}

function MatchResults({ request, data }: { request: WantRequest; data: WantMatchPage }) {
  const [cap, setCap] = useState<number | null>(null)
  const [condition, setCondition] = useState('')
  const { criteria } = request
  const { minPriceMinor, maxPriceMinor } = criteria
  const proposedIds = new Set(data.proposals.map(({ match }) => match.listing.id))
  const matches = data.items.filter(({ listing }) => !proposedIds.has(listing.id))
  const total = matches.length + data.proposals.length
  if (!total) return <p className="want-no-results">No matching listings right now.</p>

  const activeCap = cap ?? maxPriceMinor
  const filter = ({ listing }: WantMatch) => listing.priceMinor <= activeCap && (!condition || listing.condition === condition)
  const results = matches.filter(filter)
  const suggestions = data.proposals.filter(({ match }) => filter(match))
  const shown = results.length + suggestions.length
  const active = !!condition || activeCap !== maxPriceMinor
  const back = requestLink(request.id)

  return <>
    <details className="want-match-filters">
      <summary>Narrow these matches</summary>
      <p id="want-match-filter-help">Filter the listings below. Edit the request to change what Smart Match looks for.</p>
      <fieldset className="want-match-filter-fields" aria-describedby="want-match-filter-help">
        <legend className="sr-only">Filter current listings</legend>
        <label>Price cap
          <input type="range" min={minPriceMinor} max={maxPriceMinor} step={1} value={activeCap} aria-valuetext={price(activeCap)}
            disabled={minPriceMinor === maxPriceMinor} onChange={event => setCap(Number(event.target.value))} />
          <span className="want-range-values" aria-hidden="true"><span>{price(minPriceMinor)}</span><strong>{price(activeCap)}</strong><span>{price(maxPriceMinor)}</span></span>
        </label>
        <label>Condition
          <select value={condition} onChange={event => setCondition(event.target.value)}>
            <option value="">Any accepted condition</option>
            {criteria.conditions.map(value => <option key={value} value={value}>{titleCase(value)}</option>)}
          </select>
        </label>
        <button type="button" className="button" disabled={!active} onClick={() => { setCap(null); setCondition('') }}>Reset filters</button>
      </fieldset>
    </details>
    <p className="want-match-count" role="status">{active ? 'Showing ' + shown + ' of ' + total + ' loaded listings'
      : total + (total === 1 ? ' matching listing loaded' : ' matching listings loaded')}</p>
    {shown === 0 && <p className="want-no-results">No listings match these filters.</p>}
    {suggestions.length > 0 && <section className="want-proposal-results">
      <h3>Seller proposals</h3>
      <ul className="want-matches">{suggestions.map(({ match, proposedAt }) => <MatchRow key={match.listing.id + '/' + match.listing.revision}
        match={match} back={back} criteria={criteria} proposedAt={proposedAt} />)}</ul>
    </section>}
    {results.length > 0 && <ol className="want-matches">{results.map(match => <MatchRow key={match.listing.id + '/' + match.listing.revision}
      match={match} back={back} criteria={criteria} />)}</ol>}
    {!active && suggestions.length > 0 && results.length === 0 && <p className="subtle">The loaded matches are all listed under seller proposals.</p>}
  </>
}

function MatchReasons({ match, criteria }: { match: WantMatch; criteria?: WantCriteria }) {
  if (!match.reasons.length) return null
  const { listing, reasons } = match
  const figure = (reason: string) => {
    switch (reason) {
      case 'Within your budget': return ['Budget', criteria ? price(listing.priceMinor) + ' within ' + budget(criteria) : price(listing.priceMinor)]
      case 'Requested category': return ['Category', 'The listing is in a requested category.']
      case 'Requested keywords': return ['Keywords', 'The listing matched the requested search terms.']
      case 'Accepted condition': return ['Condition', titleCase(listing.condition)]
      default: return reason === listing.pickupArea
        ? ['Pickup area', reason + (match.distanceKm === null ? '' : ' · ' + distance.format(match.distanceKm) + ' km from the selected area')]
        : ['Match reason', reason]
    }
  }
  return <div className="want-match-reasons">
    {reasons.includes('Within your budget') && <p className="want-budget-match"><Icon name="check" />Within your budget</p>}
    <details>
      <summary>Why it matches</summary>
      <dl>{reasons.map(reason => {
        const [term, detail] = figure(reason)
        return <div key={reason}><dt>{term}</dt><dd>{detail}</dd></div>
      })}</dl>
    </details>
  </div>
}

function MatchRow({ match, back, criteria, proposedAt }: { match: WantMatch; back: string; criteria: WantCriteria; proposedAt?: string }) {
  const navigate = useNavigate()
  const command = useTradeCommand()
  const listing = match.listing
  return <li className="want-match">
    <div className="want-row want-match-main"><h3><Link to={listingHref(listing)} state={{ from: back }}>{listing.title}</Link></h3><strong>{price(listing.priceMinor)}</strong></div>
    <p className="subtle want-match-meta">{titleCase(listing.condition)} · {listing.pickupArea} · {titleCase(listing.scope)} listing</p>
    {proposedAt && <p className="subtle">Proposed <time dateTime={proposedAt}>{dateTime(proposedAt)}</time></p>}
    <MatchReasons match={match} criteria={criteria} />
    <button type="button" className="button want-room-action" disabled={command.pending || command.conflict} onClick={async () => {
      const room = await command.run<DealRoom>('/listings/' + listing.id + '/rooms', listing.revision, {})
      if (room) navigate('/rooms/' + room.id)
    }}><Icon name="chat" />{command.pending ? 'Opening Deal Room…' : command.uncertain ? 'Retry opening Deal Room' : 'Open Deal Room'}</button>
    {command.error && <Status tone={command.uncertain ? 'warning' : 'danger'}>{command.error}</Status>}
  </li>
}

function SellerRow({ target, csrf, refresh }: { target: WantSellerRequest; csrf: string; refresh: () => Promise<unknown> }) {
  const [selection, setSelection] = useState('')
  const [pending, setPending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(false)
  const choices = target.listings.filter((choice) => !choice.proposed)
  const listing = (choices.find((choice) => choice.listing.id === selection) ?? choices[0])?.listing
  const proposed = target.listings.filter((choice) => choice.proposed).map((choice) => choice.listing.title)

  async function propose() {
    if (active.current || !listing) return
    active.current = true
    setPending(true)
    setError('')
    setSent(false)
    const generation = currentSessionGeneration()
    try {
      const body: WantProposalInput = { listingId: listing.id, listingRevision: listing.revision }
      await api<WantProposal>(wantPath + '/requests/' + target.id + '/proposals', { method: 'POST', csrf, revision: target.revision, body })
      if (generation === currentSessionGeneration()) setSent(true)
    } catch (cause) {
      if (generation === currentSessionGeneration()) setError(explain(cause))
    } finally {
      if (generation === currentSessionGeneration()) await refresh()
      active.current = false
      setPending(false)
    }
  }

  return <li className="want-seller-card">
    <div className="want-row"><h3>{target.categories.join(' · ') || 'Buyer request'}</h3><strong>{budget(target)}</strong></div>
    <p className="subtle">{target.conditions.map(titleCase).join(' · ')} · <time dateTime={target.deadline}>{dateTime(target.deadline)}</time></p>
    {listing && <div className="want-seller-action">
      <label>Your eligible listings<select value={listing.id} disabled={pending} onChange={(event) => setSelection(event.target.value)}>
        {choices.map(({ listing: option }) => <option key={option.id} value={option.id}>{option.title} · {price(option.priceMinor)}</option>)}
      </select></label>
      <button type="button" className="button primary" disabled={pending} onClick={() => void propose()}>{pending ? 'Sending…' : 'Propose listing'}</button>
      <p className="subtle">{titleCase(listing.condition)} · {listing.pickupArea}</p>
    </div>}
    {proposed.length > 0 && <p className="want-proposed"><Icon name="check" />Proposed {proposed.join(', ')}</p>}
    {sent && <Status tone="success">Listing proposed.</Status>}
    {error && <Status tone="danger">{error}</Status>}
  </li>
}

function Digest({ alerts }: { alerts: WantAlert[] }) {
  const groups = new Map<string, WantAlert[]>()
  for (const alert of alerts) {
    const group = groups.get(alert.requestId)
    if (group) group.push(alert)
    else groups.set(alert.requestId, [alert])
  }
  return <div className="want-digest">
    {[...groups].map(([id, matches]) => <section className="want-digest-group" key={id}>
      <div className="want-row"><h3>{matches[0].requestTitle}</h3><Link className="button" to={requestLink(id)}>View request</Link></div>
      <ul>{matches.map(({ match, createdAt }) => <li key={match.listing.id}>
        <div className="want-row"><div><Link to={listingHref(match.listing)} state={{ from: wantPath + '?view=digest' }}>{match.listing.title}</Link>
          <p className="subtle">{match.listing.pickupArea} · <time dateTime={createdAt}>{dateTime(createdAt)}</time></p></div>
          <strong>{price(match.listing.priceMinor)}</strong></div>
        <MatchReasons match={match} />
      </li>)}</ul>
    </section>)}
  </div>
}
