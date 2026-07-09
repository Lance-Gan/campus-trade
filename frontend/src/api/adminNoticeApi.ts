import { request } from './request'
import { unwrapResult, type Result } from './result'
import type { Notice, NoticeStatus } from './noticeApi'

export type NoticeFormData = {
  title: string
  content: string
  status: NoticeStatus
}

export async function getAdminNotices() {
  const result = await request.get<unknown, Result<Notice[]>>('/api/admin/notices')
  return unwrapResult(result)
}

export async function createNotice(data: NoticeFormData) {
  const result = await request.post<unknown, Result<Notice>>('/api/admin/notices', data)
  return unwrapResult(result)
}

export async function updateNotice(id: number, data: NoticeFormData) {
  const result = await request.put<unknown, Result<Notice>>(`/api/admin/notices/${id}`, data)
  return unwrapResult(result)
}

export async function disableNotice(id: number) {
  const result = await request.delete<unknown, Result<null>>(`/api/admin/notices/${id}`)
  return unwrapResult(result)
}