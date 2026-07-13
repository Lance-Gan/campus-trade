import { createContext, useContext } from 'react'
import type {
  ChatSocketEvent,
  ChatSocketMessage,
} from '../utils/chatSocket'

export type ChatSocketContextValue = {
  lastEvent: ChatSocketEvent | null
  sendMessageBySocket: (message: ChatSocketMessage) => boolean
}

export const ChatSocketContext =
  createContext<ChatSocketContextValue | null>(null)

export function useChatSocket() {
  const context = useContext(ChatSocketContext)

  if (!context) {
    throw new Error(
      'useChatSocket must be used inside ChatSocketProvider.'
    )
  }

  return context
}