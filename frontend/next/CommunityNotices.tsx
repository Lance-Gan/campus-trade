import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, dateTime, useSession } from './api'
import { accessKey } from './catalogue'
import { Icon } from './ui'
import type { PublishedNotice } from './ops-controls-wire.generated'
import './CommunityNotices.css'

type DiscoveryAudience = { scope: 'explore' | 'nearby' | 'campus'; communityId?: string | null }

export function CommunityNotices({ scope, communityId }: DiscoveryAudience) {
  const session = useSession().data
  const campus = scope === 'campus'
  const membership = campus ? session?.viewer?.memberships.find(m => m.communityId === communityId && m.kind === 'campus') : undefined
  const expiry = membership?.expiresAt ? Date.parse(membership.expiresAt) : 0
  const [expiredAt, setExpiredAt] = useState(0)
  useEffect(() => {
    if (!expiry) return
    let timer: ReturnType<typeof setTimeout>
    function check() {
      const remaining = expiry - Date.now()
      if (remaining <= 0) setExpiredAt(expiry)
      else timer = setTimeout(check, Math.min(remaining + 1, 2_000_000_000))
    }
    timer = setTimeout(check, 0)
    return () => clearTimeout(timer)
  }, [expiry])
  const allowed = !!session && !session.revalidating && (!campus || (!!expiry && expiry !== expiredAt && membership?.status === 'active'))
  const params = new URLSearchParams({ scope: campus ? 'campus' : 'public' })
  if (campus && communityId) params.set('communityId', communityId)
  const result = useQuery({ queryKey: ['community-notices', accessKey(session?.viewer), params.toString()],
    queryFn: ({ signal }) => api<PublishedNotice[]>('/community/notices?' + params, { signal }),
    enabled: allowed, gcTime: 0, refetchInterval: 15_000 })
  if (!allowed || !result.isSuccess || !result.data.length) return null
  const [first, ...others] = result.data
  return <aside className="community-notices" aria-label="Community notices"><details>
    <summary><Icon name="notification" /><strong>{first.title}</strong><span>{others.length ? 'Read notices' : 'Read notice'}</span></summary>
    <div className="community-notices-body"><p>{first.body}</p><time dateTime={first.publishedAt}>{dateTime(first.publishedAt)}</time>
      {others.map(item => <article key={item.id}><h3>{item.title}</h3><p>{item.body}</p>
        <time dateTime={item.publishedAt}>{dateTime(item.publishedAt)}</time></article>)}</div>
  </details></aside>
}
