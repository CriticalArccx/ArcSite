import { useEffect, useState } from 'react'
import type { MilestoneStatusStyles } from '../../../lib/api'
import type { Milestone } from '../types'
import { StatusBadge } from '../../../arclab/ui'
import { MILESTONE_BADGE, niceStatusLabel } from '../milestones'

type Props = {
  value: MilestoneStatusStyles
  canEdit: boolean
  loading: boolean
  onSave: (next: MilestoneStatusStyles) => Promise<void>
}

const ORDER: Milestone['status'][] = ['complete', 'go', 'caution', 'hold']

function stylesEqual(a: MilestoneStatusStyles, b: MilestoneStatusStyles): boolean {
  return ORDER.every((k) => a[k].label === b[k].label && a[k].color === b[k].color)
}

/**
 * What each status bucket is actually called and colored — editable here instead of the fixed
 * GO/CAUTION/HOLD/COMPLETE text and green/amber/red this shipped with (e.g. relabel "Hold" to
 * "Blocked" for this project's own vocabulary). Which bucket a milestone falls into is still
 * decided by MilestoneStatusThresholdsManager above this — this only controls how that bucket is
 * displayed. Same mirror-props-into-local-state / dirty-check / Save pattern as that component.
 */
export default function MilestoneStatusStylesManager({ value, canEdit, loading, onSave }: Props) {
  const [draft, setDraft] = useState<MilestoneStatusStyles>(value)
  const [msg, setMsg] = useState<{ text: string; cls: string }>({ text: '', cls: 'muted' })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setDraft(value)
  }, [value])

  const dirty = !stylesEqual(draft, value)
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

  return (
    <div className="stack-s" style={{ maxWidth: 640 }}>
      <h3 className="h3">Status labels and colours</h3>
      <span className="muted">What each status is called and the colour its progress ring shows. The thresholds decide which status a deliverable is in.</span>
      <div className="stack-s">
        {ORDER.map((key) => {
          const name = key === 'complete' ? 'Complete' : key === 'go' ? 'Go' : key === 'caution' ? 'Caution' : 'Hold'
          return (
            <div key={key} className="row" style={{ alignItems: 'flex-end', flexWrap: 'nowrap' }}>
              <div className="field" style={{ flex: 1, minWidth: 0 }}>
                <label htmlFor={`ms-st-${key}`}>{name} label</label>
                <input
                  id={`ms-st-${key}`}
                  className="input"
                  type="text"
                  value={draft[key].label}
                  disabled={disabled}
                  onChange={(e) => setDraft((d) => ({ ...d, [key]: { ...d[key], label: e.target.value } }))}
                />
              </div>
              <div className="field">
                <label htmlFor={`ms-sc-${key}`}>Colour</label>
                <input
                  id={`ms-sc-${key}`}
                  type="color"
                  className="input"
                  value={draft[key].color}
                  disabled={disabled}
                  style={{ width: 52, padding: 4, cursor: disabled ? 'default' : 'pointer' }}
                  onChange={(e) => setDraft((d) => ({ ...d, [key]: { ...d[key], color: e.target.value } }))}
                />
              </div>
              <StatusBadge status={MILESTONE_BADGE[key]} label={niceStatusLabel(draft[key].label) || '—'} />
            </div>
          )
        })}
      </div>
      <div className="row">
        <button className="btn btn-primary" type="button" disabled={disabled || !dirty} onClick={save}>
          Save labels
        </button>
        <span className={msg.cls}>{msg.text || (!canEdit ? 'Only admins can change settings.' : '')}</span>
      </div>
    </div>
  )
}
