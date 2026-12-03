import { useMemo, useState } from 'react'

type Props = {
  label: string
  options: string[]
  selected: string[]
  onChange: (next: string[]) => void
  placeholder?: string
  disabled?: boolean
}

/**
 * Search box + checkbox list + removable chips + Select all (shown)/Deselect all — the same
 * picker WorkflowsBuilder uses for linking Activities to a Workflow, generalized so it isn't
 * duplicated for every new "pick a subset of a long list" case (Submittals' Assets, Settings'
 * submittal-exempt Assets, ...).
 */
export default function MultiSelectPicker({ label, options, selected, onChange, placeholder, disabled }: Props) {
  const [search, setSearch] = useState('')

  const available = useMemo(() => {
    const q = search.trim().toLowerCase()
    return q ? options.filter((o) => o.toLowerCase().includes(q)) : options
  }, [options, search])

  function toggle(opt: string, checked: boolean) {
    onChange(checked ? [...selected.filter((s) => s !== opt), opt] : selected.filter((s) => s !== opt))
  }
  function selectAll() {
    onChange(Array.from(new Set([...selected, ...available])))
  }
  function deselectAll() {
    onChange([])
  }

  return (
    <div className="field">
      <div className="between" style={{ gap: 8 }}>
        <span className="flabel">{label}</span>
        <span className="row" style={{ gap: 6 }}>
          <button
            type="button"
            className="link-btn"
            style={{ fontSize: 13 }}
            disabled={disabled || available.length === 0 || available.every((a) => selected.includes(a))}
            onClick={selectAll}
          >
            Select all{search.trim() ? ' shown' : ''}
          </button>
          <span className="muted" aria-hidden="true">
            ·
          </span>
          <button type="button" className="link-btn" style={{ fontSize: 13 }} disabled={disabled || selected.length === 0} onClick={deselectAll}>
            Deselect all
          </button>
        </span>
      </div>
      {selected.length > 0 && (
        <div className="row" style={{ gap: 6 }}>
          {selected.map((s) => (
            <span className="chip" key={s} style={{ gap: 2 }}>
              {s}
              <button type="button" className="wf-remove" aria-label={`Remove ${s}`} disabled={disabled} onClick={() => toggle(s, false)}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <input
        type="search"
        className="input"
        aria-label={`Search ${label}`}
        placeholder={placeholder ?? 'Search…'}
        value={search}
        disabled={disabled}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div
        style={{
          maxHeight: 220,
          overflowY: 'auto',
          border: '1px solid var(--neutrals-lightmode-light-mode-Border)',
          borderRadius: 8,
          background: 'var(--as-sunk)',
          padding: '2px 12px',
        }}
      >
        {available.length === 0 ? (
          <div className="wf-order-empty">No matches.</div>
        ) : (
          available.map((o) => (
            <label key={o} className="wf-check-row">
              <input type="checkbox" checked={selected.includes(o)} disabled={disabled} onChange={(e) => toggle(o, e.target.checked)} />
              {o}
            </label>
          ))
        )}
      </div>
    </div>
  )
}
