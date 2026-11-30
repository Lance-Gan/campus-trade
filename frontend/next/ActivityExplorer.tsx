import type { OpsBucket } from './operations-wire.generated'
import { Icon } from './ui'

type ActivityMetric = 'published' | 'accepted' | 'completed'
const date = new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const day = (row: OpsBucket) => row.start.slice(0, 10)

export function ActivityExplorer({ rows, metric, label, selected, select, open, updating }: {
  rows: OpsBucket[]; metric: ActivityMetric; label: string; selected: string
  select: (date: string) => void; open: (date: string) => void; updating: boolean
}) {
  if (!rows.length) return null
  const found = rows.findIndex(row => day(row) === selected)
  const index = found < 0 ? rows.length - 1 : found
  const current = rows[index]
  const maximum = Math.max(1, ...rows.map(row => row[metric]))
  const choose = (value: number) => select(day(rows[value]))
  const summary = date.format(new Date(current.start)) + ' UTC · ' + current[metric] + ' ' + label.toLowerCase()
  return <figure className="activity-explorer" aria-label={label + ' by UTC date'}>
    <figcaption><span>{label}</span><output htmlFor="activity-cursor">{summary}</output></figcaption>
    <div className="activity-plot">
      <div className="activity-scale" aria-hidden="true"><span>{maximum}</span><span>0</span></div>
      <div className="activity-bars">
        {rows.map((row, i) => <div key={row.start} className={i === index ? 'plot-slot is-selected' : 'plot-slot'} aria-hidden="true">
          <span style={{ height: (row[metric] / maximum * 100) + '%' }} />
        </div>)}
        <input id="activity-cursor" type="range" min={0} max={Math.max(0, rows.length - 1)} value={index} step="1"
          disabled={rows.length === 1 || updating} aria-label={'Explore daily ' + label.toLowerCase()} aria-valuetext={summary}
          onChange={event => choose(Number(event.target.value))} />
      </div>
    </div>
    <div className="activity-axis" aria-hidden="true"><span>{date.format(new Date(rows[0].start))}</span>
      {rows.length > 1 && <span>{date.format(new Date(rows[rows.length - 1].start))}</span>}</div>
    <div className="activity-selection"><div className="activity-step">
      <button className="icon-button" type="button" aria-label="Previous activity date" disabled={updating || index === 0} onClick={() => choose(index - 1)}><Icon name="previous" /></button>
      <button className="icon-button" type="button" aria-label="Next activity date" disabled={updating || index === rows.length - 1} onClick={() => choose(index + 1)}><Icon name="next" /></button>
    </div><button type="button" className="button" aria-disabled={updating} onClick={() => { if (!updating) open(day(current)) }}>View hourly detail <Icon name="forward" /></button></div>
  </figure>
}
