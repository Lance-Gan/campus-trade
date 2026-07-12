import { request } from './request'
import { unwrapResult, type Result } from './result'

export type ChatMessageType = 'TEXT' | 'IMAGE'
export type ChatReadStatus = 'UNREAD' | 'READ'

export type ChatSession = {
  targetUserId: number
  targetUsername: string
  goodsId: number | null
  goodsTitle: string
  lastMessage: string
  lastMessageType: ChatMessageType
  unreadCount: number
  lastMessageAt: string
}

export type ChatMessage = {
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
  mine: boolean
  createdAt: string
}

export type ChatMessageFormData = {
  receiverId: number
  goodsId: number | null
  content: string
  messageType: ChatMessageType
  imageUrl: string
}

export async function getChatSessions() {
  const result = await request.get<unknown, Result<ChatSession[]>>('/api/chat/sessions')
  return unwrapResult(result)
}

export async function getChatHistory(targetUserId: number, goodsId?: number | null) {
  const result = await request.get<unknown, Result<ChatMessage[]>>(
    `/api/chat/history/${targetUserId}`,
    {
      params: {
        goodsId: goodsId || undefined,
      },
    }
  )

  return unwrapResult(result)
}

export async function sendChatMessage(data: ChatMessageFormData) {
  const result = await request.post<unknown, Result<ChatMessage>>('/api/chat/messages', data)
  return unwrapResult(result)
}

export async function getUnreadChatCount() {
  const result = await request.get<unknown, Result<number>>('/api/chat/unread/count')
  return unwrapResult(result)
}

export async function markChatAsRead(targetUserId: number, goodsId?: number | null) {
  const result = await request.put<unknown, Result<null>>(
    `/api/chat/read/${targetUserId}`,
    null,
    {
      params: {
        goodsId: goodsId || undefined,
      },
    }
  )

  return unwrapResult(result)
}