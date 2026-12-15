import { useEffect, useMemo, useRef, useState } from 'react'
import { useGetEquipmentAttributes, useSaveAssetAttributes } from '../../../lib/api'
import type { AssetAttributeRow } from '../../../lib/api'
import ModuleBand from '../../../arclab/ModuleBand'
import { Card, EmptyState, Icon, Notice } from '../../../arclab/ui'
import MultiBoxOcrModal from './MultiBoxOcrModal'
import QrScanPanel from './QrScanPanel'
import CapabilityNotice from './CapabilityNotice'
import AssetPicker from './AssetPicker'
import './siteLogging.css'

const ASSET_NAME_KEYS = ['Asset Name', 'Asset']

function assetNameOf(row: AssetAttributeRow): string {
  for (const k of ASSET_NAME_KEYS) if (row[k]) return row[k]
  return ''
}

/** Blank or "TBD" counts as a missing value (highlighted in red, counted in the badge). */
function isTbd(value: string): boolean {
  const t = (value ?? '').trim().toUpperCase()
  return t === '' || t === 'TBD'
}

type AttrEntry = { key: string; display: string; value: string }
type Group = { name: string; entries: AttrEntry[] }
/** Which scanner is open, and for which group (none = every attribute of the asset). */
type Scan = { kind: 'photo' | 'qr'; group?: string }

const PhotoScanIcon = () => (
  <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4M6 10h8" />
  </svg>
)
const QrIcon = () => (
  <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
    <rect x="3" y="3" width="5" height="5" />
    <rect x="12" y="3" width="5" height="5" />
    <rect x="3" y="12" width="5" height="5" />
    <path d="M12 12h2v2h-2zM15 15h2v2h-2zM12 16v1M16 12h1" />
  </svg>
)

/** Splits "Group: Attribute" keys into { group, display } — ungrouped keys land under "General",
 * which goes first, then the rest A–Z (same order as LaunchPad). */
function groupAttributes(row: AssetAttributeRow): Group[] {
  const groups = new Map<string, AttrEntry[]>()
  for (const [key, value] of Object.entries(row)) {
    if (ASSET_NAME_KEYS.includes(key)) continue
    const colon = key.indexOf(':')
    const groupName = colon !== -1 ? key.slice(0, colon).trim() : 'General'
    const display = colon !== -1 ? key.slice(colon + 1).trim() : key
    if (!groups.has(groupName)) groups.set(groupName, [])
    groups.get(groupName)!.push({ key, display, value })
  }
  return Array.from(groups.entries())
    .map(([name, entries]) => ({ name, entries }))
    .sort((a, b) => (a.name === 'General' ? -1 : b.name === 'General' ? 1 : a.name.localeCompare(b.name)))
}

export default function AssetAttributesManager({ canEdit, available }: { canEdit: boolean; available: boolean }) {
  if (!available) {
    return (
      <>
        <ModuleBand id="attributes" />
        <CapabilityNotice
          feature="Asset Attributes"
          id="attributes"
          reason="Not enabled for this project yet — turn it on in Settings once this project's Apps Script has the getEquipmentAttributes/saveAttributes/saveImageOnly/ocrImage actions."
        />
      </>
    )
  }
  return <AttributesScreen canEdit={canEdit} />
}

