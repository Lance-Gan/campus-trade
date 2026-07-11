import type { OrderStatus } from '../api/orderApi'

export function getOrderStatusColor(
  status: OrderStatus
): 'success' | 'warning' | 'error' | 'info' | 'default' {
  if (status === 'FINISHED') {
    return 'success'
  }

  if (status === 'CANCELLED') {
    return 'error'
  }

  if (status === 'WAIT_DELIVERY') {
    return 'info'
  }

  if (status === 'WAIT_SELLER_CONFIRM' || status === 'WAIT_RECEIVE') {
    return 'warning'
  }

  return 'default'
}