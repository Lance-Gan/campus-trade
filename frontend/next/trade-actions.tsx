import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { queryClient } from './api'
import { amountToMinor, api, currentSessionGeneration, dateTime, explain, price, useSession } from './api'
import { accessKey, australianTimes, getOptions, optionsKey, titleCase } from './catalogue'
import type { CatalogOptions } from './catalogue'
import type { Negotiation, Trade, TradeEvent } from './trade-domain'
import { useTradeCommand, useTradePages } from './trade-domain'
import { TradePageMore } from './trade-pagination'
import { Icon, Modal, Status } from './ui'
import { BundleManifest } from './listing-bundles'
import { MeetingReminder } from './meeting-reminder'

const offerVerbs = {
  accept: 'Accept and reserve',
  counter: 'Counter offer',
  reject: 'Reject offer',
  withdraw: 'Withdraw offer',
}
type OfferAction = keyof typeof offerVerbs

function isOfferAction(action: string): action is OfferAction {
  return Object.prototype.hasOwnProperty.call(offerVerbs, action)
}

export function OfferTermsField({ value, onChange, readOnly }: { value: string; onChange: (value: string) => void; readOnly: boolean }) {
  return <label>Offer terms (optional)
    <textarea rows={3} maxLength={280} value={value} readOnly={readOnly} onChange={(event) => onChange(event.target.value)} />
    <span className="subtle">Up to 280 characters.</span>
  </label>
}

export function OfferTerms({ terms, accepted = false }: { terms?: string | null; accepted?: boolean }) {
  if (!terms) return null
  return <p className="offer-terms"><strong>{accepted ? 'Accepted offer terms' : 'Offer terms'}</strong><br /><span>{terms}</span></p>
}

export function NegotiationPanel({ offer, onChange, actionSlot }: { offer: Negotiation; actionSlot?: HTMLElement | null; onChange?: (offer: Negotiation) => void }) {
  const expired = offer.state === 'EXPIRED'
  return <section className="panel negotiation-panel" aria-label="Current offer">
    <div className="tag-row"><span className="label-pill">{titleCase(offer.state)}</span>{offer.offerNumber && <span className="subtle">Offer {offer.offerNumber}</span>}</div>
    <h2>{offer.title}</h2>
    <p className="offer-amount">{price(offer.amountMinor, offer.currency)}</p>
    <OfferTerms terms={offer.terms} />
    <p className="subtle">{expired ? 'Offer expired ' : 'Offer expires '}<time dateTime={offer.expiresAt}>{dateTime(offer.expiresAt)}</time></p>
    {offer.state === 'OPEN' && offer.addresseeSide && <p>{offer.side === offer.addresseeSide ? 'It is your turn to respond.' : 'Waiting for the other person to respond.'}</p>}
    <OfferActions offer={offer} onChange={onChange} actionSlot={actionSlot} />
  </section>
}

export function OfferActions({ offer, onChange, includeAccept = true, actionSlot }: { offer: Negotiation; actionSlot?: HTMLElement | null; onChange?: (offer: Negotiation) => void; includeAccept?: boolean }) {
  const [action, setAction] = useState<{ kind: OfferAction; snapshot: Negotiation } | null>(null)
  const [feedback, setFeedback] = useState('')
  const actions = (offer.allowedActions ?? []).filter(isOfferAction).filter((action) => includeAccept || action !== 'accept')
  const expired = offer.state === 'EXPIRED'
  return <>
    {feedback && <Status tone="success">{feedback}</Status>}
    {actionSlot && offer.state === 'OPEN' && actions.includes('accept') && createPortal(<div className="room-quick">
      <span>{price(offer.amountMinor, offer.currency)} · Expires {dateTime(offer.expiresAt)}</span>
      <button className="button primary" onClick={() => { setAction({kind:'accept',snapshot:offer}); setFeedback('') }}>Review offer and reservation</button>
    </div>, actionSlot)}
    {actions.length > 0 && !expired && <div className="button-row">{actions.map((value) => <button type="button" className={'button' + (value === 'accept' ? ' primary' : '')} key={value} onClick={() => { setAction({ kind: value, snapshot: offer }); setFeedback('') }}>{offerVerbs[value]}</button>)}</div>}
    {action && <NegotiateDialog offer={action.snapshot} action={action.kind} close={() => setAction(null)} onChange={(next) => {
      setAction(null)
      onChange?.(next)
      setFeedback(action.kind === 'counter' ? 'Counteroffer sent.' : action.kind === 'accept' ? 'Offer accepted. The item is reserved.' : action.kind === 'reject' ? 'Offer rejected.' : 'Offer withdrawn.')
    }} />}
  </>
}

