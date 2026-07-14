import type { ChipProps } from '@mui/material'
import type { GoodsStatus } from '../api/goodsApi'

export function getGoodsStatusColor(
  status?: GoodsStatus | null
): ChipProps['color'] {
  if (status === 'ON_SALE') {
    return 'success'
  }

  if (status === 'PENDING' || status === 'RESERVED') {
    return 'warning'
  }

  if (status === 'SOLD') {
    return 'info'
  }

  if (status === 'REJECTED' || status === 'ADMIN_REMOVED' || status === 'DELETED') {
    return 'error'
  }

  return 'default'
}