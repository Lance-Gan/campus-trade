// Generated from docs/api/next-trade-v2.json by scripts/next/generate-api-types.py.

export type TradeSide = "BUYER" | "SELLER"

export type OfferState = "OPEN" | "ACCEPTED" | "SUPERSEDED" | "REJECTED" | "WITHDRAWN" | "EXPIRED" | "ITEM_CHANGED" | "ITEM_CLAIMED"

export type TradeState = "LEGACY_PENDING_CONFIRM" | "RESERVED" | "HANDOFF_REPORTED" | "COMPLETED" | "CANCELLED" | "EXPIRED"

export type TradeOrigin = "NATIVE" | "LEGACY"

export type TradeIssue = "HANDOFF" | "ITEM_CONDITION" | "MEETUP" | "OTHER" | "ATTENDANCE_CONFLICT"

export type OfferCard = {
  id: string
  listingId: string
  title: string
  amountMinor: number
  currency: string
  state: OfferState
  revision: number
  side: TradeSide
  expiresAt: string
  tradeId: string | null
  reservationDeadline: string | null
  roomId: string
  predecessorId: string | null
  offerNumber: number
  proposerSide: TradeSide
  addresseeSide: TradeSide
  allowedActions: Array<string>
  listingRevision: number
  tradeState: TradeState | null
  requestId: string | null
  terms?: string | null
}

export type BundleComponent = {
  name: string
  defects: string
}

export type TradeSnapshot = {
  title: string
  condition: string | null
  defects: string | null
  scope: string | null
  amountMinor: number | null
  currency: string | null
  pickupZoneId: string | null
  availableUntil: string | null
  listingRevision: number | null
  buyerAlias: string | null
  sellerAlias: string | null
  mediaClassification: string | null
  bundleItems: Array<BundleComponent>
  terms?: string | null
}

export type MeetingReminderInput = {
  meetingRevision: number
  enabled: boolean
}

export type MeetingReminderPreference = {
  meetingRevision: number | null
  enabled: boolean
  canEnable: boolean
  canDisable: boolean
  sent: boolean
}

export type TradeMeeting = {
  revision: number
  pickupZoneId: string
  pickupZoneName: string
  startsAt: string
  proposerSide: TradeSide
  status: "PROPOSED" | "CONFIRMED" | "SUPERSEDED"
  confirmationDeadline: string
}

export type TradeDispute = {
  id: string
  issue: TradeIssue
  state: string
  historical: boolean
  openedAt: string
  reviewDueAt: string
}

export type TradeEvent = {
  eventId: string
  type: string
  occurredAt: string
  version: number
}

export type TradeView = {
  id: string
  roomId: string
  listingId: string
  offerId: string | null
  side: TradeSide
  state: TradeState
  version: number
  reservedAt: string
  deadline: string | null
  hardDeadline: string | null
  origin: TradeOrigin
  disputeHold: boolean
  restrictionHold: boolean
  handoffReportedAt: string | null
  receiptConfirmedAt: string | null
  completedAt: string | null
  reviewEligible: boolean
  hidden: boolean
  meeting: TradeMeeting | null
  confirmedMeeting: TradeMeeting | null
  snapshot: TradeSnapshot
  allowedActions: Array<string>
  disputes: Array<TradeDispute>
  requestId: string | null
  attendanceMeeting?: TradeMeeting | null
}

export type TradeCase = {
  id: string
  tradeId: string
  issue: TradeIssue
  state: string
  version: number
  historical: boolean
  openedAt: string
  reviewDueAt: string
  assigned: boolean
  assignedToMe: boolean
  outcome: string | null
  basis: string | null
  reason: string | null
  evidenceNote: string | null
  requestId: string | null
}

export type DealRoom = {
  id: string
  listingId: string | null
  title: string
  counterpartId: string
  counterpartName: string
  buyerId: string
  sellerId: string
  side: "buyer" | "seller"
  tradeId: string | null
  latestOfferId: string | null
  allowedActions: Array<string>
  unreadCount: number
  updatedAt: string
  historyHiddenAt: string | null
}

export type RoomPage = {
  rooms: Array<DealRoom>
  nextBefore: string | null
}

export type RoomMessage = {
  id: string
  senderId: string
  clientMessageId: string
  text: string | null
  attachmentId: string | null
  createdAt: string
  readAt: string | null
}

export type RoomMessagePage = {
  messages: Array<RoomMessage>
  nextBefore: string | null
}

export type RoomPresence = {
  counterpartOnline: boolean
}

export type PhotoUpload = {
  id: string
}

export type RoomMessageInput = {
  clientMessageId: string
  text?: string | null
  attachmentId?: string | null
}

export type ReadCursor = {
  messageIds: Array<string>
}

export type EmptyCommand = Record<string, never>

export type InboxItem = {
  id: string
  type: string
  roomId: string | null
  createdAt: string
  readAt: string | null
  archivedAt: string | null
}

export type InboxPage = {
  items: Array<InboxItem>
  unreadCount: number
  nextBefore: string | null
}

export type SyncEvent = {
  id: string
  type: string
  roomId: string | null
  inboxId: string | null
  occurredAt: string
}

export type SyncPage = {
  events: Array<SyncEvent>
  cursor: string
  hasMore: boolean
  reset: boolean
}

export type OfferTerms = {
  amountMinor: number
  expiresAt?: string | null
  terms?: string | null
}

export type PickupProposal = {
  pickupZoneId: string
  startsAt: string
}

export type MeetingRevision = {
  meetingRevision: number
}

export type AttendanceStatement = {
  meetingRevision: number
  outcome: "PRESENT" | "OTHER_ABSENT" | "UNABLE_TO_VERIFY"
}

export type DisputeIssue = {
  issue: TradeIssue
}

export type CaseDecision = {
  outcome: "RECORD_ONLY" | "RESUME" | "COMPLETE" | "CANCEL"
  basis: "DOCUMENTED_REVIEW" | "VERIFIED_HANDOFF" | "VERIFIED_RETURN" | "VERIFIED_NON_HANDOFF"
  reason: string
  evidenceNote: string
  newDeadline?: string | null
}

export type TradeFollowUp = {
  tradeId: string
  kind: string
  dueAt: string
}
