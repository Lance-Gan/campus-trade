import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api, dateTime, explain, price, queryClient, useSession } from './api'
import type { Community } from './api'
import { accessKey, listingHref, pickZone, savedHref, titleCase } from './catalogue'
import type { Listing, SavedSearch } from './catalogue'
import { BundleManifest } from './listing-bundles'
import { ListingCard } from './discovery'
import { Icon, Modal, PageIntro, Photo, SignInLink, Status } from './ui'

export function Saved() {
  const session = useSession()
  const viewer = session.data?.viewer
  const identity = accessKey(viewer)
  const [view, setView] = useState<'listings' | 'searches' | 'alerts'>('listings')
  const [working, setWorking] = useState('')
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [removing, setRemoving] = useState<SavedSearch | null>(null)
  const favorites = useQuery({ queryKey: ['favorites', identity], queryFn: ({ signal }) => api<{ items: Listing[] }>('/me/favorites', { signal }), enabled: !!viewer && view === 'listings', refetchInterval: 5000 })
  const searches = useQuery({ queryKey: ['saved-searches', identity], queryFn: ({ signal }) => api<{ items: SavedSearch[] }>('/me/saved-searches', { signal }), enabled: !!viewer && view === 'searches' })
  const alerts = useQuery({ queryKey: ['search-alerts', identity], queryFn: ({ signal }) => api<{ items: { searchId: string; listing: Listing; createdAt: string }[] }>('/me/search-alerts', { signal }), enabled: !!viewer && view === 'alerts', refetchInterval: 5000 })
  const current = view === 'listings' ? favorites : view === 'searches' ? searches : alerts
  if (session.isPending) return <Status>Loading saved items</Status>
  if (!viewer) return <section className="empty-panel narrow"><h1>Saved</h1><p>Sign in to save listings and get alerts for searches you follow.</p><SignInLink destination="/saved" /></section>

  async function change(search: SavedSearch, method: 'PATCH' | 'DELETE') {
    setError('')
    setFeedback('')
    setWorking(search.id)
    try {
      await api('/me/saved-searches/' + search.id, { method, csrf: session.data?.csrfToken, body: method === 'PATCH' ? { alerts: !search.alerts } : undefined })
      await Promise.all([searches.refetch(), queryClient.invalidateQueries({ queryKey: ['search-alerts'] })])
      setRemoving(null)
      setFeedback(method === 'DELETE' ? 'Search removed.' : search.alerts ? 'Alerts turned off.' : 'Alerts turned on.')
    } catch (failure) { setError(explain(failure)) }
    finally { setWorking('') }
  }

  return <>
    <PageIntro title="Saved" description="Revisit items and manage your saved searches and match alerts." />
    <div className="segmented" role="group" aria-label="Saved workspace">{([['listings', 'Saved listings'], ['searches', 'Saved searches'], ['alerts', 'Search alerts']] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={view === key} onClick={() => { setView(key); setFeedback(''); setError('') }}>{label}</button>)}</div>
    {current.isPending && <Status>Loading saved results</Status>}
    {current.isError && <Status tone="danger">{explain(current.error)}</Status>}
    {error && !removing && <Status tone="danger">{error}</Status>}
    {feedback && <Status tone="success">{feedback}</Status>}
    {current.isSuccess && !current.data.items.length && <section className="empty-panel"><Icon name={view === 'listings' ? 'heart' : 'notification'} size="medium" /><h2>{view === 'listings' ? 'No saved listings yet' : view === 'searches' ? 'No saved searches yet' : 'No new match alerts'}</h2><p>{view === 'alerts' ? 'Opt in from a saved search to see alerts about new eligible listings here.' : 'Browse the marketplace to find items or searches worth saving.'}</p><Link className="button" to="/">Browse Explore</Link></section>}
    {view === 'listings' && <div className="card-grid">{(!favorites.isError ? favorites.data?.items : [])?.map((listing) => <ListingCard listing={listing} key={listing.id} />)}</div>}
    {view === 'searches' && <ul className="offers-list">{(searches.isSuccess ? searches.data.items : []).map((search) => <li className="panel offer-card" key={search.id}>
      <div><h2><Link to={savedHref(search)}>{search.name}</Link></h2><p>{titleCase(search.scope)} · {search.alerts ? 'Alerts on' : 'Alerts off'}</p></div>
      <div className="button-row"><button type="button" className="button" aria-pressed={search.alerts} disabled={!!working} onClick={() => void change(search, 'PATCH')}>{search.alerts ? 'Turn alerts off' : 'Turn alerts on'}</button><button type="button" className="button" onClick={() => { setError(''); setRemoving(search) }}>Remove search</button></div>
    </li>)}</ul>}
    {view === 'alerts' && <ul className="offers-list">{(!alerts.isError ? alerts.data?.items : [])?.map(({ searchId, listing, createdAt }) => <li className="panel offer-card" key={searchId + listing.id + createdAt}><div><h2><Link to={listingHref(listing)}>{listing.title}</Link></h2><p>{pickZone(listing.pickupZone)} · {price(listing.priceMinor, listing.currency)}</p><p className="subtle">Matched {dateTime(createdAt)}</p></div></li>)}</ul>}
    {removing && <Modal title="Remove saved search" onClose={() => setRemoving(null)}><div className="form-stack"><p>Remove “{removing.name}” and stop future match alerts for it?</p>{error && <Status tone="danger">{error}</Status>}<div className="button-row"><button className="button" onClick={() => setRemoving(null)}>Cancel</button><button className="button danger-button" disabled={!!working} onClick={() => void change(removing, 'DELETE')}>Confirm removal</button></div></div></Modal>}
  </>
}

