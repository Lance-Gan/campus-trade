import SendIcon from '@mui/icons-material/Send'
import {
  Alert,
  Badge,
  Box,
  Button,
  Chip,
  Divider,
  List,
  ListItemButton,
  ListItemText,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  getChatContext,
  getChatHistory,
  getChatSessions,
  sendChatMessage,
  markChatAsRead,
  type ChatSession,
  type ChatMessage
} from '../../api/chatApi'
import { getErrorMessage } from '../../api/result'
import { useChatSocket } from '../../contexts/chatSocketContext'
import { getUser } from '../../utils/auth'
import { formatDateTime } from '../../utils/format'
import DeleteOutlinedIcon from '@mui/icons-material/DeleteOutlined'
import ConfirmActionDialog from '../../components/ConfirmActionDialog'
import { deleteChatConversation } from '../../api/chatApi'
import MessageReadIndicator from '../../components/MessageReadIndicator'
import { getGoodsStatusColor } from '../../utils/goodsStatus'
import ImageIcon from '@mui/icons-material/Image'
import { uploadImage } from '../../api/fileApi'
import ImagePreviewDialog from '../../components/ImagePreviewDialog'
import OnlineAvatar from '../../components/OnlineAvatar'
import GoodsStatusChip from '../../components/GoodsStatusChip'

const NEAR_BOTTOM_DISTANCE = 80

