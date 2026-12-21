/**
 * ArcLab design-system components for React, ported from the redesign's components bundle
 * (ds/arclab/components/bundle.js) plus the small building blocks every ArcSite screen in the
 * redesign repeats: segmented control, tabs, switch, progress ring, page band and drawer.
 *
 * Styling lives in ./bundle.css (al-* classes) and ./arcsite.css (screen classes). Every colour
 * comes from tokens, so each component follows the light/dark theme on `.as-root`.
 */
import { Fragment, useEffect, useRef, useState } from 'react'
import type { CSSProperties, HTMLAttributes, ReactNode, RefObject } from 'react'

/** True on a phone-sized screen (the ≤640px layout in arcsite.css). */
export function isPhone(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(max-width: 640px)').matches
}

/* ---------- StatusBadge ---------- */

export type Status = 'draft' | 'notStarted' | 'inProgress' | 'partial' | 'success' | 'failure' | 'closed' | 'removed'

export const STATUS_LABELS: Record<Status, string> = {
  draft: 'Draft',
  notStarted: 'Not started',
  inProgress: 'In progress',
  partial: 'Partial',
  success: 'Success',
  failure: 'Failure',
  closed: 'Closed',
  removed: 'Removed',
}

function StatusIcon({ status }: { status: Status }) {
  const ring = <circle cx={8} cy={8} r={5.5} fill="none" stroke="currentColor" strokeWidth={1.75} />
  switch (status) {
    case 'draft':
      return <circle cx={8} cy={8} r={5.5} fill="none" stroke="currentColor" strokeWidth={1.75} strokeDasharray="2.2 2" />
    case 'inProgress':
      return (
        <>
          {ring}
          <path d="M8 2.5a5.5 5.5 0 0 0 0 11z" fill="currentColor" />
        </>
      )
    case 'partial':
      return (
        <>
          {ring}
          <path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" />
        </>
      )
    case 'success':
      return <path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    case 'failure':
      return <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
    case 'closed':
      return (
        <>
          <rect x={3.5} y={7} width={9} height={6.5} rx={1.25} fill="currentColor" />
          <path d="M5.5 7V5.5a2.5 2.5 0 0 1 5 0V7" fill="none" stroke="currentColor" strokeWidth={1.75} />
        </>
      )
    case 'removed':
      return <path d="M3.5 8h9" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
    default:
      return ring
  }
}

export function StatusBadge({
  status,
  size = 'default',
  label,
  children,
  iconOnly,
  className,
  title,
}: {
  status: Status | string
  size?: 'compact' | 'default' | 'touch'
  label?: ReactNode
  children?: ReactNode
  iconOnly?: boolean
  className?: string
  title?: string
}) {
  const s: Status = (status in STATUS_LABELS ? status : 'notStarted') as Status
  const text = children ?? label ?? STATUS_LABELS[s]
  const aria = iconOnly ? (typeof text === 'string' ? text : STATUS_LABELS[s]) : undefined
  return (
    <span
      className={['al-status', `al-status--${s}`, `al-status--${size}`, iconOnly ? 'al-status--icon-only' : '', className ?? ''].filter(Boolean).join(' ')}
      data-status={s}
      aria-label={aria}
      title={title ?? aria}
    >
      <svg className="al-status__icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <StatusIcon status={s} />
      </svg>
      {!iconOnly && <span className="al-status__label">{text}</span>}
    </span>
  )
}

/* ---------- Card / StatCard ---------- */

export function Card({ elevated = true, className, children, ...rest }: HTMLAttributes<HTMLDivElement> & { elevated?: boolean }) {
  return (
    <div className={['al-card', elevated ? 'al-card--elevated' : '', className ?? ''].filter(Boolean).join(' ')} {...rest}>
      {children}
    </div>
  )
}

export function StatCard({ label, value, unit, source, className }: { label: string; value: ReactNode; unit?: string; source?: ReactNode; className?: string }) {
  return (
    <Card className={['al-stat', className ?? ''].filter(Boolean).join(' ')}>
      <div className="al-stat__label">{label}</div>
      <div className="al-stat__value">
        {value}
        {unit ? <span className="al-stat__unit"> {unit}</span> : null}
      </div>
      {source ? <div className="al-stat__source">{source}</div> : null}
    </Card>
  )
}

