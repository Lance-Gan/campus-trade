import { request } from './request'
import { unwrapResult, type Result } from './result'

export type UserStatus = 'ACTIVE' | 'DISABLED'

export type AdminUser = {
  id: number
  username: string
  nickname: string
  avatar: string
  phone: string
  email: string
  status: UserStatus
  createdAt: string
  updatedAt: string
}

export async function getAdminUsers() {
  const result = await request.get<unknown, Result<AdminUser[]>>('/api/admin/users')
  return unwrapResult(result)
}

export async function updateAdminUserStatus(id: number, status: UserStatus) {
  const result = await request.put<unknown, Result<AdminUser>>(
    `/api/admin/users/${id}/status`,
    null,
    {
      params: {
        status,
      },
    }
  )

  return unwrapResult(result)
}