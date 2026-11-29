interface BrowsePosition {
  route: string
  id: string
  scrollTop: number
}

let position: BrowsePosition | null = null

export function rememberBrowsePosition(route: string, id: string, scrollTop: number) {
  position = { route, id, scrollTop }
}

export function pendingBrowseReturn(route: string) {
  return position?.route === route ? position : null
}

export function restoreBrowsePosition(saved: BrowsePosition) {
  if (position !== saved) return
  const item = document.getElementById('card-' + saved.id)?.querySelector('a')
  if (!item) return
  window.scrollTo({ top: saved.scrollTop, behavior: 'instant' })
  item.focus({ preventScroll: true })
  if (document.activeElement === item) position = null
}

export function forgetBrowsePosition() {
  position = null
}
