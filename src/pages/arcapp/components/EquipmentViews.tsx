import { Fragment, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { EqPhaseRule, EquipmentTrackerConfig } from '../../../lib/api'
import { Icon, StatusBadge } from '../../../arclab/ui'
import {
  badgeTone,
  itemBadgeStatus,
  parseStackedCell,
  phaseBadgeStatus,
  phaseCount,
  type CardItem,
  type CellType,
  type EqAsset,
  type MaxCols,
  type PhaseLevel,
} from '../lib/equipmentTracker'
import { phaseTitle } from './EquipmentStatusBoard'

/** Rows drawn per table before "Show more" — tables with every asset are slow on a big site. */
const TABLE_PAGE = 200

function useShownRows(dep: unknown) {
  const [shown, setShown] = useState(TABLE_PAGE)
  useEffect(() => setShown(TABLE_PAGE), [dep])
  return [shown, () => setShown((n) => n + TABLE_PAGE)] as const
}

function MoreRows({ total, shown, onMore }: { total: number; shown: number; onMore: () => void }) {
  if (total <= shown) return null
  return (
    <button type="button" className="btn btn-outline" style={{ alignSelf: 'flex-start' }} onClick={onMore}>
      Show {Math.min(TABLE_PAGE, total - shown)} more of {total - shown} assets
    </button>
  )
}

function Ref({ id, link }: { id: string; link: string }) {
  if (!link) return <>{id}</>
  return (
    <a href={link} target="_blank" rel="noreferrer" className="link-btn" onClick={(e) => e.stopPropagation()} title="Open in CxAlloy">
      {id}
    </a>
  )
}

function AssetCell({ a, onSelect }: { a: EqAsset; onSelect: (id: string) => void }) {
  return (
    <td className="frz">
      <button
        type="button"
        className="mx-tag"
        onClick={(e) => {
          e.stopPropagation()
          onSelect(a.id)
        }}
      >
        {a.card.asset || '(no tag)'}
      </button>
    </td>
  )
}

type TableProps = {
  assets: EqAsset[]
  levels: PhaseLevel[]
  showIssues: boolean
  config: EquipmentTrackerConfig
  selectedId: string | null
  onSelect: (id: string) => void
}

/** "Checklists" view: each level's gate checklist(s) and how many supporting checklists or tests
 * are still open, plus open issue counts. */
export function EquipmentChecklistsView({ assets, levels, showIssues, config, selectedId, onSelect }: TableProps) {
  const [shown, more] = useShownRows(assets)
  const h = config.customHeaders
  return (
    <>
      <div className="eqv-box">
        <table className="eqt">
          <caption className="dd-sr">Checklists by asset</caption>
          <thead>
            <tr>
              <th className="frz" rowSpan={2}>
                Asset
              </th>
              <th rowSpan={2}>{h.areaPrefix || 'Area'}</th>
              {levels.map((l) => (
                <th key={l} className="grp" colSpan={2}>
                  {phaseTitle(l, config)}
                </th>
              ))}
              {showIssues && (
                <th className="grp" colSpan={2}>
                  {h.issPhase || 'Issues'}
                </th>
              )}
            </tr>
            <tr>
              {levels.map((l) => (
                <Fragment key={l}>
                  <th className="sub">Gate</th>
                  <th className="sub">Open</th>
                </Fragment>
              ))}
              {showIssues && (
                <>
                  <th className="sub">Gating</th>
                  <th className="sub">Non-gating</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {assets.length === 0 && (
              <tr>
                <td colSpan={2 + levels.length * 2 + (showIssues ? 2 : 0)} className="muted" style={{ padding: 20 }}>
                  No assets match the current filters.
                </td>
              </tr>
            )}
            {assets.slice(0, shown).map((a) => (
              <tr key={a.id} className={'click' + (a.id === selectedId ? ' sel' : '')} onClick={() => onSelect(a.id)}>
                <AssetCell a={a} onSelect={onSelect} />
                <td className="muted">{a.card.area}</td>
                {levels.map((l) => {
                  const p = a.card.phases.find((x) => x.level === l)
                  if (!p || !p.applicable)
                    return (
                      <Fragment key={l}>
                        <td>
                          <span className="na">{p?.status && p.status !== 'N/A' ? p.status : 'N/A'}</span>
                        </td>
                        <td />
                      </Fragment>
                    )
                  const open = p.openSupport.length
                  return (
                    <Fragment key={l}>
                      <td>
                        {p.gates.length === 0 ? (
                          <span className={'ck2-sum ' + badgeTone(phaseBadgeStatus(p))}>{p.status}</span>
                        ) : (
                          <span className="row" style={{ gap: 4, flexWrap: 'nowrap', justifyContent: 'center' }}>
                            {p.gates.map((g, i) => (
                              <span key={g.id + i} className="ck2-tile" title={g.status}>
                                <span className="ck2-id">
                                  <Ref id={g.id} link={g.link} />
                                </span>
                                <span className={'ck2-st ' + badgeTone(itemBadgeStatus(l, g.status, config))}>{g.status || 'Unknown'}</span>
                              </span>
                            ))}
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={'ck2-sum ' + (p.totalSupport === 0 ? 'idle' : open ? 'warn' : 'ok')}>
                          {p.totalSupport === 0 ? 'None' : open ? `${open} open` : 'None open'}
                        </span>
                      </td>
                    </Fragment>
                  )
                })}
                {showIssues && (
                  <>
                    <td>
                      <span className={'ck2-sum ' + (a.card.openGatingIssues.length ? 'bad' : 'ok')} title={a.card.openGatingIssues.map((i) => i.id).join(', ')}>
                        {a.card.openGatingIssues.length}
                      </span>
                    </td>
                    <td>
                      <span className={'ck2-sum ' + (a.card.openNonGatingIssues.length ? 'warn' : 'ok')} title={a.card.openNonGatingIssues.map((i) => i.id).join(', ')}>
                        {a.card.openNonGatingIssues.length}
                      </span>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <MoreRows total={assets.length} shown={shown} onMore={more} />
      <span className="muted">Each level shows its gate checklist and how many supporting checklists or tests are still open. Pick an asset to open its details.</span>
    </>
  )
}

export type Expanded = Record<'l2' | 'l3' | 'l4' | 'iss', boolean>

/** One support/issue cell when a level is expanded — the sheet's "id (status)" pair, colored by
 * this project's System Config status colors, like the old grid. */
function StackedTile({ val, link, type, config, phaseRules }: { val?: string; link?: string; type: CellType; config: EquipmentTrackerConfig; phaseRules: EqPhaseRule[] }) {
  const cell = parseStackedCell(val, link, type, config, phaseRules)
  if (!cell) return <span className="muted">—</span>
  return (
    <span className="ck2-tile">
      <span className="ck2-id">
        <Ref id={cell.id} link={cell.link} />
      </span>
      <span className="ck2-st" style={cell.style}>
        {cell.status}
      </span>
    </span>
  )
}

function GateIds({ items }: { items: CardItem[] }) {
  if (!items.length) return <span className="muted">—</span>
  return (
    <span className="mono">
      {items.map((g, i) => (
        <Fragment key={g.id + i}>
          {i > 0 && ', '}
          <Ref id={g.id} link={g.link} />
        </Fragment>
      ))}
    </span>
  )
}

/**
 * "Matrix" view — the successor of the old LaunchPad-style grid: grouped L2/L3/L4/Issues headers,
 * sticky first column, a value filter on each column (Asset, Area, Status, Gate CL, open gating
 * issues) and per-level "+" to show every supporting checklist/test or issue as its own column.
 */
export function EquipmentMatrixView({
  assets,
  levels,
  showIssues,
  config,
  phaseRules,
  maxCols,
  expanded,
  onToggleExpand,
  filterIcon,
  selectedId,
  onSelect,
}: TableProps & {
  phaseRules: EqPhaseRule[]
  maxCols: MaxCols
  expanded: Expanded
  onToggleExpand: (k: keyof Expanded) => void
  /** Renders the column-filter button for filter column `col` (0 Asset … 8 open issues). */
  filterIcon: (col: number) => ReactNode
}) {
  const [shown, more] = useShownRows(assets)
  const h = config.customHeaders
  const levelInfo = useMemo(
    () =>
      levels.map((l) => {
        const k = l.toLowerCase() as 'l2' | 'l3' | 'l4'
        const gateShown = config[`show${l}Gate` as 'showL2Gate'] !== false
        const suppEnabled = config[`show${l}Supp` as 'showL2Supp'] !== false && maxCols[k] > 0
        const supp = suppEnabled && expanded[k] ? maxCols[k] : 0
        const statusCol = l === 'L2' ? 3 : l === 'L3' ? 5 : 7
        return {
          l,
          k,
          gateShown,
          suppEnabled,
          supp,
          statusCol,
          gateCol: statusCol - 1,
          gateLabel: (l === 'L2' ? h.l2Gate : l === 'L3' ? h.l3Gate : h.l4Gate) || 'Gate CL',
          statusLabel: (l === 'L2' ? h.l2Status : l === 'L3' ? h.l3Status : h.l4Status) || 'Status',
          span: 2 + (gateShown ? 1 : 0) + supp,
        }
      }),
    [levels, config, maxCols, expanded, h],
  )
  const issSupp = showIssues && expanded.iss ? maxCols.iss : 0
  const totalCols = 2 + levelInfo.reduce((n, x) => n + x.span, 0) + (showIssues ? 2 + issSupp : 0)

  const expandBtn = (k: keyof Expanded, n: number, label: string) => (
    <button
      type="button"
      className="mini-btn"
      style={{ marginLeft: 8, minHeight: 24, padding: '0 8px', background: 'transparent', color: 'inherit', borderColor: 'rgba(255,255,255,.4)' }}
      aria-expanded={expanded[k]}
      onClick={() => onToggleExpand(k)}
      title={expanded[k] ? `Hide the ${n} ${label} columns` : `Show each of up to ${n} ${label} as its own column`}
    >
      {expanded[k] ? '−' : '+'} {label}
    </button>
  )

  return (
    <>
      <div className="eqv-box">
        <table className="eqt">
          <caption className="dd-sr">Equipment status matrix</caption>
          <thead>
            <tr>
              <th className="frz" rowSpan={2}>
                <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                  Asset {filterIcon(0)}
                </span>
              </th>
              <th rowSpan={2}>
                <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                  {h.areaPrefix || 'Area'} {filterIcon(1)}
                </span>
              </th>
              {levelInfo.map((x) => (
                <th key={x.l} className="grp" colSpan={x.span}>
                  {phaseTitle(x.l, config)}
                  {x.suppEnabled && expandBtn(x.k, maxCols[x.k], x.l === 'L4' ? 'tests' : 'CHKs')}
                </th>
              ))}
              {showIssues && (
                <th className="grp" colSpan={2 + issSupp}>
                  {h.issPhase || 'Issues'}
                  {maxCols.iss > 0 && expandBtn('iss', maxCols.iss, 'issues')}
                </th>
              )}
            </tr>
            <tr>
              {levelInfo.map((x) => (
                <Fragment key={x.l}>
                  <th className="sub">
                    <span className="row" style={{ gap: 4, flexWrap: 'nowrap', justifyContent: 'center' }}>
                      {x.statusLabel} {filterIcon(x.statusCol)}
                    </span>
                  </th>
                  {x.gateShown && (
                    <th className="sub">
                      <span className="row" style={{ gap: 4, flexWrap: 'nowrap', justifyContent: 'center' }}>
                        {x.gateLabel} {filterIcon(x.gateCol)}
                      </span>
                    </th>
                  )}
                  <th className="sub">Done</th>
                  {Array.from({ length: x.supp }).map((_, i) => (
                    <th key={i} className="sub">
                      Supp {i + 1}
                    </th>
                  ))}
                </Fragment>
              ))}
              {showIssues && (
                <>
                  <th className="sub">
                    <span className="row" style={{ gap: 4, flexWrap: 'nowrap', justifyContent: 'center' }}>
                      Gating {filterIcon(8)}
                    </span>
                  </th>
                  <th className="sub">Non-gating</th>
                  {Array.from({ length: issSupp }).map((_, i) => (
                    <th key={i} className="sub">
                      Iss {i + 1}
                    </th>
                  ))}
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {assets.length === 0 && (
              <tr>
                <td colSpan={totalCols} className="muted" style={{ padding: 20 }}>
                  No assets match the current filters.
                </td>
              </tr>
            )}
            {assets.slice(0, shown).map((a) => (
              <tr key={a.id} className={'click' + (a.id === selectedId ? ' sel' : '')} onClick={() => onSelect(a.id)}>
                <AssetCell a={a} onSelect={onSelect} />
                <td className="muted">{a.card.area || 'N/A'}</td>
                {levelInfo.map((x) => {
                  const p = a.card.phases.find((ph) => ph.level === x.l)
                  const type: CellType = x.l === 'L4' ? 'test' : 'checklist'
                  return (
                    <Fragment key={x.l}>
                      <td>{p ? <StatusBadge status={phaseBadgeStatus(p)} label={p.status} size="compact" /> : '—'}</td>
                      {x.gateShown && <td>{p ? <GateIds items={p.gates} /> : '—'}</td>}
                      <td>
                        <span className="mono">{p ? phaseCount(p).text : '—'}</span>
                      </td>
                      {Array.from({ length: x.supp }).map((_, i) => (
                        <td key={i}>
                          <StackedTile
                            val={a.row[`${x.l} Support CL ${i + 1}`]}
                            link={a.row[`${x.l} Support CL ${i + 1}_Link`]}
                            type={type}
                            config={config}
                            phaseRules={phaseRules}
                          />
                        </td>
                      ))}
                    </Fragment>
                  )
                })}
                {showIssues && (
                  <>
                    <td>
                      <span className="mono" title={a.card.openGatingIssues.map((i) => i.id).join(', ')}>
                        {a.card.openGatingIssues.length}
                      </span>
                    </td>
                    <td>
                      <span className="mono" title={a.card.openNonGatingIssues.map((i) => i.id).join(', ')}>
                        {a.card.openNonGatingIssues.length}
                      </span>
                    </td>
                    {Array.from({ length: issSupp }).map((_, i) => (
                      <td key={i}>
                        <StackedTile val={a.row[`Issue ${i + 1}`]} link={a.row[`Issue ${i + 1}_Link`]} type="issue" config={config} phaseRules={phaseRules} />
                      </td>
                    ))}
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <MoreRows total={assets.length} shown={shown} onMore={more} />
      <span className="muted">
        Gate CL is the checklist that gates each level; Done counts its supporting checklists or tests. Status words come from the project&apos;s Equipment Tracker settings.
      </span>
    </>
  )
}

/* ---------- Calendar ---------- */

export type CalEvent = { assetId: string; asset: string; level: PhaseLevel; date: string }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function iso(y: number, m: number, d: number) {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** Most events shown in one day cell before "+N more". */
const DAY_MAX = 6

/** "Calendar" view: a month grid of the days each asset's L2/L3/L4 phase was completed. */
export function EquipmentCalendarView({ events, selectedId, onSelect, notice }: { events: CalEvent[]; selectedId: string | null; onSelect: (id: string) => void; notice?: ReactNode }) {
  const now = new Date()
  const todayIso = iso(now.getFullYear(), now.getMonth(), now.getDate())
  const [ym, setYm] = useState(() => ({ y: now.getFullYear(), m: now.getMonth() }))
  const [openDays, setOpenDays] = useState<Set<string>>(new Set())

  const byDay = useMemo(() => {
    const map = new Map<string, CalEvent[]>()
    for (const e of events) {
      const list = map.get(e.date)
      if (list) list.push(e)
      else map.set(e.date, [e])
    }
    for (const list of map.values()) list.sort((a, b) => a.level.localeCompare(b.level) || a.asset.localeCompare(b.asset, undefined, { numeric: true }))
    return map
  }, [events])

  const monthCount = useMemo(() => {
    const prefix = `${ym.y}-${String(ym.m + 1).padStart(2, '0')}-`
    return events.filter((e) => e.date.startsWith(prefix)).length
  }, [events, ym])

  const first = new Date(ym.y, ym.m, 1).getDay()
  const dim = new Date(ym.y, ym.m + 1, 0).getDate()
  const weeks: Array<Array<{ num: number | null; date: string }>> = []
  let wk: Array<{ num: number | null; date: string }> = []
  for (let i = 0; i < first; i++) wk.push({ num: null, date: '' })
  for (let d = 1; d <= dim; d++) {
    wk.push({ num: d, date: iso(ym.y, ym.m, d) })
    if (wk.length === 7) {
      weeks.push(wk)
      wk = []
    }
  }
  if (wk.length) {
    while (wk.length < 7) wk.push({ num: null, date: '' })
    weeks.push(wk)
  }

  const shift = (n: number) => setYm(({ y, m }) => ({ y: m + n < 0 ? y - 1 : m + n > 11 ? y + 1 : y, m: (m + n + 12) % 12 }))

  return (
    <>
      {notice}
      <div className="eqv-box">
        <div className="between" style={{ padding: '12px 16px', borderBottom: '1px solid var(--neutrals-lightmode-light-mode-Border)' }}>
          <div className="row">
            <h2 className="h2" style={{ minWidth: 160 }}>
              {MONTHS[ym.m]} {ym.y}
            </h2>
            <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => shift(-1)}>
              <Icon name="chevronLeft" size={18} />
            </button>
            <button type="button" className="icon-btn" aria-label="Next month" onClick={() => shift(1)}>
              <Icon name="chevronRight" size={18} />
            </button>
            <button type="button" className="btn btn-outline" style={{ minHeight: 36 }} onClick={() => setYm({ y: now.getFullYear(), m: now.getMonth() })}>
              Today
            </button>
            <span className="muted">
              {monthCount} phase{monthCount === 1 ? '' : 's'} completed
            </span>
          </div>
          <div className="row" style={{ gap: 12 }}>
            <span className="row muted" style={{ gap: 6 }}>
              <span className="dot lv2" />
              L2 complete
            </span>
            <span className="row muted" style={{ gap: 6 }}>
              <span className="dot lv3" />
              L3 complete
            </span>
            <span className="row muted" style={{ gap: 6 }}>
              <span className="dot lv4" />
              L4 complete
            </span>
          </div>
        </div>
        <div className="cal-grid cal-headrow">
          {DAYS.map((d) => (
            <span key={d} className="lbl">
              {d}
            </span>
          ))}
        </div>
        {weeks.map((w, wi) => (
          <div key={wi} className="cal-grid">
            {w.map((dy, di) => {
              if (!dy.num) return <div key={di} className="cal-day out" />
              const evs = byDay.get(dy.date) ?? []
              const expandedDay = openDays.has(dy.date)
              const list = expandedDay ? evs : evs.slice(0, DAY_MAX)
              return (
                <div key={di} className={'cal-day' + (dy.date === todayIso ? ' today' : '')}>
                  <span className="cal-num">{dy.num}</span>
                  {list.map((ev, i) => (
                    <button
                      key={ev.assetId + ev.level + i}
                      type="button"
                      className={'cal-ev' + (ev.assetId === selectedId ? ' sel' : '')}
                      title={`${ev.asset} ${ev.level} complete`}
                      onClick={() => onSelect(ev.assetId)}
                    >
                      <span className={'dot ' + ev.level.toLowerCase().replace('l', 'lv')} />
                      <span className="t">
                        {ev.asset} · {ev.level}
                      </span>
                    </button>
                  ))}
                  {evs.length > DAY_MAX && (
                    <button
                      type="button"
                      className="cal-ev"
                      onClick={() =>
                        setOpenDays((s) => {
                          const n = new Set(s)
                          if (n.has(dy.date)) n.delete(dy.date)
                          else n.add(dy.date)
                          return n
                        })
                      }
                    >
                      <span className="t muted">{expandedDay ? 'Show fewer' : `+${evs.length - DAY_MAX} more`}</span>
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </>
  )
}
