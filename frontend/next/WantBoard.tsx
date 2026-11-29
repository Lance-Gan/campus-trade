import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, currentSessionGeneration, dateTime, explain, price, queryClient, useSession } from './api'
import { accessKey, listingHref, titleCase } from './catalogue'
import { useTradeCommand } from './trade-domain'
import type { DealRoom } from './trade-wire.generated'
import { Icon, Modal, PageIntro, SignInLink, Status } from './ui'
import { wantPath } from './WantBoardData'
import type { WantAlert, WantAlertList, WantConsent, WantMatch, WantMatchPage, WantOptions, WantProposal, WantProposalInput,
  WantRequest, WantRequestList, WantSellerRequest, WantSellerRequestList } from './want-board-wire.generated'
import { WantBoardForm } from './WantBoardForm'
import './WantBoard.css'

const views = [['requests', 'My requests'], ['selling', 'For sellers'], ['digest', 'Match digest']] as const
type View = typeof views[number][0]
const live = { refetchInterval: 5_000, gcTime: 0 }

function requestLink(id: string) {
  return wantPath + '?request=' + encodeURIComponent(id)
}

export function WantBoard() {
  const { data: session } = useSession()
  const viewer = session?.viewer
  const identity = accessKey(viewer)
  const [params, setParams] = useSearchParams()
  const selectedView = views.find(([id]) => id === params.get('view'))?.[0] ?? 'requests'
  const [editing, setEditing] = useState<'new' | WantRequest | null>(null)
  const [closing, setClosing] = useState<WantRequest | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const enabled = !!viewer && !viewer.staff
  const cache = ['want-board', identity] as const
  const own = useQuery({ queryKey: [...cache, 'requests'], enabled: enabled && selectedView === 'requests', ...live,
    queryFn: ({ signal }) => api<WantRequestList>(wantPath + '/requests', { signal }) })
  const ownItems = own.isSuccess ? own.data.items : []
  const current = ownItems.find((item) => item.id === params.get('request')) ?? ownItems[0]
  const options = useQuery({ queryKey: [...cache, 'options'], enabled: enabled && selectedView === 'requests', gcTime: 0,
    queryFn: ({ signal }) => api<WantOptions>(wantPath + '/options', { signal }) })
  const choices = useQuery({ queryKey: [...cache, 'matches', current?.id, current?.revision], ...live,
    enabled: enabled && selectedView === 'requests' && current?.state === 'open',
    queryFn: ({ signal }) => api<WantMatchPage>(wantPath + '/requests/' + current!.id + '/matches', { signal }) })
  const seller = useQuery({ queryKey: [...cache, 'selling'], enabled: enabled && selectedView === 'selling', ...live,
    queryFn: ({ signal }) => api<WantSellerRequestList>(wantPath + '/selling', { signal }) })
  const digest = useQuery({ queryKey: [...cache, 'digest'], enabled: enabled && selectedView === 'digest', ...live,
    queryFn: ({ signal }) => api<WantAlertList>(wantPath + '/alerts', { signal }) })

  if (!viewer || !session) return <section className="narrow empty-panel"><h1>Want Board</h1>
    <p>Sign in to request an item or propose one of your listings.</p><SignInLink destination={wantPath} />
  </section>
  if (viewer.staff) return <section className="narrow empty-panel"><h1>Want Board</h1><p>The board is available to member accounts.</p></section>

  const csrf = session.csrfToken

  function switchView(view: View) {
    setMessage('')
    setError('')
    setParams(view === 'requests' ? {} : { view })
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
    <PageIntro title="Want Board" description="Request what you’re looking for or propose an item to a buyer.">
      <button type="button" className="button primary" onClick={() => { switchView('requests'); setEditing('new') }}><Icon name="plus" />New request</button>
    </PageIntro>
    <div className="segmented want-tabs" aria-label="Want Board views">
      {views.map(([id, label]) => <button type="button" key={id} aria-pressed={selectedView === id} onClick={() => switchView(id)}>{label}</button>)}
    </div>
    {message && <Status tone="success">{message}</Status>}
    {error && !closing && <Status tone="danger">{error}</Status>}

    {selectedView === 'requests' && <>
      {own.isPending && <Status>Loading requests</Status>}
      {own.isError && <Status tone="danger">{explain(own.error)}</Status>}
      {own.isSuccess && !current && <section className="empty-panel"><h2>No requests yet</h2><p>Post an item with your budget, acceptable condition and pickup area.</p></section>}
      {current && <div className="want-workspace">
        <section className="want-requests" aria-labelledby="want-requests-heading">
          <h2 id="want-requests-heading">Your requests</h2>
          <ul>{ownItems.map((item) => <li key={item.id}><button type="button" aria-pressed={item.id === current.id} onClick={() => {
            setParams({ request: item.id }); setMessage(''); setError('')
          }}><strong>{item.criteria.title}</strong><span>{item.state === 'open' ? price(item.criteria.minPriceMinor) + ' – ' + price(item.criteria.maxPriceMinor) : titleCase(item.state)}</span></button></li>)}</ul>
        </section>
        <div className="want-detail">
          <section className="panel want-criteria" aria-label="Request details">
            <div className="want-row"><h2>{current.criteria.title}</h2><span className={'label-pill' + (current.state === 'open' ? ' positive' : '')}>{titleCase(current.state)}</span></div>
            <dl>
              <div><dt>Budget</dt><dd>{price(current.criteria.minPriceMinor)} – {price(current.criteria.maxPriceMinor)}</dd></div>
              <div><dt>Condition</dt><dd>{current.criteria.conditions.map(titleCase).join(' · ')}</dd></div>
              <div><dt>Deadline</dt><dd><time dateTime={current.criteria.deadline}>{dateTime(current.criteria.deadline)}</time></dd></div>
              <div><dt>Match digest</dt><dd>{current.criteria.alertsEnabled ? 'On' : 'Off'}</dd></div>
            </dl>
            {current.state !== 'closed' && <div className="button-row">
              <button type="button" className="button" disabled={busy} onClick={() => setEditing(current)}>Edit request</button>
              <button type="button" className="button" disabled={busy || (current.state !== 'open' && !current.criteria.alertsEnabled)} onClick={() => void command(current, 'consent')}>
                <Icon name="notification" />{current.criteria.alertsEnabled ? 'Turn off digest' : 'Turn on digest'}</button>
              <button type="button" className="button minimal" disabled={busy} onClick={() => { setError(''); setClosing(current) }}>Close request</button>
            </div>}
          </section>
          {current.state === 'open' && <section className="want-results" aria-labelledby="want-match-heading">
            {choices.isSuccess && choices.data.proposals.length > 0 && <>
              <h2>Seller proposals</h2>
              <ul className="want-matches">{choices.data.proposals.map(({ match }) => <MatchRow key={match.listing.id + '/' + match.listing.revision} match={match} back={requestLink(current.id)} />)}</ul>
            </>}
            <h2 id="want-match-heading"><Icon name="sparkle" />Smart Match</h2>
            {choices.isPending && <Status>Finding matching listings</Status>}
            {choices.isError && <Status tone="danger">{explain(choices.error)}</Status>}
            {choices.isSuccess && (() => {
              const proposed = new Set(choices.data.proposals.map(({ match }) => match.listing.id))
              const other = choices.data.items.filter(({ listing }) => !proposed.has(listing.id))
              return other.length > 0 ? <ol className="want-matches">{other.map((match) => <MatchRow key={match.listing.id + '/' + match.listing.revision} match={match} back={requestLink(current.id)} />)}</ol>
                : <p className="subtle">{proposed.size ? 'No other matching listings right now.' : 'No matching listings right now.'}</p>
            })()}
          </section>}
          {current.state === 'expired' && <Status>The deadline has passed. Edit the request to reopen it.</Status>}
        </div>
      </div>}
    </>}

    {selectedView === 'selling' && <section className="want-seller" aria-labelledby="want-seller-heading">
      <h2 id="want-seller-heading">Requests matching your listings</h2>
      {seller.isPending && <Status>Loading requests</Status>}
      {seller.isError && <Status tone="danger">{explain(seller.error)}</Status>}
      {seller.isSuccess && !seller.data.items.length && <div className="empty-panel"><p>No buyer requests match your open listings right now.</p><Link className="button" to="/studio">Listing Studio</Link></div>}
      {seller.isSuccess && seller.data.items.length > 0 && <ul className="want-seller-list">{seller.data.items.map((target) => <SellerRow key={target.id + '/' + target.revision} target={target} csrf={csrf} refresh={() => seller.refetch()} />)}</ul>}
    </section>}

    {selectedView === 'digest' && <section className="want-results" aria-labelledby="want-digest-heading">
      <h2 id="want-digest-heading">Match digest</h2>
      {digest.isPending && <Status>Loading your match digest</Status>}
      {digest.isError && <Status tone="danger">{explain(digest.error)}</Status>}
      {digest.isSuccess && !digest.data.items.length && <div className="empty-panel"><p>No current alerts. Turn on digests in a request to receive matching listings here.</p></div>}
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

function MatchRow({ match, back }: { match: WantMatch; back: string }) {
  const navigate = useNavigate()
  const command = useTradeCommand()
  const listing = match.listing
  return <li className="panel want-match">
    <div className="want-row"><h3><Link to={listingHref(listing)} state={{ from: back }}>{listing.title}</Link></h3><strong>{price(listing.priceMinor)}</strong></div>
    <p className="subtle">{titleCase(listing.condition)} · {listing.pickupArea}{match.distanceKm !== null && ' · ' + match.distanceKm.toLocaleString('en-AU', { maximumFractionDigits: 1 }) + ' km away'}</p>
    <ul className="want-reasons" aria-label="Why this listing matches">{match.reasons.filter((reason) => reason !== listing.pickupArea).map((reason) => <li key={reason}>{reason}</li>)}</ul>
    <button type="button" className="button" disabled={command.pending || command.conflict} onClick={async () => {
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

  return <li className="panel want-seller-card">
    <div className="want-row"><h3>{target.categories.join(' · ') || 'Buyer request'}</h3><strong>{price(target.minPriceMinor)} – {price(target.maxPriceMinor)}</strong></div>
    <p className="subtle">{target.conditions.map(titleCase).join(' · ')} · <time dateTime={target.deadline}>{dateTime(target.deadline)}</time></p>
    {listing && <div className="want-seller-action">
      <label>Your eligible listings<select value={listing.id} disabled={pending} onChange={(event) => setSelection(event.target.value)}>
        {choices.map(({ listing: option }) => <option key={option.id} value={option.id}>{option.title} · {price(option.priceMinor)}</option>)}
      </select></label>
      <button type="button" className="button primary" disabled={pending} onClick={() => void propose()}>{pending ? 'Sending…' : 'Propose listing'}</button>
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
    {[...groups].map(([id, matches]) => <section className="panel want-digest-group" key={id}>
      <div className="want-row"><h3>{matches[0].requestTitle}</h3><Link className="button" to={requestLink(id)}>View request</Link></div>
      <ul>{matches.map(({ match, createdAt }) => <li key={match.listing.id} className="want-row">
        <div><Link to={listingHref(match.listing)} state={{ from: wantPath + '?view=digest' }}>{match.listing.title}</Link><p className="subtle">{match.listing.pickupArea} · <time dateTime={createdAt}>{dateTime(createdAt)}</time></p></div>
        <strong>{price(match.listing.priceMinor)}</strong>
      </li>)}</ul>
    </section>)}
  </div>
}
