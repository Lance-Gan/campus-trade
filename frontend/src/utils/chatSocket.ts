 import type {
  ChatMessage,
  ChatMessageType,
} from '../api/chatApi'

export type ChatSocketEvent = {
  type: 'NEW_MESSAGE'
  message: ChatMessage
  unreadCount: number
}

export type ChatSocketMessage = {
  receiverId: number
  goodsId: number | null
  content: string
  messageType: ChatMessageType
  imageUrl: string
}

export function createChatSocket(
  onEvent: (event: ChatSocketEvent) => void,
  onError?: (event: Event) => void,
) {
  const socket = new WebSocket(
    'ws://localhost:8080/ws/chat',
  )

  socket.addEventListener('message', (message) => {
    try {
      const event = JSON.parse(
        String(message.data),
      ) as ChatSocketEvent

      onEvent(event)
    } catch (error) {
      console.error(
        '[ChatSocket] Failed to parse message:',
        error,
      )
    }
  })

  socket.addEventListener('error', (event) => {
    console.error(
      '[ChatSocket] WebSocket error:',
      event,
    )

    onError?.(event)
  })

  return socket
}

export function sendSocketMessage(
  socket: WebSocket | null,
  message: ChatSocketMessage,
) {
  if (
    !socket ||
    socket.readyState !== WebSocket.OPEN
  ) {
    return false
  }

  socket.send(JSON.stringify(message))
  return true
}