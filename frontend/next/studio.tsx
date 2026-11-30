import { useEffect, useRef, useState } from 'react'
import type { DragEvent, FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { amountToMinor, api, ApiError, currentSessionGeneration, dateTime, explain, fallbackError, price, queryClient, useSession } from './api'
import { accessKey, australianTimes, getOptions, optionsKey, pickupInput, titleCase } from './catalogue'
import type { BundleItem, CatalogOptions, Listing, PhotoRecord } from './catalogue'
import { Icon, Modal, PageIntro, Photo, SignInLink, Status } from './ui'
import { BundleEditor, BundleManifest } from './listing-bundles'

import type { PhotoOrderAttempt } from './draft-memory'
import { readDraftScratch, retainDraftScratch } from './draft-memory'
import type { FormFields, PendingUpload } from './draft-memory'
import './studio.css'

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
  return {
    ...details,
    categoryId: details.categoryId || null,
    communityId: details.scope === 'campus' ? details.communityId || null : null,
    pickupZoneId: details.pickupZoneId || null,
    availableUntil: pickupDeadline(details.availableUntil, pickupOccurrence, listing),
    priceMinor: amountToMinor(amount),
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
  return <section className="studio-home" aria-label="Your listings">
    <PageIntro title="Listing Studio">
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
    <ul className="studio-records">{drafts.data?.items.map((listing) => <li className="studio-record" key={listing.id}>
      <div className="record-image"><Photo alt="" src={listing.photos[0]?.thumbnailUrl ?? listing.photos[0]?.url} /></div>
      <div><h2><Link to={'/studio/' + listing.id}>{listing.title || 'Untitled draft'}</Link></h2>
        {listing.reviewReason && <p>{listing.reviewReason}</p>}
        <p className="subtle">Updated {dateTime(listing.updatedAt)}</p>
      </div>
      <span className="studio-record-state">{listing.reserved ? 'Reserved' : listing.sold ? 'Sold' : listing.availability === 'off_shelf' ? 'Hidden' : titleCase(listing.editorial)}</span>
    </li>)}</ul>
  </section>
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



function matchesPhotoOrder(photos: PhotoRecord[], ids: string[]) {
  return photos.length === ids.length && photos.every(({ id }, index) => id === ids[index])
}

function focusIfLost(target?: HTMLElement | null) {
  requestAnimationFrame(() => {
    if (target?.isConnected && document.activeElement === document.body) target.focus({ preventScroll: true })
  })
}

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
  const [pendingOrder, setPendingOrder] = useState<PhotoOrderAttempt | null>(initial?.pendingOrder ?? null)
  const [selectedFile, setSelectedFile] = useState<File | null>(initial?.selectedFile ?? null)
  const [progress, setProgress] = useState<number | null>(null)
  const [crop, setCrop] = useState<{ file: File; url: string } | null>(null)
  const [confirmHide, setConfirmHide] = useState(false)
  const [inventoryNames, setInventoryNames] = useState<Record<string, string>>({})
  const live = useRef({ listing: original, form: initial?.fields ?? formOf(original), saved: formOf(original),
    step: initial?.step ?? 0, pendingOrder: initial?.pendingOrder ?? null, upload: initial?.upload ?? null, selectedFile: initial?.selectedFile ?? null })
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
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
  const mediaDisabled = !!working || conflict || !!upload || !!pendingOrder
  const uploadDisabled = mediaDisabled || listing.photos.length >= 8 || (form.scope === 'campus' && !form.communityId)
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
  const pickupZone = zones.find(({ id }) => id === form.pickupZoneId)
    ?? (!options && listing.pickupZoneId === form.pickupZoneId ? listing.pickupZone : null)
  const audienceName = form.scope === 'campus'
    ? campus.find((entry) => entry.communityId === form.communityId)?.name ?? 'Choose a campus'
    : 'Public marketplace'
  const deadline = pickupDeadline(form.availableUntil, form.pickupOccurrence, listing)
  const cents = amountToMinor(form.price)
  const priceInvalid = !!form.price.trim() && cents === null
  const bundle = form.representation.kind === 'bundle'
  const bundleItems: BundleItem[] = bundle ? form.representation.items.map((item) => ({
    name: inventoryNames[item.itemId] ?? listing.representation?.items.find(({ itemId }) => item.itemId === itemId)?.name ?? 'Inventory item',
    photoId: item.photoId,
    defects: item.defects,
  })) : []
  const detailsReady = form.title.trim().length >= 4 && !!form.description.trim() && !!form.defects.trim() &&
    !!form.condition && !!form.categoryId && cents !== null && (!options || !!category)
  const bundleReady = !bundle || bundleItems.length >= 2 && bundleItems.every((item) => item.defects?.trim() &&
    listing.photos.some(({ id }) => id === item.photoId))
  const pickupReady = !!form.pickupZoneId && (!options || !!pickupZone) &&
    (form.scope === 'public' || !!form.communityId) && (!form.availableUntil || !!deadline)
  const readiness = [listing.photos.length > 0, detailsReady && bundleReady, pickupReady]

  function remember() {
    const current = live.current
    retainDraftScratch(identity, current.listing.id, {
      baseRevision: current.listing.revision,
      fields: JSON.stringify(current.form) === JSON.stringify(current.saved) ? undefined : current.form,
      step: current.step,
      pendingOrder: current.pendingOrder,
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
    if (!mounted.current || mutationGeneration.current !== currentSessionGeneration()) throw new Error('Editor session changed')
    live.current.listing = next
    setListing(next)
    queryClient.setQueryData<Listing>(['studio-listing', identity, next.id], next)
    void queryClient.invalidateQueries({ queryKey: ['studio', identity] })
  }

  async function save() {
    const { saved, form: fields, listing: current } = live.current
    if (JSON.stringify(saved) === JSON.stringify(fields)) return current
    try {
      if (fields.price.trim() && amountToMinor(fields.price) === null) {
        throw new ApiError(422, 'Enter a valid AUD price before saving.')
      }
      if (fields.availableUntil && !pickupDeadline(fields.availableUntil, fields.pickupOccurrence, current)) {
        throw new ApiError(422, 'Choose a valid Melbourne pickup deadline before saving.')
      }
      setSaveState('Saving draft…')
      const entry = await api<Listing>('/studio/listings/' + current.id, {
        method: 'PATCH', revision: current.revision, body: patchFor(fields, current), csrf: session?.csrfToken,
      })
      receive(entry)
      live.current.saved = fields
      remember()
      setSavedForm(fields)
      setSaveState(JSON.stringify(live.current.form) === JSON.stringify(fields) ? 'Draft saved' : 'Draft changes pending')
      return entry
    } catch (failure) {
      if (mutationGeneration.current === currentSessionGeneration()) setSaveState('Draft could not be saved')
      throw failure
    }
  }

  async function run(label: string, action: () => Promise<void>, resolveConflict = false) {
    if (locked.current || (conflict && !resolveConflict)) return
    locked.current = true
    mutationGeneration.current = currentSessionGeneration()
    setWorking(label)
    setError('')
    setSuccess('')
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
    if (!editable || !formDirty || working || conflict || error || upload || pendingOrder) return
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
      setProgress(0)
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
    if (!file || locked.current || uploadDisabled) return
    setError('')
    setSuccess('')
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
    focusIfLost(stepHead.current)
    void uploadFile(item)
  }

  async function persistOrder(attempt: PhotoOrderAttempt, trigger?: HTMLButtonElement) {
    if (attempt.revision === undefined) attempt.revision = (await save()).revision
    // The tab can be covered before the response arrives. Preserve the original precondition.
    const previouslyUncertain = attempt.uncertain === true
    attempt.uncertain = true
    remember()
    const path = '/studio/listings/' + live.current.listing.id
    let next: Listing
    try {
      next = await api<Listing>(path + '/photos', {
        method: 'PUT', body: { photoIds: attempt.photoIds }, revision: attempt.revision, csrf: session?.csrfToken,
      })
    } catch (failure) {
      attempt.uncertain = previouslyUncertain || !(failure instanceof ApiError) || failure.status >= 500
      if (!(failure instanceof ApiError) || failure.status !== 412 || !previouslyUncertain) throw failure
      // A retry of a committed write can legitimately meet the next revision.
      const latest = await api<Listing>(path)
      if (latest.revision !== attempt.revision + 1 || !matchesPhotoOrder(latest.photos, attempt.photoIds)) throw failure
      next = latest
    }
    receive(next)
    live.current.pendingOrder = null
    remember()
    setPendingOrder(null)
    setSuccess('Photo order saved.')
    if (trigger) focusIfLost(trigger)
  }

  function move(source: string, target: string, trigger?: HTMLButtonElement) {
    if (mediaDisabled || source === target) return
    const photoIds = live.current.listing.photos.map(({ id }) => id)
    const from = photoIds.indexOf(source)
    const to = photoIds.indexOf(target)
    if (from < 0 || to < 0) return
    photoIds.splice(from, 1)
    photoIds.splice(to, 0, source)
    void run('order', async () => {
      const attempt = { photoIds }
      live.current.pendingOrder = attempt
      remember()
      setPendingOrder(attempt)
      await persistOrder(attempt, trigger)
    })
  }

  function checkPhotoOrder() {
    void run('check-order', async () => {
      const current = live.current.listing
      const latest = await api<Listing>('/studio/listings/' + current.id)
      const orderCommitted = pendingOrder?.revision !== undefined && latest.revision === pendingOrder.revision + 1 &&
        matchesPhotoOrder(latest.photos, pendingOrder.photoIds)
      if (latest.revision !== current.revision && !orderCommitted) {
        throw new ApiError(412, 'The saved draft has changed. Load the latest draft before reordering again.')
      }
      receive(latest)
      live.current.pendingOrder = null
      remember()
      setPendingOrder(null)
      setSuccess(orderCommitted ? 'Photo order saved.' : 'Showing the saved photo order.')
    })
  }

  function removePhoto(photo: PhotoRecord, trigger: HTMLButtonElement) {
    if (mediaDisabled) return
    const row = trigger.closest('li')
    const nearby = row?.nextElementSibling ?? row?.previousElementSibling
    const returnTo = nearby?.querySelector<HTMLButtonElement>('.studio-remove-photo')
      ?? trigger.closest('.studio-form')?.querySelector<HTMLInputElement>('input[type="file"]')
    void run('remove', async () => {
      const current = await save()
      receive(await api<Listing>('/studio/listings/' + current.id + '/photos/' + photo.id, {
        method: 'DELETE', revision: current.revision, csrf: session?.csrfToken,
      }))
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
      setSuccess('Photo removed.')
      focusIfLost(returnTo)
    })
  }

  function reloadDraft() {
    void run('reload', async () => {
      const next = await api<Listing>('/studio/listings/' + live.current.listing.id)
      receive(next)
      const latest = formOf(next)
      live.current.form = latest
      live.current.saved = latest
      live.current.upload = null
      live.current.selectedFile = null
      live.current.pendingOrder = null
      remember()
      setForm(latest)
      setSavedForm(latest)
      setSelectedFile(null)
      setUpload(null)
      setPendingOrder(null)
      setProgress(null)
      setConflict(false)
      setSaveState('Latest draft loaded')
    }, true)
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
    if (mediaDisabled) return
    if (!detailsReady) {
      setError('Complete item details with a price, condition and defect disclosure.')
      go(1)
    } else if (!bundleReady) {
      setError('Include at least two items, with a photo and defect disclosure for each.')
      go(1)
    } else if (!listing.photos.length) {
      setError('Upload at least one photo.')
      go(0)
    } else if (!pickupReady) {
      setError('Choose a pickup area and eligible audience. Times must exist in Melbourne local time.')
      go(2)
    } else void command('submit')
  }

  return <div className="studio-workspace"
    onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = 'none' } }}
    onDrop={(event) => { if (event.dataTransfer.types.includes('Files')) event.preventDefault() }}>
    <Link className="back-link" to="/studio"><Icon name="back" />Listing Studio</Link>
    <PageIntro title={form.title || 'New listing'}>
      <div className="studio-overview">
        <span className="studio-record-state">{titleCase(listing.editorial)}</span>
        {editable && <span className="subtle">{readiness.filter(Boolean).length} of {readiness.length} sections ready</span>}
        <a className="button studio-preview-jump" href="#studio-preview">Preview <Icon name="forward" /></a>
      </div>
    </PageIntro>
    {listing.reviewReason && <Status tone="warning">{listing.reviewReason}</Status>}
    {success && <Status tone="success">{success}</Status>}
    {conflict && <div className="studio-conflict">
      <Status tone="warning">Another session changed this draft. Reloading replaces your unsaved changes with the latest draft.</Status>
      <button className="button" type="button" disabled={!!working} onClick={reloadDraft}>{working === 'reload' ? 'Reloading draft…' : 'Reload latest draft'}</button>
    </div>}
    <div className="studio-grid">
      <div>
        {editable ? <>
          <nav className="studio-steps" aria-label="Listing steps">{steps.map((label, index) => <button key={label} type="button"
            aria-current={step === index ? 'step' : undefined} onClick={() => go(index)}>
            {label}{readiness[index] && <Icon name="check" />}
          </button>)}</nav>
          <div className="studio-form">
            <div className="studio-stage-heading">
              <h2 ref={stepHead} tabIndex={-1}>{steps[step]}</h2>
              <span className="subtle" role="status">{pendingOrder ? 'Photo order pending' : saveState}</span>
            </div>
            {optionError && <Status tone="danger">Listing options could not be loaded. Reload this page to retry.</Status>}
            {error && <Status tone="danger">{error}</Status>}
            {upload && <div className="studio-media-feedback">
              <p role="status">{working === 'upload' ? progress === 100 ? 'Processing photo…' : 'Uploading ' + (progress ?? 0) + '%' : 'Upload could not be confirmed'}</p>
              {working === 'upload' ? <progress aria-label="Photo upload progress" value={progress ?? 0} max={100} />
                : <div className="button-row">
                  <button className="button" disabled={conflict || !!working} type="button" onClick={() => void uploadFile(upload)}>Retry upload</button>
                  <button className="button" disabled={!!working} type="button" onClick={() => {
                    live.current.upload = null
                    remember()
                    setUpload(null)
                    setProgress(null)
                    setError('')
                  }}>Dismiss upload</button>
                </div>}
            </div>}
            {pendingOrder && <div className="studio-media-feedback">
              <p role="status">{working === 'order' ? 'Saving photo order…' : working === 'check-order' ? 'Checking saved order…' : 'Photo order could not be confirmed'}</p>
              {!working && !conflict && <div className="button-row">
                <button className="button" type="button" onClick={() => void run('order', () => persistOrder(pendingOrder))}>Retry photo order</button>
                <button className="button" type="button" onClick={checkPhotoOrder}>Check saved order</button>
              </div>}
            </div>}
            {step === 0 && <div className="form-stack">
              {!audienceLocked && audience}
              <StudioPhotos photos={listing.photos} disabled={mediaDisabled} uploadDisabled={uploadDisabled}
                waitForAudience={form.scope === 'campus' && !form.communityId} choosePhoto={choosePhoto} move={move}
                removePhoto={removePhoto} />
              {selectedFile && !crop && <div className="button-row">
                <button className="button" type="button" disabled={uploadDisabled} onClick={() => choosePhoto(selectedFile)}>Review selected photo</button>
              </div>}
            </div>}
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
              <label>Price (AUD)<input required value={form.price} inputMode="decimal" maxLength={10}
                aria-invalid={priceInvalid || undefined} aria-describedby={priceInvalid ? 'studio-price-help' : undefined}
                onChange={(event) => change({ price: event.target.value })} /></label>
              {priceInvalid && <p className="subtle" id="studio-price-help">Use a nonnegative amount with up to two decimal places.</p>}
              <BundleEditor identity={identity} listing={listing} value={form.representation}
                names={inventoryNames} disabled={!!working || conflict}
                change={(representation, added) => {
                  if (added) setInventoryNames((previous) => ({ ...previous, [added.id]: added.name }))
                  change({ representation })
                }} />
              {!!category?.attributes.length && <fieldset className="studio-attributes form-stack">
                <legend>Category details</legend>
                {category.attributes.map((entry) => <label key={entry.key}>{entry.label}<input maxLength={120} value={form.attributes[entry.key] ?? ''} onChange={(event) => change({ attributes: { ...form.attributes, [entry.key]: event.target.value } })} /></label>)}
              </fieldset>}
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
              <dl className="detail-attributes">
                <div><dt>{bundle ? 'Bundle total' : 'Price'}</dt><dd>{cents === null ? 'Price required' : price(cents)}</dd></div>
                <div><dt>Reported defects</dt><dd>{form.defects || 'Disclosure required'}</dd></div>
                <div><dt>Photo count</dt><dd>{listing.photos.length}</dd></div>
                <div><dt>Visibility</dt><dd>{audienceName}</dd></div>
                <div><dt>Pickup</dt><dd>{pickupZone?.name ?? 'Pickup area required'}</dd></div>
                {deadline && <div><dt>Pickup deadline</dt><dd><time dateTime={deadline}>{dateTime(deadline)}</time></dd></div>}
              </dl>
              <BundleManifest items={bundleItems} photos={listing.photos} />
              {listing.allowedActions.includes('submit') && <p className="subtle">The listing stays private while a moderator reviews it.</p>}
              <div className="button-row">
                {listing.allowedActions.includes('submit') && <button className="button primary" disabled={mediaDisabled}>{working === 'submit' ? 'Submitting…' : 'Submit for review'}</button>}
                {canHide && <button className="button danger-button" type="button" disabled={mediaDisabled} onClick={() => setConfirmHide(true)}>Hide listing</button>}
                {canRelist && <button className="button primary" type="button" disabled={mediaDisabled} onClick={() => void command('relist')}>Relist item</button>}
              </div>
            </form>}
            <div className="button-row step-nav">
              {error && formDirty && !mediaDisabled && <button className="button" type="button" onClick={() => void run('save', async () => { await save() })}>Retry save</button>}
              {step > 0 && <button className="button" type="button" onClick={() => go(step - 1)}>{step === 3 ? 'Back to Pickup' : 'Back'}</button>}
              {step < 3 && <button className="button primary" type="button" onClick={() => go(step + 1)}>Continue <Icon name="forward" /></button>}
            </div>
          </div>
        </> : <section className="panel form-stack"><h2>{titleCase(listing.editorial)} listing</h2><p>{listing.editorial === 'pending' ? 'This listing is waiting for moderator review. You can check the outcome in Listing Studio.' : 'The current listing state controls when edits and review are available.'}</p>
          <BundleManifest items={listing.bundleItems} photos={listing.photos} />
          {error && <Status tone="danger">{error}</Status>}
          {listing.editorial === 'hidden' && <button className="button primary" disabled={!!working} onClick={() => void command('relist')}>Relist for review</button>}
          <Link className="button" to="/studio">See your listings</Link>
        </section>}
      </div>
      <StudioPreview form={form} cents={cents} photos={listing.photos} items={bundleItems}
        audience={audienceName} pickupZone={pickupZone?.name} deadline={deadline} />
    </div>
    {crop && <CropDialog file={crop.file} objectUrl={crop.url} close={() => { live.current.selectedFile = null; remember(); setSelectedFile(null); setCrop(null) }} complete={confirmUpload} />}
    {confirmHide && <Modal title="Hide listing" onClose={() => setConfirmHide(false)}><div className="form-stack"><p>Hide this listing from discovery until you relist it. Buyers cannot start new offers while it is hidden.</p><div className="button-row"><button className="button" type="button" onClick={() => setConfirmHide(false)}>Cancel</button><button className="button danger-button" type="button" disabled={!!working} onClick={() => void command('hide')}>Confirm hide</button></div></div></Modal>}
  </div>
}

