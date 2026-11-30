// Generated from docs/api/next-casework-v2.json by scripts/next/generate-api-types.py.

export type TrustRole = "BUYER" | "SELLER"

export type TrustCaseState = "OPEN" | "DECIDED" | "APPEALED" | "REOPENED"

export type ReviewState = "OPEN" | "SEALED" | "CLOSED" | "RELEASED" | "INELIGIBLE"

export type Experience = "SMOOTH" | "MIXED" | "DIFFICULT"

export type Assessment = "AS_DISCLOSED" | "DISCREPANCY" | "NOT_ASSESSED"

export type CaseIssue = "MISSED_MEETUP" | "MISDESCRIPTION" | "REFUSAL" | "REVIEW_CONTENT"

export type EvidenceKind = "ROOM_EXCERPT" | "RELEASED_REVIEW" | "TRADE_EVENT"

export type FindingOutcome = "DISMISS" | "CONFIRM" | "REDACT" | "UPHOLD" | "CORRECT" | "OVERTURN" | "REOPEN"

export type TrustDimension = "FULFILLMENT" | "MEETUP" | "AS_DESCRIBED"

export type SignalKind = "REPEATED_PAIR" | "RECIPROCAL_EXCHANGES" | "SHARED_PARTNERS" | "REVIEW_BURST" | "POSSIBLE_RETALIATION"

export type TrustCaseAck = {
  id: string
  version: number
  state: string
  requestId: string
}

export type ReviewSubmission = {
  experience: Experience
  description: Assessment
  note?: string | null
  publicNote?: boolean
}

export type VerifiedFeedback = {
  id: string
  version: number
  experience: Experience
  description: Assessment
  note: string | null
  publicNote: boolean
  releasedAt: string | null
}

export type ReviewWindow = {
  state: ReviewState
  authorRole: TrustRole
  version: number
  deadline: string | null
  canWrite: boolean
  canAddNote: boolean
  canPublishNote: boolean
  mine: VerifiedFeedback | null
  received: VerifiedFeedback | null
}

export type PublicVerifiedReview = {
  month: string
  experience: Experience
  description: Assessment
  note: string | null
}

export type EvidenceOption = {
  kind: EvidenceKind
  sourceId: string
  label: string
}

export type EvidenceAttachment = {
  kind: EvidenceKind
  sourceId: string
  consent: boolean
}

export type CaseReport = {
  tradeId: string
  issue: CaseIssue
  statement: string
  attachment?: EvidenceAttachment | null
}

export type CaseAppeal = {
  reason: string
  attachment?: EvidenceAttachment | null
}

export type TrustFinding = {
  outcome: FindingOutcome
  evidenceId: string
  reason: string
  dimension?: TrustDimension | null
}

export type TrustCaseSummary = {
  id: string
  issue: CaseIssue
  state: TrustCaseState
  version: number
  openedAt: string
  canAssign: boolean
  canOpen: boolean
}

export type TrustCaseAssignmentAccess = {
  version: number
  assignedUntil: string
}

export type CaseRuling = {
  id: string
  revision: number
  outcome: FindingOutcome
  reason: string
  ruleVersion: string
  decidedAt: string
}

export type CaseEvidence = {
  id: string
  kind: "REPORT" | "APPEAL" | "ROOM_EXCERPT" | "RELEASED_REVIEW" | "TRADE_EVENT"
  excerpt: string | null
  createdAt: string
}

export type CaseCustody = {
  action: "DEPOSITED" | "ASSIGNED" | "READ" | "RULED" | "APPEALED"
  purpose: "REPORT" | "APPEAL" | "trust-case" | "trust-appeal"
  evidenceId: string | null
  occurredAt: string
}

export type TrustCaseDetail = {
  summary: TrustCaseSummary
  tradeId: string
  subjectRole: TrustRole
  staff: boolean
  canAppeal: boolean
  canAttach: boolean
  outcomes: Array<FindingOutcome>
  rulings: Array<CaseRuling>
  evidence: Array<CaseEvidence>
  custody: Array<CaseCustody>
  needsHumanReview: boolean
  assignedUntil: string | null
}

export type ActivitySignal = {
  id: string
  kind: SignalKind
  reviewUntil: string
}

export type TriageDisposition = {
  disposition: "CLEARED" | "MONITOR"
}

export type TrustProblem = {
  status: number
  title?: string
  detail?: string
}