export default function ChatPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const { lastEvent, sendMessageBySocket } = useChatSocket()
  const imageInputRef = useRef<HTMLInputElement | null>(null)

  const initialTargetUserId = Number(
    searchParams.get('targetUserId') ?? 0,
  )

  const initialGoodsIdParam = searchParams.get('goodsId')

  const initialGoodsId = initialGoodsIdParam
    ? Number(initialGoodsIdParam)
    : null

  const [selectedTargetUserId, setSelectedTargetUserId] =
    useState(initialTargetUserId)

  const [selectedGoodsId, setSelectedGoodsId] =
    useState<number | null>(initialGoodsId)

  const [content, setContent] = useState('')
  const [newMessageCount, setNewMessageCount] = useState(0)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [previewImageUrl, setPreviewImageUrl] = useState('')

  const messageListRef = useRef<HTMLDivElement | null>(null)
  const messageEndRef = useRef<HTMLDivElement | null>(null)
  

  const selectedTargetUserIdRef = useRef(
    selectedTargetUserId,
  )

  const selectedGoodsIdRef = useRef(selectedGoodsId)

  const shouldScrollToBottomRef = useRef(true)

  const shouldScrollAfterConversationChangeRef =
    useRef(true)

  const currentUserId = getUser()?.userId ?? null

  const sessionsQuery = useQuery({
    queryKey: ['chatSessions'],
    queryFn: getChatSessions,
    refetchInterval: 30000,
  })

  const historyQuery = useQuery({
    queryKey: [
      'chatHistory',
      selectedTargetUserId,
      selectedGoodsId,
    ],
    queryFn: () =>
      getChatHistory(
        selectedTargetUserId,
        selectedGoodsId,
      ),
    enabled: selectedTargetUserId > 0,
  })

  const contextQuery = useQuery({
    queryKey: ['chatContext', selectedTargetUserId, selectedGoodsId],
    queryFn: () => getChatContext(selectedTargetUserId, selectedGoodsId),
    enabled: selectedTargetUserId > 0,
    refetchInterval: 30000,
  })

  const readMutation = useMutation({
    mutationFn: ({
        targetUserId,
        goodsId,
    }: {
        targetUserId: number
        goodsId: number | null
    }) =>
        markChatAsRead(
        targetUserId,
        goodsId,
        ),

    onError: () => {
        void queryClient.invalidateQueries({
        queryKey: ['chatSessions'],
        })

        void queryClient.invalidateQueries({
        queryKey: ['unreadChatCount'],
        })
    },
    })

  const deleteConversationMutation = useMutation({
    mutationFn: () =>
        deleteChatConversation(selectedTargetUserId, selectedGoodsId),
    onSuccess: () => {
        queryClient.setQueryData<ChatSession[]>(['chatSessions'], (oldValue) => {
        return (oldValue ?? []).filter((session) => {
            const sameUser = session.targetUserId === selectedTargetUserId
            const sameGoods = (session.goodsId ?? null) === selectedGoodsId
            return !(sameUser && sameGoods)
        })
        })

        queryClient.removeQueries({
        queryKey: ['chatHistory', selectedTargetUserId, selectedGoodsId],
        })

        queryClient.invalidateQueries({ queryKey: ['chatSessions'] })
        queryClient.invalidateQueries({ queryKey: ['unreadChatCount'] })

        setDeleteDialogOpen(false)
        setSelectedTargetUserId(0)
        setSelectedGoodsId(null)
        setSearchParams({})
    },
    })

  const { mutate: markChatAsReadOnServer,} = readMutation

  const sendMutation = useMutation({
    mutationFn: sendChatMessage,
    onSuccess: () => {
      setContent('')
      setNewMessageCount(0)
      shouldScrollToBottomRef.current = true

      void queryClient.invalidateQueries({
        queryKey: [
          'chatHistory',
          selectedTargetUserId,
          selectedGoodsId,
        ],
      })

      void queryClient.invalidateQueries({
        queryKey: ['chatSessions'],
      })

      void queryClient.invalidateQueries({
        queryKey: ['unreadChatCount'],
      })
    },
  })

  const uploadImageMutation = useMutation({
    mutationFn: (file: File) => uploadImage(file, 'chat'),
    onSuccess: (uploadedFile) => {
        if (!selectedTargetUserId) {
        return
        }

        const messageData = {
        receiverId: selectedTargetUserId,
        goodsId: selectedGoodsId,
        content: '',
        messageType: 'IMAGE' as const,
        imageUrl: uploadedFile.url,
        }

        shouldScrollToBottomRef.current = true

        const sentBySocket = sendMessageBySocket(messageData)

        if (!sentBySocket) {
        sendMutation.mutate(messageData)
        }
    },
    })

    const handleSelectImage = () => {imageInputRef.current?.click()}

        const handleImageChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0]

        event.target.value = ''

        if (!file) {
            return
        }

        uploadImageMutation.mutate(file)
        }

  const sessions = useMemo(
    () => sessionsQuery.data ?? [],
    [sessionsQuery.data],
  )

  const messages = historyQuery.data ?? []

  const selectedSession = useMemo(() => {
    return sessions.find((session) => {
      const sameUser =
        session.targetUserId === selectedTargetUserId

      const sameGoods =
        (session.goodsId ?? null) === selectedGoodsId

      return sameUser && sameGoods
    })
  }, [
    sessions,
    selectedTargetUserId,
    selectedGoodsId,
  ])

  const activeConversation = selectedSession ?? contextQuery.data

  const isMessageListNearBottom = useCallback(() => {
    const element = messageListRef.current

    if (!element) {
      return true
    }

    const distanceToBottom =
      element.scrollHeight -
      element.scrollTop -
      element.clientHeight

    return distanceToBottom < NEAR_BOTTOM_DISTANCE
  }, [])

  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = 'smooth') => {
      messageEndRef.current?.scrollIntoView({
        behavior,
        block: 'end',
      })

      setNewMessageCount(0)
    },
    [],
  )

  const handleMessageListScroll = useCallback(() => {
    if (!isMessageListNearBottom()) {
      return
    }

    setNewMessageCount(0)
  }, [isMessageListNearBottom])

  const clearUnreadLocally = useCallback(
    async (
        targetUserId: number,
        goodsId: number | null,
    ) => {
        await Promise.all([
        queryClient.cancelQueries({
            queryKey: ['chatSessions'],
            exact: true,
        }),

        queryClient.cancelQueries({
            queryKey: ['unreadChatCount'],
            exact: true,
        }),
        ])

        const sessionsBeforeUpdate =
        queryClient.getQueryData<ChatSession[]>([
            'chatSessions',
        ]) ?? []

        const currentSession =
        sessionsBeforeUpdate.find((session) => {
            const sameUser =
            session.targetUserId === targetUserId

            const sameGoods =
            (session.goodsId ?? null) === goodsId

            return sameUser && sameGoods
        })

        const unreadCountToClear =
        currentSession?.unreadCount ?? 0

        if (unreadCountToClear > 0) {
        queryClient.setQueryData<number>(
            ['unreadChatCount'],
            (oldValue) => {
            const currentValue =
                oldValue ?? 0

            return Math.max(
                0,
                currentValue -
                unreadCountToClear,
            )
            },
        )
        }

        queryClient.setQueryData<ChatSession[]>(
        ['chatSessions'],
        (oldValue) => {
            return (oldValue ?? []).map(
            (session) => {
                const sameUser =
                session.targetUserId ===
                targetUserId

                const sameGoods =
                (session.goodsId ?? null) ===
                goodsId

                if (!sameUser || !sameGoods) {
                return session
                }

                return {
                ...session,
                unreadCount: 0,
                }
            },
            )
        },
        )
    },
    [queryClient],
    )

  const markConversationAsReadNow =
    useCallback(
        async (
        targetUserId: number,
        goodsId: number | null,
        ) => {
        await clearUnreadLocally(
            targetUserId,
            goodsId,
        )

        markChatAsReadOnServer({
            targetUserId,
            goodsId,
        })
        },
        [
        clearUnreadLocally,
        markChatAsReadOnServer,
        ],
    )

  const selectSession = (session: ChatSession) => {
    const goodsId = session.goodsId ?? null

    setSelectedTargetUserId(session.targetUserId)
    setSelectedGoodsId(goodsId)

    const params: Record<string, string> = {
        targetUserId: String(session.targetUserId),
    }

    if (session.goodsId) {
        params.goodsId = String(session.goodsId)
    }

    setSearchParams(params)
    void markConversationAsReadNow( session.targetUserId, goodsId,)
    }

  const selectedSessionTargetUserId =
    selectedSession?.targetUserId ?? 0

  const selectedSessionGoodsId =
    selectedSession?.goodsId ?? null

  const selectedSessionUnreadCount =
    selectedSession?.unreadCount ?? 0

  const submitMessage = () => {
    const trimmedContent = content.trim()

    if (
      selectedTargetUserId <= 0 ||
      !trimmedContent
    ) {
      return
    }

    const messageData = {
      receiverId: selectedTargetUserId,
      goodsId: selectedGoodsId,
      content: trimmedContent,
      messageType: 'TEXT' as const,
      imageUrl: '',
    }

    shouldScrollToBottomRef.current = true
    setNewMessageCount(0)

    const sentBySocket =
      sendMessageBySocket(messageData)

    if (sentBySocket) {
      setContent('')
      return
    }

    sendMutation.mutate(messageData)
  }