interface ReviewEntry {
  id: string
  revision: number
  title: string
  communityId?: string | null
  demo: boolean
  assignedToMe: boolean
  assigned: boolean
  editorial: string
}

export function ReviewQueue() {
  const session = useSession()
  const viewer = session.data?.viewer
  const navigate = useNavigate()
  const queue = useQuery({ queryKey: ['review', accessKey(viewer)], queryFn: ({ signal }) => api<{ items: ReviewEntry[] }>('/review/listings', { signal }), enabled: !!viewer?.staff })
  const [error, setError] = useState('')
  const [working, setWorking] = useState('')
  const [assignment, setAssignment] = useState('all')
  const rows = queue.isSuccess ? queue.data.items.filter(item => assignment === 'all' || (assignment === 'mine' ? item.assignedToMe : !item.assigned)) : []
  if (session.isPending) return <Status>Loading access</Status>
  if (!viewer?.staff) return <section className="empty-panel narrow"><h1>Listing review</h1><p>This workspace is available to authorised moderators.</p><Link className="button" to="/">Browse Explore</Link></section>
  return <>
    <PageIntro title="Listing review" description="Review assigned listings before they appear in discovery."><div className="button-row"><Link className="button" to="/review/memberships">Membership review</Link><Link className="button" to="/review/trade-cases">Trade cases</Link></div></PageIntro>
    {queue.isPending && <Status>Loading review queue</Status>}
    {queue.isError && <Status tone="danger">{explain(queue.error)}</Status>}
    {error && <Status tone="danger">{error}</Status>}
    {queue.isSuccess && !queue.data.items.length && <div className="empty-panel"><Icon name="check" size="medium" /><h2>No listings need review</h2><button className="button" onClick={() => void queue.refetch()}>Refresh queue</button></div>}
    {queue.isSuccess && !!queue.data.items.length && <div className="record-filter"><label>Listing assignments<select value={assignment} onChange={event => setAssignment(event.target.value)}><option value="all">All assignments</option><option value="mine">Assigned to me</option><option value="unassigned">Available to review</option></select></label><output>{rows.length} matching</output></div>}
    {queue.isSuccess && !!queue.data.items.length && !rows.length && <Status>No listings match this assignment.</Status>}
    <ul className="offers-list">{rows.map((entry) => <li className="panel offer-card" key={entry.id}>
      <div><div className="tag-row"><span className="label-pill">{titleCase(entry.editorial)}</span>{entry.demo && <span className="demo-tag">Demo listing</span>}</div><h2>{entry.title}</h2></div>
      {entry.assignedToMe ? <Link className="button primary" to={'/review/' + entry.id}>Review listing</Link> : entry.assigned ? <span>Assigned to another moderator</span> : <button className="button" disabled={!!working} onClick={async () => {
        setWorking(entry.id)
        setError('')
        try {
          await api('/review/listings/' + entry.id + '/assign', { method: 'POST', revision: entry.revision, csrf: session.data?.csrfToken, body: {} })
          await queue.refetch()
          navigate('/review/' + entry.id)
        } catch (failure) { setError(explain(failure)); await queue.refetch() }
        finally { setWorking('') }
      }}>{working === entry.id ? 'Assigning…' : 'Assign to me'}</button>}
    </li>)}</ul>
  </>
}