const photoDragType = 'application/x-campustrade-photo'

function StudioPhotos({ photos, disabled, uploadDisabled, waitForAudience, choosePhoto, move, removePhoto }: {
  photos: PhotoRecord[]; disabled: boolean; uploadDisabled: boolean; waitForAudience: boolean
  choosePhoto: (file?: File) => void
  move: (source: string, target: string, trigger?: HTMLButtonElement) => void
  removePhoto: (photo: PhotoRecord, trigger: HTMLButtonElement) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const source = useRef<string | null>(null)
  const [dragged, setDragged] = useState<string | null>(null)
  const [target, setTarget] = useState<string | null>(null)
  const [fileOver, setFileOver] = useState(false)
  const [dropIssue, setDropIssue] = useState('')

  function clearDrag() {
    source.current = null
    setDragged(null)
    setTarget(null)
  }

  function fileHover(event: DragEvent<HTMLLabelElement>) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = uploadDisabled ? 'none' : 'copy'
    if (!uploadDisabled) setFileOver(true)
  }

  return <>
    <label className="upload-field studio-upload" data-dropping={fileOver && !uploadDisabled || undefined} data-disabled={uploadDisabled || undefined}
      onDragOver={fileHover} onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setFileOver(false)
      }} onDrop={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        setFileOver(false)
        if (uploadDisabled) return
        if (event.dataTransfer.files.length !== 1) { setDropIssue('Drop one photo at a time.'); return }
        setDropIssue('')
        input.current?.focus()
        choosePhoto(event.dataTransfer.files[0])
      }}>
      <Icon name="photo" size="medium" />
      <span><strong>Choose a listing photo</strong><span> or drop it here</span></span>
      <small>{photos.length >= 8 ? 'Photo limit reached' : waitForAudience ? 'Choose a campus to add photos' : 'JPEG, PNG or WebP · Up to 8 MB'}</small>
      <input ref={input} aria-label="Choose a listing photo" type="file" accept="image/jpeg,image/png,image/webp"
        disabled={uploadDisabled} onChange={(event) => {
          setDropIssue('')
          choosePhoto(event.target.files?.[0])
          event.target.value = ''
        }} />
    </label>
    {dropIssue && <Status tone="danger">{dropIssue}</Status>}
    <div className="studio-photo-heading">
      <h3>Photo order <span>{photos.length} / 8</span></h3>
      <p className="subtle">{photos.length > 1 ? 'Drag a photo to a new position or use the arrow buttons. Photo 1 is the cover.'
        : photos.length === 1 ? 'Photo 1 is the cover.' : 'Add a photo to set the cover used in search results.'}</p>
    </div>
    {!!photos.length && <ol className="photo-order" role="list" aria-label="Photo order">
      {photos.map((photo, index) => {
        const previous = photos[index - 1]
        const following = photos[index + 1]
        const canDrag = !disabled && photos.length > 1
        const dropNear = !disabled && target === photo.id && dragged
          ? photos.findIndex(({ id }) => id === dragged) > index ? 'before' : 'after'
          : undefined
        return <li key={photo.id} data-dragged={dragged === photo.id || undefined} data-drop-near={dropNear}
          onDragOver={(event) => {
            if (!canDrag || !source.current || !event.dataTransfer.types.includes(photoDragType)) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
            setTarget(source.current === photo.id ? null : photo.id)
          }} onDragLeave={(event) => {
            if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
              setTarget((current) => current === photo.id ? null : current)
            }
          }} onDrop={(event) => {
            if (!event.dataTransfer.types.includes(photoDragType)) return
            event.preventDefault()
            const photoId = event.dataTransfer.getData(photoDragType)
            if (canDrag && photoId === source.current) move(photoId, photo.id)
            clearDrag()
          }}>
          <div className="studio-photo-handle" draggable={canDrag}
            onDragStart={(event) => {
              if (!canDrag) { event.preventDefault(); return }
              source.current = photo.id
              setDragged(photo.id)
              event.dataTransfer.setData(photoDragType, photo.id)
              event.dataTransfer.effectAllowed = 'move'
            }} onDragEnd={clearDrag}>
            <div className="record-image"><Photo src={photo.thumbnailUrl ?? photo.url} alt={'Listing photo ' + (index + 1)} /></div>
            <strong>Photo {index + 1}{index === 0 && ' · Cover'}</strong>
          </div>
          <div className="studio-photo-actions">
            <button className="button studio-order-step" type="button" aria-label={'Move photo ' + (index + 1) + ' earlier'}
              title="Move earlier" aria-disabled={!previous || disabled}
              onClick={(event) => { if (previous && !disabled) move(photo.id, previous.id, event.currentTarget) }}><Icon name="previous" /></button>
            <button className="button studio-order-step" type="button" aria-label={'Move photo ' + (index + 1) + ' later'}
              title="Move later" aria-disabled={!following || disabled}
              onClick={(event) => { if (following && !disabled) move(photo.id, following.id, event.currentTarget) }}><Icon name="next" /></button>
            <button className="button minimal studio-remove-photo" type="button" aria-label={'Remove photo ' + (index + 1)}
              aria-disabled={disabled} onClick={(event) => removePhoto(photo, event.currentTarget)}>Remove</button>
          </div>
        </li>
      })}
    </ol>}
  </>
}

