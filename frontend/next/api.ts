import { QueryClient, useQuery } from '@tanstack/react-query'
import { forgetBrowsePosition } from './navigation'

export interface Membership {
  communityId: string
  name: string
  kind: string
  status?: string
  evidenceClass?: string
  expiresAt?: string | null
}

export interface Viewer {
  id: string
  displayName: string
  demo: boolean
  staff: boolean
  memberships: Membership[]
}

export interface Session {
  csrfToken: string
  viewer: Viewer | null
  demoEnabled: boolean
  revalidating?: boolean
}

export interface Community {
  id: string
  name: string
  kind: string
  demo: boolean
}

export interface Offer {
  id: string
  listingId: string
  title: string
  amountMinor: number
  currency: string
  state: string
  revision: number
  side: 'BUYER' | 'SELLER'
  expiresAt: string
  tradeId?: string | null
  reservationDeadline?: string | null
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

interface Options {
  method?: 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  csrf?: string
  revision?: number
  idempotencyKey?: string
  signal?: AbortSignal
}

export const sessionKey = ['session'] as const
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: 0, refetchOnWindowFocus: true },
    mutations: { retry: false },
  },
})

export async function api<T>(path: string, options: Options = {}): Promise<T> {
  const headers = new Headers({ Accept: 'application/json' })
  if (options.csrf) headers.set('X-CSRF-Token', options.csrf)
  if (options.revision !== undefined) headers.set('If-Match', '"' + options.revision + '"')
  if (options.idempotencyKey) headers.set('Idempotency-Key', options.idempotencyKey)
  const body = options.body instanceof FormData ? options.body : JSON.stringify(options.body)
  if (typeof body === 'string') headers.set('Content-Type', 'application/json')
  const response = await fetch('/api/v2' + path, {
    method: options.method ?? 'GET',
    headers,
    body,
    signal: options.signal,
    credentials: 'same-origin',
    cache: 'no-store',
  })
  if (!response.ok) {
    const failure = await response.json().catch(() => null) as { detail?: string; message?: string; error?: string } | null
    if (response.status === 401 && path !== '/session/login') void invalidateViewer()
    const detail = failure?.detail ?? failure?.message ?? failure?.error
    throw new ApiError(response.status, typeof detail === 'string' && detail.length < 280 ? detail : fallbackError(response.status))
  }
  return response.status === 204 ? undefined as T : await response.json() as T
}

export function requestSession(signal?: AbortSignal) {
  return api<Session>('/session', { signal })
}

export function useSession() {
  return useQuery({ queryKey: sessionKey, queryFn: ({ signal }) => requestSession(signal), staleTime: 15_000 })
}

let sessionGeneration = 0

export function currentSessionGeneration() {
  return sessionGeneration
}

function hideViewer() {
  sessionGeneration++
  forgetBrowsePosition()
  queryClient.setQueryData<Session>(sessionKey, (previous) => previous ? { ...previous, viewer: null, revalidating: true } : undefined)
}

async function clearPrivateQueries() {
  await queryClient.cancelQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'session' })
  queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'session' })
}

export async function replaceSession(session: Session, expectedGeneration: number): Promise<boolean> {
  if (sessionGeneration !== expectedGeneration) return false
  hideViewer()
  const replacement = sessionGeneration
  await Promise.all([clearPrivateQueries(), queryClient.cancelQueries({ queryKey: sessionKey })])
  if (sessionGeneration !== replacement) return false
  queryClient.setQueryData(sessionKey, session)
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('campustrade-session')
    channel.postMessage('changed')
    channel.close()
  }
  return true
}

export function suspendViewer() {
  hideViewer()
  return clearPrivateQueries()
}

let revalidation: Promise<void> | null = null

export function invalidateViewer() {
  if (revalidation) return revalidation
  hideViewer()
  revalidation = clearPrivateQueries()
    .then(() => queryClient.invalidateQueries({ queryKey: sessionKey }))
    .finally(() => { revalidation = null })
  return revalidation
}

export async function invalidateViewerAfterCurrent() {
  const previous = revalidation
  if (previous) {
    await queryClient.cancelQueries({ queryKey: sessionKey })
    await previous
  }
  return invalidateViewer()
}

export async function confirmAuthentication(session: Session, expectedGeneration: number): Promise<boolean> {
  if (await replaceSession(session, expectedGeneration)) return true
  // The previous session's socket may close before the authentication response is delivered.
  // Re-read the cookie-backed session before accepting a result from that older generation.
  await revalidation
  const verifiedGeneration = currentSessionGeneration()
  const verified = await requestSession()
  if (verified.viewer?.id !== session.viewer?.id) {
    await invalidateViewer()
    return false
  }
  return replaceSession(verified, verifiedGeneration)
}

export function fallbackError(status: number) {
  if (status === 400 || status === 422) return 'Check the supplied details and try again.'
  if (status === 401) return 'Sign in to continue.'
  if (status === 403) return 'You do not currently have permission to do this.'
  if (status === 404) return 'This item is unavailable.'
  if (status === 409 || status === 412) return 'This record changed. Refresh it and try again.'
  if (status === 413) return 'This image exceeds the upload limit.'
  if (status === 429) return 'Too many attempts. Try again in a moment.'
  return 'The service is temporarily unavailable. Please try again.'
}

export function explain(error: unknown): string {
  return error instanceof ApiError ? error.message : 'The connection was interrupted. Please try again.'
}

export function price(minor: number, currency = 'AUD') {
  return new Intl.NumberFormat('en-AU', { style: 'currency', currency }).format(minor / 100)
}

export function dateTime(value?: string | null) {
  if (!value) return ''
  const instant = new Date(value)
  if (Number.isNaN(instant.valueOf())) return ''
  return new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Melbourne', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(instant)
}

export function amountToMinor(value: string): number | null {
  const text = value.trim()
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(text)) return null
  const [whole, cents = ''] = text.split('.')
  const result = Number(whole) * 100 + Number(cents.padEnd(2, '0'))
  return result <= 100_000_000 ? result : null
}

export function safeReturn(value: string | null) {
  return value && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\') ? value : '/'
}