function NegotiateDialog({ offer, action, close, onChange }: { offer: Negotiation; action: OfferAction; close: () => void; onChange: (offer: Negotiation) => void }) {
  const command = useTradeCommand()
  const [invalid, setInvalid] = useState('')
  const [value, setValue] = useState((offer.amountMinor / 100).toFixed(2))
  const [terms, setTerms] = useState(offer.terms ?? '')
  async function submit(event: FormEvent) {
    event.preventDefault()
    setInvalid('')
    const amountMinor = amountToMinor(value)
    if (action === 'counter' && amountMinor === null) {
      setInvalid('Enter a valid AUD amount with up to two decimal places.')
      return
    }
    const response = await command.run<Negotiation>('/offers/' + offer.id + '/' + action, offer.revision, action === 'counter' ? { amountMinor, currency: 'AUD', terms: terms.trim() || null } : {})
    if (response) onChange(response)
  }
  return <Modal title={offerVerbs[action]} onClose={close}>
    <form className="form-stack" onSubmit={submit}>
      <div className="offer-summary"><strong>{offer.title}</strong><span>{price(offer.amountMinor, offer.currency)}</span></div>
      {action === 'accept' && <>
        <OfferTerms terms={offer.terms} />
        <p>Accepting gives the buyer the exclusive reservation and closes competing offers. Arrange pickup separately.</p>
      </>}
      {action === 'counter' && <>
        <label>Counteroffer amount (AUD)<input required inputMode="decimal" maxLength={10} value={value} readOnly={command.pending || command.uncertain} onChange={(event) => setValue(event.target.value)} /></label>
        <OfferTermsField value={terms} onChange={setTerms} readOnly={command.pending || command.uncertain} />
      </>}
      {action === 'reject' && <p>This offer will close. A future offer requires a new proposal.</p>}
      {action === 'withdraw' && <p>This offer will no longer be available to accept.</p>}
      {invalid && <Status tone="danger">{invalid}</Status>}
      {command.error && <Status tone={command.uncertain ? 'warning' : 'danger'}>{command.error}</Status>}
      <div className="button-row"><button type="button" className="button" onClick={close}>{command.conflict ? 'Close' : 'Back'}</button>
        {!command.conflict && <button className="button primary" disabled={command.pending}>{command.pending ? 'Saving change…' : command.uncertain ? 'Retry same request' : action === 'accept' ? 'Confirm reservation' : action === 'counter' ? 'Send counteroffer' : action === 'reject' ? 'Confirm rejection' : 'Confirm withdrawal'}</button>}
      </div>
    </form>
  </Modal>
}

const tradeVerbs = {
  cancel: 'Cancel reservation',
  'confirm-legacy': 'Confirm imported order',
  'propose-meeting': 'Propose pickup',
  'confirm-meeting': 'Confirm pickup',
  handoff: 'Report handoff',
  complete: 'Confirm receipt',
  'open-dispute': 'Request help with trade',
  attendance: 'Record meetup attendance',
  hide: 'Hide trade history',
}
type TradeAction = keyof typeof tradeVerbs

function isTradeAction(action: string): action is TradeAction {
  return Object.prototype.hasOwnProperty.call(tradeVerbs, action)
}

