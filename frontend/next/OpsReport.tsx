import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ApiError, api, currentSessionGeneration, explain, queryClient } from './api'
import { Status } from './ui'
import { ActivityExplorer } from './ActivityExplorer'
import type { OpsBucket, OpsExportRequest, OpsReport as Report } from './operations-wire.generated'

const path = '/ops/center/'
const count = (value: number) => value.toLocaleString('en-AU')
const dayKey = (iso: string) => iso.slice(0, 10)
const keys = ['published', 'accepted', 'completed'] as const
const labels = { published: 'Published listings', accepted: 'Reservations accepted', completed: 'Trades completed' }
type Metric = typeof keys[number]

export function OpsReport({ scope, identity, csrf, canExport }: { scope: string; identity: string; csrf: string; canExport: boolean }) {
  const [period, setPeriod] = useState({ from: '', through: '' })
  const [draft, setDraft] = useState<{from?:string;through?:string}>({})
  const [day, setDay] = useState('')
  const [chartDate, setChartDate] = useState('')
  const [selectedCutoff, setSelectedCutoff] = useState('')
  const [metric, setMetric] = useState<Metric>('completed')
  const [purpose, setPurpose] = useState<OpsExportRequest['purpose']>('RECONCILIATION')
  const [feedback, setFeedback] = useState('')
  const [failure, setFailure] = useState('')
  const [dateError, setDateError] = useState('')
  const [saving, setSaving] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const selectionRequest = useRef(0)
  useEffect(() => () => { pending.current?.abort(); selectionRequest.current++ }, [identity, scope])
  const params = new URLSearchParams({scope})
  if (period.from) params.set('from',period.from)
  if (period.through) params.set('through',period.through)
  if (day) { params.set('day',day); params.set('cutoff',selectedCutoff) }
  const query = useQuery({queryKey:['ops-report',identity,params.toString()], queryFn:({signal}) => api<Report>(path+'report?'+params,{signal}), gcTime:0, placeholderData:previous=>previous, refetchInterval:10000})
  const report = query.isSuccess ? query.data : undefined

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    selectionRequest.current++
    const fields=new FormData(event.currentTarget)
    setDay(''); setChartDate(''); setDateError(''); setFeedback(''); setFailure('')
    setPeriod({from:String(fields.get('from')),through:String(fields.get('through'))})
  }
  async function download() {
    if (!report || saving || query.isPlaceholderData || !canExport) return
    setFeedback(''); setFailure(''); setSaving(true)
    const control = new AbortController()
    pending.current = control
    const generation=currentSessionGeneration()
    try {
      const body:OpsExportRequest = {scope,...report.period,purpose,snapshotDigest:report.snapshotDigest}
      const reply=await fetch('/api/v2'+path+'export',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},
        body:JSON.stringify(body),credentials:'same-origin',cache:'no-store',signal:control.signal})
      if (reply.status === 409) {
        await query.refetch()
        throw new ApiError(409,'Activity changed. Review the refreshed totals before downloading.')
      }
      if (!reply.ok) throw new ApiError(reply.status,reply.status===404?'Export access is unavailable.':'The export could not be prepared.')
      const blob=await reply.blob()
      if (control.signal.aborted || generation!==currentSessionGeneration()) return
      const url=URL.createObjectURL(blob)
      const link=document.createElement('a')
      link.href=url; link.download='campustrade-daily-activity.csv'; link.click()
      window.setTimeout(() => URL.revokeObjectURL(url),1000)
      setFeedback('CSV downloaded. Audit receipt '+reply.headers.get('X-Export-Receipt')+'.')
      void queryClient.invalidateQueries({queryKey:['ops-audit',identity,scope]})
    } catch (cause) {
      if (!control.signal.aborted && generation===currentSessionGeneration()) setFailure(explain(cause))
    } finally { if (!control.signal.aborted) setSaving(false) }
  }
  async function openDay(date: string) {
    if (!report) return
    const request = ++selectionRequest.current
    const generation = currentSessionGeneration()
    // The date table retains focus while a newly applied period is loading.
    // Resolve a rapid next selection against its own authoritative period.
    const fresh = query.isPlaceholderData ? await query.refetch({cancelRefetch: false}) : null
    if (request !== selectionRequest.current || generation !== currentSessionGeneration()) return
    const snapshot = fresh ? (fresh.isSuccess ? fresh.data : undefined) : report
    if (!snapshot) return
    if (!snapshot.days.some(row => dayKey(row.start) === date)) {
      setDateError('That date is outside the updated report period. Choose a date from the table.')
      return
    }
    setDateError('')
    setSelectedCutoff(snapshot.period.cutoff)
    setChartDate(date)
    setDay(date)
  }
  return <section className="ops-panel">
    <header className="ops-section-head"><div><h2>Marketplace activity</h2><p>Distinct listings and native trades, grouped by UTC event date.</p></div></header>
    <form className="ops-date-form" onSubmit={apply}>
      <label>From (UTC)<input type="date" name="from" required value={draft.from??report?.period.from??''} onChange={e=>setDraft({...draft,from:e.target.value})}/></label>
      <label>Through (UTC)<input type="date" name="through" required value={draft.through??report?.period.through??''} onChange={e=>setDraft({...draft,through:e.target.value})}/></label>
      <button className="button" type="submit">Apply dates</button>
    </form>
    {query.isError && <><Status tone="danger">{explain(query.error)}</Status><button className="button" onClick={() => void query.refetch()}>Retry report</button></>}
    {query.isPending && <Status>Loading marketplace activity</Status>}
    {query.isPlaceholderData && <Status>Updating activity</Status>}
    {dateError && <Status tone="warning">{dateError}</Status>}
    {report && <>
      <div className="ops-metrics">{keys.map(key=><button key={key} type="button" aria-pressed={metric===key} onClick={()=>setMetric(key)}>
        <span>{labels[key]}</span><strong>{count(report.days.reduce((sum,row)=>sum+row[key],0))}</strong></button>)}</div>
      <ActivityExplorer rows={report.days} metric={metric}
        label={labels[metric]} selected={chartDate} select={setChartDate} open={openDay} updating={query.isPlaceholderData}/>
      <p className="subtle">Observed through {report.period.cutoff.replace('T',' ').slice(0,19)} UTC. A listing published more than once contributes on its first publication date in this range.</p>
      <ActivityTable rows={report.days} select={openDay} selected={day}/>
      {day && !query.isPlaceholderData && <section className="ops-hourly"><h3>Hourly activity for {day} (UTC)</h3><ActivityTable rows={report.hours}/></section>}
      {canExport && <div className="ops-export"><div><h3>Export daily activity</h3><p>The CSV contains the daily totals for this scope and an audit receipt.</p></div>
        <label>Export purpose<select value={purpose} onChange={e=>setPurpose(e.target.value as OpsExportRequest['purpose'])}>
          <option value="RECONCILIATION">Reconciliation</option><option value="SERVICE_REVIEW">Service review</option></select></label>
        <button type="button" className="button primary" disabled={saving||query.isPlaceholderData} onClick={()=>void download()}>{saving?'Preparing CSV…':'Download CSV'}</button>
        {feedback && <Status tone="success">{feedback}</Status>}{failure && <Status tone="danger">{failure}</Status>}</div>}
    </>}
  </section>
}

function ActivityTable({rows,select,selected}: {rows:OpsBucket[];select?:(day:string)=>void;selected?:string}) {
  return <div className="ops-table-scroll" role="region" aria-label={select?'Daily activity table area':'Hourly activity table area'} tabIndex={0}><table className="ops-table"><caption className="sr-only">{select?'Daily activity':'Hourly activity'}</caption><thead><tr>
    <th scope="col">{select?'Date (UTC)':'Hour (UTC)'}</th>{keys.map(key=><th scope="col" key={key}>{labels[key]}</th>)}</tr></thead><tbody>
    {rows.map(row=><tr key={row.start}><th scope="row">{select?<button className="ops-text-button" aria-pressed={selected===dayKey(row.start)} onClick={()=>select(dayKey(row.start))}>{dayKey(row.start)}</button>:row.start.slice(11,16)}</th>
      {keys.map(key=><td key={key}>{count(row[key])}</td>)}</tr>)}</tbody></table></div>
}
