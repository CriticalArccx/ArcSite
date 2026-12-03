export const ALL = 'All'

/** Toggles a value in/out of a multi-select filter set, same semantics as LaunchPad's Tamper Seal
 * log filter bar: clicking "All" clears back to just {All}; clicking a specific value drops "All"
 * and toggles that value; emptying the set falls back to {All} rather than matching nothing. */
export function toggleFilterValue(current: Set<string>, value: string): Set<string> {
  const next = new Set(current)
  if (value === ALL) return new Set([ALL])
  next.delete(ALL)
  if (next.has(value)) next.delete(value)
  else next.add(value)
  if (next.size === 0) next.add(ALL)
  return next
}

/** A row of toggle buttons for a multi-select filter (or, with a two-option `options` list and no
 * "All" entry, a plain single-select view switch), drawn as the design's segmented control
 * (`.seg` / `.seg-btn.on`). Shared by Tamper Seals, Joint Packs' gallery and Authorized Users. */
export default function FilterButtonGroup({
  label,
  options,
  selected,
  onToggle,
  hideLabel,
}: {
  label: string
  options: string[]
  selected: Set<string>
  onToggle: (value: string) => void
  /** Keep the label for screen readers only. */
  hideLabel?: boolean
}) {
  return (
    <div className="row" style={{ gap: 8 }}>
      <span className={hideLabel ? 'dd-sr' : 'lbl'}>{label}</span>
      <div className="seg" role="group" aria-label={label}>
        {options.map((opt) => {
          const on = selected.has(opt)
          return (
            <button key={opt} type="button" className={'seg-btn' + (on ? ' on' : '')} aria-pressed={on} onClick={() => onToggle(opt)}>
              {opt}
            </button>
          )
        })}
      </div>
    </div>
  )
}