const detailCopy: Partial<Record<TradeAction, string>> = {
  cancel: 'Cancelling ends the reservation and releases the item when its listing is still eligible. The other person will see the cancellation.',
  'confirm-legacy': 'Confirm you intend to honour this imported commitment. Review its next pickup step after confirming.',
  handoff: 'Confirm you physically handed over the item. The buyer will be asked to confirm receipt.',
  complete: 'Confirm you received the item. This records the completed handoff and closes the trade.',
  'open-dispute': 'Choose the issue that needs a review. An active dispute can pause further trade actions.',
  attendance: 'Record only what you observed for this confirmed meetup.',
  hide: 'Hide this trade from your own history. The other person keeps their own history.',
}

export function TradePanel({ trade, inRoom = false, onChange, actionSlot }: { trade: Trade; actionSlot?: HTMLElement | null; inRoom?: boolean; onChange?: (trade: Trade) => void }) {
  const { data } = useSession()
  const identity = accessKey(data?.viewer)
  const [action, setAction] = useState<{ kind: TradeAction; snapshot: Trade } | null>(null)
  const [loadingAction, setLoadingAction] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [feedback, setFeedback] = useState('')
  const zoneOptions = useQuery({
    queryKey: optionsKey(identity, false), queryFn: ({ signal }) => getOptions(false, signal),
    enabled: !!data?.viewer && (!!trade.meeting || action?.kind === 'propose-meeting'),
  })
  const actions = trade.allowedActions.filter(isTradeAction)
  const meetingZone = trade.meeting?.pickupZoneName ?? zoneOptions.data?.zones.find((zone) => zone.id === trade.meeting?.pickupZoneId)?.name
  const nextSteps: [TradeAction, string][] = [
    ['complete', 'Review receipt confirmation'], ['confirm-meeting', 'Review pickup confirmation'],
    ['confirm-legacy', 'Review imported commitment'],
    ...(trade.confirmedMeeting ? [['handoff', 'Review item handoff'] as [TradeAction, string]] : []),
    ['propose-meeting', 'Arrange a pickup time'], ['handoff', 'Review item handoff'],
  ]
  const nextStep = actionSlot && !trade.disputeHold && !trade.restrictionHold ? nextSteps.find(([kind]) => actions.includes(kind)) : undefined
  async function openAction(kind: TradeAction) {
    if (loadingAction) return
    setLoadingAction(true)
    setFeedback('')
    setLoadError('')
    const generation = currentSessionGeneration()
    try {
      const fresh = await queryClient.fetchQuery<Trade>({
        queryKey: ['trade', identity, trade.id],
        queryFn: ({ signal }) => api('/me/trades/' + trade.id, { signal }),
      })
      if (generation !== currentSessionGeneration()) return
      if (!fresh.allowedActions.includes(kind)) {
        setLoadError('This action is no longer available. Review the updated trade.')
        return
      }
      setAction({ kind, snapshot: fresh })
    } catch (failure) {
      if (generation === currentSessionGeneration()) setLoadError(explain(failure))
    } finally { setLoadingAction(false) }
  }
  return <section className="panel trade-panel" aria-label="Trade details">
    {nextStep && actionSlot && createPortal(<div className="room-quick">
      {trade.deadline && trade.state === 'RESERVED' && <span>Reserve until {dateTime(trade.deadline)}</span>}
      <button className="button primary" aria-disabled={loadingAction} onClick={() => void openAction(nextStep[0])}>{nextStep[1]}</button>
      {loadError && <span role="status">{loadError}</span>}
    </div>, actionSlot)}
    <div className="tag-row">
      <span className={'label-pill ' + (trade.state === 'COMPLETED' || trade.state === 'RESERVED' ? 'positive' : '')}>{titleCase(trade.state)}</span>
      {(trade.disputeHold || trade.restrictionHold) && <span className="label-pill">Under review</span>}
      <span className="subtle">{trade.side === 'SELLER' ? 'Selling' : 'Buying'}</span>
    </div>
    <h2>{trade.snapshot.title}</h2>
    <p className="offer-amount">{trade.snapshot.amountMinor !== null && trade.snapshot.currency ? price(trade.snapshot.amountMinor, trade.snapshot.currency) : 'Amount unavailable'}</p>
    <OfferTerms terms={trade.snapshot.terms} accepted />
    <BundleManifest items={trade.snapshot.bundleItems} />
    {!!trade.snapshot.bundleItems?.length && trade.snapshot.availableUntil &&
      <p className="subtle">Bundle pickup by <time dateTime={trade.snapshot.availableUntil}>{dateTime(trade.snapshot.availableUntil)}</time></p>}
    {trade.state === 'RESERVED' && !trade.disputeHold && <p>{trade.side === 'SELLER' ? 'Item reserved for the buyer' : 'Reserved for you'}</p>}
    {trade.state === 'HANDOFF_REPORTED' && !trade.disputeHold && <p>{trade.side === 'SELLER' ? 'Waiting for the buyer to confirm receipt.' : 'The seller reported a handoff. Confirm receipt once you have the item.'}</p>}
    {(trade.disputeHold || trade.restrictionHold) && <p>A review is in progress. Check your Inbox for updates.</p>}
    {trade.deadline && ['RESERVED', 'LEGACY_PENDING_CONFIRM'].includes(trade.state) && <p className="subtle">Reservation deadline <time dateTime={trade.deadline}>{dateTime(trade.deadline)}</time></p>}
    {trade.meeting && <section className="pickup-summary">
      <h3>Pickup · {titleCase(trade.meeting.status)}</h3>
      <p><time dateTime={trade.meeting.startsAt}>{dateTime(trade.meeting.startsAt)}</time></p>
      {meetingZone && <p><Icon name="pin" /> {meetingZone}</p>}
      {trade.meeting.status === 'PROPOSED' && trade.meeting.proposerSide === trade.side && <p className="subtle">Waiting for the other person to confirm.</p>}
    </section>}
    {trade.confirmedMeeting && trade.confirmedMeeting.revision !== trade.meeting?.revision && <p className="subtle">Existing confirmed pickup remains scheduled for {dateTime(trade.confirmedMeeting.startsAt)}.</p>}
    {trade.state === 'RESERVED' && !trade.disputeHold && !trade.restrictionHold && trade.confirmedMeeting &&
      <MeetingReminder key={trade.confirmedMeeting.revision} tradeId={trade.id} meetingRevision={trade.confirmedMeeting.revision} />}
    {!!trade.disputes?.length && <section className="pickup-summary"><h3>Trade cases</h3><ul className="record-list">{trade.disputes.map((entry) => <li key={entry.id}>
      <span>{titleCase(entry.issue)}</span><span className="label-pill">{titleCase(entry.state)}</span>
    </li>)}</ul></section>}
    {feedback && <Status tone="success">{feedback}</Status>}
    {loadError && <Status tone="danger">{loadError}</Status>}
    {actions.length > 0 && <div className="button-row">
      {actions.map((value) => <button type="button" className={'button' + (['confirm-meeting', 'complete', 'handoff'].includes(value) ? ' primary' : '')} key={value} disabled={loadingAction} onClick={() => void openAction(value)}>
        {value === 'propose-meeting' && trade.meeting?.status === 'PROPOSED' ? 'Suggest another pickup' : tradeVerbs[value]}
      </button>)}
    </div>}
    {trade.roomId && !inRoom && <Link className="button minimal" to={'/rooms/' + trade.roomId}>Open Deal Room</Link>}
    {action && <TradeDialog trade={action.snapshot} action={action.kind} zones={zoneOptions.data} selectedZoneName={action.snapshot.meeting?.pickupZoneName ?? meetingZone} close={() => setAction(null)} onChange={(next) => {
      setAction(null)
      setFeedback(action.kind === 'hide' ? 'Trade hidden from your history.' : 'Trade updated.')
      onChange?.(next)
    }} />}
  </section>
}

