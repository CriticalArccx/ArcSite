import { useState } from 'react'
import type { SealSummary } from '../types'
import { parseOmitted, parseSealNumberParts } from '../utils'
import { hasCapability } from '../../../lib/project'
import { Icon } from '../../../arclab/ui'
import './siteLogging.css'

type SealInstance = {
  id: number
  start: string
  end: string
  omit: string
  subArea: string
  notes: string
}

export type SealPayloadRow = {
  asset_name: string
  location: string
  sub_area: string
  seal_number: string
  inspection_date: string
  inspection_notes: string
  status: string
}

/**
 * One individually-editable row in the preview grid, generated from a seal range before it's
 * saved. Mirrors the "Add Seals" -> "Generate Preview" -> "Confirm & Save"/"Cancel & Discard"
 * flow in tamperseal.html: nothing hits the database until the preview is confirmed, and any row
 * can be edited or excluded (via `include`) first.
 */
type PreviewSeal = {
  id: number
  sealNumber: string
  subArea: string
  notes: string
  status: string
  include: boolean
}

const STATUS_OPTIONS = ['Intact', 'Broken', 'Removed']

type Props = {
  /** Free-typed on the standalone Tamper Seals page, or a scheduled activity's row.asset/row.place
   * when this runs inside the Activity Drawer — either way it's just what gets stamped onto each
   * seal row, this component doesn't care where it came from. */
  assetName: string
  location: string
  authUser: string | null
  selectedDate: string
  onSubmit: (rows: SealPayloadRow[]) => Promise<void>
}

let counter = 0
function newInstance(): SealInstance {
  counter += 1
  return { id: counter, start: '', end: '', omit: '', subArea: '', notes: '' }
}
let previewCounter = 0
function nextPreviewId(): number {
  previewCounter += 1
  return previewCounter
}

type RangeResult = { sealNumbers: string[] } | { error: string }

/**
 * Expands one range into its individual seal numbers — allows an optional non-digit
 * prefix/suffix around the numeric core (e.g. "A-1001" through "A-1010"), matching
 * tamperseal.html's parseSealNumberParts/generatePreview exactly, padding width included.
 */
function buildSealRange(inst: SealInstance): RangeResult {
  const startParts = parseSealNumberParts(inst.start)
  const endParts = parseSealNumberParts(inst.end)
  if (!startParts || !endParts) {
    return { error: 'Enter valid seal numbers — each needs a numeric part (letters/dashes around it are fine, e.g. "A-1001").' }
  }
  if (startParts.prefix !== endParts.prefix || startParts.suffix !== endParts.suffix) {
    return { error: 'The first and last seal numbers need matching letters/prefix and suffix — only the numeric part should differ, e.g. "A-1001" to "A-1010".' }
  }
  const start = parseInt(startParts.num, 10)
  const end = parseInt(endParts.num, 10)
  if (isNaN(start) || isNaN(end) || start > end) {
    return { error: 'First seal # must be less than or equal to the last.' }
  }
  const padWidth = startParts.num.length // preserves leading-zero width, e.g. "001" -> "010" not "10"
  // Skipped entries match against the FULL seal number (case-insensitive), not just the bare
  // number, since the range itself can include letters now too.
  const omittedSet = new Set(parseOmitted(inst.omit).map((o) => o.toLowerCase()))
  const sealNumbers: string[] = []
  for (let i = start; i <= end; i++) {
    const sealNumber = `${startParts.prefix}${String(i).padStart(padWidth, '0')}${startParts.suffix}`
    if (omittedSet.has(sealNumber.toLowerCase())) continue
    sealNumbers.push(sealNumber)
  }
  return { sealNumbers }
}

type Tone = 'muted' | 'ok' | 'err'
const TONE_COLOR: Record<Tone, string | undefined> = { muted: undefined, ok: 'var(--lp-ink)', err: '#d64545' }

