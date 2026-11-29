import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, currentSessionGeneration, explain, queryClient, useSession } from './api'
import { accessKey } from './catalogue'
import type { MeetingReminderPreference } from './trade-wire.generated'
import { Status } from './ui'

export function MeetingReminder({ tradeId, meetingRevision }: { tradeId: string; meetingRevision: number }) {
  const { data: session } = useSession()
  const [pending, setPending] = useState<boolean | null>(null)
  const [issue, setIssue] = useState('')
  const identity = accessKey(session?.viewer)
  const path = '/trades/' + tradeId + '/meeting-reminder'
  const key = ['trade', identity, tradeId, 'meeting-reminder', meetingRevision]
  const preference = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api<MeetingReminderPreference>(path, { signal }),
    enabled: !!session?.viewer,
  })
  const current = preference.data

  async function update(enabled: boolean) {
    const generation = currentSessionGeneration()
    setPending(enabled)
    setIssue('')
    try {
      await queryClient.cancelQueries({ queryKey: key, exact: true })
      if (generation !== currentSessionGeneration()) return
      const answer = await api<MeetingReminderPreference>(path, {
        method: 'PUT', csrf: session?.csrfToken, body: { meetingRevision, enabled },
      })
      if (generation !== currentSessionGeneration()) return
      await queryClient.cancelQueries({ queryKey: key, exact: true })
      if (generation === currentSessionGeneration()) queryClient.setQueryData(key, answer)
    } catch (error) {
      if (generation !== currentSessionGeneration()) return
      setIssue(explain(error))
      void queryClient.invalidateQueries({ queryKey: ['trade', identity, tradeId] })
    } finally { setPending(null) }
  }

  const show = current?.meetingRevision === meetingRevision && (current.canEnable || current.canDisable)
  if (!show && !issue && !preference.isError) return null
  return <div className="pickup-summary" aria-label="Pickup reminder">
    {show && <label className="check-row">
      <input type="checkbox" checked={pending ?? current.enabled} disabled={pending !== null}
        onChange={(event) => void update(event.target.checked)} />
      Remind me 1 hour before pickup
    </label>}
    {show && current.sent && <p className="subtle">Reminder sent to your Inbox.</p>}
    {issue && <Status tone="danger">{issue}</Status>}
    {!issue && preference.isError && <Status tone="danger">Could not load your pickup reminder.</Status>}
  </div>
}
