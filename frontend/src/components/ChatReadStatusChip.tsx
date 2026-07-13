import { Chip } from '@mui/material'
import type { ChatReadStatus } from '../api/chatApi'

type ChatReadStatusChipProps = {
  status: ChatReadStatus
}

export default function ChatReadStatusChip({ status }: ChatReadStatusChipProps) {
  return (
    <Chip
      label={status === 'READ' ? 'Read' : 'Unread'}
      size="small"
      color={status === 'READ' ? 'success' : 'warning'}
      variant="outlined"
    />
  )
}