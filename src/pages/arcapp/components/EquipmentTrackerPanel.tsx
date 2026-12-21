import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useOutletContext } from 'react-router-dom'
import { useGetEquipmentTrackerData } from '../../../lib/api'
import { loadPhaseEvents, syncPhaseEvents, type PhaseEvent, type PhaseEventsResult } from '../../../lib/equipmentPhaseEvents'
import { CURRENT_PROJECT } from '../../../lib/project'
import ModuleBand from '../../../arclab/ModuleBand'
import { DataTable, EmptyState, Icon, isPhone, Notice, Seg, StatusBadge, type Column } from '../../../arclab/ui'
import {
  buildAssetCards,
  combineOpenIssues,
  computeMaxCols,
  computeRowFilterValues,
  phaseBadgeStatus,
  phaseCount,
  sheetPhaseDates,
  type EqAsset,
  type MaxCols,
  type PhaseLevel,
} from '../lib/equipmentTracker'
import EquipmentStatusBoard, { EquipmentCardGrid, phaseTitle } from './EquipmentStatusBoard'
import EquipmentAssetDrawer from './EquipmentAssetDrawer'
import { EquipmentCalendarView, EquipmentChecklistsView, EquipmentMatrixView, type CalEvent, type Expanded } from './EquipmentViews'
import EquipmentTrackerPdfModal from './EquipmentTrackerPdfModal'
import EquipmentTrackerSettingsModal from './EquipmentTrackerSettingsModal'
import ModuleSettingsSection from './ModuleSettingsSection'
import { Field } from './SettingsControls'
import type { ShellContext } from '../ShellContext'
import './equipmentTracker.css'

type ViewMode = 'board' | 'cards' | 'list' | 'checklists' | 'matrix' | 'calendar'
const VIEWS: Array<{ value: ViewMode; label: string }> = [
  { value: 'board', label: 'Board' },
  { value: 'cards', label: 'Cards' },
  { value: 'list', label: 'List' },
  { value: 'checklists', label: 'Checklists' },
  { value: 'matrix', label: 'Matrix' },
  { value: 'calendar', label: 'Calendar' },
]
const VIEW_STORAGE_KEY = 'arcsite_eq_tracker_view'

function readStoredView(): ViewMode {
  try {
    const v = localStorage.getItem(VIEW_STORAGE_KEY)
    // Before the redesign the two views were 'cards' (the phase board) and 'grid'.
    if (v === 'grid') return 'matrix'
    // Phones open on List (two-line rows) until a view is picked, like LaunchPad (ARC-839).
    if (!v) return isPhone() ? 'list' : 'board'
    if (v === 'cards') return 'board'
    return VIEWS.some((o) => o.value === v) ? (v as ViewMode) : 'board'
  } catch {
    return 'board'
  }
}
function storeView(v: ViewMode) {
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, v)
  } catch {
    // Storage blocked (private window etc.): the choice just isn't remembered.
  }
}

const COLUMN_LABELS = ['Asset', 'Area', 'L2 Gate', 'L2 Status', 'L3 Gate', 'L3 Status', 'L4 Gate', 'L4 Status', 'Open gating issues']

type Hidden = Record<'L2' | 'L3' | 'L4' | 'Issues', boolean>

/**
 * Equipment Status Tracker (ArcLab redesign). Reads the same periodically-synced Supabase tables
 * LaunchPad's own tracker reads (see the Equipment Status Tracker section in api.ts), and shows
 * them as Board / Cards / List / Checklists / Matrix / Calendar views with a right-side details
 * panel per asset. System Config + Phase Rules Engine (EquipmentTrackerSettingsModal) mirror
 * LaunchPad's own Settings modal.
 */
