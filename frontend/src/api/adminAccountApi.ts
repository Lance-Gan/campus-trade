import { request } from './request'
import { unwrapResult, type Result } from './result'
import type { UserStatus } from './adminUserApi'

export type AdminAccount = {
  id: number
  username: string
  nickname: string
  avatar: string
  status: UserStatus
  createdAt: string
  updatedAt: string
}

export type AdminAccountFormData = {
  username: string
  password: string
  nickname: string
}

export async function getAdminAccounts() {
  const result = await request.get<unknown, Result<AdminAccount[]>>(
    '/api/admin/accounts'
  )

  return unwrapResult(result)
}

export async function createAdminAccount(data: AdminAccountFormData) {
  const result = await request.post<unknown, Result<AdminAccount>>(
    '/api/admin/accounts',
    data
  )

  return unwrapResult(result)
}

export async function updateAdminAccountStatus(id: number, status: UserStatus) {
  const result = await request.put<unknown, Result<AdminAccount>>(
    `/api/admin/accounts/${id}/status`,
    null,
    {
      params: {
        status,
      },
    }
  )

  return unwrapResult(result)
}