function StudioPreview({ form, cents, photos, items, audience, pickupZone, deadline }: {
  form: FormFields; cents: number | null; photos: PhotoRecord[]; items: BundleItem[]
  audience: string; pickupZone?: string; deadline: string | null
}) {
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null)
  const photo = photos.find(({ id }) => id === selectedPhoto) ?? photos[0]
  const bundle = form.representation.kind === 'bundle'
  const photoNumber = photo ? photos.indexOf(photo) + 1 : 0
  return <aside id="studio-preview" className="preview-panel studio-preview" aria-labelledby="studio-preview-title" tabIndex={-1}>
    <h2 id="studio-preview-title">Listing preview</h2>
    <article className="listing-card">
      <div className="card-image">
        <Photo src={photo?.thumbnailUrl ?? photo?.url} alt={photo ? (form.title || 'Listing') + ' · preview photo ' + photoNumber : ''} />
        {form.condition && <span className="condition-label">{titleCase(form.condition)}</span>}
      </div>
      {photos.length > 1 && <div className="studio-preview-strip" role="group" aria-label="Preview photos">
        {photos.map((entry, index) => <button key={entry.id} type="button" aria-label={'Preview photo ' + (index + 1)}
          aria-pressed={entry.id === photo?.id} onClick={() => setSelectedPhoto(index === 0 ? null : entry.id)}>
          <Photo src={entry.thumbnailUrl ?? entry.url} alt="" />
        </button>)}
      </div>}
      <div className="card-body">
        <div className="studio-preview-title">
          <h3>{form.title || 'Item title'}</h3>
          <div><strong>{cents === null ? 'Add price' : price(cents)}</strong>{bundle && <small>Bundle total</small>}</div>
        </div>
        <p className="card-meta"><Icon name="pin" />{pickupZone ?? 'Choose a pickup area'}</p>
        <p className="subtle">{audience}{bundle && ' · ' + items.length + (items.length === 1 ? ' item' : ' items')}</p>
      </div>
      {bundle && (items.length
        ? <BundleManifest items={items} photos={photos} preview />
        : <p className="subtle studio-preview-empty">Choose inventory items to preview the bundle contents.</p>)}
      <details className="studio-preview-terms">
        <summary>Buyer details</summary>
        {form.description && <p className="studio-preview-copy">{form.description}</p>}
        <dl className="detail-attributes">
          <div><dt>Reported defects</dt><dd>{form.defects || 'Disclosure required'}</dd></div>
          <div><dt>Pickup preference</dt><dd>{titleCase(form.pickupPreference)}</dd></div>
          {deadline && <div><dt>Pickup deadline</dt><dd><time dateTime={deadline}>{dateTime(deadline)}</time></dd></div>}
        </dl>
      </details>
    </article>
  </aside>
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
  const active = useRef(true)
  useEffect(() => () => {
    active.current = false
    URL.revokeObjectURL(objectUrl)
  }, [objectUrl])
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
      if (!active.current) return
      if (blob) complete(new File([blob], 'cropped-listing-photo.jpg', { type: 'image/jpeg' }))
      else { setWorking(false); setError('The crop could not be saved. You can upload the original.') }
    }, 'image/jpeg', 0.9)
  }
  return <Modal title="Prepare listing photo" onClose={() => { active.current = false; close() }}><div className="form-stack">
    <div className="crop-preview">{objectUrl && <img ref={source} src={objectUrl} alt="Centred square crop preview" style={{ transform: 'scale(' + zoom + ')' }} />}</div>
    <label>Crop zoom<input type="range" min="1" max="2.5" step=".05" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} /></label>
    <p className="subtle">The crop uses the centre of the image. Move the slider with the arrow keys to change how much is included.</p>
    {error && <Status tone="danger">{error}</Status>}
    <div className="button-row"><button className="button" type="button" disabled={working} onClick={() => complete(file)}>Upload original</button><button className="button primary" type="button" disabled={working} onClick={crop}>Crop and upload</button></div>
  </div></Modal>
}
