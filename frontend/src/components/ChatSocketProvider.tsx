import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  createChatSocket,
  sendSocketMessage,
  type ChatSocketEvent,
  type ChatSocketMessage,
} from '../utils/chatSocket'
import { isUser } from '../utils/auth'
import {
  ChatSocketContext,
  type ChatSocketContextValue,
} from '../contexts/chatSocketContext'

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

  return (
    <ChatSocketContext.Provider value={value}>
      {children}
    </ChatSocketContext.Provider>
  )
}