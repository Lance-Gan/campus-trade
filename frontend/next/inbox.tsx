import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api, currentSessionGeneration, dateTime, explain, queryClient, useSession } from './api'
import { accessKey } from './catalogue'
import type { InboxItem, InboxPage } from './room-domain'
import { DealNavigation } from './rooms'
import { Icon, PageIntro, SignInLink, Status } from './ui'

const inboxLabels: Record<string, string> = {
  OfferProposed: 'New offer',
  OfferOpened: 'New offer',
  OfferCountered: 'Counteroffer received',
  OfferAccepted: 'Offer accepted',
  OfferRejected: 'Offer rejected',
  OfferWithdrawn: 'Offer withdrawn',
  TradeReserved: 'Item reserved',
  TradeCancelled: 'Reservation cancelled',
  TradeExpired: 'Reservation expired',
  MeetingProposed: 'Pickup proposed',
  TradeAppointmentProposed: 'Pickup proposed',
  MeetingConfirmed: 'Pickup confirmed',
  TradeAppointmentConfirmed: 'Pickup confirmed',
  TradeMeetingReminder: 'Pickup in about an hour',
  HandoffReported: 'Item handoff reported',
  TradeCompleted: 'Trade completed',
  ReviewReleased: 'Verified review published',
  TrustCaseDecision: 'Trust case decision',
  TradeDisputeOpened: 'Trade under review',
}

export function InboxCount() {
  const { data } = useSession()
  const identity = accessKey(data?.viewer)
  const summary = useQuery({
    queryKey: ['inbox', identity, 'count'],
    queryFn: ({ signal }) => api<InboxPage>('/me/inbox?limit=1', { signal }),
    enabled: !!data?.viewer, refetchInterval: 5000,
  })
  if (!summary.isSuccess || !summary.data.unreadCount) return null
  return <span className="label-pill" aria-label={summary.data.unreadCount + ' unread notices'}>{summary.data.unreadCount}</span>
}

export function Inbox() {
  const session = useSession()
  const identity = accessKey(session.data?.viewer)
  const [before, setBefore] = useState('')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [pending, setPending] = useState('')
  const [outcome, setOutcome] = useState('')
  const [issue, setIssue] = useState('')
  const mailbox = useQuery({
    queryKey: ['inbox', identity, before],
    queryFn: ({ signal }) => api<InboxPage>('/me/inbox?limit=30' + (before ? '&before=' + encodeURIComponent(before) : ''), { signal }),
    enabled: !!session.data?.viewer, refetchInterval: 5000,
  })
  if (session.isPending) return <Status>Loading account</Status>
  if (!session.data?.viewer) return <section className="empty-panel narrow"><h1>Inbox</h1><p>Sign in to see your system notifications.</p><SignInLink destination="/inbox" /></section>
  const items = mailbox.isSuccess ? mailbox.data.items.filter((item) => !item.archivedAt) : []

  const visible = unreadOnly ? items.filter(item => !item.readAt) : items

  async function update(item: InboxItem, action: 'read' | 'archive') {
    if (pending) return
    const generation = currentSessionGeneration()
    setPending(item.id)
    setIssue('')
    setOutcome('')
    try {
      await api<InboxItem>('/me/inbox/' + encodeURIComponent(item.id) + '/' + action, {
        method: 'POST', csrf: session.data?.csrfToken, body: {}, idempotencyKey: crypto.randomUUID(),
      })
      if (generation !== currentSessionGeneration()) return
      await queryClient.invalidateQueries({ queryKey: ['inbox', identity] })
      setOutcome(action === 'read' ? 'Notice marked as read.' : 'Notice archived.')
    } catch (failure) { if (generation === currentSessionGeneration()) setIssue(explain(failure)) }
    finally { setPending('') }
  }

  return <section className="narrow workspace-page">
    <PageIntro title="Inbox" description="System notices for offers, reservations and trade updates. Private conversations stay in Deal Rooms." />
    <DealNavigation />
    {mailbox.isSuccess && <div className="record-filter"><label className="check-row"><input type="checkbox" checked={unreadOnly} onChange={event => setUnreadOnly(event.target.checked)} />Unread only on this page</label><p className="subtle">{mailbox.data.unreadCount} unread {mailbox.data.unreadCount === 1 ? 'notice' : 'notices'} across your inbox</p></div>}
    {issue && <Status tone="danger">{issue}</Status>}
    {outcome && <Status tone="success">{outcome}</Status>}
    {mailbox.isPending && <Status>Loading Inbox</Status>}
    {mailbox.isError && <Status tone="danger">{explain(mailbox.error)}</Status>}
    {mailbox.isSuccess && !items.length && <div className="panel form-stack"><h2>Inbox is empty</h2><p>Updates for your trades will appear here.</p></div>}
    {items.length > 0 && !visible.length && <Status>No unread notifications on this page.</Status>}
    <ul className="offers-list">{visible.map((item) => {
      const label = inboxLabels[item.type.split('.')[0]] ?? 'Marketplace update'
      return <li className="panel offer-card" key={item.id}>
        <div className="form-stack"><div className="tag-row"><h2>{label}</h2>{!item.readAt && <span className="label-pill">Unread</span>}</div><p className="subtle"><time dateTime={item.createdAt}>{dateTime(item.createdAt)}</time></p></div>
        <div className="button-row">
          {item.type.split('.')[0] === 'TrustCaseDecision' && <Link className="button" to="/account/trust">View your Trust History</Link>}
          {item.roomId && <Link className="button" to={'/rooms/' + item.roomId}><Icon name="chat" />Open Deal Room</Link>}
          {!item.readAt && <button className="button" disabled={!!pending} onClick={() => void update(item, 'read')}>Mark as read</button>}
          <button className="button" disabled={!!pending} onClick={() => void update(item, 'archive')}>Archive notice</button>
        </div>
      </li>
    })}</ul>
    {mailbox.isSuccess && (before || mailbox.data.nextBefore) && <div className="pagination">
      {before && <button className="button" onClick={() => setBefore('')}>Newest notices</button>}
      {mailbox.data.nextBefore && <button className="button" onClick={() => setBefore(mailbox.data!.nextBefore!)}>Older notices</button>}
    </div>}
  </section>
}
