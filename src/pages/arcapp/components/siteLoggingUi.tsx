/**
 * Board / Cards building blocks the site-logging screens share (Tamper Seals, RTFT, Joint Packs).
 * Ported from the design's `gv()` helper: one item list shown as a kanban board grouped by status,
 * a card grid, or (each screen's own) list.
 */
import type { ReactNode } from 'react'
import { StatusBadge } from '../../../arclab/ui'
import type { Status } from '../../../arclab/ui'
import './siteLogging.css'

export type GItem = {
  id: string | number
  /** Mono tag at the top-left (seal #, asset id, …). */
  ref?: string
  title: ReactNode
  sub?: ReactNode
  meta?: ReactNode
  s?: Status
  l?: string
  /** Board column the item belongs to. */
  g: string
}

export type GCol = { id: string; label: string; s?: Status }

export type ViewMode = 'board' | 'cards' | 'list'
export const VIEW_OPTIONS: Array<{ value: ViewMode; label: string }> = [
  { value: 'board', label: 'Board' },
  { value: 'cards', label: 'Cards' },
  { value: 'list', label: 'List' },
]

/** Boards and card grids can get long on a big project; past this many per column we stop
 * rendering and point at List/search instead of drawing hundreds of cards. */
const MAX_PER_COL = 60

export function GCard({ item, selected, onPick }: { item: GItem; selected?: boolean; onPick?: (item: GItem) => void }) {
  return (
    <button type="button" className={'gcard' + (selected ? ' sel' : '')} aria-pressed={!!selected} onClick={() => onPick?.(item)}>
      <span className="between" style={{ width: '100%' }}>
        {item.ref ? <span className="tag">{item.ref}</span> : <span />}
        {item.s && <StatusBadge status={item.s} label={item.l} size="compact" />}
      </span>
      <b className="gc-t">{item.title}</b>
      {item.sub && <span className="muted">{item.sub}</span>}
      {item.meta && <span className="muted gc-m">{item.meta}</span>}
    </button>
  )
}

export function GBoard({
  cols,
  items,
  selectedId,
  onPick,
  hideEmptyExtra,
}: {
  cols: GCol[]
  items: GItem[]
  selectedId?: string | number | null
  onPick?: (item: GItem) => void
  /** Columns after the first `hideEmptyExtra` are only shown when they have items. */
  hideEmptyExtra?: number
}) {
  const shown = cols.filter((c, i) => hideEmptyExtra == null || i < hideEmptyExtra || items.some((it) => it.g === c.id))
  return (
    <div className="kanban gboard">
      {shown.map((c) => {
        const list = items.filter((it) => it.g === c.id)
        return (
          <section className="kcol" aria-label={c.label} key={c.id}>
            <div className="kcol-h">
              {c.s ? <StatusBadge status={c.s} label={c.label} size="compact" /> : <span>{c.label}</span>}
              <span className="cnt-chip">{list.length}</span>
            </div>
            {list.length === 0 && (
              <p className="muted" style={{ margin: 0, padding: '8px 4px' }}>
                Nothing here.
              </p>
            )}
            {list.slice(0, MAX_PER_COL).map((it) => (
              <GCard key={it.id} item={it} selected={selectedId != null && it.id === selectedId} onPick={onPick} />
            ))}
            {list.length > MAX_PER_COL && (
              <p className="muted" style={{ margin: 0, padding: '4px' }}>
                +{list.length - MAX_PER_COL} more. Search or switch to List to see them.
              </p>
            )}
          </section>
        )
      })}
    </div>
  )
}

export function GCards({
  items,
  selectedId,
  onPick,
  grid = 'as-grid4',
}: {
  items: GItem[]
  selectedId?: string | number | null
  onPick?: (item: GItem) => void
  grid?: 'as-grid3' | 'as-grid4'
}) {
  const limit = MAX_PER_COL * 3
  return (
    <>
      <div className={grid}>
        {items.slice(0, limit).map((it) => (
          <GCard key={it.id} item={it} selected={selectedId != null && it.id === selectedId} onPick={onPick} />
        ))}
      </div>
      {items.length > limit && <p className="muted" style={{ margin: 0 }}>Showing {limit} of {items.length}. Search or switch to List to see the rest.</p>}
    </>
  )
}
