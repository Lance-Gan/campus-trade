import {
  Alert,
  Box,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { getAdminGoodsDetail } from '../../api/adminGoodsApi'
import BackButton from '../../components/BackButton'
import { formatDateTime } from '../../utils/format'
import { useState } from 'react'
import ImagePreviewDialog from '../../components/ImagePreviewDialog'
import GoodsStatusChip from '../../components/GoodsStatusChip'

export default function AdminGoodsDetailPage() {
  const { id } = useParams()
  const goodsId = Number(id)
  const [imagePreviewOpen, setImagePreviewOpen] = useState(false)

  const {
    data,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['adminGoodsDetail', goodsId],
    queryFn: () => getAdminGoodsDetail(goodsId),
    enabled: Number.isFinite(goodsId),
  })

  if (isLoading) {
    return <Typography>Loading goods detail...</Typography>
  }

  if (error || !data) {
    return <Alert severity="error">Failed to load goods detail.</Alert>
  }

  return (
    <Stack spacing={3}>
      <BackButton fallbackPath="/admin/goods" />

      <Paper sx={{ p: 3 }}>
        <Stack spacing={2}>
          <Box
            component="img"
            src={data.mainImage || 'https://placehold.co/900x500?text=No+Image'}
            alt={data.title}
            onClick={() => setImagePreviewOpen(true)}
            sx={{
                width: '100%',
                maxHeight: 420,
                objectFit: 'cover',
                borderRadius: 2,
                cursor: 'zoom-in',
            }}
          />

          <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: 'center' }}>
            <Typography variant="h4" sx={{ fontWeight: 'bold' }}>
              {data.title}
            </Typography>

            <GoodsStatusChip status={data.status} />
          </Stack>

          <Typography variant="h5" color="primary" sx={{ fontWeight: 'bold' }}>
            ${data.price}
          </Typography>

          <Typography color="text.secondary">
            Seller: {data.sellerName}
          </Typography>

          <Typography color="text.secondary">
            Category: {data.categoryName}
          </Typography>

          <Typography color="text.secondary">
            Views: {data.viewCount} · Collects: {data.collectCount}
          </Typography>

          <Typography color="text.secondary">
            Seller Hidden: {data.sellerHidden ? 'Yes' : 'No'}
          </Typography>

          <Typography color="text.secondary">
            Created: {formatDateTime(data.createdAt)}
          </Typography>

          <Typography color="text.secondary">
            Updated: {formatDateTime(data.updatedAt)}
          </Typography>

          <Typography sx={{ whiteSpace: 'pre-wrap' }}>
            {data.description || 'No description.'}
          </Typography>
        </Stack>
      </Paper>

      <ImagePreviewDialog
        open={imagePreviewOpen}
        imageUrl={data.mainImage || 'https://placehold.co/900x500?text=No+Image'}
        alt={data.title}
        onClose={() => setImagePreviewOpen(false)}
      />
    </Stack>
  )
}