import {
  Divider,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import type { ReactNode } from 'react'

type AdminFilterPanelProps = {
  children: ReactNode
  resultCount?: number
  totalCount?: number
}

export default function AdminFilterPanel({
  children,
  resultCount,
  totalCount,
}: AdminFilterPanelProps) {
  const showCount =
    typeof resultCount === 'number' &&
    typeof totalCount === 'number'

  return (
    <Paper
      variant="outlined"
      sx={{
        p: 2,
        borderRadius: 2,
      }}
    >
      <Stack spacing={2}>
        {children}

        {showCount && (
          <>
            <Divider />

            <Typography variant="body2" color="text.secondary">
              Showing {resultCount} of {totalCount} records
            </Typography>
          </>
        )}
      </Stack>
    </Paper>
  )
}