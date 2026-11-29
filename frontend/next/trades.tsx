import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { amountToMinor, api, ApiError, dateTime, explain, price, queryClient, useSession } from './api'
import type { Offer } from './api'
import { accessKey, listingHref, pickZone, titleCase } from './catalogue'
import type { Listing } from './catalogue'
import { Icon, Modal, PageIntro, Photo, SignInLink, Status, Unavailable } from './ui'
import { confirmBrowseDeparture } from './navigation'

function useListing(id: string, demo: boolean) {
  const { data } = useSession()
  return useQuery({
    queryKey: ['listing', accessKey(data?.viewer), id, demo],
    queryFn: ({ signal }) => api<Listing>('/listings/' + encodeURIComponent(id) + (demo ? '?demo=true' : ''), { signal }),
    refetchInterval: 5000,
  })
}

export function ListingDetail() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const session = useSession()
  const viewer = session.data?.viewer
  const demo = params.get('demo') === 'true'
  const resource = useListing(id, demo)
  const [index, setIndex] = useState(0)
  const [mode, setMode] = useState<'offer' | null>(null)
  const [feedback, setFeedback] = useState('')
  const [favoritePending, setFavoritePending] = useState(false)
  const [favoriteError, setFavoriteError] = useState('')
  const viewed = useRef<string | null>(null)
  const listed = resource.data
  const autoOffer = params.get('action') === 'offer'
  const back = (location.state as { from?: string } | null)?.from ?? (demo ? '/campus' : '/')

  useEffect(() => { confirmBrowseDeparture(id) }, [id])

  useEffect(() => {
    if (!viewer || !listed || demo || viewed.current === viewer.id + id) return
    viewed.current = viewer.id + id
    void api('/listings/' + id + '/views', { method: 'POST', csrf: session.data?.csrfToken }).catch(() => undefined)
  }, [id, viewer, listed, demo, session.data?.csrfToken])

  if (resource.isPending) return <Status>Loading listing</Status>
  if (resource.error instanceof ApiError && [403, 404].includes(resource.error.status)) return <Unavailable />
  if (!listed || resource.isError) return <section className="empty-panel"><h1>Listing could not be loaded</h1><Status tone="danger">{explain(resource.error)}</Status><button className="button" onClick={() => void resource.refetch()}>Try again</button></section>
  const safeIndex = Math.min(index, Math.max(0, listed.photos.length - 1))
  const offerAllowed = !demo && !listed.reserved && !listed.sold && listed.seller.id !== viewer?.id && (!viewer || listed.allowedActions.includes('offer'))
  const isOwner = viewer?.id === listed.seller.id
  const href = listingHref(listed, demo)

  async function favorite() {
    const listing = listed!
    setFavoritePending(true)
    setFavoriteError('')
    try {
      await api('/me/favorites/' + listing.id, {
        method: listing.favorite ? 'DELETE' : 'PUT',
        csrf: session.data?.csrfToken,
      })
      await Promise.all([resource.refetch(), queryClient.invalidateQueries({ queryKey: ['favorites'] }), queryClient.invalidateQueries({ queryKey: ['listings'] })])
    } catch (error) { setFavoriteError(explain(error)) }
    finally { setFavoritePending(false) }
  }

  return <div className="detail-page">
    <Link to={back} className="back-link"><Icon name="back" />Back to listings</Link>
    <div className="detail-grid">
      <section aria-label="Item photos" className="gallery">
        <div className="detail-image"><Photo src={listed.photos[safeIndex]?.url} alt={listed.title + ' · photo ' + (safeIndex + 1)} eager /></div>
        {listed.photos.length > 1 && <div className="gallery-choices" aria-label="Choose an item photo">{listed.photos.map((photo, photoIndex) => <button className="gallery-thumb" key={photo.id} type="button" aria-pressed={safeIndex === photoIndex} aria-label={'Show photo ' + (photoIndex + 1)} onClick={() => setIndex(photoIndex)}><Photo src={photo.thumbnailUrl ?? photo.url} alt="" /></button>)}</div>}
      </section>
      <section className="detail-copy">
        <div className="tag-row"><span className="label-pill">{titleCase(listed.condition)}</span>{listed.scope === 'campus' && <span className="label-pill">Campus only</span>}{listed.demo && <span className="demo-tag">Demo listing</span>}</div>
        <h1>{listed.title}</h1>
        <strong className="detail-price">{price(listed.priceMinor, listed.currency)} <span>{listed.currency}</span></strong>
        <p className="detail-pickup"><Icon name="pin" />{pickZone(listed.pickupZone)}</p>
        {listed.availableUntil && <p className="subtle">Pickup by {dateTime(listed.availableUntil)}</p>}
        {listed.description && <section className="detail-section"><h2>About this item</h2><p>{listed.description}</p></section>}
        <section className="detail-section"><h2>Reported defects</h2><p>{listed.defects || 'No defects were described by the seller.'}</p></section>
        {Object.entries(listed.attributes).length > 0 && <dl className="detail-attributes">{Object.entries(listed.attributes).map(([key, value]) => <div key={key}><dt>{titleCase(key)}</dt><dd>{value}</dd></div>)}</dl>}
        <section className="seller-summary">
          <span className="square-icon"><Icon name="account" /></span>
          <div><h2>{demo ? listed.seller.displayName : <Link to={'/profiles/' + listed.seller.id}>{listed.seller.displayName}</Link>}</h2>
            <p>{listed.seller.evidenceCount ? listed.seller.evidenceCount + ' verified trades' : 'New member · 0 verified trades'}</p>
            {!listed.seller.evidenceCount && <p>Not enough trading history</p>}
          </div>
        </section>
        {listed.sold && <Status>This item has been sold.</Status>}
        {listed.reserved && !listed.sold && <Status tone="info">This item is reserved.</Status>}
        {feedback && <Status tone="success">{feedback} <Link to="/offers">View your offers</Link></Status>}
        {favoriteError && <Status tone="danger">{favoriteError}</Status>}
        <div className="button-row detail-actions">
          {offerAllowed && !feedback && (viewer
            ? <button className="button primary" type="button" onClick={() => setMode('offer')}><Icon name="tag" />Make offer</button>
            : <SignInLink destination={href + '?action=offer'}>Make offer</SignInLink>)}
          {!demo && !isOwner && (!viewer || listed.allowedActions.includes('favorite')) && (viewer ? <button type="button" className="button" aria-pressed={listed.favorite} disabled={favoritePending} onClick={() => void favorite()}><Icon name={listed.favorite ? 'filledHeart' : 'heart'} />{listed.favorite ? 'Saved' : 'Save listing'}</button> : <Link className="button" to={'/sign-in?returnTo=' + encodeURIComponent(href)}><Icon name="heart" />Save listing</Link>)}
          {isOwner && <Link className="button" to={'/studio/' + listed.id}>Manage listing</Link>}
          <Link className="button" to={'/listings/' + listed.id + '/demo-room' + (demo ? '?demo=true' : '')}><Icon name="chat" />Preview Deal Room</Link>
        </div>
      </section>
    </div>
    {offerAllowed && viewer && (mode === 'offer' || autoOffer) && !feedback && <ProposeOffer listing={listed} csrf={session.data?.csrfToken} close={() => {
      setMode(null)
      if (autoOffer) navigate(href, { replace: true, state: location.state })
      void resource.refetch()
    }} sent={() => {
      setMode(null)
      if (autoOffer) navigate(href, { replace: true, state: location.state })
      setFeedback('Your offer was sent.')
    }} />}
  </div>
}

