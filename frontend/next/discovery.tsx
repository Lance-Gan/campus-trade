import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent, MouseEvent } from 'react'
import { flushSync } from 'react-dom'
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { amountToMinor, api, explain, price, queryClient, useSession } from './api'
import type { Community } from './api'
import { accessKey, australianTime, filterKeys, getOptions, listingHref, optionsKey, pickZone, pickupInput, scopePath, searchSnapshot, titleCase } from './catalogue'
import type { BrowseResult, CatalogOptions, Listing, Scope } from './catalogue'
import { Icon, Modal, Photo, SignInLink, Status } from './ui'
import { pendingBrowseReturn, rememberBrowsePosition, restoreBrowsePosition } from './navigation'

import { ListingComparison } from './comparison'
import { CommunityNotices } from './CommunityNotices'
import './radar.css'
import marketScene from './assets/campus-market.webp'
import marketSmall from './assets/campus-market-small.webp'
const Radar = lazy(() => import('./radar').then((m) => ({ default: m.Radar })))

const scopes = [
  { id: 'explore', label: 'Explore', icon: 'explore' },
  { id: 'nearby', label: 'Nearby', icon: 'pin' },
  { id: 'campus', label: 'My Campus', icon: 'school' },
] as const

export function ListingCard({ listing, demo = false, eager = false, deferPhoto = false, onOpen, compare }: { listing: Listing; demo?: boolean; eager?: boolean; deferPhoto?: boolean; onOpen?: (route: string, scrollTop: number) => void; compare?: {selected:boolean; full:boolean; toggle:()=>void} }) {
  const session = useSession()
  const location = useLocation()
  const navigate = useNavigate()
  const [pending, setPending] = useState(false)
  const [updated, setUpdated] = useState<{ original: boolean; value: boolean } | null>(null)
  const [error, setError] = useState('')
  const favorite = updated?.original === listing.favorite ? updated.value : listing.favorite
  const link = listingHref(listing, demo)
  const state = { from: location.pathname + location.search }
  const viewer = session.data?.viewer
  const id = 'card-' + listing.id
  const photoSlot = useRef<HTMLDivElement>(null)
  const [nearbyPhoto, setNearbyPhoto] = useState(false)
  const showPhoto = !deferPhoto || nearbyPhoto || typeof IntersectionObserver === 'undefined'
  useEffect(() => {
    if (showPhoto || !photoSlot.current) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setNearbyPhoto(true); observer.disconnect() }
    }, {rootMargin: '350px 0px'})
    observer.observe(photoSlot.current)
    return () => observer.disconnect()
  }, [showPhoto])

  function openListing(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    // Browser history can advance to a filtered URL while React still shows the previous result card.
    const from = window.location.pathname + window.location.search
    if (!onOpen && from === state.from) return
    const scrollTop = window.scrollY
    event.preventDefault()
    navigate(link, { state: { from } })
    // The detail module may still be loading when the reader presses Back.
    if (window.location.pathname + window.location.search === link) onOpen?.(from, scrollTop)
  }

  async function toggleFavorite() {
    if (!viewer) {
      navigate('/sign-in?returnTo=' + encodeURIComponent(link))
      return
    }
    setPending(true)
    setError('')
    try {
      await api('/me/favorites/' + listing.id, { method: favorite ? 'DELETE' : 'PUT', csrf: session.data?.csrfToken })
      setUpdated({ original: listing.favorite, value: !favorite })
      await Promise.all(['listings', 'listing', 'favorites'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
    } catch (failure) { setError(explain(failure)) }
    finally { setPending(false) }
  }

  return <article className="listing-card" aria-labelledby={id}>
    <div className="card-image" ref={photoSlot}>
      <Link to={link} state={state} tabIndex={-1} aria-hidden="true" onClick={openListing}>{showPhoto && <Photo src={listing.photos[0]?.thumbnailUrl ?? listing.photos[0]?.url} alt="" eager={eager} />}</Link>
      <span className="condition-label">{titleCase(listing.condition)}</span>
      {!demo && viewer?.id !== listing.seller.id && (!viewer || listing.allowedActions.includes('favorite')) && <button type="button" className="icon-button card-save" aria-label={(favorite ? 'Remove saved listing ' : 'Save listing ') + listing.title} aria-pressed={favorite} disabled={pending} onClick={toggleFavorite}><Icon name={favorite ? 'filledHeart' : 'heart'} /></button>}
    </div>
    <div className="card-body">
      <div className="card-title-row"><h3 id={id}><Link to={link} state={state} onClick={openListing}><span title={listing.title}>{listing.title}</span></Link></h3><strong>{price(listing.priceMinor, listing.currency)}</strong></div>
      <p className="card-meta"><Icon name="pin" /> {pickZone(listing.pickupZone)}</p>
      <p className="card-evidence"><Icon name={listing.seller.evidenceCount ? 'check' : 'account'} /> {listing.seller.evidenceCount ? listing.seller.evidenceCount + ' verified ' + (listing.seller.evidenceCount === 1 ? 'trade' : 'trades') : 'New member · 0 verified trades'}</p>
      {listing.seller.score != null && <p className="card-evidence">Seller score {listing.seller.score}/100</p>}
      {listing.availableUntil && <p className="card-meta">Pickup by {new Intl.DateTimeFormat('en-AU', { timeZone:'Australia/Melbourne',day:'numeric',month:'short' }).format(new Date(listing.availableUntil))}</p>}
      {compare && <button className="button minimal compare-select" disabled={!compare.selected && compare.full} aria-pressed={compare.selected} aria-label={'Compare ' + listing.title} onClick={compare.toggle}>{compare.selected ? '✓ In comparison' : '+ Compare'}</button>}
      {demo && <span className="demo-tag">Demo campus</span>}
      {error && <Status tone="danger">{error}</Status>}
    </div>
  </article>
}

function pickupDeadline(days: number) {
  const date = new Date()
  date.setUTCDate(date.getUTCDate() + days)
  date.setUTCHours(23, 59, 59, 999)
  return date.toISOString()
}

export function Discovery({ scope }: { scope: Scope }) {
  const session = useSession()
  const viewer = session.data?.viewer
  const demo = scope === 'campus' && !viewer && !!session.data?.demoEnabled
  const identity = accessKey(viewer)
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const mode = params.get('view') || 'list'
  const compareIds = [...new Set((params.get('compare') || '').split(',').filter((v) => /^[0-9a-f-]{36}$/i.test(v)))].slice(0,3)
  const updateCompare = useCallback((ids: string[]) => {
    setParams((prev) => { const next = new URLSearchParams(prev); if (ids.length) next.set('compare',ids.join(',')); else next.delete('compare'); return next }, {replace:true})
  }, [setParams])
  const [layout, setLayout] = useState<'grid' | 'compact'>('grid')
  const [filterOpen, setFilterOpen] = useState(false)
  const [saveOpen, setSaveOpen] = useState(false)
  const [saveFeedback, setSaveFeedback] = useState('')

  const communities = useQuery({
    queryKey: ['communities', identity],
    queryFn: ({ signal }) => api<Community[]>('/communities', { signal }),
    enabled: scope === 'campus' && demo,
  })
  const viewerCampuses = viewer?.memberships.filter((entry) => entry.kind.toLowerCase() === 'campus' && entry.status?.toLowerCase() === 'active') ?? []
  const demoCampuses = communities.data?.filter((entry) => entry.demo && entry.kind.toLowerCase() === 'campus') ?? []
  const options = useQuery({
    queryKey: optionsKey(identity, demo),
    queryFn: ({ signal }) => getOptions(demo, signal),
  })
  const chosenCampus = params.get('community')
  const community = scope === 'campus'
    ? demo ? demoCampuses.find((entry) => entry.id === chosenCampus)?.id ?? options.data?.previewCommunityId ?? (options.isFetching ? undefined : demoCampuses[0]?.id)
      : viewerCampuses.find((entry) => entry.communityId === chosenCampus)?.communityId ?? viewerCampuses[0]?.communityId
    : undefined
  const request = new URLSearchParams(params)
  request.delete('compare')
  request.delete('view')
  if (mode === 'move-out' && !request.has('pickupBy')) {
    request.set('pickupBy', pickupDeadline(30))
  }
  request.set('scope', scope)
  request.set('limit', '12')
  if (community) request.set('community', community)
  if (demo) request.set('demo', 'true')
  const listingQuery = useQuery({
    queryKey: ['listings', identity, request.toString()],
    queryFn: ({ signal }) => api<BrowseResult>('/listings?' + request.toString(), { signal }),
    enabled: scope !== 'campus' || !!community,
    refetchInterval: 5000,
  })
  const loaded = listingQuery.isSuccess
  const route = location.pathname + location.search
  useLayoutEffect(() => {
    const saved = loaded ? pendingBrowseReturn(route) : null
    if (!saved) return
    const frame = requestAnimationFrame(() => restoreBrowsePosition(saved))
    return () => cancelAnimationFrame(frame)
  }, [loaded, route, location.key])

  function change(values: Record<string, string>, clear = false) {
    const next = new URLSearchParams(params)
    if (clear) for (const key of [...filterKeys, 'mapBounds']) next.delete(key)
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    next.delete('cursor')
    // Replace the active result links before another keyboard event can target the old query.
    flushSync(() => setParams(next))
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    change({ q: String(new FormData(event.currentTarget).get('q')).trim() })
  }

  const rows = listingQuery.isError ? [] : listingQuery.data?.items ?? []
  const activeFilters = filterKeys.filter((key) => key !== 'q' && key !== 'sort' && params.has(key)).length + Number(params.has('mapBounds'))
  const sectionTitle = scope === 'nearby' ? 'Listings near you' : scope === 'campus' ? 'My Campus listings'
    : mode === 'radar' ? 'Community Radar' : mode === 'move-out' ? 'Move-out Market' : 'Secondhand on campus.'
  const cover = scope === 'explore' && mode === 'list' && !params.has('q') && !activeFilters && !params.has('cursor')
  const categoryName = options.data?.categories.find(category => category.id === params.get('category'))?.name
  const resultsTitle = params.get('q') ? 'Results for “' + params.get('q') + '”' : categoryName || 'Local listings'
  const viewSearch = new URLSearchParams(params)
  viewSearch.delete('cursor')
  viewSearch.delete('community')
  for (const name of ['radiusKm', 'zone', 'area', 'mapBounds', 'compare']) viewSearch.delete(name)
  return <>
    <header className={'market-heading' + (cover ? ' market-cover' : ' market-compact')}>
      <div className="market-intro">
        <div className="market-context"><span>Campus marketplace</span>{session.data?.demoEnabled && <span className="realm-note">Demo market</span>}</div>
        <h1>{sectionTitle}</h1>
        {cover && <p className="market-subtitle">Buy, sell and arrange pickup in your community.</p>}
      <form className="search-form" onSubmit={search}>
        <Icon name="search" />
        <label className="sr-only" htmlFor="market-search">Search listings</label>
        <input key={params.get('q') ?? ''} id="market-search" name="q" defaultValue={params.get('q') ?? ''} placeholder="Search bikes, books, furniture…" maxLength={120} />
        <button className="button primary" type="submit">Search</button>
      </form>
      </div>
      {cover && <picture><source media="(max-width: 767px)" srcSet={marketSmall} /><img className="market-scene" src={marketScene} alt="" width="960" height="400" /></picture>}
    </header>
    <div className="discovery-navigation">
      <nav className="scope-tabs" aria-label="Marketplace scope">
        {scopes.map(({ id, label, icon }) => <NavLink key={id} to={scopePath[id] + (viewSearch.size ? '?' + viewSearch : '')} end><Icon name={icon} />{label}</NavLink>)}
      </nav>
      <nav className="discovery-modes" aria-label="Discovery experiences">
        {([['list','Listings','items'],['radar','Community Radar','pin'],['move-out','Move-out Market','trade']] as const).map(([view,label,icon]) =>
          <button key={view} aria-pressed={mode===view} onClick={() => change({view:view==='list'?'':view})}><Icon name={icon}/>{label}</button>)}
        <Link to="/want-board"><Icon name="chat"/>Want Board</Link>
      </nav>
    </div>
    {mode==='move-out' && <section className="moveout-banner" aria-label="Move-out deadline"><p>Listings with a pickup deadline {params.has('pickupBy') ? 'within your selected dates' : 'in the next 30 days'}.</p>
      <div className="button-row" role="group" aria-label="Pickup deadline window">{[7, 14, 30].map(days =>
        <button type="button" className="button" key={days} aria-pressed={request.get('pickupBy') === pickupDeadline(days)}
          onClick={() => change({pickupBy: days === 30 ? '' : pickupDeadline(days)})}>{days} days</button>)}</div></section>}
    {demo && <p className="scope-notice"><span className="demo-tag">Demo campus</span> Sample listings only. This preview gives no private campus access.</p>}
    {scope === 'campus' && demoCampuses.length > 1 && <label className="campus-select">Demo campus <select value={community ?? ''} onChange={(event) => change({ community: event.target.value })}>{!community && <option value="" disabled>Finding a preview campus</option>}{demoCampuses.map((campus) => <option key={campus.id} value={campus.id}>{campus.name}</option>)}</select></label>}
    {scope === 'campus' && viewerCampuses.length > 1 && <label className="campus-select">Campus <select value={community} onChange={(event) => change({ community: event.target.value })}>{viewerCampuses.map((campus) => <option key={campus.communityId} value={campus.communityId}>{campus.name}</option>)}</select></label>}
    <div className="catalog-controls">
    {scope !== 'campus' ? <nav className="category-strip" aria-label="Listing categories">
      <button type="button" aria-pressed={!params.has('category')} onClick={() => change({ category: '' })}>All items</button>
      {options.data?.categories.map(({ id, name }) => <button type="button" aria-pressed={params.get('category') === id} onClick={() => change({ category: params.get('category') === id ? '' : id })} key={id}>{name}</button>)}
    </nav> : <span />}
      <button type="button" className="button filter-trigger" onClick={() => setFilterOpen(true)}><Icon name="filter" />Filters{activeFilters > 0 ? ' (' + activeFilters + ')' : ''}</button>
    </div>
    {mode==='radar' && (!viewer && scope==='campus' ? demo : true) && <Suspense fallback={<Status>Loading Community Radar</Status>}>
      <Radar zones={options.data?.zones ?? []} counts={!listingQuery.isError ? listingQuery.data?.radarZones ?? [] : []} selected={params.get('area')} select={(id) => change(id ? {area:id, mapBounds:''} : {area:''})}
        bounds={params.get('mapBounds')} searchView={extent => change({mapBounds: extent, area: ''})} listings={rows} demo={demo}/>
    </Suspense>}
    {mode !== 'radar' && params.has('mapBounds') && <button className="button minimal" onClick={() => change({mapBounds: ''})}>Clear map boundary <Icon name="close" /></button>}
    <ListingComparison ids={compareIds} demo={demo} identity={identity} update={updateCompare}/>
    <CommunityNotices scope={scope} communityId={community}/>
    <section className="listings-section" aria-labelledby="listing-heading" aria-busy={listingQuery.isPending && listingQuery.isFetching}>
      <div className="section-title">
        <div className="results-heading"><h2 id="listing-heading">{resultsTitle}</h2>
          <p className="subtle" role="status">{listingQuery.isPending && listingQuery.isFetching ? 'Loading listings' : listingQuery.isSuccess ? listingQuery.data.total + (listingQuery.data.total === 1 ? ' item' : ' items') : ''}</p>
        </div>
        <div className="listing-actions">
          <div className="layout-switch" role="group" aria-label="Listing layout">
            {(['grid','compact'] as const).map(item => <button type="button" key={item} aria-label={item === 'grid' ? 'Photo grid' : 'Compact list'} title={item === 'grid' ? 'Photo grid' : 'Compact list'} aria-pressed={layout === item} onClick={() => setLayout(item)}><Icon name={item === 'grid' ? 'grid' : 'list'} /></button>)}
          </div>
          <button className="button minimal save-search" type="button" onClick={() => setSaveOpen(true)}><Icon name="notification" />Save search</button>
          <label className="sr-only" htmlFor="order">Sort listings</label>
          <select id="order" value={params.get('sort') ?? 'relevance'} onChange={(event) => change({ sort: event.target.value })}>
            <option value="relevance">Relevance</option><option value="newest">Newest</option><option value="price-asc">Price low to high</option><option value="price-desc">Price high to low</option>
          </select>
        </div>
      </div>
      {saveFeedback && <Status tone="success">{saveFeedback}</Status>}
      {listingQuery.isError ? <div className="empty-panel"><Status tone="danger">{explain(listingQuery.error)}</Status><button className="button" onClick={() => void listingQuery.refetch()}>Try again</button></div> : null}
      {scope === 'campus' && !community && !session.isPending && !communities.isFetching && !options.isFetching && <div className="empty-panel">
        <Icon name="school" size="medium" />
        <h3>{viewer ? 'Campus access requires an active affiliation' : 'Browse public listings to get started'}</h3>
        <p>{viewer ? 'Request membership or check a pending request in your account.' : 'Private campus items are available to eligible members with active affiliation.'}</p>
        <div className="button-row">{viewer ? <Link className="button" to="/account">Manage campus access</Link> : <SignInLink destination="/campus" />}<Link className="button" to="/">Browse Explore</Link></div>
      </div>}
      {listingQuery.isFetching && !rows.length && <div className="card-grid" aria-hidden="true">{[1, 2, 3, 4].map((item) => <div className="skeleton-card" key={item} />)}</div>}
      {listingQuery.isSuccess && !rows.length && <div className="empty-panel"><Icon name="search" size="medium" /><h3>No listings match these filters</h3><p>Try another category, pickup area or price range.</p><div className="button-row"><button className="button" onClick={() => change({}, true)}>Clear filters</button>{scope !== 'explore' && <Link className="button" to="/">Browse Explore</Link>}</div></div>}
      <div className={'card-grid' + (layout === 'compact' ? ' compact-results' : '')}>
        {rows.map((listing, index) => <ListingCard key={identity + listing.id} listing={listing} eager={index === 0} deferPhoto={index >= 4} demo={demo} compare={{selected:compareIds.includes(listing.id), full:compareIds.length>=3,
          toggle:() => updateCompare(compareIds.includes(listing.id) ? compareIds.filter((id) => id!==listing.id) : [...compareIds,listing.id])}} onOpen={(from, scrollTop) => rememberBrowsePosition(from, listing.id, scrollTop)} />)}
      </div>
      {(listingQuery.data?.nextCursor || params.has('cursor')) && <nav className="pagination" aria-label="Listing pages">
        {params.has('cursor') && <button type="button" className="button" onClick={() => change({})}><Icon name="previous" />First page</button>}
        {listingQuery.data?.nextCursor && <button type="button" className="button" onClick={() => {
          const next = new URLSearchParams(params)
          next.set('cursor', listingQuery.data!.nextCursor!)
          setParams(next)
          document.getElementById('listing-heading')?.scrollIntoView()
        }}>Next page<Icon name="next" /></button>}
      </nav>}
    </section>
    {filterOpen && <Filters scope={scope} params={params} options={options.data} results={listingQuery.data} onClose={() => setFilterOpen(false)} onApply={(values) => { change(values); setFilterOpen(false) }} onClear={() => { change({}, true); setFilterOpen(false) }} />}
    {saveOpen && <SaveSearch scope={scope} params={request} demo={demo} destination={route} close={() => setSaveOpen(false)} saved={() => { setSaveFeedback('Search saved. Manage alerts from Saved.'); setSaveOpen(false) }} />}
  </>
}

function Filters({ scope, params, options, results, onClose, onApply, onClear }: {
  scope: Scope; params: URLSearchParams; options?: CatalogOptions; results?: BrowseResult; onClose: () => void; onApply: (values: Record<string, string>) => void; onClear: () => void
}) {
  const [error, setError] = useState('')
  const dollars = (key: string) => params.has(key) ? String(Number(params.get(key)) / 100) : ''
  const dateValue = params.get('pickupBy')
  const dateOnly = dateValue && Number.isFinite(Date.parse(dateValue)) ? pickupInput(dateValue).split('T')[0] : ''

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>
    const min = values.minPriceMinor ? amountToMinor(values.minPriceMinor) : null
    const max = values.maxPriceMinor ? amountToMinor(values.maxPriceMinor) : null
    if ((values.minPriceMinor && min === null) || (values.maxPriceMinor && max === null) || (min !== null && max !== null && min > max)) {
      setError('Enter a valid AUD price range. The minimum must be no greater than the maximum.')
      return
    }
    if (values.radiusKm && !values.zone) {
      setError('Choose a pickup area before setting a radius.')
      return
    }
    const cutoff = values.pickupBy && australianTime(values.pickupBy + 'T23:59')
    onApply({
      ...values, includeNew: values.minScore && !values.includeNew ? 'false' : '', minPriceMinor: min?.toString() ?? '', maxPriceMinor: max?.toString() ?? '',
      pickupBy: cutoff ? new Date(Date.parse(cutoff) + 59_999).toISOString() : '',
    })
  }
  return <Modal title="Filters" onClose={onClose}><form className="form-stack" onSubmit={apply}>
    <label>Category<select name="category" defaultValue={params.get('category') ?? ''}><option value="">All categories</option>{options?.categories.map((category) => <option key={category.id} value={category.id}>{category.name}{facetCount(results, 'categories', category.id)}</option>)}</select></label>
    <label>Condition<select name="condition" defaultValue={params.get('condition') ?? ''}><option value="">Any condition</option>{options?.conditions.map((condition) => <option key={condition.id} value={condition.id}>{condition.name}{facetCount(results, 'conditions', condition.id)}</option>)}</select></label>
    <label>Pickup area<select name="zone" defaultValue={params.get('zone') ?? ''}><option value="">Any pickup area</option>{options?.zones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name}{facetCount(results, 'zones', zone.id)}</option>)}</select></label>
    {scope === 'nearby' && <label>Radius from your chosen area (km)<input type="number" min={1} max={50} name="radiusKm" defaultValue={params.get('radiusKm') ?? ''} /></label>}
    <div className="field-pair"><label>Minimum price (AUD)<input inputMode="decimal" name="minPriceMinor" defaultValue={dollars('minPriceMinor')} /></label><label>Maximum price (AUD)<input inputMode="decimal" name="maxPriceMinor" defaultValue={dollars('maxPriceMinor')} /></label></div>
    <label>Semester<input name="semester" maxLength={80} defaultValue={params.get('semester') ?? ''} placeholder="e.g. Semester 1"/></label>
    <label>Minimum seller score<input name="minScore" type="number" min="0" max="100" defaultValue={params.get('minScore') ?? ''}/></label>
    <label className="check-row"><input type="checkbox" name="includeNew" defaultChecked={params.get('includeNew') !== 'false'}/>Include new members in score-filtered results</label>
    <label>Pickup by<input type="date" name="pickupBy" defaultValue={dateOnly} /></label>
    {error && <Status tone="danger">{error}</Status>}
    <div className="button-row"><button className="button" type="button" onClick={onClear}>Clear filters</button><button className="button primary" type="submit">Apply filters</button></div>
  </form></Modal>
}

