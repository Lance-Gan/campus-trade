import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { amountToMinor, api, ApiError, currentSessionGeneration, dateTime, explain, fallbackError, price, queryClient, useSession } from './api'
import { accessKey, australianTimes, getOptions, optionsKey, pickupInput, titleCase } from './catalogue'
import type { CatalogOptions, Listing } from './catalogue'
import { Icon, Modal, PageIntro, Photo, SignInLink, Status } from './ui'
import { BundleEditor, BundleManifest } from './listing-bundles'

import { readDraftScratch, retainDraftScratch } from './draft-memory'
import type { FormFields, PendingUpload } from './draft-memory'

function formOf(listing: Listing): FormFields {
  const localPickup = pickupInput(listing.availableUntil)
  const savedPickup = listing.availableUntil ? Date.parse(listing.availableUntil) : null
  const occurrence = savedPickup === null ? '' : australianTimes(localPickup)
    .find((option) => Date.parse(option) === Math.floor(savedPickup / 60_000) * 60_000) ?? ''
  const kind = listing.representation?.kind ?? 'single'
  const items = (listing.representation?.items ?? []).filter((item) => kind === 'bundle' || item.itemId !== listing.id)
    .map(({ itemId, photoId, defects }) => ({ itemId, photoId, defects }))
  return {
    title: listing.title ?? '', description: listing.description ?? '', condition: listing.condition ?? '', defects: listing.defects ?? '',
    price: Number.isFinite(listing.priceMinor) ? (listing.priceMinor / 100).toFixed(2) : '',
    categoryId: listing.categoryId ?? '', scope: listing.scope ?? 'public', communityId: listing.communityId ?? '',
    pickupZoneId: listing.pickupZoneId ?? '', availableUntil: localPickup, pickupOccurrence: occurrence,
    pickupPreference: listing.pickupPreference ?? 'flexible', attributes: listing.attributes ?? {},
    representation: { kind, items },
  }
}

function pickupDeadline(availableUntil: string, pickupOccurrence: string, listing: Listing) {
  const times = australianTimes(availableUntil)
  const instant = times.length === 1 ? times[0] : times.find((option) => option === pickupOccurrence)
  const current = listing.availableUntil
  if (instant && current && Date.parse(instant) === Math.floor(Date.parse(current) / 60_000) * 60_000) return current
  return instant ?? null
}

function patchFor(form: FormFields, listing: Listing) {
  const { price: amount, pickupOccurrence, ...details } = form
  const cents = amountToMinor(amount)
  return {
    ...details,
    categoryId: details.categoryId || null,
    communityId: details.scope === 'campus' ? details.communityId || null : null,
    pickupZoneId: details.pickupZoneId || null,
    availableUntil: pickupDeadline(details.availableUntil, pickupOccurrence, listing),
    ...(cents !== null ? { priceMinor: cents } : amount.trim() === '' ? { priceMinor: null } : {}),
  }
}

