import { request } from './request'
import { unwrapResult, type Result } from './result'

export type GoodsStatus = 'PENDING' | 'ON_SALE' | 'SOLD' | 'OFF_SHELF' | 'REJECTED'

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