function previewFor(inst: SealInstance): { text: string; tone: Tone } {
  if (!inst.start.trim() || !inst.end.trim()) return { text: 'Enter a first and last seal number.', tone: 'muted' }
  const result = buildSealRange(inst)
  if ('error' in result) return { text: result.error, tone: 'err' }
  const { sealNumbers } = result
  if (sealNumbers.length === 0) return { text: 'All seals in this range are skipped.', tone: 'err' }
  const omitted = parseOmitted(inst.omit)
  const omitText = omitted.length ? ` (skipping ${omitted.join(', ')})` : ''
  const rangeText = `${sealNumbers[0]}–${sealNumbers[sealNumbers.length - 1]}`
  return { text: `${sealNumbers.length} seal${sealNumbers.length === 1 ? '' : 's'}: ${rangeText}${omitText}`, tone: 'ok' }
}

function Msg({ text, tone }: { text: string; tone: Tone }) {
  if (!text) return null
  return (
    <span className="muted" role={tone === 'err' ? 'alert' : 'status'} style={{ color: TONE_COLOR[tone] }}>
      {text}
    </span>
  )
}

/**
 * Seal range entry, used on the Tamper Seals page ("Log seals") and inside an activity's drawer.
 * Flow from the design and tamperseal.html: type one or more ranges → "Generate preview" expands
 * them into individual, editable rows → "Confirm and save" writes only the rows still included.
 * Nothing is saved before the preview is confirmed.
 */
