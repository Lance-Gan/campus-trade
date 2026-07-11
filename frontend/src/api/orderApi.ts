import { request } from './request'
import { unwrapResult, type Result } from './result'

export type OrderStatus =
  | 'WAIT_SELLER_CONFIRM'
  | 'WAIT_DELIVERY'
  | 'WAIT_RECEIVE'
  | 'FINISHED'
  | 'CANCELLED'

export type Order = {
  id: number
  orderNo: string
  goodsId: number
  goodsTitle: string
  goodsImage: string
  buyerId: number
  buyerName: string
  sellerId: number
  sellerName: string
  addressId: number
  amount: number
  status: OrderStatus
  receiverName: string
  receiverPhone: string
  receiverAddress: string
  buyerHidden: boolean
  sellerHidden: boolean
  createdAt: string
  updatedAt: string
}

export type OrderFormData = {
  goodsId: number
  addressId: number
}

export async function createOrder(data: OrderFormData) {
  const result = await request.post<unknown, Result<Order>>('/api/orders', data)
  return unwrapResult(result)
}

export async function getBuyOrders() {
  const result = await request.get<unknown, Result<Order[]>>('/api/orders/buy')
  return unwrapResult(result)
}

export async function getSellOrders() {
  const result = await request.get<unknown, Result<Order[]>>('/api/orders/sell')
  return unwrapResult(result)
}

export async function getAdminOrders() {
  const result = await request.get<unknown, Result<Order[]>>('/api/admin/orders')
  return unwrapResult(result)
}

export async function getOrderDetail(id: number) {
  const result = await request.get<unknown, Result<Order>>(`/api/orders/${id}`)
  return unwrapResult(result)
}

export async function getAdminOrderDetail(id: number) {
  const result = await request.get<unknown, Result<Order>>(`/api/admin/orders/${id}`)
  return unwrapResult(result)
}

export async function sellerConfirmOrder(id: number) {
  const result = await request.put<unknown, Result<Order>>(`/api/orders/${id}/seller-confirm`)
  return unwrapResult(result)
}

export async function sellerDeliverOrder(id: number) {
  const result = await request.put<unknown, Result<Order>>(`/api/orders/${id}/seller-deliver`)
  return unwrapResult(result)
}

export async function buyerReceiveOrder(id: number) {
  const result = await request.put<unknown, Result<Order>>(`/api/orders/${id}/buyer-receive`)
  return unwrapResult(result)
}

export async function cancelOrder(id: number) {
  const result = await request.put<unknown, Result<Order>>(`/api/orders/${id}/cancel`)
  return unwrapResult(result)
}

export async function deleteOrderRecord(id: number) {
  const result = await request.delete<unknown, Result<null>>(`/api/orders/${id}`)
  return unwrapResult(result)
}