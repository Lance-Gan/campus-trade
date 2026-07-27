import {
  Alert,
  Chip,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material'
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getAdminChatMessages } from '../../api/adminChatApi'
import AdminFilterPanel from '../../components/admin/AdminFilterPanel'
import AdminPageHeader from '../../components/admin/AdminPageHeader'
import AdminTableCard from '../../components/admin/AdminTableCard'
import ChatReadStatusChip from '../../components/ChatReadStatusChip'
import SearchBar from '../../components/SearchBar'
import {
  adminChatSearchOptions,
  matchesAdminChatMessage,
  type AdminChatSearchField,
} from '../../utils/adminChatSearch'
import { formatDateTime } from '../../utils/format'

type MessageTypeFilter = 'ALL' | 'TEXT' | 'IMAGE'

export default function AdminChatPage() {
  const [field, setField] = useState<AdminChatSearchField>('ALL')
  const [keyword, setKeyword] = useState('')
  const [messageType, setMessageType] = useState<MessageTypeFilter>('ALL')

  const { data, isLoading, error } = useQuery({
    queryKey: ['adminChatMessages'],
    queryFn: getAdminChatMessages,
  })

  const messages = useMemo(() => data ?? [], [data])
  const filteredMessages = useMemo(
    () =>
      messages.filter(
        (message) =>
          matchesAdminChatMessage(message, field, keyword) &&
          (messageType === 'ALL' || message.messageType === messageType),
      ),
    [field, keyword, messageType, messages],
  )

  return (
    <Stack spacing={3}>
      <AdminPageHeader
        title="Chat Logs"
        description="Search and review platform chat messages."
      />

      {error && <Alert severity="error">Failed to load chat logs.</Alert>}

      <AdminFilterPanel
        resultCount={filteredMessages.length}
        totalCount={messages.length}
      >
        <SearchBar
          field={field}
          keyword={keyword}
          options={adminChatSearchOptions}
          placeholder="Enter chat keyword"
          onFieldChange={setField}
          onKeywordChange={setKeyword}
          onReset={() => {
            setField('ALL')
            setKeyword('')
            setMessageType('ALL')
          }}
        >
          <TextField
            select
            size="small"
            label="Message Type"
            value={messageType}
            onChange={(event) => setMessageType(event.target.value as MessageTypeFilter)}
            sx={{ width: { xs: '100%', sm: 220 } }}
          >
            <MenuItem value="ALL">All Types</MenuItem>
            <MenuItem value="TEXT">TEXT</MenuItem>
            <MenuItem value="IMAGE">IMAGE</MenuItem>
          </TextField>
        </SearchBar>
      </AdminFilterPanel>

      {isLoading ? (
        <Typography>Loading chat logs...</Typography>
      ) : (
        <AdminTableCard>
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
                  <TableCell>{formatDateTime(message.createdAt)}</TableCell>
                  <TableCell>{message.senderName}</TableCell>
                  <TableCell>{message.receiverName}</TableCell>
                  <TableCell>{message.goodsTitle || '-'}</TableCell>
                  <TableCell>
                    <Chip
                      label={message.messageType}
                      size="small"
                      color={message.messageType === 'IMAGE' ? 'info' : 'default'}
                    />
                  </TableCell>
                  <TableCell>
                    {message.messageType === 'IMAGE' ? message.imageUrl : message.content}
                  </TableCell>
                  <TableCell>
                    <ChatReadStatusChip status={message.readStatus} />
                  </TableCell>
                </TableRow>
              ))}
              {filteredMessages.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7}>
                    <Typography color="text.secondary">No chat logs found.</Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </AdminTableCard>
      )}
    </Stack>
  )
}
