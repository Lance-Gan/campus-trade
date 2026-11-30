// Generated from docs/api/next-ops-controls-v2.json by scripts/next/generate-api-types.py.

export type ControlReceipt = {
  id: string
  version: number
}

export type NoticeState = "DRAFT" | "PUBLISHED" | "WITHDRAWN"

export type NoticeInput = {
  title: string
  body: string
  state: NoticeState
}

export type ManagedNotice = {
  id: string
  version: number
  title: string
  body: string
  state: NoticeState
  changedAt: string
}

export type PublishedNotice = {
  id: string
  title: string
  body: string
  publishedAt: string
}

export type CategoryCreate = {
  code: string
  name: string
}

export type CategoryEdit = {
  name: string
  active: boolean
  position: number
}

export type ManagedCategory = {
  id: string
  code: string
  name: string
  active: boolean
  position: number
  version: number
}

export type ContainedCase = {
  id: string
  version: number
  decidedAt: string
  sessionsEnded: boolean
}

export type SessionEndReason = "ACCOUNT_ACCESS_REVIEW" | "CASE_SAFEGUARD"

export type SessionEndInput = {
  confirmed: boolean
  reasonCode: SessionEndReason
}

export type OperationsControls = {
  canManageNotices: boolean
  canManageTaxonomy: boolean
  canEndSessions: boolean
  notices: Array<ManagedNotice>
  categories: Array<ManagedCategory>
  cases: Array<ContainedCase>
  moreNotices: boolean
}
