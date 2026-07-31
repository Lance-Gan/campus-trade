import type {
  ChatMessage,
  ChatMessageType,
} from '../api/chatApi'
import type { NotificationItem } from '../api/notificationApi'

const PING_INTERVAL_MS = 30_000

export type NewMessageSocketEvent = {
  type: 'NEW_MESSAGE'
  message: ChatMessage
  unreadCount: number
}

export type MessageReadSocketEvent = {
  type: 'MESSAGE_READ'
  readerId: number
  senderId: number
  goodsId: number | null
}

export type NotificationCreatedSocketEvent = {
  type: 'NOTIFICATION_CREATED'
  notification: NotificationItem
  unreadCount: number
}

export type NotificationUpdatedSocketEvent = {
  type: 'NOTIFICATION_UPDATED'
  notification: NotificationItem | null
  unreadCount: number
}

export type ChatSocketEvent =
  | NewMessageSocketEvent
  | MessageReadSocketEvent
  | NotificationCreatedSocketEvent
  | NotificationUpdatedSocketEvent

export type ChatSocketMessage = {
  receiverId: number
  goodsId: number | null
  content: string
  messageType: ChatMessageType
  imageUrl: string
}

function getWebSocketBaseUrl() {
  const configuredUrl =
    import.meta.env.VITE_WS_BASE_URL?.trim()

  if (configuredUrl) {
    return configuredUrl.replace(/\/$/, '')
  }

  const protocol =
    window.location.protocol === 'https:'
      ? 'wss:'
      : 'ws:'

  return `${protocol}//${window.location.host}`
}

export function createChatSocket(
  onEvent: (event: ChatSocketEvent) => void,
  onError?: (event: Event) => void,
) {
  const socket = new WebSocket(
    `${getWebSocketBaseUrl()}/ws/chat`,
  )

  let pingTimer: number | null = null

  const stopPing = () => {
    if (pingTimer === null) {
      return
    }

    window.clearInterval(pingTimer)
    pingTimer = null
  }

  const startPing = () => {
    stopPing()

    pingTimer = window.setInterval(() => {
      if (
        socket.readyState === WebSocket.OPEN
      ) {
        socket.send(
          JSON.stringify({
            type: 'PING',
          }),
        )
      }
    }, PING_INTERVAL_MS)
  }

  socket.addEventListener('open', () => {
    startPing()
  })

  socket.addEventListener(
    'message',
    (messageEvent) => {
      try {
        const event = JSON.parse(
          String(messageEvent.data),
        ) as ChatSocketEvent

        onEvent(event)
      } catch (error) {
        console.error(
          '[ChatSocket] Failed to parse message:',
          error,
        )
      }
    },
  )

  socket.addEventListener(
    'error',
    (event) => {
      console.error(
        '[ChatSocket] WebSocket error:',
        event,
      )

      onError?.(event)
    },
  )

  socket.addEventListener('close', () => {
    stopPing()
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