export default function EquipmentTrackerPanel() {
  const ctx = useOutletContext<ShellContext>()
  const fn = useGetEquipmentTrackerData()
  useEffect(() => {
    void fn.trigger()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const rows = useMemo(() => fn.data?.rows ?? [], [fn.data])
  const phaseRules = useMemo(() => fn.data?.phaseRules ?? [], [fn.data])
  const config = fn.data?.config
  const syncedAt = fn.data?.syncedAt ?? null
  const state = fn.error ? 'error' : fn.loading && !fn.data ? 'loading' : !fn.data ? 'loading' : 'ready'

  const [view, setView] = useState<ViewMode>(readStoredView)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [activeFilters, setActiveFilters] = useState<Record<number, Set<string>>>({})
  const [filterCol, setFilterCol] = useState<number | null>(null)
  const [filterAnchor, setFilterAnchor] = useState<{ top: number; left: number } | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [hidden, setHidden] = useState<Hidden>({ L2: false, L3: false, L4: false, Issues: false })
  const [expanded, setExpanded] = useState<Expanded>({ l2: false, l3: false, l4: false, iss: false })
  const [pdfOpen, setPdfOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [configModalOpen, setConfigModalOpen] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim().toLowerCase()), 220)
    return () => clearTimeout(t)
  }, [search])

  const maxCols: MaxCols = useMemo(() => computeMaxCols(rows), [rows])

  // Phases this project shows at all (System Config can switch a phase off entirely).
  const levels: PhaseLevel[] = useMemo(() => {
    if (!config) return []
    const out: PhaseLevel[] = []
    if (!(config.showL2Gate === false && config.showL2Supp === false)) out.push('L2')
    if (!(config.showL3Gate === false && config.showL3Supp === false)) out.push('L3')
    if (!(config.showL4Gate === false && config.showL4Supp === false)) out.push('L4')
    return out
  }, [config])

  const allAssets: EqAsset[] = useMemo(() => {
    if (!config) return []
    const cards = buildAssetCards(rows, maxCols, levels, config, phaseRules)
    const seen = new Set<string>()
    return rows.map((row, i) => {
      const tag = String(row['Asset'] ?? '').trim()
      const id = tag && !seen.has(tag) ? tag : `${tag || 'row'}#${i}`
      seen.add(id)
      return { id, row, card: cards[i], filterValues: computeRowFilterValues(row, maxCols, config), issuesOpen: combineOpenIssues(row, maxCols.iss, config) }
    })
  }, [rows, maxCols, levels, config, phaseRules])

  const activeFilterCols = Object.keys(activeFilters).map(Number)

  const filtered: EqAsset[] = useMemo(() => {
    if (!activeFilterCols.length) return allAssets
    return allAssets.filter((a) => activeFilterCols.every((c) => activeFilters[c].has(a.filterValues[c])))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allAssets, activeFilters])

  const visible: EqAsset[] = useMemo(() => {
    if (!debouncedSearch) return filtered
    return filtered.filter((a) => {
      for (const v of a.filterValues) if (v && v.toLowerCase().includes(debouncedSearch)) return true
      for (const v of Object.values(a.row)) if (v && String(v).toLowerCase().includes(debouncedSearch)) return true
      return false
    })
  }, [filtered, debouncedSearch])

  // Matrix view: a search hit inside a supporting checklist or issue opens that level's detail
  // columns so the match is actually on screen (as the old grid's "find instance" did).
  useEffect(() => {
    if (view !== 'matrix' || !debouncedSearch || !visible.length) return
    const need: Partial<Expanded> = {}
    for (const a of visible.slice(0, 50)) {
      for (const [key, val] of Object.entries(a.row)) {
        if (!val || !String(val).toLowerCase().includes(debouncedSearch)) continue
        if (key.startsWith('L2 Support')) need.l2 = true
        if (key.startsWith('L3 Support')) need.l3 = true
        if (key.startsWith('L4 Support')) need.l4 = true
        if (key.startsWith('Issue')) need.iss = true
      }
    }
    if (Object.keys(need).length) setExpanded((e) => ({ ...e, ...need }))
  }, [view, debouncedSearch, visible])

  const selected = useMemo(() => (selectedId ? (allAssets.find((a) => a.id === selectedId) ?? null) : null), [allAssets, selectedId])
  const pick = useCallback((id: string) => setSelectedId((cur) => (cur === id ? null : id)), [])
  const closeDetail = useCallback(() => setSelectedId(null), [])

  function changeView(next: ViewMode) {
    setView(next)
    storeView(next)
  }

  /* ---------- column filters (shared by every view; set from the Matrix headers and the Area select) ---------- */

  function availableValuesForColumn(colIndex: number): string[] {
    const values = new Set<string>()
    for (const a of allAssets) {
      let passes = true
      for (const c of activeFilterCols) {
        if (c === colIndex) continue
        if (!activeFilters[c].has(a.filterValues[c])) {
          passes = false
          break
        }
      }
      if (passes) values.add(a.filterValues[colIndex])
    }
    return Array.from(values).sort((x, y) => x.localeCompare(y, undefined, { numeric: true }))
  }

  function openFilter(e: React.MouseEvent, colIndex: number) {
    e.stopPropagation()
    if (filterCol === colIndex) {
      setFilterCol(null)
      return
    }
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    let left = rect.left - 120
    if (left < 10) left = 10
    if (left + 260 > window.innerWidth) left = window.innerWidth - 260
    setFilterAnchor({ top: rect.bottom + 6, left })
    setFilterCol(colIndex)
  }

  function applyFilter(colIndex: number, sel: Set<string>, available: string[]) {
    setActiveFilters((prev) => {
      const next = { ...prev }
      if (sel.size === available.length) delete next[colIndex]
      else next[colIndex] = sel
      return next
    })
    setFilterCol(null)
  }

  function clearFilter(colIndex: number) {
    setActiveFilters((prev) => {
      const next = { ...prev }
      delete next[colIndex]
      return next
    })
    setFilterCol(null)
  }

  const filterIcon = (col: number) => {
    const active = !!activeFilters[col]
    return (
      <button
        type="button"
        onClick={(e) => openFilter(e, col)}
        aria-label={`Filter ${COLUMN_LABELS[col]}`}
        title={active ? `Filtered: ${COLUMN_LABELS[col]}` : `Filter ${COLUMN_LABELS[col]}`}
        aria-pressed={active}
        style={{
          all: 'unset',
          cursor: 'pointer',
          display: 'inline-flex',
          padding: 2,
          borderRadius: 4,
          color: active ? '#4ebd4f' : 'inherit',
          opacity: active ? 1 : 0.6,
        }}
      >
        <Icon name="filter" size={13} />
      </button>
    )
  }

  const areas = useMemo(() => Array.from(new Set(allAssets.map((a) => a.filterValues[1]))).sort((x, y) => x.localeCompare(y, undefined, { numeric: true })), [allAssets])
  const areaFilter = activeFilters[1]
  const areaValue = !areaFilter ? '' : areaFilter.size === 1 ? Array.from(areaFilter)[0] : '__multi'
  function onAreaChange(v: string) {
    if (v === '__multi') return
    setActiveFilters((prev) => {
      const next = { ...prev }
      if (!v) delete next[1]
      else next[1] = new Set([v])
      return next
    })
  }

  /* ---------- calendar: phase completion dates ---------- */

  const [phaseEvents, setPhaseEvents] = useState<PhaseEventsResult | null>(null)
  const syncedOnce = useRef<string | null>(null)
  useEffect(() => {
    let cancelled = false
    loadPhaseEvents()
      .then((r) => !cancelled && setPhaseEvents(r))
      .catch((e: unknown) => !cancelled && setPhaseEvents({ available: true, events: [], error: e instanceof Error ? e.message : String(e) }))
    return () => {
      cancelled = true
    }
  }, [])

  // Record newly completed (and reopened) phases once per loaded snapshot. Only an authorized
  // user can write; anyone else just sees the dates already recorded.
  useEffect(() => {
    if (!phaseEvents?.available || phaseEvents.error || !fn.data || !ctx.canEdit || !allAssets.length) return
    const stamp = `${fn.data.syncedAt ?? ''}|${allAssets.length}`
    if (syncedOnce.current === stamp) return
    syncedOnce.current = stamp
    const observed = allAssets.flatMap((a) => a.card.phases.map((p) => ({ asset: a.card.asset, level: p.level, applicable: p.applicable, complete: p.complete })))
    syncPhaseEvents(observed, phaseEvents.events, fn.data.syncedAt)
      .then((events) => {
        if (events !== phaseEvents.events) setPhaseEvents({ available: true, events })
      })
      .catch(() => {
        // Not allowed to write (or a transient failure): keep showing the dates already stored.
      })
  }, [phaseEvents, fn.data, ctx.canEdit, allAssets])

  const calEvents: CalEvent[] = useMemo(() => {
    if (view !== 'calendar') return []
    const stored = new Map<string, PhaseEvent>()
    for (const e of phaseEvents?.events ?? []) if (!e.backfilled) stored.set(`${e.asset}\u0000${e.level}`, e)
    const out: CalEvent[] = []
    for (const a of visible) {
      const fromSheet = sheetPhaseDates(a.row)
      for (const p of a.card.phases) {
        if (!p.complete) continue
        const date = fromSheet[p.level] ?? stored.get(`${a.card.asset}\u0000${p.level}`)?.completedOn
        if (date) out.push({ assetId: a.id, asset: a.card.asset || '(no tag)', level: p.level, date })
      }
    }
    return out
  }, [view, visible, phaseEvents])

  const backfilledCount = useMemo(() => (phaseEvents?.events ?? []).filter((e) => e.backfilled).length, [phaseEvents])

  const calendarNotice = !phaseEvents ? null : !phaseEvents.available ? (
    <Notice warn>
      Completion dates aren&apos;t being recorded yet for this project. An admin needs to run <span className="mono">supabase/equipment-phase-events.sql</span> in
      Supabase; until then the calendar stays empty.
    </Notice>
  ) : phaseEvents.error ? (
    <Notice warn>Couldn&apos;t load completion dates ({phaseEvents.error}).</Notice>
  ) : (
    <Notice>
      The tracker sheet has no completion dates, so each event is the day ArcSite first saw that phase complete in a sheet sync.
      {backfilledCount > 0 && ` ${backfilledCount.toLocaleString()} phases were already complete when recording started and aren’t shown.`}
    </Notice>
  )

  /* ---------- list view ---------- */

  type ListRow = { id: string; a: EqAsset; asset: string; area: string; phase: string; openChk: number; gating: number; nonGating: number }
  const listRows: ListRow[] = useMemo(
    () =>
      view !== 'list'
        ? []
        : visible.map((a) => ({
            id: a.id,
            a,
            asset: a.card.asset,
            area: a.card.area,
            phase: a.card.group === 'Complete' ? 'Complete' : a.card.group,
            openChk: a.card.phases.reduce((n, p) => n + p.openSupport.length, 0),
            gating: a.card.openGatingIssues.length,
            nonGating: a.card.openNonGatingIssues.length,
          })),
    [view, visible],
  )
  const listCols: Column<ListRow>[] = useMemo(() => {
    const phaseCol = (l: PhaseLevel): Column<ListRow> => ({
      key: l,
      label: l,
      sortable: false,
      render: (r) => {
        const p = r.a.card.phases.find((x) => x.level === l)
        return p ? <StatusBadge status={phaseBadgeStatus(p)} label={`${p.status}${phaseCount(p).total ? ` · ${phaseCount(p).text}` : ''}`} size="compact" /> : null
      },
    })
    return [
      { key: 'asset', label: 'Asset', type: 'id', sortable: true },
      { key: 'area', label: config?.customHeaders.areaPrefix || 'Area', sortable: true },
      { key: 'phase', label: 'Current phase', sortable: true },
      ...levels.map(phaseCol),
      { key: 'openChk', label: 'Open CHK', type: 'number', align: 'right', sortable: true },
      { key: 'gating', label: 'Gating ISS', type: 'number', align: 'right', sortable: true },
      { key: 'nonGating', label: 'Non-gating ISS', type: 'number', align: 'right', sortable: true },
    ]
  }, [levels, config])

  /* ---------- render ---------- */

  const refreshBtn = (
    <button type="button" className="btn btn-outline" onClick={() => void fn.trigger()} disabled={fn.loading} aria-label="Refresh">
      <Icon name="refresh" size={16} />
      {fn.loading ? 'Refreshing…' : 'Refresh'}
    </button>
  )

  const moduleSettings = (
    <ModuleSettingsSection open={settingsOpen} onOpenChange={setSettingsOpen}>
      <Field
        label="Equipment Tracker — Apps Script Web App URL"
        hint="This project's own dedicated Equipment Tracker deployment's /exec URL (separate from the shared CxAlloy script) — needed so Phase Rules saved from System config actually sync to the Sheet instead of just sitting in Supabase."
        initial={ctx.equipmentTrackerScriptUrl}
        canEdit={ctx.isAdmin}
        loading={ctx.settingsLoading}
        onSave={(v) => ctx.onSaveSetting('equipment_tracker_script_url', v)}
      />
    </ModuleSettingsSection>
  )

  if (state !== 'ready' || !config) {
    return (
      <>
        <ModuleBand id="equipment" actions={refreshBtn} />
        <section className="surface">
          {state === 'loading' && <EmptyState>Loading the Equipment Tracker…</EmptyState>}
          {state === 'error' && (
            <div className="stack" style={{ alignItems: 'center' }}>
              <EmptyState tone="error">Couldn&apos;t load the Equipment Status Tracker ({fn.error}).</EmptyState>
              <button type="button" className="btn btn-primary" onClick={() => void fn.trigger()}>
                Retry
              </button>
            </div>
          )}
        </section>
        {moduleSettings}
      </>
    )
  }

  const shownLevels = levels.filter((l) => !hidden[l])
  const showIssues = !hidden.Issues
  const hasFilters = activeFilterCols.length > 0
  const activeAvailable = filterCol !== null ? availableValuesForColumn(filterCol) : []
  const toggleGroups: Array<keyof Hidden> = [...levels, 'Issues']

  return (
    <>
      <ModuleBand
        id="equipment"
        actions={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setPdfOpen(true)}>
              <Icon name="download" size={16} />
              Export PDF
            </button>
            {ctx.isAdmin && (
              <button type="button" className="btn btn-outline" onClick={() => setConfigModalOpen(true)}>
                <Icon name="settings" size={16} />
                System config
              </button>
            )}
            {refreshBtn}
          </>
        }
      />

      <div className="row m-tools">
        <Seg options={VIEWS} value={view} onChange={changeView} label="View" />
        <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 360 }}>
          <label htmlFor="eq-q" className="dd-sr">
            Search assets
          </label>
          <span style={{ position: 'absolute', left: 12, top: 11, color: 'var(--neutrals-lightmode-light-mode-Textsecondary)' }}>
            <Icon name="search" size={18} />
          </span>
          <input id="eq-q" className="input" type="search" placeholder="Search assets, checklists, issues" value={search} onChange={(e) => setSearch(e.target.value)} style={{ paddingLeft: 38 }} />
        </div>
        <label htmlFor="eq-area" className="dd-sr">
          {config.customHeaders.areaPrefix || 'Area'}
        </label>
        <select id="eq-area" className="input" style={{ width: 'auto', minWidth: 200 }} value={areaValue} onChange={(e) => onAreaChange(e.target.value)}>
          <option value="">All {(config.customHeaders.areaPrefix || 'area').toLowerCase()}s</option>
          {areaValue === '__multi' && <option value="__multi">{areaFilter?.size} selected</option>}
          {areas.map((a) => (
            <option key={a} value={a}>
              {a || '(Blank)'}
            </option>
          ))}
        </select>
        {hasFilters && (
          <button type="button" className="btn btn-outline" onClick={() => setActiveFilters({})}>
            <Icon name="close" size={16} />
            Clear filters ({activeFilterCols.length})
          </button>
        )}
        <span className="muted" style={{ marginLeft: 'auto' }}>
          {visible.length === allAssets.length ? `${allAssets.length.toLocaleString()} assets` : `${visible.length.toLocaleString()} of ${allAssets.length.toLocaleString()} assets`}
          {syncedAt && (
            <span title={new Date(syncedAt).toLocaleString()}>
              {' · '}Synced {timeAgo(syncedAt)}
            </span>
          )}
        </span>
      </div>

      {(view === 'checklists' || view === 'matrix') && (
        <div role="group" aria-label="Show column groups" className="row m-tools">
          <span className="lbl" style={{ marginRight: 4 }}>
            Show
          </span>
          {toggleGroups.map((g) => (
            <button
              key={g}
              type="button"
              className={'btn btn-outline toggle' + (hidden[g] ? '' : ' on')}
              style={{ minHeight: 36 }}
              aria-pressed={!hidden[g]}
              onClick={() => setHidden((h) => ({ ...h, [g]: !h[g] }))}
            >
              {g}
            </button>
          ))}
        </div>
      )}

      {view === 'board' && <EquipmentStatusBoard assets={visible} levels={levels} config={config} selectedId={selectedId} onSelect={pick} />}
      {view === 'cards' && <EquipmentCardGrid assets={visible} selectedId={selectedId} onSelect={pick} />}
      {view === 'list' && (
        <DataTable
          columns={listCols}
          rows={listRows}
          caption="Equipment"
          onRowClick={(r) => pick(r.id)}
          activeRowId={selectedId}
          empty="No assets match the current filters."
        />
      )}
      {view === 'checklists' && (
        <EquipmentChecklistsView assets={visible} levels={shownLevels} showIssues={showIssues} config={config} selectedId={selectedId} onSelect={pick} />
      )}
      {view === 'matrix' && (
        <EquipmentMatrixView
          assets={visible}
          levels={shownLevels}
          showIssues={showIssues}
          config={config}
          phaseRules={phaseRules}
          maxCols={maxCols}
          expanded={expanded}
          onToggleExpand={(k) => setExpanded((e) => ({ ...e, [k]: !e[k] }))}
          filterIcon={filterIcon}
          selectedId={selectedId}
          onSelect={pick}
        />
      )}
      {view === 'calendar' && <EquipmentCalendarView events={calEvents} selectedId={selectedId} onSelect={pick} notice={calendarNotice} />}

      {view === 'board' && (
        <span className="muted">
          One card per asset, in the phase it&apos;s in now. A phase counts as finished when its status matches a Cx Complete or Closed status in System config.
        </span>
      )}

      {moduleSettings}

      {selected && <EquipmentAssetDrawer key={selected.id} asset={selected} config={config} onClose={closeDetail} />}

      {filterCol !== null && filterAnchor && (
        <FilterDropdown
          key={filterCol}
          label={COLUMN_LABELS[filterCol]}
          top={filterAnchor.top}
          left={filterAnchor.left}
          values={activeAvailable}
          selected={activeFilters[filterCol]}
          onApply={(sel) => applyFilter(filterCol, sel, activeAvailable)}
          onClear={() => clearFilter(filterCol)}
          onClose={() => setFilterCol(null)}
        />
      )}

      {pdfOpen && (
        <EquipmentTrackerPdfModal rows={visible.map((a) => a.row)} maxCols={maxCols} config={config} siteLabel={CURRENT_PROJECT} onClose={() => setPdfOpen(false)} />
      )}

      {configModalOpen && (
        <EquipmentTrackerSettingsModal
          config={config}
          phaseRules={phaseRules}
          scriptUrlSet={!!ctx.equipmentTrackerScriptUrl}
          onOpenScriptSetting={() => {
            setConfigModalOpen(false)
            setSettingsOpen(true)
          }}
          onClose={() => setConfigModalOpen(false)}
          onSaved={() => void fn.trigger()}
        />
      )}
    </>
  )
}