function TradeDialog({ trade, action, zones, selectedZoneName, close, onChange }: {
  trade: Trade
  action: TradeAction
  zones?: CatalogOptions
  selectedZoneName?: string | null
  close: () => void
  onChange: (trade: Trade) => void
}) {
  const command = useTradeCommand()
  const [invalid, setInvalid] = useState('')
  const [pickupTime, setPickupTime] = useState('')
  const [pickupZone,setPickupZone] = useState(trade.meeting?.pickupZoneId ?? trade.snapshot.pickupZoneId ?? '')
  const [pickupOccurrence, setPickupOccurrence] = useState('')
  const attendanceMeeting = trade.attendanceMeeting ?? trade.confirmedMeeting ?? trade.meeting
  const possibleTimes = australianTimes(pickupTime)
  const startsAt = possibleTimes.length === 1 ? possibleTimes[0] : possibleTimes.find((option) => option === pickupOccurrence)
  const hardLimit = trade.hardDeadline ? Date.parse(trade.hardDeadline) : null
  const cutoff = startsAt && hardLimit && Number.isFinite(hardLimit)
    ? new Date(Math.min(hardLimit, Date.parse(startsAt) + 2 * 60 * 60 * 1000)).toISOString() : null

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setInvalid('')
    const form = new FormData(event.currentTarget)
    let body: object = {}
    if (action === 'propose-meeting') {
      if (!startsAt || (hardLimit !== null && Date.parse(startsAt) >= hardLimit)) {
        setInvalid('Choose a future Melbourne pickup time before the latest permitted time.')
        return
      }
      const availableUntil = trade.snapshot.availableUntil
      if (availableUntil && Date.parse(startsAt) > Date.parse(availableUntil)) {
        setInvalid('Choose a time at or before the listing pickup deadline.')
        return
      }
      body = { pickupZoneId: form.get('pickupZoneId'), startsAt }
    } else if (action === 'confirm-meeting' || action === 'attendance') {
      const meeting = action === 'attendance' ? attendanceMeeting : trade.meeting
      if (!meeting) return
      body = action === 'attendance'
        ? { meetingRevision: meeting.revision, outcome: form.get('outcome') }
        : { meetingRevision: meeting.revision }
    } else if (action === 'open-dispute') body = { issue: form.get('issue') }

    const response = await command.run<Trade>('/trades/' + trade.id + '/' + action, trade.version, body)
    if (response) onChange(response)
  }

  return <Modal title={tradeVerbs[action]} onClose={close}>
    <form className="form-stack" onSubmit={submit}>
      <p><strong>{trade.snapshot.title}</strong></p>
      {detailCopy[action] && <p>{detailCopy[action]}</p>}
      {action === 'propose-meeting' && <>
        <label>Public pickup area<select name="pickupZoneId" required value={pickupZone} onChange={event => setPickupZone(event.target.value)} disabled={command.pending}>
          <option value="">Choose an area</option>{zones?.zones.filter((zone) => !zone.communityId).map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}
        </select></label>
        <label>Pickup date and time (Melbourne)<input type="datetime-local" required value={pickupTime}
          readOnly={command.pending || command.uncertain} onChange={(event) => { setPickupTime(event.target.value); setPickupOccurrence('') }} /></label>
        {possibleTimes.length > 1 && <label>Pickup time zone<select value={pickupOccurrence} required disabled={command.pending || command.uncertain}
          onChange={(event) => setPickupOccurrence(event.target.value)}>
          <option value="">Choose which local time</option>
          {possibleTimes.map((option) => <option key={option} value={option}>{dateTime(option)}</option>)}
        </select></label>}
        {hardLimit !== null && <p className="subtle">Pickup must be before {dateTime(trade.hardDeadline)}.</p>}
        {cutoff && <p className="subtle">If confirmed, reservation deadline {dateTime(cutoff)}.</p>}
      </>}
      {action === 'confirm-meeting' && trade.meeting && <>
        <p>Confirm pickup {dateTime(trade.meeting.startsAt)}{selectedZoneName ? ' at ' + selectedZoneName : ''}.</p>
        {trade.meeting.confirmationDeadline && <p className="subtle">Reservation deadline after confirmation {dateTime(trade.meeting.confirmationDeadline)}.</p>}
      </>}
      {action === 'open-dispute' && <label>Issue<select name="issue" required defaultValue="">
        <option value="">Choose an issue</option><option value="HANDOFF">Handoff</option><option value="ITEM_CONDITION">Item condition</option><option value="MEETUP">Meetup</option><option value="OTHER">Something else</option>
      </select></label>}
      {action === 'attendance' && <>
        {attendanceMeeting && <p>Pickup <time dateTime={attendanceMeeting.startsAt}>{dateTime(attendanceMeeting.startsAt)}</time> at {attendanceMeeting.pickupZoneName}.</p>}
        <label>What happened?<select name="outcome" required defaultValue="">
          <option value="">Choose an outcome</option><option value="PRESENT">Both people were present</option><option value="OTHER_ABSENT">The other person was absent</option><option value="UNABLE_TO_VERIFY">Unable to verify</option>
        </select></label>
      </>}
      {invalid && <Status tone="danger">{invalid}</Status>}
      {command.error && <Status tone={command.uncertain ? 'warning' : 'danger'}>{command.conflict ? 'The trade changed while this dialog was open. Review the current trade before trying again.' : command.error}</Status>}
      <div className="button-row"><button type="button" className="button" onClick={close}>{command.conflict ? 'Close and review trade' : 'Back'}</button>
        {!command.conflict && <button type="submit" className="button primary" disabled={command.pending}>{command.pending ? 'Saving change…' : command.uncertain ? 'Retry same request' : action === 'cancel' ? 'Confirm cancellation' : action === 'hide' ? 'Confirm hide' : tradeVerbs[action]}</button>}
      </div>
    </form>
  </Modal>
}