function ProposeOffer({ listing, csrf, close, sent }: { listing: Listing; csrf?: string; close: () => void; sent: () => void }) {
  const [input, setInput] = useState((listing.priceMinor / 100).toFixed(2))
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const request = useRef<{ key: string; amount: number; revision: number } | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const cents = amountToMinor(input)
    if (cents === null) {
      setError('Enter a valid amount in AUD with up to two decimal places.')
      return
    }
    if (pending) return
    if (!request.current || request.current.amount !== cents) request.current = { key: crypto.randomUUID(), amount: cents, revision: listing.revision }
    const mutation = request.current
    setError('')
    setPending(true)
    try {
      await api<Offer>('/listings/' + listing.id + '/offers', {
        method: 'POST', csrf, revision: mutation.revision, idempotencyKey: mutation.key, body: { amountMinor: mutation.amount },
      })
      void queryClient.invalidateQueries({ queryKey: ['offers'] })
      sent()
    } catch (failure) {
      if (!(failure instanceof ApiError) || failure.status >= 500) {
        setUncertain(true)
        setError('The connection ended before the offer was confirmed. Retry the same request or check Your offers.')
      } else {
        setUncertain(false)
        if ([409, 412].includes(failure.status)) {
          await queryClient.invalidateQueries({ queryKey: ['listing'] })
          request.current = null
        }
        setError(explain(failure))
      }
    } finally { setPending(false) }
  }

  return <Modal title="Make an offer" onClose={close}>
    <form className="form-stack" onSubmit={submit}>
      <div className="offer-summary"><strong>{listing.title}</strong><span>Listed at {price(listing.priceMinor, listing.currency)}</span></div>
      <label>Offer amount (AUD)<input value={input} minLength={1} maxLength={10} required inputMode="decimal" readOnly={uncertain || pending} onChange={(event) => setInput(event.target.value)} /></label>
      <p>Only one offer can reserve the item. You and the seller arrange pickup separately.</p>
      {error && <Status tone={uncertain ? 'warning' : 'danger'}>{error}</Status>}
      <div className="button-row"><button type="button" className="button" disabled={pending} onClick={close}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Sending offer…' : uncertain ? 'Retry same offer' : 'Send offer'}</button>{uncertain && <Link className="button" to="/offers">Your offers</Link>}</div>
    </form>
  </Modal>
}