export function ReviewListing() {
  const { id = '' } = useParams()
  const session = useSession()
  const viewer = session.data?.viewer
  const item = useQuery({ queryKey: ['review-item', accessKey(viewer), id], queryFn: ({ signal }) => api<Listing>('/review/listings/' + encodeURIComponent(id), { signal }), enabled: !!viewer?.staff })
  const [decision, setDecision] = useState<'approve' | 'reject' | 'takedown' | null>(null)
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  if (session.isPending || (viewer?.staff && item.isPending)) return <Status>Loading review</Status>
  if (item.isError || !item.data || !viewer?.staff) return <section className="empty-panel"><h1>Review unavailable</h1><Link className="button" to="/review">Back to listing review</Link></section>
  const listing = item.data

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!decision || pending) return
    const reason = String(new FormData(event.currentTarget).get('reason')).trim()
    if (decision !== 'approve' && !reason) { setError('Enter a reason for the seller.'); return }
    setError('')
    setPending(true)
    try {
      const updated = await api<Listing>('/review/listings/' + id + '/' + decision, { method: 'POST', body: { reason }, revision: listing.revision, csrf: session.data?.csrfToken })
      queryClient.setQueryData(['review-item', accessKey(viewer), id], updated)
      await Promise.all(['review', 'listings', 'listing', 'studio'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
      setFeedback(decision === 'approve' ? 'Listing approved.' : decision === 'reject' ? 'Listing rejected. The seller can see your reason.' : 'Listing removed from public discovery.')
      setDecision(null)
    } catch (failure) { setError(explain(failure)); await item.refetch() }
    finally { setPending(false) }
  }

  return <section className="narrow">
    <Link className="back-link" to="/review"><Icon name="back" />Listing review</Link>
    <PageIntro title={listing.title} description={'Seller · ' + listing.seller.displayName}><span className="label-pill">{titleCase(listing.editorial)}</span></PageIntro>
    {feedback && <Status tone="success">{feedback}</Status>}
    <section className="panel form-stack">
      <BundleManifest items={listing.bundleItems} photos={listing.photos} />
      {listing.photos.length > 0 && <div className="review-photos">{listing.photos.map((photo, index) => <div key={photo.id}><Photo src={photo.url} alt={'Listing photo ' + (index + 1)} /></div>)}</div>}
      <dl className="detail-attributes"><div><dt>Price</dt><dd>{price(listing.priceMinor, listing.currency)}</dd></div><div><dt>Condition</dt><dd>{titleCase(listing.condition)}</dd></div><div><dt>Pickup area</dt><dd>{pickZone(listing.pickupZone)}</dd></div><div><dt>Audience</dt><dd>{titleCase(listing.scope)}</dd></div></dl>
      <h2>Description</h2><p>{listing.description}</p><h2>Reported defects</h2><p>{listing.defects}</p>
      <div className="button-row">{listing.editorial === 'pending' && <><button className="button primary" onClick={() => { setDecision('approve'); setError('') }}>Approve listing</button><button className="button danger-button" onClick={() => { setDecision('reject'); setError('') }}>Reject listing</button></>}{listing.editorial === 'approved' && <button className="button danger-button" onClick={() => { setDecision('takedown'); setError('') }}>Take down listing</button>}</div>
    </section>
    {decision && <Modal title={decision === 'takedown' ? 'Take down listing' : titleCase(decision) + ' listing'} onClose={() => setDecision(null)}><form className="form-stack" onSubmit={submit}>
      <label>{decision === 'approve' ? 'Review note (optional)' : 'Reason for the seller'}<textarea name="reason" rows={3} maxLength={500} required={decision !== 'approve'} /></label>
      {error && <Status tone="danger">{error}</Status>}
      <div className="button-row"><button className="button" type="button" onClick={() => setDecision(null)}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Applying decision…' : 'Confirm ' + (decision === 'takedown' ? 'takedown' : decision === 'approve' ? 'approval' : 'rejection')}</button></div>
    </form></Modal>}
  </section>
}