export function Studio() {
  const session = useSession()
  const viewer = session.data?.viewer
  const navigate = useNavigate()
  const identity = accessKey(viewer)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const createKey = useRef<string | null>(null)
  const drafts = useQuery({
    queryKey: ['studio', identity],
    queryFn: ({ signal }) => api<{ items: Listing[] }>('/studio/listings', { signal }),
    enabled: !!viewer,
  })
  if (session.isPending) return <Status>Loading account</Status>
  if (!viewer) return <section className="empty-panel narrow"><h1>Listing Studio</h1><p>Sign in to create and manage your listings.</p><SignInLink destination="/studio" /></section>
  return <>
    <PageIntro title="Listing Studio" description="Create a private draft and submit it for review when it is ready.">
      <button className="button primary" disabled={working} onClick={async () => {
        setWorking(true)
        setError('')
        try {
          createKey.current ??= crypto.randomUUID()
          const created = await api<Listing>('/studio/listings', { method: 'POST', csrf: session.data?.csrfToken, body: {}, idempotencyKey: createKey.current })
          await queryClient.invalidateQueries({ queryKey: ['studio'] })
          navigate('/studio/' + created.id)
        } catch (failure) { setError(explain(failure)) } finally { setWorking(false) }
      }}><Icon name="plus" />{working ? 'Creating draft…' : 'Create listing'}</button>
    </PageIntro>
    {error && <Status tone="danger">{error}</Status>}
    {drafts.isError && <Status tone="danger">{explain(drafts.error)}</Status>}
    {drafts.isPending && <Status>Loading your listings</Status>}
    {drafts.isSuccess && !drafts.data.items.length && <div className="empty-panel"><Icon name="items" size="medium" /><h2>No listings yet</h2><p>Start with an item you can exchange at a public pickup area.</p></div>}
    <ul className="offers-list">{drafts.data?.items.map((listing) => <li className="panel studio-record" key={listing.id}>
      <div className="record-image"><Photo alt="" src={listing.photos[0]?.thumbnailUrl ?? listing.photos[0]?.url} /></div>
      <div><span className="label-pill">{listing.reserved ? 'Reserved' : listing.sold ? 'Sold' : listing.availability === 'off_shelf' ? 'Hidden' : titleCase(listing.editorial)}</span><h2><Link to={'/studio/' + listing.id}>{listing.title || 'Untitled draft'}</Link></h2>
        {listing.reviewReason && <p>{listing.reviewReason}</p>}
        <p className="subtle">Updated {dateTime(listing.updatedAt)}</p>
      </div>
    </li>)}</ul>
  </>
}

export function EditStudio() {
  const { id = '' } = useParams()
  const session = useSession()
  const viewer = session.data?.viewer
  const identity = accessKey(viewer)
  const data = useQuery({
    queryKey: ['studio-listing', identity, id],
    queryFn: ({ signal }) => api<Listing>('/studio/listings/' + encodeURIComponent(id), { signal }),
    enabled: !!viewer,
    refetchInterval: 5000,
  })
  const options = useQuery({ queryKey: optionsKey(identity, false), queryFn: ({ signal }) => getOptions(false, signal), enabled: !!viewer })
  if (session.isPending || (viewer && data.isPending)) return <Status>Loading draft</Status>
  if (!viewer) return <section className="empty-panel narrow"><h1>Listing Studio</h1><SignInLink destination={'/studio/' + id} /></section>
  if (data.isError || !data.data) return <section className="empty-panel"><h1>Listing draft unavailable</h1><Status tone="danger">{explain(data.error)}</Status><Link className="button" to="/studio">Back to Listing Studio</Link></section>
  return <StudioEditor key={identity + id} identity={identity} original={data.data} options={options.data} optionError={options.isError} />
}

const steps = ['Photos', 'Item details', 'Pickup', 'Review']

