export interface WantCriteria {
  title: string
  keywords: string
  categoryIds: string[]
  minPriceMinor: number
  maxPriceMinor: number
  conditions: string[]
  publicScope: boolean
  campusIds: string[]
  pickupZoneIds: string[]
  radiusZoneId: string | null
  radiusKm: number | null
  deadline: string
  alertsEnabled: boolean
}

export interface WantRequest {
  id: string
  revision: number
  criteria: WantCriteria
  state: 'open' | 'expired' | 'closed'
  updatedAt: string
}

interface Choice { id: string; name: string }

export interface WantOptions {
  categories: Choice[]
  conditions: Choice[]
  campuses: Choice[]
  zones: (Choice & { communityId: string | null })[]
}

export interface WantListing {
  id: string
  revision: number
  title: string
  condition: string
  priceMinor: number
  pickupArea: string
  scope: 'public' | 'campus'
}

export interface WantMatch {
  listing: WantListing
  reasons: string[]
  distanceKm: number | null
}

export interface WantMatchPage {
  items: WantMatch[]
  proposals: { match: WantMatch; proposedAt: string }[]
}

export interface WantSellerRequest {
  id: string
  revision: number
  categories: string[]
  minPriceMinor: number
  maxPriceMinor: number
  conditions: string[]
  deadline: string
  listings: { listing: WantListing; proposed: boolean }[]
}

export interface WantAlert {
  requestId: string
  requestTitle: string
  match: WantMatch
  createdAt: string
}

export interface WantItems<T> { items: T[] }

export const wantPath = '/want-board'