/* ---------- DataTable / GroupedTable ---------- */

export type Column<Row> = {
  key: string
  label: string
  type?: 'text' | 'id' | 'number' | 'status'
  align?: 'left' | 'center' | 'right'
  width?: number | string
  sortable?: boolean
  render?: (row: Row) => ReactNode
  /** Value used for sorting when `render` is set (defaults to row[key]). */
  sortValue?: (row: Row) => string | number | null | undefined
  statusLabels?: Partial<Record<Status, string>>
  /**
   * Where the cell goes when a phone shows each row as two short lines (ARC-839): `lead` and
   * `title` start line 1, `end` sits at its right (a status), `line` goes on line 2, `hide` is
   * left out. By default an id column leads, the first other column is the title, the first
   * status column is the end, and the rest go on line 2.
   */
  phone?: PhoneRole
  /** Show the column's label before the value on phones (on by default for number columns). */
  phoneLabel?: boolean
}

export type PhoneRole = 'lead' | 'title' | 'end' | 'line' | 'hide'

/** Each column's place in a phone row; see Column.phone. */
function phoneRoles<Row>(columns: Column<Row>[]): PhoneRole[] {
  let title = columns.some((c) => c.phone === 'title')
  let end = columns.some((c) => c.phone === 'end')
  let lead = columns.some((c) => c.phone === 'lead')
  return columns.map((c, i) => {
    if (c.phone) return c.phone
    if (!title && !lead && i === 0 && c.type === 'id' && columns.length > 1) {
      lead = true
      return 'lead'
    }
    if (!title) {
      title = true
      return 'title'
    }
    if (!end && c.type === 'status') {
      end = true
      return 'end'
    }
    return 'line'
  })
}

function phoneAttrs<Row>(c: Column<Row>, role: PhoneRole) {
  const label = c.phoneLabel ?? (c.type === 'number' && role === 'line')
  return { 'data-ph': role, 'data-ph-label': label && c.label ? c.label : undefined }
}

function cmp(a: unknown, b: unknown) {
  if (a == null || a === '') return 1
  if (b == null || b === '') return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b), undefined, { numeric: true })
}

function tdClass<Row>(c: Column<Row>) {
  return ['al-td', (c.type === 'id' || c.type === 'number') && 'al-mono', (c.type === 'number' || c.align === 'right') && 'al-right', c.align === 'center' && 'al-center']
    .filter(Boolean)
    .join(' ')
}
function thClass<Row>(c: Column<Row>) {
  return ['al-th', (c.type === 'number' || c.align === 'right') && 'al-right', c.align === 'center' && 'al-center'].filter(Boolean).join(' ')
}

function cellOf<Row>(c: Column<Row>, row: Row): ReactNode {
  if (c.render) return c.render(row)
  const v = (row as Record<string, unknown>)[c.key]
  if (c.type === 'status') return <StatusBadge status={String(v)} size="compact" label={c.statusLabels?.[v as Status]} />
  return v == null ? '' : String(v)
}

