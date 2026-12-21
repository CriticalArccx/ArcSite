import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useOutletContext } from 'react-router-dom'
import { syncJointPackOutbox, useGetJointPackData, useLogJointPackPhotos } from '../../../lib/api'
import { OUTBOX_UPLOADED_EVENT, useJointPackOutbox, type OutboxItem } from '../../../lib/jointPackOutbox'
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
import { GBoard, GCards } from './siteLoggingUi'
import type { GCol, GItem } from './siteLoggingUi'
import { PHOTO_MAX_DIM, PHOTO_QUALITY, checkPhoto, toJpeg } from '../photoQuality'
import './siteLogging.css'

/** ImageCapture (Chrome/Android): a full-resolution still from the camera, not a video frame. */
type ImageCaptureLike = {
  takePhoto(settings?: { imageWidth?: number; imageHeight?: number; fillLightMode?: string }): Promise<Blob>
  getPhotoCapabilities?(): Promise<{ imageWidth?: { max?: number }; imageHeight?: { max?: number }; fillLightMode?: string[] }>
}

/**
 * ARC-657: how this camera's flash can be used from the page, if at all.
 * - 'fill': ImageCapture can fire the real flash with the photo (Chrome/Android).
 * - 'torch': the light can be switched on; it's turned on just for the photo.
 * - null: the browser can't control it (Safari on many iPads), or there's no flash.
 */
type FlashMode = 'fill' | 'torch' | null

async function detectFlash(track: MediaStreamTrack): Promise<FlashMode> {
  if (ImageCaptureCtor) {
    try {
      const caps = await new ImageCaptureCtor(track).getPhotoCapabilities?.()
      if (caps?.fillLightMode?.includes('flash')) return 'fill'
    } catch {
      // Not available: try the torch below.
    }
  }
  const caps = (track.getCapabilities?.() ?? {}) as { torch?: boolean }
  return caps.torch ? 'torch' : null
}

function setTorch(track: MediaStreamTrack, on: boolean): Promise<void> {
  return track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }).catch(() => {})
}

/** Time for the camera's exposure to settle once the light is on. */
const TORCH_SETTLE_MS = 450
const ImageCaptureCtor = (globalThis as unknown as { ImageCapture?: new (track: MediaStreamTrack) => ImageCaptureLike }).ImageCapture

/**
 * ARC-652: ask for the camera's highest resolution. `ideal` never fails: the browser gives the
 * closest it has (often 4032x3024 or 3840x2160 on an iPad's back camera, instead of the 640x480
 * it gives when no size is asked for).
 */
const CAMERA_CONSTRAINTS: MediaTrackConstraints = {
  facingMode: { ideal: 'environment' },
  width: { ideal: 4096 },
  height: { ideal: 3072 },
}

/** The photo to take: a full-resolution still where the browser can, otherwise the video frame. */
async function takeStill(video: HTMLVideoElement, track: MediaStreamTrack | undefined, flash: FlashMode = null): Promise<string> {
  if (flash === 'torch' && track) {
    await setTorch(track, true)
    await new Promise((r) => setTimeout(r, TORCH_SETTLE_MS))
    try {
      // The frame from the lit stream: a separate still can reset the light on some phones.
      return toJpeg(video, video.videoWidth, video.videoHeight)
    } finally {
      await setTorch(track, false)
    }
  }
  if (ImageCaptureCtor && track) {
    try {
      const ic = new ImageCaptureCtor(track)
      const caps = await ic.getPhotoCapabilities?.().catch(() => undefined)
      const w = caps?.imageWidth?.max
      const h = caps?.imageHeight?.max
      const blob = await ic.takePhoto({ ...(w && h ? { imageWidth: w, imageHeight: h } : {}), ...(flash === 'fill' ? { fillLightMode: 'flash' } : {}) })
      const bmp = await createImageBitmap(blob)
      try {
        return toJpeg(bmp, bmp.width, bmp.height)
      } finally {
        bmp.close()
      }
    } catch {
      // Fall through to the video frame.
    }
  }
  return toJpeg(video, video.videoWidth, video.videoHeight)
}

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

/**
 * ARC-716: photos saved on this device but not yet in Drive. They're laid over the sheet's rows as
 * their small thumbnails (data: URLs), so a pack shows them as taken, "waiting to upload", and the
 * camera moves past those sides. A pack started offline gets a row of its own until it uploads.
 */
const WAITING_PLACEHOLDER = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='
const isWaiting = (url: string) => url.startsWith('data:')
function withOutbox(rows: JointPackRow[], items: OutboxItem[]): JointPackRow[] {
  if (!items.length) return rows
  const out = rows.map((r) => ({ ...r }))
  for (const it of items) {
    let r = out.find((x) => x.asset === it.asset && x.jointPackNumber === it.jointPackNumber)
    if (!r) {
      r = { row: 0, building: it.building, asset: it.asset, jointPackNumber: it.jointPackNumber, topUrl: '', sideUrl: '', bottomUrl: '' }
      out.push(r)
    }
    for (const side of it.sides) {
      const thumb = it.thumbs[side] || WAITING_PLACEHOLDER
      if (side === 'Top') r.topUrl = thumb
      else if (side === 'Side') r.sideUrl = thumb
      else r.bottomUrl = thumb
    }
  }
  return out
}

function sideUrls(row: Pick<JointPackRow, 'topUrl' | 'sideUrl' | 'bottomUrl'>): Record<JointPackSide, string> {
  return { Top: row.topUrl, Side: row.sideUrl, Bottom: row.bottomUrl }
}
function doneCount(row: Pick<JointPackRow, 'topUrl' | 'sideUrl' | 'bottomUrl'>): number {
  return [row.topUrl, row.sideUrl, row.bottomUrl].filter(Boolean).length
}
/**
 * ARC-699: pack number order everywhere packs are listed: by the number after JPU/JPL, so a pair
 * sits together, with the upper (JPU) above the lower (JPL).
 */
