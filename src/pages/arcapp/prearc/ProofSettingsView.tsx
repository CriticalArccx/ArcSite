import { useEffect, useState } from 'react'
import { PROOF_SPEC, whoLabel } from './core'
import type { Item, ProofKind } from './core'
import type { PreArcProps } from './shared'

type Filter = 'all' | 'req' | 'none' | 'changed'

/** "Proof settings" tab: which tasks need proof before they can be marked done, and what kind. */
export default function ProofSettingsView({ store, m, ui }: PreArcProps) {
  const [pf, setPf] = useState<Filter>('all')
  const [q, setQ] = useState('')
  const list = m.allTasks.filter((d) => !d.pim && m.needed(d.id)).sort((a, b) => m.dueKey(a) - m.dueKey(b))
  const changed = (d: Item) => {
    const t = m.state.tasks[d.id]
    return !!t && (t.proofRequired != null || !!t.proofType || !!t.proofLabel)
  }
  const qq = q.trim().toLowerCase()
  const shown = list.filter(
    (d) => (pf === 'all' || (pf === 'req' && m.needsProof(d)) || (pf === 'none' && !m.needsProof(d)) || (pf === 'changed' && changed(d))) && (!qq || d.id.toLowerCase().indexOf(qq) >= 0),
  )
  return (
    <section className="surface stack" aria-labelledby="pa-pc-h">
      <div className="between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div className="stack-s">
          <h2 id="pa-pc-h" className="h2">
            Proof settings
          </h2>
          <span className="muted">Choose which tasks need proof before they can be marked done, and what kind. Changes apply right away on every board.</span>
        </div>
        <div className="row">
          <span className="cnt-chip">{list.filter(m.needsProof).length + ' of ' + list.length + ' tasks need proof'}</span>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              if (window.confirm('Reset every task’s proof settings to the defaults?')) store.resetProofRules()
            }}
          >
            Reset to defaults
          </button>
        </div>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <div className="seg" role="group" aria-label="Show">
          {(
            [
              ['all', 'All'],
              ['req', 'Proof required'],
              ['none', 'Not required'],
              ['changed', 'Changed by you'],
            ] as const
          ).map(([v, l]) => (
            <button key={v} type="button" className={'seg-btn' + (pf === v ? ' on' : '')} aria-pressed={pf === v} onClick={() => setPf(v)}>
              {l}
            </button>
          ))}
        </div>
        <label htmlFor="pa-pc-q" className="dd-sr">
          Find a task
        </label>
        <input id="pa-pc-q" className="input" style={{ flex: '1 1 220px', width: 'auto' }} placeholder="Find a task" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="pa-pctable" role="table" aria-label="Proof settings by task">
        <div className="pa-pcrow head" role="row">
          <span role="columnheader">Task</span>
          <span role="columnheader">Proof required</span>
          <span role="columnheader" className="hide-phone">
            Kind of proof
          </span>
          <span role="columnheader" className="hide-phone">
            Code name / automation
          </span>
        </div>
        {!shown.length && <span className="muted" style={{ padding: 8 }}>No tasks match.</span>}
        {shown.map((d) => (
          <Row key={d.id} d={d} store={store} m={m} open={() => ui.openTask(d.id)} />
        ))}
      </div>
    </section>
  )
}

function Row({ d, store, m, open }: { d: Item; store: PreArcProps['store']; m: PreArcProps['m']; open: () => void }) {
  const on = m.needsProof(d)
  const kind = m.proofKind(d)
  const sp = PROOF_SPEC[d.id]
  const au = m.autoOf(d)
  const savedLbl = m.state.tasks[d.id]?.proofLabel || (sp ? sp.label : '')
  const [lbl, setLbl] = useState(savedLbl)
  useEffect(() => setLbl(savedLbl), [savedLbl])
  const saveLbl = () => {
    const v = lbl.trim()
    const next = !v || (sp && v === sp.label) ? null : v
    if ((m.state.tasks[d.id]?.proofLabel || null) !== next) store.patchTask(d.id, { proofLabel: next })
  }
  return (
    <div className="pa-pcrow" role="row">
      <span role="cell" className="stack-s" style={{ gap: 0 }}>
        <button type="button" className="pa-dep" style={{ padding: 0, fontWeight: 600 }} onClick={open}>
          {d.id}
        </button>
        <span className="muted">{d.ws + ' · ' + d.who.map(whoLabel).join(' + ') + (m.hasProof(d.id) ? ' · proof logged' : '')}</span>
      </span>
      <span role="cell">
        <button
          type="button"
          className={'switch' + (on ? ' on' : '')}
          role="switch"
          aria-checked={on}
          aria-label={'Proof required for ' + d.id}
          onClick={() => {
            const want = !on
            store.patchTask(d.id, { proofRequired: want === m.defaultProof(d) ? null : want })
          }}
        />
      </span>
      <span role="cell">
        <select
          className="input"
          aria-label={'Kind of proof for ' + d.id}
          value={kind}
          onChange={(e) => {
            const v = e.target.value as ProofKind
            store.patchTask(d.id, { proofType: v === (sp ? 'code' : 'text') ? null : v })
          }}
        >
          <option value="text">Written result</option>
          <option value="link">Link</option>
          <option value="code">Code</option>
          <option value="auto">Automated</option>
        </select>
      </span>
      <span role="cell">
        {kind === 'code' && (
          <input className="input" aria-label={'Code name for ' + d.id} placeholder="For example: CxAlloy project number" value={lbl} onChange={(e) => setLbl(e.target.value)} onBlur={saveLbl} />
        )}
        {kind === 'auto' && <span className="muted">{au ? 'Logged when the ' + au.svc + ' automation runs' : 'No automation for this task yet; proof is logged when ArcSite confirms the result'}</span>}
        {(kind === 'text' || kind === 'link') && <span className="muted">—</span>}
      </span>
    </div>
  )
}
