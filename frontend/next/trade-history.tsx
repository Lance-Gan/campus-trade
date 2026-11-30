import { useState } from 'react'
import { TrustTradePanel } from './TrustCasework'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, dateTime, explain, price, useSession } from './api'
import { accessKey, titleCase } from './catalogue'
import { DealNavigation } from './rooms'
import { TradeEvents, TradePanel } from './trade-actions'
import type { Trade } from './trade-domain'
import { useTradePages } from './trade-domain'
import { TradePageMore } from './trade-pagination'
import { Icon, PageIntro, SignInLink, Status } from './ui'

export function TradeHistory() {
  const session = useSession()
  const identity = accessKey(session.data?.viewer)
  const [side, setSide] = useState('all')
  const rows = useTradePages<Trade>({
    key: ['trades', identity], path: '/me/trades',
    cursor: 'before', pageSize: 5, id: (row) => row.id, enabled: !!session.data?.viewer,
  })
  if (session.isPending) return <Status>Loading account</Status>
  if (!session.data?.viewer) return <section className="empty-panel narrow"><h1>Trade history</h1><p>Sign in to see your reservations and completed trades.</p><SignInLink destination="/trades" /></section>
  const trades = rows.records.filter((trade) => !trade.hidden)
  const visible = trades.filter(trade => side === 'all' || side === trade.side)
  return <section className="narrow workspace-page">
    <PageIntro title="Trade history" description="See your reservations, pickup details and past trades." /><DealNavigation />
    {rows.isPending && <Status>Loading trade history</Status>}
    {rows.isError && <Status tone="danger">{explain(rows.error)}</Status>}
    {rows.isSuccess && !trades.length && <div className="panel form-stack"><h2>No trades yet</h2><p>An accepted offer or reservation will appear here.</p></div>}
    {!!trades.length && <div className="record-filter"><label>Show loaded trades<select value={side} onChange={event => setSide(event.target.value)}><option value="all">Buying and selling</option><option value="BUYER">Buying</option><option value="SELLER">Selling</option></select></label>
      <output>{visible.length} of {trades.length} loaded</output></div>}
    {!!trades.length && !visible.length && <Status>No loaded trades match this role.</Status>}
    <ul className="offers-list" aria-label="Trades">{visible.map((trade) => <li className="panel offer-card" key={trade.id}>
      <div className="form-stack"><div className="tag-row"><span className="label-pill">{titleCase(trade.state)}</span><span className="subtle">{trade.side === 'SELLER' ? 'Selling' : 'Buying'}</span></div>
        <h2><Link to={'/trades/' + trade.id}>{trade.snapshot.title}</Link></h2><p className="offer-amount">{trade.snapshot.amountMinor !== null && trade.snapshot.currency ? price(trade.snapshot.amountMinor, trade.snapshot.currency) : 'Amount unavailable'}</p>
        {trade.reservedAt && <p className="subtle">Reserved at {dateTime(trade.reservedAt)}</p>}
      </div>
      {trade.roomId && <Link className="button" to={'/rooms/' + trade.roomId}>Open Deal Room</Link>}
    </li>)}</ul>
    {rows.isSuccess && <TradePageMore next={rows.hasNextPage} loadedMore={rows.loadedMore}
      loading={rows.isFetchingNextPage} load={() => void rows.fetchNextPage()} noun="trades" />}
  </section>
}

export function TradeDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const session = useSession()
  const identity = accessKey(session.data?.viewer)
  const trade = useQuery({
    queryKey: ['trade', identity, id],
    queryFn: ({ signal }) => api<Trade>('/me/trades/' + encodeURIComponent(id), { signal }),
    enabled: !!session.data?.viewer, refetchInterval: 5000,
  })
  if (session.isPending) return <Status>Loading account</Status>
  if (!session.data?.viewer) return <section className="empty-panel narrow"><h1>Trade details</h1><p>Sign in to see your trades.</p><SignInLink destination={'/trades/' + id} /></section>
  if (trade.isPending) return <Status>Loading trade</Status>
  if (!trade.isSuccess) return <section className="empty-panel narrow"><h1>Trade unavailable</h1><Link className="button" to="/trades">Back to Trade history</Link></section>
  return <section className="narrow workspace-page">
    <Link className="back-link" to="/trades"><Icon name="back" />Trade history</Link>
    <PageIntro title="Trade details" description="Manage the reservation and view the recorded outcome." />
    <TradePanel trade={trade.data} onChange={(next) => { if (next.hidden) navigate('/trades') }} />
    <TrustTradePanel tradeId={trade.data.id} />
    <section className="panel"><h2>Trade timeline</h2><TradeEvents tradeId={id} identity={identity} /></section>
  </section>
}
