import { TrustTradePanel } from './TrustCasework'
import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, NavLink, useParams } from 'react-router-dom'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { api, ApiError, currentSessionGeneration, dateTime, explain, price, queryClient, useSession } from './api'
import { accessKey, titleCase } from './catalogue'
import { currentRoomProjection, readRoomDraft, writeRoomDraft } from './room-domain'
import type { MessagePage, Room, RoomDraft, RoomMessage, RoomPage } from './room-domain'
import { NegotiationPanel, OfferTerms, TradeEvents, TradePanel } from './trade-actions'
import type { Negotiation, Trade } from './trade-domain'
import { useTradePages } from './trade-domain'
import { TradePageMore } from './trade-pagination'
import type { PhotoUpload, ReadCursor, RoomMessageInput, RoomPresence } from './trade-wire.generated'
import { Icon, Modal, PageIntro, Photo, SignInLink, Status } from './ui'

const roomPath = (id: string) => '/rooms/' + encodeURIComponent(id)
const roomKey = (identity: string, id: string) => ['room', identity, id]
const messageKey = (identity: string, id: string) => ['room-messages', identity, id]

export function Rooms() {
  const session = useSession()
  const identity = accessKey(session.data?.viewer)
  const [before, setBefore] = useState('')
  const records = useQuery({
    queryKey: ['rooms', identity, before],
    queryFn: ({ signal }) => api<RoomPage>('/me/rooms?limit=30' + (before ? '&before=' + encodeURIComponent(before) : ''), { signal }),
    enabled: !!session.data?.viewer, refetchInterval: 5000,
  })
  if (session.isPending) return <Status>Loading account</Status>
  if (!session.data?.viewer) return <section className="empty-panel narrow"><h1>Deal Rooms</h1><p>Sign in to see your private Deal Rooms.</p><SignInLink destination="/rooms" /></section>
  const rows = records.isSuccess ? records.data.rooms : []
  const next = records.isSuccess ? records.data.nextBefore : null
  return <section className="narrow workspace-page">
    <PageIntro title="Deal Rooms" description="Follow private conversations and offers for your listings." />
    <DealNavigation />
    {records.isPending && <Status>Loading Deal Rooms</Status>}
    {records.isError && <Status tone="danger">{explain(records.error)}</Status>}
    {records.isSuccess && !rows.length && <div className="panel form-stack"><h2>No Deal Rooms yet</h2><p>Open an eligible listing to start a conversation with the seller.</p><Link className="button" to="/">Browse listings</Link></div>}
    <ul className="offers-list">{rows.map((room) => <li className="panel offer-card" key={room.id}>
      <div className="form-stack"><h2><Link to={roomPath(room.id)}>{room.title}</Link></h2><p>{room.counterpartName}</p><p className="subtle">Updated {dateTime(room.updatedAt)}</p></div>
      {room.unreadCount > 0 && <span className="label-pill">{room.unreadCount} unread</span>}
    </li>)}</ul>
    {(next || before) && <div className="pagination">{before && <button className="button" onClick={() => setBefore('')}>Newest Deal Rooms</button>}{next && <button className="button" onClick={() => setBefore(next)}>Older Deal Rooms</button>}</div>}
  </section>
}

export function DealNavigation() {
  return <nav aria-label="Deal navigation" className="button-row deal-nav">
    <NavLink className="button" to="/offers">Offers</NavLink><NavLink className="button" to="/rooms">Deal Rooms</NavLink><NavLink className="button" to="/trades">Trade history</NavLink><NavLink className="button" to="/inbox">Inbox</NavLink>
  </nav>
}

