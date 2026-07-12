import SendIcon from '@mui/icons-material/Send'
import {
  Alert,
  Badge,
  Box,
  Button,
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
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  getChatHistory,
  getChatSessions,
  getUnreadChatCount,
  sendChatMessage,
  type ChatSession,
} from '../../api/chatApi'
import { getErrorMessage } from '../../api/result'
import { formatDateTime } from '../../utils/format'

export default function ChatPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const initialTargetUserId = Number(searchParams.get('targetUserId') || 0)
  const initialGoodsId = searchParams.get('goodsId')
    ? Number(searchParams.get('goodsId'))
    : null

  const [selectedTargetUserId, setSelectedTargetUserId] = useState(initialTargetUserId)
  const [selectedGoodsId, setSelectedGoodsId] = useState<number | null>(initialGoodsId)
  const [content, setContent] = useState('')
  const unreadCountQuery = useQuery({
  queryKey: ['unreadChatCount'],
  queryFn: getUnreadChatCount,
})

const totalUnreadCount = unreadCountQuery.data ?? 0

  const sessionsQuery = useQuery({
    queryKey: ['chatSessions'],
    queryFn: getChatSessions,
  })

  const historyQuery = useQuery({
    queryKey: ['chatHistory', selectedTargetUserId, selectedGoodsId],
    queryFn: () => getChatHistory(selectedTargetUserId, selectedGoodsId),
    enabled: selectedTargetUserId > 0,
  })

  const sendMutation = useMutation({
    mutationFn: sendChatMessage,
    onSuccess: () => {
      setContent('')
      queryClient.invalidateQueries({
        queryKey: ['chatHistory', selectedTargetUserId, selectedGoodsId],
      })
      queryClient.invalidateQueries({ queryKey: ['chatSessions'] })
      queryClient.invalidateQueries({ queryKey: ['unreadChatCount'] })
    },
  })

  const sessions = useMemo(
  () => sessionsQuery.data ?? [],
  [sessionsQuery.data]
)

  const messages = historyQuery.data ?? []

  const selectedSession = useMemo(() => {
    return sessions.find((session) => {
      const sameUser = session.targetUserId === selectedTargetUserId
      const sameGoods = (session.goodsId || null) === selectedGoodsId
      return sameUser && sameGoods
    })
  }, [sessions, selectedTargetUserId, selectedGoodsId])

  const selectSession = (session: ChatSession) => {
    setSelectedTargetUserId(session.targetUserId)
    setSelectedGoodsId(session.goodsId || null)

    const params: Record<string, string> = {
      targetUserId: String(session.targetUserId),
    }

    if (session.goodsId) {
      params.goodsId = String(session.goodsId)
    }

    setSearchParams(params)
  }

  const submitMessage = () => {
    if (!selectedTargetUserId || !content.trim()) {
      return
    }

    sendMutation.mutate({
      receiverId: selectedTargetUserId,
      goodsId: selectedGoodsId,
      content: content.trim(),
      messageType: 'TEXT',
      imageUrl: '',
    })
  }

  const error = sessionsQuery.error || historyQuery.error || sendMutation.error

  return (
    <Stack spacing={3}>
      <Paper sx={{ p: 4 }}>
        <Stack direction="row" sx={{alignItems: "center", justifyContent: "space-between"}}>
            <Box>
                <Typography variant="h4" sx={{fontWeight: "bold"}} gutterBottom>
                Chat
                </Typography>

                <Typography color="text.secondary">
                Send messages to buyers and sellers.
                </Typography>
            </Box>

            <Typography color="text.secondary">
                Total unread messages: {totalUnreadCount}
            </Typography>
        </Stack>
      </Paper>

      {error && (
        <Alert severity="error">
          {getErrorMessage(error)}
        </Alert>
      )}

      <Stack direction="row" spacing={2} sx={{alignItems: "stretch"}}>
        <Paper sx={{ width: 320, minHeight: 560, overflow: 'hidden' }}>
          <Box sx={{ p: 2 }}>
            <Typography variant="h6" sx={{fontWeight: "bold"}}>
              Conversations
            </Typography>
          </Box>

          <Divider />

          {sessionsQuery.isLoading && (
            <Typography sx={{ p: 2 }} color="text.secondary">
              Loading conversations...
            </Typography>
          )}

          {!sessionsQuery.isLoading && sessions.length === 0 && (
            <Typography sx={{ p: 2 }} color="text.secondary">
              No conversations yet.
            </Typography>
          )}

          <List disablePadding>
            {sessions.map((session) => (
              <ListItemButton
                key={`${session.targetUserId}-${session.goodsId || 'none'}`}
                selected={
                  selectedTargetUserId === session.targetUserId &&
                  selectedGoodsId === (session.goodsId || null)
                }
                onClick={() => selectSession(session)}
              >
                <ListItemText
                  primary={
                    <Stack direction="row" sx={{justifyContent: "space-between"}}>
                      <Typography sx={{fontWeight: "bold"}}>
                        {session.targetUsername}
                      </Typography>

                      {session.unreadCount > 0 && (
                        <Badge badgeContent={session.unreadCount} color="error" />
                      )}
                    </Stack>
                  }
                  secondary={
                    <>
                      {session.goodsTitle && (
                        <Typography component="span" sx={{display: "block", color: "text.secondary"}}>
                            {session.goodsTitle}
                        </Typography>
                      )}
                    </>
                  }
                />
              </ListItemButton>
            ))}
          </List>
        </Paper>

        <Paper sx={{ flexGrow: 1, minHeight: 560, display: 'flex', flexDirection: 'column' }}>
          <Box sx={{ p: 2 }}>
            <Typography variant="h6" sx={{fontWeight: "bold"}}>
              {selectedSession?.targetUsername || 'Conversation'}
            </Typography>

            {selectedSession?.goodsId && selectedSession.goodsTitle ? (
                <Typography
                    color="primary"
                    sx={{
                    cursor: 'pointer',
                    textDecoration: 'underline',
                    }}
                    onClick={() => navigate(`/goods/${selectedSession.goodsId}`)}
                >
                    {selectedSession.goodsTitle}
                </Typography>
                ) : (
                <Typography color="text.secondary">
                    Select a conversation or send a new message.
                </Typography>
            )}
          </Box>

          <Divider />

          <Box sx={{ flexGrow: 1, p: 2, overflowY: 'auto' }}>
            {!selectedTargetUserId && (
              <Typography color="text.secondary">
                Select a conversation on the left.
              </Typography>
            )}

            {selectedTargetUserId > 0 && historyQuery.isLoading && (
              <Typography color="text.secondary">
                Loading messages...
              </Typography>
            )}

            {selectedTargetUserId > 0 && !historyQuery.isLoading && messages.length === 0 && (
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
                    justifyContent: message.mine ? 'flex-end' : 'flex-start',
                  }}
                >
                  <Box
                    sx={{
                      maxWidth: '70%',
                      p: 1.5,
                      borderRadius: 2,
                      bgcolor: message.mine ? 'primary.main' : 'grey.100',
                      color: message.mine ? 'primary.contrastText' : 'text.primary',
                    }}
                  >
                    <Typography sx={{ whiteSpace: 'pre-wrap' }}>
                      {message.content}
                    </Typography>

                    <Typography variant="caption" sx={{ opacity: 0.75 }}>
                      {formatDateTime(message.createdAt)}
                    </Typography>
                  </Box>
                </Box>
              ))}
            </Stack>
          </Box>

          <Divider />

          <Stack direction="row" spacing={1} sx={{ p: 2 }}>
            <TextField
              fullWidth
              multiline
              maxRows={3}
              value={content}
              placeholder="Type a message"
              disabled={!selectedTargetUserId || sendMutation.isPending}
              onChange={(event) => setContent(event.target.value)}
            />

            <Button
              variant="contained"
              endIcon={<SendIcon />}
              disabled={!selectedTargetUserId || !content.trim() || sendMutation.isPending}
              onClick={submitMessage}
            >
              Send
            </Button>
          </Stack>
        </Paper>
      </Stack>
    </Stack>
  )
}