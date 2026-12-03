import { useEffect, useRef, useState } from 'react'
import { GEAR, fmtStamp, plural, whoLabel } from './core'
import type { Entry, Item } from './core'
import GearPicker from './GearPicker'
import { OwnerChips, St } from './shared'
import type { PreArcProps } from './shared'

const KIND_LBL = { text: 'Written result', link: 'Link', code: 'Code', auto: 'Automated' } as const

/** The selected-task details panel (right-hand column of the Task flow and Automations tabs). */
export default function TaskDetails(props: PreArcProps) {
  const { m, ui } = props
  const ref = useRef<HTMLElement>(null)
  const S = ui.sel ? m.byId[ui.sel] : null

  // On tablet/phone the panel sits below the board; bring it into view when a task is picked.
  const selId = S?.id
  useEffect(() => {
    if (selId && ref.current && window.matchMedia('(max-width: 1100px)').matches) ref.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [selId])

  return (
    <aside ref={ref} className="surface stack drawer-pane" aria-label="Task details">
      {!S ? (
        <>
          <h2 className="h2">Pick a task</h2>
          <p className="muted" style={{ margin: 0 }}>
            Select a card to see what it waits on and what it unblocks, and to update its status. Blue outlines show what it waits on, yellow what waits on it.
          </p>
        </>
      ) : (
        <Details key={S.id} {...props} S={S} />
      )}
    </aside>
  )
}

function Details({ store, m, ui, me, S }: PreArcProps & { S: Item }) {
  const [sc, sl] = m.status(S.id)
  const cur = m.stat(S.id) || 'todo'
  const [draft, setDraft] = useState('')
  const [by, setBy] = useState(me.name)
  const [proofText, setProofText] = useState('')
  const [proofLink, setProofLink] = useState('')
  const [proofCode, setProofCode] = useState('')
  const [codeErr, setCodeErr] = useState('')

  const kind = m.proofKind(S)
  const spec = kind === 'code' ? m.codeSpec(S) : null
  const proofs = m.proofsOf(S.id)
  const notes = m.notesOf(S.id)
  const auto = m.autoOf(S)
  const needsProof = m.needsProof(S)
  const proofAsk = ui.proofAsk === S.id
  const cand = Array.from(new Set(([] as string[]).concat(...S.who.map((w) => m.pplT(w).map((p) => p.name)))))
  const supplyCat = S.id === 'Determine additional supplies for the site office' ? GEAR.find((g) => g.key === 'office') : undefined
  const byOpts = Array.from(new Set([me.name].concat(m.allPeople))).filter(Boolean)

  const logProof = (thenDone: boolean) => {
    const t = proofText.trim()
    const l = proofLink.trim()
    let entry: { text: string; link: string; code?: string }
    if (spec) {
      const mm = proofCode.match(spec.re)
      if (!mm) return setCodeErr(spec.err)
      const code = spec.fmt(mm)
      entry = { text: spec.label + ': ' + code + (t ? '\n' + t : ''), code, link: l }
    } else if (kind === 'link') {
      if (!/^https?:\/\/\S+/.test(l)) return setCodeErr('Paste a link to the result, starting with https://.')
      entry = { text: t || 'Result linked', link: l }
    } else {
      if (!t && !l) return
      if (l && !/^https?:\/\/\S+/.test(l)) return setCodeErr('Links need to start with https://.')
      entry = { text: t || 'Result linked', link: l }
    }
    void store.addEntry(S.id, 'proof', { ...entry, by: by || me.name }, thenDone)
    setProofText('')
    setProofLink('')
    setProofCode('')
    setCodeErr('')
    ui.setProofAsk(null)
  }

  // "From earlier steps": proofs logged on what this task waits on, or earlier in the same lane.
  const prior = (() => {
    const anc = new Set<string>()
    const walk = (id: string) => (m.byId[id] ? m.byId[id].blk : []).forEach((b) => { if (!anc.has(b)) { anc.add(b); walk(b) } })
    walk(S.id)
    const key = (d: Item) => (d.post ? -m.startOf(d) : m.startOf(d))
    const earlier = (d: Item) => !S.pim && !d.pim && d.ws === S.ws && d.id !== S.id && key(d) >= key(S) && !(d.post && !S.post)
    const src = m.allTasks.filter((d) => m.hasProof(d.id) && (anc.has(d.id) || earlier(d))).sort((a, b) => m.dueKey(b) - m.dueKey(a))
    const items: Array<{ d: Item; pf: Entry; same: boolean }> = []
    src.forEach((d) => m.proofsOf(d.id).slice().reverse().forEach((pf) => items.push({ d, pf, same: !anc.has(d.id) })))
    return { items, n: src.length }
  })()

  const depRow = (id: string) => {
    const [c, l] = m.status(id)
    return (
      <button key={id} type="button" className="pa-dep" onClick={() => ui.setSel(id)}>
        <St cls={c}>{l}</St>
        <span>{id}</span>
      </button>
    )
  }
  const post = m.kids[S.id] || []

  return (
    <>
      <div className="stack-s">
        <span className="band-over">{S.ws}</span>
        <h2 className="h2">{S.id}</h2>
        <OwnerChips owners={m.owners(S)} />
        <span className="muted">{m.when(S)}</span>
        {!S.pim && <span className="muted">{m.dueLbl(S)}{m.isLate(S) ? ' · overdue' : ''}</span>}
        <St cls={sc}>{sl}</St>
      </div>

      {supplyCat && (
        <div className="pa-auto" aria-label={supplyCat.title}>
          <div className="stack-s">
            <span className="flabel">{supplyCat.title}</span>
            <span className="muted">{supplyCat.sub}</span>
          </div>
          <GearPicker cat={supplyCat} store={store} compact />
        </div>
      )}

      {prior.items.length > 0 && (
        <div className="pa-auto">
          <div className="between">
            <span className="flabel">From earlier steps</span>
            <span className="muted">{plural(prior.n, 'earlier task')} with results</span>
          </div>
          {prior.items.map(({ d, pf, same }) => (
            <div key={pf.id} className="pa-note">
              <button type="button" className="pa-dep" style={{ padding: 0, fontWeight: 600 }} onClick={() => ui.setSel(d.id)}>
                {d.id + (same ? ' · same lane' : '')}
              </button>
              <span style={{ whiteSpace: 'pre-wrap' }}>{pf.text}</span>
              {pf.link && <SafeLink href={pf.link} />}
              <span className="muted">{(pf.by ? pf.by + ' · ' : '') + fmtStamp(pf.at)}</span>
            </div>
          ))}
        </div>
      )}

      {!S.pim && (
        <div className="set-row" style={{ border: 0, padding: 0 }}>
          <button
            type="button"
            className={'switch' + (needsProof ? ' on' : '')}
            role="switch"
            aria-checked={needsProof}
            aria-label="Require proof to finish this task"
            onClick={() => {
              const want = !needsProof
              store.patchTask(S.id, { proofRequired: want === m.defaultProof(S) ? null : want })
            }}
          />
          <span>Require proof to finish</span>
        </div>
      )}

      {needsProof && (
        <div className={'pa-auto pa-proof' + (proofAsk ? ' ask' : '')}>
          <div className="between">
            <span className="flabel">Proof of completion · {KIND_LBL[kind]}</span>
            <St cls={proofs.length ? 'done' : 'wait'}>{proofs.length ? plural(proofs.length, 'result') + ' logged' : 'Needed before done'}</St>
          </div>
          {proofAsk && (
            <span role="alert" className="pa-err" style={{ fontSize: 13 }}>
              Log what was built before marking this task done.
            </span>
          )}
          {proofs
            .slice()
            .reverse()
            .map((pf) => (
              <div key={pf.id} className="pa-note">
                <span style={{ whiteSpace: 'pre-wrap' }}>{pf.text}</span>
                {pf.link && <SafeLink href={pf.link} />}
                <div className="between">
                  <span className="muted">{(pf.by ? pf.by + ' · ' : '') + fmtStamp(pf.at)}</span>
                  <button type="button" className="mini-btn" aria-label="Delete proof entry" onClick={() => store.removeEntry(pf)}>
                    Delete
                  </button>
                </div>
              </div>
            ))}
          {kind === 'auto' ? (
            <>
              <span className="muted">
                {auto
                  ? 'Proof is logged automatically when the ' + auto.svc + ' automation runs: what it did and who it went to.'
                  : 'Proof is logged automatically when ArcSite confirms the result. No automation is set up for this task yet.'}
              </span>
              {auto && m.canRunAuto(S) && (
                <button type="button" className="btn btn-outline" disabled={!!store.busy} onClick={() => void store.runAutomation({ action: 'task', taskId: S.id }, S.id)}>
                  Run the automation now
                </button>
              )}
            </>
          ) : (
            <>
              {spec && (
                <>
                  <label htmlFor="pa-proof-c" className="flabel" style={{ fontSize: 12 }}>
                    {spec.label}
                  </label>
                  <input
                    id="pa-proof-c"
                    className="input mono"
                    inputMode={spec.label === 'BlueBeam Session ID' ? 'numeric' : undefined}
                    autoComplete="off"
                    placeholder={spec.ph}
                    aria-invalid={!!codeErr}
                    value={proofCode}
                    onChange={(e) => setProofCode(e.target.value)}
                  />
                </>
              )}
              <label htmlFor="pa-proof-t" className="flabel" style={{ fontSize: 12 }}>
                {spec || kind === 'link' ? 'Notes (optional)' : 'What was built or delivered'}
              </label>
              <textarea id="pa-proof-t" className="input" placeholder="For example: asset list v1, 412 assets, uploaded to project Drive" value={proofText} onChange={(e) => setProofText(e.target.value)} />
              <label htmlFor="pa-proof-l" className="flabel" style={{ fontSize: 12 }}>
                {kind === 'link' ? 'Link to the result (required)' : 'Link to the result (optional)'}
              </label>
              <input id="pa-proof-l" className="input" type="url" placeholder="https://drive.google.com/…" value={proofLink} onChange={(e) => setProofLink(e.target.value)} />
              {codeErr && (
                <span role="alert" className="pa-err" style={{ fontSize: 12 }}>
                  {codeErr}
                </span>
              )}
              <div className="row" style={{ gap: 6 }}>
                <button type="button" className="btn btn-outline" onClick={() => logProof(false)}>
                  Log result
                </button>
                <button type="button" className="btn btn-primary" onClick={() => logProof(true)}>
                  Log result and mark done
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {auto && (
        <div className="pa-auto">
          <div className="between">
            <span className={'pa-svc ' + auto.cls}>Automated · {auto.svc}</span>
            <button
              type="button"
              className={'switch' + (auto.off ? '' : ' on')}
              role="switch"
              aria-checked={!auto.off}
              aria-label="Automation on"
              onClick={() => store.patchTask(S.id, { autoOff: !auto.off })}
            />
          </div>
          <span>{auto.what}</span>
          <span className="muted">When: {auto.trigger}</span>
          <span className="muted">To: {auto.to}</span>
          <span className="muted">
            {auto.ran ? 'Last ran ' + fmtStamp(auto.ran.at) + (auto.ran.outcome === 'manual' ? ' · needs a manual step' : '') : auto.off ? 'Automation is off for this task.' : m.autoReady(S) ? 'Ready to run.' : 'Runs once the task is ready.'}
          </span>
          {m.canRunAuto(S) && (
            <button type="button" className="btn btn-outline" disabled={!!store.busy} onClick={() => void store.runAutomation({ action: 'task', taskId: S.id }, S.id)}>
              {store.busy === S.id ? 'Running…' : auto.ran ? 'Run again' : 'Run now'}
            </button>
          )}
        </div>
      )}

      {S.follow && (
        <div className="stack-s">
          <span className="flabel">Record the answer</span>
          <div className="seg" role="group" aria-label={'Answer for ' + S.follow}>
            <button type="button" className={'seg-btn pa-yes' + (m.state.ans[S.follow] === 'yes' ? ' on' : '')} aria-pressed={m.state.ans[S.follow] === 'yes'} onClick={() => store.setAnswer(S.follow as string, 'yes')}>
              Yes
            </button>
            <button type="button" className={'seg-btn pa-no' + (m.state.ans[S.follow] === 'no' ? ' on' : '')} aria-pressed={m.state.ans[S.follow] === 'no'} onClick={() => store.setAnswer(S.follow as string, 'no')}>
              No
            </button>
          </div>
          <span className="muted">Recording it updates the PIM checklist and turns this question’s tasks on or off.</span>
        </div>
      )}

      {!S.pim && cand.length > 0 && (
        <div className="field">
          <label htmlFor="pa-asg">Assigned to</label>
          <select id="pa-asg" className="input" value={m.assignee(S) || ''} onChange={(e) => store.patchTask(S.id, { assignee: e.target.value || null })}>
            <option value="">Whole group ({S.who.map(whoLabel).join(' + ')})</option>
            {cand.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
      )}

      {!S.pim && !S.follow && m.needed(S.id) && (
        <div className="seg" role="group" aria-label="Status">
          {(
            [
              ['todo', 'Not started'],
              ['doing', 'In progress'],
              ['done', 'Done'],
            ] as const
          ).map(([v, l]) => (
            <button key={v} type="button" className={'seg-btn' + (v === cur ? ' on' : '')} aria-pressed={v === cur} onClick={() => ui.setStatus(S.id, v)}>
              {l}
            </button>
          ))}
        </div>
      )}

      <div className="stack-s">
        <span className="flabel">Waits on</span>
        {!S.blk.length && <span className="muted">Nothing; it can start once the PIM is done.</span>}
        {S.blk.map(depRow)}
      </div>
      <div className="stack-s">
        <span className="flabel">Unblocks</span>
        {!post.length && <span className="muted">Nothing else waits on it.</span>}
        {post.map(depRow)}
      </div>

      <div className="stack-s">
        <span className="flabel">Notes</span>
        {!notes.length && <span className="muted">No notes yet. Add context, contacts or anything the next person needs.</span>}
        {notes
          .slice()
          .reverse()
          .map((n) => (
            <div key={n.id} className="pa-note">
              <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{n.text}</p>
              <div className="between">
                <span className="muted">{(n.by ? n.by + ' · ' : '') + fmtStamp(n.at)}</span>
                <button type="button" className="mini-btn" aria-label="Delete note" onClick={() => store.removeEntry(n)}>
                  Delete
                </button>
              </div>
            </div>
          ))}
        <label htmlFor="pa-note-in" className="dd-sr">
          New note
        </label>
        <textarea id="pa-note-in" className="input" placeholder="Add a note for this task" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <div className="row" style={{ gap: 6 }}>
          {byOpts.length > 1 && (
            <select className="input" style={{ flex: '1 1 140px', width: 'auto' }} aria-label="Note from" value={by || me.name} onChange={(e) => setBy(e.target.value)}>
              {byOpts.map((n) => (
                <option key={n} value={n}>
                  {n === me.name ? n + ' (you)' : n}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              const t = draft.trim()
              if (!t) return
              void store.addEntry(S.id, 'note', { text: t, by: by || me.name })
              setDraft('')
            }}
          >
            Add note
          </button>
        </div>
      </div>
      <button type="button" className="btn btn-outline" onClick={() => ui.setSel(null)}>
        Close
      </button>
    </>
  )
}

/** Only http(s) links are rendered as links. */
export function SafeLink({ href }: { href: string }) {
  if (!/^https?:\/\//i.test(href)) return <span>{href}</span>
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" style={{ overflowWrap: 'anywhere' }}>
      {href}
    </a>
  )
}