useEffect(() => {
  selectedTargetUserIdRef.current =
    selectedTargetUserId

  selectedGoodsIdRef.current =
    selectedGoodsId
}, [
  selectedTargetUserId,
  selectedGoodsId,
])

  useEffect(() => {
    if (!lastEvent) {
        return
    }

    const currentTargetUserId =
        selectedTargetUserIdRef.current

    const currentGoodsId =
        selectedGoodsIdRef.current

    if (lastEvent.type === 'MESSAGE_READ') {
        const currentTargetUserId =
            selectedTargetUserIdRef.current

        const currentGoodsId =
            selectedGoodsIdRef.current

        const eventGoodsId =
            lastEvent.goodsId ?? null

        if (
            currentUserId === null ||
            lastEvent.senderId !== currentUserId ||
            lastEvent.readerId !==
            currentTargetUserId ||
            eventGoodsId !== currentGoodsId
        ) {
            return
        }

        const historyQueryKey = [
            'chatHistory',
            currentTargetUserId,
            currentGoodsId,
        ] as const

        void queryClient
            .cancelQueries({
            queryKey: historyQueryKey,
            exact: true,
            })
            .then(() => {
            queryClient.setQueryData<
                ChatMessage[]
            >(
                historyQueryKey,
                (oldValue) => {
                return (oldValue ?? []).map(
                    (message) => {
                    const sameSender =
                        message.senderId ===
                        lastEvent.senderId

                    const sameReader =
                        message.receiverId ===
                        lastEvent.readerId

                    const sameGoods =
                        (message.goodsId ?? null) ===
                        eventGoodsId

                    if (
                        !sameSender ||
                        !sameReader ||
                        !sameGoods ||
                        message.readStatus ===
                        'READ'
                    ) {
                        return message
                    }

                    return {
                        ...message,
                        readStatus: 'READ',
                    }
                    },
                )
                },
            )
            })

        return
        }

    if (
        lastEvent.type !== 'NEW_MESSAGE' ||
        !lastEvent.message
    ) {
        return
    }

    const incomingMessage = lastEvent.message

    const sameConversation =
        currentTargetUserId > 0 &&
        (
        incomingMessage.senderId ===
            currentTargetUserId ||
        incomingMessage.receiverId ===
            currentTargetUserId
        ) &&
        (incomingMessage.goodsId ?? null) ===
        currentGoodsId

    if (!sameConversation) {
        return
    }

    void queryClient.invalidateQueries({
        queryKey: [
        'chatHistory',
        currentTargetUserId,
        currentGoodsId,
        ],
    })

    const isMine =
        currentUserId !== null &&
        incomingMessage.senderId ===
        currentUserId

    if (
        isMine ||
        isMessageListNearBottom()
    ) {
        shouldScrollToBottomRef.current = true
        return
    }

    window.queueMicrotask(() => {
        setNewMessageCount(
        (previousCount) =>
            previousCount + 1,
        )
    })
    }, [
    currentUserId,
    isMessageListNearBottom,
    lastEvent,
    queryClient,
    ])

  useEffect(() => {
    if (!historyQuery.isSuccess) {
      return
    }

    const shouldScrollAfterConversationChange =
      shouldScrollAfterConversationChangeRef.current

    if (
      !shouldScrollAfterConversationChange &&
      !shouldScrollToBottomRef.current
    ) {
      return
    }

    const frameId =
      window.requestAnimationFrame(() => {
        scrollToBottom(
          shouldScrollAfterConversationChange
            ? 'auto'
            : 'smooth',
        )

        shouldScrollAfterConversationChangeRef.current =
          false

        shouldScrollToBottomRef.current = false
      })

    return () => {
      window.cancelAnimationFrame(frameId)
    }
  }, [
    historyQuery.dataUpdatedAt,
    historyQuery.isSuccess,
    scrollToBottom,
  ])

  useEffect(() => {
    if (
        !historyQuery.isSuccess ||
        selectedTargetUserId <= 0 ||
        selectedSessionTargetUserId <= 0 ||
        selectedSessionUnreadCount <= 0
    ) {
        return
    }

    void markConversationAsReadNow(
        selectedSessionTargetUserId,
        selectedSessionGoodsId,
        )
    }, [
    historyQuery.isSuccess,
    selectedTargetUserId,
    selectedSessionTargetUserId,
    selectedSessionGoodsId,
    selectedSessionUnreadCount,
    markConversationAsReadNow,
    ])

  const error =
    sessionsQuery.error ||
    historyQuery.error ||
    sendMutation.error

  return (
    <>
    <Stack spacing={3}>
      <Paper sx={{ p: 4 }}>
        <Typography
          variant="h4"
          sx={{ fontWeight: 'bold' }}
          gutterBottom
        >
          Chat
        </Typography>

        <Typography color="text.secondary">
          Send messages to buyers and sellers.
        </Typography>
      </Paper>

      {error && (
        <Alert severity="error">
          {getErrorMessage(error)}
        </Alert>
      )}

      <Stack
        direction="row"
        spacing={2}
        sx={{
          alignItems: 'stretch',
          height: 'calc(100vh - 220px)',
          minHeight: 560,
        }}
      >
        <Paper
          sx={{
            width: 320,
            height: '100%',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <Box sx={{ p: 2 }}>
            <Typography
              variant="h6"
              sx={{ fontWeight: 'bold' }}
            >
              Conversations
            </Typography>
          </Box>

          <Divider />

          {sessionsQuery.isLoading && (
            <Typography
              sx={{ p: 2 }}
              color="text.secondary"
            >
              Loading conversations...
            </Typography>
          )}

          {!sessionsQuery.isLoading &&
            sessions.length === 0 && (
              <Typography
                sx={{ p: 2 }}
                color="text.secondary"
              >
                No conversations yet.
              </Typography>
            )}

          <Box
            sx={{
              flexGrow: 1,
              overflowY: 'auto',
            }}
          >
            <List disablePadding>
              {sessions.map((session) => (
                <ListItemButton
                  key={`${session.targetUserId}-${session.goodsId ?? 'none'}`}
                  selected={
                    selectedTargetUserId ===
                      session.targetUserId &&
                    selectedGoodsId ===
                      (session.goodsId ?? null)
                  }
                  onClick={() =>
                    selectSession(session)
                  }
                >
                  <ListItemText
                    disableTypography
                    primary={
                      <Stack
                        direction="row"
                        sx={{alignItems: "center",
                        justifyContent: "space-between"}}
                        spacing={1}
                      >
                        <Stack direction="row" spacing={1.5} sx={{alignItems: "center"}}>
                            <OnlineAvatar
                                name={session.targetUsername}
                                src={session.targetAvatar}
                                online={session.targetOnline}
                                size={40}
                            />

                            <Stack sx={{ minWidth: 0 }}>
                                <Typography sx={{fontWeight: "bold"}} noWrap>
                                {session.targetUsername}
                                </Typography>

                                {session.goodsTitle && (
                                <Typography variant="body2" color="text.secondary" noWrap>
                                    {session.goodsTitle}
                                </Typography>
                                )}
                            </Stack>
                        </Stack>

                        <Box
                          sx={{
                            width: 32,
                            flexShrink: 0,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {session.unreadCount > 0 && (
                            <Badge
                              badgeContent={
                                session.unreadCount
                              }
                              max={99}
                              color="error"
                              sx={{
                                '& .MuiBadge-badge': {
                                  minWidth: 16,
                                  height: 16,
                                  fontSize: 10,
                                  padding: '0 4px',
                                },
                              }}
                            >
                              <Box
                                sx={{
                                  width: 1,
                                  height: 1,
                                }}
                              />
                            </Badge>
                          )}
                        </Box>
                      </Stack>
                    }
                    secondary={
                      <Stack
                        spacing={0.5}
                        sx={{
                          mt: 0.5,
                          minWidth: 0,
                        }}
                      >
                        {session.goodsTitle && (
                          <Stack
                            direction="row"
                            spacing={1}
                            sx={{alignItems: "center",
                            minWidth: 0 }}
                          >
                            <Typography
                              variant="body2"
                              color="text.secondary"
                              noWrap
                              sx={{
                                minWidth: 0,
                                flexGrow: 1,
                              }}
                            >
                              {session.goodsTitle}
                            </Typography>

                            {session.goodsStatus && (
                              <Chip
                                component="span"
                                label={session.goodsStatus}
                                size="small"
                                color={getGoodsStatusColor(session.goodsStatus)}
                              />
                            )}
                          </Stack>
                        )}

                        <Typography
                          variant="body2"
                          color="text.secondary"
                          noWrap
                        >
                          {session.lastMessage ||
                            'No message'}
                        </Typography>
                      </Stack>
                    }
                  />
                </ListItemButton>
              ))}
            </List>
          </Box>
        </Paper>

        <Paper
          sx={{
            flexGrow: 1,
            minWidth: 0,
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <Box sx={{ p: 2 }}>
            <Stack direction="row" spacing={1.5} sx={{alignItems: "center"}}>
                {activeConversation && (
                    <OnlineAvatar
                    name={activeConversation.targetUsername}
                    src={activeConversation.targetAvatar}
                    online={activeConversation.targetOnline}
                    size={44}
                    />
                )}

                <Stack>
                    <Typography variant="h6" sx={{fontWeight: "bold"}}>
                    {activeConversation?.targetUsername || 'Conversation'}
                    </Typography>

                    {activeConversation?.goodsTitle ? (
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}
                    >
                        <Typography color="text.secondary">
                          {activeConversation.goodsTitle}
                        </Typography>

                        <GoodsStatusChip status={activeConversation.goodsStatus}/>

                        {activeConversation.goodsVisible && activeConversation.goodsId && (
                            <Button size="small" variant="outlined"
                            onClick={() =>
                                navigate(`/goods/${activeConversation.goodsId}`)
                            }
                            >
                            View Goods
                            </Button>
                        )}
                    </Stack>
                    ) : (
                    <Typography color="text.secondary">
                        Select a conversation or send a new message.
                    </Typography>
                    )}
                </Stack>
                </Stack>
          </Box>

          {activeConversation && (
            <Button
                size="small"
                color="error"
                startIcon={<DeleteOutlinedIcon />}
                onClick={() => setDeleteDialogOpen(true)}
            >
                Delete
            </Button>
            )}

          <Divider />

          <Box
            sx={{
              flexGrow: 1,
              minHeight: 0,
              position: 'relative',
            }}
          >
            <Box
              ref={messageListRef}
              onScroll={handleMessageListScroll}
              sx={{
                height: '100%',
                p: 2,
                overflowY: 'auto',
              }}
            >
              {!selectedTargetUserId && (
                <Typography color="text.secondary">
                  Select a conversation on the left.
                </Typography>
              )}

              {selectedTargetUserId > 0 &&
                historyQuery.isLoading && (
                  <Typography color="text.secondary">
                    Loading messages...
                  </Typography>
                )}

              {selectedTargetUserId > 0 &&
                !historyQuery.isLoading &&
                messages.length === 0 && (
                  <Typography color="text.secondary">
                    No messages yet.
                  </Typography>
                )}

              <Stack spacing={1.5}>
                {messages.map((message) => (
                  <Box
                    key={message.id}
                    sx={{
                      display: 'flex',
                      justifyContent: message.mine
                        ? 'flex-end'
                        : 'flex-start',
                    }}
                  >
                    <Box
                      sx={{
                        maxWidth: '70%',
                        p: 1.5,
                        borderRadius: 2,
                        bgcolor: message.mine
                          ? 'primary.main'
                          : 'grey.100',
                        color: message.mine
                          ? 'primary.contrastText'
                          : 'text.primary',
                      }}
                    >
                      {message.messageType === 'IMAGE' && message.imageUrl ? (
                        <Box
                            component="img"
                            src={message.imageUrl}
                            alt="Chat image"
                            sx={{
                            maxWidth: 260,
                            maxHeight: 260,
                            borderRadius: 2,
                            objectFit: 'cover',
                            cursor: 'zoom-in',
                            }}
                            onClick={() => setPreviewImageUrl(message.imageUrl)}
                        />
                        ) : (
                        <Typography sx={{ whiteSpace: 'pre-wrap' }}>
                            {message.content}
                        </Typography>
                        )}

                      <Stack
                        direction="row"
                        spacing={0.5}
                        sx={{ alignItems: 'center',
                            justifyContent: message.mine
                            ? 'flex-end'
                            : 'flex-start',}}
                        >
                        <Typography variant="caption" color="text.secondary">
                            {formatDateTime(message.createdAt)}
                        </Typography>

                        {message.mine && (
                            <MessageReadIndicator status={message.readStatus} />
                        )}
                        </Stack>
                    </Box>
                  </Box>
                ))}
              </Stack>

              <div ref={messageEndRef} />
            </Box>

            {newMessageCount > 0 && (
              <Button
                size="small"
                variant="contained"
                onClick={() =>
                  scrollToBottom('smooth')
                }
                sx={{
                  position: 'absolute',
                  bottom: 16,
                  left: '50%',
                  zIndex: 2,
                  transform: 'translateX(-50%)',
                  borderRadius: 999,
                  whiteSpace: 'nowrap',
                }}
              >
                {newMessageCount > 99
                  ? '99+ new messages'
                  : `${newMessageCount} new messages`}
              </Button>
            )}
          </Box>

          <Divider />

          <Stack
            direction="row"
            spacing={1}
            sx={{ p: 2 }}
          >

            <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={handleImageChange}
            />

            <TextField
              fullWidth
              multiline
              maxRows={3}
              value={content}
              placeholder="Type a message"
              disabled={
                !selectedTargetUserId ||
                sendMutation.isPending
              }
              onChange={(event) =>
                setContent(event.target.value)
              }
            />

            <Button
                variant="outlined"
                startIcon={<ImageIcon />}
                onClick={handleSelectImage}
                disabled={!selectedTargetUserId || uploadImageMutation.isPending}
                >
                {uploadImageMutation.isPending ? 'Uploading...' : 'Image'}
            </Button>

            <Button
              variant="contained"
              endIcon={<SendIcon />}
              disabled={
                !selectedTargetUserId ||
                !content.trim() ||
                sendMutation.isPending
              }
              onClick={submitMessage}
            >
              Send
            </Button>
          </Stack>
        </Paper>
      </Stack>
      <ConfirmActionDialog
        open={deleteDialogOpen}
        title="Delete conversation"
        message="This conversation will be hidden from your chat list. The other user will still be able to see their own chat history."
        confirmText="Delete"
        color="error"
        loading={deleteConversationMutation.isPending}
        onClose={() => setDeleteDialogOpen(false)}
        onConfirm={() => deleteConversationMutation.mutate()}
        />
    </Stack>

    <ImagePreviewDialog
        open={Boolean(previewImageUrl)}
        imageUrl={previewImageUrl}
        alt="Chat image"
        onClose={() => setPreviewImageUrl('')}
        />
    </>
  )
}