interface BrowsePosition {
  route: string
  id: string
  scrollTop: number
  pageDepth: number
}

let position: BrowsePosition | null = null

export function rememberBrowsePosition(route: string, id: string, scrollTop: number, pageDepth = 1) {
  position = { route, id, scrollTop, pageDepth }
}

export function pendingBrowseReturn(route: string) {
  return position?.route === route ? position : null
}

export function restoreBrowsePosition(saved: BrowsePosition) {
  if (position !== saved) return false
  const item = document.getElementById('card-' + saved.id)?.querySelector('a')
  if (!item) return false
  window.scrollTo({ top: saved.scrollTop, behavior: 'instant' })
  item.focus({ preventScroll: true })
  if (document.activeElement !== item) return false
  position = null
  return true
}

export function forgetBrowsePosition() {
  position = null
}