function StudioEditor({ identity, original, options, optionError }: { identity: string; original: Listing; options?: CatalogOptions; optionError: boolean }) {
  const { data: session } = useSession()
  const [initial] = useState(() => readDraftScratch(identity, original.id))
  const [listing, setListing] = useState(original)
  const [form, setForm] = useState(() => initial?.fields ?? formOf(original))
  const [savedForm, setSavedForm] = useState(() => formOf(original))
  const [step, setStep] = useState(initial?.step ?? 0)
  const [working, setWorking] = useState('')
  const [saveState, setSaveState] = useState(() => initial?.fields && JSON.stringify(initial.fields) !== JSON.stringify(formOf(original)) ? 'Draft changes restored' : 'Draft saved')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [conflict, setConflict] = useState(() => !!initial?.fields && initial.baseRevision !== original.revision && JSON.stringify(initial.fields) !== JSON.stringify(formOf(original)))
  const [upload, setUpload] = useState<PendingUpload | null>(initial?.upload ?? null)
  const [selectedFile, setSelectedFile] = useState<File | null>(initial?.selectedFile ?? null)
  const [progress, setProgress] = useState<number | null>(null)
  const [crop, setCrop] = useState<{ file: File; url: string } | null>(null)
  const [confirmHide, setConfirmHide] = useState(false)
  const live = useRef({ listing: original, form: initial?.fields ?? formOf(original), saved: formOf(original),
    step: initial?.step ?? 0, upload: initial?.upload ?? null, selectedFile: initial?.selectedFile ?? null })
  const mutationGeneration = useRef(-1)
  const locked = useRef(false)
  const stepHead = useRef<HTMLHeadingElement>(null)
  const formDirty = JSON.stringify(savedForm) !== JSON.stringify(form)
  const pickupTimes = australianTimes(form.availableUntil)
  const editable = listing.allowedActions.includes('edit') && listing.editorial !== 'pending'
  const canHide = listing.allowedActions.includes('hide')
  const canRelist = listing.allowedActions.includes('relist')
  const campus = (session?.viewer?.memberships ?? []).filter((member) => member.kind.toLowerCase() === 'campus' && member.status?.toLowerCase() === 'active')
  const audienceLocked = listing.photos.length > 0
  const audience = <div className="form-stack">
    <label>Listing audience<select disabled={audienceLocked} value={form.scope} onChange={(event) => change({ scope: event.target.value === 'campus' ? 'campus' : 'public', communityId: '', pickupZoneId: '' })}>
      <option value="public">Public marketplace</option>{(campus.length > 0 || form.scope === 'campus') && <option value="campus">Campus members only</option>}
    </select></label>
    {form.scope === 'campus' && <label>Campus<select disabled={audienceLocked} required value={form.communityId} onChange={(event) => change({ communityId: event.target.value, pickupZoneId: '' })}>
      <option value="">Choose an eligible campus</option>{campus.map((entry) => <option key={entry.communityId} value={entry.communityId}>{entry.name}</option>)}
    </select></label>}
    {audienceLocked && <p className="subtle">Photos are bound to the selected audience. Remove all photos before changing the audience, then upload them again.</p>}
  </div>
  const category = options?.categories.find((entry) => entry.id === form.categoryId)
  const zones = options?.zones.filter((zone) => form.scope === 'public' ? !zone.communityId : !zone.communityId || zone.communityId === form.communityId) ?? []

  function remember() {
    const current = live.current
    retainDraftScratch(identity, current.listing.id, {
      baseRevision: current.listing.revision,
      fields: JSON.stringify(current.form) === JSON.stringify(current.saved) ? undefined : current.form,
      step: current.step,
      upload: current.upload,
      selectedFile: current.selectedFile,
    })
  }

  function change(next: Partial<FormFields>) {
    const target = { ...live.current.form, ...next }
    live.current.form = target
    remember()
    setForm(target)
    setError('')
    setSuccess('')
    setSaveState(JSON.stringify(target) === JSON.stringify(live.current.saved) ? 'Draft saved' : 'Draft changes pending')
  }

  function receive(next: Listing) {
    if (mutationGeneration.current !== currentSessionGeneration()) throw new Error('Session changed')
    live.current.listing = next
    setListing(next)
    queryClient.setQueryData<Listing>(['studio-listing', identity, next.id], next)
    void queryClient.invalidateQueries({ queryKey: ['studio', identity] })
  }

  async function save() {
    const { saved, form: fields, listing: current } = live.current
    if (JSON.stringify(saved) === JSON.stringify(fields)) return current
    if (fields.availableUntil && !pickupDeadline(fields.availableUntil, fields.pickupOccurrence, current)) {
      throw new Error('Choose a valid Melbourne pickup deadline before saving.')
    }
    setSaveState('Saving draft…')
    try {
      const entry = await api<Listing>('/studio/listings/' + current.id, {
        method: 'PATCH', revision: current.revision, body: patchFor(fields, current), csrf: session?.csrfToken,
      })
      receive(entry)
      live.current.saved = fields
      remember()
      setSavedForm(fields)
      setSaveState('Draft saved')
      return entry
    } catch (failure) {
      if (mutationGeneration.current === currentSessionGeneration()) setSaveState('Draft could not be saved')
      throw failure
    }
  }

  async function run(label: string, action: () => Promise<void>) {
    if (locked.current || conflict) return
    locked.current = true
    mutationGeneration.current = currentSessionGeneration()
    setWorking(label)
    setError('')
    try { await action() }
    catch (failure) {
      if (mutationGeneration.current !== currentSessionGeneration()) return
      if (failure instanceof ApiError && failure.status === 412) setConflict(true)
      setError(explain(failure))
    } finally {
      locked.current = false
      setWorking('')
    }
  }

  useEffect(() => {
    if (!editable || !formDirty || working || conflict || error) return
    const handle = window.setTimeout(() => void run('save', async () => { await save() }), 650)
    return () => window.clearTimeout(handle)
  })

  function go(next: number) {
    live.current.step = next
    remember()
    setStep(next)
    requestAnimationFrame(() => stepHead.current?.focus())
  }

  async function uploadFile(item: PendingUpload) {
    await run('upload', async () => {
      const current = await save()
      item.revision ??= current.revision
      try {
        const next = await sendPhoto(current.id, item.file, item.revision, session?.csrfToken, item.key, setProgress)
        receive(next)
        live.current.upload = null
        remember()
        setProgress(null)
        setUpload(null)
        setSuccess('Photo uploaded.')
      } catch (failure) {
        if (mutationGeneration.current === currentSessionGeneration() && failure instanceof ApiError &&
          ([400, 413, 415, 422].includes(failure.status) || (failure.status === 409 && failure.message.includes('attempt ended')))) {
          item.key = crypto.randomUUID()
          item.revision = undefined
          remember()
        }
        throw failure
      }
    })
  }

  function choosePhoto(file?: File) {
    if (!file) return
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 8 * 1024 * 1024) {
      setError('Choose a JPEG, PNG or WebP photo of 8 MB or smaller.')
      return
    }
    live.current.selectedFile = file
    setSelectedFile(file)
    remember()
    setCrop({ file, url: URL.createObjectURL(file) })
  }

  function confirmUpload(file: File) {
    setCrop(null)
    setSelectedFile(null)
    const item = { file, key: crypto.randomUUID() }
    live.current.selectedFile = null
    live.current.upload = item
    remember()
    setUpload(item)
    setProgress(0)
    void uploadFile(item)
  }

  function move(index: number, direction: -1 | 1) {
    const photoIds = listing.photos.map(({ id }) => id)
    const target = index + direction
    if (target < 0 || target >= photoIds.length) return
    ;[photoIds[target], photoIds[index]] = [photoIds[index], photoIds[target]]
    void run('order', async () => {
      const current = await save()
      receive(await api<Listing>('/studio/listings/' + current.id + '/photos', {
        method: 'PUT', body: { photoIds }, revision: current.revision, csrf: session?.csrfToken,
      }))
    })
  }

  async function command(name: 'submit' | 'hide' | 'relist') {
    await run(name, async () => {
      const current = await save()
      receive(await api<Listing>('/studio/listings/' + current.id + '/' + name, { method: 'POST', revision: current.revision, csrf: session?.csrfToken, body: {} }))
      setConfirmHide(false)
      setSuccess(name === 'submit' ? 'Listing submitted for review. It remains private while the review is pending.' : name === 'hide' ? 'Listing hidden from discovery.' : 'Listing is open for discovery.')
      void queryClient.invalidateQueries({ queryKey: ['listings'] })
    })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const cents = amountToMinor(form.price)
    if (form.title.trim().length < 4 || !form.description.trim() || !form.defects.trim() || !form.condition || !form.categoryId || cents === null) {
      setError('Complete item details with a price, condition and defect disclosure.')
      go(1)
    } else if (form.representation.kind === 'bundle' && (form.representation.items.length < 2 ||
      form.representation.items.some((item) => !item.photoId || !item.defects?.trim()))) {
      setError('Include at least two items, with a photo and defect disclosure for each.')
      go(1)
    } else if (!listing.photos.length) {
      setError('Upload at least one photo.')
      go(0)
    } else if (!form.pickupZoneId || (form.scope === 'campus' && !form.communityId) ||
      (form.availableUntil && !pickupDeadline(form.availableUntil, form.pickupOccurrence, listing))) {
      setError('Choose a pickup area and eligible audience. Times must exist in Melbourne local time.')
      go(2)
    } else void command('submit')
  }

  return <>
    <Link className="back-link" to="/studio"><Icon name="back" />Listing Studio</Link>
    <PageIntro title={listing.title || 'New listing'} description="Describe what the buyer will collect and where they can pick it up.">
      <span className="label-pill">{titleCase(listing.editorial)}</span>
    </PageIntro>
    {listing.reviewReason && <Status tone="warning">{listing.reviewReason}</Status>}
    {success && <Status tone="success">{success}</Status>}
    {conflict && <div className="panel form-stack"><Status tone="warning">Another session changed this draft. Your unsaved values remain below.</Status><div className="button-row">
      <button className="button" onClick={async () => {
        try {
          mutationGeneration.current = currentSessionGeneration()
          const next = await api<Listing>('/studio/listings/' + listing.id)
          const latest = formOf(next)
          live.current.form = latest
          live.current.saved = latest
          setForm(latest)
          setSavedForm(latest)
          receive(next)
          live.current.upload = null
          live.current.selectedFile = null
          remember()
          setSelectedFile(null)
          setUpload(null)
          setProgress(null)
          setError('')
          setConflict(false)
          setSaveState('Latest draft loaded')
        } catch (failure) { setError(explain(failure)) }
      }}>Reload latest draft</button>
    </div></div>}
    <div className="studio-grid">
      <div>
        {editable ? <>
          <nav className="studio-steps" aria-label="Listing steps">{steps.map((label, index) => <button key={label} type="button" aria-current={step === index ? 'step' : undefined} onClick={() => go(index)}>{label}</button>)}</nav>
          <div className="panel studio-form">
            <h2 ref={stepHead} tabIndex={-1}>{steps[step]}</h2>
            {optionError && <Status tone="danger">Listing options could not be loaded. Reload this page to retry.</Status>}
            {error && <Status tone="danger">{error}</Status>}
            {step === 0 && <section className="form-stack">
              <p>Add one to eight photos. Photo 1 appears in search results.</p>
              {audience}
              <label className="upload-field">
                <Icon name="photo" size="medium" />
                <span>Choose a listing photo</span>
                <small>JPEG, PNG or WebP</small>
                <input aria-label="Choose a listing photo" type="file" accept="image/jpeg,image/png,image/webp" disabled={!!working || !!upload || listing.photos.length >= 8 || (form.scope === 'campus' && !form.communityId)} onChange={(event) => {
                  choosePhoto(event.target.files?.[0])
                  event.target.value = ''
                }} />
              </label>
              {selectedFile && !crop && <div className="button-row">
                <button className="button" type="button" onClick={() => choosePhoto(selectedFile)}>Review selected photo</button>
              </div>}
              {upload && <div className="form-stack"><p role="status">{working === 'upload' ? progress === 100 ? 'Processing photo…' : 'Uploading ' + (progress ?? 0) + '%' : 'Upload could not be confirmed'}</p>
                {working === 'upload' && <progress aria-label="Photo upload progress" value={progress ?? 0} max={100} />}
                {working !== 'upload' && <div className="button-row"><button className="button" disabled={conflict} type="button" onClick={() => void uploadFile(upload)}>Retry upload</button><button className="button" type="button" onClick={() => { live.current.upload = null; remember(); setUpload(null); setProgress(null); setError('') }}>Dismiss upload</button></div>}
              </div>}
              <ol className="photo-order">
                {listing.photos.map((photo, index) => <li key={photo.id}>
                  <div className="record-image"><Photo src={photo.thumbnailUrl ?? photo.url} alt={'Listing photo ' + (index + 1)} /></div>
                  <div><strong>Photo {index + 1}{index === 0 && ' · Cover'}</strong><div className="button-row">
                    <button className="button" type="button" aria-label={'Move photo ' + (index + 1) + ' earlier'} onClick={() => move(index, -1)} disabled={index === 0 || !!working || conflict}>Move earlier</button>
                    <button className="button" type="button" aria-label={'Move photo ' + (index + 1) + ' later'} onClick={() => move(index, 1)} disabled={index === listing.photos.length - 1 || !!working || conflict}>Move later</button>
                    <button className="button" type="button" aria-label={'Remove photo ' + (index + 1)} disabled={!!working || conflict} onClick={() => void run('remove', async () => {
                      const current = await save()
                      receive(await api<Listing>('/studio/listings/' + current.id + '/photos/' + photo.id, { method: 'DELETE', revision: current.revision, csrf: session?.csrfToken }))
                      const clearPhoto = (fields: FormFields): FormFields => ({
                        ...fields,
                        representation: {
                          ...fields.representation,
                          items: fields.representation.items.map((item) => item.photoId === photo.id ? { ...item, photoId: null } : item),
                        },
                      })
                      live.current.form = clearPhoto(live.current.form)
                      live.current.saved = clearPhoto(live.current.saved)
                      setForm(live.current.form)
                      setSavedForm(live.current.saved)
                      remember()
                    })}>Remove</button>
                  </div></div>
                </li>)}
              </ol>
            </section>}
            {step === 1 && <section className="form-stack">
              <label>Item title<input required maxLength={120} value={form.title} onChange={(event) => change({ title: event.target.value })} /></label>
              <label>Description<textarea required maxLength={4000} rows={4} value={form.description} onChange={(event) => change({ description: event.target.value })} /></label>
              <div className="field-pair">
                <label>Category<select required value={form.categoryId} onChange={(event) => change({ categoryId: event.target.value, attributes: {} })}><option value="">Choose a category</option>
                  {form.categoryId && options && !options.categories.some(entry => entry.id === form.categoryId) &&
                    <option value={form.categoryId} disabled>{form.categoryId} (retired)</option>}
                  {options?.categories.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
                <label>Condition<select required value={form.condition} onChange={(event) => change({ condition: event.target.value })}><option value="">Choose a condition</option>{options?.conditions.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
              </div>
              <label>Reported defects<textarea required maxLength={1500} rows={3} value={form.defects} onChange={(event) => change({ defects: event.target.value })} aria-describedby="disclosure" /></label>
              <p id="disclosure" className="subtle">Describe wear, damage or missing parts. Enter “None known” if you checked and found none.</p>
              <label>Price (AUD)<input required value={form.price} inputMode="decimal" maxLength={10} onChange={(event) => change({ price: event.target.value })} /></label>
              <BundleEditor identity={identity} listing={listing} value={form.representation} disabled={!!working || conflict}
                change={(representation) => change({ representation })} />
              {category?.attributes.map((entry) => <label key={entry.key}>{entry.label}<input maxLength={120} value={form.attributes[entry.key] ?? ''} onChange={(event) => change({ attributes: { ...form.attributes, [entry.key]: event.target.value } })} /></label>)}
            </section>}
            {step === 2 && <section className="form-stack">
              {audience}
              <label>Public pickup area<select required value={form.pickupZoneId} onChange={(event) => change({ pickupZoneId: event.target.value })}><option value="">Choose a pickup area</option>{zones.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
              <label>Pickup preference<select value={form.pickupPreference} onChange={(event) => change({ pickupPreference: event.target.value })}><option value="flexible">Flexible</option><option value="weekday">Weekdays</option><option value="weekend">Weekends</option></select></label>
              <label>Pickup deadline (Melbourne time)<input type="datetime-local" value={form.availableUntil}
                onChange={(event) => change({ availableUntil: event.target.value, pickupOccurrence: '' })} /></label>
              {pickupTimes.length > 1 && <label>Pickup deadline time zone<select value={form.pickupOccurrence}
                onChange={(event) => change({ pickupOccurrence: event.target.value })}>
                <option value="">Choose which local time</option>
                {pickupTimes.map((option) => <option key={option} value={option}>{dateTime(option)}</option>)}
              </select></label>}
              <p className="subtle">Use a public pickup area. Keep private addresses and personal contact details out of the listing.</p>
            </section>}
            {step === 3 && <form className="form-stack" onSubmit={submit}>
              <dl className="detail-attributes"><div><dt>Item</dt><dd>{form.title || 'Title required'}</dd></div><div><dt>Reported defects</dt><dd>{form.defects || 'Disclosure required'}</dd></div><div><dt>Photo count</dt><dd>{listing.photos.length}</dd></div><div><dt>Visibility</dt><dd>{form.scope === 'campus' ? campus.find((entry) => entry.communityId === form.communityId)?.name ?? 'Campus required' : 'Public marketplace'}</dd></div></dl>
              <BundleManifest items={listing.bundleItems} photos={listing.photos} />
              {listing.availableUntil && <p>Pickup by <time dateTime={listing.availableUntil}>{dateTime(listing.availableUntil)}</time>.</p>}
              <p>After submission, a moderator checks the photos, condition and pickup details before publication.</p>
              {listing.allowedActions.includes('submit') && <button className="button primary" disabled={!!working || conflict}>{working === 'submit' ? 'Submitting…' : 'Submit for review'}</button>}
              {canHide && <button className="button danger-button" type="button" disabled={!!working} onClick={() => setConfirmHide(true)}>Hide listing</button>}
              {canRelist && <button className="button primary" type="button" disabled={!!working} onClick={() => void command('relist')}>Relist item</button>}
            </form>}
            {step !== 3 && <div className="button-row step-nav">{step > 0 && <button className="button" type="button" onClick={() => go(step - 1)}>Back</button>}<button className="button primary" type="button" onClick={() => go(step + 1)}>Continue</button></div>}
            <div className="draft-status"><span role="status">{saveState}</span>{step === 3 && <button className="button minimal" type="button" onClick={() => go(2)}>Back to Pickup</button>}
              {error && formDirty && !conflict && !upload && <button className="button" type="button" disabled={!!working} onClick={() => void run('save', async () => { await save() })}>Retry save</button>}
            </div>
          </div>
        </> : <section className="panel form-stack"><h2>{titleCase(listing.editorial)} listing</h2><p>{listing.editorial === 'pending' ? 'This listing is waiting for moderator review. You can check the outcome in Listing Studio.' : 'The current listing state controls when edits and review are available.'}</p>
          <BundleManifest items={listing.bundleItems} photos={listing.photos} />
          {error && <Status tone="danger">{error}</Status>}
          {listing.editorial === 'hidden' && <button className="button primary" disabled={!!working} onClick={() => void command('relist')}>Relist for review</button>}
          <Link className="button" to="/studio">See your listings</Link>
        </section>}
      </div>
      <aside className="preview-panel" aria-label="Live listing preview">
        <h2>Listing preview</h2><article className="listing-card">
          <div className="card-image"><Photo src={listing.photos[0]?.thumbnailUrl ?? listing.photos[0]?.url} alt="" />{form.condition && <span className="condition-label">{titleCase(form.condition)}</span>}</div>
          <div className="card-body"><div className="card-title-row"><h3>{form.title || 'Item title'}</h3><strong>{amountToMinor(form.price) === null ? 'Add price' : price(amountToMinor(form.price)!)}</strong></div><p className="card-meta"><Icon name="pin" />{zones.find((entry) => entry.id === form.pickupZoneId)?.name || 'Pickup area'}</p></div>
        </article>
      </aside>
    </div>
    {crop && <CropDialog file={crop.file} objectUrl={crop.url} close={() => { live.current.selectedFile = null; remember(); setSelectedFile(null); setCrop(null) }} complete={confirmUpload} />}
    {confirmHide && <Modal title="Hide listing" onClose={() => setConfirmHide(false)}><div className="form-stack"><p>Hide this listing from discovery until you relist it. Buyers cannot start new offers while it is hidden.</p><div className="button-row"><button className="button" type="button" onClick={() => setConfirmHide(false)}>Cancel</button><button className="button danger-button" type="button" disabled={!!working} onClick={() => void command('hide')}>Confirm hide</button></div></div></Modal>}
  </>
}

function sendPhoto(id: string, file: File, revision: number, csrf: string | undefined, key: string, progress: (value: number) => void) {
  return new Promise<Listing>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/v2/studio/listings/' + id + '/photos')
    xhr.setRequestHeader('Accept', 'application/json')
    xhr.setRequestHeader('If-Match', '"' + revision + '"')
    xhr.setRequestHeader('Idempotency-Key', key)
    if (csrf) xhr.setRequestHeader('X-CSRF-Token', csrf)
    xhr.responseType = 'json'
    xhr.timeout = 45_000
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) progress(Math.round(event.loaded / event.total * 100)) }
    xhr.onerror = () => reject(new Error('Upload interrupted'))
    xhr.ontimeout = xhr.onerror
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300 && xhr.response) resolve(xhr.response as Listing)
      else {
        const detail = xhr.response?.detail || xhr.response?.message
        const fallback = xhr.status === 422 ? 'This file could not be processed as a JPEG, PNG or WebP photo.' : fallbackError(xhr.status)
        reject(new ApiError(xhr.status, typeof detail === 'string' && detail.length < 280 ? detail : fallback))
      }
    }
    const form = new FormData()
    form.append('file', file)
    xhr.send(form)
  })
}

