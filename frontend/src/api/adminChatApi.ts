import { request } from './request'
import { unwrapResult, type Result } from './result'
import type { ChatMessageType, ChatReadStatus } from './chatApi'

export type AdminChatMessage = {
  id: number
  senderId: number
  senderName: string
  receiverId: number
  receiverName: string
  goodsId: number | null
  goodsTitle: string
  messageType: ChatMessageType
  content: string
  imageUrl: string
  readStatus: ChatReadStatus
  createdAt: string
}

export async function getAdminChatMessages() {
  const result = await request.get<unknown, Result<AdminChatMessage[]>>(
    '/api/admin/chats/messages'
  )

  return unwrapResult(result)
}