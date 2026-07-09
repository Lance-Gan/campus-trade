import { Alert, Button, Paper, Stack, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { getNotice } from '../../api/noticeApi'
import { formatDateTime } from '../../utils/format'

export default function NoticeDetailPage() {
  const navigate = useNavigate()
  const params = useParams()
  const noticeId = Number(params.id)

  const { data, isLoading, error } = useQuery({
    queryKey: ['notice', noticeId],
    queryFn: () => getNotice(noticeId),
    enabled: Number.isFinite(noticeId),
  })

  if (isLoading) {
    return <Typography>Loading notice...</Typography>
  }

  if (error || !data) {
    return <Alert severity="error">Failed to load notice.</Alert>
  }

  return (
    <Paper sx={{ p: 4 }}>
      <Stack spacing={2}>
        <Button sx={{ alignSelf: 'flex-start' }} onClick={() => navigate('/')}>
          Back to Home
        </Button>

        <Typography variant="h4" component="h1" sx={{ fontWeight: 'bold' }} gutterBottom>
          {data.title}
        </Typography>

        <Typography color="text.secondary">
          Published: {formatDateTime(data.createdAt)}
        </Typography>

        <Typography sx={{ whiteSpace: 'pre-wrap' }}>
          {data.content || 'No content.'}
        </Typography>
      </Stack>
    </Paper>
  )
}