export default function TamperSealSection({ assetName, location, authUser, selectedDate, onSubmit }: Props) {
  const [instances, setInstances] = useState<SealInstance[]>([newInstance()])
  const [preview, setPreview] = useState<PreviewSeal[] | null>(null)
  const [log, setLog] = useState<SealSummary[]>([])
  const [msg, setMsg] = useState<{ text: string; tone: Tone }>({ text: '', tone: 'muted' })
  const [busy, setBusy] = useState(false)

  // No sign-in required to log tamper seals yet — attribute the entry if someone happens to be
  // signed in, otherwise it's logged without a signoff. Revisit once real auth is in place.
  const disabled = busy

  if (!hasCapability('siteLogging')) {
    return <p className="muted">Tamper Seal logging isn&apos;t available for this project yet.</p>
  }

  function update(id: number, patch: Partial<SealInstance>) {
    setInstances((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)))
    // A preview built from the old range would be stale now.
    if (preview) setPreview(null)
  }
  function addInstance() {
    setInstances((prev) => [...prev, newInstance()])
  }
  function removeInstance(id: number) {
    setInstances((prev) => {
      const next = prev.filter((i) => i.id !== id)
      return next.length ? next : [newInstance()]
    })
    if (preview) setPreview(null)
  }

  /** Expand every range into individual, independently-editable preview rows. Nothing is saved yet. */
  function generatePreview() {
    const rows: PreviewSeal[] = []
    for (const inst of instances) {
      const result = buildSealRange(inst)
      if ('error' in result) {
        setMsg({ text: result.error, tone: 'err' })
        return
      }
      for (const sealNumber of result.sealNumbers) {
        rows.push({ id: nextPreviewId(), sealNumber, subArea: inst.subArea.trim(), notes: inst.notes.trim(), status: 'Intact', include: true })
      }
    }
    if (rows.length === 0) {
      setMsg({ text: 'No seals to preview — check your ranges and skipped numbers.', tone: 'err' })
      return
    }
    setMsg({ text: '', tone: 'muted' })
    setPreview(rows)
  }

  function updatePreviewRow(id: number, patch: Partial<PreviewSeal>) {
    setPreview((prev) => (prev ? prev.map((r) => (r.id === id ? { ...r, ...patch } : r)) : prev))
  }
  function setAllIncluded(include: boolean) {
    setPreview((prev) => (prev ? prev.map((r) => ({ ...r, include })) : prev))
  }
  function discardPreview() {
    setPreview(null)
    setMsg({ text: '', tone: 'muted' })
  }

  /** Only rows still ticked "include" actually get written. */
  async function confirmPreview() {
    if (!preview) return
    const included = preview.filter((r) => r.include)
    if (included.length === 0) {
      setMsg({ text: 'Nothing selected — include at least one seal or discard the preview.', tone: 'err' })
      return
    }
    const payloadRows: SealPayloadRow[] = included.map((r) => ({
      asset_name: assetName,
      location,
      sub_area: r.subArea,
      seal_number: r.sealNumber,
      inspection_date: selectedDate,
      inspection_notes: r.notes,
      status: r.status,
    }))

    setBusy(true)
    setMsg({ text: `Saving ${payloadRows.length} seal${payloadRows.length === 1 ? '' : 's'}…`, tone: 'muted' })
    try {
      await onSubmit(payloadRows)
      const now = new Date().toLocaleTimeString()
      const skipped = preview.length - included.length
      const skipText = skipped ? ` (${skipped} excluded)` : ''
      const first = included[0]?.sealNumber ?? ''
      const last = included[included.length - 1]?.sealNumber ?? ''
      setLog((prev) => [{ text: `${included.length} seal${included.length === 1 ? '' : 's'}: ${first}–${last}${skipText}`, time: now }, ...prev])
      setMsg({ text: `Saved ${included.length} seal${included.length === 1 ? '' : 's'}.`, tone: 'ok' })
      setPreview(null)
      setInstances([newInstance()])
    } catch (err) {
      setMsg({ text: 'Failed to save seals: ' + (err instanceof Error ? err.message : String(err)), tone: 'err' })
    } finally {
      setBusy(false)
    }
  }

  const includedCount = preview ? preview.filter((r) => r.include).length : 0
  const multi = instances.length > 1

  return (
    <div className="stack sl-form">
      {instances.map((inst, idx) => {
        const p = previewFor(inst)
        const fid = `ts-${inst.id}`
        return (
          <div
            key={inst.id}
            className="stack-s"
            style={multi && idx > 0 ? { paddingTop: 12, borderTop: '1px solid var(--neutrals-lightmode-light-mode-Subtle)' } : undefined}
          >
            {multi && (
              <div className="between">
                <span className="lbl">Range {idx + 1}</span>
                <button type="button" className="icon-btn" aria-label={`Remove range ${idx + 1}`} title="Remove this range" disabled={disabled} onClick={() => removeInstance(inst.id)}>
                  <Icon name="trash" size={18} />
                </button>
              </div>
            )}
            {/* auto-fit rather than as-grid4: this also renders inside the narrow activity drawer. */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 16 }}>
              <div className="field">
                <label htmlFor={`${fid}-f`}>First seal #</label>
                <input id={`${fid}-f`} className="input mono" placeholder="e.g. 004320" value={inst.start} disabled={disabled} onChange={(e) => update(inst.id, { start: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor={`${fid}-l`}>Last seal #</label>
                <input id={`${fid}-l`} className="input mono" placeholder="e.g. 004329" value={inst.end} disabled={disabled} onChange={(e) => update(inst.id, { end: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor={`${fid}-s`}>Skipped numbers</label>
                <input id={`${fid}-s`} className="input mono" placeholder="e.g. 004324, 004326" value={inst.omit} disabled={disabled} onChange={(e) => update(inst.id, { omit: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor={`${fid}-sub`}>Sub area</label>
                <input id={`${fid}-sub`} className="input" placeholder="Panel C" value={inst.subArea} disabled={disabled} onChange={(e) => update(inst.id, { subArea: e.target.value })} />
              </div>
            </div>
            <div className="field">
              <label htmlFor={`${fid}-n`}>Notes</label>
              <textarea id={`${fid}-n`} className="input" placeholder="Anything worth noting" value={inst.notes} disabled={disabled} onChange={(e) => update(inst.id, { notes: e.target.value })} />
            </div>
            <Msg text={p.text} tone={p.tone} />
          </div>
        )
      })}

      <div className="row">
        <button type="button" className="btn btn-outline" disabled={disabled} onClick={addInstance}>
          <Icon name="plus" size={16} />
          Add another range
        </button>
        <button type="button" className="btn btn-outline" disabled={disabled} onClick={generatePreview}>
          {preview ? 'Regenerate preview' : 'Generate preview'}
        </button>
        <button type="button" className="btn btn-primary" disabled={disabled || !preview || includedCount === 0} onClick={confirmPreview}>
          {busy ? 'Saving…' : preview ? `Confirm and save ${includedCount} seal${includedCount === 1 ? '' : 's'}` : 'Confirm and save'}
        </button>
      </div>

      {preview && (
        <div className="stack-s">
          <div className="between">
            <div className="stack-s" style={{ gap: 0 }}>
              <b style={{ fontWeight: 600 }}>
                Review {preview.length} seal{preview.length === 1 ? '' : 's'} · <span className="mono">{assetName}</span>
                {location ? ` · ${location}` : ''}
              </b>
              <span className="muted">Nothing is saved yet. Untick any seal that shouldn&apos;t go in, edit as needed, then confirm.</span>
            </div>
            <div className="row">
              <button type="button" className="mini-btn" disabled={disabled} onClick={() => setAllIncluded(true)}>
                Include all
              </button>
              <button type="button" className="mini-btn" disabled={disabled} onClick={() => setAllIncluded(false)}>
                Exclude all
              </button>
              <button type="button" className="mini-btn" disabled={disabled} onClick={discardPreview}>
                Discard preview
              </button>
            </div>
          </div>
          <div className="tbl-wrap">
            <table className="tbl" style={{ minWidth: 640 }}>
              <thead>
                <tr>
                  <th style={{ width: 56 }}>
                    <span className="dd-sr">Include</span>
                  </th>
                  <th>Seal #</th>
                  <th>Sub area</th>
                  <th>Status</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {preview.map((r) => (
                  <tr key={r.id} className={r.include ? undefined : 'sl-excluded'}>
                    <td>
                      <label className="sl-check" style={{ justifyContent: 'center', minWidth: 32 }}>
                        <input
                          type="checkbox"
                          className="chk"
                          checked={r.include}
                          disabled={disabled}
                          aria-label={`Include seal ${r.sealNumber}`}
                          onChange={(e) => updatePreviewRow(r.id, { include: e.target.checked })}
                        />
                      </label>
                    </td>
                    <td>
                      <input className="input mono sl-tbl-input" aria-label="Seal number" value={r.sealNumber} disabled={disabled || !r.include} onChange={(e) => updatePreviewRow(r.id, { sealNumber: e.target.value })} />
                    </td>
                    <td>
                      <input className="input sl-tbl-input" aria-label="Sub area" value={r.subArea} disabled={disabled || !r.include} onChange={(e) => updatePreviewRow(r.id, { subArea: e.target.value })} />
                    </td>
                    <td>
                      <select className="input sl-tbl-input" aria-label="Status" value={r.status} disabled={disabled || !r.include} onChange={(e) => updatePreviewRow(r.id, { status: e.target.value })}>
                        {STATUS_OPTIONS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input className="input sl-tbl-input" aria-label="Notes" value={r.notes} disabled={disabled || !r.include} onChange={(e) => updatePreviewRow(r.id, { notes: e.target.value })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Msg text={msg.text} tone={msg.tone} />
      {!msg.text && (
        <span className="muted">{authUser ? `Each entry is signed off with your email (${authUser}).` : 'Not signed in — seals are saved without a sign-off.'}</span>
      )}

      {log.length > 0 && (
        <div className="note-log" aria-label="Logged this session">
          <span className="lbl">Logged this session</span>
          {log.map((s, i) => (
            <div className="between" key={i}>
              <span className="mono">{s.text}</span>
              <span className="muted">{s.time}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
