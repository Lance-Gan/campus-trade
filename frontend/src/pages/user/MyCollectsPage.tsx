import {
  Alert,
  Box,
  Button,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { cancelCollect, getMyCollects } from '../../api/collectApi'
import { getErrorMessage } from '../../api/result'
import { formatDateTime } from '../../utils/format'

export default function MyCollectsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const {
    data,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['myCollects'],
    queryFn: getMyCollects,
  })

  const cancelMutation = useMutation({
    mutationFn: cancelCollect,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['myCollects'] })
    },
  })

  const handleCancel = (goodsId: number) => {
    const confirmed = window.confirm('Remove this item from collects?')

    if (!confirmed) {
      return
    }

    cancelMutation.mutate(goodsId)
  }

  const collects = data ?? []

  return (
    <Stack spacing={3}>
      <Paper sx={{ p: 4 }}>
        <Typography variant="h4" sx={{ fontWeight: 'bold' }} gutterBottom>
          My Collects
        </Typography>

        <Typography color="text.secondary">
          View and manage goods you have collected.
        </Typography>
      </Paper>

      {(error || cancelMutation.error) && (
        <Alert severity="error">
          {getErrorMessage(error || cancelMutation.error)}
        </Alert>
      )}

      {isLoading && <Typography>Loading collects...</Typography>}

      {!isLoading && (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
            gap: 2,
          }}
        >
          {collects.map((item) => (
            <Paper key={item.id} sx={{ overflow: 'hidden' }}>
              <Box
                component="img"
                src={item.goodsImage || 'https://placehold.co/600x400?text=No+Image'}
                alt={item.goodsTitle}
                sx={{
                  width: '100%',
                  height: 160,
                  objectFit: 'cover',
                  display: 'block',
                }}
              />

              <Stack spacing={1} sx={{ p: 2 }}>
                <Typography variant="h6" sx={{ fontWeight: 'bold' }} noWrap>
                  {item.goodsTitle}
                </Typography>

                <Typography variant="body2" color="text.secondary">
                  Status: {item.goodsStatus}
                </Typography>

                <Typography variant="body2" color="text.secondary">
                  Collected: {formatDateTime(item.createdAt)}
                </Typography>

                <Stack direction="row" spacing={1}>
                  <Button
                    size="small"
                    variant="contained"
                    disabled={item.goodsStatus !== 'ON_SALE'}
                    onClick={() => navigate(`/goods/${item.goodsId}`)}
                  >
                    View
                  </Button>

                  <Button
                    size="small"
                    color="error"
                    onClick={() => handleCancel(item.goodsId)}
                  >
                    Remove
                  </Button>
                </Stack>
              </Stack>
            </Paper>
          ))}

          {collects.length === 0 && (
            <Paper sx={{ p: 4 }}>
              <Typography color="text.secondary">
                No collects found.
              </Typography>
            </Paper>
          )}
        </Box>
      )}
    </Stack>
  )
}