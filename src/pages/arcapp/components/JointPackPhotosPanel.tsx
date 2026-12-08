import { useEffect, useMemo, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useGetJointPackData, useLogJointPackPhotos } from '../../../lib/api'
import type { JointPackRow, JointPackSide } from '../../../lib/api'
import { CURRENT_PROJECT } from '../../../lib/project'
import ModuleBand from '../../../arclab/ModuleBand'
import { Card, EmptyState, Icon, Notice, Seg, StatusBadge } from '../../../arclab/ui'
import type { Status } from '../../../arclab/ui'
import type { ShellContext } from '../ShellContext'
import { compressImageFile, driveThumbnailUrl } from '../utils'
import ModuleSettingsSection from './ModuleSettingsSection'
import { Field } from './SettingsControls'
import FilterButtonGroup, { ALL, toggleFilterValue } from './FilterButtonGroup'
import AssetPicker from './AssetPicker'
import GoogleDriveConnect from './GoogleDriveConnect'
import { GBoard, GCards } from './siteLoggingUi'
import type { GCol, GItem } from './siteLoggingUi'
import './siteLogging.css'

const MAX_CAPTURE_DIM = 1600
const CAPTURE_QUALITY = 0.82

const SIDES: JointPackSide[] = ['Top', 'Side', 'Bottom']
// Every row in the sheet takes whichever building its own existing rows already use — this is
// only the fallback for a brand-new asset with zero rows yet, never hardcoded into a request.
// Keyed off the current project rather than a fixed site's building code, since that's wrong for
// every other project.
const DEFAULT_BUILDING = CURRENT_PROJECT

type View = 'board' | 'cards' | 'list' | 'gallery'
const VIEWS: Array<{ value: View; label: string }> = [
  { value: 'board', label: 'Board' },
  { value: 'cards', label: 'Cards' },
  { value: 'list', label: 'List' },
  { value: 'gallery', label: 'Photo gallery' },
]

const BOARD_COLS: GCol[] = [
  { id: 'notStarted', label: 'Not started', s: 'notStarted' },
  { id: 'partial', label: 'Partly photographed', s: 'partial' },
  { id: 'success', label: 'Complete', s: 'success' },
]

type Pending = Partial<Record<JointPackSide, string>>

function sideUrls(row: Pick<JointPackRow, 'topUrl' | 'sideUrl' | 'bottomUrl'>): Record<JointPackSide, string> {
  return { Top: row.topUrl, Side: row.sideUrl, Bottom: row.bottomUrl }
}
function doneCount(row: Pick<JointPackRow, 'topUrl' | 'sideUrl' | 'bottomUrl'>): number {
  return [row.topUrl, row.sideUrl, row.bottomUrl].filter(Boolean).length
}
function byPackNumber(a: JointPackRow, b: JointPackRow) {
  return a.jointPackNumber.localeCompare(b.jointPackNumber, undefined, { numeric: true })
}
const packKey = (asset: string, jp: string) => `${asset}::${jp}`

type AssetSummary = { asset: string; building: string; packs: number; done: number; total: number; status: Status; label: string }

function summarize(asset: string, rows: JointPackRow[], fallbackBuilding: string): AssetSummary {
  const done = rows.reduce((n, r) => n + doneCount(r), 0)
  const total = rows.length * 3
  const status: Status = done === 0 ? 'notStarted' : done < total ? 'partial' : 'success'
  const label = status === 'notStarted' ? 'Not started' : status === 'partial' ? 'Partly photographed' : 'Complete'
  return { asset, building: rows[0]?.building || fallbackBuilding, packs: rows.length, done, total, status, label }
}

/** One photo slot: the saved Drive photo, a queued (not yet saved) capture, or an empty placeholder. */
function PhotoSlot({ side, url, queued, alt, onRemoveQueued }: { side: JointPackSide; url?: string; queued?: string; alt: string; onRemoveQueued?: () => void }) {
  if (queued) {
    return (
      <div className="sl-photo queued">
        <img src={queued} alt={`${alt} (queued)`} />
        <span className="sl-photo-cap">{side} · queued</span>
        {onRemoveQueued && (
          <button type="button" className="sl-photo-x" aria-label={`Remove queued ${side} photo`} onClick={onRemoveQueued}>
            <Icon name="close" size={16} />
          </button>
        )}
      </div>
    )
  }
  if (url) {
    return (
      <a className="sl-photo" href={url} target="_blank" rel="noopener noreferrer" title={`Open the ${side} photo in Drive`}>
        <img src={driveThumbnailUrl(url)} alt={alt} loading="lazy" />
        <span className="sl-photo-cap">{side}</span>
      </a>
    )
  }
  return <div className="photo-ph">{side}: not taken</div>
}

