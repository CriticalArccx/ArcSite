/**
 * Shared view pieces for the To-Do, Deliverables and Activities screens of the ArcLab redesign:
 * the Board / Cards / List switch, the `.gcard` tile and the status-grouped `.kanban.gboard`
 * board the design builds with its gv() helper.
 */
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { isPhone, Seg, StatusBadge } from '../../../arclab/ui'
import type { Status } from '../../../arclab/ui'
import './workViews.css'

export type ViewKind = 'board' | 'cards' | 'list'

export const VIEW_OPTIONS: Array<{ value: ViewKind; label: string }> = [
  { value: 'board', label: 'Board' },
  { value: 'cards', label: 'Cards' },
  { value: 'list', label: 'List' },
]


/**
 * View switch remembered per screen in localStorage, so a person's choice sticks. Until they
 * pick one, phones open on List (two-line rows), like LaunchPad (ARC-839).
 */
export function useStoredView(key: string, def: ViewKind): [ViewKind, (v: ViewKind) => void] {
  const storageKey = `arcsite-view-${key}`
  const [v, setV] = useState<ViewKind>(() => {
    try {
      const s = window.localStorage.getItem(storageKey)
      if (s === 'board' || s === 'cards' || s === 'list') return s
    } catch {
      /* ignore */
    }
    return isPhone() ? 'list' : def
  })
  const set = (n: ViewKind) => {
    setV(n)
    try {
      window.localStorage.setItem(storageKey, n)
    } catch {
      /* ignore */
    }
  }
  return [v, set]
}

export function ViewSeg({ value, onChange }: { value: ViewKind; onChange: (v: ViewKind) => void }) {
  return <Seg label="View" options={VIEW_OPTIONS} value={value} onChange={onChange} />
}

export type GItem = {
  id: string
  /** Column id on the board. */
  g: string
  ref?: string
  s?: Status
  l?: ReactNode
  title: ReactNode
  sub?: ReactNode
  meta?: ReactNode
  selected?: boolean
  onPick?: () => void
}

export function GCard({ it }: { it: GItem }) {
  return (
    <button type="button" className={'gcard' + (it.selected ? ' sel' : '')} onClick={it.onPick} aria-pressed={it.selected ? 'true' : 'false'}>
      <span className="between" style={{ width: '100%' }}>
        {it.ref ? <span className="tag">{it.ref}</span> : <span />}
        {it.s && <StatusBadge status={it.s} label={it.l} size="compact" />}
      </span>
      <b className="gc-t">{it.title}</b>
      {it.sub && <span className="muted">{it.sub}</span>}
      {it.meta && <span className="muted gc-m">{it.meta}</span>}
    </button>
  )
}

/** Status-grouped board of gcards (`.kanban.gboard`). Groups: [id, label, status]. */
export function GBoard({ items, groups, hideEmpty }: { items: GItem[]; groups: Array<[string, string, Status?]>; hideEmpty?: string[] }) {
  return (
    <div className="kanban gboard">
      {groups.map(([gid, label, s]) => {
        const list = items.filter((i) => i.g === gid)
        if (!list.length && hideEmpty?.includes(gid)) return null
        return (
          <section key={gid} className="kcol" aria-label={label}>
            <div className="kcol-h">
              {s ? <StatusBadge status={s} label={label} size="compact" /> : <span>{label}</span>}
              <span className="cnt-chip">{list.length}</span>
            </div>
            {!list.length && (
              <p className="muted" style={{ margin: 0, padding: '8px 4px' }}>
                Nothing here.
              </p>
            )}
            {list.map((it) => (
              <GCard key={it.id} it={it} />
            ))}
          </section>
        )
      })}
    </div>
  )
}

/** True when the viewport is wider than the tablet breakpoint (side panes sit beside lists). */
export function useWide(minWidth = 1101): boolean {
  const q = `(min-width: ${minWidth}px)`
  const [wide, setWide] = useState(() => (typeof window === 'undefined' || !window.matchMedia ? true : window.matchMedia(q).matches))
  useEffect(() => {
    if (!window.matchMedia) return
    const mq = window.matchMedia(q)
    const on = () => setWide(mq.matches)
    on()
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [q])
  return wide
}
