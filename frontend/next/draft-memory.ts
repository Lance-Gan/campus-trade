import type { ListingRepresentation } from './catalogue'

export interface FormFields {
  title: string
  description: string
  condition: string
  defects: string
  price: string
  categoryId: string
  scope: 'public' | 'campus'
  communityId: string
  pickupZoneId: string
  availableUntil: string
  pickupOccurrence: string
  pickupPreference: string
  attributes: Record<string, string>
  representation: ListingRepresentation
}

export interface PendingUpload {
  file: File
  key: string
  revision?: number
}

export interface PhotoOrderAttempt { photoIds: string[]; revision?: number; uncertain?: boolean }

interface DraftScratch {
  baseRevision: number
  fields?: FormFields
  step: number
  pendingOrder?: PhotoOrderAttempt | null
  upload: PendingUpload | null
  selectedFile: File | null
}

let verifiedAuthority: string | null = null
const drafts = new Map<string, DraftScratch>()

export function verifyScratchAuthority(authority: string) {
  if (verifiedAuthority !== null && verifiedAuthority !== authority) drafts.clear()
  verifiedAuthority = authority
}

export function readDraftScratch(authority: string, id: string) {
  return verifiedAuthority === authority ? drafts.get(id) : undefined
}

export function retainDraftScratch(authority: string, id: string, entry: DraftScratch) {
  if (verifiedAuthority === authority) drafts.set(id, entry)
}
