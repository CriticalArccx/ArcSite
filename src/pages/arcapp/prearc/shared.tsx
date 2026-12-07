import type { CSSProperties, ReactNode } from 'react'
import type { PersonOption } from '../../../lib/api'
import type { Model, Owner } from './core'
import type { PreArcStore } from './usePreArc'

export type PreArcTab = 'flow' | 'chk' | 'dash' | 'roles' | 'auto' | 'proof'
export type FlowView = 'list' | 'board' | 'chart'

/** Screen-level UI state shared by every Pre-Arc view (not stored). */
export type PreArcUi = {
  tab: PreArcTab
  setTab: (t: PreArcTab) => void
  fv: FlowView
  setFv: (v: FlowView) => void
  sel: string | null
  setSel: (id: string | null) => void
  /** Toggle: picking the selected task again clears the selection. */
  pick: (id: string) => void
  /** Jump to a task on the work board. */
  openTask: (id: string) => void
  owner: string
  setOwner: (v: string) => void
  showNa: boolean
  setShowNa: (v: boolean) => void
  /** Task whose "Mark done" was refused because it still needs proof (the details panel asks for it). */
  proofAsk: string | null
  setProofAsk: (id: string | null) => void
  /** Sets a task's status; refuses "done" (and asks for proof) when proof is still needed. */
  setStatus: (id: string, v: 'todo' | 'doing' | 'done') => void
  /** Ancestors / descendants of the selected task (for highlighting). */
  up: Set<string>
  dn: Set<string>
}

export type Me = { name: string; email: string }

export type PreArcProps = { store: PreArcStore; m: Model; ui: PreArcUi; me: Me; directory: PersonOption[] }

export function OwnerChips({ owners }: { owners: Owner[] }) {
  return (
    <span className="row" style={{ gap: 6 }}>
      {owners.map((o, i) => (
        <span key={i} className="pa-own">
          <i style={{ background: o.c }} />
          {o.l}
        </span>
      ))}
    </span>
  )
}

export function St({ cls, children, style }: { cls: string; children: ReactNode; style?: CSSProperties }) {
  return (
    <span className={'pa-st ' + cls} style={style}>
      {children}
    </span>
  )
}

/** "Selected" / "highlighted as a dependency" / "dimmed" classes for a task card. */
export function relCls(ui: PreArcUi, id: string, dimCls = 'dimmed'): string {
  const { sel, up, dn } = ui
  return [sel === id ? 'sel' : '', sel && up.has(id) ? 'up' : '', sel && dn.has(id) ? 'dn' : '', sel && sel !== id && !up.has(id) && !dn.has(id) ? dimCls : ''].filter(Boolean).join(' ')
}

/** Does a task match the "Show tasks for" filter? ('' = everyone, 'p:<name>' = a person, else a group key) */
export function matchOwner(m: Model, owner: string, d: { id: string; who: string[] }): boolean {
  if (!owner) return true
  const item = m.byId[d.id]
  if (owner.indexOf('p:') === 0) return !!item && m.assignedTo(item, owner.slice(2))
  return d.who.indexOf(owner) >= 0
}
