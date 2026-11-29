// Generated from docs/api/next-reputation-v2.json by scripts/next/generate-api-types.py.

export type TrustRole = "BUYER" | "SELLER"

export type TrustDimension = {
  dimension: string
  observations: number
  positives: number
  raw: number
  estimate: number
  weight: number
}

export type TrustSummary = {
  role: TrustRole
  asOf: string
  windowStart: string
  ruleVersion: string
  prior: {
  positive: number
  negative: number
}
  verifiedTrades: number
  verifiedReviews: number
  eligibleTrades: number
  counterparties: number
  score: number | null
  strength: "INSUFFICIENT" | "LIMITED" | "MORE_HISTORY"
  dimensions: Array<TrustDimension>
}

export type HistoryEntry = {
  eventId: string
  role: TrustRole
  dimension: string
  reason: string
  effectiveAt: string
  ruleVersion: string
  caseId: string | null
  operation: string
}

export type HistoryPage = {
  items: Array<HistoryEntry>
  next: string | null
}