export function DealRoom() {
  const { id = '' } = useParams()
  const { data, isPending } = useSession()
  const viewer = data?.viewer
  const identity = accessKey(viewer)
  const room = useQuery({
    queryKey: roomKey(identity, id), queryFn: ({ signal }) => api<Room>(roomPath(id), { signal }),
    enabled: !!viewer, refetchInterval: 5000,
  })

  useEffect(() => {
    if (room.error instanceof ApiError && [403, 404].includes(room.error.status)) writeRoomDraft(identity, id, null)
  }, [identity, id, room.error])

  if (isPending) return <Status>Loading account</Status>
  if (!viewer) return <section className="empty-panel narrow"><h1>Deal Room</h1><p>Sign in and open a room you participate in.</p><SignInLink destination={roomPath(id)} /></section>
  if (room.isPending) return <Status>Loading Deal Room</Status>
  if (!room.data || room.isError) return <section className="empty-panel narrow"><h1>Deal Room unavailable</h1><p>Check the link or choose an available room.</p><Link className="button" to="/rooms">Your Deal Rooms</Link></section>
  return <RoomWorkspace key={identity + '/' + id} room={room.data} identity={identity} viewerId={viewer.id} csrf={data?.csrfToken} />
}

function roomGuidance(trade: Trade | undefined, offer: Negotiation | undefined, hasTrade: boolean, canSend: boolean) {
  if (trade) {
    if (trade.disputeHold || trade.restrictionHold) return 'Check your Inbox for the outcome of the trade review.'
    if (trade.origin === 'LEGACY') return 'Review the available details of this earlier trade.'
    if (trade.state === 'COMPLETED') return 'Your completed exchange is recorded in the timeline.'
    if (trade.state === 'CANCELLED' || trade.state === 'EXPIRED') {
      if (!offer || offer.state !== 'OPEN') return 'This reservation has ended. You can review its timeline.'
    } else {
      if (trade.allowedActions.includes('complete')) return 'After collecting the item, review the receipt confirmation.'
      if (trade.state === 'HANDOFF_REPORTED') return 'Check the timeline for the buyer’s receipt confirmation.'
      if (trade.allowedActions.includes('confirm-meeting')) return 'Review the pickup proposal and confirm a time that works.'
      if (trade.confirmedMeeting) return 'Your agreed pickup is recorded in the transaction details.'
      if (trade.meeting?.status === 'PROPOSED') return 'Check back for a response to the pickup proposal.'
      if (trade.allowedActions.includes('propose-meeting')) return 'Choose a public pickup point and propose a time.'
      return 'Review the reservation and its available actions.'
    }
  }
  if (hasTrade && !trade) return 'Check the transaction details for the current reservation.'
  if (offer?.state === 'OPEN') return offer.addresseeSide === offer.side
    ? 'Review the current offer and choose your response.' : 'Your proposal is awaiting a response.'
  return canSend ? 'Discuss the item and pickup here before agreeing to a trade.' : 'Review the conversation and available transaction history.'
}

