import { WHO, PIM, plural } from './core'
import type { Item } from './core'
import FlowChart from './FlowChart'
import TaskDetails from './TaskDetails'
import { OwnerChips, St, matchOwner, relCls } from './shared'
import type { PreArcProps } from './shared'

/** "Task flow" tab: owner filter, progress, and the Work board / By week / Flow chart views. */
export default function FlowView(props: PreArcProps) {
  const { m, ui, me } = props
  const ownerOpts = [{ v: '', l: 'Everyone' }]
    .concat(me.name ? [{ v: 'p:' + me.name, l: me.name + ' (you)' }] : [])
    .concat(m.allPeople.filter((n) => n !== me.name).map((n) => ({ v: 'p:' + n, l: n })))
    .concat(Object.keys(WHO).filter((k) => k !== PIM).map((k) => ({ v: k, l: 'Group: ' + WHO[k][0] })))
  const donePct = Math.round((100 * m.doneN) / Math.max(1, m.needN))
  const doneLbl = m.doneN + ' of ' + m.needN + ' tasks done'

  return (
    <>
      <div className="surface stack m-tools" style={{ padding: '16px 20px' }}>
        <div className="between" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <div className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <label htmlFor="pa-own">Show tasks for</label>
              <select id="pa-own" className="input" style={{ width: 'auto', minWidth: 200 }} value={ui.owner} onChange={(e) => ui.setOwner(e.target.value)}>
                {ownerOpts.map((o) => (
                  <option key={o.v} value={o.v}>
                    {o.l}
                  </option>
                ))}
              </select>
            </div>
            <div className="set-row" style={{ border: 0, padding: 0 }}>
              <button
                type="button"
                className={'switch' + (ui.showNa ? ' on' : '')}
                role="switch"
                aria-checked={ui.showNa}
                aria-label="Show tasks turned off by PIM answers"
                onClick={() => ui.setShowNa(!ui.showNa)}
              />
              <span>Show tasks turned off by answers</span>
            </div>
          </div>
          <div className="row hide-phone" style={{ gap: 6 }}>
            <St cls="ready">Ready</St>
            <St cls="wait">Waiting</St>
            <St cls="doing">In progress</St>
            <St cls="done">Done</St>
            <St cls="na">Not needed</St>
          </div>
        </div>
        <div className="stack-s">
          <div className="between" style={{ flexWrap: 'wrap', gap: 8 }}>
            <span className="flabel">{doneLbl}</span>
            <span className="muted">Red edge = critical path. Cards show start week and day, working days and, once SR-0 is set, the start date.</span>
          </div>
          <div className="pa-bar" role="img" aria-label={doneLbl}>
            <span style={{ width: donePct + '%' }} />
          </div>
        </div>
      </div>

      <div className="row m-tools">
        <div className="seg" role="group" aria-label="Task view">
          {(
            [
              ['list', 'Work board'],
              ['board', 'By week'],
              ['chart', 'Flow chart'],
            ] as const
          ).map(([v, l]) => (
            <button key={v} type="button" className={'seg-btn' + (ui.fv === v ? ' on' : '')} aria-pressed={ui.fv === v} onClick={() => ui.setFv(v)}>
              {l}
            </button>
          ))}
        </div>
      </div>

      <div className="pa-split">
        <div className="stack" style={{ minWidth: 0 }}>
          {ui.fv === 'list' && <WorkBoard {...props} />}
          {ui.fv === 'board' && <ByWeek {...props} />}
          {ui.fv === 'chart' && <FlowChart {...props} />}
        </div>
        <TaskDetails {...props} />
      </div>
    </>
  )
}

function Tags({ m, d }: { m: PreArcProps['m']; d: Item }) {
  const au = m.autoOf(d)
  const notes = m.notesOf(d.id).length
  return (
    <>
      {notes > 0 && <span className="muted">{plural(notes, 'note')}</span>}
      {au && !au.off && <span className={'pa-svc ' + au.cls}>Auto · {au.svc}</span>}
      {m.needsProof(d) && m.needed(d.id) && <St cls={m.hasProof(d.id) ? 'done' : 'na'}>{m.hasProof(d.id) ? 'Proof logged' : 'Needs proof'}</St>}
    </>
  )
}

