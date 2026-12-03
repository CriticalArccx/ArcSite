import { useEffect, useState } from 'react'
import { CLIENT_Q, GEAR, LP_Q, fmtDay, plural } from './core'
import GearPicker from './GearPicker'
import TeamGroups from './TeamGroups'
import type { PreArcProps } from './shared'

/** "PIM checklist" tab: scope decisions, LaunchPad modules, client requirements, gear lists,
 * dates, the team by group, and what the answers open up. */
export default function ChecklistView(props: PreArcProps) {
  const { store, m, ui } = props
  const { ans } = m.state
  const [newReq, setNewReq] = useState('')
  const [team, setTeam] = useState(m.state.team)
  // Keep the textarea in step with edits made elsewhere, unless someone is typing in it here.
  const [teamFocused, setTeamFocused] = useState(false)
  useEffect(() => {
    if (!teamFocused) setTeam(m.state.team)
  }, [m.state.team, teamFocused])

  const addReq = () => {
    const t = newReq.trim()
    if (!t || m.state.reqs.indexOf(t) >= 0) return
    store.setReqs(m.state.reqs.concat([t]))
    setNewReq('')
  }
  /** Moving the kickoff or SR-0 moves the milestone calendar events (if that automation is on). */
  const syncCalendar = () => {
    if (!m.state.stdOff.cal) void store.runAutomation({ action: 'std', rule: 'cal' }, 'cal')
  }
  const teamLines = team.split('\n').map((x) => x.trim()).filter(Boolean)
  const ansPct = Math.round((100 * m.answered) / Math.max(1, m.chkTotal))
  const answeredLbl = m.answered + ' of ' + m.chkTotal + ' PIM items answered'

  return (
    <div className="pa-split">
      <div className="stack">
        <section className="surface stack" aria-labelledby="pa-scope-h">
          <div className="between" style={{ flexWrap: 'wrap', gap: 8 }}>
            <h2 id="pa-scope-h" className="h2">
              Scope decisions
            </h2>
            <span className="muted">Each answer turns its tasks on or off in the flow.</span>
          </div>
          <div>
            {m.decisions.map((d) => {
              const a = ans[d.id]
              const n = m.tasksFor(d.id)
              const opts = [
                ['yes', 'Yes', 'pa-yes'],
                ['no', 'No', 'pa-no'],
                ['later', 'Ask later', ''],
                ['', 'Not yet', ''],
              ] as const
              return (
                <div key={d.id} className="pa-q">
                  <div className="pa-qt">
                    <b>{d.id}</b>
                    <span className="muted">
                      {plural(n, 'task')} depend on this answer{a === 'later' ? ' · PreCx Lead will follow up' : ''}
                    </span>
                  </div>
                  <div className="seg" role="group" aria-label={d.id}>
                    {opts.map(([v, l, c]) => {
                      const on = (a || '') === v
                      return (
                        <button key={l} type="button" className={['seg-btn', c, on ? 'on' : ''].filter(Boolean).join(' ')} aria-pressed={on} onClick={() => store.setAnswer(d.id, v || null)}>
                          {l}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        {ans[LP_Q] !== 'no' && (
          <section className="surface stack" aria-labelledby="pa-lp-h">
            <div className="between" style={{ flexWrap: 'wrap', gap: 8 }}>
              <h2 id="pa-lp-h" className="h2">
                LaunchPad modules
              </h2>
              <span className="muted">Switch off any module this project won’t use.</span>
            </div>
            <div>
              {m.lpMods.map((d) => {
                const on = ans[d.id] !== 'no'
                return (
                  <div key={d.id} className="set-row">
                    <button type="button" className={'switch' + (on ? ' on' : '')} role="switch" aria-checked={on} aria-label={d.id} onClick={() => store.setAnswer(d.id, on ? 'no' : null)} />
                    <span>{d.id}</span>
                    <span className="muted" style={{ marginLeft: 'auto' }}>
                      {m.tasksFor(d.id)} tasks
                    </span>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {ans[CLIENT_Q] === 'yes' && (
          <section className="surface stack" aria-labelledby="pa-req-h">
            <div className="between" style={{ flexWrap: 'wrap', gap: 8 }}>
              <h2 id="pa-req-h" className="h2">
                Client-specific requirements
              </h2>
              <span className="muted">Pick the ones this client needs; each adds its tasks to the flow.</span>
            </div>
            <div>
              {m.clientOptItems.map((o) => {
                const on = ans[o.id] === 'yes'
                const n = m.tasksFor(o.id)
                const label = o.id.replace(/^Client requirement: /, '').replace(/\?$/, '')
                return (
                  <div key={o.id} className="set-row">
                    <button type="button" className={'switch' + (on ? ' on' : '')} role="switch" aria-checked={on} aria-label={label} onClick={() => store.setAnswer(o.id, on ? null : 'yes')} />
                    <span className="stack-s" style={{ gap: 0 }}>
                      <b style={{ fontWeight: 600 }}>{label}</b>
                      <span className="muted">{plural(n, 'task')} added when selected</span>
                    </span>
                  </div>
                )
              })}
            </div>
            <span className="flabel" style={{ marginTop: 8 }}>
              Other requirements
            </span>
            <div>
              {m.state.reqs.map((r) => (
                <div key={r} className="pa-req">
                  <span style={{ flex: '1 1 auto' }}>{r}</span>
                  <button type="button" className="mini-btn" aria-label={'Remove ' + r} onClick={() => store.setReqs(m.state.reqs.filter((x) => x !== r))}>
                    Remove
                  </button>
                </div>
              ))}
            </div>
            <div className="row">
              <label htmlFor="pa-req-in" className="dd-sr">
                New requirement
              </label>
              <input
                id="pa-req-in"
                className="input"
                style={{ flex: '1 1 280px', width: 'auto' }}
                placeholder="Describe the requirement"
                value={newReq}
                onChange={(e) => setNewReq(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addReq()
                  }
                }}
              />
              <button type="button" className="btn btn-primary" onClick={addReq}>
                Add requirement
              </button>
            </div>
          </section>
        )}
      </div>

      <div className="stack">
        {GEAR.filter((c) => !!c.q && ans[c.q] !== 'no').map((c) => (
          <section key={c.key} className="surface stack" aria-label={c.title}>
            <div className="stack-s">
              <h2 className="h2">{c.title}</h2>
              <span className="muted">{c.sub}</span>
            </div>
            <GearPicker cat={c} store={store} />
          </section>
        ))}

        <section className="surface stack" aria-labelledby="pa-dates-h">
          <h2 id="pa-dates-h" className="h2">
            Dates and people
          </h2>
          <div className="field">
            <label htmlFor="pa-sr0">When will personnel be fully on site? (SR-0)</label>
            <input id="pa-sr0" type="date" className="input" value={m.state.sr0} onChange={(e) => store.setText('sr0', e.target.value, syncCalendar)} />
            <span className="muted">{m.base ? 'SR-0 is ' + fmtDay(m.base) + '. Task dates count back in working days.' : 'Set this to turn SR weeks into real dates.'}</span>
          </div>
          <div className="field">
            <label htmlFor="pa-kick">When is the QCx Site Kickoff?</label>
            <input id="pa-kick" type="date" className="input" value={m.state.kick} onChange={(e) => store.setText('kick', e.target.value, syncCalendar)} />
          </div>
          <div className="field">
            <label htmlFor="pa-team">Who are the initial site team members?</label>
            <textarea
              id="pa-team"
              className="input"
              placeholder={'One name per line (add an email as Name <name@company.com> so invites can reach them)'}
              value={team}
              onChange={(e) => setTeam(e.target.value)}
              onFocus={() => setTeamFocused(true)}
              onBlur={() => {
                setTeamFocused(false)
                if (team !== m.state.team) store.setText('team', team)
              }}
            />
            <span className="muted">{teamLines.length ? plural(teamLines.length, 'initial member') : 'Needed before the Google Chat and BlueBeam invites.'}</span>
          </div>
        </section>

        <TeamGroups {...props} />

        <section className="surface stack" aria-labelledby="pa-sum-h">
          <h2 id="pa-sum-h" className="h2">
            What the answers open up
          </h2>
          <div className="stack-s">
            <div className="between">
              <span className="flabel">PIM checklist</span>
              <span className="mono">{answeredLbl}</span>
            </div>
            <div className="pa-bar" role="img" aria-label={answeredLbl}>
              <span style={{ width: ansPct + '%' }} />
            </div>
          </div>
          <div className="between">
            <span>Tasks in the flow</span>
            <b>{m.needN}</b>
          </div>
          <div className="between">
            <span>Turned off by answers</span>
            <b>{m.allTasks.length - m.needN}</b>
          </div>
          <div className="between">
            <span>PIM needs to happen by</span>
            <b>{'SR-' + m.wk(m.pimBy) + (m.base ? ' (' + fmtDay(m.shift(m.pimBy)) + ')' : '')}</b>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => ui.setTab('flow')}>
            Open the task flow
          </button>
        </section>
      </div>
    </div>
  )
}
