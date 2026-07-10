import { request } from './request'
import { unwrapResult, type Result } from './result'
import type { Goods, GoodsStatus } from './goodsApi'

export type AdminGoodsQuery = {
  keyword?: string
  categoryId?: number
  status?: GoodsStatus
}

export type GoodsStatusUpdateData = {
  status: GoodsStatus
}

export async function getAdminGoods(query?: AdminGoodsQuery) {
  const result = await request.get<unknown, Result<Goods[]>>('/api/admin/goods', {
    params: query,
  })

  return unwrapResult(result)
}

export async function updateAdminGoodsStatus(id: number, data: GoodsStatusUpdateData) {
  const result = await request.put<unknown, Result<Goods>>(`/api/admin/goods/${id}/status`, data)
  return unwrapResult(result)
}

export async function getAdminGoodsDetail(id: number) {
  const result = await request.get<unknown, Result<Goods>>(`/api/admin/goods/${id}`)
  return unwrapResult(result)
}