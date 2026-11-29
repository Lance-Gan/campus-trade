import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api, ApiError, explain, price } from './api'
import { listingHref, pickZone, titleCase } from './catalogue'
import type { Listing } from './catalogue'
import { Photo, Status } from './ui'

export function ListingComparison({ ids, identity, demo, update }: {
  ids: string[]; identity: string; demo: boolean; update: (ids: string[]) => void
}) {
  const key = ids.join(',')
  const result = useQuery({ queryKey: ['comparison', identity, demo, key],
    queryFn: async ({ signal }) => Promise.all(ids.map(async (id) => {
      try { return await api<Listing>('/listings/' + id + (demo ? '?demo=true' : ''), { signal }) }
      catch (err) { if (err instanceof ApiError && [403,404,410].includes(err.status)) return null; throw err }
    })), enabled: ids.length > 0, refetchInterval: 3000, gcTime: 0 })
  const data = result.data
  useEffect(() => {
    if (data?.some((item) => !item)) update(data.flatMap((item) => item ? [item.id] : []))
  }, [data, update])
  if (!ids.length) return null
  return <section className="compare-panel" aria-label="Listing comparison">
    <div className="section-title"><h2>Compare listings <span>({ids.length}/3)</span></h2><button className="button minimal" onClick={() => update([])}>Clear comparison</button></div>
    {result.isError ? <><Status tone="danger">{explain(result.error)}</Status><button className="button" onClick={() => void result.refetch()}>Retry comparison</button></> :
      !data || result.isFetching ? <p role="status">Checking listing access…</p> : <div className="compare-grid">{data.map((item) => item && <article key={item.id}>
        <Photo src={item.photos[0]?.thumbnailUrl ?? item.photos[0]?.url} alt="" /><h3><Link to={listingHref(item,demo)}>{item.title}</Link></h3>
        <dl>{[['Price',price(item.priceMinor,item.currency)],['Condition',titleCase(item.condition)],['Declared defects',item.defects || 'None disclosed'],
          ['Pickup area',pickZone(item.pickupZone)],['Seller evidence',item.seller.score == null ? 'Not enough trading history' : item.seller.score + '/100'],
          ['Verified trades',String(item.seller.evidenceCount)]].map(([label,val]) => <div key={label}><dt>{label}</dt><dd>{val}</dd></div>)}</dl>
        <button className="button" onClick={() => update(ids.filter((id) => id !== item.id))}>Remove {item.title}</button>
      </article>)}</div>}
  </section>
}
