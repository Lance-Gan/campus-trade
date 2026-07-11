import {
  Alert,
  Box,
  Chip,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { getAdminOrderDetail } from '../../api/orderApi'
import BackButton from '../../components/BackButton'
import { formatDateTime } from '../../utils/format'

export default function AdminOrderDetailPage() {
  const { id } = useParams()
  const orderId = Number(id)

  const {
    data,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['adminOrderDetail', orderId],
    queryFn: () => getAdminOrderDetail(orderId),
    enabled: Number.isFinite(orderId),
  })

  if (isLoading) {
    return <Typography>Loading order detail...</Typography>
  }

  if (error || !data) {
    return <Alert severity="error">Failed to load order detail.</Alert>
  }

  return (
    <Stack spacing={3}>
      <BackButton fallbackPath="/admin/orders" />

      <Paper sx={{ p: 4 }}>
        <Stack direction="row"  sx={{justifyContent: "space-between", alignItems: "center"}}>
          <Box>
            <Typography variant="h4" sx={{fontWeight: "bold"}} gutterBottom>
              Order Detail
            </Typography>

            <Typography color="text.secondary">
              Order No: {data.orderNo}
            </Typography>
          </Box>

          <Chip label={data.status} />
        </Stack>
      </Paper>

      <Paper sx={{ p: 3 }}>
        <Stack direction="row" spacing={2}>
          <Box
            component="img"
            src={data.goodsImage || 'https://placehold.co/160x120?text=No+Image'}
            alt={data.goodsTitle}
            sx={{
              width: 160,
              height: 120,
              objectFit: 'cover',
              borderRadius: 2,
            }}
          />

          <Box sx={{ flexGrow: 1 }}>
            <Typography variant="h6" sx={{fontWeight: "bold"}}>
              {data.goodsTitle}
            </Typography>

            <Typography color="primary" sx={{fontWeight: "bold"}}>
              ${data.amount}
            </Typography>

            <Typography color="text.secondary">
              Buyer: {data.buyerName}
            </Typography>

            <Typography color="text.secondary">
              Seller: {data.sellerName}
            </Typography>

            <Typography color="text.secondary">
              Receiver: {data.receiverName} · {data.receiverPhone}
            </Typography>

            <Typography color="text.secondary">
              Address: {data.receiverAddress}
            </Typography>

            <Typography color="text.secondary">
              Created: {formatDateTime(data.createdAt)}
            </Typography>

            <Typography color="text.secondary">
              Updated: {formatDateTime(data.updatedAt)}
            </Typography>
          </Box>
        </Stack>
      </Paper>
    </Stack>
  )
}