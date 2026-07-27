import { Stack, Typography } from '@mui/material'
import type { ReactNode } from 'react'

type AdminPageHeaderProps = {
  title: string
  description?: string
  action?: ReactNode
}

export default function AdminPageHeader({
  title,
  description,
  action,
}: AdminPageHeaderProps) {
  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={2}
      sx={{
        alignItems: {
          xs: 'stretch',
          sm: 'center',
        },
        justifyContent: 'space-between',
      }}
    >
      <Stack spacing={0.5}>
        <Typography variant="h4" sx={{fontWeight: "bold"}}>
          {title}
        </Typography>

        {description && (
          <Typography color="text.secondary">
            {description}
          </Typography>
        )}
      </Stack>

      {action}
    </Stack>
  )
}