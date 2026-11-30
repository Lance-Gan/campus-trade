// Generated from docs/api/next-seller-v2.json by scripts/next/generate-api-types.py.

export type SellerInventoryStage = "drafts" | "listed" | "reserved" | "sold" | "inactive"

export type SellerMetric = "published-listings" | "accepted-reservations" | "completed-trades" | "cohort-accepted" | "cohort-completed" | "items-recirculated"

export type SellerInventoryItem = {
  id: string
  title: string
  priceMinor: number | null
  editorial: "draft" | "pending" | "approved" | "rejected" | "hidden" | "removed"
  availability: "listed" | "off_shelf" | "archived"
  availableUntil: string | null
  updatedAt: string
  tradeId: string | null
}

export type SellerInventoryPage = {
  items: Array<SellerInventoryItem>
  nextCursor: string | null
}

export type SellerReport = {
  demo: boolean
  windowStart: string
  observationCutoff: string
  cohortEnd: string
  minimumObservationDays: number
  publishedListings: number
  acceptedReservations: number
  completedTrades: number
  cohortAccepted: number
  cohortCompleted: number
  itemsRecirculated: number
}

export type SellerEvidence = {
  id: string
  title: string | null
  listingId: string | null
  tradeId: string | null
  materialRevision: number | null
  occurredAt: string
  acceptedAt: string | null
  completedAt: string | null
  quantity: number
  hidden: boolean
}

export type SellerEvidencePage = {
  items: Array<SellerEvidence>
  nextCursor: string | null
}