function CropDialog({ file, objectUrl, close, complete }: { file: File; objectUrl: string; close: () => void; complete: (file: File) => void }) {
  const [zoom, setZoom] = useState(1)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const source = useRef<HTMLImageElement>(null)
  useEffect(() => () => URL.revokeObjectURL(objectUrl), [objectUrl])
  function crop() {
    const image = source.current
    if (!image?.naturalWidth) { setError('Could not open this image. Choose another photo or upload the original.'); return }
    setWorking(true)
    const square = Math.floor(Math.min(image.naturalWidth, image.naturalHeight) / zoom)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = Math.min(square, 1400)
    const context = canvas.getContext('2d')
    if (!context) { setWorking(false); setError('This browser could not crop the photo. You can upload the original.'); return }
    context.drawImage(image, (image.naturalWidth - square) / 2, (image.naturalHeight - square) / 2, square, square, 0, 0, canvas.width, canvas.height)
    canvas.toBlob((blob) => {
      if (blob) complete(new File([blob], 'cropped-listing-photo.jpg', { type: 'image/jpeg' }))
      else { setWorking(false); setError('The crop could not be saved. You can upload the original.') }
    }, 'image/jpeg', 0.9)
  }
  return <Modal title="Prepare listing photo" onClose={close}><div className="form-stack">
    <div className="crop-preview">{objectUrl && <img ref={source} src={objectUrl} alt="Centred square crop preview" style={{ transform: 'scale(' + zoom + ')' }} />}</div>
    <label>Crop zoom<input type="range" min="1" max="2.5" step=".05" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} /></label>
    <p className="subtle">The crop uses the centre of the image. Move the slider with the arrow keys to change how much is included.</p>
    {error && <Status tone="danger">{error}</Status>}
    <div className="button-row"><button className="button" type="button" disabled={working} onClick={() => complete(file)}>Upload original</button><button className="button primary" type="button" disabled={working} onClick={crop}>Crop and upload</button></div>
  </div></Modal>
}
