import {
  Alert,
  Chip,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material'
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getAdminChatMessages } from '../../api/adminChatApi'
import SearchBar from '../../components/SearchBar'
import ChatReadStatusChip from '../../components/ChatReadStatusChip'
import { formatDateTime } from '../../utils/format'
import {
  adminChatSearchOptions,
  matchesAdminChatMessage,
  type AdminChatSearchField,
} from '../../utils/adminChatSearch'

export default function AdminChatPage() {
  const [field, setField] = useState<AdminChatSearchField>('ALL')
  const [keyword, setKeyword] = useState('')

  const {
    data,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['adminChatMessages'],
    queryFn: getAdminChatMessages,
  })

  const filteredMessages = useMemo(() => {
  const messages = data ?? []

  return messages.filter((message) =>
    matchesAdminChatMessage(message, field, keyword)
  )
}, [data, field, keyword])

  if (isLoading) {
    return <Typography>Loading chat logs...</Typography>
  }

  if (error) {
    return <Alert severity="error">Failed to load chat logs.</Alert>
  }

  return (
    <Stack spacing={3}>
      <Typography variant="h4" sx={{fontWeight:"bold"}}>
        Chat Logs
      </Typography>

      <SearchBar
        field={field}
        keyword={keyword}
        options={adminChatSearchOptions}
        onFieldChange={setField}
        onKeywordChange={setKeyword}
        onReset={() => {
          setField('ALL')
          setKeyword('')
        }}
      />

      <Paper>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Time</TableCell>
              <TableCell>Sender</TableCell>
              <TableCell>Receiver</TableCell>
              <TableCell>Goods</TableCell>
              <TableCell>Type</TableCell>
              <TableCell>Content</TableCell>
              <TableCell>Status</TableCell>
            </TableRow>
          </TableHead>

          <TableBody>
            {filteredMessages.map((message) => (
              <TableRow key={message.id} hover>
                <TableCell>
                  {formatDateTime(message.createdAt)}
                </TableCell>

                <TableCell>
                  {message.senderName}
                </TableCell>

                <TableCell>
                  {message.receiverName}
                </TableCell>

                <TableCell>
                  {message.goodsTitle || '-'}
                </TableCell>

                <TableCell>
                  <Chip
                    label={message.messageType}
                    size="small"
                    color={message.messageType === 'IMAGE' ? 'info' : 'default'}
                  />
                </TableCell>

                <TableCell>
                  {message.messageType === 'IMAGE'
                    ? message.imageUrl
                    : message.content}
                </TableCell>

                <TableCell>
                  <ChatReadStatusChip status={message.readStatus} />
                </TableCell>
              </TableRow>
            ))}

            {filteredMessages.length === 0 && (
              <TableRow>
                <TableCell colSpan={7}>
                  <Typography color="text.secondary">
                    No chat logs found.
                  </Typography>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Paper>
    </Stack>
  )
}