function RoomWorkspace({ room, identity, viewerId, csrf }: { room: Room; identity: string; viewerId: string; csrf?: string }) {
  const path = roomPath(room.id)
  const [askHide, setAskHide] = useState(false)
  const [hiding, setHiding] = useState(false)
  const [actionSlot, setActionSlot] = useState<HTMLDivElement | null>(null)
  const [hideError, setHideError] = useState('')
  const [feedback, setFeedback] = useState('')
  const hideKey = useRef<string | null>(null)
  const canSend = room.allowedActions.includes('send-message')
  const canHide = room.allowedActions.includes('hide')
  useEffect(() => {
    if (!canSend) writeRoomDraft(identity, room.id, null)
  }, [identity, room.id, canSend])
  const offer = useQuery({
    queryKey: ['offer', identity, room.latestOfferId],
    queryFn: ({ signal }) => api<Negotiation>('/me/offers/' + room.latestOfferId, { signal }),
    enabled: !!room.latestOfferId, refetchInterval: 5000,
  })
  const previousOffers = useTradePages<Negotiation>({
    key: ['room-offers', identity, room.id], path: path + '/offers',
    cursor: 'before', pageSize: 5, id: (row) => row.id, enabled: !!room.latestOfferId,
  })
  const trade = useQuery({
    queryKey: ['trade', identity, room.tradeId],
    queryFn: ({ signal }) => api<Trade>('/me/trades/' + room.tradeId, { signal }),
    enabled: !!room.tradeId, refetchInterval: 5000,
  })
  const terminalTrade = trade.isSuccess && ['CANCELLED', 'EXPIRED', 'COMPLETED'].includes(trade.data.state)
  const showOffer = offer.isSuccess && (!trade.isSuccess || (terminalTrade && offer.data.state === 'OPEN'))
  const presence = useQuery({
    queryKey: ['room-presence', identity, room.id],
    queryFn: ({ signal }) => api<RoomPresence>(path + '/presence', { signal }),
    enabled: canSend, refetchInterval: 10000,
  })

  async function hide() {
    if (hiding) return
    hideKey.current ??= crypto.randomUUID()
    setHiding(true)
    const generation = currentSessionGeneration()
    const projection = currentRoomProjection()
    const current = () => generation === currentSessionGeneration() && projection === currentRoomProjection()
    try {
      await api<Room>(path + '/hide', { method: 'POST', body: {}, csrf, idempotencyKey: hideKey.current })
      if (!current()) return
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: roomKey(identity, room.id) }),
        queryClient.invalidateQueries({ queryKey: messageKey(identity, room.id) }),
        queryClient.invalidateQueries({ queryKey: ['rooms', identity] }),
      ])
      if (!current()) return
      setFeedback('Earlier messages are hidden from your view.')
      setAskHide(false)
    } catch (failure) { if (current()) setHideError(explain(failure)) }
    finally { setHiding(false) }
  }

  return <>
    <Link className="back-link" to="/rooms"><Icon name="back" />Your Deal Rooms</Link>
    <PageIntro title={room.title} description={'Deal Room with ' + room.counterpartName}>
      {canSend && <Link className="button" to={'/profiles/' + room.counterpartId + '?role=' + (room.side === 'buyer' ? 'SELLER' : 'BUYER')}>View {room.counterpartName}’s trading reputation</Link>}
      {room.listingId && <Link className="button" to={'/listings/' + room.listingId}>View listing</Link>}
    </PageIntro>
    <section className="room-brief" aria-label="Deal overview">
      <div><span className="room-side-label">{room.side === 'buyer' ? 'Buyer workspace' : 'Seller workspace'}</span>
        <p>{roomGuidance(trade.isSuccess ? trade.data : undefined, showOffer ? offer.data : undefined, !!room.tradeId, canSend)}</p></div>
      <div className="room-actions-slot" ref={setActionSlot} />
      <nav aria-label="Jump within Deal Room">{[['room-thread-heading', 'Conversation'], ['room-transaction-heading', 'Transaction details']].map(([id, label]) =>
        <button key={id} type="button" className="button" onClick={() => document.getElementById(id)?.focus()}>{label}</button>)}</nav>
    </section>
    <div className="deal-layout">
      <section className="panel room-thread" aria-labelledby="room-thread-heading">
        <div className="section-title">
          <div><h2 id="room-thread-heading" tabIndex={-1}>Messages</h2>{presence.isSuccess && presence.data.counterpartOnline && <span className="subtle">{room.counterpartName} is online</span>}</div>
          {canHide && <button className="button" onClick={() => { setAskHide(true); setHideError(''); hideKey.current = null }}>Hide message history</button>}
        </div>
        {feedback && <Status tone="success">{feedback}</Status>}
        <MessageThread key={room.historyHiddenAt ?? ''} room={room} identity={identity} viewerId={viewerId} csrf={csrf} />
        {canSend ? <Composer room={room} identity={identity} csrf={csrf} /> : <Status tone="info">You can read available history. Sending messages is currently unavailable in this room.</Status>}
      </section>
      <aside className="deal-side" aria-label="Offer and trade details">
        <h2 className="deal-side-heading" id="room-transaction-heading" tabIndex={-1}>Transaction details</h2>
        {trade.isSuccess ? <>
          <TradePanel trade={trade.data} inRoom actionSlot={actionSlot} />
          <TrustTradePanel tradeId={trade.data.id} />
          <section className="panel"><h2>Trade timeline</h2><TradeEvents tradeId={trade.data.id} identity={identity} /></section>
        </> : null}
        {showOffer && <NegotiationPanel offer={offer.data} actionSlot={actionSlot} />}
        {room.tradeId && trade.isError && <Status tone="danger">Trade details are currently unavailable.</Status>}
        {!room.tradeId && !room.latestOfferId && room.listingId && canSend && <section className="panel form-stack">
          <h2>No offer yet</h2><p>Ask a question in this room before deciding whether to make an offer.</p>
          {room.side === 'buyer' && <Link className="button primary" to={'/listings/' + room.listingId + '?action=offer'}>Make offer</Link>}
        </section>}
        {!!room.latestOfferId && <section className="panel" aria-label="Offer history"><h2>Offer history</h2>
          {previousOffers.isPending && <Status>Loading offer history</Status>}
          {previousOffers.isError && <Status tone="danger">{explain(previousOffers.error)}</Status>}
          <ol className="record-list">{previousOffers.records.map((revision) => <li key={revision.id}>
            <div><strong>{revision.offerNumber ? 'Offer ' + revision.offerNumber : 'Offer'} · {price(revision.amountMinor, revision.currency)}</strong><span className="record-meta">{titleCase(revision.state)} · {dateTime(revision.expiresAt)}</span><OfferTerms terms={revision.terms} accepted={revision.state === 'ACCEPTED'} /></div>
          </li>)}</ol>
          {previousOffers.isSuccess && <TradePageMore next={previousOffers.hasNextPage} loadedMore={previousOffers.loadedMore}
            loading={previousOffers.isFetchingNextPage} load={() => void previousOffers.fetchNextPage()} noun="offer revisions" />}
        </section>}
      </aside>
    </div>
    {askHide && <Modal title="Hide message history" onClose={() => { if (!hiding) setAskHide(false) }}><div className="form-stack">
      <p>This hides existing messages for you. New messages can still appear, and the other person keeps their history.</p>
      {hideError && <Status tone="danger">{hideError}</Status>}
      <div className="button-row"><button className="button" disabled={hiding} onClick={() => setAskHide(false)}>Back</button><button className="button primary" disabled={hiding} onClick={() => void hide()}>{hiding ? 'Hiding…' : 'Confirm hide'}</button></div>
    </div></Modal>}
  </>
}

