import { useEffect, useState } from 'react'
import { useGetAssetOptions } from '../../../lib/api'
import MultiSelectPicker from './MultiSelectPicker'

type Props = {
  value: string[]
  canEdit: boolean
  loading: boolean
  onSave: (values: string[]) => Promise<void>
}

/**
 * Assets marked here are excluded entirely from the Submittals page's "missing" count — they
 * genuinely never need a submittal (e.g. a space with nothing commissionable in it), so they
 * shouldn't count against the total the way an asset that's simply not reviewed yet does.
 */
export default function SubmittalExemptAssetsManager({ value, canEdit, loading, onSave }: Props) {
  const assetsFn = useGetAssetOptions()
  const [selected, setSelected] = useState<string[]>(value)
  const [msg, setMsg] = useState<{ text: string; cls: string }>({ text: '', cls: 'q-hint' })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void assetsFn.trigger()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    setSelected(value)
  }, [value])

  const assets = (assetsFn.data as string[] | undefined) ?? []
  const dirty = JSON.stringify([...selected].sort()) !== JSON.stringify([...value].sort())
  const disabled = !canEdit || busy || loading || !assetsFn.data

  async function save() {
    if (disabled) return
    setBusy(true)
    setMsg({ text: 'Saving…', cls: 'q-hint' })
    try {
      await onSave(selected)
      setMsg({ text: 'Saved app-wide.', cls: 'q-hint ok' })
    } catch (err) {
      setMsg({ text: 'Failed: ' + (err instanceof Error ? err.message : String(err)), cls: 'q-hint err' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      <span className="muted">
        These assets never need a submittal — they&apos;re left out of the &quot;missing a submittal&quot; count entirely, instead of
        sitting there unreviewed.
      </span>
      {assetsFn.error && <span className="q-hint err">Couldn&apos;t load assets ({assetsFn.error}).</span>}
      <MultiSelectPicker
        label={`Exempt assets (${selected.length} selected)`}
        options={assets}
        selected={selected}
        onChange={setSelected}
        placeholder="Search assets…"
        disabled={disabled}
      />
      <div className="row">
        {canEdit && (
          <button className="btn btn-primary" type="button" disabled={disabled || !dirty} onClick={save}>
            Save
          </button>
        )}
        <span className={msg.cls}>{msg.text || (!canEdit ? 'Only admins can change exempt assets.' : '')}</span>
      </div>
    </div>
  )
}
