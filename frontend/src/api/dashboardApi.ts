import { request } from './request'
import { unwrapResult, type Result } from './result'

export type DashboardSummary = {
  totalUsers: number
  totalAdmins: number
  totalGoods: number
  totalOrders: number
  todayGoods: number
  todayOrders: number
  totalChatMessages: number
  totalCollects: number
}

export type CountItem = {
  name: string
  value: number
}

export type DashboardActivity = {
  type: 'GOODS' | 'ORDER' | 'CHAT'
  title: string
  description: string
  createdAt: string
}

export async function getDashboardSummary() {
  const result = await request.get<unknown, Result<DashboardSummary>>(
    '/api/admin/dashboard/summary'
  )

  return unwrapResult(result)
}

export async function getGoodsStatusStats() {
  const result = await request.get<unknown, Result<CountItem[]>>(
    '/api/admin/dashboard/goods-status'
  )

  return unwrapResult(result)
}

export async function getOrderStatusStats() {
  const result = await request.get<unknown, Result<CountItem[]>>(
    '/api/admin/dashboard/order-status'
  )

  return unwrapResult(result)
}

export async function getCategoryGoodsStats() {
  const result = await request.get<unknown, Result<CountItem[]>>(
    '/api/admin/dashboard/category-goods'
  )

  return unwrapResult(result)
}

export async function getRecentActivities() {
  const result = await request.get<unknown, Result<DashboardActivity[]>>(
    '/api/admin/dashboard/recent-activities'
  )

  return unwrapResult(result)
}

