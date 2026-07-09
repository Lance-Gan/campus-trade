import { request } from './request'
import { unwrapResult, type Result } from './result'
import type { Banner, BannerStatus } from './bannerApi'

export type BannerFormData = {
  title: string
  imageUrl: string
  linkUrl: string
  sortOrder: number
  status: BannerStatus
}

export async function getAdminBanners() {
  const result = await request.get<unknown, Result<Banner[]>>('/api/admin/banners')
  return unwrapResult(result)
}

export async function createBanner(data: BannerFormData) {
  const result = await request.post<unknown, Result<Banner>>('/api/admin/banners', data)
  return unwrapResult(result)
}

export async function updateBanner(id: number, data: BannerFormData) {
  const result = await request.put<unknown, Result<Banner>>(`/api/admin/banners/${id}`, data)
  return unwrapResult(result)
}

export async function disableBanner(id: number) {
  const result = await request.delete<unknown, Result<null>>(`/api/admin/banners/${id}`)
  return unwrapResult(result)
}