function comparePackNumbers(a: string, b: string) {
  const x = splitPack(a)
  const y = splitPack(b)
  const rank = (l: Level | null) => (l === 'Lower' ? 1 : 0)
  return x.base.localeCompare(y.base, undefined, { numeric: true, sensitivity: 'base' }) || rank(x.level) - rank(y.level) || a.localeCompare(b, undefined, { numeric: true })
}
function byPackNumber(a: JointPackRow, b: JointPackRow) {
  return comparePackNumbers(a.jointPackNumber, b.jointPackNumber)
}
const packKey = (asset: string, jp: string) => `${asset}::${jp}`

/**
 * ARC-697: the upper (JPU-…) and lower (JPL-…) joint packs with the same rest of the number, such
 * as JPU-R04-MDA-04 and JPL-R04-MDA-04, are one choice: photographed together, upper Top, Side,
 * Bottom, then lower Top, Side, Bottom. Each is still its own row in the sheet and its own files
 * in Drive. A pack numbered any other way stays on its own.
 */
type Level = 'Upper' | 'Lower'
const LEVELS: Level[] = ['Upper', 'Lower']
const LEVEL_PREFIX: Record<Level, string> = { Upper: 'JPU', Lower: 'JPL' }

function splitPack(n: string): { base: string; level: Level | null } {
  const m = /^JP([UL])[-_ ]?(.+)$/i.exec(n.trim())
  return m ? { base: m[2], level: m[1].toUpperCase() === 'U' ? 'Upper' : 'Lower' } : { base: n.trim(), level: null }
}

/** One choosable joint pack: an upper/lower pair, or a pack numbered some other way. */
type PackGroup = { id: string; label: string; packs: Array<{ level: Level | null; jp: string }> }

/** The group a pack number belongs to; a pair's missing half gets the matching number. */
function groupFor(n: string, rows: JointPackRow[]): PackGroup {
  const { base, level } = splitPack(n)
  if (!level) return { id: n.trim(), label: n.trim(), packs: [{ level: null, jp: n.trim() }] }
  const find = (l: Level) =>
    rows.find((r) => {
      const p = splitPack(r.jointPackNumber)
      return p.level === l && p.base.toLowerCase() === base.toLowerCase()
    })?.jointPackNumber ?? `${LEVEL_PREFIX[l]}-${base}`
  return { id: `pair:${base.toLowerCase()}`, label: base, packs: LEVELS.map((l) => ({ level: l, jp: find(l) })) }
}

/** An asset's joint packs as choices, in number order. */
function groupPacks(rows: JointPackRow[]): PackGroup[] {
  const seen = new Map<string, PackGroup>()
  for (const r of rows) {
    const g = groupFor(r.jointPackNumber, rows)
    if (!seen.has(g.id)) seen.set(g.id, g)
  }
  return Array.from(seen.values()).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
}

type AssetSummary = { asset: string; building: string; packs: number; done: number; total: number; status: Status; label: string }

function summarize(asset: string, rows: JointPackRow[], fallbackBuilding: string): AssetSummary {
  const done = rows.reduce((n, r) => n + doneCount(r), 0)
  const total = rows.length * 3
  const status: Status = done === 0 ? 'notStarted' : done < total ? 'partial' : 'success'
  const label = status === 'notStarted' ? 'Not started' : status === 'partial' ? 'Partly photographed' : 'Complete'
  return { asset, building: rows[0]?.building || fallbackBuilding, packs: groupPacks(rows).length, done, total, status, label }
}

