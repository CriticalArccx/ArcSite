import { useState } from 'react'
import type { GearCat } from './core'
import type { PreArcStore } from './usePreArc'

/** Chosen items for one gear category (safety gear, equipment, office supplies): chips with a
 * remove button, a preset dropdown and a free-text "other" item. Each item becomes its own task. */
export default function GearPicker({ cat, store, compact }: { cat: GearCat; store: PreArcStore; compact?: boolean }) {
  const list = store.state.gear[cat.key] || []
  const [pick, setPick] = useState('')
  const [other, setOther] = useState('')
  const add = (name: string) => {
    const n = name.trim()
    if (!n || list.indexOf(n) >= 0) return
    store.setGear(cat.key, list.concat([n]))
  }
  const addOther = () => {
    add(other)
    setOther('')
  }
  const lower = cat.title.toLowerCase()
  return (
    <>
      <div className="row" style={{ gap: 6 }}>
        {list.map((it) => (
          <span key={it} className="chip">
            {it}{' '}
            <button type="button" className="mini-btn" style={{ padding: '0 6px', minHeight: 20 }} aria-label={'Remove ' + it} onClick={() => store.setGear(cat.key, list.filter((x) => x !== it))}>
              ×
            </button>
          </span>
        ))}
        {!list.length && <span className="muted">Nothing chosen yet</span>}
      </div>
      <div className="row" style={{ gap: 6 }}>
        <select className="input" style={{ flex: compact ? '1 1 160px' : '1 1 180px', width: 'auto' }} aria-label={'Choose ' + lower} value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Choose an item…</option>
          {cat.presets
            .filter((x) => list.indexOf(x) < 0)
            .map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
        </select>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            add(pick)
            setPick('')
          }}
        >
          Add
        </button>
      </div>
      <div className="row" style={{ gap: 6 }}>
        <input
          className="input"
          style={{ flex: compact ? '1 1 160px' : '1 1 180px', width: 'auto' }}
          aria-label={'Site-specific item for ' + lower}
          placeholder={compact ? 'Other item for the office' : 'Site-specific item'}
          value={other}
          onChange={(e) => setOther(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              addOther()
            }
          }}
        />
        <button type="button" className="btn btn-outline" onClick={addOther}>
          Add other
        </button>
      </div>
    </>
  )
}
