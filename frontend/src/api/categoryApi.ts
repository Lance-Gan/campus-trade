import { request } from './request'

export type Category = {
  id: number
  name: string
  sortOrder: number
  status: 'ACTIVE' | 'DISABLED'
  createdAt: string
}

export type Result<T> = {
  code: number
  message: string
  data: T
}

export function getCategories() {
  return request.get<unknown, Result<Category[]>>('/api/categories')
}