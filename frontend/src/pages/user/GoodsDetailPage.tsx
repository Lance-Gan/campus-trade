import {
  Alert,
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { getGoodsDetail, type GoodsStatus } from '../../api/goodsApi'
import { formatDateTime } from '../../utils/format'

function getStatusColor(status: GoodsStatus) {
  switch (status) {
    case 'ON_SALE':
      return 'success'
    case 'SOLD':
      return 'default'
    case 'OFF_SHELF':
      return 'warning'
    case 'PENDING':
      return 'info'
    case 'REJECTED':
      return 'error'
    default:
      return 'default'
  }
}

function getStatusLabel(status: GoodsStatus) {
  switch (status) {
    case 'PENDING':
      return 'Pending'
    case 'ON_SALE':
      return 'On Sale'
    case 'SOLD':
      return 'Sold'
    case 'OFF_SHELF':
      return 'Off Shelf'
    case 'REJECTED':
      return 'Rejected'
    default:
      return status
  }
}

export default function GoodsDetailPage() {
  const navigate = useNavigate()
  const params = useParams()

  const goodsId = Number(params.id)
  const isValidGoodsId = Number.isFinite(goodsId)

  const { data, isLoading, error } = useQuery({
    queryKey: ['goodsDetail', goodsId],
    queryFn: () => getGoodsDetail(goodsId),
    enabled: isValidGoodsId,
  })

  if (!isValidGoodsId) {
    return <Alert severity="error">Invalid goods id.</Alert>
  }

  if (isLoading) {
    return <Typography>Loading goods detail...</Typography>
  }

  if (error || !data) {
    return <Alert severity="error">Failed to load goods detail.</Alert>
  }

  return (
    <Stack spacing={3}>
      <Button sx={{ alignSelf: 'flex-start' }} onClick={() => navigate('/goods')}>
        Back to Goods
      </Button>

      <Paper sx={{ p: 4 }}>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
            gap: 4,
          }}
        >
          <Box
            component="img"
            src={data.mainImage || 'https://placehold.co/800x600?text=No+Image'}
            alt={data.title}
            sx={{
              width: '100%',
              maxHeight: 480,
              objectFit: 'cover',
              borderRadius: 2,
            }}
          />

          <Stack spacing={2}>
            <Typography variant="h4" component="h1" sx={{ fontWeight: 'bold' }}>
              {data.title}
            </Typography>

            <Typography variant="h4" component="p" color="primary" sx={{ fontWeight: 'bold' }}>
              ${data.price}
            </Typography>

            <Stack direction="row" spacing={1}>
              <Chip label={data.categoryName} />
              <Chip
                label={getStatusLabel(data.status)}
                color={getStatusColor(data.status)}
              />
            </Stack>

            <Typography color="text.secondary">
              Seller: {data.sellerName}
            </Typography>

            <Typography color="text.secondary">
              Views: {data.viewCount}
            </Typography>

            <Typography color="text.secondary">
              Published: {formatDateTime(data.createdAt)}
            </Typography>

            <Typography color="text.secondary">
              Updated: {formatDateTime(data.updatedAt)}
            </Typography>

            <Stack direction="row" spacing={2}>
              <Button variant="contained" size="large" disabled>
                Contact Seller
              </Button>

              <Button variant="outlined" size="large" disabled>
                Add to Favorites
              </Button>
            </Stack>

            <Typography variant="body2" color="text.secondary">
              Contact and favorite actions will be implemented in later stages.
            </Typography>
          </Stack>
        </Box>
      </Paper>

      <Paper sx={{ p: 4 }}>
        <Typography variant="h5" component="h2" sx={{ fontWeight: 'bold' }} gutterBottom>
          Description
        </Typography>

        <Typography sx={{ whiteSpace: 'pre-wrap' }}>
          {data.description || 'No description.'}
        </Typography>
      </Paper>
    </Stack>
  )
}