import { useEffect, useMemo, useRef, useState } from 'react'
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { Map as GLMap, Marker as GLMarker } from 'maplibre-gl'
import { Link, useLocation } from 'react-router-dom'
import { listingHref } from './catalogue'
import type { Listing, Zone } from './catalogue'
import { price } from './api'
import { rememberBrowsePosition } from './navigation'
import { Icon, Photo, Status } from './ui'
import './radar.css'

type Area = Zone & { count: number }
type Centre = [number, number]
const melbourne: Centre = [144.965, -37.79]

function sameExtent(left: string, right: string | null) {
  if (!left || !right) return false
  const other = right.split(',').map(Number)
  return other.length === 4 && left.split(',').every((v, i) => Math.abs(Number(v) - other[i]) < 0.00003)
}

// Original local schematic. All positions are public area centroids; no member location enters the renderer.
const district = (west: number, south: number, east: number, north: number) => ({
  type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [[
    [west, south], [east, south], [east, north], [west, north], [west, south],
  ]] },
})
const parks = { type: 'FeatureCollection' as const, features: [
  district(144.938, -37.795, 144.952, -37.778), district(144.967, -37.805, 144.972, -37.799),
  district(144.946, -37.78, 144.956, -37.767), district(144.984, -37.771, 144.996, -37.759),
  district(144.977, -37.816, 144.984, -37.809), district(144.953, -37.789, 144.959, -37.784),
] }
const streets = { type: 'FeatureCollection' as const, features: [
  ...Array.from({ length: 75 }, (_, i) => [[144.73 + i * .006, -37.98], [144.75 + i * .006, -37.82], [144.77 + i * .006, -37.66]]),
  ...Array.from({ length: 64 }, (_, i) => [[144.73, -37.99 + i * .005], [144.92, -37.972 + i * .005], [145.21, -37.953 + i * .005]]),
].map((coordinates) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates } })) }

