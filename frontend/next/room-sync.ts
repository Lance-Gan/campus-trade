import { useCallback, useRef } from 'react'
import { api, currentSessionGeneration, queryClient } from './api'
import { resetRoomProjection } from './room-domain'

import type { SyncPage } from './trade-wire.generated'

const keys = ['rooms', 'room', 'room-messages', 'room-offers', 'room-presence', 'inbox', 'offers', 'offer', 'trades', 'trade', 'trade-history']

interface Stream {
  cursor: string
  generation: number
  busy: boolean
  pending: boolean
}

export function useRoomWakeup(viewerId?: string) {
  const stream = useRef<Stream | null>(null)
  return useCallback((force = false) => {
    if (!viewerId) return
    const generation = currentSessionGeneration()
    if (!stream.current || stream.current.generation !== generation) {
      stream.current = { cursor: '', generation, busy: false, pending: false }
    }
    const state = stream.current
    state.pending = true
    if (state.busy) return
    state.busy = true

    void (async () => {
      try {
        while (state.pending && currentSessionGeneration() === state.generation) {
          state.pending = false
          let refresh = force || !state.cursor
          for (let page = 0; page < 20; page++) {
            const params = new URLSearchParams({ limit: '50' })
            if (state.cursor) params.set('after', state.cursor)
            const batch = await api<SyncPage>('/sync?' + params.toString())
            if (currentSessionGeneration() !== state.generation) return
            if (batch.reset) {
              resetRoomProjection()
              await Promise.all(keys.map((key) => queryClient.cancelQueries({ queryKey: [key] })))
              if (currentSessionGeneration() !== state.generation) return
              await Promise.all(keys.map((key) => queryClient.resetQueries({ queryKey: [key] })))
              if (currentSessionGeneration() !== state.generation) return
            } else refresh ||= batch.events.length > 0
            const previous = state.cursor
            state.cursor = batch.cursor ?? ''
            if (!batch.hasMore || state.cursor === previous) break
            if (page === 19) state.pending = true
          }
          if (refresh) await Promise.all(keys.map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
        }
      } catch {
        if (currentSessionGeneration() === state.generation) {
          await Promise.all(keys.map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
        }
      } finally {
        state.busy = false
      }
    })()
  }, [viewerId])
}