const timelineLabels: Record<string, string> = {
  'TradeReserved.v1': 'Item reserved',
  'TradeExpired.v1': 'Reservation expired',
  'TradeCancelled.v1': 'Trade cancelled',
  'TradeCompleted.v1': 'Trade completed',
  'TradeHandoffReported.v1': 'Seller reported handoff',
  'HandoffReported.v1': 'Seller reported handoff',
  'MeetingProposed.v1': 'Pickup proposed',
  'TradeAppointmentProposed.v1': 'Pickup proposed',
  'MeetingConfirmed.v1': 'Pickup confirmed',
  'TradeAppointmentConfirmed.v1': 'Pickup confirmed',
  'TradeDisputeOpened.v1': 'Trade placed under review',
  'TradeDisputed.v1': 'Trade placed under review',
  'MeetingAttendanceAttested.v1': 'Meetup attendance recorded',
}

export function TradeEvents({ tradeId, identity, expandable = false }: { tradeId: string; identity: string; expandable?: boolean }) {
  const [expanded, setExpanded] = useState(!expandable)
  const record = useTradePages<TradeEvent>({
    key: ['trade-history', identity, tradeId], path: '/me/trades/' + encodeURIComponent(tradeId) + '/events',
    cursor: 'after', pageSize: 5, id: (event) => event.eventId, enabled: expanded,
  })
  return <div className="trade-record">
    {expandable && <button className="button" type="button" aria-expanded={expanded} aria-controls={'timeline-' + tradeId} onClick={() => setExpanded(!expanded)}>{expanded ? 'Hide trade timeline' : 'View trade timeline'}</button>}
    <div id={'timeline-' + tradeId} hidden={!expanded}>
      {expanded && record.isPending && <Status>Loading trade timeline</Status>}
      {expanded && record.isError && <Status tone="danger">{explain(record.error)}</Status>}
      {expanded && record.isSuccess && !record.records.length && <p>No trade events are available.</p>}
      {expanded && record.records.length > 0 && <ol className="trade-timeline" aria-label="Trade timeline">
        {record.records.map((event) => <li key={event.eventId}>
          <span className="square-icon"><Icon name={['TradeReserved.v1', 'TradeCompleted.v1'].includes(event.type) ? 'check' : 'trade'} /></span>
          <div><strong>{timelineLabels[event.type] ?? 'Trade status updated'}</strong><p><time dateTime={event.occurredAt}>{dateTime(event.occurredAt)}</time></p></div>
        </li>)}
      </ol>}
      {expanded && record.isSuccess && <TradePageMore next={record.hasNextPage} loadedMore={record.loadedMore}
        loading={record.isFetchingNextPage} load={() => void record.fetchNextPage()} noun="events" />}
    </div>
  </div>
}
