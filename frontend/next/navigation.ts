interface BrowsePosition {
  route: string
  id: string
  scrollTop: number
}

let position: BrowsePosition | null = null

export function rememberBrowsePosition(route: string, id: string) {
  position = { route, id, scrollTop: window.scrollY }
}

export function restoreBrowsePosition(route: string) {
  if (position?.route !== route) return
  const item = document.getElementById('card-' + position.id)?.querySelector('a')
  if (!item) return
  window.scrollTo({ top: position.scrollTop, behavior: 'instant' })
  item.focus({ preventScroll: true })
  position = null
}

export function forgetBrowsePosition() {
  position = null
}
