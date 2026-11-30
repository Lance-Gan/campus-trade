import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { api, currentSessionGeneration, explain, invalidateViewer, invalidateViewerAfterCurrent, replaceSession, suspendViewer, useSession } from './api'
import type { Session } from './api'
import { Discovery } from './discovery'
import { accessKey } from './catalogue'
import { verifyScratchAuthority } from './draft-memory'
import { Icon, Status, Unavailable } from './ui'
import { forgetBrowsePosition, pendingBrowseReturn, restoreBrowsePosition } from './navigation'
import { verifyRoomAuthority } from './room-domain'
import { useRoomWakeup } from './room-sync'

const SignIn = lazy(() => import('./account').then((module) => ({ default: module.SignIn })))
const Account = lazy(() => import('./account').then((module) => ({ default: module.Account })))
const PublicProfile = lazy(() => import('./account').then((module) => ({ default: module.PublicProfile })))
const SellerCenter = lazy(() => import('./SellerCenter').then(module => ({ default: module.SellerCenter })))
const OperationsCenter = lazy(() => import('./OperationsCenter').then(module => ({ default: module.OperationsCenter })))
const Studio = lazy(() => import('./studio').then((module) => ({ default: module.Studio })))
const EditStudio = lazy(() => import('./studio').then((module) => ({ default: module.EditStudio })))
const DemoRoom = lazy(() => import('./trades').then((module) => ({ default: module.DemoRoom })))
const ListingDetail = lazy(() => import('./trades').then((module) => ({ default: module.ListingDetail })))
const Offers = lazy(() => import('./trades').then((module) => ({ default: module.Offers })))
const MembershipAdmin = lazy(() => import('./workspaces').then((module) => ({ default: module.MembershipAdmin })))
const ReviewQueue = lazy(() => import('./workspaces').then((module) => ({ default: module.ReviewQueue })))
const ReviewListing = lazy(() => import('./workspaces').then((module) => ({ default: module.ReviewListing })))
const Saved = lazy(() => import('./workspaces').then((module) => ({ default: module.Saved })))
const Rooms = lazy(() => import('./rooms').then((module) => ({ default: module.Rooms })))
const DealRoom = lazy(() => import('./rooms').then((module) => ({ default: module.DealRoom })))
const Inbox = lazy(() => import('./inbox').then((module) => ({ default: module.Inbox })))
const InboxCount = lazy(() => import('./inbox').then((module) => ({ default: module.InboxCount })))
const TradeHistory = lazy(() => import('./trade-history').then((module) => ({ default: module.TradeHistory })))
const TradeDetail = lazy(() => import('./trade-history').then((module) => ({ default: module.TradeDetail })))
const TradeCases = lazy(() => import('./trade-cases').then((module) => ({ default: module.TradeCases })))
const TradeCaseDetail = lazy(() => import('./trade-cases').then((module) => ({ default: module.TradeCaseDetail })))

const WantBoard = lazy(() => import('./WantBoard').then((m) => ({default:m.WantBoard})))
const TrustHistory = lazy(() => import('./trust-profile').then((m) => ({default:m.TrustHistory})))
const TrustOperations = lazy(() => import('./TrustCasework').then((m) => ({default:m.TrustCaseOperations})))
const TrustCaseDetail = lazy(() => import('./TrustCasework').then((m) => ({default:m.TrustCaseDetail})))

function WorkspaceMenu({ path, member, staff }: { path: string; member: boolean; staff: boolean }) {
  const panel = useRef<HTMLDetailsElement>(null)
  const trigger = useRef<HTMLElement>(null)
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (panel.current?.open && !panel.current.contains(event.target as Node)) panel.current.open = false
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [])
  const links = [['/', 'Marketplace'], ['/want-board', 'Want Board']]
  if (member && !staff) links.push(['/rooms', 'Deal Rooms'], ['/studio', 'Listing Studio'], ['/seller', 'Seller Centre'])
  if (staff) links.push(['/operations', 'Operations Centre'], ['/review', 'Listing review'])
  const current = links.find(([href]) => href !== '/' && (path === href || path.startsWith(href + '/')))
  return <details ref={panel} className="workspace-menu" onKeyDown={event => {
    if (event.key === 'Escape' && panel.current?.open) { panel.current.open = false; trigger.current?.focus() }
  }} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) event.currentTarget.open = false
  }}>
    <summary ref={trigger} aria-label={'Switch workspace, ' + (current?.[1] ?? 'Marketplace')}><Icon name="grid" />{current?.[1] ?? 'Marketplace'}<span aria-hidden="true">⌄</span></summary>
    <nav aria-label="Workspaces">{links.map(([url, label]) => <NavLink key={url} end={url === '/'} to={url}
      onClick={() => { if (panel.current) panel.current.open = false }}>{label}</NavLink>)}</nav>
  </details>
}

