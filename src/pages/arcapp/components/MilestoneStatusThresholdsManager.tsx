import { useEffect, useState } from 'react'
import type { StatusThresholds } from '../milestones'

type Props = {
  value: StatusThresholds
  canEdit: boolean
  loading: boolean
  onSave: (next: StatusThresholds) => Promise<void>
}

/**
 * The three pct breakpoints computeMilestoneProgress checks in order (Complete, then Go, then
 * Caution, else Hold) — editable here instead of being fixed at 100/70/40. Same
 * mirror-props-into-local-state / dirty-check / Save pattern as SubmittalExemptAssetsManager.
 */
export default function MilestoneStatusThresholdsManager({ value, canEdit, loading, onSave }: Props) {
  const [draft, setDraft] = useState<StatusThresholds>(value)
  const [msg, setMsg] = useState<{ text: string; cls: string }>({ text: '', cls: 'muted' })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setDraft(value)
  }, [value])

  const dirty = draft.complete !== value.complete || draft.go !== value.go || draft.caution !== value.caution
  const disabled = !canEdit || busy || loading

  async function save() {
    if (disabled) return
    setBusy(true)
    setMsg({ text: 'Saving…', cls: 'muted' })
    try {
      await onSave(draft)
      setMsg({ text: 'Saved app-wide.', cls: 'ws-ok' })
    } catch (err) {
      setMsg({ text: 'Failed: ' + (err instanceof Error ? err.message : String(err)), cls: 'ws-err' })
    } finally {
      setBusy(false)
    }
  }

  function field(key: keyof StatusThresholds, label: string) {
    return (
      <div className="field">
        <label htmlFor={`ms-th-${key}`}>{label}</label>
        <input
          id={`ms-th-${key}`}
          className="input"
          type="number"
          min={0}
          max={100}
          value={draft[key]}
          disabled={disabled}
          onChange={(e) => setDraft((d) => ({ ...d, [key]: Number(e.target.value) }))}
        />
      </div>
    )
  }

  return (
    <div className="stack-s" style={{ maxWidth: 640 }}>
      <h3 className="h3">Status thresholds</h3>
      <span className="muted">
        A deliverable’s % maps to a status: Complete at or above the first value, else Go at or above the second, else Caution at or above the third, else Hold.
        Keep them in descending order (Complete ≥ Go ≥ Caution).
      </span>
      <div className="as-grid3">
        {field('complete', 'Complete ≥ %')}
        {field('go', 'Go ≥ %')}
        {field('caution', 'Caution ≥ %')}
      </div>
      <div className="row">
        <button className="btn btn-primary" type="button" disabled={disabled || !dirty} onClick={save}>
          Save thresholds
        </button>
        <span className={msg.cls}>{msg.text || (!canEdit ? 'Only admins can change settings.' : '')}</span>
      </div>
    </div>
  )
}
