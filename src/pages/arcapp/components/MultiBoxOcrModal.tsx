import { useRef, useState } from 'react'
import { uploadAssetPhoto, ocrAssetImage } from '../../../lib/api'
import { Card, Icon } from '../../../arclab/ui'
import './siteLogging.css'

type Entry = { key: string; display: string; group?: string }
type Box = { id: string; key: string; leftPct: number; topPct: number; widthPct: number; heightPct: number }
type Rect = { x: number; y: number; w: number; h: number }

type Props = {
  assetName: string
  /** Optional heading context, e.g. a group name. */
  groupName?: string
  /** Every attribute a box can be mapped to (grouped in the picker by `group`). */
  entries: Entry[]
  onApply: (results: Array<{ key: string; text: string }>) => void
  onClose: () => void
}

const PADDING = 60

function collides(rect: Rect, obstacles: Rect[], boundsW: number, boundsH: number): boolean {
  if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > boundsW || rect.y + rect.h > boundsH) return true
  return obstacles.some((o) => rect.x < o.x + o.w && rect.x + rect.w > o.x && rect.y < o.y + o.h && rect.y + rect.h > o.y)
}

let boxCounter = 0

/**
 * "Scan photo" for Asset Attributes, ported from LaunchPad and laid out as the design's inline
 * "Scan nameplate" card: take one photo of the nameplate, draw a box around each value, pick
 * which attribute each box is, then Process. Each box is OCR'd separately and its text dropped
 * into that attribute for review before "Save changes". An annotated copy of the full photo
 * (boxes + labels burned in) is saved to Drive via the same `saveImageOnly` action LaunchPad uses.
 * (The file keeps its old name; it is no longer a modal.)
 */