/** Column value filter popover (the design's `dd-pop` list with check boxes). */
function FilterDropdown({
  label,
  top,
  left,
  values,
  selected,
  onApply,
  onClear,
  onClose,
}: {
  label: string
  top: number
  left: number
  values: string[]
  selected: Set<string> | undefined
  onApply: (vals: Set<string>) => void
  onClear: () => void
  onClose: () => void
}) {
  const [term, setTerm] = useState('')
  const [draft, setDraft] = useState<Set<string>>(() => new Set(selected ?? values))
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const shown = values.filter((v) => v.toLowerCase().includes(term.toLowerCase()))
  const allChecked = shown.length > 0 && shown.every((v) => draft.has(v))
  const flip = (v: string, on: boolean) =>
    setDraft((d) => {
      const n = new Set(d)
      if (on) n.add(v)
      else n.delete(v)
      return n
    })

  const pop = (
    <div
      ref={ref}
      className="dd-pop eq-filter-pop"
      role="dialog"
      aria-label={`Filter ${label}`}
      style={{ position: 'fixed', top, left, zIndex: 90, width: 260, maxHeight: 380 }}
    >
      <input autoFocus type="search" className="dd-search" placeholder={`Search ${label.toLowerCase()}…`} value={term} onChange={(e) => setTerm(e.target.value)} />
      <div className="dd-list">
        <label className={'dd-opt' + (allChecked ? ' on' : '')}>
          <input type="checkbox" className="chk" checked={allChecked} onChange={(e) => shown.forEach((v) => flip(v, e.target.checked))} />
          (Select all)
        </label>
        {shown.map((v) => (
          <label key={v} className={'dd-opt' + (draft.has(v) ? ' on' : '')}>
            <input type="checkbox" className="chk" checked={draft.has(v)} onChange={(e) => flip(v, e.target.checked)} />
            <span style={{ overflowWrap: 'anywhere' }}>{v || '(Blank)'}</span>
          </label>
        ))}
        {shown.length === 0 && <span className="muted" style={{ padding: 8 }}>No values.</span>}
      </div>
      <div className="row" style={{ padding: 8, justifyContent: 'flex-end', borderTop: '1px solid var(--neutrals-lightmode-light-mode-Subtle)' }}>
        <button type="button" className="btn btn-outline" style={{ minHeight: 36 }} onClick={onClear}>
          Clear
        </button>
        <button type="button" className="btn btn-primary" style={{ minHeight: 36 }} onClick={() => onApply(draft)}>
          Apply
        </button>
      </div>
    </div>
  )
  // Portaled to the themed root so it escapes the table's scroll box and still gets the theme.
  return createPortal(pop, document.querySelector('.as-root') ?? document.body)
}

function timeAgo(iso: string): string {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ''
  const mins = Math.round((Date.now() - then) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.round(hours / 24)}d ago`
}