function facetCount(results: BrowseResult | undefined, facet: keyof BrowseResult['facets'], id: string) {
  const count = results?.facets[facet].find((entry) => entry.id === id)?.count
  return count === undefined ? '' : ' (' + count + ')'
}

function SaveSearch({ scope, params, demo, destination, close, saved }: { scope: Scope; params: URLSearchParams; demo: boolean; destination: string; close: () => void; saved: () => void }) {
  const { data } = useSession()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setError('')
    setPending(true)
    try {
      await api('/me/saved-searches', { method: 'POST', csrf: data?.csrfToken, body: { ...searchSnapshot(params, scope, String(form.get('name')).trim()), alerts: form.has('alerts') } })
      void queryClient.invalidateQueries({ queryKey: ['saved-searches'] })
      saved()
    } catch (failure) { setError(explain(failure)) }
    finally { setPending(false) }
  }
  return <Modal title="Save search" onClose={close}>
    {!data?.viewer || demo ? <div className="form-stack"><p>Sign in to save a live search and choose whether to get in-app match alerts.</p><SignInLink destination={destination} /></div> : params.has('mapBounds') && !params.get('area') ? <p>To save alerts for this map, select one pickup area or clear the map boundary.</p> : <form className="form-stack" onSubmit={submit}>
      <label>Search name<input name="name" required maxLength={80} defaultValue={params.get('q') || 'My marketplace search'} /></label>
      <label className="check-row"><input name="alerts" type="checkbox" /> Notify me about new eligible matches</label>
      {error && <Status tone="danger">{error}</Status>}
      <button className="button primary" disabled={pending}>{pending ? 'Saving search…' : 'Save search'}</button>
    </form>}
  </Modal>
}
