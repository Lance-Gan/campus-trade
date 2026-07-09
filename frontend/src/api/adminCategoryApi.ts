import { request } from './request'
import { unwrapResult, type Result } from './result'

export type CategoryStatus = 'ACTIVE' | 'DISABLED'

export type AdminCategory = {
  id: number
  name: string
  sortOrder: number
  status: CategoryStatus
  createdAt: string
  updatedAt: string
}

export type CategoryFormData = {
  name: string
  sortOrder: number
  status: CategoryStatus
}

export async function getAdminCategories() {
  const result = await request.get<unknown, Result<AdminCategory[]>>('/api/admin/categories')
  return unwrapResult(result)
}

export async function createCategory(data: CategoryFormData) {
  const result = await request.post<unknown, Result<AdminCategory>>('/api/admin/categories', data)
  return unwrapResult(result)
}

export async function updateCategory(id: number, data: CategoryFormData) {
  const result = await request.put<unknown, Result<AdminCategory>>(`/api/admin/categories/${id}`, data)
  return unwrapResult(result)
}

export async function disableCategory(id: number) {
  const result = await request.delete<unknown, Result<null>>(`/api/admin/categories/${id}`)
  return unwrapResult(result)
}