/** Kanban of the needed tasks: Ready / In progress / Blocked / Complete. */
function WorkBoard({ m, ui }: PreArcProps) {
  if (!m.chkDone) {
    return (
      <section className="surface stack" aria-label="PIM checklist not finished">
        <h2 className="h2">Finish the PIM checklist first</h2>
        <p className="muted" style={{ margin: 0 }}>
          The work list appears once every PIM item is answered ({m.answered} of {m.chkTotal} PIM items answered). Until then you can still look at the tasks by week.
        </p>
        <div className="row">
          <button type="button" className="btn btn-primary" onClick={() => ui.setTab('chk')}>
            Go to the PIM checklist
          </button>
          <button type="button" className="btn btn-outline" onClick={() => ui.setFv('board')}>
            See tasks by week
          </button>
        </div>
      </section>
    )
  }
  const list = m.allTasks.filter((d) => m.needed(d.id) && matchOwner(m, ui.owner, d)).sort((a, b) => m.dueKey(a) - m.dueKey(b))
  const inGroup = (k: string) => list.filter((d) => m.status(d.id)[0] === k)
  const groups = [
    { cls: 'k-ready', label: 'Ready', sub: 'Everything it waits on is done · earliest due first', rows: inGroup('ready'), empty: 'Nothing is ready right now. Check the blocked list below.' },
    { cls: 'k-doing', label: 'In progress', sub: 'Started and not yet done · earliest due first', rows: inGroup('doing'), empty: 'Nothing in progress. Start a task from Ready.' },
    { cls: 'k-wait', label: 'Blocked', sub: 'Waiting on other tasks · earliest due first', rows: inGroup('wait'), empty: 'Nothing is blocked.' },
    { cls: 'k-done', label: 'Complete', sub: 'Most recently due first', rows: inGroup('done').sort((a, b) => m.dueKey(b) - m.dueKey(a)), empty: 'Nothing marked done yet.' },
  ]
  return (
    <div className="pa-kb" role="list" aria-label="Work list">
      {groups.map((g) => (
        <section key={g.cls} className={'pa-kcol ' + g.cls} role="listitem" aria-label={g.label}>
          <div className="pa-colh" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <b>{g.label}</b>
            <span className="cnt-chip">{g.rows.length}</span>
          </div>
          <span className="muted" style={{ padding: '0 4px 4px' }}>
            {g.sub}
          </span>
          {!g.rows.length && (
            <span className="muted" style={{ padding: '8px 4px' }}>
              {g.empty}
            </span>
          )}
          {g.rows.map((d) => {
            const [sc, sl] = m.status(d.id)
            const late = m.isLate(d)
            const cur = m.stat(d.id)
            return (
              <div key={d.id} className={['pa-kcard', ui.sel === d.id ? 'sel' : '', d.crit ? 'crit' : '', sc === 'done' ? 'done' : ''].filter(Boolean).join(' ')}>
                <button type="button" className="pa-rowt" onClick={() => ui.pick(d.id)} aria-pressed={ui.sel === d.id}>
                  <b>{d.id}</b>
                  <span className={'pa-due' + (late ? ' late' : '')}>{m.dueLbl(d) + (late ? ' · overdue' : '')}</span>
                  <span className="muted">{m.durLbl(d)}</span>
                  <Tags m={m} d={d} />
                  <OwnerChips owners={m.owners(d)} />
                  {sc === 'wait' && <span className="muted">Waiting on: {m.waitingOn(d).join(', ')}</span>}
                </button>
                <div className="pa-acts" style={{ justifyContent: 'space-between' }}>
                  <St cls={sc}>{sl}</St>
                  <span className="row" style={{ gap: 6 }}>
                    {sc === 'ready' && cur !== 'doing' && (
                      <button type="button" className="mini-btn" onClick={() => ui.setStatus(d.id, 'doing')}>
                        Start
                      </button>
                    )}
                    {!d.follow && (sc === 'ready' || sc === 'doing') && (
                      <button type="button" className="mini-btn" onClick={() => ui.setStatus(d.id, 'done')}>
                        Mark done
                      </button>
                    )}
                    {sc === 'done' && !d.follow && (
                      <button type="button" className="mini-btn" onClick={() => ui.setStatus(d.id, 'todo')}>
                        Reopen
                      </button>
                    )}
                  </span>
                </div>
              </div>
            )
          })}
        </section>
      ))}
    </div>
  )
}

/** Columns per SR week (earliest first), cards sorted by start. */
function ByWeek({ m, ui }: PreArcProps) {
  const visible = m.allTasks.filter((d) => (ui.showNa || m.needed(d.id)) && matchOwner(m, ui.owner, d))
  return (
    <div className="pa-board" role="list" aria-label="Tasks by week">
      {m.allWeeks.map((k) => {
        const list = visible.filter((d) => m.colKey(d) === k).sort((a, b) => m.startOf(b) - m.startOf(a))
        const { label, sub } = m.weekRange(k)
        return (
          <div key={k} className="pa-col" role="listitem">
            <div className="pa-colh">
              <b>{label}</b>
              <span className="muted">{sub}</span>
            </div>
            {list.map((d) => {
              const [sc, sl] = m.status(d.id)
              const cls = [d.crit && m.needed(d.id) ? 'crit' : '', sc === 'done' ? 'done' : '', sc === 'na' ? 'na' : '', relCls(ui, d.id)].filter(Boolean).join(' ')
              return (
                <button key={d.id} type="button" className={'pa-card ' + cls} aria-pressed={ui.sel === d.id} onClick={() => ui.pick(d.id)}>
                  <span className="t">{d.id}</span>
                  <span className="m">{m.when(d)}</span>
                  <Tags m={m} d={d} />
                  <OwnerChips owners={m.owners(d)} />
                  <St cls={sc}>{sl}</St>
                </button>
              )
            })}
            {!list.length && (
              <span className="muted" style={{ padding: 4 }}>
                Nothing here for this filter.
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}