export default function MultiBoxOcrModal({ assetName, groupName, entries, onApply, onClose }: Props) {
  const [imgSrc, setImgSrc] = useState<string | null>(null)
  const imgElRef = useRef<HTMLImageElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const [boxes, setBoxes] = useState<Box[]>([])
  const [drawMode, setDrawMode] = useState(true)
  const [draft, setDraft] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)

  const [processing, setProcessing] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  const displayOf = (key: string) => entries.find((e) => e.key === key)?.display ?? key
  const groups = Array.from(new Set(entries.map((e) => e.group || '')))

  function handleFile(file: File | null) {
    if (!file) return
    const reader = new FileReader()
    reader.onload = (e) => {
      setImgSrc((e.target?.result as string) ?? null)
      setBoxes([])
      setStatus('')
      setError('')
      setDrawMode(true)
    }
    reader.readAsDataURL(file)
  }

  function pointerPos(e: React.PointerEvent): { x: number; y: number } | null {
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return null
    return { x: Math.max(0, Math.min(e.clientX - rect.left, rect.width)), y: Math.max(0, Math.min(e.clientY - rect.top, rect.height)) }
  }

  function onPointerDown(e: React.PointerEvent) {
    if (!drawMode || processing) return // not drawing — let the page scroll normally
    if ((e.target as HTMLElement).closest('button')) return
    const pos = pointerPos(e)
    if (!pos) return
    e.preventDefault()
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    setDraft({ x0: pos.x, y0: pos.y, x1: pos.x, y1: pos.y })
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!draft) return
    const pos = pointerPos(e)
    if (!pos) return
    e.preventDefault()
    setDraft((d) => (d ? { ...d, x1: pos.x, y1: pos.y } : d))
  }
  function onPointerUp() {
    if (!draft || !containerRef.current) {
      setDraft(null)
      return
    }
    const rect = containerRef.current.getBoundingClientRect()
    const left = Math.min(draft.x0, draft.x1)
    const top = Math.min(draft.y0, draft.y1)
    const w = Math.abs(draft.x1 - draft.x0)
    const h = Math.abs(draft.y1 - draft.y0)
    if (w > 10 && h > 10) {
      boxCounter += 1
      setBoxes((prev) => [...prev, { id: `box_${boxCounter}`, key: '', leftPct: left / rect.width, topPct: top / rect.height, widthPct: w / rect.width, heightPct: h / rect.height }])
    }
    setDraft(null)
  }

  function setBoxKey(id: string, key: string) {
    setBoxes((prev) => prev.map((b) => (b.id === id ? { ...b, key } : b)))
  }
  function removeBox(id: string) {
    setBoxes((prev) => prev.filter((b) => b.id !== id))
  }

  const unassigned = boxes.filter((b) => !b.key).length

  async function processAndRead() {
    const img = imgElRef.current
    if (!img || boxes.length === 0) {
      setError('Draw at least one box first.')
      return
    }
    if (unassigned) {
      setError('Pick an attribute for every box first.')
      return
    }
    setProcessing(true)
    setError('')
    setStatus('Saving the full photo…')
    try {
      const nw = img.naturalWidth
      const nh = img.naturalHeight

      // 1. One annotated copy of the full photo (boxes + labels burned in) as a Drive reference
      // image — labels are placed to avoid overlapping the boxes or each other.
      const canvasFull = document.createElement('canvas')
      canvasFull.width = nw
      canvasFull.height = nh
      const ctxFull = canvasFull.getContext('2d')
      if (!ctxFull) throw new Error('Canvas not supported on this device.')
      ctxFull.drawImage(img, 0, 0, nw, nh)

      const lineW = Math.max(3, nw * 0.003)
      const fontSize = Math.max(12, nw * 0.008)
      ctxFull.lineWidth = lineW
      ctxFull.font = `bold ${fontSize}px Arial`

      const obstacles: Rect[] = []
      const boxesData = boxes.map((b) => ({ display: displayOf(b.key), x: nw * b.leftPct, y: nh * b.topPct, w: nw * b.widthPct, h: nh * b.heightPct }))

      boxesData.forEach((b) => {
        ctxFull.strokeStyle = '#00e676'
        ctxFull.strokeRect(b.x, b.y, b.w, b.h)
        ctxFull.fillStyle = 'rgba(0, 230, 118, 0.2)'
        ctxFull.fillRect(b.x, b.y, b.w, b.h)
        obstacles.push({ x: b.x, y: b.y, w: b.w, h: b.h })
      })

      boxesData.forEach((b) => {
        const textWidth = ctxFull.measureText(b.display).width
        const padding = fontSize * 0.4
        const labelW = textWidth + padding * 2
        const labelH = fontSize + padding * 2
        const gap = lineW + 2
        const candidates: Array<{ x: number; y: number }> = [
          { x: b.x, y: b.y - labelH - gap },
          { x: b.x, y: b.y + b.h + gap },
          { x: b.x + b.w + gap, y: b.y },
          { x: b.x - labelW - gap, y: b.y },
          { x: b.x + b.w - labelW, y: b.y - labelH - gap },
          { x: b.x + b.w - labelW, y: b.y + b.h + gap },
        ]
        let chosen = candidates.find((pos) => !collides({ x: pos.x, y: pos.y, w: labelW, h: labelH }, obstacles, nw, nh))
        if (!chosen) {
          let clampedY = b.y - labelH - gap
          if (clampedY < 0) clampedY = b.y + b.h + gap
          if (clampedY + labelH > nh) clampedY = Math.max(0, b.y - labelH)
          let clampedX = b.x
          if (clampedX + labelW > nw) clampedX = nw - labelW
          if (clampedX < 0) clampedX = 0
          chosen = { x: clampedX, y: clampedY }
        }
        obstacles.push({ x: chosen.x, y: chosen.y, w: labelW, h: labelH })
        ctxFull.fillStyle = '#00e676'
        ctxFull.fillRect(chosen.x, chosen.y, labelW, labelH)
        ctxFull.fillStyle = '#000000'
        ctxFull.textBaseline = 'top'
        ctxFull.fillText(b.display, chosen.x + padding, chosen.y + padding)
      })

      const fullBase64 = canvasFull.toDataURL('image/jpeg', 0.85)
      const scanType = Array.from(new Set(boxesData.map((b) => b.display))).slice(0, 3).join('_') || 'Scan'

      let photoName = 'Failed_To_Save_Image'
      try {
        const uploaded = await uploadAssetPhoto({ assetName, scanType, imageBase64: fullBase64 })
        photoName = uploaded.fileName || photoName
      } catch (err) {
        // Non-fatal — still attempt OCR even if the Drive save failed.
        console.error('Failed to save full image:', err)
      }

      setStatus(`Reading ${boxes.length} box${boxes.length === 1 ? '' : 'es'}…`)

      const results = await Promise.all(
        boxes.map(async (box) => {
          const sx = nw * box.leftPct
          const sy = nh * box.topPct
          const sw = nw * box.widthPct
          const sh = nh * box.heightPct
          const canvasBox = document.createElement('canvas')
          canvasBox.width = sw + PADDING * 2
          canvasBox.height = sh + PADDING * 2
          const ctxBox = canvasBox.getContext('2d')
          if (!ctxBox) return { key: box.key, text: '' }
          ctxBox.fillStyle = '#ffffff'
          ctxBox.fillRect(0, 0, canvasBox.width, canvasBox.height)
          ctxBox.filter = 'contrast(1.2)'
          ctxBox.drawImage(img, sx, sy, sw, sh, PADDING, PADDING, sw, sh)
          const croppedBase64 = canvasBox.toDataURL('image/jpeg', 1.0)
          try {
            const { text } = await ocrAssetImage({ assetName, attributeName: displayOf(box.key), photoName, imageBase64: croppedBase64 })
            return { key: box.key, text }
          } catch (err) {
            console.error(`OCR error on ${displayOf(box.key)}:`, err)
            return { key: box.key, text: '' }
          }
        }),
      )

      const successful = results.filter((r) => r.text)
      onApply(successful)
      setStatus(
        `Read ${successful.length} of ${boxes.length} value${boxes.length === 1 ? '' : 's'} into the fields below. Review them, then Save changes.` +
          (photoName === 'Failed_To_Save_Image' ? ' (The annotated photo could not be saved to Drive.)' : ''),
      )
    } catch (err) {
      setError('Processing failed: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setProcessing(false)
    }
  }

  return (
    <Card>
      <div className="as-split" style={{ padding: 4 }}>
        <div className="stack-s" style={{ alignItems: 'flex-start' }}>
          {!imgSrc ? (
            <div className="cam" style={{ width: '100%' }}>
              <Icon name="camera" size={32} />
              <span>Take a clear photo of the nameplate</span>
              <div className="row" style={{ justifyContent: 'center' }}>
                <label className="btn btn-primary">
                  <Icon name="camera" size={16} />
                  Take photo
                  <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => handleFile(e.target.files?.[0] ?? null)} />
                </label>
                <label className="btn btn-outline" style={{ background: 'transparent', color: 'inherit' }}>
                  <Icon name="upload" size={16} />
                  Choose photo
                  <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => handleFile(e.target.files?.[0] ?? null)} />
                </label>
              </div>
            </div>
          ) : (
            <>
              <div
                className="sl-ocr-wrap"
                ref={containerRef}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={() => setDraft(null)}
                style={{ touchAction: drawMode ? 'none' : 'auto', cursor: drawMode ? 'crosshair' : 'default' }}
                aria-label="Nameplate photo. Drag to draw a box around a value."
              >
                <img ref={imgElRef} src={imgSrc} alt={`Nameplate photo for ${assetName}`} draggable={false} />
                {boxes.map((b, i) => (
                  <div key={b.id} className="sl-ocr-box" style={{ left: `${b.leftPct * 100}%`, top: `${b.topPct * 100}%`, width: `${b.widthPct * 100}%`, height: `${b.heightPct * 100}%` }}>
                    <span className="sl-ocr-label">
                      {i + 1}
                      {b.key ? ` · ${displayOf(b.key)}` : ''}
                      <button type="button" aria-label={`Remove box ${i + 1}`} onClick={() => removeBox(b.id)}>
                        <Icon name="close" size={12} />
                      </button>
                    </span>
                  </div>
                ))}
                {draft && (
                  <div
                    className="sl-ocr-draft"
                    style={{ left: Math.min(draft.x0, draft.x1), top: Math.min(draft.y0, draft.y1), width: Math.abs(draft.x1 - draft.x0), height: Math.abs(draft.y1 - draft.y0) }}
                  />
                )}
              </div>
              <div className="row">
                <button type="button" className={'mini-btn' + (drawMode ? ' ok' : '')} aria-pressed={drawMode} onClick={() => setDrawMode((v) => !v)}>
                  <Icon name="edit" size={14} />
                  {drawMode ? 'Drawing boxes' : 'Draw boxes'}
                </button>
                <button type="button" className="mini-btn" disabled={processing || boxes.length === 0} onClick={() => setBoxes([])}>
                  Clear boxes
                </button>
                <label className="mini-btn" style={processing ? { opacity: 0.5, pointerEvents: 'none' } : undefined}>
                  <Icon name="camera" size={14} />
                  Retake photo
                  <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => handleFile(e.target.files?.[0] ?? null)} />
                </label>
              </div>
            </>
          )}
        </div>

        <div className="stack sl-form">
          <div className="between">
            <h2 className="h2">Scan nameplate{groupName ? ` · ${groupName}` : ''}</h2>
            <button type="button" className="icon-btn" aria-label="Close scan" onClick={onClose}>
              <Icon name="close" />
            </button>
          </div>
          <ol style={{ margin: 0, paddingLeft: 20, fontSize: 14, lineHeight: 1.7 }}>
            <li>Take one photo of the nameplate.</li>
            <li>Draw a box around each value.</li>
            <li>Pick which attribute it is.</li>
            <li>Process, then review and save.</li>
          </ol>
          {boxes.length > 0 && (
            <div className="stack-s">
              {boxes.map((b, i) => (
                <div className="row" key={b.id} style={{ flexWrap: 'nowrap' }}>
                  <span className="tag">Box {i + 1}</span>
                  <select className={'input' + (b.key ? '' : ' missing')} aria-label={`Attribute for box ${i + 1}`} style={{ flex: 1, minWidth: 0 }} value={b.key} disabled={processing} onChange={(e) => setBoxKey(b.id, e.target.value)}>
                    <option value="">Pick an attribute…</option>
                    {groups.map((g) => {
                      const opts = entries
                        .filter((en) => (en.group || '') === g)
                        .map((en) => (
                          <option key={en.key} value={en.key}>
                            {en.display}
                          </option>
                        ))
                      return g ? (
                        <optgroup key={g} label={g}>
                          {opts}
                        </optgroup>
                      ) : (
                        opts
                      )
                    })}
                  </select>
                  <button type="button" className="icon-btn" aria-label={`Remove box ${i + 1}`} disabled={processing} onClick={() => removeBox(b.id)}>
                    <Icon name="trash" size={18} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {imgSrc && boxes.length === 0 && <span className="muted">Drag on the photo to draw the first box.</span>}
          <button type="button" className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={processing || boxes.length === 0 || unassigned > 0} onClick={processAndRead}>
            {processing ? 'Processing…' : `Process${boxes.length ? ` ${boxes.length} box${boxes.length === 1 ? '' : 'es'}` : ''}`}
          </button>
          {status && (
            <span className="muted" role="status" style={{ color: error ? undefined : 'var(--lp-ink)' }}>
              {status}
            </span>
          )}
          {error && (
            <span className="muted" role="alert" style={{ color: '#d64545' }}>
              {error}
            </span>
          )}
          <span className="muted">An annotated copy is kept in Drive.</span>
        </div>
      </div>
    </Card>
  )
}