function canObserveMessages() {
  return document.visibilityState === 'visible' && !document.querySelector('dialog[open]')
}

function MessageThread({ room, identity, viewerId, csrf }: { room: Room; identity: string; viewerId: string; csrf?: string }) {
  const list = useRef<HTMLDivElement>(null)
  const intent = useRef<'initial' | 'near-bottom' | 'reading'>('initial')
  const scrollAnchor = useRef<{ height: number; offset: number } | null>(null)
  const pendingReads = useRef(new Set<string>())
  const postedReads = useRef(new Set<string>())
  const reading = useRef(false)
  const [readSignal, setReadSignal] = useState(0)
  const [readingEarlier, setReadingEarlier] = useState(false)
  const [errorOlder, setErrorOlder] = useState('')
  const path = roomPath(room.id) + '/messages'
  const messageQuery = useInfiniteQuery({
    queryKey: [...messageKey(identity, room.id), room.historyHiddenAt ?? ''],
    initialPageParam: '',
    queryFn: ({ signal, pageParam }) => api<MessagePage>(path + '?limit=30' + (pageParam ? '&before=' + encodeURIComponent(pageParam) : ''), { signal }),
    getNextPageParam: (page) => page.nextBefore ?? undefined,
    refetchInterval: 5000,
  })
  const loaded = !messageQuery.isError && !!messageQuery.data
  const present = loaded ? messageQuery.data!.pages.flatMap((page) => page.messages) : []
  const ordered = Array.from(new Map(present.map((entry) => [entry.id, entry])).values()).reverse()
  const oldest = ordered[0]?.id
  const newest = ordered.at(-1)?.id

  useEffect(() => {
    const element = list.current
    if (!element) return
    if (scrollAnchor.current) {
      const before = scrollAnchor.current
      element.scrollTop = element.scrollHeight - before.height + before.offset
      scrollAnchor.current = null
      return
    }
    if (intent.current !== 'reading') element.scrollTop = element.scrollHeight
  }, [oldest, newest, loaded])

  useEffect(() => {
    const element = list.current
    if (!element || !loaded || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entries) => {
      if (!canObserveMessages()) return
      let queued = false
      for (const entry of entries) {
        if (!entry.isIntersecting || entry.intersectionRect.height <= 0 || entry.intersectionRect.width <= 0) continue
        // The viewport observer already clips against the scroll panel. Compare with the portion that can fit on screen.
        const viewableHeight = Math.min(entry.boundingClientRect.height, element.clientHeight, window.innerHeight)
        if (entry.intersectionRect.height < viewableHeight * 0.6) continue
        const id = (entry.target as HTMLElement).dataset.messageId
        if (!id || pendingReads.current.has(id) || postedReads.current.has(id)) continue
        pendingReads.current.add(id)
        queued = true
      }
      if (queued) setReadSignal((signal) => signal + 1)
    }, { root: null, threshold: Array.from({ length: 21 }, (_, index) => index / 20) })
    function observeUnread() {
      observer.disconnect()
      if (!canObserveMessages()) { pendingReads.current.clear(); return }
      for (const message of element!.querySelectorAll('[data-unread-inbound]')) observer.observe(message)
      if (pendingReads.current.size) setReadSignal((signal) => signal + 1)
    }
    let observing = true
    function dialogChanging(event: Event) {
      if (event.target instanceof HTMLDialogElement) queueMicrotask(() => { if (observing) observeUnread() })
    }
    observeUnread()
    document.addEventListener('beforetoggle', dialogChanging, true)
    document.addEventListener('visibilitychange', observeUnread)
    window.addEventListener('online', observeUnread)
    return () => {
      observing = false
      observer.disconnect()
      document.removeEventListener('beforetoggle', dialogChanging, true)
      document.removeEventListener('visibilitychange', observeUnread)
      window.removeEventListener('online', observeUnread)
    }
  }, [oldest, newest, loaded, messageQuery.dataUpdatedAt])

  useEffect(() => {
    if (!loaded || reading.current || !csrf || !pendingReads.current.size || !navigator.onLine || !canObserveMessages()) return
    const generation = currentSessionGeneration()
    const projection = currentRoomProjection()
    const current = () => generation === currentSessionGeneration() && projection === currentRoomProjection()
    const handle = window.setTimeout(async () => {
      if (reading.current || !canObserveMessages() || !current()) return
      const messageIds = Array.from(pendingReads.current).slice(0, 100)
      if (!messageIds.length) return
      reading.current = true
      let acknowledged = false
      try {
        await api<Room>(roomPath(room.id) + '/read', {
          method: 'PUT', csrf, body: { messageIds } satisfies ReadCursor,
        })
        if (!current()) return
        for (const id of messageIds) {
          pendingReads.current.delete(id)
          postedReads.current.add(id)
        }
        void queryClient.invalidateQueries({ queryKey: roomKey(identity, room.id) })
        void queryClient.invalidateQueries({ queryKey: ['rooms', identity] })
        void queryClient.invalidateQueries({ queryKey: messageKey(identity, room.id) })
        acknowledged = true
      } catch (failure) {
        if (!current()) return
        if (failure instanceof ApiError && [401, 403, 404, 422].includes(failure.status)) {
          pendingReads.current.clear()
          void queryClient.invalidateQueries({ queryKey: roomKey(identity, room.id) })
        }
      } finally {
        reading.current = false
        if (acknowledged && pendingReads.current.size) setReadSignal((signal) => signal + 1)
      }
    }, 150)
    return () => window.clearTimeout(handle)
  }, [csrf, identity, loaded, readSignal, room.id])

  async function loadEarlier() {
    if (!messageQuery.hasNextPage || messageQuery.isFetchingNextPage) return
    setErrorOlder('')
    if (list.current) scrollAnchor.current = { height: list.current.scrollHeight, offset: list.current.scrollTop }
    try { await messageQuery.fetchNextPage({ throwOnError: true }) }
    catch (failure) { scrollAnchor.current = null; setErrorOlder(explain(failure)) }
  }

  return <>
    {messageQuery.hasNextPage && loaded && <button className="button minimal" type="button" disabled={messageQuery.isFetchingNextPage} onClick={() => void loadEarlier()}>{messageQuery.isFetchingNextPage ? 'Loading older messages…' : 'Load older messages'}</button>}
    {errorOlder && <Status tone="danger">{errorOlder}</Status>}
    <div className="message-scroll" role="region" aria-label="Message history" tabIndex={0} ref={list} onScroll={() => {
      const element = list.current
      if (!element) return
      const earlier = element.scrollHeight - element.scrollTop - element.clientHeight > 48
      intent.current = earlier ? 'reading' : 'near-bottom'
      setReadingEarlier(earlier)
    }}>
      {messageQuery.isPending && <Status>Loading messages</Status>}
      {messageQuery.isError && <Status tone="danger">{explain(messageQuery.error)}</Status>}
      {loaded && !ordered.length && <p className="subtle">No messages in view.</p>}
      <ol className="message-list" aria-label="Messages in chronological order">
        {ordered.map((entry) => <Message key={entry.id} message={entry} own={entry.senderId === viewerId} counterpart={room.counterpartName} roomId={room.id} />)}
      </ol>
    </div>
    {readingEarlier && <button type="button" className="button latest-message" onClick={() => {
      const element = list.current
      if (element) { element.scrollTop = element.scrollHeight; element.focus({ preventScroll: true }) }
    }}>Jump to latest message</button>}
  </>
}

