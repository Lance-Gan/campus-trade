// Generated from docs/api/next-operations-v2.json by scripts/next/generate-api-types.py.

export type OpsGrant = {
  scope: string
  label: string
  capability: string
  demo: boolean
}

export type OpsWork = {
  id: string
  kind: "listing" | "trade" | "trust"
  subject: string
  status: string
  assignment: string
  openedAt: string
  dueAt: string | null
  overdue: boolean
  href: string
  version: number
}

export type OpsQueue = {
  total: number
  mine: number
  overdue: number
  unassigned: number
  matching: number
  items: Array<OpsWork>
}

export type OpsAudit = {
  receipt: string
  actor: string
  capability: string
  action: string
  reason: string | null
  at: string
  exportedRows: number | null
  sha256: string | null
}

export type OpsPeriod = {
  from: string
  through: string
  cutoff: string
}

export type OpsBucket = {
  start: string
  published: number
  accepted: number
  completed: number
}

export type OpsReport = {
  period: OpsPeriod
  days: Array<OpsBucket>
  hours: Array<OpsBucket>
  snapshotDigest: string
}

export type OpsExportRequest = {
  scope: string
  from: string
  through: string
  cutoff: string
  purpose: "RECONCILIATION" | "SERVICE_REVIEW"
  snapshotDigest: string
}