interface MembershipRequest {
  accountId: string
  displayName: string
  status: string
  evidenceClass?: string | null
  expiresAt?: string | null
}

export function MembershipAdmin() {
  const session = useSession()
  const viewer = session.data?.viewer
  const identity = accessKey(viewer)
  const [community, setCommunity] = useState('')
  const [selected, setSelected] = useState<MembershipRequest | null>(null)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [working, setWorking] = useState(false)
  const communities = useQuery({
    queryKey: ['communities', identity],
    queryFn: ({ signal }) => api<Community[]>('/communities', { signal }),
    enabled: !!viewer?.staff,
  })
  const queue = useQuery({
    queryKey: ['membership-review', identity, community],
    queryFn: ({ signal }) => api<MembershipRequest[]>('/staff/memberships/' + community, { signal }),
    enabled: !!viewer?.staff && !!community,
  })
  if (session.isPending) return <Status>Loading moderator access</Status>
  if (!viewer?.staff) return <section className="empty-panel narrow"><h1>Membership review</h1><p>This workspace is available to authorised moderators.</p><Link className="button" to="/">Browse Explore</Link></section>

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected) return
    const form = new FormData(event.currentTarget)
    const granting = selected.status === 'requested'
    setWorking(true)
    setError('')
    try {
      await api('/staff/memberships/' + community + '/' + selected.accountId, {
        method: 'POST', csrf: session.data?.csrfToken,
        body: granting ? { action: 'approve', durationDays: Number(form.get('duration')) } : { action: 'revoke' },
      })
      await queue.refetch()
      setSelected(null)
      setFeedback(granting ? 'Membership approved.' : 'Membership access revoked.')
    } catch (failure) { setError(explain(failure)) }
    finally { setWorking(false) }
  }

  return <>
    <Link className="back-link" to="/review"><Icon name="back" />Listing review</Link>
    <PageIntro title="Membership review" description="Review requests within your assigned community." />
    <div className="panel form-stack">
      <label>Review community<select value={community} onChange={(event) => { setCommunity(event.target.value); setFeedback('') }}>
        <option value="">Choose a community</option>
        {communities.data?.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}{entry.demo ? ' (demo)' : ''}</option>)}
      </select></label>
      {communities.isError && <Status tone="danger">{explain(communities.error)}</Status>}
      {feedback && <Status tone="success">{feedback}</Status>}
      {community && queue.isPending && <Status>Loading memberships</Status>}
      {queue.isError && <Status tone="danger">Membership review is unavailable for this community.</Status>}
      {queue.isSuccess && !queue.data.length && <p>No requests or active memberships in this queue.</p>}
      <ul className="record-list">{queue.data?.map((member) => <li key={member.accountId}>
        <div><strong>{member.displayName}</strong><span className="record-meta">{titleCase(member.status)}{member.evidenceClass ? ' · ' + titleCase(member.evidenceClass) : ''}{member.expiresAt ? ' · Expires ' + dateTime(member.expiresAt) : ''}</span></div>
        <button className="button" onClick={() => { setSelected(member); setError('') }}>{member.status === 'requested' ? 'Review request' : 'Revoke access'}</button>
      </li>)}</ul>
    </div>
    {selected && <Modal title={selected.status === 'requested' ? 'Approve membership' : 'Revoke membership'} onClose={() => setSelected(null)}>
      <form className="form-stack" onSubmit={submit}>
        <p>{selected.displayName} · {communities.data?.find((entry) => entry.id === community)?.name}</p>
        {selected.status === 'requested' ? <><p>{viewer.demo ? 'This approval grants synthetic campus access only.' : 'Approve only after checking the applicant’s institutional affiliation.'}</p><label>Membership duration (days)<input name="duration" type="number" min="1" max="365" defaultValue="90" required /></label></> : <p>Future campus-only discovery and new interactions will be unavailable to this member. Existing permitted obligations remain available.</p>}
        {error && <Status tone="danger">{error}</Status>}
        <div className="button-row"><button className="button" type="button" onClick={() => setSelected(null)}>Cancel</button><button className="button primary" disabled={working}>{working ? 'Saving decision…' : selected.status === 'requested' ? 'Confirm membership approval' : 'Confirm access revocation'}</button></div>
      </form>
    </Modal>}
  </>
}