export function DemoRoom() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const demo = params.get('demo') === 'true'
  const resource = useListing(id, demo)
  if (resource.isPending) return <Status>Loading Deal Room preview</Status>
  if (!resource.data || resource.isError) return <Unavailable />
  const listing = resource.data
  return <section className="narrow room-preview">
    <Link className="back-link" to={listingHref(listing, demo)}><Icon name="back" />Back to item</Link>
    <PageIntro title="Deal Room preview" description="See how a local offer turns into a reserved pickup."><span className="demo-tag">Read-only demo</span></PageIntro>
    <Status tone="info">This is a simulated example. It does not send offers or messages.</Status>
    <section className="panel">
      <div className="offer-summary"><h2>{listing.title}</h2><strong>{price(listing.priceMinor, listing.currency)}</strong></div>
      <p className="detail-pickup"><Icon name="pin" />{pickZone(listing.pickupZone)}</p>
      <h2>Example timeline</h2>
      <ol className="trade-timeline">
        <li><span className="square-icon"><Icon name="tag" /></span><div><strong>Buyer makes an offer</strong><p>The offer shows an amount and an expiry so each person knows when action is needed.</p></div></li>
        <li><span className="square-icon"><Icon name="lock" /></span><div><strong>Seller accepts and reserves the item</strong><p>One accepted offer holds the item for that buyer. The listing is no longer open to competing offers.</p></div></li>
        <li><span className="square-icon"><Icon name="pin" /></span><div><strong>Arrange pickup</strong><p>Agree on a public pickup place and time. CampusTrade does not collect payment.</p></div></li>
      </ol>
      <Link className="button primary" to={listingHref(listing, demo)}>Back to listing</Link>
    </section>
  </section>
}

