import { Chip } from '@mui/material'
import type { GoodsStatus } from '../api/goodsApi'
import { getGoodsStatusColor } from '../utils/goodsStatus'

type GoodsStatusChipProps = {
  status?: GoodsStatus | null
  size?: 'small' | 'medium'
}

export default function GoodsStatusChip({
  status,
  size = 'small',
}: GoodsStatusChipProps) {
  if (!status) {
    return null
  }

  return (
    <Chip
      label={status}
      size={size}
      color={getGoodsStatusColor(status)}
    />
  )
}