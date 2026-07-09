import { request } from './request'
import { unwrapResult, type Result } from './result'

export type NoticeStatus = 'ACTIVE' | 'DISABLED'

export type Notice = {
  id: number
  title: string
  content: string
  status: NoticeStatus
  createdAt: string
  updatedAt: string
}

export async function getNotices() {
  const result = await request.get<unknown, Result<Notice[]>>('/api/notices')
  return unwrapResult(result)
}

export async function getNotice(id: number) {
  const result = await request.get<unknown, Result<Notice>>(`/api/notices/${id}`)
  return unwrapResult(result)
}