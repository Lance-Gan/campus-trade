export type { DealRoom as Room, RoomPage, InboxItem, RoomMessage, RoomMessagePage as MessagePage, InboxPage } from './trade-wire.generated'

export interface RoomDraft {
  text: string
  attachment: File | null
  uploadedId?: string
  uploadKey: string
  messageKey: string
  uncertain: boolean
}

const drafts = new Map<string, RoomDraft>()
let verifiedAuthority: string | null = null
let projectionGeneration = 0

export function currentRoomProjection() {
  return projectionGeneration
}

export function resetRoomProjection() {
  projectionGeneration++
}

export function verifyRoomAuthority(authority: string) {
  if (verifiedAuthority !== authority) drafts.clear()
  verifiedAuthority = authority
}

export function readRoomDraft(authority: string, room: string): RoomDraft | undefined {
  return verifiedAuthority === authority ? drafts.get(room) : undefined
}

export function writeRoomDraft(authority: string, room: string, draft: RoomDraft | null) {
  if (verifiedAuthority !== authority) return
  if (draft) drafts.set(room, draft)
  else drafts.delete(room)
}
