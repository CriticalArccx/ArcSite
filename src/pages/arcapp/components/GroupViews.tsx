import { useState } from 'react'
import type { ReactNode } from 'react'
import { Icon, isPhone, Seg, StatusBadge } from '../../../arclab/ui'
import type { Status } from '../../../arclab/ui'

/**
 * The redesign's shared Board / Cards / List switch (the `gv()` helper in the ArcLab design
 * scripts), used by Checklists, Issues and Lessons Learned: a `.gboard` kanban of `.gcard`s
 * grouped by one field, the same cards in a grid, or a DataTable (rendered by the caller).
 */

export type ViewMode = 'board' | 'cards' | 'list'

export const VIEW_OPTIONS: Array<{ value: ViewMode; label: string }> = [
  { value: 'board', label: 'Board' },
  { value: 'cards', label: 'Cards' },
  { value: 'list', label: 'List' },
]

/**
 * View choice remembered per screen in localStorage, so a person's preferred layout sticks.
 * Until they pick one, phones open on List (two-line rows), like LaunchPad (ARC-839).
 */
export function useViewMode(screen: string, fallback: ViewMode): [ViewMode, (v: ViewMode) => void] {
  const key = `arcsite-view-${screen}`
  const [v, setV] = useState<ViewMode>(() => {
    try {
      const saved = window.localStorage.getItem(key)
      if (saved === 'board' || saved === 'cards' || saved === 'list') return saved
    } catch {
      /* storage unavailable */
    }
    return isPhone() ? 'list' : fallback
  })
  const set = (next: ViewMode) => {
    setV(next)
    try {
      window.localStorage.setItem(key, next)
    } catch {
      /* storage unavailable */
    }
  }
  return [v, set]
}

export function ViewSeg({ value, onChange }: { value: ViewMode; onChange: (v: ViewMode) => void }) {
  return <Seg options={VIEW_OPTIONS} value={value} onChange={onChange} label="View" />
}

export function SearchBox({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 360 }}>
      <label htmlFor={id} className="dd-sr">
        {label}
      </label>
      <span style={{ position: 'absolute', left: 12, top: 11, color: 'var(--neutrals-lightmode-light-mode-Textsecondary)', display: 'inline-flex' }}>
        <Icon name="search" size={18} />
      </span>
      <input id={id} className="input" type="search" placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} style={{ paddingLeft: 38 }} />
    </div>
  )
}

export type GItem = {
  id: string
  ref?: string
  title: ReactNode
  sub?: ReactNode
  meta?: ReactNode
  s?: Status
  l?: ReactNode
  /** Board column key. */
  g?: string
}

export function GCard({ item, selected, onPick }: { item: GItem; selected?: boolean; onPick?: (id: string) => void }) {
  return (
    <button type="button" className={'gcard' + (selected ? ' sel' : '')} aria-pressed={!!selected} onClick={() => onPick?.(item.id)}>
      {(item.ref || item.s) && (
        <span className="between" style={{ width: '100%' }}>
          {item.ref ? <span className="tag">{item.ref}</span> : <span />}
          {item.s && <StatusBadge status={item.s} label={item.l} size="compact" />}
        </span>
      )}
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
}: {
  cols: Array<{ key: string; label: string; s?: Status }>
  items: GItem[]
  selectedId?: string | null
  onPick?: (id: string) => void
}) {
  return (
    <div className="kanban gboard">
      {cols.map((k) => {
        const its = items.filter((i) => i.g === k.key)
        return (
          <section className="kcol" aria-label={k.label} key={k.key}>
            <div className="kcol-h">
              {k.s ? <StatusBadge status={k.s} label={k.label} size="compact" /> : <span>{k.label}</span>}
              <span className="cnt-chip">{its.length}</span>
            </div>
            {its.length === 0 && (
              <p className="muted" style={{ margin: 0, padding: '8px 4px' }}>
                Nothing here.
              </p>
            )}
            {its.map((it) => (
              <GCard key={it.id} item={it} selected={selectedId === it.id} onPick={onPick} />
            ))}
          </section>
        )
      })}
    </div>
  )
}

export function GCards({ items, selectedId, onPick }: { items: GItem[]; selectedId?: string | null; onPick?: (id: string) => void }) {
  return (
    <div className="as-grid3">
      {items.map((it) => (
        <GCard key={it.id} item={it} selected={selectedId === it.id} onPick={onPick} />
      ))}
    </div>
  )
}

/** A label/value pair inside a details drawer. */
export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="stack-s" style={{ gap: 2 }}>
      <span className="lbl">{label}</span>
      <span style={{ fontSize: 14, lineHeight: 1.5, overflowWrap: 'anywhere' }}>{children || '—'}</span>
    </div>
  )
}

/** "Today" / "3 d" style age from a date string; falls back to the raw text when unparseable. */
export function ageOf(raw: string): string {
  if (!raw) return ''
  const t = Date.parse(raw)
  if (Number.isNaN(t)) return raw
  const days = Math.floor((Date.now() - t) / 86400000)
  if (days <= 0) return 'Today'
  return `${days} d`
}

export function ageDays(raw: string): number | null {
  const t = Date.parse(raw)
  return Number.isNaN(t) ? null : Math.floor((Date.now() - t) / 86400000)
}
