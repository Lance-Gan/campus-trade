import {
  Alert,
  Snackbar,
} from '@mui/material'
import { useQueryClient } from '@tanstack/react-query'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type {
  NotificationItem,
} from '../api/notificationApi'
import {
  ChatSocketContext,
  type ChatSocketContextValue,
} from '../contexts/chatSocketContext'
import { isUser } from '../utils/auth'
import {
  createChatSocket,
  sendSocketMessage,
  type ChatSocketEvent,
  type ChatSocketMessage,
} from '../utils/chatSocket'

type ChatSocketProviderProps = {
  children: ReactNode
}

const INITIAL_RECONNECT_DELAY = 1000
const MAX_RECONNECT_DELAY = 10000

export default function ChatSocketProvider({
  children,
}: ChatSocketProviderProps) {
  const queryClient = useQueryClient()

  const socketRef =
    useRef<WebSocket | null>(null)

  const reconnectTimerRef =
    useRef<number | null>(null)

  const reconnectDelayRef = useRef(
    INITIAL_RECONNECT_DELAY,
  )

  const [lastEvent, setLastEvent] =
    useState<ChatSocketEvent | null>(null)

  const [
    notificationToast,
    setNotificationToast,
  ] = useState<NotificationItem | null>(null)

  useEffect(() => {
    if (!isUser()) {
      return
    }

    let disposed = false

    const refreshChatData = () => {
      void queryClient.invalidateQueries({
        queryKey: ['chatSessions'],
      })

      void queryClient.invalidateQueries({
        queryKey: ['unreadChatCount'],
      })

      void queryClient.invalidateQueries({
        queryKey: ['chatHistory'],
      })
    }

    const refreshNotificationData = () => {
      void queryClient.invalidateQueries({
        queryKey: ['notifications'],
      })

      void queryClient.invalidateQueries({
        queryKey: ['notificationUnreadCount'],
      })
    }

    function scheduleReconnect() {
      if (
        disposed ||
        reconnectTimerRef.current !== null
      ) {
        return
      }

      const delay =
        reconnectDelayRef.current

      console.log(
        `[ChatSocketProvider] reconnecting in ${delay}ms`,
      )

      reconnectTimerRef.current =
        window.setTimeout(() => {
          reconnectTimerRef.current = null
          connect()
        }, delay)

      reconnectDelayRef.current = Math.min(
        delay * 2,
        MAX_RECONNECT_DELAY,
      )
    }

    function connect() {
      if (disposed) {
        return
      }

      const existingSocket =
        socketRef.current

      if (
        existingSocket &&
        (
          existingSocket.readyState ===
            WebSocket.OPEN ||
          existingSocket.readyState ===
            WebSocket.CONNECTING
        )
      ) {
        return
      }

      console.log(
        '[ChatSocketProvider] connecting',
      )

      const socket = createChatSocket(
        (event: ChatSocketEvent) => {
          if (
            event.type ===
            'NOTIFICATION_CREATED'
          ) {
            setLastEvent(event)
            setNotificationToast(
              event.notification,
            )

            void queryClient.invalidateQueries({
              queryKey: ['notifications'],
            })

            void queryClient.invalidateQueries({
              queryKey: [
                'notificationUnreadCount',
              ],
            })

            return
          }

          if (
            event.type ===
            'NOTIFICATION_UPDATED'
          ) {
            setLastEvent(event)

            void queryClient.invalidateQueries({
              queryKey: ['notifications'],
            })

            void queryClient.invalidateQueries({
              queryKey: [
                'notificationUnreadCount',
              ],
            })

            return
          }

          if (event.type === 'NEW_MESSAGE') {
            setLastEvent(event)

            void queryClient.invalidateQueries({
              queryKey: ['chatSessions'],
            })

            void queryClient.invalidateQueries({
              queryKey: ['unreadChatCount'],
            })

            return
          }

          if (event.type === 'MESSAGE_READ') {
            setLastEvent(event)

            void queryClient.invalidateQueries({
              queryKey: ['chatSessions'],
            })

            void queryClient.invalidateQueries({
              queryKey: ['chatHistory'],
            })

            return
          }
        },
        () => {
          console.error(
            '[ChatSocketProvider] WebSocket error',
          )
        },
      )

      socketRef.current = socket

      socket.addEventListener('open', () => {
        if (
          disposed ||
          socketRef.current !== socket
        ) {
          return
        }

        console.log(
          '[ChatSocketProvider] connected',
        )

        reconnectDelayRef.current =
          INITIAL_RECONNECT_DELAY

        if (
          reconnectTimerRef.current !== null
        ) {
          window.clearTimeout(
            reconnectTimerRef.current,
          )

          reconnectTimerRef.current = null
        }

        refreshChatData()
        refreshNotificationData()
      })

      socket.addEventListener(
        'close',
        (event) => {
          console.log(
            '[ChatSocketProvider] closed',
            event.code,
            event.reason,
          )

          if (
            socketRef.current !== socket
          ) {
            return
          }

          socketRef.current = null

          if (!disposed) {
            scheduleReconnect()
          }
        },
      )
    }

    const handleOnline = () => {
      console.log(
        '[ChatSocketProvider] browser online',
      )

      reconnectDelayRef.current =
        INITIAL_RECONNECT_DELAY

      connect()
    }

    window.addEventListener(
      'online',
      handleOnline,
    )

    connect()

    return () => {
      disposed = true

      window.removeEventListener(
        'online',
        handleOnline,
      )

      if (
        reconnectTimerRef.current !== null
      ) {
        window.clearTimeout(
          reconnectTimerRef.current,
        )

        reconnectTimerRef.current = null
      }

      const socket = socketRef.current
      socketRef.current = null

      if (
        socket &&
        (
          socket.readyState ===
            WebSocket.OPEN ||
          socket.readyState ===
            WebSocket.CONNECTING
        )
      ) {
        socket.close()
      }
    }
  }, [queryClient])

  const value =
    useMemo<ChatSocketContextValue>(
      () => ({
        lastEvent,

        sendMessageBySocket: (
          message: ChatSocketMessage,
        ) =>
          sendSocketMessage(
            socketRef.current,
            message,
          ),
      }),
      [lastEvent],
    )

  const notificationSeverity =
    notificationToast?.severity
      .toLowerCase() as
      | 'info'
      | 'success'
      | 'warning'
      | 'error'
      | undefined

  return (
    <ChatSocketContext.Provider value={value}>
      {children}

      <Snackbar
        open={Boolean(notificationToast)}
        autoHideDuration={5000}
        anchorOrigin={{
          vertical: 'top',
          horizontal: 'right',
        }}
        onClose={() =>
          setNotificationToast(null)
        }
      >
        <Alert
          severity={
            notificationSeverity ?? 'info'
          }
          variant="filled"
          onClose={() =>
            setNotificationToast(null)
          }
        >
          {notificationToast?.title}
        </Alert>
      </Snackbar>
    </ChatSocketContext.Provider>
  )
}