function AttributesScreen({ canEdit }: { canEdit: boolean }) {
  const fn = useGetEquipmentAttributes()
  const saveFn = useSaveAssetAttributes()
  const reload = () => fn.trigger().result.catch(() => {})

  useEffect(() => {
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const rows = useMemo(() => fn.data ?? [], [fn.data])
  const state = fn.error ? 'error' : !fn.data ? 'loading' : 'ready'

  const [selectedAsset, setSelectedAsset] = useState<string | null>(null)
  const [form, setForm] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [scan, setScan] = useState<Scan | null>(null)
  const [missingOnly, setMissingOnly] = useState(false)
  const [scanNote, setScanNote] = useState('')
  const scanRef = useRef<HTMLDivElement>(null)

  function openScan(next: Scan) {
    setScan((cur) => (cur && cur.kind === next.kind && cur.group === next.group ? null : next))
    setScanNote('')
    // Opened from a group card further down: bring the scanner into view.
    requestAnimationFrame(() => scanRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  const selectedRow = useMemo(() => (selectedAsset ? rows.find((r) => assetNameOf(r) === selectedAsset) ?? null : null), [rows, selectedAsset])

  // Reset the editable copy whenever a different asset is selected (or its data reloads).
  useEffect(() => {
    setForm(selectedRow ? { ...selectedRow } : {})
    setError('')
  }, [selectedRow])

  const assets = useMemo(
    () => Array.from(new Set(rows.map(assetNameOf).filter(Boolean))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    [rows],
  )

  const groups = useMemo(() => groupAttributes(form), [form])
  const changedKeys = useMemo(() => (selectedRow ? Object.keys(form).filter((k) => (form[k] ?? '') !== (selectedRow[k] ?? '')) : []), [form, selectedRow])
  const dirty = changedKeys.length > 0
  const missingCount = useMemo(() => groups.reduce((n, g) => n + g.entries.filter((e) => isTbd(e.value)).length, 0), [groups])

  function pickAsset(a: string) {
    if (!a || a === selectedAsset) return
    if (dirty && !window.confirm(`Discard ${changedKeys.length} unsaved change${changedKeys.length === 1 ? '' : 's'} to ${selectedAsset}?`)) return
    setSelectedAsset(a)
    setSaved(false)
    setScan(null)
    setScanNote('')
  }

  function applyOcrResults(results: Array<{ key: string; text: string }>) {
    if (!results.length) return
    setScanNote(`Filled ${results.length} value${results.length === 1 ? '' : 's'} from the scan. Check them, then Save changes.`)
    setForm((f) => {
      const next = { ...f }
      for (const r of results) next[r.key] = r.text
      return next
    })
    setSaved(false)
  }

  async function save() {
    if (!selectedRow || !selectedAsset || !canEdit) return
    const changes = changedKeys.map((k) => ({ attribute: k, newValue: form[k] ?? '' }))
    if (!changes.length) return
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      await saveFn.trigger({ assetName: selectedAsset, changes }).result
      await fn.trigger().result
      setSaved(true)
      setScanNote('')
      setScanNote('')
    } catch (err) {
      setError('Failed to save: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  // A scan opened from a group card only offers that group's attributes (as LaunchPad does).
  const scanEntries = groups
    .filter((g) => !scan?.group || g.name === scan.group)
    .flatMap((g) => g.entries.map((e) => ({ key: e.key, display: e.display, group: g.name })))

  return (
    <>
      <ModuleBand
        id="attributes"
        actions={
          <>
            <button type="button" className="btn btn-outline" onClick={() => void reload()} disabled={fn.loading}>
              <Icon name="refresh" size={16} />
              {fn.loading ? 'Refreshing…' : 'Refresh'}
            </button>
            {canEdit && (
              <button type="button" className="btn btn-outline" disabled={!selectedRow} aria-expanded={scan?.kind === 'photo' && !scan.group} onClick={() => openScan({ kind: 'photo' })} title={selectedRow ? undefined : 'Pick an asset first'}>
                <PhotoScanIcon />
                Scan photo
              </button>
            )}
            {canEdit && (
              <button type="button" className="btn btn-outline" disabled={!selectedRow} aria-expanded={scan?.kind === 'qr' && !scan.group} onClick={() => openScan({ kind: 'qr' })} title={selectedRow ? undefined : 'Pick an asset first'}>
                <QrIcon />
                Scan QR
              </button>
            )}
            {canEdit && (
              <button type="button" className="btn btn-primary" disabled={!dirty || saving} onClick={save}>
                {saving ? 'Saving…' : dirty ? `Save changes (${changedKeys.length})` : 'Save changes'}
              </button>
            )}
          </>
        }
      />

      {state === 'loading' && (
        <div className="surface">
          <EmptyState>Loading asset attributes…</EmptyState>
        </div>
      )}
      {state === 'error' && (
        <div className="surface">
          <EmptyState tone="error">
            Couldn&apos;t load asset attributes ({fn.error}).{' '}
            <button type="button" className="mini-btn" onClick={() => void reload()}>
              Retry
            </button>
          </EmptyState>
        </div>
      )}

      {state === 'ready' && (
        <>
          <div className="row sl-form">
            <label htmlFor="aa-asset" className="flabel">
              Asset
            </label>
            <div style={{ width: 280, maxWidth: '100%' }}>
              <AssetPicker id="aa-asset" options={assets} value={selectedAsset ?? ''} onChange={pickAsset} loading={false} placeholder={`Search ${assets.length} assets…`} />
            </div>
            {selectedRow && <span className={'cnt-chip' + (missingCount ? ' alert' : '')}>{missingCount} missing value{missingCount === 1 ? '' : 's'}</span>}
            {selectedRow && missingCount > 0 && (
              <label className="sl-check">
                <input type="checkbox" className="chk" checked={missingOnly} onChange={(e) => setMissingOnly(e.target.checked)} /> Only missing
              </label>
            )}
            {canEdit && <span className="muted">Only changed fields are sent.</span>}
          </div>

          {!canEdit && <Notice>You can view attributes. Sign in as an authorized editor to edit them or scan a nameplate.</Notice>}
          {error && <Notice warn>{error}</Notice>}
          {saved && !dirty && <Notice>Saved {selectedAsset}. LaunchPad sees the same values.</Notice>}

          {scanNote && <Notice>{scanNote}</Notice>}

          <div ref={scanRef} style={{ scrollMarginTop: 16 }}>
            {scan?.kind === 'photo' && selectedRow && selectedAsset && canEdit && (
              <MultiBoxOcrModal
                key={`${selectedAsset}|${scan.group ?? ''}`}
                assetName={selectedAsset}
                groupName={scan.group}
                entries={scanEntries}
                onApply={applyOcrResults}
                onClose={() => setScan(null)}
              />
            )}
            {scan?.kind === 'qr' && selectedRow && selectedAsset && canEdit && (
              <QrScanPanel
                key={`${selectedAsset}|${scan.group ?? ''}`}
                assetName={selectedAsset}
                groupName={scan.group}
                entries={scanEntries}
                onApply={applyOcrResults}
                onClose={() => setScan(null)}
              />
            )}
          </div>

          {!selectedRow ? (
            <div className="surface">
              <EmptyState>{assets.length ? 'Pick an asset above to view and edit its attributes.' : 'No assets found in the attributes sheet.'}</EmptyState>
            </div>
          ) : (
            <div className="as-grid3" style={{ alignItems: 'start' }}>
              {groups.map((g, gi) => {
                const entries = missingOnly ? g.entries.filter((e) => isTbd(e.value)) : g.entries
                if (!entries.length) return null
                const groupMissing = g.entries.filter((e) => isTbd(e.value)).length
                return (
                  <Card key={g.name}>
                    <div className="stack sl-form" style={{ padding: 4 }}>
                      <div className="aa-group-head">
                        <h2 className="h3">{g.name}</h2>
                        {groupMissing > 0 && <span className="cnt-chip alert">{groupMissing} missing</span>}
                        {canEdit && (
                          <>
                            <button type="button" className="mini-btn" aria-label={`Scan photo for ${g.name}`} aria-pressed={scan?.kind === 'photo' && scan.group === g.name} onClick={() => openScan({ kind: 'photo', group: g.name })}>
                              <PhotoScanIcon />
                              Photo
                            </button>
                            <button type="button" className="mini-btn" aria-label={`Scan QR for ${g.name}`} aria-pressed={scan?.kind === 'qr' && scan.group === g.name} onClick={() => openScan({ kind: 'qr', group: g.name })}>
                              <QrIcon />
                              QR
                            </button>
                          </>
                        )}
                      </div>
                      {entries.map((entry, i) => {
                        const value = form[entry.key] ?? ''
                        const missing = isTbd(value)
                        const changed = selectedRow && (selectedRow[entry.key] ?? '') !== value
                        const id = `aa-f${gi}-${i}`
                        return (
                          <div className="field" key={entry.key}>
                            <label htmlFor={id} title={entry.key}>
                              {entry.display}
                              {changed && (
                                <span className="chip" style={{ marginLeft: 8 }}>
                                  edited
                                </span>
                              )}
                            </label>
                            <input
                              id={id}
                              className={'input' + (missing ? ' missing' : '')}
                              aria-invalid={missing}
                              value={value}
                              readOnly={!canEdit}
                              onChange={(e) => {
                                setForm((f) => ({ ...f, [entry.key]: e.target.value }))
                                setSaved(false)
                              }}
                            />
                          </div>
                        )
                      })}
                    </div>
                  </Card>
                )
              })}
            </div>
          )}
        </>
      )}
    </>
  )
}