/** One photo slot: the saved Drive photo, a queued (not yet saved) capture, or an empty placeholder. */
function PhotoSlot({
  side,
  url,
  queued,
  alt,
  flag,
  onRemoveQueued,
}: {
  side: JointPackSide
  url?: string
  queued?: string
  alt: string
  /** ARC-664: the quality check's short label ("Blurry", …) when this queued photo failed it. */
  flag?: string
  onRemoveQueued?: () => void
}) {
  if (queued) {
    return (
      <div className={'sl-photo queued' + (flag ? ' flagged' : '')}>
        <img src={queued} alt={`${alt} (queued${flag ? `, ${flag.toLowerCase()}` : ''})`} />
        {flag && (
          <span className="jp-flag" title={`${flag}: consider retaking`}>
            ✗ {flag}
          </span>
        )}
        <span className="sl-photo-cap">{side} · queued</span>
        {onRemoveQueued && (
          <button type="button" className="sl-photo-x" aria-label={`Remove queued ${side} photo`} onClick={onRemoveQueued}>
            <Icon name="close" size={16} />
          </button>
        )}
      </div>
    )
  }
  if (url && isWaiting(url)) {
    return (
      <div className="sl-photo waiting" title="Saved on this device. It uploads to Drive when there’s a connection.">
        {url !== WAITING_PLACEHOLDER && <img src={url} alt={`${alt} (waiting to upload)`} />}
        <span className="sl-photo-cap">{side} · waiting to upload</span>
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

  // ARC-716: reload once photos waiting on this device have uploaded, or the connection is back.
  useEffect(() => {
    const on = () => void reload()
    window.addEventListener(OUTBOX_UPLOADED_EVENT, on)
    window.addEventListener('online', on)
    return () => {
      window.removeEventListener(OUTBOX_UPLOADED_EVENT, on)
      window.removeEventListener('online', on)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const data = fn.data
  const outbox = useJointPackOutbox()
  const waiting = useMemo(() => outbox.items.filter((i) => i.project === CURRENT_PROJECT), [outbox.items])
  const rows = useMemo(() => withOutbox(data?.rows ?? [], waiting), [data, waiting])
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
    let packs = 0
    for (const list of rowsByAsset.values()) packs += groupPacks(list).length
    return { packs, sidesOutstanding }
  }, [rows, rowsByAsset])

  const [view, setView] = useState<View>('list')
  const [search, setSearch] = useState('')
  const [selectedAsset, setSelectedAsset] = useState<string | null>(null)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [cameraTarget, setCameraTarget] = useState<{ asset: string; jp: string; n: number } | null>(null)
  const detailRef = useRef<HTMLDivElement>(null)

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

      <OutboxNotice cachedAt={data?.cachedAt ?? null} />

      <div className="between m-tools">
        <Seg label="View" options={VIEWS} value={view} onChange={setView} />
        <span className="muted">
          {state === 'ready' ? `${totals.packs} joint pack${totals.packs === 1 ? '' : 's'} · ${totals.sidesOutstanding} side${totals.sidesOutstanding === 1 ? '' : 's'} outstanding · ` : ''}
          Saved in Drive in one folder per asset: Joint Pack Photos / Asset
        </span>
      </div>

      {!hasFolder && (
        <Notice warn>
          No Google Drive destination folder is set, so photos can&apos;t be saved yet.{' '}
          <button type="button" className="mini-btn" onClick={openSettings}>
            Open module settings
          </button>
        </Notice>
      )}

      {cameraOpen && state === 'ready' && (
        <>
          <JointPackCamera
            assets={assets}
            rowsByAsset={rowsByAsset}
            buildingFor={buildingFor}
            folderId={folder}
            target={cameraTarget}
            onClose={() => setCameraOpen(false)}
            onLogged={() => void reload()}
          />
        </>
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
        <div className="m-tools" style={{ position: 'relative', maxWidth: 420 }}>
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

/** ARC-716: what's offline or waiting to upload, on the joint pack page. */
function OutboxNotice({ cachedAt }: { cachedAt: number | null }) {
  const { items, syncing: bgSync, uploading, online } = useJointPackOutbox()
  const syncing = bgSync || uploading > 0
  const mine = items.filter((i) => i.project === CURRENT_PROJECT)
  const photos = mine.reduce((n, i) => n + i.sides.length, 0)
  const elsewhere = items.filter((i) => i.project !== CURRENT_PROJECT).reduce((n, i) => n + i.sides.length, 0)
  const failing = mine.filter((i) => i.attempts > 0 && i.lastError)
  if (online && !cachedAt && !photos && !elsewhere) return null
  const plural = (n: number) => `${n} photo${n === 1 ? '' : 's'}`
  const time = cachedAt ? new Date(cachedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''
  return (
    <Notice warn={failing.length > 0}>
      <span className="stack-s" style={{ gap: 4 }}>
        {!online && <span>You&apos;re offline. Photos you save stay on this device and upload to Drive automatically when you&apos;re back online.</span>}
        {cachedAt && <span>Showing the joint pack list saved on this device on {time}.</span>}
        {photos > 0 && (
          <span>
            {plural(photos)} waiting to upload{syncing ? ': uploading now…' : '.'}{' '}
            {online && !syncing && (
              <button type="button" className="mini-btn" onClick={() => void syncJointPackOutbox(true)}>
                Upload now
              </button>
            )}
          </span>
        )}
        {failing.map((i) => (
          <span key={i.id}>
            Couldn&apos;t upload <span className="mono">{i.asset}</span> <span className="mono">{i.jointPackNumber}</span>: {i.lastError} It&apos;ll try again.
          </span>
        ))}
        {elsewhere > 0 && <span>{plural(elsewhere)} from another project will upload when you switch back to it.</span>}
      </span>
    </Notice>
  )
}

type GalleryPhoto = { side: JointPackSide; url: string }
type GalleryPack = { jointPackNumber: string; level: Level | null; photos: GalleryPhoto[] }
/** ARC-699: one block per asset + joint pack; a pair holds its upper pack above its lower. */
type GalleryGroup = { asset: string; id: string; label: string; packs: GalleryPack[] }

/** Every saved photo across every asset/Joint Pack #, one group per asset+pack, filterable by
 * side and searchable. Only sides that actually have a saved photo show up. */
function JointPackGallery({ rows }: { rows: JointPackRow[] }) {
  const [search, setSearch] = useState('')
  const [sideFilter, setSideFilter] = useState<Set<string>>(new Set([ALL]))
  const [limit, setLimit] = useState(60)

  const groups = useMemo(() => {
    const out: GalleryGroup[] = []
    const byId = new Map<string, GalleryGroup>()
    for (const r of [...rows].sort((a, b) => a.asset.localeCompare(b.asset, undefined, { numeric: true }) || byPackNumber(a, b))) {
      const urls = sideUrls(r)
      const photos = SIDES.filter((side) => urls[side]).map((side) => ({ side, url: urls[side] }))
      if (photos.length === 0) continue
      const g = groupFor(r.jointPackNumber, [r])
      const id = `${r.asset}::${g.id}`
      let group = byId.get(id)
      if (!group) {
        group = { asset: r.asset, id, label: g.label, packs: [] }
        byId.set(id, group)
        out.push(group)
      }
      group.packs.push({ jointPackNumber: r.jointPackNumber, level: splitPack(r.jointPackNumber).level, photos })
    }
    return out
  }, [rows])

  const q = search.trim().toLowerCase()
  const filtered = useMemo(
    () =>
      groups
        .filter((g) => !q || `${g.asset} ${g.label} ${g.packs.map((p) => p.jointPackNumber).join(' ')}`.toLowerCase().includes(q))
        .map((g) => ({
          ...g,
          packs: g.packs.map((p) => ({ ...p, photos: sideFilter.has(ALL) ? p.photos : p.photos.filter((ph) => sideFilter.has(ph.side)) })).filter((p) => p.photos.length > 0),
        }))
        .filter((g) => g.packs.length > 0),
    [groups, sideFilter, q],
  )
  const countPhotos = (list: GalleryGroup[]) => list.reduce((n, g) => n + g.packs.reduce((m, p) => m + p.photos.length, 0), 0)
  const totalPhotos = useMemo(() => countPhotos(groups), [groups])
  const filteredPhotos = countPhotos(filtered)

  return (
    <section className="stack" aria-label="Photo gallery">
      <div className="between m-tools">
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
            <div className={'stack-s' + (g.packs.some((p) => p.level) ? ' jp-pair' : '')} key={g.id}>
              <span className="flabel">
                <span className="mono">{g.asset}</span> · {g.packs.some((p) => p.level) ? <span className="mono">{g.label}</span> : g.packs[0].jointPackNumber}
              </span>
              {g.packs.map((p) => (
                <div className="stack-s" key={p.jointPackNumber}>
                  {p.level && (
                    <span className="muted">
                      {p.level} · <span className="mono">{p.jointPackNumber}</span>
                    </span>
                  )}
                  <div className="as-grid4">
                    {p.photos.map((ph) => (
                      <PhotoSlot key={ph.side} side={ph.side} url={ph.url} alt={`${g.asset} ${p.jointPackNumber} ${ph.side}`} />
                    ))}
                  </div>
                </div>
              ))}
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
      {groupPacks(list).map((g) => (
        <div key={g.id} className={g.packs.length > 1 ? 'jp-pair' : undefined}>
          {g.packs.length > 1 && (
            <span className="lbl">
              Joint pack <span className="mono">{g.label}</span> · upper &amp; lower
            </span>
          )}
          {g.packs.map((p) => {
            const r = list.find((x) => x.jointPackNumber === p.jp)
            if (!r) return null
            return (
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
            )
          })}
        </div>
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
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  /** ARC-652: what the quality check found in each queued photo. */
  const [warnings, setWarnings] = useState<Partial<Record<JointPackSide, { label: string; problems: string[] }>>>({})
  const urls = sideUrls(row)

  function setPendingSide(side: JointPackSide, dataUrl: string | null) {
    setWarnings((w) => {
      const next = { ...w }
      delete next[side]
      return next
    })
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
      const dataUrl = await compressImageFile(file, PHOTO_MAX_DIM, PHOTO_QUALITY)
      setPendingSide(side, dataUrl)
      setError('')
      const { problems, label } = await checkPhoto(dataUrl).catch(() => ({ problems: [] as string[], label: '' }))
      if (problems.length) setWarnings((w) => ({ ...w, [side]: { label, problems } }))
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
    setNote('')
    try {
      const photos = entries.map(([side, dataUrl]) => ({ side, dataUrl }))
      const r = await logFn.trigger({ building, asset, jointPackNumber: row.jointPackNumber, photos }).result
      setPending({})
      setWarnings({})
      // Saved; anything else worth knowing (e.g. an earlier photo that couldn't be removed).
      if (r.queued) setNote('No connection: saved on this device. It uploads to Drive automatically when you’re back online.')
      else if (r.notes.length) setError(r.notes.join(' '))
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
              <span className={'side-dot ' + (urls[side] ? (isWaiting(urls[side]) ? 'wait' : 'on') : 'off')} aria-hidden="true" />
              <span className="muted">
                {side}
                <span className="dd-sr">{urls[side] ? (isWaiting(urls[side]) ? ' waiting to upload' : ' photographed') : ' not taken'}</span>
              </span>
            </span>
          ))}
        </span>
      </div>
      <div className="thumbs">
        {SIDES.map((side) => (
          <PhotoSlot
            key={side}
            side={side}
            url={urls[side]}
            queued={pending[side]}
            flag={warnings[side]?.label}
            alt={`${asset} ${row.jointPackNumber} ${side}`}
            onRemoveQueued={() => setPendingSide(side, null)}
          />
        ))}
      </div>
      {SIDES.filter((s) => warnings[s]?.problems.length).map((s) => (
        <span key={s} className="jp-warn" role="alert">
          <b>{s} photo may need retaking.</b> {(warnings[s]?.problems ?? []).join(' ')} Choose it again to replace it, or remove it.
        </span>
      ))}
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
      {note && (
        <span className="muted" role="status">
          {note}
        </span>
      )}
      {error && (
        <span className="muted" role="alert" style={{ color: '#d64545' }}>
          {error}
        </span>
      )}
    </div>
  )
}

/** ARC-663: wide enough to keep the joint pack panel docked beside the camera. */
const PANEL_DOCK_QUERY = '(min-width: 700px)'

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setMatches(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return matches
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
  const [savingCount, setSavingCount] = useState(0)
  const saveChain = useRef<Promise<void>>(Promise.resolve())
  const [error, setError] = useState('')
  const [savedMsg, setSavedMsg] = useState('')
  const [taking, setTaking] = useState(false)
  /** ARC-662: the openable panel on the right for choosing the next joint pack or asset. */
  const [panelOpen, setPanelOpen] = useState(false)
  /**
   * ARC-663: on a screen wide enough (any iPad, either way round) the panel stays docked on the
   * right the whole time the camera is open; the preview keeps the rest of the screen. Narrow
   * phones keep the openable panel.
   */
  const docked = useMediaQuery(PANEL_DOCK_QUERY)
  const [assetSearch, setAssetSearch] = useState('')
  const [newJp, setNewJp] = useState('')
  const nativeRef = useRef<HTMLInputElement>(null)
  const aliveRef = useRef(true)

  // Full screen: the page behind doesn't scroll; Escape closes the panel.
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])
  useEffect(() => {
    if (!panelOpen || docked) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPanelOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [panelOpen, docked])
  /** ARC-652: a photo the quality check flagged, waiting for Retake or Keep. */
  const [review, setReview] = useState<{ key: string; side: JointPackSide; dataUrl: string; problems: string[] } | null>(null)
  const [resolution, setResolution] = useState('')
  /**
   * ARC-664: queued photos the quality check flagged, by pack + side. `dataUrl` ties the flag to
   * that exact photo, so a retake (or removing it) clears the ✗.
   */
  const [flags, setFlags] = useState<Record<string, { dataUrl: string; label: string }>>({})
  const flagFor = (key: string, s: JointPackSide) => {
    const f = flags[`${key}|${s}`]
    return f && queue[key]?.[s] === f.dataUrl ? f.label : ''
  }
  /** ARC-657: flash for photos, on by default where the camera's flash can be used. */
  const [flashMode, setFlashMode] = useState<FlashMode>(null)
  const [flashOn, setFlashOn] = useState(true)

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
    setJp(groupPacks(rowsByAsset.get(a) ?? [])[0]?.packs[0]?.jp ?? '')
  }

  const activeRow = assetRows.find((r) => r.jointPackNumber === jp.trim())
  const existing = activeRow ? sideUrls(activeRow) : { Top: '', Side: '', Bottom: '' }
  const activeKey = packKey(asset, jp.trim())
  const pending = queue[activeKey] ?? {}

  // ARC-697: the pair (or single pack) being photographed, and its shots in order:
  // upper Top, Side, Bottom, then lower Top, Side, Bottom.
  const group = jp.trim() ? groupFor(jp, assetRows) : null
  const shots = (group?.packs ?? []).flatMap((p) => SIDES.map((s) => ({ jp: p.jp, side: s, level: p.level })))
  const existingOf = (n: string) => {
    const r = assetRows.find((x) => x.jointPackNumber === n)
    return r ? sideUrls(r) : { Top: '', Side: '', Bottom: '' }
  }
  const pendingOf = (n: string): Pending => queue[packKey(asset, n)] ?? {}
  const needed = (sh: { jp: string; side: JointPackSide }) => !existingOf(sh.jp)[sh.side] && !pendingOf(sh.jp)[sh.side]
  const levelOf = (n: string) => splitPack(n).level

  // Whenever the pair changes, start at its first shot that still needs a photo.
  useEffect(() => {
    const first = shots.find(needed) ?? shots[0]
    if (!first) return
    setJp(first.jp)
    setSide(first.side)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset, group?.id])

  /** Opens (or reopens) the in-page camera stream. */
  async function startCamera() {
    {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError("This browser can't use the camera in the page. Use a joint pack's “Upload files” instead.")
        return
      }
      try {
        const stream = await navigator.mediaDevices
          .getUserMedia({ video: CAMERA_CONSTRAINTS, audio: false })
          // Some older browsers reject size hints outright: open the camera without them.
          .catch(() => navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }))
        if (!aliveRef.current) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current?.getTracks().forEach((t) => t.stop())
        streamRef.current = stream
        const track = stream.getVideoTracks()[0]
        // Keep refocusing as the camera moves, where the browser supports it (Chrome/Android).
        await track?.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {})
        if (track) void detectFlash(track).then((m) => aliveRef.current && setFlashMode(m))
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play()
          setReady(true)
          const v = videoRef.current
          if (v.videoWidth) setResolution(`${v.videoWidth} × ${v.videoHeight}`)
        }
      } catch (err) {
        setCameraError(err instanceof Error ? err.message : 'Could not open the camera.')
      }
    }
  }

  useEffect(() => {
    aliveRef.current = true
    void startCamera()
    return () => {
      aliveRef.current = false
      streamRef.current?.getTracks().forEach((t) => t.stop())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function capture() {
    const video = videoRef.current
    if (!video || !video.videoWidth || !asset || !jp.trim() || taking) return
    const key = activeKey
    const shotSide = side
    setTaking(true)
    let dataUrl: string
    try {
      dataUrl = await takeStill(video, streamRef.current?.getVideoTracks()[0], flashOn ? flashMode : null)
    } catch (err) {
      setError('Could not take the photo: ' + (err instanceof Error ? err.message : String(err)))
      setTaking(false)
      return
    }
    await queuePhoto(key, shotSide, dataUrl)
    setTaking(false)
  }

  /** Queues a photo for this pack and side, moves on to the next side, and checks it. */
  async function queuePhoto(key: string, shotSide: JointPackSide, dataUrl: string) {
    setQueue((p) => ({ ...p, [key]: { ...p[key], [shotSide]: dataUrl } }))
    setSavedMsg('')
    setError('')
    // Move on to the next shot that still needs a photo, in order (ARC-697).
    const shotJp = key.slice(key.indexOf('::') + 2)
    const at = shots.findIndex((sh) => sh.jp === shotJp && sh.side === shotSide)
    const order = at >= 0 ? [...shots.slice(at + 1), ...shots.slice(0, at)] : shots
    const next = order.find((sh) => !(sh.jp === shotJp && sh.side === shotSide) && needed(sh))
    if (next) {
      setJp(next.jp)
      setSide(next.side)
    }
    // ARC-652: check it straight away; a photo that looks wrong is offered for retaking.
    const { problems, label } = await checkPhoto(dataUrl).catch(() => ({ problems: [] as string[], label: '' }))
    setFlags((f) => {
      const next = { ...f }
      if (problems.length) next[`${key}|${shotSide}`] = { dataUrl, label }
      else delete next[`${key}|${shotSide}`]
      return next
    })
    if (problems.length) setReview({ key, side: shotSide, dataUrl, problems })
  }

  /**
   * ARC-662: a photo from the device's own camera (on an iPad, the Camera app's flash works there,
   * which Safari doesn't let the page use). Afterwards the in-page preview is resumed, or reopened
   * if iOS stopped it.
   */
  async function onNativePhoto(input: HTMLInputElement) {
    const file = input.files?.[0]
    input.value = ''
    if (!file || !asset || !jp.trim()) return
    const key = activeKey
    const shotSide = side
    setTaking(true)
    try {
      await queuePhoto(key, shotSide, await compressImageFile(file, PHOTO_MAX_DIM, PHOTO_QUALITY))
    } catch (err) {
      setError('Could not read that photo: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setTaking(false)
    }
    const track = streamRef.current?.getVideoTracks()[0]
    if (!track || track.readyState === 'ended') {
      setReady(false)
      await startCamera()
    } else {
      await videoRef.current?.play().catch(() => {})
    }
  }

  function retake() {
    if (!review) return
    removeQueued(review.key, review.side)
    const [a, n] = review.key.split('::')
    if (a === asset) {
      setJp(n)
      setSide(review.side)
    }
    setReview(null)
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

  // Forget flags for photos that are no longer queued (saved, removed or replaced).
  useEffect(() => {
    setFlags((f) => {
      const stale = Object.keys(f).filter((k) => {
        const [key, s] = k.split('|') as [string, JointPackSide]
        return queue[key]?.[s] !== f[k].dataUrl
      })
      if (!stale.length) return f
      const next = { ...f }
      for (const k of stale) delete next[k]
      return next
    })
  }, [queue])

  const queuedPacks = Object.entries(queue)
    .filter(([, sides]) => Object.keys(sides).length > 0)
    .sort(([a], [b]) => {
      const [aa, an] = a.split('::')
      const [ba, bn] = b.split('::')
      return aa.localeCompare(ba, undefined, { numeric: true }) || comparePackNumbers(an, bn)
    })
  const queuedCount = queuedPacks.reduce((n, [, sides]) => n + Object.keys(sides).length, 0)

  /**
   * Uploads these queued packs one after another. Saves run one at a time (chained), so an
   * auto-save started by switching asset and a "Save" tap never upload the same pack twice.
   */
  function savePacks(packs: Array<[string, Pending]>): Promise<number> {
    const run = async (): Promise<number> => {
      if (!folderId.trim()) {
        setError('Set a Google Drive destination folder in module settings first.')
        return packs.length
      }
      setSavingCount((n) => n + 1)
      setError('')
      let saved = 0
      let kept = 0
      let asUser = 0
      const assetsSaved = new Set<string>()
      const notes = new Set<string>()
      const failures: string[] = []
      for (const [key, sides] of packs) {
        const [a, n] = key.split('::')
        const photos = (Object.entries(sides) as Array<[JointPackSide, string]>).map(([s, dataUrl]) => ({ side: s, dataUrl }))
        try {
          const r = await logFn.trigger({ building: buildingFor(a), asset: a, jointPackNumber: n, photos }).result
          if (r.queued) kept += photos.length
          else saved += photos.length
          assetsSaved.add(a)
          if (r.asUser) asUser += photos.length
          r.notes.forEach((x) => notes.add(x))
          // Only drop what was uploaded: a photo retaken meanwhile stays queued.
          setQueue((p) => {
            const cur = { ...(p[key] ?? {}) }
            for (const ph of photos) if (cur[ph.side] === ph.dataUrl) delete cur[ph.side]
            const next = { ...p, [key]: cur }
            if (!Object.keys(cur).length) delete next[key]
            return next
          })
        } catch (err) {
          failures.push(`${a} ${n}: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
      setSavingCount((n) => n - 1)
      if (saved || kept) {
        const how = asUser === saved ? ' under your Google account' : ''
        const where = Array.from(assetsSaved).join(', ')
        const plural = (n: number) => `${n} photo${n === 1 ? '' : 's'}`
        const parts: string[] = []
        if (saved) parts.push(`Saved ${plural(saved)} for ${where} to Drive${how}.`)
        // ARC-716: no connection; kept on this device and uploaded when it's back.
        if (kept) parts.push(`No connection: ${plural(kept)}${saved ? '' : ` for ${where}`} saved on this device. They upload automatically when you’re back online.`)
        if (notes.size) parts.push(Array.from(notes).join(' '))
        setSavedMsg(parts.join(' '))
        onLogged()
      }
      if (failures.length) setError('Some photos weren’t saved (they’re still queued): ' + failures.join('; '))
      return failures.length
    }
    const next = saveChain.current.then(run, run)
    saveChain.current = next.then(() => undefined)
    return next
  }

  function saveAll() {
    if (!queuedCount) {
      setError('Capture at least one photo first.')
      return
    }
    void savePacks(queuedPacks)
  }

  /**
   * ARC-654: picking another asset saves the photos queued for the one being left. The panel
   * stays open so the joint pack can be picked next.
   */
  function switchAsset(next: string) {
    if (next === asset) return
    const leaving = queuedPacks.filter(([key]) => key.split('::')[0] === asset)
    setReview(null)
    changeAsset(next)
    if (leaving.length) void savePacks(leaving)
  }

  /**
   * ARC-662: picking a joint pack closes the panel, back to the camera. ARC-697: a number typed
   * without JPU/JPL is taken as an upper/lower pair.
   */
  function pickJp(n: string) {
    const typed = n.trim()
    setJp(splitPack(typed).level || !typed ? typed : `${LEVEL_PREFIX.Upper}-${typed}`)
    setNewJp('')
    setPanelOpen(false)
  }

  const groupTitle = group ? (group.packs.length > 1 ? `${group.label} · ${levelOf(jp) ?? ''}` : group.label) : ''

  /** Closing saves anything still queued first, so no photo is left behind. */
  async function close() {
    if (queuedCount && (await savePacks(queuedPacks)) > 0) return
    onClose()
  }

  const saving = savingCount > 0
  const aq = assetSearch.trim().toLowerCase()
  const drawerAssets = aq ? assets.filter((a) => a.toLowerCase().includes(aq)) : assets
  const queuedFor = (a: string) => queuedPacks.filter(([key]) => key.split('::')[0] === a).reduce((n, [, s]) => n + Object.keys(s).length, 0)

  const overlay = (
    <div className={'jp-full' + (docked ? ' docked' : '')} role="dialog" aria-modal="true" aria-label="Joint pack camera">
      <div className="jp-stage">
        {cameraError ? (
          <div className="cam jp-full-msg" role="alert">
            <Icon name="camera" size={32} />
            <span>{cameraError}</span>
          </div>
        ) : (
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <video ref={videoRef} className="jp-full-video" playsInline muted aria-label="Live camera preview" />
        )}
        {!ready && !cameraError && (
          <div className="cam jp-full-msg">
            <Icon name="camera" size={32} />
            <span>Starting camera…</span>
          </div>
        )}

        {/* ARC-662: the native camera (the iPad's own Camera, which has the flash). Its photo is
            queued for the current side and checked like any other. */}
        <input ref={nativeRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void onNativePhoto(e.target)} />

        {review && (
          <div className="jp-cam-review" role="alertdialog" aria-labelledby="jp-review-title">
            <img src={review.dataUrl} alt={`The ${review.side.toLowerCase()} photo just taken`} />
            <div className="stack-s">
              <b id="jp-review-title">The {review.side.toLowerCase()} photo may need retaking</b>
              <ul>
                {review.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
              <div className="row">
                <button type="button" className="btn btn-primary" onClick={retake}>
                  <Icon name="camera" size={16} />
                  Retake
                </button>
                <button type="button" className="btn btn-outline" onClick={() => setReview(null)}>
                  Keep it
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="jp-cam-top">
          <button type="button" className="jp-pill" aria-label="Close camera" title={queuedCount ? 'Save and close' : 'Close'} disabled={saving} onClick={() => void close()}>
            <Icon name="close" size={18} />
          </button>
          <div className="jp-cam-shots">
            {(group?.packs ?? [{ level: null, jp: '' }]).map((p) => {
              const ex = existingOf(p.jp)
              const pe = pendingOf(p.jp)
              const k = packKey(asset, p.jp)
              return (
                <div key={p.jp || 'none'} className="jp-cam-sides" role="radiogroup" aria-label={p.level ? `${p.level} joint pack (${p.jp}) side` : 'Side to photograph'}>
                  {p.level && <span className="jp-cam-level">{p.level}</span>}
                  {SIDES.map((s) => {
                    const on = jp.trim() === p.jp && side === s
                    const fl = pe[s] ? flagFor(k, s) : ''
                    return (
                      <button
                        key={s}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        className={'jp-cam-side' + (on ? ' on' : '')}
                        onClick={() => {
                          if (p.jp) setJp(p.jp)
                          setSide(s)
                        }}
                      >
                        {s}
                        {fl ? (
                          <span className="jp-cam-mark bad" title={`${fl}: consider retaking`}>
                            ✗ {fl}
                          </span>
                        ) : pe[s] ? (
                          <span className="jp-cam-mark">queued</span>
                        ) : ex[s] ? (
                          <span className="jp-cam-mark">✓</span>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
          {docked ? (
            <span />
          ) : (
            <button type="button" className="jp-pill jp-pill-target" aria-expanded={panelOpen} aria-controls="jp-panel" onClick={() => setPanelOpen(true)}>
              <span className="jp-cam-target">
                {asset ? <span className="mono">{asset}</span> : 'Pick an asset'}
                {groupTitle ? (
                  <>
                    {' · '}
                    <span className="mono">{groupTitle}</span>
                  </>
                ) : null}
              </span>
              <Icon name="list" size={18} />
            </button>
          )}
        </div>

        {(savedMsg || error || saving) && (
          <div className={'jp-toast' + (error ? ' err' : '')} role={error ? 'alert' : 'status'}>
            {error || (saving ? 'Saving…' : savedMsg)}
          </div>
        )}

        <div className="jp-cam-bottom">
          <span className="jp-cam-left">
            <button
              type="button"
              className={'jp-pill jp-cam-flash' + (flashMode && flashOn ? ' on' : '')}
              aria-pressed={Boolean(flashMode) && flashOn}
              disabled={!flashMode}
              title={flashMode ? (flashOn ? 'Flash on: tap to turn off' : 'Flash off: tap to turn on') : 'This browser can’t switch the flash on. Use Native camera for the flash.'}
              onClick={() => setFlashOn((v) => !v)}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" fill={flashMode && flashOn ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
              </svg>
              {flashMode ? (flashOn ? 'Flash on' : 'Flash off') : 'No flash'}
            </button>
            <button type="button" className="jp-pill" disabled={!asset || !jp.trim() || taking || Boolean(review)} title="Open the device's own camera, which has the flash" onClick={() => nativeRef.current?.click()}>
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" fill="currentColor" />
              </svg>
              Native camera
            </button>
            <span className="jp-cam-res">{resolution ? `Camera ${resolution}` : ''}</span>
          </span>
          <button
            type="button"
            className="jp-shutter"
            disabled={!ready || !asset || !jp.trim() || taking || Boolean(review)}
            aria-label={`Take the ${levelOf(jp) ? `${levelOf(jp)!.toLowerCase()} ` : ''}${side.toLowerCase()} photo`}
            title={`Take the ${levelOf(jp) ? `${levelOf(jp)!.toLowerCase()} ` : ''}${side.toLowerCase()} photo`}
            onClick={capture}
          >
            <span />
          </button>
          {docked ? (
            // Save is at the foot of the docked panel.
            <span />
          ) : (
            <button type="button" className="btn btn-primary jp-cam-save" disabled={saving || queuedCount === 0} onClick={saveAll}>
              {saving ? 'Saving…' : `Save (${queuedCount})`}
            </button>
          )}
        </div>
      </div>

      {(docked || panelOpen) && (
        <>
          {!docked && <div className="jp-scrim" onClick={() => setPanelOpen(false)} />}
          <aside id="jp-panel" className="jp-panel surface" aria-label="Choose joint pack and asset">
            <div className="side-head">
              <div className="stack-s" style={{ gap: 0, minWidth: 0 }}>
                <span className="lbl">Now photographing</span>
                <h2 className="h2 mono" style={{ overflowWrap: 'anywhere' }}>
                  {asset || 'No asset'}
                  {groupTitle ? ` · ${groupTitle}` : ''}
                </h2>
              </div>
              {!docked && (
                <button type="button" className="icon-btn" aria-label="Close panel" onClick={() => setPanelOpen(false)}>
                  <Icon name="close" />
                </button>
              )}
            </div>

            <div className="jp-panel-body">
              <section className="stack-s" aria-labelledby="jp-panel-jp">
                <span className="lbl" id="jp-panel-jp">
                  Joint pack · <span className="mono">{asset}</span>
                </span>
                {assetRows.length > 0 ? (
                  <ul className="jp-asset-list">
                    {groupPacks(assetRows).map((g) => {
                      const on = group?.id === g.id
                      const q = g.packs.reduce((n, p) => n + Object.keys(pendingOf(p.jp)).length, 0)
                      const status = g.packs
                        .map((p) => {
                          const left = SIDES.filter((s) => !existingOf(p.jp)[s]).length
                          const txt = left === 0 ? 'done' : `${left} left`
                          return p.level ? `${p.level} ${txt}` : left === 0 ? 'All 3 sides done' : `${left} side${left === 1 ? '' : 's'} left`
                        })
                        .join(' · ')
                      return (
                        <li key={g.id}>
                          <button type="button" className={'jp-asset-item' + (on ? ' on' : '')} aria-current={on ? 'true' : undefined} onClick={() => pickJp(g.packs[0].jp)}>
                            <span className="mono">{g.label}</span>
                            <span className="muted">
                              {status}
                              {q ? ` · ${q} queued` : ''}
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <span className="muted">No joint packs yet for this asset.</span>
                )}
                <form
                  className="row"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (newJp.trim()) pickJp(newJp.trim())
                  }}
                >
                  <input className="input mono" style={{ flex: 1, minWidth: 0 }} value={newJp} placeholder="New pack, e.g. R04-MDA-20" aria-label="New Joint Pack # (upper and lower)" onChange={(e) => setNewJp(e.target.value)} />
                  <button type="submit" className="btn btn-outline" disabled={!newJp.trim()}>
                    Use
                  </button>
                </form>
              </section>

              <section className="stack-s" aria-labelledby="jp-panel-assets">
                <span className="lbl" id="jp-panel-assets">
                  Asset
                </span>
                <input className="input" type="search" placeholder="Search assets" aria-label="Search assets" value={assetSearch} onChange={(e) => setAssetSearch(e.target.value)} />
                {queuedFor(asset) > 0 && <span className="muted">Picking another asset saves the {queuedFor(asset)} photo(s) queued for {asset}.</span>}
                <ul className="jp-asset-list">
                  {drawerAssets.map((a) => {
                    const s = summarize(a, rowsByAsset.get(a) ?? [], buildingFor(a))
                    const q = queuedFor(a)
                    return (
                      <li key={a}>
                        <button type="button" className={'jp-asset-item' + (a === asset ? ' on' : '')} aria-current={a === asset ? 'true' : undefined} onClick={() => switchAsset(a)}>
                          <span className="mono">{a}</span>
                          <span className="muted">
                            {s.packs ? `${s.done}/${s.total} sides` : 'No joint packs yet'}
                            {q ? ` · ${q} queued` : ''}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                  {!drawerAssets.length && <li className="muted">No assets match.</li>}
                </ul>
              </section>

              {queuedPacks.length > 0 && (
                <section className="stack-s">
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
                            <PhotoSlot key={s} side={s} queued={url} flag={flagFor(key, s)} alt={`${a} ${n} ${s}`} onRemoveQueued={() => removeQueued(key, s)} />
                          ))}
                        </div>
                      </div>
                    )
                  })}
                </section>
              )}
            </div>
            <div className="jp-panel-foot">
              <button type="button" className="btn btn-primary" style={{ width: '100%' }} disabled={saving || queuedCount === 0} onClick={saveAll}>
                {saving ? 'Saving…' : `Save photos (${queuedCount} queued)`}
              </button>
            </div>
          </aside>
        </>
      )}
    </div>
  )

  return createPortal(overlay, document.querySelector('.as-root') ?? document.body)
}
