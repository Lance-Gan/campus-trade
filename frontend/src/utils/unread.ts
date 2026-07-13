export function hasUnread(count?: number | null) {
  return Number(count || 0) > 0
}

export function getUnreadLabel(count?: number | null) {
  const value = Number(count || 0)

  if (value <= 0) {
    return ''
  }

  if (value > 99) {
    return '99+'
  }

  return String(value)
}