export function Radar({ zones, counts, selected, select, bounds, searchView, listings, demo }: {
  bounds: string | null; searchView: (extent: string) => void; listings: Listing[]; demo: boolean
  zones: Zone[]; counts: { id: string; count: number }[]; selected: string | null; select: (id: string) => void
}) {
  const location = useLocation()
  const [viewport, setViewport] = useState('')
  const [volume, setVolume] = useState(false)
  const desiredBounds = useRef(bounds)
  const host = useRef<HTMLDivElement>(null)
  const gl = useRef<GLMap | null>(null)
  const callback = useRef(select)
  const current = useRef<Area[]>([])
  const selectedId = useRef(selected)
  const renderMap = useRef<(() => void) | null>(null)
  const [failure, setFailure] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [focusGroup, setFocusGroup] = useState<string[]>([])
  const areas = useMemo(() => counts.flatMap((c) => {
    const zone = zones.find((z) => z.id === c.id)
    return zone && Number.isFinite(zone.latitude) && Number.isFinite(zone.longitude) ? [{ ...zone, count: c.count }] : []
  }).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)), [counts, zones])
  useEffect(() => { callback.current = select; current.current = areas; selectedId.current = selected; desiredBounds.current = bounds; renderMap.current?.() }, [areas, selected, select, bounds])

  useEffect(() => {
    let disposed = false
    let markers: GLMarker[] = []
    let observer: ResizeObserver | undefined
    let map: GLMap | undefined
    const container = host.current
    if (!container) return
    const fail = () => { if (!disposed) setFailure(true) }
    async function start() {
      const [{ Map, Marker, LngLatBounds, setWorkerUrl }] = await Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl.css')])
      if (disposed || !container) return
      setWorkerUrl(mapWorkerUrl)
      map = new Map({ container, center: melbourne, zoom: 12.6, minZoom: 2, maxZoom: 15.5,
        renderWorldCopies: false, attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, scrollZoom: false,
        style: { version: 8, sources: { parks: { type: 'geojson', data: parks }, roads: { type: 'geojson', data: streets } }, layers: [
          { id: 'ground', type: 'background', paint: { 'background-color': '#eae8dd' } },
          { id: 'road-edge', type: 'line', source: 'roads', paint: { 'line-color': '#d6d4c7', 'line-width': ['interpolate',['linear'],['zoom'],9,.6,13,4,16,9] } },
          { id: 'road', type: 'line', source: 'roads', paint: { 'line-color': '#faf9ef', 'line-width': ['interpolate',['linear'],['zoom'],9,.3,13,2.5,16,7] } },
          { id: 'parks', type: 'fill', source: 'parks', paint: { 'fill-color': '#adc99c', 'fill-opacity': .83, 'fill-outline-color':'#9bb994' } },
        ] } })
      gl.current = map
      map.touchZoomRotate.disableRotation()
      const fit = (items: Area[]) => {
        if (!map || !items.length) return
        const bounds = new LngLatBounds()
        items.forEach((x) => bounds.extend([x.longitude!, x.latitude!]))
        map.fitBounds(bounds, { padding: 56, maxZoom: items.length === 1 ? 14 : 13.5, duration: 0 })
      }
      let signature = ''
      let appliedBounds: string | null | undefined
      const paint = () => {
        if (!map || disposed) return
        const items = current.current
        const extent = map.getBounds()
        const coordinates = [Math.max(-180, extent.getWest()), Math.max(-90, extent.getSouth()), Math.min(180, extent.getEast()), Math.min(90, extent.getNorth())]
        const visible = coordinates.map(n => n.toFixed(5)).join(',')
        const desired = desiredBounds.current
        if (desired !== appliedBounds && (desired || items.length)) {
          appliedBounds = desired
          const saved = desired?.split(',').map(Number)
          if (saved?.length === 4 && saved.every(Number.isFinite) && saved[0] < saved[2] && saved[1] < saved[3]) {
            if (!sameExtent(visible, desired)) {
              map.fitBounds([[saved[0], saved[1]], [saved[2], saved[3]]], { duration: 0 })
              return
            }
          } else if (!selectedId.current) {
            fit(items)
            return
          }
        }
        setViewport(visible)
        const groups: Area[][] = []
        for (const area of items) {
          const point = map.project([area.longitude!, area.latitude!])
          const same = groups.find((g) => point.dist(map!.project([g[0].longitude!, g[0].latitude!])) < 53)
          if (same) same.push(area); else groups.push([area])
        }
        const nextSignature = JSON.stringify([selectedId.current, groups.map(group => group.map(area => [area.id, area.count, area.name, area.longitude, area.latitude]))])
        if (signature === nextSignature) return
        signature = nextSignature
        const focused = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.radarArea : undefined
        markers.forEach(marker => marker.remove())
        markers = []
        for (const group of groups) {
          const area = group[0], count = group.reduce((sum, point) => sum + point.count, 0)
          const button = document.createElement('button')
          button.type = 'button'; button.className = 'radar-pin' + (group.some((a) => a.id === selectedId.current) ? ' is-active' : '')
          button.dataset.radarArea = area.id
          button.style.setProperty('--volume-radius', Math.min(30, Math.sqrt(count) * 2.5) + 'px')
          button.textContent = String(count) + (group.length > 1 ? ' ' : '')
          if (group.length > 1) {
            const label = document.createElement('span')
            label.className = 'radar-marker-label'
            label.textContent = 'listings in ' + group.length + ' areas'
            button.append(label)
          }
          button.setAttribute('aria-label', group.length > 1 ? count + ' listings in ' + group.length + ' areas' : count + ' listings at ' + area.name)
          button.onclick = () => {
            if (group.length === 1) { callback.current(area.id); return }
            setFocusGroup(group.map((a) => a.id)); fit(group)
            requestAnimationFrame(() => document.getElementById('radar-area-' + area.id)?.focus({ preventScroll: true }))
          }
          markers.push(new Marker({ element: button }).setLngLat([area.longitude!, area.latitude!]).addTo(map))
          if (focused && group.some(point => point.id === focused)) button.focus({ preventScroll: true })
        }
      }
      renderMap.current = paint
      map.on('load', paint); map.on('moveend', paint)
      map.on('idle', () => {
        if (map?.isSourceLoaded('parks') && map.isSourceLoaded('roads')) container.dataset.ready = 'true'
      })
      map.on('error', fail)
      map.on('webglcontextlost', fail)
      observer = new ResizeObserver(() => { map?.resize() }); observer.observe(container)
      paint()
    }
    void start().catch(fail)
    return () => { disposed = true; renderMap.current = null; observer?.disconnect(); markers.forEach((m) => m.remove()); map?.remove(); gl.current = null }
  }, [attempt])

  const group = focusGroup.length > 1 ? areas.filter((a) => focusGroup.includes(a.id)) : []
  const shown = group.length > 1 ? group : areas
  const preview = selected ? listings.find(item => item.pickupZoneId === selected) : undefined
  const chosenArea = areas.find(area => area.id === selected)
  return <section className={'radar-layout' + (volume ? ' radar-volume' : '')} aria-label="Community Radar">
    <div className="radar-map-wrap">
      <div ref={host} className="radar-map" role="group" aria-label="Interactive map of public pickup areas" />
      <div className="radar-map-title"><span className="radar-cross" aria-hidden="true">⌖</span> Community Radar</div>
      {failure ? <div className="radar-fallback"><Status>The map is unavailable. Choose a pickup area from the list.</Status>
        <button className="button" onClick={() => { setFailure(false); setAttempt(attempt + 1) }}>Retry map</button></div> :
        <div className="radar-controls" role="group" aria-label="Map navigation">
          {([['Zoom in', '+', 0, 0], ['Zoom out', '−', 0, 0], ['Pan west', '←', -100, 0], ['Pan east', '→', 100, 0], ['Pan north', '↑', 0, -100], ['Pan south', '↓', 0, 100]] as const)
            .map(([name, symbol, x, y]) => <button key={name} aria-label={name} title={name} onClick={() => {
              const map = gl.current; if (!map) return
              if (x || y) map.panBy([x,y], { duration: 0 })
              else map.setZoom(map.getZoom() + (name === 'Zoom in' ? 1 : -1))
            }}>{symbol}</button>)}
        </div>}
      {!failure && <div className="map-search-tools"><button className="button" type="button" disabled={!viewport || sameExtent(viewport, bounds)} onClick={() => {
        setFocusGroup([]); searchView(viewport)
      }}><Icon name="search" />Search map view</button></div>}
      <small className="radar-caption">Local schematic · Public pickup areas</small>
    </div>
    <aside className="radar-areas"><h2>Pickup areas</h2><p>{bounds ? 'Showing public pickup points inside your map search.' : 'Select a public pickup point to browse its listings.'}</p>
      {bounds && <button className="button minimal" onClick={() => { setFocusGroup([]); searchView('') }}>Clear map boundary</button>}
      {!failure && <label className="check-row volume-layer"><input type="checkbox" checked={volume} onChange={event => setVolume(event.target.checked)} />Show listing volume</label>}
      {preview && chosenArea && <div className="radar-preview" id={'card-radar-preview-' + preview.id}>
        <Photo src={preview.photos[0]?.thumbnailUrl ?? preview.photos[0]?.url} alt="" />
        <div><small>{chosenArea.name}</small><Link to={listingHref(preview, demo)} state={{ from: location.pathname + location.search }} onClick={event => {
          if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0)
            rememberBrowsePosition(location.pathname + location.search, 'radar-preview-' + preview.id, window.scrollY)
        }}>{preview.title}</Link><strong>{price(preview.priceMinor, preview.currency)}</strong></div>
      </div>}
      {(selected || group.length > 1) && <button className="button minimal" onClick={() => { setFocusGroup([]); select('') }}>Show all areas</button>}
      <ul>{shown.map((area) => <li key={area.id}><button type="button" id={'radar-area-' + area.id} aria-pressed={selected === area.id}
        onClick={() => {
          if (selected === area.id) { select(''); return }
          const map = gl.current
          if (map && !failure) map.jumpTo({center: [area.longitude!, area.latitude!], zoom: Math.max(14, map.getZoom())})
          select(area.id)
        }}><Icon name="pin" /><span>{area.name}<small>{area.suburb}</small></span><strong>{area.count}</strong></button></li>)}</ul>
      {!areas.length && <p role="status">No pickup areas match these filters.</p>}
    </aside>
  </section>
}
