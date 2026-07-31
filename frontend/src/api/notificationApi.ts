import { request } from './request'
import {
  unwrapResult,
  type Result,
} from './result'

export type NotificationType =
  | 'GOODS_APPROVED'
  | 'GOODS_REJECTED'
  | 'ORDER_CREATED'
  | 'ORDER_CONFIRMED'
  | 'ORDER_DELIVERED'
  | 'ORDER_COMPLETED'
  | 'ORDER_CANCELLED'
  | 'ACCOUNT_WARNING'
  | 'ACCOUNT_DISABLED'
  | 'ADMIN_MESSAGE'
  | 'SYSTEM_MESSAGE'

export type NotificationSeverity =
  | 'INFO'
  | 'SUCCESS'
  | 'WARNING'
  | 'ERROR'

export type NotificationItem = {
  id: number
  type: NotificationType
  severity: NotificationSeverity
  title: string
  content: string
  actionUrl: string | null
  sourceType: string | null
  sourceId: number | null
  read: boolean
  readAt: string | null
  createdAt: string
}

export type NotificationPage = {
  content: NotificationItem[]
  totalElements: number
  totalPages: number
  number: number
  size: number
}

export type AdminNotificationRequest = {
  userId: number
  title: string
  content: string
  severity: NotificationSeverity
  actionUrl: string
}

export async function getNotifications(
  page: number,
  size: number,
  unreadOnly: boolean
) {
  const result = await request.get<
    unknown,
    Result<NotificationPage>
  >('/api/notifications', {
    params: {
      page,
      size,
      unreadOnly,
    },
  })

  return unwrapResult(result)
}

export async function getNotificationUnreadCount() {
  const result = await request.get<
    unknown,
    Result<number>
  >('/api/notifications/unread-count')

  return unwrapResult(result)
}

export async function markNotificationAsRead(
  id: number
) {
  const result = await request.post<
    unknown,
    Result<NotificationItem>
  >(`/api/notifications/${id}/read`)

  return unwrapResult(result)
}

export async function markNotificationAsUnread(
  id: number
) {
  const result = await request.post<
    unknown,
    Result<NotificationItem>
  >(`/api/notifications/${id}/unread`)

  return unwrapResult(result)
}

export async function markAllNotificationsAsRead() {
  const result = await request.post<
    unknown,
    Result<null>
  >('/api/notifications/read-all')

  return unwrapResult(result)
}

export async function archiveNotification(
  id: number
) {
  const result = await request.delete<
    unknown,
    Result<null>
  >(`/api/notifications/${id}`)

  return unwrapResult(result)
}

export async function sendAdminNotification(
  data: AdminNotificationRequest
) {
  const result = await request.post<
    unknown,
    Result<NotificationItem>
  >('/api/admin/notifications', data)

  return unwrapResult(result)
}