export function App() {
  const sessionQuery = useSession()
  const session = sessionQuery.data
  const viewer = session?.viewer
  const viewerId = viewer?.id
  const wakeRooms = useRoomWakeup(viewerId)
  const location = useLocation()
  const navigate = useNavigate()
  const navType = useNavigationType()
  const [menu, setMenu] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const menuToggle = useRef<HTMLButtonElement>(null)
  const content = useRef<HTMLElement>(null)
  const previousPath = useRef(location.pathname)
  const recentViewer = useRef(viewerId)
  const authority = accessKey(viewer)
  const operationsReturn = viewer?.staff && location.pathname.startsWith('/review') &&
    location.state?.actor === authority && typeof location.state.operationsReturn === 'string'
    ? '/operations' + (location.state.operationsReturn.startsWith('?') ? location.state.operationsReturn : '') : null
  const previousAuthority = useRef(authority)
  const recheckTimer = useRef<number | undefined>(undefined)
  const reconnectAttempt = useRef(0)
  const accessCheck = useRef(0)
  const accessPending = useRef(false)
  const [covered, setCovered] = useState(false)

  useLayoutEffect(() => {
    if (previousPath.current === location.pathname) return
    previousPath.current = location.pathname
    setMenu(false)
    setError('')
    if (navType !== 'POP') {
      window.scrollTo({ top: 0, behavior: 'instant' })
      content.current?.focus({ preventScroll: true })
      return
    }
    if (!['/', '/nearby', '/campus', '/operations', '/seller'].includes(location.pathname)) content.current?.focus({ preventScroll: true })
  }, [location.pathname, navType])

  useEffect(() => {
    if (location.pathname !== '/operations' || !content.current) return
    const saved = pendingBrowseReturn(location.pathname + location.search)
    if (!saved) return
    // A quick Back can reuse a suspended queue. Wait for the actual row to become visible.
    let frame = 0
    const restore = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const row = document.getElementById('card-' + saved.id)
        if (row?.getClientRects().length) {
          restoreBrowsePosition(saved)
          if (!pendingBrowseReturn(saved.route)) observer.disconnect()
        } else {
          const heading = document.getElementById('ops-queue-heading')
          if (heading?.dataset.queueRoute === saved.route && heading.getClientRects().length) {
            heading.focus()
            forgetBrowsePosition()
            observer.disconnect()
          }
        }
      })
    }
    const observer = new MutationObserver(restore)
    observer.observe(content.current, {childList:true, subtree:true, attributes:true, attributeFilter:['style','hidden','data-queue-route']})
    restore()
    return () => { cancelAnimationFrame(frame); observer.disconnect() }
  }, [location.key, location.pathname, location.search])

  useEffect(() => {
    let title = 'CampusTrade'
    if (location.pathname.startsWith('/listings/')) title = 'Listing · CampusTrade'
    else if (location.pathname === '/seller') title = 'Seller Centre · CampusTrade'
    else if (location.pathname === '/operations') title = 'Operations Centre · CampusTrade'
    else if (location.pathname.startsWith('/studio')) title = 'Listing Studio · CampusTrade'
    else if (location.pathname.startsWith('/review')) title = 'Review · CampusTrade'
    else if (location.pathname.startsWith('/rooms')) title = 'Deal Rooms · CampusTrade'
    else if (location.pathname.startsWith('/trades')) title = 'Trade history · CampusTrade'
    else if (location.pathname === '/inbox') title = 'Inbox · CampusTrade'
    document.title = title
  }, [location.pathname])

  useEffect(() => {
    if (!session || session.revalidating) return
    const changed = previousAuthority.current !== 'guest' && previousAuthority.current !== authority
    previousAuthority.current = authority
    verifyScratchAuthority(authority)
    verifyRoomAuthority(authority)
    recentViewer.current = viewerId
    if (changed && (location.pathname === '/campus' || location.state)) navigate(location.pathname, { replace: true, state: null })
  }, [viewerId, session, authority, location, navigate])

  useEffect(() => {
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('campustrade-session')
    let peerChanged = false
    const suspend = () => {
      if (!recentViewer.current && !peerChanged && !accessPending.current) return
      accessPending.current = true
      accessCheck.current++
      document.body.dataset.accessCover = 'true'
      setCovered(true)
      void suspendViewer()
    }
    const recheck = () => {
      if ((!recentViewer.current && !peerChanged && !accessPending.current) || document.visibilityState === 'hidden' || !navigator.onLine) return
      suspend()
      const check = accessCheck.current
      const request = peerChanged ? invalidateViewerAfterCurrent() : invalidateViewer()
      peerChanged = false
      accessPending.current = false
      void request.finally(() => {
        if (accessCheck.current !== check) return
        delete document.body.dataset.accessCover
        setCovered(false)
      })
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') suspend()
      else recheck()
    }
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) recheck()
    }
    const forgetCover = () => {
      if (recheckTimer.current !== undefined) window.clearTimeout(recheckTimer.current)
    }
    if (channel) channel.onmessage = () => {
      peerChanged = true
      recheck()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('offline', suspend)
    window.addEventListener('online', recheck)
    window.addEventListener('pagehide', suspend)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      channel?.close()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('offline', suspend)
      window.removeEventListener('online', recheck)
      window.removeEventListener('pagehide', suspend)
      window.removeEventListener('pageshow', onPageShow)
      forgetCover()
      delete document.body.dataset.accessCover
    }
  }, [])

  useEffect(() => {
    if (!viewerId) return
    let inactive = false
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const socket = new WebSocket(protocol + '//' + window.location.host + '/api/v2/live')
    socket.onopen = () => { reconnectAttempt.current = 0 }
    socket.onmessage = (event) => {
      if (inactive || typeof event.data !== 'string') return
      try {
        const hint: { type?: string } = JSON.parse(event.data)
        if (hint.type === 'connected') wakeRooms(true)
        else if (hint.type === 'changes-available') wakeRooms()
      } catch { /* Older hosts can send non-JSON keepalive frames. */ }
    }
    socket.onclose = (event) => {
      if (inactive) return
      const check = ++accessCheck.current
      accessPending.current = true
      document.body.dataset.accessCover = 'true'
      setCovered(true)
      void suspendViewer()
      if (document.visibilityState === 'hidden' || !navigator.onLine) return
      const delay = event.code === 1008 ? 0 : Math.min(5000, 300 * 2 ** reconnectAttempt.current++)
      recheckTimer.current = window.setTimeout(() => {
        if (accessCheck.current !== check) return
        accessPending.current = false
        void invalidateViewer().finally(() => {
          if (accessCheck.current !== check) return
          delete document.body.dataset.accessCover
          setCovered(false)
        })
      }, delay)
    }
    return () => {
      inactive = true
      socket.close()
    }
  }, [viewerId, session?.csrfToken, wakeRooms])

  async function logout() {
    setBusy(true)
    try {
      const epoch = currentSessionGeneration()
      const next = await api<Session>('/session/logout', { method: 'POST', csrf: session?.csrfToken, body: {} })
      if (!await replaceSession(next, epoch)) return
      setMenu(false)
      navigate('/', { replace: true })
    } catch (failure) { setError(explain(failure)) }
    finally { setBusy(false) }
  }

  return <>
    <a href="#main" className="skip-link" onClick={() => content.current?.focus()}>Skip to content</a>
    <header className="site-header">
      <div className="header-inner">
        <Link className="brand" to="/"><span className="brand-mark"><Icon name="exchange" size="medium" /></span><strong>Campus<span>Trade</span></strong></Link>
        {!covered && !session?.revalidating && <WorkspaceMenu key={authority + location.pathname} path={location.pathname} member={!!viewer} staff={!!viewer?.staff} />}
        <button ref={menuToggle} className="button menu-toggle" type="button" aria-expanded={menu} aria-controls="account-nav" onClick={() => setMenu(!menu)}><Icon name={menu ? 'close' : 'menu'} />Menu</button>
        <nav id="account-nav" className={'account-nav' + (menu ? ' menu-open' : '')} aria-label="Account and marketplace actions" onKeyDown={(event) => {
          if (event.key === 'Escape' && menu) { setMenu(false); menuToggle.current?.focus() }
        }}>
          <div className="mobile-browse-nav"><Link to="/">Marketplace</Link><Link to="/want-board">Want Board</Link>{viewer && !viewer.staff && <Link to="/rooms">Deal Rooms</Link>}</div>
          <NavLink to="/saved"><Icon name="heart" />Saved</NavLink>
          {!viewer?.staff && <NavLink to="/offers"><Icon name="chat" />Your offers</NavLink>}
          {viewer && <NavLink to="/inbox"><Icon name="notification" />Inbox<Suspense fallback={null}><InboxCount /></Suspense></NavLink>}
          {viewer && !viewer.staff && <NavLink to="/seller"><Icon name="items" />Seller Centre</NavLink>}
          {viewer?.staff && <NavLink to="/operations"><Icon name="items" />Operations Centre</NavLink>}
          {viewer?.staff && <NavLink to="/review"><Icon name="check" />Listing review</NavLink>}
          {viewer ? <><NavLink to="/account"><Icon name="account" />{viewer.displayName}</NavLink><button type="button" className="button minimal" disabled={busy} onClick={() => void logout()}>{busy ? 'Signing out…' : 'Sign out'}</button></> : <NavLink to={'/sign-in?returnTo=' + encodeURIComponent(location.pathname + location.search)}><Icon name="account" />Sign in</NavLink>}
          {session && !viewer?.staff && <NavLink to="/studio" className="button primary"><Icon name="plus" />List an item</NavLink>}
        </nav>
      </div>
    </header>
    <main id="main" data-workspace={/^\/(operations|review)(\/|$)/.test(location.pathname) ? 'staff' : /^\/(seller|studio)(\/|$)/.test(location.pathname) ? 'seller' : 'market'} className={['/', '/campus', '/nearby'].includes(location.pathname) ? 'site-main discovery-main' : 'site-main'} tabIndex={-1} ref={content}>
      {error && <Status tone="danger">{error}</Status>}
      {covered || sessionQuery.isPending || session?.revalidating ? <section className="empty-panel"><h1>{sessionQuery.isPending && !covered ? 'Opening CampusTrade' : 'Refreshing access'}</h1>{sessionQuery.isError ? <><Status tone="danger">{explain(sessionQuery.error)}</Status><button className="button" onClick={() => void invalidateViewer().finally(() => { delete document.body.dataset.accessCover; setCovered(false) })}>Retry access check</button></> : <p role="status">Checking your session and marketplace access.</p>}</section> : sessionQuery.isError ? <section className="empty-panel"><h1>CampusTrade is unavailable</h1><Status tone="danger">{explain(sessionQuery.error)}</Status><button className="button" onClick={() => void sessionQuery.refetch()}>Try again</button></section> : <div data-protected-content>
        {operationsReturn && <Link className="back-link" to={operationsReturn} replace>Back to Operations Centre</Link>}
        <Suspense fallback={<Status>Loading page</Status>}><Routes>
        <Route path="/" element={<Discovery key="explore" scope="explore" />} />
        <Route path="/nearby" element={<Discovery key="nearby" scope="nearby" />} />
        <Route path="/campus" element={<Discovery key="campus" scope="campus" />} />
        <Route path="/listings/:id" element={<ListingDetail />} />
        <Route path="/listings/:id/demo-room" element={<DemoRoom />} />
        <Route path="/sign-in" element={<SignIn />} />
        <Route path="/account" element={<Account />} />
        <Route path="/profiles/:id" element={<PublicProfile />} />
        <Route path="/seller" element={<SellerCenter />} />
        <Route path="/operations" element={<OperationsCenter />} />
        <Route path="/studio" element={viewer?.staff ? <Navigate to="/review" replace /> : <Studio />} />
        <Route path="/studio/:id" element={viewer?.staff ? <Navigate to="/review" replace /> : <EditStudio />} />
        <Route path="/want-board" element={<WantBoard />} />
        <Route path="/account/trust" element={<TrustHistory />} />
        <Route path="/trust/cases/:id" element={<TrustCaseDetail />} />
        <Route path="/review/trust-cases" element={<TrustOperations />} />
        <Route path="/review/trust-cases/:id" element={<TrustCaseDetail />} />
        <Route path="/saved" element={<Saved />} />
        <Route path="/offers" element={<Offers />} />
        <Route path="/rooms" element={<Rooms />} />
        <Route path="/rooms/:id" element={<DealRoom />} />
        <Route path="/inbox" element={<Inbox />} />
        <Route path="/trades" element={<TradeHistory />} />
        <Route path="/trades/:id" element={<TradeDetail />} />
        <Route path="/review" element={<ReviewQueue />} />
        <Route path="/review/memberships" element={<MembershipAdmin />} />
        <Route path="/review/trade-cases" element={<TradeCases />} />
        <Route path="/review/trade-cases/:id" element={<TradeCaseDetail />} />
        <Route path="/review/:id" element={<ReviewListing />} />
        <Route path="*" element={<Unavailable />} />
      </Routes></Suspense></div>}
    </main>
    <footer className="site-footer">
      <div><Link className="brand" to="/"><span className="brand-mark"><Icon name="exchange" size="medium" /></span><strong>Campus<span>Trade</span></strong></Link><p>Second-hand finds and local pickup.</p></div>
      <nav aria-label="Marketplace links"><Link to="/">Explore</Link><Link to="/nearby">Nearby</Link><Link to="/campus">My Campus</Link></nav>
    </footer>
  </>
}
