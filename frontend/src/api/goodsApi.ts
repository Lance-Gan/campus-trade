import { request } from './request'
import { unwrapResult, type Result } from './result'

export type GoodsStatus =
  | 'PENDING'
  | 'ON_SALE'
  | 'RESERVED'
  | 'SOLD'
  | 'OFF_SHELF'
  | 'REJECTED'
  | 'ADMIN_REMOVED'
  | 'DELETED'

export type Goods = {
  id: number
  sellerId: number
  sellerName: string
  categoryId: number
  categoryName: string
  title: string
  description: string
  price: number
  mainImage: string
  status: GoodsStatus
  viewCount: number
  createdAt: string
  updatedAt: string
  collectCount: number
  sellerHidden: boolean
}

export type GoodsQuery = {
  keyword?: string
  categoryId?: number
}

export type GoodsFormData = {
  categoryId: number
  title: string
  description: string
  price: number
  mainImage: string
}

export async function createGoods(data: GoodsFormData) {
  const result = await request.post<unknown, Result<Goods>>('/api/goods', data)
  return unwrapResult(result)
}

export async function getGoodsList(query?: GoodsQuery) {
  const result = await request.get<unknown, Result<Goods[]>>('/api/goods', {
    params: query,
  })

  return unwrapResult(result)
}

export async function getGoodsDetail(id: number) {
  const result = await request.get<unknown, Result<Goods>>(`/api/goods/${id}`)
  return unwrapResult(result)
}

export async function getLatestGoods() {
  const result = await request.get<unknown, Result<Goods[]>>('/api/goods/latest')
  return unwrapResult(result)
}

export async function getMyGoods() {
  const result = await request.get<unknown, Result<Goods[]>>('/api/goods/my')
  return unwrapResult(result)
}

export async function updateGoods(id: number, data: GoodsFormData) {
  const result = await request.put<unknown, Result<Goods>>(`/api/goods/${id}`, data)
  return unwrapResult(result)
}

export async function offShelfGoods(id: number) {
  const result = await request.put<unknown, Result<null>>(`/api/goods/${id}/off-shelf`)
  return unwrapResult(result)
}
export async function relistGoods(id: number) {
  const result = await request.put<unknown, Result<Goods>>(`/api/goods/${id}/relist`)
  return unwrapResult(result)
}

export async function deleteGoods(id: number) {
  const result = await request.delete<unknown, Result<null>>(`/api/goods/${id}`)
  return unwrapResult(result)
}

export async function getMyGoodsDetail(id: number) {
  const result = await request.get<unknown, Result<Goods>>(`/api/goods/my/${id}`)
  return unwrapResult(result)
}