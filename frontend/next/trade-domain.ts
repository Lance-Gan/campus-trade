import { useRef, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { api, ApiError, currentSessionGeneration, explain, invalidateViewer, queryClient, useSession } from './api'
export type { OfferCard as Negotiation, TradeView as Trade, TradeEvent } from './trade-wire.generated'

export const sellerRecordKeys = { inventory: 'seller-inventory', evidence: 'seller-evidence' } as const
export const TRADE_KEYS = ['trade', 'trades', 'trade-history', 'offer', 'room-offers', 'offers', 'rooms', 'room', 'listing', 'listings', 'inbox',
  ...Object.values(sellerRecordKeys)]

export function refreshTradeData() {
  for (const key of Object.values(sellerRecordKeys)) queryClient.removeQueries({ queryKey: [key], type: 'inactive' })
  return Promise.all(TRADE_KEYS.map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
}

export function useTradePages<T>({
  key, path, cursor, pageSize, id, enabled,
}: {
  key: readonly string[]
  path: string
  cursor: 'before' | 'after'
  pageSize: number
  id: (row: T) => string
  enabled: boolean
}) {
  const query = useInfiniteQuery({
    queryKey: key,
    initialPageParam: '',
    queryFn: async ({ pageParam, signal }) => {
      const url = new URL(path, window.location.origin)
      url.searchParams.set('limit', String(pageSize + 1))
      if (pageParam) url.searchParams.set(cursor, pageParam)
      const results = await api<T[]>(url.pathname + url.search, { signal })
      const rows = results.slice(0, pageSize)
      return { rows, next: results.length > pageSize ? id(rows[rows.length - 1]) : undefined }
    },
    getNextPageParam: (page) => page.next,
    enabled,
    refetchInterval: 5000,
  })
  const rows = enabled && query.isSuccess ? query.data.pages.flatMap((page) => page.rows) : []
  const records = Array.from(new Map(rows.map((row) => [id(row), row])).values())
  return { ...query, records, loadedMore: (query.data?.pages.length ?? 0) > 1 }
}

interface Retry {
  key: string
  payload: string
  path: string
  revision: number
}

export function useTradeCommand() {
  const { data } = useSession()
  const retries = useRef<Retry | null>(null)
  const lock = useRef(false)
  const [pending, setPending] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)

  async function run<T>(path: string, revision: number, body: object): Promise<T | null> {
    if (lock.current || conflict) return null
    const payload = JSON.stringify(body)
    const previous = retries.current
    if (uncertain && previous && (previous.path !== path || previous.payload !== payload)) return null
    const retry = previous && previous.payload === payload && previous.path === path
      ? previous : { key: crypto.randomUUID(), payload, path, revision }
    const generation = currentSessionGeneration()
    retries.current = retry
    lock.current = true
    setPending(true)
    setError('')
    try {
      const result = await api<T>(retry.path, {
        method: 'POST', body: JSON.parse(retry.payload), revision: retry.revision,
        idempotencyKey: retry.key, csrf: data?.csrfToken,
      })
      if (generation !== currentSessionGeneration()) return null
      retries.current = null
      setUncertain(false)
      await refreshTradeData()
      return generation === currentSessionGeneration() ? result : null
    } catch (cause) {
      if (generation !== currentSessionGeneration()) return null
      if (!(cause instanceof ApiError) || cause.status >= 500) {
        setUncertain(true)
        setError('The service did not confirm this change. Check the current state or retry the same request.')
      } else {
        retries.current = null
        setUncertain(false)
        if ([403, 404, 409, 412].includes(cause.status)) {
          setConflict(true)
          await refreshTradeData()
        }
        if (cause.status === 401) void invalidateViewer()
        setError(explain(cause))
      }
      return null
    } finally {
      lock.current = false
      setPending(false)
    }
  }

  return { pending, uncertain, conflict, error, run }
}
