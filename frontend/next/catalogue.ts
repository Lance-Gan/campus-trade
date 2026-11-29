import { api } from './api'
import type { Viewer } from './api'

export type Scope = 'explore' | 'nearby' | 'campus'

export interface Zone {
  id: string
  name: string
  suburb: string
  latitude?: number
  longitude?: number
  demo: boolean
  communityId: string | null
}

export interface PhotoRecord {
  id: string
  url: string
  thumbnailUrl?: string
  width: number
  height: number
}

export interface BundleItem {
  name: string
  photoId?: string | null
  defects: string | null
}

export interface InventorySelection {
  itemId: string
  photoId: string | null
  defects: string | null
}

export interface ListingRepresentation {
  kind: 'single' | 'bundle'
  items: InventorySelection[]
}

export interface Listing {
  id: string
  revision: number
  materialRevision: number
  title: string
  description: string
  condition: string
  defects: string
  priceMinor: number
  currency: string
  categoryId: string
  scope: 'public' | 'campus'
  communityId: string | null
  pickupZoneId: string | null
  pickupZone: Zone | null
  availableUntil: string | null
  pickupPreference: string
  attributes: Record<string, string>
  editorial: string
  availability: string
  reserved: boolean
  sold: boolean
  demo: boolean
  publishedAt: string | null
  updatedAt: string
  seller: { id: string; displayName: string; demo: boolean; evidenceCount: number; score: number | null; strength: string }
  photos: PhotoRecord[]
  favorite: boolean
  allowedActions: string[]
  reviewReason?: string | null
  viewCount?: number
  kind?: ListingRepresentation['kind']
  bundleItems?: BundleItem[]
  representation?: { kind: ListingRepresentation['kind']; items: (InventorySelection & { name: string })[] } | null
}

export interface CatalogOptions {
  previewCommunityId?: string | null
  categories: { id: string; name: string; attributes: { key: string; label: string }[] }[]
  conditions: { id: string; name: string }[]
  zones: Zone[]
}

export interface BrowseResult {
  items: Listing[]
  nextCursor: string | null
  total: number
  radarZones: { id: string; count: number }[]
  facets: Record<'categories' | 'conditions' | 'zones', { id: string; count: number }[]>
}

export interface SavedSearch {
  id: string
  name: string
  scope: Scope
  community?: string
  zone?: string
  radiusKm?: number
  area?: string
  semester?: string
  minScore?: number
  includeNew?: boolean
  q?: string
  category?: string
  condition?: string
  minPriceMinor?: number
  maxPriceMinor?: number
  pickupBy?: string
  sort?: string
  alerts: boolean
  createdAt: string
}

export const optionsKey = (identity: string, demo: boolean) => ['catalog-options', identity, demo]
export const getOptions = (demo: boolean, signal?: AbortSignal) => api<CatalogOptions>('/catalog/options' + (demo ? '?demo=true' : ''), { signal })
export const scopePath: Record<Scope, string> = { explore: '/', nearby: '/nearby', campus: '/campus' }

export function accessKey(viewer?: Viewer | null) {
  if (!viewer) return 'guest'
  return [viewer.id, viewer.staff, ...viewer.memberships.map((member) => member.communityId + '·' + member.expiresAt + '·' + member.evidenceClass)].join('/')
}

export function titleCase(value?: string | null) {
  if (!value) return ''
  return value.toLowerCase().split(/[-_ ]+/).map((word) => word[0]?.toUpperCase() + word.slice(1)).join(' ')
}

export function listingHref(listing: { id: string }, demo = false) {
  return '/listings/' + encodeURIComponent(listing.id) + (demo ? '?demo=true' : '')
}

export function pickZone(zone?: Zone | null) {
  return zone ? zone.name : 'Pickup area to be arranged'
}

export const filterKeys = ['q', 'category', 'condition', 'zone', 'radiusKm', 'minPriceMinor', 'maxPriceMinor', 'pickupBy', 'sort', 'area', 'semester', 'minScore', 'includeNew'] as const

export function searchSnapshot(params: URLSearchParams, scope: Scope, name: string) {
  const selected = Object.fromEntries([...params].filter(([key, value]) => value && [...filterKeys, 'community'].some((allowed) => allowed === key)))
  const integer = (value?: string) => value ? Number(value) : undefined
  return { ...selected, name, scope, alerts: false, minPriceMinor: integer(selected.minPriceMinor), maxPriceMinor: integer(selected.maxPriceMinor), radiusKm: integer(selected.radiusKm) }
}

export function savedHref(search: SavedSearch) {
  const params = new URLSearchParams()
  for (const key of [...filterKeys, 'community'] as const) {
    const value = search[key]
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value))
  }
  return scopePath[search.scope] + (params.size ? '?' + params : '')
}

const melbourneLocalTime = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

export function pickupInput(value?: string | null): string {
  if (!value) return ''
  const parts = Object.fromEntries(melbourneLocalTime.formatToParts(new Date(value)).map(({ type, value }) => [type, value]))
  return parts.year + '-' + parts.month + '-' + parts.day + 'T' + parts.hour + ':' + parts.minute
}

export function australianTimes(value?: string) {
  if (!value) return []
  const asUtc = Date.parse(value + ':00Z')
  if (Number.isNaN(asUtc)) return []
  const possibilities = [11, 10].map((hours) => new Date(asUtc - hours * 3_600_000).toISOString())
  return possibilities.filter((candidate) => pickupInput(candidate) === value)
}

export function australianTime(value?: string) {
  return australianTimes(value)[0] ?? null
}
