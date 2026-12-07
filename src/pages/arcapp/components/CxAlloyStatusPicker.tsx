import { useEffect, useState } from 'react'
import { useGetCxAlloySettingsSheet } from '../../../lib/api'
import type { CxAlloySettingsData } from '../../../lib/api'
import { hasCapability } from '../../../lib/project'

type Props = {
  label: string
  hint: string
  /** Which CxAlloy Settings column this picker offers — Checklist Status Name or Issue Status Name. */
  column: keyof CxAlloySettingsData
  /** Currently-selected values, parsed from the arcapp_settings CSV. */
  value: string[]
  canEdit: boolean
  loading: boolean
  onSave: (values: string[]) => Promise<void>
}

/**
 * Status chips sourced live from the "CxAlloy Settings" tab of the project's API Database sheet
 * (the redesign's "Statuses that count as ready" chips + Add). Each selected status is a chip an
 * admin can remove; "Add a status" offers the rest of the live list.
 *
 * The live CxAlloy Settings list doesn't always match the status names actually used in the
 * Checklists/Issues data today, so any currently-selected value that ISN'T in the live list is
 * still shown and still selected, just flagged, rather than silently dropped.
 */
export default function CxAlloyStatusPicker({ label, hint, column, value, canEdit, loading, onSave }: Props) {
  const available = hasCapability('cxAlloyActions')
  const fn = useGetCxAlloySettingsSheet()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (available) void fn.trigger()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!available) {
    return (
      <div className="field">
        <span className="flabel">{label}</span>
        <span className="muted">Not available — this project's Apps Script doesn't have the ArcSite getCxAlloySettings action added yet.</span>
      </div>
    )
  }

  const options = (fn.data as CxAlloySettingsData | undefined)?.[column] ?? []
  const unselected = options.filter((o) => !value.includes(o))
  const disabled = !canEdit || loading || saving

  async function save(next: string[]) {
    setSaving(true)
    setError('')
    try {
      await onSave(next)
    } catch (err) {
      setError('Failed to save: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="field">
      <span className="flabel">{label}</span>
      <div className="row" style={{ gap: 6 }}>
        {value.length === 0 && <span className="muted">None selected.</span>}
        {value.map((name) => {
          const stale = fn.data ? !options.includes(name) : false
          return (
            <span key={name} className="chip" title={stale ? 'Selected, but not currently in the CxAlloy Settings list' : undefined} style={{ gap: 2 }}>
              {name}
              {stale && <span style={{ fontWeight: 430, opacity: 0.8 }}>&nbsp;(not in CxAlloy)</span>}
              {canEdit && (
                <button type="button" className="wf-remove" aria-label={`Remove ${name}`} disabled={disabled} onClick={() => void save(value.filter((v) => v !== name))}>
                  ×
                </button>
              )}
            </span>
          )
        })}
        {canEdit && fn.data && unselected.length > 0 && (
          <>
            <label className="dd-sr" htmlFor={`add-${column}`}>
              Add a status
            </label>
            <select
              id={`add-${column}`}
              className="input"
              style={{ width: 'auto', minHeight: 32, fontSize: 13 }}
              value=""
              disabled={disabled}
              onChange={(e) => e.target.value && void save([...value, e.target.value])}
            >
              <option value="">+ Add a status</option>
              {unselected.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
      {fn.loading && <span className="muted">Loading statuses from CxAlloy Settings…</span>}
      {fn.error && (
        <span className="q-hint err" style={{ marginTop: 0 }}>
          Couldn&apos;t load CxAlloy Settings ({fn.error}).{' '}
          <button type="button" className="link-btn" style={{ fontSize: 13 }} onClick={() => void fn.trigger()}>
            Retry
          </button>
        </span>
      )}
      <span className="muted">{hint}</span>
      {error && <span className="q-hint err">{error}</span>}
      {!canEdit && <span className="muted">Only admins can change settings.</span>}
    </div>
  )
}
