import { useEffect, useMemo, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useGetAssetOptions, useGetRtft, useSubmitRtft } from '../../../lib/api'
import type { RtftInput, RtftRow } from '../../../lib/api'
import { fmtDate, localIsoDate } from '../utils'
import { hasCapability } from '../../../lib/project'
import ModuleBand from '../../../arclab/ModuleBand'
import { Card, DataTable, Drawer, EmptyState, Icon, Seg, StatusBadge } from '../../../arclab/ui'
import type { Column, Status } from '../../../arclab/ui'
import RtftSection from './RtftSection'
import AssetPicker from './AssetPicker'
import CapabilityNotice from './CapabilityNotice'
import { GBoard, GCards, VIEW_OPTIONS } from './siteLoggingUi'
import type { GCol, GItem, ViewMode } from './siteLoggingUi'
import type { ShellContext } from '../ShellContext'
import './siteLogging.css'

/** L2 pass → the design's status badge: pass, fail, or not answered yet. */
function l2Status(v: string): { s: Status; l: string; g: string } {
  const t = (v || '').trim().toLowerCase()
  if (t === 'yes' || t === 'pass') return { s: 'success', l: 'L2 pass', g: 'pass' }
  if (t === 'no' || t === 'fail') return { s: 'failure', l: 'L2 fail', g: 'fail' }
  return { s: 'partial', l: 'Pending', g: 'pending' }
}

const BOARD_COLS: GCol[] = [
  { id: 'pass', label: 'L2 pass', s: 'success' },
  { id: 'pending', label: 'Pending', s: 'partial' },
  { id: 'fail', label: 'L2 fail', s: 'failure' },
]

function yn(v: string | boolean | null | undefined): string {
  if (v === true) return 'Yes'
  if (v === false) return 'No'
  return v ? String(v) : '—'
}

function RtftDrawer({ row, onClose }: { row: RtftRow; onClose: () => void }) {
  const st = l2Status(row.l2_pass)
  const fields: Array<[string, string]> = [
    ['Inspection date', row.inspection_date ? fmtDate(row.inspection_date) : '—'],
    ['Equipment type', row.equipment_type || '—'],
    ['Inspector', row.inspector || '—'],
    ['Owner-furnished (OFE)', yn(row.ofe)],
    ['Ops team present', yn(row.ops_team_present)],
    ['CxA present', yn(row.cxa_present)],
    ['GC present', yn(row.gc_present)],
    ['Issues found', yn(row.issues_found)],
    ['Issue description', row.issue_description || '—'],
    ['Corrected immediately', yn(row.corrected_immediately)],
    ['Entered into BIM', yn(row.entered_bim)],
    ['BIM issue #', row.bim_issue_number || '—'],
    ['Sign-off', row.signoff || '—'],
  ]
  return (
    <Drawer title={row.equipment || 'RTFT inspection'} sub="RTFT inspection" onClose={onClose}>
      <div>
        <StatusBadge status={st.s} label={st.l} />
      </div>
      {fields.map(([k, v]) => (
        <div className="stack-s" style={{ gap: 2 }} key={k}>
          <span className="lbl">{k}</span>
          <span style={{ fontSize: 14, overflowWrap: 'anywhere' }}>{v}</span>
        </div>
      ))}
    </Drawer>
  )
}

