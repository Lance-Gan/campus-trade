import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { amountToMinor, api, ApiError, currentSessionGeneration, explain } from './api'
import { australianTime, pickupInput } from './catalogue'
import { Icon, Modal, Status } from './ui'
import { wantPath } from './WantBoardData'
import type { WantOptions, WantRequest, WantRequestInput } from './want-board-wire.generated'

interface FormProps {
  current?: WantRequest
  options: WantOptions
  csrf: string
  onClose: () => void
  onSave: (request: WantRequest) => void
}

export function WantBoardForm({ current, options, csrf, onClose, onSave }: FormProps) {
  const before = current?.criteria
  const retainedCategories = current?.state === 'open'
    ? before!.categoryIds.filter(id => !options.categories.some(category => category.id === id)) : []
  const [campuses, setCampuses] = useState(() => before?.campusIds.filter((id) => options.campuses.some((campus) => campus.id === id)) ?? [])
  const [pickupMode, setPickupMode] = useState<'areas' | 'radius'>(before?.radiusZoneId ? 'radius' : 'areas')
  const [areas, setAreas] = useState(before?.pickupZoneIds ?? [])
  const [centre, setCentre] = useState(before?.radiusZoneId ?? '')
  const [radius, setRadius] = useState(String(before?.radiusKm ?? 5))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(false)
  const receipt = useRef<{ key: string; body: string } | null>(null)
  const visibleZones = options.zones.filter((zone) => !zone.communityId || campuses.includes(zone.communityId))
  const publicZones = options.zones.filter((zone) => !zone.communityId)

  function toggleArea(id: string, checked: boolean) {
    setAreas((items) => checked ? [...items, id] : items.filter((item) => item !== id))
  }

  function toggleCampus(id: string, checked: boolean) {
    setCampuses((items) => checked ? [...items, id] : items.filter((item) => item !== id))
    if (!checked) setAreas((items) => items.filter((item) => !options.zones.some((zone) => zone.id === item && zone.communityId === id)))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (active.current) return
    setError('')
    const form = new FormData(event.currentTarget)
    const field = (name: string) => String(form.get(name) ?? '').trim()
    const values = (name: string) => form.getAll(name).map(String)
    const minimum = amountToMinor(field('minimum'))
    const maximum = amountToMinor(field('maximum'))
    if (minimum === null || maximum === null || maximum < minimum) {
      setError('Enter a valid AUD budget with a maximum at or above the minimum.')
      return
    }
    const deadlineLocal = field('deadline')
    const deadline = deadlineLocal === pickupInput(before?.deadline) ? before?.deadline : australianTime(deadlineLocal)
    if (!deadline) {
      setError('Enter a request deadline in Melbourne time.')
      return
    }
    const publicScope = form.has('public')
    const selectedAreas = pickupMode === 'areas' ? visibleZones.filter((zone) => areas.includes(zone.id)) : []
    const selectedConditions = options.conditions.filter(({ id }) => values('condition').includes(id)).map(({ id }) => id)
    if (values('category').length === 0 && !field('keywords')) { setError('Choose a category or enter keywords.'); return }
    if (selectedConditions.length === 0) { setError('Choose at least one accepted condition.'); return }
    if (!publicScope && !campuses.length) { setError('Choose a listing scope.'); return }
    if (pickupMode === 'areas' && (!selectedAreas.length || (publicScope && selectedAreas.every((zone) => zone.communityId)))) {
      setError(publicScope ? 'Choose at least one public pickup area.' : 'Choose at least one pickup area.')
      return
    }

    const criteria: WantRequestInput = {
      title: field('title'), keywords: field('keywords'), categoryIds: values('category'),
      minPriceMinor: minimum, maxPriceMinor: maximum, conditions: selectedConditions, publicScope,
      campusIds: campuses, pickupZoneIds: selectedAreas.map((zone) => zone.id), deadline,
      radiusZoneId: pickupMode === 'radius' ? field('centre') : null,
      radiusKm: pickupMode === 'radius' ? Number(field('radius')) : null, alertsEnabled: form.has('digest'),
    }
    const body = JSON.stringify(criteria)
    if (receipt.current && receipt.current.body !== body) {
      setError('Retry the original details or close the form and check your requests before making another.')
      return
    }
    if (!current && !receipt.current) receipt.current = { key: crypto.randomUUID(), body }
    const generation = currentSessionGeneration()
    active.current = true
    setPending(true)
    try {
      const saved = await api<WantRequest>(wantPath + '/requests' + (current ? '/' + current.id : ''), {
        method: current ? 'PUT' : 'POST', body: criteria, csrf,
        revision: current?.revision, idempotencyKey: receipt.current?.key,
      })
      if (generation === currentSessionGeneration()) onSave(saved)
    } catch (cause) {
      if (generation !== currentSessionGeneration()) return
      if (cause instanceof ApiError && cause.status < 500) {
        receipt.current = null
        setError(explain(cause))
      } else {
        setError('The save is unconfirmed. Try the same details again or check your requests.')
      }
    } finally {
      active.current = false
      setPending(false)
    }
  }

  return <Modal title={current ? 'Edit request' : 'New request'} onClose={() => { if (!active.current) onClose() }}>
    <form className="want-form" onSubmit={(event) => void submit(event)}>
      <fieldset className="want-form-fields" disabled={pending}>
        <div className="want-form-pair">
          <label>Request title<input name="title" required minLength={4} maxLength={100} defaultValue={before?.title} placeholder="Reading lamp" /></label>
          <label>Keywords<input name="keywords" maxLength={120} defaultValue={before?.keywords} placeholder="Desk lamp or ISBN" /></label>
        </div>
        <fieldset><legend>Categories</legend>
          <div className="want-checks">{options.categories.map((category) => <label key={category.id}>
            <input type="checkbox" name="category" value={category.id} defaultChecked={before?.categoryIds.includes(category.id)} />{category.name}
          </label>)}{retainedCategories.map(id => <label key={id}>
            <input type="checkbox" name="category" value={id} defaultChecked />{id} (retired)
          </label>)}</div>
        </fieldset>
        <div className="want-form-pair">
          <label>Minimum budget (AUD)<input name="minimum" inputMode="decimal" required defaultValue={before ? (before.minPriceMinor / 100).toFixed(2) : '0'} /></label>
          <label>Maximum budget (AUD)<input name="maximum" inputMode="decimal" required defaultValue={before ? (before.maxPriceMinor / 100).toFixed(2) : ''} placeholder="50.00" /></label>
        </div>
        <fieldset><legend>Accepted condition</legend>
          <div className="want-checks">{options.conditions.map((condition) => <label key={condition.id}>
            <input type="checkbox" name="condition" value={condition.id} defaultChecked={before?.conditions.includes(condition.id) ?? ['like-new', 'good'].includes(condition.id)} />{condition.name}
          </label>)}</div>
        </fieldset>
        <fieldset><legend>Listing scopes</legend>
          <div className="want-checks">
            <label><input type="checkbox" name="public" defaultChecked={before?.publicScope ?? true} />Public listings</label>
            {options.campuses.map((campus) => <label key={campus.id}>
              <input type="checkbox" checked={campuses.includes(campus.id)} onChange={(event) => toggleCampus(campus.id, event.target.checked)} />{campus.name}
            </label>)}
          </div>
        </fieldset>
        <fieldset><legend>Pickup</legend>
          <div className="want-checks want-pickup-mode">
            <label><input type="radio" name="pickup-mode" value="areas" checked={pickupMode === 'areas'} onChange={() => setPickupMode('areas')} />Specific areas</label>
            <label><input type="radio" name="pickup-mode" value="radius" checked={pickupMode === 'radius'} onChange={() => setPickupMode('radius')} />Radius from a public area</label>
          </div>
          {pickupMode === 'areas' ? <div className="want-checks" aria-label="Pickup areas">{visibleZones.map((zone) => <label key={zone.id}>
            <input type="checkbox" checked={areas.includes(zone.id)} onChange={(event) => toggleArea(zone.id, event.target.checked)} />{zone.name}
          </label>)}</div> : <div className="want-form-pair">
            <label>Public area<select name="centre" required value={centre} onChange={event => setCentre(event.target.value)}><option value="" disabled>Choose an area</option>{publicZones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}</select></label>
            <label>Radius (km)<input type="number" required min={1} max={30} name="radius" value={radius} onChange={event => setRadius(event.target.value)} /></label>
          </div>}
        </fieldset>
        <div className="want-form-pair want-form-footer-fields">
          <label>Deadline (Melbourne)<input type="datetime-local" name="deadline" required defaultValue={pickupInput(before?.deadline)} /></label>
          <label className="want-consent"><input type="checkbox" name="digest" defaultChecked={before?.alertsEnabled ?? false} /><span>Receive in-app match digests</span></label>
        </div>
      </fieldset>
      {error && <Status tone="danger">{error}</Status>}
      <div className="button-row want-form-actions">
        <button type="submit" className="button primary" disabled={pending}><Icon name={current ? 'check' : 'plus'} />{pending ? 'Saving…' : current ? 'Save changes' : 'Post request'}</button>
        <button type="button" className="button" disabled={pending} onClick={onClose}>Cancel</button>
      </div>
    </form>
  </Modal>
}
