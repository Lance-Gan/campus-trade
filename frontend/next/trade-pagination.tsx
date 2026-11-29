export function TradePageMore({ next, loadedMore, loading, load, noun }: {
  next: boolean
  loadedMore: boolean
  loading: boolean
  load: () => void
  noun: string
}) {
  if (!next && !loadedMore) return null
  return <div className="button-row">
    <button type="button" className="button" aria-disabled={!next || loading} onClick={() => { if (next && !loading) load() }}>
      {loading ? 'Loading more ' + noun + '…' : next ? 'Load more ' + noun : 'All ' + noun + ' loaded'}
    </button>
  </div>
}
