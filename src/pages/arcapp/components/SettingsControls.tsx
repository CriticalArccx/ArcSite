import { useState, useEffect } from 'react'
import { Switch } from '../../../arclab/ui'

/**
 * Shared editable-text and toggle controls for admin-only settings — originally local to
 * SettingsPanel.tsx, extracted 2026-10-26 when most per-module settings moved out of the single
 * Settings tab into each module's own page (Checklists, Issues, Joint Packs, NETA Tracker,
 * Submittals), leaving only cross-cutting/app-wide things in Settings itself. Both now used from
 * several files, not just one.
 */
export function Field({
  label,
  hint,
  initial,
  canEdit,
  loading,
  onSave,
}: {
  label: string
  hint: string
  initial: string
  canEdit: boolean
  loading: boolean
  onSave: (value: string) => Promise<void>
}) {
  const [value, setValue] = useState(initial)
  const [msg, setMsg] = useState<{ text: string; cls: string }>({ text: '', cls: 'q-hint' })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setValue(initial)
  }, [initial])

  const dirty = value.trim() !== initial.trim()
  const disabled = !canEdit || busy || loading

  async function save() {
    if (disabled) return
    setBusy(true)
    setMsg({ text: 'Saving…', cls: 'q-hint' })
    try {
      await onSave(value.trim())
      setMsg({ text: 'Saved.', cls: 'q-hint ok' })
    } catch (err) {
      setMsg({ text: 'Failed: ' + (err instanceof Error ? err.message : String(err)), cls: 'q-hint err' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="field" style={{ maxWidth: 560 }}>
      <label>{label}</label>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input type="text" className="input" value={value} disabled={disabled} onChange={(e) => setValue(e.target.value)} aria-label={label} />
        <button className="btn btn-primary" type="button" disabled={disabled || !dirty} onClick={save}>
          Save
        </button>
      </div>
      <span className="muted">{hint}</span>
      {(msg.text || !canEdit) && <div className={msg.cls}>{msg.text || 'Only admins can change settings.'}</div>}
    </div>
  )
}

export function ToggleField({
  label,
  hint,
  initial,
  canEdit,
  loading,
  onSave,
}: {
  label: string
  hint: string
  initial: boolean
  canEdit: boolean
  loading: boolean
  onSave: (value: boolean) => Promise<void>
}) {
  const [value, setValue] = useState(initial)
  const [msg, setMsg] = useState<{ text: string; cls: string }>({ text: '', cls: 'q-hint' })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setValue(initial)
  }, [initial])

  const disabled = !canEdit || busy || loading

  async function toggle() {
    if (disabled) return
    const next = !value
    setValue(next)
    setBusy(true)
    setMsg({ text: 'Saving…', cls: 'q-hint' })
    try {
      await onSave(next)
      setMsg({ text: 'Saved.', cls: 'q-hint ok' })
    } catch (err) {
      setValue(!next)
      setMsg({ text: 'Failed: ' + (err instanceof Error ? err.message : String(err)), cls: 'q-hint err' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="set-row" style={{ alignItems: 'flex-start' }}>
      <div className="stack-s" style={{ flex: 1, gap: 2 }}>
        <b style={{ fontSize: 14, fontWeight: 600 }}>{label}</b>
        <span className="muted">{hint}</span>
        {msg.text && <div className={msg.cls}>{msg.text}</div>}
      </div>
      <Switch on={value} onChange={() => void toggle()} label={label} disabled={disabled} />
    </div>
  )
}
