import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, currentSessionGeneration, explain, queryClient, useSession } from './api'
import type { BundleItem, InventorySelection, Listing, ListingRepresentation, PhotoRecord } from './catalogue'
import { Photo, Status } from './ui'
import './listing-bundles.css'

type InventoryItem = { id: string; name: string; state: 'available' | 'listed' | 'reserved' | 'sold' }

export function BundleManifest({ items, photos }: {
  items?: BundleItem[] | null
  photos?: PhotoRecord[]
}) {
  if (!items?.length) return null
  const Heading = photos ? 'h2' : 'h3'
  return <section className="bundle-manifest" aria-label="Items in this bundle">
    <Heading>Items in this bundle</Heading>
    {photos && <p>One price for the whole bundle.</p>}
    <ul>{items.map((item, index) => {
      const photo = photos?.find((entry) => entry.id === item.photoId)
      return <li key={index}>
        {photo && <div className="record-image"><Photo src={photo.thumbnailUrl ?? photo.url} alt={item.name} /></div>}
        <div><strong>{item.name}</strong>{item.defects && <p>{item.defects}</p>}</div>
      </li>
    })}</ul>
  </section>
}

export function BundleEditor({ identity, listing, value, disabled, change }: {
  identity: string
  listing: Listing
  value: ListingRepresentation
  disabled: boolean
  change: (next: ListingRepresentation) => void
}) {
  const { data: session } = useSession()
  const [filter, setFilter] = useState('')
  const [name, setName] = useState('')
  const [adding, setAdding] = useState(false)
  const [issue, setIssue] = useState('')
  const [known, setKnown] = useState<Record<string, string>>({})
  const [singleOpen, setSingleOpen] = useState(value.kind === 'single' && value.items.length > 0)
  const isBundle = value.kind === 'bundle'
  const shown = isBundle || singleOpen
  const ready = !disabled && !adding
  const inventory = useQuery({
    queryKey: ['studio-inventory', identity, filter],
    queryFn: ({ signal }) => api<{ items: InventoryItem[] }>('/studio/inventory?' + new URLSearchParams({ q: filter }), { signal }),
    enabled: shown && !!session?.viewer,
  })
  const eligible = (inventory.data?.items ?? []).filter((item) => item.state !== 'sold' && item.id !== listing.id &&
    !value.items.some((component) => component.itemId === item.id))
  const maxItems = isBundle ? 8 : 1

  function add(item: InventoryItem) {
    if (item.state === 'sold') { setIssue('This inventory item has already sold.'); return }
    if (value.items.some((selected) => selected.itemId === item.id)) {
      setIssue('This item is already included.')
      return
    }
    setKnown((previous) => ({ ...previous, [item.id]: item.name }))
    const selected = { itemId: item.id, photoId: null, defects: null }
    change({ kind: value.kind, items: isBundle ? [...value.items, selected] : [selected] })
    setIssue('')
  }

  async function create() {
    if (!ready || !name.trim()) return
    const generation = currentSessionGeneration()
    setIssue('')
    setAdding(true)
    try {
      const item = await api<InventoryItem>('/studio/inventory', {
        method: 'POST', csrf: session?.csrfToken, body: { name },
      })
      if (generation !== currentSessionGeneration()) return
      add(item)
      setName('')
      void queryClient.invalidateQueries({ queryKey: ['studio-inventory', identity] })
    } catch (error) {
      if (generation === currentSessionGeneration()) setIssue(explain(error))
    } finally { setAdding(false) }
  }

  function edit(id: string, next: Partial<InventorySelection>) {
    change({ ...value, items: value.items.map((item) => item.itemId === id ? { ...item, ...next } : item) })
  }

  return <section className="form-stack bundle-editor" aria-label="Listing contents">
    <label>Listing type<select value={value.kind} disabled={!ready} onChange={(event) => {
      setIssue('')
      const kind = event.target.value === 'bundle' ? 'bundle' : 'single'
      const items = kind === 'bundle' ? value.items : []
      change({ kind, items })
    }}><option value="single">Single item</option><option value="bundle">Bundle</option></select></label>
    {isBundle && <p className="subtle">Include at least two items, with a photo and defect disclosure for each. The buyer reserves the entire bundle.</p>}
    {!isBundle && <button type="button" className="button minimal" aria-expanded={singleOpen} onClick={() => setSingleOpen(!singleOpen)}>
      {singleOpen ? 'Close inventory picker' : 'Choose a saved inventory item'}
    </button>}
    {shown && <>
      {value.items.map((item) => {
        const label = known[item.itemId] ?? listing.representation?.items.find((entry) => entry.itemId === item.itemId)?.name
          ?? inventory.data?.items.find((entry) => entry.id === item.itemId)?.name ?? 'Inventory item'
        const photo = listing.photos.find((entry) => entry.id === item.photoId)
        return <div className="bundle-editor-item form-stack" key={item.itemId}>
          <div className="bundle-editor-row"><strong>{label}</strong>
            <button className="button minimal" type="button" disabled={!ready} aria-label={'Remove ' + label}
              onClick={() => change({ ...value, items: value.items.filter((entry) => entry.itemId !== item.itemId) })}>Remove</button>
          </div>
          {isBundle && <>
            <label>Photo for {label}<select value={item.photoId ?? ''} disabled={!ready} onChange={(event) => edit(item.itemId, { photoId: event.target.value || null })}>
              <option value="">Choose a listing photo</option>
              {listing.photos.map((entry, index) => <option key={entry.id} value={entry.id}>Photo {index + 1}</option>)}
            </select></label>
            {photo && <div className="record-image"><Photo src={photo.thumbnailUrl ?? photo.url} alt={label} /></div>}
            <label>Defects for {label}<textarea rows={2} maxLength={1500} value={item.defects ?? ''} disabled={disabled}
              onChange={(event) => edit(item.itemId, { defects: event.target.value || null })} /></label>
          </>}
        </div>
      })}
      {value.items.length < maxItems && <>
        <label>Find inventory items<input type="search" disabled={!ready} maxLength={120} value={filter} onChange={(event) => setFilter(event.target.value)} /></label>
        <label>Add from inventory<select value="" disabled={!ready || !eligible.length} onChange={(event) => {
          const item = eligible.find((entry) => entry.id === event.target.value)
          if (item) add(item)
        }}>
          <option value="">Choose a saved item</option>
          {eligible.map((item) => <option key={item.id} value={item.id}>{item.name}{item.state === 'available' ? '' : ' · ' + item.state}</option>)}
        </select></label>
        <div className="bundle-editor-row">
          <label>New inventory item name<input value={name} maxLength={120} onChange={(event) => setName(event.target.value)} disabled={!ready} /></label>
          <button type="button" className="button" disabled={!ready || !name.trim()} onClick={() => void create()}>{adding ? 'Saving item…' : 'Save item and add'}</button>
        </div>
        {inventory.isError && <Status tone="danger">{explain(inventory.error)}</Status>}
      </>}
    </>}
    {issue && <Status tone="danger">{issue}</Status>}
  </section>
}