export default function JointPackPhotosPanel() {
  const ctx = useOutletContext<ShellContext>()
  const folder = ctx.jointPackFolder
  const [settingsOpen, setSettingsOpen] = useState(false)
  const fn = useGetJointPackData()
  const reload = () => fn.trigger().result.catch(() => {})
  useEffect(() => {
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const data = fn.data
  const rows = useMemo(() => data?.rows ?? [], [data])
  const state = fn.error ? 'error' : !fn.data ? 'loading' : 'ready'
  const hasFolder = folder.trim().length > 0

  const assets = useMemo(() => {
    const set = new Set<string>()
    for (const a of data?.knownAssets ?? []) set.add(a)
    for (const r of rows) if (r.asset) set.add(r.asset)
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  }, [data, rows])

  const rowsByAsset = useMemo(() => {
    const map = new Map<string, JointPackRow[]>()
    for (const r of rows) {
      if (!map.has(r.asset)) map.set(r.asset, [])
      map.get(r.asset)!.push(r)
    }
    for (const list of map.values()) list.sort(byPackNumber)
    return map
  }, [rows])

  const fallbackBuilding = rows[0]?.building || DEFAULT_BUILDING
  const buildingFor = (asset: string) => rowsByAsset.get(asset)?.[0]?.building || fallbackBuilding
  const summaries = useMemo(() => assets.map((a) => summarize(a, rowsByAsset.get(a) ?? [], fallbackBuilding)), [assets, rowsByAsset, fallbackBuilding])

  const totals = useMemo(() => {
    const sidesOutstanding = rows.reduce((sum, r) => sum + (3 - doneCount(r)), 0)
    return { packs: rows.length, sidesOutstanding }
  }, [rows])

  const [view, setView] = useState<View>('list')
  const [search, setSearch] = useState('')
  const [selectedAsset, setSelectedAsset] = useState<string | null>(null)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [cameraTarget, setCameraTarget] = useState<{ asset: string; jp: string; n: number } | null>(null)
  const detailRef = useRef<HTMLDivElement>(null)
  const cameraRef = useRef<HTMLDivElement>(null)

  const q = search.trim().toLowerCase()
  const filteredSummaries = useMemo(() => (q ? summaries.filter((s) => s.asset.toLowerCase().includes(q) || s.building.toLowerCase().includes(q)) : summaries), [summaries, q])

  function pickAsset(asset: string, switchToList = false) {
    setSelectedAsset(asset)
    if (switchToList) setView('list')
    // On tablet/phone the detail pane stacks under the list, so bring it into view.
    if (window.matchMedia('(max-width: 1100px)').matches) window.setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  function openCamera(asset?: string, jp?: string) {
    setCameraOpen(true)
    if (asset) setCameraTarget({ asset, jp: jp ?? '', n: Date.now() })
    window.setTimeout(() => cameraRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  function openSettings() {
    setSettingsOpen(true)
    window.setTimeout(() => document.getElementById('jp-settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  const items: GItem[] = filteredSummaries.map((s) => ({
    id: s.asset,
    ref: s.asset,
    title: s.building,
    sub: s.packs ? `${s.done} of ${s.total} photos · ${s.packs} joint pack${s.packs === 1 ? '' : 's'}` : 'No joint packs yet',
    s: s.status,
    l: s.label,
    g: s.status,
  }))

  return (
    <>
      <ModuleBand
        id="jointpacks"
        actions={
          <>
            <button type="button" className="btn btn-outline" onClick={() => void reload()} disabled={fn.loading}>
              <Icon name="refresh" size={16} />
              {fn.loading ? 'Refreshing…' : 'Refresh'}
            </button>
            <button type="button" className="btn btn-primary" disabled={state !== 'ready'} aria-expanded={cameraOpen} onClick={() => (cameraOpen ? setCameraOpen(false) : openCamera(selectedAsset ?? undefined))}>
              <Icon name={cameraOpen ? 'close' : 'camera'} size={16} />
              {cameraOpen ? 'Close camera' : 'Open camera'}
            </button>
          </>
        }
      />

      <div className="between">
        <Seg label="View" options={VIEWS} value={view} onChange={setView} />
        <span className="muted">
          {state === 'ready' ? `${totals.packs} joint pack${totals.packs === 1 ? '' : 's'} · ${totals.sidesOutstanding} side${totals.sidesOutstanding === 1 ? '' : 's'} outstanding · ` : ''}
          Saved in Drive in one folder per asset: Joint Pack Photos / Asset
        </span>
      </div>

      <GoogleDriveConnect />

      {!hasFolder && (
        <Notice warn>
          No Google Drive destination folder is set, so photos can&apos;t be saved yet.{' '}
          <button type="button" className="mini-btn" onClick={openSettings}>
            Open module settings
          </button>
        </Notice>
      )}

      {cameraOpen && state === 'ready' && (
        <div ref={cameraRef}>
          <JointPackCamera
            assets={assets}
            rowsByAsset={rowsByAsset}
            buildingFor={buildingFor}
            folderId={folder}
            target={cameraTarget}
            onClose={() => setCameraOpen(false)}
            onLogged={() => void reload()}
          />
        </div>
      )}

      {state === 'loading' && (
        <div className="surface">
          <EmptyState>Loading joint packs…</EmptyState>
        </div>
      )}
      {state === 'error' && (
        <div className="surface">
          <EmptyState tone="error">
            Couldn&apos;t load Joint Pack data ({fn.error}).{' '}
            <button type="button" className="mini-btn" onClick={() => void reload()}>
              Retry
            </button>
          </EmptyState>
        </div>
      )}

      {state === 'ready' && view !== 'gallery' && (
        <div style={{ position: 'relative', maxWidth: 420 }}>
          <label htmlFor="jp-q" className="dd-sr">
            Find an asset
          </label>
          <span style={{ position: 'absolute', left: 12, top: 11, color: 'var(--neutrals-lightmode-light-mode-Textsecondary)' }}>
            <Icon name="search" size={18} />
          </span>
          <input id="jp-q" className="input" type="search" placeholder={`Find an asset (${assets.length} tracked)`} value={search} onChange={(e) => setSearch(e.target.value)} style={{ paddingLeft: 38 }} />
        </div>
      )}

      {state === 'ready' && view === 'board' && <GBoard cols={BOARD_COLS} items={items} selectedId={selectedAsset} onPick={(it) => pickAsset(String(it.id), true)} />}
      {state === 'ready' && view === 'cards' &&
        (items.length ? (
          <GCards grid="as-grid3" items={items} selectedId={selectedAsset} onPick={(it) => pickAsset(String(it.id), true)} />
        ) : (
          <div className="surface">
            <EmptyState>No assets match.</EmptyState>
          </div>
        ))}

      {state === 'ready' && view === 'list' && (
        <div className="as-split">
          <div className="stack-s sl-dir" role="list" aria-label="Assets">
            {filteredSummaries.length === 0 && <p className="muted">No assets match.</p>}
            {filteredSummaries.map((s) => (
              <button
                key={s.asset}
                type="button"
                role="listitem"
                className={'dir-item' + (selectedAsset === s.asset ? ' sel' : '')}
                aria-current={selectedAsset === s.asset ? 'true' : undefined}
                onClick={() => pickAsset(s.asset)}
                style={{ background: 'var(--neutrals-lightmode-light-mode-Surface)', border: '1px solid var(--neutrals-lightmode-light-mode-Border)', padding: '14px 16px' }}
              >
                <span className="between" style={{ width: '100%' }}>
                  <span className="stack-s" style={{ gap: 0 }}>
                    <b className="mono">{s.asset}</b>
                    <span className="muted">
                      {s.building} · {s.packs ? `${s.done} of ${s.total} photos` : 'no joint packs yet'}
                    </span>
                  </span>
                  <StatusBadge status={s.status} label={s.label} size="compact" />
                </span>
              </button>
            ))}
          </div>
          <aside className="drawer-pane" ref={detailRef}>
            <Card>
              {selectedAsset ? (
                <JointPackAssetDetail
                  key={selectedAsset}
                  asset={selectedAsset}
                  building={buildingFor(selectedAsset)}
                  rows={rowsByAsset.get(selectedAsset) ?? []}
                  folderId={folder}
                  onLogged={() => void reload()}
                  onShoot={(jp) => openCamera(selectedAsset, jp)}
                />
              ) : (
                <EmptyState>Pick an asset to see its joint packs and photos.</EmptyState>
              )}
            </Card>
          </aside>
        </div>
      )}

      {state === 'ready' && view === 'gallery' && <JointPackGallery rows={rows} />}

      <div id="jp-settings">
        <ModuleSettingsSection open={settingsOpen} onOpenChange={setSettingsOpen}>
          <Field
            label="Joint Pack Photos — Apps Script Web App URL"
            hint="The /exec URL from that project's Joint Pack Apps Script deployment (Deploy > Manage deployments)."
            initial={ctx.jointPackScriptUrl}
            canEdit={ctx.isAdmin}
            loading={ctx.settingsLoading}
            onSave={(v) => ctx.onSaveSetting('joint_pack_script_url', v)}
          />
          <Field
            label="Joint Pack Photos — Google Drive destination folder ID"
            hint="Open the destination folder in Drive and copy the ID from its URL (.../folders/<THIS PART>). Must be a folder the Joint Pack Apps Script's account can write to."
            initial={folder}
            canEdit={ctx.isAdmin}
            loading={ctx.settingsLoading}
            onSave={(v) => ctx.onSaveSetting('joint_pack_photos_folder', v)}
          />
          <span className="muted">
            Current destination: <span className="mono">{hasFolder ? folder : 'not set'}</span>
          </span>
        </ModuleSettingsSection>
      </div>
    </>
  )
}

type GalleryPhoto = { side: JointPackSide; url: string }
type GalleryGroup = { asset: string; jointPackNumber: string; photos: GalleryPhoto[] }

/** Every saved photo across every asset/Joint Pack #, one group per asset+pack, filterable by
 * side and searchable. Only sides that actually have a saved photo show up. */
function JointPackGallery({ rows }: { rows: JointPackRow[] }) {
  const [search, setSearch] = useState('')
  const [sideFilter, setSideFilter] = useState<Set<string>>(new Set([ALL]))
  const [limit, setLimit] = useState(60)

  const groups = useMemo(() => {
    const out: GalleryGroup[] = []
    for (const r of [...rows].sort((a, b) => a.asset.localeCompare(b.asset, undefined, { numeric: true }) || byPackNumber(a, b))) {
      const urls = sideUrls(r)
      const photos = SIDES.filter((side) => urls[side]).map((side) => ({ side, url: urls[side] }))
      if (photos.length > 0) out.push({ asset: r.asset, jointPackNumber: r.jointPackNumber, photos })
    }
    return out
  }, [rows])

  const q = search.trim().toLowerCase()
  const filtered = useMemo(
    () =>
      groups
        .map((g) => ({ ...g, photos: sideFilter.has(ALL) ? g.photos : g.photos.filter((p) => sideFilter.has(p.side)) }))
        .filter((g) => g.photos.length > 0 && (!q || `${g.asset} ${g.jointPackNumber}`.toLowerCase().includes(q))),
    [groups, sideFilter, q],
  )
  const totalPhotos = useMemo(() => groups.reduce((n, g) => n + g.photos.length, 0), [groups])
  const filteredPhotos = filtered.reduce((n, g) => n + g.photos.length, 0)

  return (
    <section className="stack" aria-label="Photo gallery">
      <div className="between">
        <FilterButtonGroup label="Side" options={[ALL, ...SIDES]} selected={sideFilter} onToggle={(v) => setSideFilter((cur) => toggleFilterValue(cur, v))} />
        <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 360 }}>
          <label htmlFor="jp-gq" className="dd-sr">
            Search photos
          </label>
          <span style={{ position: 'absolute', left: 12, top: 11, color: 'var(--neutrals-lightmode-light-mode-Textsecondary)' }}>
            <Icon name="search" size={18} />
          </span>
          <input id="jp-gq" className="input" type="search" placeholder="Search asset or Joint Pack #" value={search} onChange={(e) => setSearch(e.target.value)} style={{ paddingLeft: 38 }} />
        </div>
      </div>
      <span className="muted">
        {filteredPhotos} photo{filteredPhotos === 1 ? '' : 's'}
        {totalPhotos !== filteredPhotos ? ` of ${totalPhotos}` : ''}
      </span>
      {filtered.length === 0 ? (
        <div className="surface">
          <EmptyState>{groups.length ? 'No saved photos match.' : 'No photos saved yet.'}</EmptyState>
        </div>
      ) : (
        <>
          {filtered.slice(0, limit).map((g) => (
            <div className="stack-s" key={packKey(g.asset, g.jointPackNumber)}>
              <span className="flabel">
                <span className="mono">{g.asset}</span> · {g.jointPackNumber}
              </span>
              <div className="as-grid4">
                {g.photos.map((p) => (
                  <PhotoSlot key={p.side} side={p.side} url={p.url} alt={`${g.asset} ${g.jointPackNumber} ${p.side}`} />
                ))}
              </div>
            </div>
          ))}
          {filtered.length > limit && (
            <button type="button" className="btn btn-outline" style={{ alignSelf: 'flex-start' }} onClick={() => setLimit((n) => n + 60)}>
              Show more ({filtered.length - limit} more joint packs)
            </button>
          )}
        </>
      )}
    </section>
  )
}

/** The selected asset's joint packs, with top/side/bottom dots and photos, plus a file-picker
 * upload per joint pack for photos taken outside the in-page camera. */
function JointPackAssetDetail({
  asset,
  building,
  rows,
  folderId,
  onLogged,
  onShoot,
}: {
  asset: string
  building: string
  rows: JointPackRow[]
  folderId: string
  onLogged: () => void
  onShoot: (jp: string) => void
}) {
  const [newNumber, setNewNumber] = useState('')
  const [openNumber, setOpenNumber] = useState<string | null>(null)
  const isNew = openNumber != null && !rows.some((r) => r.jointPackNumber === openNumber)
  const list: JointPackRow[] = isNew ? [...rows, { row: 0, building, asset, jointPackNumber: openNumber!, topUrl: '', sideUrl: '', bottomUrl: '' }] : rows

  function start() {
    const n = newNumber.trim()
    if (!n) return
    setOpenNumber(n)
    setNewNumber('')
  }

  return (
    <div className="stack" style={{ padding: 4 }}>
      <div className="side-head">
        <h2 className="h2 mono" style={{ fontSize: 18 }}>
          {asset}
        </h2>
        <span className="muted">{building}</span>
      </div>
      {list.length === 0 && <p className="muted" style={{ margin: 0 }}>No joint packs logged for this asset yet. Start the first one below.</p>}
      {list.map((r) => (
        <JointPackRowItem
          key={r.jointPackNumber}
          row={r}
          building={building}
          asset={asset}
          folderId={folderId}
          open={openNumber === r.jointPackNumber}
          isNew={r.row === 0 && isNew && r.jointPackNumber === openNumber}
          onToggle={() => setOpenNumber(openNumber === r.jointPackNumber ? null : r.jointPackNumber)}
          onShoot={() => onShoot(r.jointPackNumber)}
          onLogged={() => {
            onLogged()
            setOpenNumber(null)
          }}
        />
      ))}
      <div className="stack-s sl-form" style={{ paddingTop: 8, borderTop: '1px solid var(--neutrals-lightmode-light-mode-Subtle)' }}>
        <label className="flabel" htmlFor="jp-new">
          Start a new joint pack
        </label>
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <input id="jp-new" className="input" placeholder="e.g. JPU-R03-PNM-01" value={newNumber} onChange={(e) => setNewNumber(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && start()} />
          <button type="button" className="btn btn-outline" disabled={!newNumber.trim()} onClick={start}>
            <Icon name="plus" size={16} />
            Start
          </button>
        </div>
      </div>
    </div>
  )
}

function JointPackRowItem({
  row,
  building,
  asset,
  folderId,
  open,
  isNew,
  onToggle,
  onShoot,
  onLogged,
}: {
  row: JointPackRow
  building: string
  asset: string
  folderId: string
  open: boolean
  isNew: boolean
  onToggle: () => void
  onShoot: () => void
  onLogged: () => void
}) {
  const logFn = useLogJointPackPhotos()
  const [pending, setPending] = useState<Pending>({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const urls = sideUrls(row)

  function setPendingSide(side: JointPackSide, dataUrl: string | null) {
    setPending((p) => {
      const next = { ...p }
      if (dataUrl) next[side] = dataUrl
      else delete next[side]
      return next
    })
  }

  async function pickFile(side: JointPackSide, file: File | null) {
    if (!file) return
    try {
      setPendingSide(side, await compressImageFile(file))
      setError('')
    } catch (err) {
      setError('Could not read that photo: ' + (err instanceof Error ? err.message : String(err)))
    }
  }

  async function save() {
    const entries = Object.entries(pending) as Array<[JointPackSide, string]>
    if (!entries.length) {
      setError('Attach at least one photo.')
      return
    }
    if (!folderId.trim()) {
      setError('Set a Google Drive destination folder in module settings first.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const photos = entries.map(([side, dataUrl]) => ({ side, dataUrl }))
      const r = await logFn.trigger({ building, asset, jointPackNumber: row.jointPackNumber, photos }).result
      setPending({})
      // Saved; anything else worth knowing (e.g. why it went through the shared account).
      if (r.notes.length) setError(r.notes.join(' '))
      onLogged()
    } catch (err) {
      setError('Failed to save: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  const queuedCount = Object.keys(pending).length

  return (
    <div className="stack-s" style={{ padding: '8px 0', borderTop: '1px solid var(--neutrals-lightmode-light-mode-Subtle)' }}>
      <div className="between">
        <b style={{ fontWeight: 600 }} className="mono">
          {row.jointPackNumber}
          {isNew && <span className="chip" style={{ marginLeft: 8, fontFamily: 'Roboto, sans-serif' }}>new</span>}
        </b>
        <span className="row" style={{ gap: 12 }}>
          {SIDES.map((side) => (
            <span className="row" style={{ gap: 4 }} key={side}>
              <span className={'side-dot ' + (urls[side] ? 'on' : 'off')} aria-hidden="true" />
              <span className="muted">
                {side}
                <span className="dd-sr">{urls[side] ? ' photographed' : ' not taken'}</span>
              </span>
            </span>
          ))}
        </span>
      </div>
      <div className="thumbs">
        {SIDES.map((side) => (
          <PhotoSlot key={side} side={side} url={urls[side]} queued={pending[side]} alt={`${asset} ${row.jointPackNumber} ${side}`} onRemoveQueued={() => setPendingSide(side, null)} />
        ))}
      </div>
      <div className="row">
        <button type="button" className="mini-btn" onClick={onShoot}>
          <Icon name="camera" size={14} />
          Shoot with camera
        </button>
        <button type="button" className="mini-btn" aria-expanded={open} onClick={onToggle}>
          <Icon name={open ? 'close' : 'upload'} size={14} />
          {open ? 'Close upload' : 'Upload files'}
        </button>
      </div>
      {open && (
        <div className="stack-s">
          <div className="thumbs">
            {SIDES.map((side) => (
              <label key={side} className="btn btn-outline" style={{ minWidth: 0, paddingInline: 8, whiteSpace: 'normal', textAlign: 'center' }}>
                <Icon name="upload" size={16} />
                {side}
                {urls[side] ? ' (replace)' : ''}
                <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => void pickFile(side, e.target.files?.[0] ?? null)} />
              </label>
            ))}
          </div>
          <div className="row">
            <button type="button" className="btn btn-primary" disabled={saving || queuedCount === 0} onClick={save}>
              {saving ? 'Saving…' : `Save photos (${queuedCount} queued)`}
            </button>
          </div>
        </div>
      )}
      {error && (
        <span className="muted" role="alert" style={{ color: '#d64545' }}>
          {error}
        </span>
      )}
    </div>
  )
}

/**
 * The in-page camera. The stream is requested once when this opens and stays alive while the
 * crew switches asset, Joint Pack # and side, so walking a row of assets never means re-granting
 * camera permission. Captures queue up per asset + Joint Pack # and "Save photos (N queued)"
 * uploads every queued pack to Drive.
 */
function JointPackCamera({
  assets,
  rowsByAsset,
  buildingFor,
  folderId,
  target,
  onClose,
  onLogged,
}: {
  assets: string[]
  rowsByAsset: Map<string, JointPackRow[]>
  buildingFor: (asset: string) => string
  folderId: string
  target: { asset: string; jp: string; n: number } | null
  onClose: () => void
  onLogged: () => void
}) {
  const logFn = useLogJointPackPhotos()
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [cameraError, setCameraError] = useState('')
  const [ready, setReady] = useState(false)

  const [asset, setAsset] = useState<string>(target?.asset ?? assets[0] ?? '')
  const assetRows = useMemo(() => rowsByAsset.get(asset) ?? [], [rowsByAsset, asset])
  const [jp, setJp] = useState<string>(target?.jp || assetRows[0]?.jointPackNumber || '')
  const [side, setSide] = useState<JointPackSide>('Top')
  const [queue, setQueue] = useState<Record<string, Pending>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [savedMsg, setSavedMsg] = useState('')

  // Opening the camera from a specific joint pack points it there without restarting the stream.
  useEffect(() => {
    if (!target) return
    setAsset(target.asset)
    setJp(target.jp || rowsByAsset.get(target.asset)?.[0]?.jointPackNumber || '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.n])

  function changeAsset(a: string) {
    setAsset(a)
    // The previous Joint Pack # belongs to the asset we just left.
    setJp(rowsByAsset.get(a)?.[0]?.jointPackNumber ?? '')
  }

  const activeRow = assetRows.find((r) => r.jointPackNumber === jp.trim())
  const existing = activeRow ? sideUrls(activeRow) : { Top: '', Side: '', Bottom: '' }
  const activeKey = packKey(asset, jp.trim())
  const pending = queue[activeKey] ?? {}

  // Jump to the first side that still needs a photo whenever the pack changes.
  useEffect(() => {
    setSide(SIDES.find((s) => !existing[s] && !pending[s]) ?? 'Top')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey])

  useEffect(() => {
    let cancelled = false
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError("This browser can't use the camera in the page. Use a joint pack's “Upload files” instead.")
        return
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play()
          setReady(true)
        }
      } catch (err) {
        setCameraError(err instanceof Error ? err.message : 'Could not open the camera.')
      }
    }
    void start()
    return () => {
      cancelled = true
      streamRef.current?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  function capture() {
    const video = videoRef.current
    if (!video || !video.videoWidth || !asset || !jp.trim()) return
    const scale = Math.min(1, MAX_CAPTURE_DIM / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
    const c2d = canvas.getContext('2d')
    if (!c2d) return
    c2d.drawImage(video, 0, 0, canvas.width, canvas.height)
    const dataUrl = canvas.toDataURL('image/jpeg', CAPTURE_QUALITY)
    setQueue((p) => ({ ...p, [activeKey]: { ...p[activeKey], [side]: dataUrl } }))
    setSavedMsg('')
    const stillNeeded = SIDES.filter((s) => s !== side && !existing[s] && !pending[s])
    if (stillNeeded.length) setSide(stillNeeded[0])
  }

  function removeQueued(key: string, s: JointPackSide) {
    setQueue((p) => {
      const next = { ...(p[key] ?? {}) }
      delete next[s]
      const out = { ...p, [key]: next }
      if (!Object.keys(next).length) delete out[key]
      return out
    })
  }

  const queuedPacks = Object.entries(queue).filter(([, sides]) => Object.keys(sides).length > 0)
  const queuedCount = queuedPacks.reduce((n, [, sides]) => n + Object.keys(sides).length, 0)

  async function saveAll() {
    if (!queuedCount) {
      setError('Capture at least one photo first.')
      return
    }
    if (!folderId.trim()) {
      setError('Set a Google Drive destination folder in module settings first.')
      return
    }
    setSaving(true)
    setError('')
    setSavedMsg('')
    let saved = 0
    let asUser = 0
    const notes = new Set<string>()
    const failures: string[] = []
    for (const [key, sides] of queuedPacks) {
      const [a, n] = key.split('::')
      const photos = (Object.entries(sides) as Array<[JointPackSide, string]>).map(([s, dataUrl]) => ({ side: s, dataUrl }))
      try {
        const r = await logFn.trigger({ building: buildingFor(a), asset: a, jointPackNumber: n, photos }).result
        saved += photos.length
        if (r.asUser) asUser += photos.length
        r.notes.forEach((x) => notes.add(x))
        setQueue((p) => {
          const next = { ...p }
          delete next[key]
          return next
        })
      } catch (err) {
        failures.push(`${a} ${n}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    setSaving(false)
    if (saved) {
      const how = asUser === saved ? ' under your name' : asUser === 0 ? ' through the shared ArcSite account' : ''
      setSavedMsg(`Saved ${saved} photo${saved === 1 ? '' : 's'} to Drive${how}.${notes.size ? ' ' + Array.from(notes).join(' ') : ''}`)
      onLogged()
    }
    if (failures.length) setError('Some photos weren’t saved (they’re still queued): ' + failures.join('; '))
  }

  const jpListId = `jp-list-${asset.replace(/\W+/g, '-')}`

  return (
    <Card>
      <div className="as-split" style={{ padding: 4 }}>
        <div className="stack-s">
          {cameraError ? (
            <div className="cam" role="alert" style={{ padding: 16, textAlign: 'center' }}>
              <Icon name="camera" size={32} />
              <span>{cameraError}</span>
            </div>
          ) : (
            <div className="jp-cam">
              {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
              <video ref={videoRef} className="sl-video jp-cam-video" playsInline muted aria-label="Live camera preview" />
              {!ready && (
                <div className="cam" style={{ position: 'absolute', inset: 0 }}>
                  <Icon name="camera" size={32} />
                  <span>Starting camera…</span>
                </div>
              )}
              {/* Controls on the preview itself, so on an iPad (where the form stacks below the
                  video) the side and shutter are always in reach without scrolling. */}
              <div className="jp-cam-top">
                <span className="jp-cam-target">
                  {asset && jp.trim() ? (
                    <>
                      <span className="mono">{asset}</span> · <span className="mono">{jp.trim()}</span>
                    </>
                  ) : (
                    'Pick an asset and Joint Pack #'
                  )}
                </span>
                <div className="jp-cam-sides" role="radiogroup" aria-label="Side to photograph">
                  {SIDES.map((s) => (
                    <button key={s} type="button" role="radio" aria-checked={side === s} className={'jp-cam-side' + (side === s ? ' on' : '')} onClick={() => setSide(s)}>
                      {s}
                      {pending[s] ? <span className="jp-cam-mark">queued</span> : existing[s] ? <span className="jp-cam-mark">✓</span> : null}
                    </button>
                  ))}
                </div>
              </div>
              <div className="jp-cam-bottom">
                <span />
                <button
                  type="button"
                  className="jp-shutter"
                  disabled={!ready || !asset || !jp.trim()}
                  aria-label={`Take the ${side.toLowerCase()} photo`}
                  title={`Take the ${side.toLowerCase()} photo`}
                  onClick={capture}
                >
                  <span />
                </button>
                <button type="button" className="btn btn-primary jp-cam-save" disabled={saving || queuedCount === 0} onClick={saveAll}>
                  {saving ? 'Saving…' : `Save (${queuedCount})`}
                </button>
              </div>
            </div>
          )}
          <span className="muted">The live camera stays on while you pick the next shot. Tap the round button to take the selected side.</span>
        </div>

        <div className="stack sl-form">
          <div className="between">
            <h2 className="h2">Capture</h2>
            <button type="button" className="icon-btn" aria-label="Close camera" onClick={onClose}>
              <Icon name="close" />
            </button>
          </div>
          <div className="field">
            <label htmlFor="jp-a">Asset</label>
            <AssetPicker id="jp-a" options={assets} value={asset} onChange={(a) => a && changeAsset(a)} loading={false} />
          </div>
          <div className="field">
            <label htmlFor="jp-n">Joint Pack #</label>
            <input id="jp-n" className="input mono" list={jpListId} value={jp} placeholder="Pick below or type a new one" onChange={(e) => setJp(e.target.value)} />
            <datalist id={jpListId}>
              {assetRows.map((r) => (
                <option key={r.jointPackNumber} value={r.jointPackNumber} />
              ))}
            </datalist>
            {assetRows.length > 0 && (
              <div className="row" role="group" aria-label="Existing joint packs">
                {assetRows.map((r) => {
                  const k = packKey(asset, r.jointPackNumber)
                  const q = Object.keys(queue[k] ?? {}).length
                  const left = 3 - doneCount(r)
                  return (
                    <button key={r.jointPackNumber} type="button" className={'mini-btn' + (jp.trim() === r.jointPackNumber ? ' ok' : '')} aria-pressed={jp.trim() === r.jointPackNumber} onClick={() => setJp(r.jointPackNumber)}>
                      <span className="mono">{r.jointPackNumber}</span>
                      <span className="muted" style={{ fontSize: 11 }}>{left === 0 ? '✓' : q ? `${q} queued` : `${left} left`}</span>
                    </button>
                  )
                })}
              </div>
            )}
            {jp.trim() && !activeRow && <span className="muted">New joint pack. It&apos;s created when you save.</span>}
          </div>
          <div className="field">
            <span className="flabel">Side</span>
            <Seg<JointPackSide>
              label="Side"
              value={side}
              onChange={setSide}
              options={SIDES.map((s) => ({ value: s, label: `${s}${pending[s] ? ' · queued' : existing[s] ? ' ✓' : ''}` }))}
            />
            {existing[side] && !pending[side] && <span className="muted">Already photographed. A new capture replaces it.</span>}
          </div>
          <div className="row">
            {cameraError ? null : <span className="muted">Take photos with the round button on the camera.</span>}
            <button type="button" className="btn btn-primary" disabled={saving || queuedCount === 0} onClick={saveAll}>
              {saving ? 'Saving…' : `Save photos (${queuedCount} queued)`}
            </button>
          </div>
          {savedMsg && (
            <span className="muted" role="status" style={{ color: 'var(--lp-ink)' }}>
              {savedMsg}
            </span>
          )}
          {error && (
            <span className="muted" role="alert" style={{ color: '#d64545' }}>
              {error}
            </span>
          )}
          {queuedPacks.length > 0 && (
            <div className="stack-s">
              <span className="lbl">Queued</span>
              {queuedPacks.map(([key, sides]) => {
                const [a, n] = key.split('::')
                return (
                  <div className="stack-s" key={key}>
                    <span className="muted">
                      <span className="mono">{a}</span> · {n}
                    </span>
                    <div className="thumbs">
                      {(Object.entries(sides) as Array<[JointPackSide, string]>).map(([s, url]) => (
                        <PhotoSlot key={s} side={s} queued={url} alt={`${a} ${n} ${s}`} onRemoveQueued={() => removeQueued(key, s)} />
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </Card>
  )
}
