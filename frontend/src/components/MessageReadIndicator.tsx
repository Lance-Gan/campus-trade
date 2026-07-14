import CheckIcon from '@mui/icons-material/Check'
import DoneAllIcon from '@mui/icons-material/DoneAll'
import { Tooltip } from '@mui/material'
import type { ChatReadStatus } from '../api/chatApi'

type MessageReadIndicatorProps = {
  status: ChatReadStatus
}

export default function MessageReadIndicator({ status }: MessageReadIndicatorProps) {
  if (status === 'READ') {
    return (
      <Tooltip title="Read">
        <DoneAllIcon
          aria-label="Read"
          sx={{
            fontSize: 14,
            color: 'text.secondary',
          }}
        />
      </Tooltip>
    )
  }

  return (
    <Tooltip title="Unread">
      <CheckIcon
        aria-label="Unread"
        sx={{
          fontSize: 14,
          color: 'text.secondary',
        }}
      />
    </Tooltip>
  )
}