import type { AdminChatMessage } from '../api/adminChatApi'

export type AdminChatSearchField =
  | 'ALL'
  | 'SENDER'
  | 'RECEIVER'
  | 'GOODS'
  | 'CONTENT'
  | 'STATUS'

export const adminChatSearchOptions: Array<{
  label: string
  value: AdminChatSearchField
}> = [
  { label: 'All', value: 'ALL' },
  { label: 'Sender', value: 'SENDER' },
  { label: 'Receiver', value: 'RECEIVER' },
  { label: 'Goods', value: 'GOODS' },
  { label: 'Content', value: 'CONTENT' },
  { label: 'Status', value: 'STATUS' },
]

export function matchesAdminChatMessage(
  message: AdminChatMessage,
  field: AdminChatSearchField,
  keyword: string
) {
  const value = keyword.trim().toLowerCase()

  if (!value) {
    return true
  }

  const fields: Record<AdminChatSearchField, string> = {
    ALL: [
      message.senderName,
      message.receiverName,
      message.goodsTitle,
      message.content,
      message.messageType,
      message.readStatus,
    ].join(' '),
    SENDER: message.senderName,
    RECEIVER: message.receiverName,
    GOODS: message.goodsTitle,
    CONTENT: message.content,
    STATUS: message.readStatus,
  }

  return fields[field].toLowerCase().includes(value)
}