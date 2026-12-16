import { useEffect, useId, useRef, useState } from 'react'
import { Card, Icon } from '../../../arclab/ui'
import './siteLogging.css'

type Entry = { key: string; display: string; group?: string }

type Props = {
  assetName: string
  groupName?: string
  /** The attributes a scanned value can be assigned to. */
  entries: Entry[]
  onApply: (results: Array<{ key: string; text: string }>) => void
  onClose: () => void
}

type Field = { id: 'manufacturer' | 'model' | 'serial' | 'raw'; label: string; keywords: string[] }

const FIELDS: Field[] = [
  { id: 'manufacturer', label: 'Manufacturer', keywords: ['manufacturer', 'make', 'mfg'] },
  { id: 'model', label: 'Model', keywords: ['model', 'mn'] },
  { id: 'serial', label: 'Serial', keywords: ['serial', 's/n', 'sn'] },
  { id: 'raw', label: 'Raw text', keywords: [] },
]

/** Same parsing as LaunchPad: take the text after a keyword, stopping at the next keyword or a separator. */
export function parseQrText(text: string): Record<Field['id'], string> {
  const grab = (re: RegExp) => (text.match(re)?.[1] ?? '').replace(/[/\\\-\s]+$/, '').trim()
  return {
    model: grab(/(?:model|mn|ref|p\/n|part(?:\s*no\.?))[\s:=]+(.*?)(?=\s*(?:serial|s\/n|sn|mfg|manufacturer|make|date|volts|amps|hz)|[,;\n|]|$)/i),
    serial: grab(/(?:serial|sn|s\/n)[\s:=]+(.*?)(?=\s*(?:model|mn|ref|p\/n|part|mfg|manufacturer|make|date|volts|amps|hz)|[,;\n|]|$)/i),
    manufacturer: grab(/(?:manufacturer|mfg|make)[\s:=]+(.*?)(?=\s*(?:model|mn|ref|p\/n|part|serial|s\/n|sn|date|volts|amps|hz)|[,;\n|]|$)/i),
    raw: text,
  }
}

/** First attribute whose name contains one of the keywords (LaunchPad's auto-map). */
function autoMap(entries: Entry[], keywords: string[]): string {
  if (!keywords.length) return ''
  return entries.find((e) => keywords.some((kw) => e.display.toLowerCase().includes(kw)))?.key ?? ''
}

type Html5QrcodeLike = { start: (...args: unknown[]) => Promise<unknown>; stop: () => Promise<void>; clear: () => void; isScanning?: boolean }

/**
 * "Scan QR" for Asset Attributes, ported from LaunchPad: read a nameplate QR code with the camera,
 * pull Manufacturer / Model / Serial out of it, and assign each (or the raw text) to an attribute.
 * Values land in the form for review; nothing is saved until "Save changes".
 */