export function Offers() {
  const session = useSession()
  const viewer = session.data?.viewer
  const [observedAt, setObservedAt] = useState(Date.now)
  const [side, setSide] = useState<'ALL' | 'SELLER' | 'BUYER'>('ALL')
  const [selected, setSelected] = useState<Offer | null>(null)
  const [feedback, setFeedback] = useState('')
  const offers = useQuery({
    queryKey: ['offers', accessKey(viewer)],
    queryFn: ({ signal }) => api<Offer[]>('/me/offers', { signal }),
    enabled: !!viewer, refetchInterval: 5000,
  })
  useEffect(() => {
    const timer = window.setInterval(() => setObservedAt(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  if (session.isPending) return <Status>Loading account</Status>
  if (!viewer) return <section className="narrow empty-panel"><h1>Your offers</h1><p>Sign in to see sent and received offers.</p><SignInLink destination="/offers" /></section>
  const visible = (offers.isError ? [] : offers.data ?? []).filter((offer) => side === 'ALL' || offer.side === side)
  return <>
    <PageIntro title="Your offers" description="Track offers you sent, offers you received and reservations." />
    <div className="segmented" aria-label="Offer direction">{([['ALL', 'All offers'], ['SELLER', 'Received'], ['BUYER', 'Sent']] as const).map(([value, label]) => <button type="button" key={value} aria-pressed={side === value} onClick={() => setSide(value)}>{label}</button>)}</div>
    {feedback && <Status tone="success">{feedback}</Status>}
    {offers.isPending && <Status>Loading offers</Status>}
    {offers.isError && <Status tone="danger">{explain(offers.error)}</Status>}
    {offers.isSuccess && visible.length === 0 && <div className="empty-panel"><Icon name="trade" size="medium" /><h2>No offers here yet</h2>{!viewer.staff && <p>Find something nearby and send your first offer.</p>}<Link className="button" to="/">Browse Explore</Link></div>}
    <ul className="offers-list">
      {visible.map((offer) => {
        const accepted = offer.state === 'ACCEPTED' && !!offer.tradeId
        const open = offer.state === 'OPEN' && Date.parse(offer.expiresAt) > observedAt
        return <li className="panel offer-card" key={offer.id}>
          <div><div className="tag-row"><span className="label-pill">{offer.side === 'SELLER' ? 'Received' : 'Sent'}</span><span className={'label-pill ' + (accepted ? 'positive' : '')}>{accepted ? 'Reserved' : offer.state === 'OPEN' && !open ? 'Expired' : titleCase(offer.state)}</span></div>
            <h2>{offer.title}</h2><p className="offer-amount">{price(offer.amountMinor, offer.currency)}</p>
            {accepted ? <><p>{offer.side === 'BUYER' ? 'Reserved for you' : 'Item reserved for the buyer'}</p>{offer.reservationDeadline && <p className="subtle">Reservation deadline {dateTime(offer.reservationDeadline)}</p>}</> : <p className="subtle">Offer expiry {dateTime(offer.expiresAt)}</p>}
          </div>
          {open && offer.side === 'SELLER' && <button className="button primary" onClick={() => setSelected(offer)}>Accept and reserve</button>}
          {accepted && <TradeTimeline tradeId={offer.tradeId!} identity={accessKey(viewer)} />}
        </li>
      })}
    </ul>
    {selected && <AcceptOffer offer={selected} csrf={session.data?.csrfToken} close={() => setSelected(null)} accepted={() => {
      setSelected(null)
      setFeedback('Offer accepted. The item is reserved for this buyer.')
      void offers.refetch()
    }} />}
  </>
}

function AcceptOffer({ offer, csrf, close, accepted }: { offer: Offer; csrf?: string; close: () => void; accepted: () => void }) {
  const key = useRef(crypto.randomUUID())
  const [pending, setPending] = useState(false)
  const [stale, setStale] = useState(false)
  const [error, setError] = useState('')
  async function accept() {
    if (pending) return
    setPending(true)
    setError('')
    try {
      const result = await api<Offer>('/offers/' + offer.id + '/accept', { method: 'POST', csrf, revision: offer.revision, idempotencyKey: key.current, body: {} })
      if (result.state === 'ACCEPTED' && result.tradeId) {
        await Promise.all(['offers', 'listings', 'listing', 'studio'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
        accepted()
      } else setError('The offer is no longer actionable. Close this dialog to see its current status.')
    } catch (failure) {
      if (failure instanceof ApiError && failure.status < 500) {
        setError(explain(failure))
        setStale(true)
        await queryClient.invalidateQueries({ queryKey: ['offers'] })
      } else setError('The result could not be confirmed. Retry sends the original request again.')
    } finally { setPending(false) }
  }
  return <Modal title="Accept and reserve" onClose={close}><div className="form-stack">
    <div className="offer-summary"><strong>{offer.title}</strong><span>{price(offer.amountMinor, offer.currency)}</span></div>
    <p>Accepting gives this buyer the exclusive reservation and closes competing offers. This does not collect payment.</p>
    <p className="subtle">Offer expires {dateTime(offer.expiresAt)}</p>
    {error && <Status tone="danger">{error}</Status>}
    <div className="button-row"><button className="button" type="button" onClick={close}>{stale ? 'Close' : 'Cancel'}</button>{!stale && <button className="button primary" type="button" disabled={pending} onClick={() => void accept()}>{pending ? 'Reserving item…' : 'Confirm reservation'}</button>}</div>
  </div></Modal>
}

interface TradeEvent {
  type: 'TradeReserved.v1' | 'TradeExpired.v1'
  occurredAt: string
}

const tradeEventLabels: Record<TradeEvent['type'], string> = {
  'TradeReserved.v1': 'Item reserved',
  'TradeExpired.v1': 'Reservation expired',
}

function TradeTimeline({ tradeId, identity }: { tradeId: string; identity: string }) {
  const [expanded, setExpanded] = useState(false)
  const record = useQuery({
    queryKey: ['trade-history', identity, tradeId],
    queryFn: ({ signal }) => api<TradeEvent[]>('/me/trades/' + encodeURIComponent(tradeId) + '/events', { signal }),
    enabled: expanded,
  })
  return <div className="trade-record">
    <button className="button" type="button" aria-expanded={expanded} aria-controls={'timeline-' + tradeId} onClick={() => setExpanded(!expanded)}>
      {expanded ? 'Hide trade timeline' : 'View trade timeline'}
    </button>
    <div id={'timeline-' + tradeId} hidden={!expanded}>
      {expanded && record.isPending && <Status>Loading trade timeline</Status>}
      {expanded && record.isError && <Status tone="danger">{explain(record.error)}</Status>}
      {expanded && record.isSuccess && !record.data.length && <p>No trade events are available.</p>}
      {expanded && record.isSuccess && record.data.length > 0 && <ol className="trade-timeline" aria-label="Trade timeline">
        {record.data.map((event) => <li key={event.type + event.occurredAt}>
          <span className="square-icon"><Icon name={event.type === 'TradeReserved.v1' ? 'check' : 'lock'} /></span>
          <div><strong>{tradeEventLabels[event.type] ?? 'Trade status updated'}</strong><p><time dateTime={event.occurredAt}>{dateTime(event.occurredAt)}</time></p></div>
        </li>)}
      </ol>}
    </div>
  </div>
}
