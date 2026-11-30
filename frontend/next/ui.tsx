import { useLayoutEffect, useRef, useState } from 'react'
import type { ComponentType, KeyboardEventHandler, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import GridViewOutlined from '@mui/icons-material/GridViewOutlined'
import ViewListOutlined from '@mui/icons-material/ViewListOutlined'
import SwapHorizRounded from '@mui/icons-material/SwapHorizRounded'
import SearchRounded from '@mui/icons-material/SearchRounded'
import PlaceOutlined from '@mui/icons-material/PlaceOutlined'
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded'
import ArrowBackRounded from '@mui/icons-material/ArrowBackRounded'
import TuneRounded from '@mui/icons-material/TuneRounded'
import FavoriteBorderRounded from '@mui/icons-material/FavoriteBorderRounded'
import FavoriteRounded from '@mui/icons-material/FavoriteRounded'
import AddRounded from '@mui/icons-material/AddRounded'
import CloseRounded from '@mui/icons-material/CloseRounded'
import MenuRounded from '@mui/icons-material/MenuRounded'
import PersonOutlineRounded from '@mui/icons-material/PersonOutlineRounded'
import SchoolOutlined from '@mui/icons-material/SchoolOutlined'
import ExploreOutlined from '@mui/icons-material/ExploreOutlined'
import Inventory2Outlined from '@mui/icons-material/Inventory2Outlined'
import ChatBubbleOutlineRounded from '@mui/icons-material/ChatBubbleOutlineRounded'
import SellOutlined from '@mui/icons-material/SellOutlined'
import PhotoOutlined from '@mui/icons-material/PhotoOutlined'
import CheckRounded from '@mui/icons-material/CheckRounded'
import ChevronLeftRounded from '@mui/icons-material/ChevronLeftRounded'
import ChevronRightRounded from '@mui/icons-material/ChevronRightRounded'
import NotificationsNoneRounded from '@mui/icons-material/NotificationsNoneRounded'
import HandshakeOutlined from '@mui/icons-material/HandshakeOutlined'
import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined'
import LockOutlined from '@mui/icons-material/LockOutlined'
const icons = {
  grid: GridViewOutlined, list: ViewListOutlined, exchange: SwapHorizRounded, search: SearchRounded, pin: PlaceOutlined, forward: ArrowForwardRounded, back: ArrowBackRounded,
  filter: TuneRounded, heart: FavoriteBorderRounded, filledHeart: FavoriteRounded, plus: AddRounded,
  close: CloseRounded, menu: MenuRounded, account: PersonOutlineRounded, school: SchoolOutlined,
  explore: ExploreOutlined, items: Inventory2Outlined, chat: ChatBubbleOutlineRounded, tag: SellOutlined,
  photo: PhotoOutlined, check: CheckRounded, previous: ChevronLeftRounded, next: ChevronRightRounded,
  notification: NotificationsNoneRounded, trade: HandshakeOutlined, sparkle: AutoAwesomeOutlined, lock: LockOutlined,
} satisfies Record<string, ComponentType<{ fontSize?: 'small' | 'medium'; 'aria-hidden'?: boolean }>>

export function Icon({ name, size = 'small' }: { name: keyof typeof icons; size?: 'small' | 'medium' }) {
  const Glyph = icons[name]
  return <Glyph fontSize={size} aria-hidden />
}

export function Status({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'info' | 'danger' | 'success' | 'warning' }) {
  return <p className={'status status-' + tone} role={tone === 'danger' ? 'alert' : 'status'}>{children}</p>
}

export function Modal({ title, onClose, onKeyDown, children }: { title: string; onClose: () => void; onKeyDown?: KeyboardEventHandler<HTMLDialogElement>; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const current = dialog.current
    current?.showModal()
    return () => {
      const ownedFocus = current?.contains(document.activeElement) || document.activeElement === document.body
      current?.close()
      if (ownedFocus && active?.isConnected && document.activeElement !== active) active.focus({ preventScroll: true })
    }
  }, [])
  return <dialog ref={dialog} onKeyDown={onKeyDown} aria-labelledby="modal-title" onCancel={(event) => { event.preventDefault(); onClose() }}>
    <header className="dialog-head">
      <h2 id="modal-title">{title}</h2>
      <button className="icon-button" type="button" aria-label={'Close ' + title} onClick={onClose}><Icon name="close" /></button>
    </header>
    {children}
  </dialog>
}

export function Photo({ src, alt, eager = false }: { src?: string | null; alt: string; eager?: boolean }) {
  const [broken, setBroken] = useState<string | null>(null)
  if (!src || broken === src) return <div className="photo-placeholder" role="img" aria-label="Photo unavailable"><Icon name="photo" size="medium" /><span>Photo unavailable</span></div>
  return <img alt={alt} src={src} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : 'auto'} onError={() => setBroken(src)} />
}

export function PageIntro({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <header className="page-intro">
    <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {children}
  </header>
}

export function Unavailable() {
  return <section className="narrow empty-panel"><Icon name="items" size="medium" /><h1>This listing is unavailable</h1><p>Browse current listings to find another item for pickup.</p><Link className="button primary" to="/">Browse Explore</Link></section>
}

export function SignInLink({ destination, children = 'Sign in' }: { destination: string; children?: ReactNode }) {
  return <Link className="button primary" to={'/sign-in?returnTo=' + encodeURIComponent(destination)}>{children}</Link>
}
