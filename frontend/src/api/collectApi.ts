import { request } from './request'
import { unwrapResult, type Result } from './result'

export type Collect = {
  id: number
  userId: number
  username: string
  goodsId: number
  goodsTitle: string
  goodsImage: string
  goodsStatus: string
  createdAt: string
  categoryId: number | null
  categoryName: string
}

export async function collectGoods(goodsId: number) {
  const result = await request.post<unknown, Result<null>>(`/api/collects/${goodsId}`)
  return unwrapResult(result)
}

export async function cancelCollect(goodsId: number) {
  const result = await request.delete<unknown, Result<null>>(`/api/collects/${goodsId}`)
  return unwrapResult(result)
}

export async function checkCollected(goodsId: number) {
  const result = await request.get<unknown, Result<boolean>>(`/api/collects/check/${goodsId}`)
  return unwrapResult(result)
}

export async function getMyCollects() {
  const result = await request.get<unknown, Result<Collect[]>>('/api/collects/my')
  return unwrapResult(result)
}

export async function getAdminCollects() {
  const result = await request.get<unknown, Result<Collect[]>>('/api/admin/collects')
  return unwrapResult(result)
}