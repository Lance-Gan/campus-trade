import {
  Paper,
  TableContainer,
} from '@mui/material'
import type { ReactNode } from 'react'

type AdminTableCardProps = {
  children: ReactNode
}

export default function AdminTableCard({
  children,
}: AdminTableCardProps) {
  return (
    <Paper
      sx={{
        overflow: 'hidden',
        borderRadius: 2,
      }}
    >
      <TableContainer>
        {children}
      </TableContainer>
    </Paper>
  )
}