function RtftScreen() {
  const { currentUserEmail } = useOutletContext<ShellContext>()
  const fn = useGetRtft()
  const assetsFn = useGetAssetOptions()
  const submitFn = useSubmitRtft()

  function load() {
    fn.trigger().result.catch(() => {})
    assetsFn.trigger().result.catch(() => {})
  }
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const rows = useMemo(() => (fn.data as RtftRow[] | undefined) ?? [], [fn.data])
  const assets = useMemo(() => (assetsFn.data as string[] | undefined) ?? [], [assetsFn.data])
  const state = fn.error || assetsFn.error ? 'error' : !fn.data || !assetsFn.data ? 'loading' : 'ready'
  const loading = fn.loading || assetsFn.loading

  // Every asset should have at least one RTFT entry logged against it — this is everything from
  // STY4dropdownoptions.Assets that doesn't show up as an `equipment` value on any row yet.
  const missingAssets = useMemo(() => {
    const covered = new Set(rows.map((r) => r.equipment).filter(Boolean))
    return assets.filter((a) => !covered.has(a))
  }, [assets, rows])

  const [logOpen, setLogOpen] = useState(false)
  const [showMissing, setShowMissing] = useState(false)
  const [allowReinspect, setAllowReinspect] = useState(false)
  const [asset, setAsset] = useState('')
  const [date, setDate] = useState(localIsoDate())
  const [view, setView] = useState<ViewMode>('list')
  const [search, setSearch] = useState('')
  const [openId, setOpenId] = useState<number | null>(null)

  async function submitEntry(payload: RtftInput) {
    await submitFn.trigger(payload).result
    load()
    // That asset just came off the "still needs one" list — clear the picker so the next pick
    // starts fresh instead of sitting on an asset that's no longer in its own options list.
    setAsset('')
  }

  function startLog(forAsset?: string) {
    setLogOpen(true)
    if (forAsset) setAsset(forAsset)
    window.setTimeout(() => document.getElementById('rt-log')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0)
  }

  const q = search.trim().toLowerCase()
  const filtered = useMemo(
    () => (q ? rows.filter((r) => `${r.equipment} ${r.equipment_type} ${r.inspector} ${r.issue_description} ${r.signoff}`.toLowerCase().includes(q)) : rows),
    [rows, q],
  )
  const items: GItem[] = useMemo(
    () =>
      filtered.map((r) => {
        const st = l2Status(r.l2_pass)
        const issues = r.issues_found === 'Yes' ? `Issues: ${r.issue_description || 'yes'}` : r.issues_found === 'No' ? 'No issues' : ''
        return {
          id: r.id,
          ref: r.equipment || '—',
          title: r.equipment_type || 'RTFT inspection',
          sub: [r.inspector && `Inspector ${r.inspector}`, `OFE ${yn(r.ofe)}`].filter(Boolean).join(' · '),
          meta: [issues, r.inspection_date ? fmtDate(r.inspection_date) : ''].filter(Boolean).join(' · ') || undefined,
          s: st.s,
          l: st.l,
          g: st.g,
        }
      }),
    [filtered],
  )

  const columns: Column<RtftRow>[] = [
    { key: 'equipment', label: 'Equipment', type: 'id', render: (r) => r.equipment || '—' , sortValue: (r) => r.equipment },
    { key: 'equipment_type', label: 'Type', render: (r) => r.equipment_type || '—' },
    { key: 'inspector', label: 'Inspector', render: (r) => r.inspector || '—' },
    { key: 'ofe', label: 'OFE', render: (r) => yn(r.ofe), sortValue: (r) => yn(r.ofe) },
    {
      key: 'issues_found',
      label: 'Issues',
      render: (r) => (r.issues_found === 'Yes' ? r.issue_description || 'Yes' : r.issues_found === 'No' ? 'None' : '—'),
    },
    { key: 'corrected_immediately', label: 'Corrected', render: (r) => r.corrected_immediately || '—' },
    { key: 'bim_issue_number', label: 'BIM #', render: (r) => r.bim_issue_number || '—' },
    {
      key: 'l2_pass',
      label: 'L2',
      render: (r) => {
        const st = l2Status(r.l2_pass)
        return <StatusBadge status={st.s} label={st.g === 'pass' ? 'Pass' : st.g === 'fail' ? 'Fail' : 'Pending'} size="compact" />
      },
    },
    { key: 'inspection_date', label: 'Date', render: (r) => (r.inspection_date ? fmtDate(r.inspection_date) : '—'), sortValue: (r) => r.inspection_date },
    { key: 'signoff', label: 'Sign-off', render: (r) => r.signoff || '—' },
  ]

  const pickerOptions = allowReinspect ? assets : missingAssets
  const openRow = openId != null ? rows.find((r) => r.id === openId) ?? null : null
  const missingTitle = missingAssets.length ? `${missingAssets.slice(0, 4).join(', ')}${missingAssets.length > 4 ? `, +${missingAssets.length - 4}` : ''}` : 'Every tracked asset has at least one RTFT entry.'

  return (
    <>
      <ModuleBand
        id="rtft"
        actions={
          <>
            {state === 'ready' &&
              (missingAssets.length > 0 ? (
                <button type="button" className="cnt-chip alert sl-chip-btn" title={missingTitle} aria-expanded={showMissing} onClick={() => setShowMissing((v) => !v)}>
                  {missingAssets.length} asset{missingAssets.length === 1 ? '' : 's'} without RTFT
                </button>
              ) : (
                <span className="ready-chip" style={{ alignSelf: 'center' }}>
                  <Icon name="check" size={14} /> Every asset has an RTFT
                </span>
              ))}
            <button type="button" className="btn btn-outline" onClick={load} disabled={loading}>
              <Icon name="refresh" size={16} />
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
            <button type="button" className="btn btn-primary" aria-expanded={logOpen} onClick={() => (logOpen ? setLogOpen(false) : startLog())}>
              <Icon name={logOpen ? 'close' : 'plus'} size={16} />
              {logOpen ? 'Close' : 'Log RTFT'}
            </button>
          </>
        }
      />

      {showMissing && missingAssets.length > 0 && (
        <Card>
          <div className="stack" style={{ padding: 4 }}>
            <div className="between">
              <h2 className="h2">Assets still needing an RTFT</h2>
              <button type="button" className="icon-btn" aria-label="Close list" onClick={() => setShowMissing(false)}>
                <Icon name="close" />
              </button>
            </div>
            <div className="row">
              {missingAssets.map((a) => (
                <button key={a} type="button" className="mini-btn" onClick={() => startLog(a)} title={`Log an RTFT for ${a}`}>
                  <span className="mono">{a}</span>
                </button>
              ))}
            </div>
          </div>
        </Card>
      )}

      {logOpen && (
        <Card id="rt-log">
          <div className="stack sl-form" style={{ padding: 4 }}>
            <div className="between">
              <h2 className="h2">Log RTFT</h2>
              <button type="button" className="icon-btn" aria-label="Close RTFT form" onClick={() => setLogOpen(false)}>
                <Icon name="close" />
              </button>
            </div>
            <div className="as-grid3">
              <div className="field">
                <label htmlFor="rt-a">Equipment</label>
                <AssetPicker
                  id="rt-a"
                  options={pickerOptions}
                  value={asset}
                  onChange={setAsset}
                  loading={assetsFn.loading && !assetsFn.data}
                  placeholder={allowReinspect ? 'Type to search all assets…' : 'Type to search assets that still need one…'}
                />
                <span className="muted">{allowReinspect ? 'All assets are offered (re-inspection).' : 'Only assets without an RTFT entry are offered.'}</span>
              </div>
              <div className="field">
                <label htmlFor="rt-d">Inspection date</label>
                <input id="rt-d" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
              <div className="field">
                <span className="flabel">Re-inspection</span>
                <label className="sl-check">
                  <input type="checkbox" className="chk" checked={allowReinspect} onChange={(e) => setAllowReinspect(e.target.checked)} /> Include assets that already have one
                </label>
              </div>
            </div>
            {pickerOptions.length === 0 && !asset ? (
              <span className="muted" style={{ color: 'var(--lp-ink)' }}>
                Every tracked asset already has an RTFT entry. Tick &quot;Include assets that already have one&quot; to log a re-inspection.
              </span>
            ) : asset ? (
              <RtftSection equipment={asset} authUser={currentUserEmail} selectedDate={date} onSubmit={submitEntry} onCancel={() => setLogOpen(false)} />
            ) : (
              <span className="muted">Pick the equipment above to log its RTFT.</span>
            )}
          </div>
        </Card>
      )}

      <div className="between m-tools">
        <span className="muted">
          {state === 'ready' ? `${rows.length} inspection${rows.length === 1 ? '' : 's'} logged` : 'Loading inspections…'} · RTFT can also be logged{' '}
          <Link to="/schedule">from an activity</Link> in Activities.
        </span>
        <div className="row">
          <div style={{ position: 'relative', width: 260, maxWidth: '100%' }}>
            <label htmlFor="rt-q" className="dd-sr">
              Search inspections
            </label>
            <span style={{ position: 'absolute', left: 12, top: 11, color: 'var(--neutrals-lightmode-light-mode-Textsecondary)' }}>
              <Icon name="search" size={18} />
            </span>
            <input id="rt-q" className="input" type="search" placeholder="Search equipment, inspector" value={search} onChange={(e) => setSearch(e.target.value)} style={{ paddingLeft: 38 }} />
          </div>
          <Seg label="View" options={VIEW_OPTIONS} value={view} onChange={setView} />
        </div>
      </div>

      {state === 'loading' && (
        <div className="surface">
          <EmptyState>Loading RTFT inspections…</EmptyState>
        </div>
      )}
      {state === 'error' && (
        <div className="surface">
          <EmptyState tone="error">
            Couldn&apos;t load RTFT entries ({fn.error || assetsFn.error}).{' '}
            <button type="button" className="mini-btn" onClick={load}>
              Retry
            </button>
          </EmptyState>
        </div>
      )}
      {state === 'ready' && view === 'board' && <GBoard cols={BOARD_COLS} items={items} selectedId={openId} onPick={(it) => setOpenId(Number(it.id))} />}
      {state === 'ready' && view === 'cards' &&
        (items.length ? (
          <GCards grid="as-grid3" items={items} selectedId={openId} onPick={(it) => setOpenId(Number(it.id))} />
        ) : (
          <div className="surface">
            <EmptyState>{rows.length ? 'No inspections match.' : 'No RTFT entries yet.'}</EmptyState>
          </div>
        ))}
      {state === 'ready' && view === 'list' && (
        <DataTable
          caption="RTFT inspections"
          columns={columns}
          rows={filtered}
          getRowId={(r) => r.id}
          onRowClick={(r) => setOpenId(r.id)}
          activeRowId={openId}
          empty={rows.length ? 'No inspections match.' : 'No RTFT entries yet. Use “Log RTFT” above, or log one from an activity.'}
        />
      )}

      {openRow && <RtftDrawer row={openRow} onClose={() => setOpenId(null)} />}
    </>
  )
}

export default function RtftTrackerPanel() {
  if (!hasCapability('siteLogging')) {
    return (
      <>
        <ModuleBand id="rtft" />
        <CapabilityNotice feature="RTFT" id="rtft" reason="This project has no <prefix>RTFT table yet — that's what RTFT entries write to." />
      </>
    )
  }
  return <RtftScreen />
}
