import type { AdminUser } from '../api/adminUserApi'

export type AdminUserSearchField =
  | 'ALL'
  | 'USERNAME'
  | 'NICKNAME'
  | 'PHONE'
  | 'EMAIL'
  | 'STATUS'

export const adminUserSearchOptions: Array<{
  label: string
  value: AdminUserSearchField
}> = [
  { label: 'All', value: 'ALL' },
  { label: 'Username', value: 'USERNAME' },
  { label: 'Nickname', value: 'NICKNAME' },
  { label: 'Phone', value: 'PHONE' },
  { label: 'Email', value: 'EMAIL' },
  { label: 'Status', value: 'STATUS' },
]

export function matchesAdminUser(
  user: AdminUser,
  field: AdminUserSearchField,
  keyword: string
) {
  const value = keyword.trim().toLowerCase()

  if (!value) {
    return true
  }

  const fields: Record<AdminUserSearchField, string> = {
    ALL: [
      user.username,
      user.nickname,
      user.phone,
      user.email,
      user.status,
    ].join(' '),
    USERNAME: user.username,
    NICKNAME: user.nickname,
    PHONE: user.phone,
    EMAIL: user.email,
    STATUS: user.status,
  }

  return fields[field].toLowerCase().includes(value)
}