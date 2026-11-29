// Generated from docs/api/next-want-board-v2.json by scripts/next/generate-api-types.py.

export type WantCondition = "like-new" | "good" | "fair" | "for-parts"

export type WantRequestInput = {
  title: string
  keywords?: string | null
  categoryIds?: Array<string> | null
  minPriceMinor: number
  maxPriceMinor: number
  conditions: Array<WantCondition>
  publicScope?: boolean | null
  campusIds?: Array<string> | null
  pickupZoneIds?: Array<string> | null
  radiusZoneId?: string | null
  radiusKm?: number | null
  deadline: string
  alertsEnabled?: boolean | null
}

export type WantCriteria = {
  title: string
  keywords: string
  categoryIds: Array<string>
  minPriceMinor: number
  maxPriceMinor: number
  conditions: Array<WantCondition>
  publicScope: boolean
  campusIds: Array<string>
  pickupZoneIds: Array<string>
  radiusZoneId: string | null
  radiusKm: number | null
  deadline: string
  alertsEnabled: boolean
}

export type WantRequest = {
  id: string
  revision: number
  criteria: WantCriteria
  state: "open" | "expired" | "closed"
  updatedAt: string
}

export type WantRequestList = {
  items: Array<WantRequest>
}

export type WantChoice = {
  id: string
  name: string
}

export type WantConditionChoice = {
  id: WantCondition
  name: string
}

export type WantZone = {
  id: string
  name: string
  communityId: string | null
}

export type WantOptions = {
  categories: Array<WantChoice>
  conditions: Array<WantConditionChoice>
  campuses: Array<WantChoice>
  zones: Array<WantZone>
}

export type WantListing = {
  id: string
  revision: number
  title: string
  condition: WantCondition
  priceMinor: number
  pickupArea: string
  scope: "public" | "campus"
}

export type WantMatch = {
  listing: WantListing
  reasons: Array<string>
  distanceKm: number | null
}

export type WantSuggestedListing = {
  match: WantMatch
  proposedAt: string
}

export type WantMatchPage = {
  items: Array<WantMatch>
  proposals: Array<WantSuggestedListing>
}

export type WantSellerChoice = {
  listing: WantListing
  proposed: boolean
}

export type WantSellerRequest = {
  id: string
  revision: number
  categories: Array<string>
  minPriceMinor: number
  maxPriceMinor: number
  conditions: Array<WantCondition>
  deadline: string
  listings: Array<WantSellerChoice>
}

export type WantSellerRequestList = {
  items: Array<WantSellerRequest>
}

export type WantProposalInput = {
  listingId: string
  listingRevision: number
}

export type WantProposal = {
  requestId: string
  requestRevision: number
  listingId: string
  listingRevision: number
  createdAt: string
}

export type WantConsent = {
  alertsEnabled: boolean
}

export type WantAlert = {
  requestId: string
  requestTitle: string
  match: WantMatch
  createdAt: string
}

export type WantAlertList = {
  items: Array<WantAlert>
}
