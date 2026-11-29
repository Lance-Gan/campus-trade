interface BrowsePosition {
  route: string
  id: string
  scrollTop: number
  departed: boolean
}

let position: BrowsePosition | null = null

export function rememberBrowsePosition(route: string, id: string) {
  position = { route, id, scrollTop: window.scrollY, departed: false }
}

export function confirmBrowseDeparture(listingId: string) {
  if (position?.id === listingId) position.departed = true
}

export function pendingBrowseReturn(route: string) {
  return position?.departed && position.route === route ? position : null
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
