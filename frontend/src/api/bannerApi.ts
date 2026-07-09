import { request } from './request'
import { unwrapResult, type Result } from './result'

export type BannerStatus = 'ACTIVE' | 'DISABLED'

export type Banner = {
  id: number
  title: string
  imageUrl: string
  linkUrl: string
  sortOrder: number
  status: BannerStatus
  createdAt: string
  updatedAt: string
}

export async function getBanners() {
  const result = await request.get<unknown, Result<Banner[]>>('/api/banners')
  return unwrapResult(result)
}