export function DataTable<Row>({
  columns,
  rows,
  getRowId,
  selectable,
  selected,
  onSelectionChange,
  bulkActions,
  defaultSort,
  caption,
  className,
  onRowClick,
  activeRowId,
  empty,
  phoneRows = true,
}: {
  columns: Column<Row>[]
  rows: Row[]
  getRowId?: (row: Row) => string | number
  selectable?: boolean
  selected?: Array<string | number>
  onSelectionChange?: (ids: Array<string | number>) => void
  bulkActions?: { label: string; onClick: (ids: Array<string | number>) => void }[]
  defaultSort?: { key: string; dir: 'asc' | 'desc' }
  caption?: string
  className?: string
  /** Click a row to open it (ignored when `selectable`). */
  onRowClick?: (row: Row) => void
  activeRowId?: string | number | null
  empty?: ReactNode
  /** On phones, show each row as two short lines instead of a wide table (default on). */
  phoneRows?: boolean
}) {
  const idOf = getRowId ?? ((r: Row) => (r as unknown as { id: string | number }).id)
  const roles = phoneRoles(columns)
  const [selU, setSelU] = useState<Array<string | number>>([])
  const sel = selected ?? selU
  const setSel = (n: Array<string | number>) => {
    if (!selected) setSelU(n)
    onSelectionChange?.(n)
  }
  const [sort, setSort] = useState(defaultSort ?? null)
  const list = rows.slice()
  if (sort) {
    const col = columns.find((c) => c.key === sort.key)
    const val = (r: Row) => (col?.sortValue ? col.sortValue(r) : (r as Record<string, unknown>)[sort.key])
    list.sort((a, b) => cmp(val(a), val(b)) * (sort.dir === 'desc' ? -1 : 1))
  }
  const toggle = (id: string | number) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : sel.concat([id]))
  return (
    <div className={['al-table-wrap', className ?? ''].filter(Boolean).join(' ')}>
      {selectable && sel.length > 0 && (
        <div className="al-bulkbar" role="toolbar" aria-label="Bulk actions">
          <span className="al-bulkbar__count">{sel.length} selected</span>
          <span className="al-bulkbar__actions">
            {(bulkActions ?? []).map((a, i) => (
              <Fragment key={a.label}>
                {i > 0 && <span aria-hidden="true"> · </span>}
                <button type="button" className="al-bulkbar__btn" onClick={() => a.onClick(sel.slice())}>
                  {a.label}
                </button>
              </Fragment>
            ))}
          </span>
          <button type="button" className="al-bulkbar__btn al-bulkbar__clear" onClick={() => setSel([])}>
            Clear
          </button>
        </div>
      )}
      <div className="al-table-scroll">
        <table className={phoneRows ? 'al-table al-table--rows' : 'al-table'}>
          {caption && <caption className="al-sr">{caption}</caption>}
          <thead>
            <tr>
              {columns.map((c) => {
                const active = sort && sort.key === c.key
                return (
                  <th
                    key={c.key}
                    scope="col"
                    className={thClass(c)}
                    style={c.width ? { width: c.width } : undefined}
                    aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  >
                    {c.sortable === false ? (
                      c.label
                    ) : (
                      <button
                        type="button"
                        className="al-th__sort"
                        onClick={() => setSort(active ? { key: c.key, dir: sort!.dir === 'asc' ? 'desc' : 'asc' } : { key: c.key, dir: 'asc' })}
                      >
                        {c.label}
                        <span className="al-th__arrow" aria-hidden="true">
                          {active ? (sort!.dir === 'asc' ? '▲' : '▼') : ''}
                        </span>
                      </button>
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {list.length === 0 && empty ? (
              <tr className="al-tr">
                <td className="al-td muted" colSpan={columns.length} style={{ padding: 20, textAlign: 'center' }}>
                  {empty}
                </td>
              </tr>
            ) : null}
            {list.map((row) => {
              const id = idOf(row)
              const on = sel.includes(id)
              const clickable = selectable || !!onRowClick
              return (
                <tr
                  key={id}
                  className={[
                    'al-tr',
                    clickable && 'al-tr--selectable',
                    (on || (activeRowId != null && activeRowId === id)) && 'al-tr--selected',
                    (row as { removed?: boolean }).removed && 'al-row--removed',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={
                    selectable
                      ? (e) => {
                          if ((e.target as HTMLElement).tagName !== 'INPUT') toggle(id)
                        }
                      : onRowClick
                        ? (e) => {
                            const t = e.target as HTMLElement
                            if (t.closest('a,button,input,select,textarea')) return
                            onRowClick(row)
                          }
                        : undefined
                  }
                >
                  {columns.map((c, ci) => (
                    <td key={c.key} className={tdClass(c)} {...phoneAttrs(c, roles[ci])}>
                      {ci === 0 && selectable ? (
                        <input type="checkbox" className="al-sr" checked={on} onChange={() => toggle(id)} aria-label={`Select ${String(id)}`} />
                      ) : null}
                      {cellOf(c, row)}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function GroupedTable<Row>({
  columns,
  groups,
  getRowId,
  defaultExpanded,
  caption,
  className,
  onRowClick,
  phoneRows = true,
}: {
  columns: Column<Row>[]
  groups: { id: string; label: ReactNode; rows: Row[]; count?: number }[]
  getRowId?: (row: Row) => string | number
  defaultExpanded?: string[]
  caption?: string
  className?: string
  onRowClick?: (row: Row) => void
  /** On phones, show each row as two short lines instead of a wide table (default on). */
  phoneRows?: boolean
}) {
  const idOf = getRowId ?? ((r: Row) => (r as unknown as { id: string | number }).id)
  const roles = phoneRoles(columns)
  const [open, setOpen] = useState<string[]>(defaultExpanded ?? (groups[0] ? [groups[0].id] : []))
  const flip = (id: string) => setOpen(open.includes(id) ? open.filter((x) => x !== id) : open.concat([id]))
  return (
    <div className={['al-table-wrap', 'al-table-wrap--grouped', className ?? ''].filter(Boolean).join(' ')}>
      <div className="al-table-scroll">
        <table className={phoneRows ? 'al-table al-table--rows' : 'al-table'}>
          {caption && <caption className="al-sr">{caption}</caption>}
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className={thClass(c)} style={c.width ? { width: c.width } : undefined}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const isOpen = open.includes(g.id)
              const n = g.count ?? g.rows.length
              return (
                <Fragment key={g.id}>
                  <tr className="al-group">
                    <th scope="rowgroup" colSpan={columns.length} className="al-group__cell">
                      <button type="button" className="al-group__btn" aria-expanded={isOpen} onClick={() => flip(g.id)}>
                        <svg className={'al-caret' + (isOpen ? ' al-caret--open' : '')} viewBox="0 0 16 16" aria-hidden="true">
                          <path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        <span className="al-group__label">{g.label}</span>
                        <span className="al-group__count">
                          {n} {n === 1 ? 'item' : 'items'}
                        </span>
                      </button>
                    </th>
                  </tr>
                  {isOpen &&
                    g.rows.map((row) => (
                      <tr
                        key={`${g.id}-${idOf(row)}`}
                        className={['al-tr', 'al-tr--child', onRowClick && 'al-tr--selectable'].filter(Boolean).join(' ')}
                        onClick={onRowClick ? () => onRowClick(row) : undefined}
                      >
                        {columns.map((c, ci) => (
                          <td key={c.key} className={tdClass(c)} {...phoneAttrs(c, roles[ci])}>
                            {cellOf(c, row)}
                          </td>
                        ))}
                      </tr>
                    ))}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/* ---------- Small controls used across screens ---------- */

/** Segmented control (`.seg`): one option on at a time. */
export function Seg<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: Array<{ value: T; label: ReactNode; count?: number }>
  value: T
  onChange: (v: T) => void
  label?: string
  className?: string
}) {
  return (
    <div className={['seg', className ?? ''].filter(Boolean).join(' ')} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className={'seg-btn' + (o.value === value ? ' on' : '')} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count != null && <span className="cnt-chip">{o.count}</span>}
        </button>
      ))}
    </div>
  )
}

/** Underlined tabs (`.tab`). */
export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: Array<{ value: T; label: ReactNode }>; value: T; onChange: (v: T) => void; label?: string }) {
  return (
    <div role="tablist" aria-label={label} style={{ display: 'flex', flexWrap: 'wrap', borderBottom: '1px solid var(--neutrals-lightmode-light-mode-Border)' }}>
      {tabs.map((t) => (
        <button key={t.value} type="button" role="tab" aria-selected={t.value === value} className={'tab' + (t.value === value ? ' on' : '')} onClick={() => onChange(t.value)}>
          {t.label}
        </button>
      ))}
    </div>
  )
}

/** On/off switch (`.switch`). */
export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={'switch' + (on ? ' on' : '')}
      style={disabled ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
      onClick={() => !disabled && onChange(!on)}
    />
  )
}

/** Circular progress ring used for deliverables. */
export function Ring({ pct, size = 64, stroke = 7, label }: { pct: number; size?: number; stroke?: number; label?: ReactNode }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const p = Math.max(0, Math.min(100, pct))
  return (
    <span className="ring-wrap" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" className="ring-track" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          className="ring-val"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${((c * p) / 100).toFixed(1)} ${c.toFixed(1)}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span>{label ?? `${Math.round(p)}%`}</span>
    </span>
  )
}

/** Horizontal progress bar (`.bar`). */
export function Bar({ pct, style }: { pct: number; style?: CSSProperties }) {
  return (
    <div className="bar" style={style} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  )
}

/** Right-side details drawer used by list screens (`.drawer`). */
export function Drawer({ title, sub, onClose, children, footer, width = 460 }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  return (
    <>
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 34, background: 'rgba(20,23,24,.25)' }} />
      <aside
        className="drawer surface"
        role="dialog"
        aria-label={typeof title === 'string' ? title : undefined}
        style={{ position: 'fixed', top: 80, right: 16, bottom: 16, width, maxWidth: 'calc(100vw - 32px)', zIndex: 35, display: 'flex', flexDirection: 'column', gap: 16, overflow: 'hidden', padding: 0 }}
      >
        <div className="side-head" style={{ padding: '16px 20px 12px' }}>
          <div className="stack-s" style={{ gap: 2, minWidth: 0 }}>
            <h2 className="h2" style={{ overflowWrap: 'anywhere' }}>
              {title}
            </h2>
            {sub && <span className="muted">{sub}</span>}
          </div>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        <div className="stack" style={{ flex: 1, overflow: 'auto', padding: '0 20px 20px' }}>
          {children}
        </div>
        {footer && (
          <div className="row" style={{ padding: '12px 20px', borderTop: '1px solid var(--neutrals-lightmode-light-mode-Subtle)', justifyContent: 'flex-end' }}>
            {footer}
          </div>
        )}
      </aside>
    </>
  )
}

/** Centred modal (`.ba-modal`). */
export function Modal({ title, step, onClose, children, footer, hint, width }: { title: ReactNode; step?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; hint?: ReactNode; width?: number }) {
  return (
    <>
      <div className="ba-back" onClick={onClose} />
      <section className="ba-modal" role="dialog" aria-label={typeof title === 'string' ? title : undefined} style={width ? { width: `min(${width}px, calc(100vw - 32px))` } : undefined}>
        <header className="ba-head">
          <h2>{title}</h2>
          <span className="ba-step">{step}</span>
          <button type="button" className="ba-x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="ba-body">{children}</div>
        {(footer || hint) && (
          <footer className="ba-foot">
            <span className="ba-hint">{hint}</span>
            {footer}
          </footer>
        )}
      </section>
    </>
  )
}

/** Labelled form field (`.field`). */
export function Field({ label, children, hint, htmlFor }: { label: ReactNode; children: ReactNode; hint?: ReactNode; htmlFor?: string }) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <span className="muted">{hint}</span>}
    </div>
  )
}

/** Info / warning banner (`.notice`). */
export function Notice({ children, warn, style, className }: { children: ReactNode; warn?: boolean; style?: CSSProperties; className?: string }) {
  return (
    <div className={'notice' + (warn ? ' warn' : '') + (className ? ' ' + className : '')} style={style} role={warn ? 'alert' : 'status'}>
      <Icon name={warn ? 'alert' : 'info'} size={18} />
      <div style={{ minWidth: 0 }}>{children}</div>
    </div>
  )
}

/** Empty / loading / error placeholder inside a surface. */
export function EmptyState({ children, tone }: { children: ReactNode; tone?: 'error' }) {
  return (
    <div className="muted" style={{ padding: '28px 16px', textAlign: 'center', color: tone === 'error' ? '#d64545' : undefined }}>
      {children}
    </div>
  )
}

/* ---------- Icons (the redesign's 20px line icons) ---------- */

const ICONS: Record<string, ReactNode> = {
  dashboard: (
    <>
      <rect x="3" y="3" width="6" height="7" rx="1.5" />
      <rect x="11" y="3" width="6" height="4" rx="1.5" />
      <rect x="11" y="9" width="6" height="8" rx="1.5" />
      <rect x="3" y="12" width="6" height="5" rx="1.5" />
    </>
  ),
  prearc: (
    <>
      <circle cx="4.5" cy="5" r="2" />
      <circle cx="15.5" cy="10" r="2" />
      <circle cx="4.5" cy="15" r="2" />
      <path d="M6.5 5h3a2 2 0 0 1 2 2v1M6.5 15h3a2 2 0 0 0 2-2v-1M11.5 10h2" />
    </>
  ),
  todo: (
    <>
      <rect x="3" y="3" width="14" height="14" rx="2.5" />
      <path d="m7 10 2 2 4-4.5" />
    </>
  ),
  deliverables: <path d="M5 17V3.5M5 4h10l-2 3.5L15 11H5" />,
  activities: (
    <>
      <rect x="3" y="4" width="14" height="13" rx="2" />
      <path d="M3 8h14M7 2.5v3M13 2.5v3" />
    </>
  ),
  checklists: (
    <>
      <path d="M8 5h9M8 10h9M8 15h9" />
      <path d="m3 5 1 1 2-2M3 10l1 1 2-2M3 15l1 1 2-2" />
    </>
  ),
  issues: (
    <>
      <path d="M10 3 2.5 16.5h15L10 3Z" />
      <path d="M10 8v4M10 14.2v.01" />
    </>
  ),
  submittals: (
    <>
      <path d="M5 2.5h7l3.5 3.5V17.5H5Z" />
      <path d="M12 2.5V6h3.5M7.5 12l2 2 3.5-4" />
    </>
  ),
  lessons: <path d="M7.5 14.5h5M8 17h4M10 2.5a5 5 0 0 0-3 9c.6.5 1 1.2 1 2h4c0-.8.4-1.5 1-2a5 5 0 0 0-3-9Z" />,
  jointpacks: (
    <>
      <path d="M3 6.5h3l1.5-2h5L14 6.5h3v10H3Z" />
      <circle cx="10" cy="11" r="3" />
    </>
  ),
  tamperseals: (
    <>
      <path d="M10 2.5 16 5v5c0 3.5-2.6 6.2-6 7.5-3.4-1.3-6-4-6-7.5V5l6-2.5Z" />
      <path d="M10 7v3.5M10 13v.01" />
    </>
  ),
  rtft: (
    <>
      <rect x="4" y="3" width="12" height="15" rx="2" />
      <path d="M7.5 3V2h5v1M7 10l2 2 4-4" />
    </>
  ),
  attributes: (
    <>
      <path d="M3 3h7l7 7-7 7-7-7Z" />
      <circle cx="7" cy="7" r="1.3" />
    </>
  ),
  neta: (
    <>
      <rect x="3" y="3" width="14" height="14" rx="2" />
      <path d="M3 8h14M3 12.5h14M8 8v9" />
    </>
  ),
  equipment: (
    <>
      <rect x="3" y="3" width="14" height="14" rx="1.5" />
      <path d="M7.7 3v14M12.3 3v14M3 7.7h14M3 12.3h14" />
    </>
  ),
  switch: <path d="M4 7h11l-3-3M16 13H5l3 3" />,
  settings: (
    <>
      <circle cx="10" cy="10" r="2.5" />
      <path d="M10 2.5v2M10 15.5v2M17.5 10h-2M4.5 10h-2M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4M15.3 15.3l-1.4-1.4M6.1 6.1 4.7 4.7" />
    </>
  ),
  logout: <path d="M8 3H4v14h4M13 6l4 4-4 4M17 10H8" />,
  plus: <path d="M10 4v12M4 10h12" />,
  chevronDown: <path d="m6 8 4 4 4-4" />,
  chevronLeft: <path d="m12 4-6 6 6 6" />,
  chevronRight: <path d="m8 4 6 6-6 6" />,
  close: <path d="M5 5l10 10M15 5 5 15" />,
  search: (
    <>
      <circle cx="9" cy="9" r="5.5" />
      <path d="m13.5 13.5 3.5 3.5" />
    </>
  ),
  refresh: <path d="M16 10a6 6 0 1 1-1.8-4.3M16 3.5v3.2h-3.2" />,
  external: <path d="M11 3h6v6M17 3l-8 8M8 5H4v11h11v-4" />,
  download: <path d="M10 3v10M6 9l4 4 4-4M4 17h12" />,
  upload: <path d="M10 13V3M6 7l4-4 4 4M4 17h12" />,
  camera: (
    <>
      <path d="M3 6.5h3l1.5-2h5L14 6.5h3v10H3Z" />
      <circle cx="10" cy="11" r="3" />
    </>
  ),
  trash: <path d="M4 6h12M8 6V4h4v2M6 6l1 11h6l1-11" />,
  edit: <path d="M13.5 3.5l3 3L7 16H4v-3z" />,
  check: <path d="m4 10.5 4 4 8-9" />,
  info: (
    <>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 9v5M10 6.2v.01" />
    </>
  ),
  alert: (
    <>
      <path d="M10 3 2.5 16.5h15L10 3Z" />
      <path d="M10 8v4M10 14.2v.01" />
    </>
  ),
  sun: (
    <>
      <circle cx="10" cy="10" r="3.5" />
      <path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M4.3 15.7l1.4-1.4M14.3 5.7l1.4-1.4" />
    </>
  ),
  moon: <path d="M16.5 12.2A7 7 0 0 1 7.8 3.5a7 7 0 1 0 8.7 8.7Z" />,
  users: (
    <>
      <circle cx="7.5" cy="7" r="2.8" />
      <path d="M2.5 16.5c.6-2.8 2.6-4.3 5-4.3s4.4 1.5 5 4.3M13 4.5a2.6 2.6 0 0 1 0 5M14.5 12.5c1.6.5 2.6 1.8 3 4" />
    </>
  ),
  filter: <path d="M3 4h14l-5.5 6.5V16l-3-1.5v-4Z" />,
  calendar: (
    <>
      <rect x="3" y="4" width="14" height="13" rx="2" />
      <path d="M3 8h14M7 2.5v3M13 2.5v3" />
    </>
  ),
  list: <path d="M7 5h10M7 10h10M7 15h10M3.5 5h.01M3.5 10h.01M3.5 15h.01" />,
  board: (
    <>
      <rect x="3" y="3" width="4" height="14" rx="1" />
      <rect x="8.5" y="3" width="4" height="9" rx="1" />
      <rect x="14" y="3" width="3" height="11" rx="1" />
    </>
  ),
  grid: (
    <>
      <rect x="3" y="3" width="6" height="6" rx="1" />
      <rect x="11" y="3" width="6" height="6" rx="1" />
      <rect x="3" y="11" width="6" height="6" rx="1" />
      <rect x="11" y="11" width="6" height="6" rx="1" />
    </>
  ),
  link: <path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2L10 5.8M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l1.1-1.1" />,
  mail: (
    <>
      <rect x="2.5" y="4.5" width="15" height="11" rx="2" />
      <path d="m3 5.5 7 5.5 7-5.5" />
    </>
  ),
  play: <path d="M6 4v12l10-6z" />,
}

export type IconName = keyof typeof ICONS

export function Icon({ name, size = 20, strokeWidth = 1.6, style }: { name: string; size?: number; strokeWidth?: number; style?: CSSProperties }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flex: 'none', ...style }}
    >
      {ICONS[name] ?? ICONS.info}
    </svg>
  )
}

/* ---------- Page band ---------- */

/** True when a tools box holds a search or filter that is on (so the closed box can say so). */
function toolsActive(box: HTMLElement): boolean {
  if (box.matches('[data-m-active="true"]') || box.querySelector('[data-m-active="true"]')) return true
  const texts = box.querySelectorAll<HTMLInputElement>('input[type="search"], input[type="text"], input:not([type])')
  if (Array.from(texts).some((i) => i.value.trim() !== '')) return true
  // A filter select whose first option is "All …" (or blank) and something else is picked.
  return Array.from(box.querySelectorAll<HTMLSelectElement>('select')).some((s) => {
    const first = s.options[0]
    return s.selectedIndex > 0 && !!first && (first.value === '' || /^(all|any)\b/i.test(first.text.trim()))
  })
}

/**
 * Phone "Search & filters" box (ARC-839, like LaunchPad ARC-837). A screen marks its search,
 * filters, view switch, stats and hint banners with the `m-tools` class. On phones those stay
 * hidden, with the band's own buttons, until the band's Search & filters button opens them, so
 * the content starts right under the title. A green dot on the button means a search or filter
 * is on. The box closes again when the screen changes. Desktop and tablet are unchanged.
 */
function usePhoneTools(band: RefObject<HTMLDivElement | null>) {
  const [hasTools, setHasTools] = useState(false)
  const [active, setActive] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const el = band.current
    if (!el || typeof MutationObserver === 'undefined') return
    const scope: HTMLElement = el.closest('.app-main') ?? document.body
    let raf = 0
    const check = () => {
      raf = 0
      const boxes = Array.from(scope.querySelectorAll<HTMLElement>('.m-tools'))
      setHasTools(boxes.length > 0)
      setActive(boxes.some(toolsActive))
    }
    const soon = () => {
      if (!raf) raf = requestAnimationFrame(check)
    }
    check()
    const mo = new MutationObserver(soon)
    mo.observe(scope, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-m-active', 'value'] })
    document.addEventListener('input', soon, true)
    document.addEventListener('change', soon, true)
    document.addEventListener('click', soon, true)
    return () => {
      mo.disconnect()
      document.removeEventListener('input', soon, true)
      document.removeEventListener('change', soon, true)
      document.removeEventListener('click', soon, true)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [band])
  useEffect(() => {
    document.body.classList.toggle('as-tools-open', open)
    return () => document.body.classList.remove('as-tools-open')
  }, [open])
  return { hasTools, active, open, setOpen }
}

/**
 * The green title band at the top of every screen: module tile, overline, title, description,
 * and the screen's main actions on the right. On phones it is one slim line, and screens with
 * `m-tools` parts get the Search & filters button (see usePhoneTools).
 */
export function PageBand({ icon, over, title, desc, actions }: { icon: string; over: ReactNode; title: ReactNode; desc?: ReactNode; actions?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const tools = usePhoneTools(ref)
  return (
    <div
      ref={ref}
      className={'page-band' + (tools.hasTools ? ' has-tools' : '')}
      style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '20px 24px', borderRadius: 12 }}
    >
      <div className="band-main" style={{ display: 'flex', alignItems: 'center', gap: 16, maxWidth: 820 }}>
        <span className="mod-tile" aria-hidden="true" style={{ width: 52, height: 52, borderRadius: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
          <Icon name={icon} size={26} />
        </span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span className="band-over">{over}</span>
          <h1 style={{ margin: 0, fontSize: 32, lineHeight: 1.3, fontWeight: 600 }}>{title}</h1>
          {desc && (
            <p className="band-desc" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
              {desc}
            </p>
          )}
        </div>
      </div>
      {tools.hasTools && (
        <button type="button" className={'m-tools-btn' + (tools.open ? ' on' : '')} aria-expanded={tools.open} onClick={() => tools.setOpen(!tools.open)}>
          <Icon name="filter" size={16} />
          <span>Search &amp; filters</span>
          {tools.active && <span className="m-tools-dot" title="A search or filter is on" />}
          <Icon name="chevronDown" size={14} style={{ transform: tools.open ? 'rotate(180deg)' : undefined, transition: 'transform .15s ease' }} />
        </button>
      )}
      {actions && (
        <div className="band-actions" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          {actions}
        </div>
      )}
    </div>
  )
}