function Message({ message, own, counterpart, roomId }: { message: RoomMessage; own: boolean; counterpart: string; roomId: string }) {
  const attachment = message.attachmentId ? '/api/v2' + roomPath(roomId) + '/media/' + encodeURIComponent(message.attachmentId) : null
  return <li className={'message-bubble' + (own ? ' message-own' : '')} data-unread-inbound={!own && !message.readAt ? true : undefined} data-message-id={message.id}>
    <p className="message-sender">{own ? 'You' : counterpart}</p>
    {message.text && <p className="message-text">{message.text}</p>}
    {attachment && <a className="message-image" href={attachment} target="_blank" rel="noreferrer"><Photo src={attachment} alt="Photo attached to this message" /></a>}
    <p className="message-meta"><time dateTime={message.createdAt}>{dateTime(message.createdAt)}</time>{own && <span>{message.readAt ? 'Read' : 'Sent'}</span>}</p>
  </li>
}

function Composer({ room, identity, csrf }: { room: Room; identity: string; csrf?: string }) {
  const messageInput = useId()
  const [draft, setDraft] = useState<RoomDraft>(() => readRoomDraft(identity, room.id) ?? emptyDraft())
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const lock = useRef(false)

  function save(next: RoomDraft) {
    setDraft(next)
    writeRoomDraft(identity, room.id, next.text || next.attachment || next.uploadedId ? next : null)
  }

  async function send(event: FormEvent) {
    event.preventDefault()
    if (lock.current || (!draft.text.trim() && !draft.attachment && !draft.uploadedId)) return
    lock.current = true
    setWorking(true)
    setError('')
    setSent(false)
    const generation = currentSessionGeneration()
    const projection = currentRoomProjection()
    const current = () => generation === currentSessionGeneration() && projection === currentRoomProjection()
    const path = roomPath(room.id)
    let sending = draft
    try {
      if (sending.attachment && !sending.uploadedId) {
        const form = new FormData()
        form.append('file', sending.attachment)
        const media = await api<PhotoUpload>(path + '/media', { method: 'POST', body: form, csrf, idempotencyKey: sending.uploadKey })
        if (!current()) return
        sending = { ...sending, uploadedId: media.id }
        save(sending)
      }
      sending = { ...sending, uncertain: true }
      writeRoomDraft(identity, room.id, sending)
      await api<RoomMessage>(path + '/messages', {
        method: 'POST', csrf, idempotencyKey: sending.messageKey,
        body: { text: sending.text.trim(), attachmentId: sending.uploadedId ?? null, clientMessageId: sending.messageKey } satisfies RoomMessageInput,
      })
      if (!current()) return
      save(emptyDraft())
      setSent(true)
      await Promise.all(['room', 'rooms', 'room-messages'].map((key) => queryClient.invalidateQueries({ queryKey: [key, identity] })))
    } catch (failure) {
      if (!current()) return
      const uncertain = !(failure instanceof ApiError) || failure.status >= 500
      const retryUpload = !uncertain && !sending.uploadedId && sending.attachment
      save({ ...sending, uncertain, ...(retryUpload ? { uploadKey: crypto.randomUUID() } : {}) })
      setError(uncertain ? 'Sending could not be confirmed. Retry the same message to check its result.' : explain(failure))
      if (failure instanceof ApiError && [403, 404, 409].includes(failure.status)) void queryClient.invalidateQueries({ queryKey: roomKey(identity, room.id) })
    } finally {
      lock.current = false
      setWorking(false)
    }
  }

  return <form className="form-stack message-composer" onSubmit={send}>
    <div className="message-field">
      <label htmlFor={messageInput}>Message</label>
      <textarea id={messageInput} value={draft.text} onChange={(event) => { setSent(false); save({ ...draft, text: event.target.value }) }} maxLength={2000} rows={2} placeholder="Ask about the item or pickup…" readOnly={working || draft.uncertain} />
    </div>
    {draft.attachment && <div className="button-row"><span className="subtle">Photo selected.</span><button className="button minimal" type="button" disabled={working || draft.uncertain} onClick={() => save({ ...draft, attachment: null, uploadedId: undefined, uploadKey: crypto.randomUUID() })}>Remove photo</button></div>}
    {sent && <Status tone="success">Message sent.</Status>}
    {error && <Status tone={draft.uncertain ? 'warning' : 'danger'}>{error}</Status>}
    <div className="button-row">
      <label className="button room-attachment"><Icon name="photo" />Attach photo<input className="sr-only" type="file" aria-label="Attach photo" accept="image/jpeg,image/png,image/webp" disabled={working || draft.uncertain} onChange={(event) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 8 * 1024 * 1024) { setError('Choose a JPEG, PNG or WebP photo of 8 MB or smaller.'); return }
        setError('')
        save({ ...draft, attachment: file, uploadedId: undefined, uploadKey: crypto.randomUUID() })
      }} /></label>
      <button className="button primary" type="submit" disabled={working || (!draft.text.trim() && !draft.attachment && !draft.uploadedId)}>{working ? 'Sending…' : draft.uncertain ? 'Retry same message' : 'Send message'}</button>
    </div>
  </form>
}

function emptyDraft(): RoomDraft {
  return { text: '', attachment: null, uploadKey: crypto.randomUUID(), messageKey: crypto.randomUUID(), uncertain: false }
}