export default function QrScanPanel({ assetName, groupName, entries, onApply, onClose }: Props) {
  const readerId = 'qr-reader-' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const scannerRef = useRef<Html5QrcodeLike | null>(null)
  const [decoded, setDecoded] = useState<string | null>(null)
  const [status, setStatus] = useState('Loading scanner…')
  const [error, setError] = useState('')
  const [values, setValues] = useState<Record<string, string>>({})
  const [targets, setTargets] = useState<Record<string, string>>({})
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (decoded !== null) return
    let cancelled = false
    setError('')
    setStatus('Loading scanner…')
    import('html5-qrcode')
      .then(({ Html5Qrcode }) => {
        if (cancelled) return
        const scanner = new Html5Qrcode(readerId) as unknown as Html5QrcodeLike
        scannerRef.current = scanner
        return scanner
          .start(
            { facingMode: 'environment' },
            { fps: 10, qrbox: { width: 250, height: 250 } },
            (text: string) => {
              if (cancelled) return
              cancelled = true
              void stopScanner().then(() => handleDecoded(text))
            },
            () => {
              /* frames without a code are normal */
            },
          )
          .then(() => {
            if (!cancelled) setStatus('Line up the QR code inside the box.')
          })
      })
      .catch((err: unknown) => {
        if (cancelled) return
        console.error('QR scanner error:', err)
        setStatus('')
        setError(String(err).includes('NotAllowed') ? 'Camera access was denied. Allow the camera for this site and try again.' : 'Camera unavailable or the scanner could not start.')
      })
    return () => {
      cancelled = true
      void stopScanner()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decoded, attempt])

  async function stopScanner() {
    const s = scannerRef.current
    scannerRef.current = null
    if (!s) return
    try {
      await s.stop()
    } catch {
      /* not running yet */
    }
    try {
      s.clear()
    } catch {
      /* already cleared */
    }
  }

  function handleDecoded(text: string) {
    const parsed = parseQrText(text)
    setValues(parsed)
    const t: Record<string, string> = {}
    for (const f of FIELDS) t[f.id] = parsed[f.id] ? autoMap(entries, f.keywords) : ''
    setTargets(t)
    setDecoded(text)
  }

  function apply() {
    const results = FIELDS.map((f) => ({ key: targets[f.id] ?? '', text: (values[f.id] ?? '').trim() })).filter((r) => r.key && r.text)
    onApply(results)
    onClose()
  }

  const groups = Array.from(new Set(entries.map((e) => e.group || '')))
  const assignedCount = FIELDS.filter((f) => targets[f.id] && (values[f.id] ?? '').trim()).length

  return (
    <Card>
      <div className="stack sl-form" style={{ padding: 4 }}>
        <div className="between">
          <h2 className="h2">
            Scan QR · {assetName}
            {groupName ? ` · ${groupName}` : ''}
          </h2>
          <button type="button" className="icon-btn" aria-label="Close QR scan" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>

        {decoded === null ? (
          <>
            <div id={readerId} className="sl-qr-reader" />
            {status && <span className="muted" role="status">{status}</span>}
            {error && (
              <div className="row">
                <span className="muted" role="alert" style={{ color: '#d64545' }}>
                  {error}
                </span>
                <button type="button" className="mini-btn" onClick={() => setAttempt((n) => n + 1)}>
                  Try again
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="sl-qr-raw">
              <strong>Scanned text:</strong> {decoded}
            </div>
            {FIELDS.map((f) => (
              <div className="sl-qr-map" key={f.id}>
                <div className="field">
                  <label htmlFor={`${readerId}-${f.id}`}>{f.label}</label>
                  <input id={`${readerId}-${f.id}`} className="input" value={values[f.id] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))} />
                </div>
                <div className="field">
                  <label htmlFor={`${readerId}-${f.id}-to`}>Assign to</label>
                  <select id={`${readerId}-${f.id}-to`} className="input" value={targets[f.id] ?? ''} onChange={(e) => setTargets((t) => ({ ...t, [f.id]: e.target.value }))}>
                    <option value="">Don&apos;t assign</option>
                    {groups.map((g) => {
                      const opts = entries
                        .filter((en) => (en.group || '') === g)
                        .map((en) => (
                          <option key={en.key} value={en.key}>
                            {en.display}
                          </option>
                        ))
                      return g && groups.length > 1 ? (
                        <optgroup key={g} label={g}>
                          {opts}
                        </optgroup>
                      ) : (
                        opts
                      )
                    })}
                  </select>
                </div>
              </div>
            ))}
            <div className="row">
              <button type="button" className="btn btn-outline" onClick={() => setDecoded(null)}>
                Scan again
              </button>
              <button type="button" className="btn btn-primary" disabled={!assignedCount} onClick={apply}>
                Apply {assignedCount || ''} to attributes
              </button>
            </div>
            <span className="muted">Values fill the fields below for review. Nothing is saved until you press Save changes.</span>
          </>
        )}
      </div>
    </Card>
  )
}
