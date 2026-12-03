import { PIM, WHO, fmtDay } from './core'
import type { Item } from './core'
import { St } from './shared'
import type { PreArcProps } from './shared'

const DAY = 864e5

type Milestone = { name: string; pim?: boolean; kick?: boolean; sr0?: boolean; ids?: string[]; prefix?: string }
const MS: Milestone[] = [
  { name: 'PIM held', pim: true },
  { name: 'QCx Site Kickoff', kick: true },
  { name: 'Asset list final', ids: ['External Asset List Corrections', 'Asset List Review'] },
  { name: 'Tamper Seal SOP published', ids: ['Tamper Seal SOP Publish'] },
  { name: 'LaunchPad set up', ids: ['LaunchPad setup'] },
  { name: 'Checklist/test instances created', prefix: 'CHK/TST Instance Creation' },
  { name: 'ArcSite training complete', ids: ['ArcSite training for all CriticalArc personnel'] },
  { name: 'Personnel fully on site (SR-0)', sr0: true },
]

/** "Dashboard" tab: progress, on-time status, up next, blocked, milestones, progress by group. */
export default function DashboardView({ m, ui }: PreArcProps) {
  const { today, base } = m
  const tasks = m.neededTasks
  const isDone = (d: Item) => m.status(d.id)[0] === 'done'
  let onT = 0
  let risk = 0
  let over = 0
  let doneOk = 0
  const lateRows: Item[] = []
  tasks.forEach((d) => {
    const dd = m.dueDate(d)
    const sc = m.status(d.id)[0]
    if (sc === 'done') return void doneOk++
    if (!dd) return void onT++
    if (dd < today) {
      over++
      lateRows.push(d)
    } else if ((dd.getTime() - today.getTime()) / DAY <= 3 && sc !== 'doing') risk++
    else onT++
  })
  const readyList = tasks.filter((d) => ['ready', 'doing'].indexOf(m.status(d.id)[0]) >= 0).sort((a, b) => m.dueKey(a) - m.dueKey(b))
  const blockedList = tasks.filter((d) => m.status(d.id)[0] === 'wait').sort((a, b) => m.dueKey(a) - m.dueKey(b))
  const pct = Math.round((100 * m.doneN) / Math.max(1, m.needN))

  const weeks = m.allWeeks
    .map((k) => {
      const list = tasks.filter((d) => m.colKey(d) === k)
      if (!list.length) return null
      const dn = list.filter(isDone).length
      const lateN = list.filter((d) => m.isLate(d)).length
      const { label, sub } = m.weekRange(k)
      return {
        k,
        label,
        sub: k[0] === 'p' ? 'After arrival' : base ? sub : '',
        count: dn + '/' + list.length,
        pct: Math.round((100 * dn) / list.length),
        cls: dn === list.length ? 'done' : lateN ? 'na' : 'wait',
        tag: dn === list.length ? 'Done' : lateN ? lateN + ' overdue' : 'Open',
      }
    })
    .filter(<T,>(x: T | null): x is T => !!x)

  const miles = MS.map((ms) => {
    if (ms.pim) {
      const dd = m.shift(m.pimBy)
      const ok = m.chkDone
      return { name: ms.name, when: 'By SR-' + m.wk(m.pimBy) + (dd ? ' · ' + fmtDay(dd) : ''), cls: ok ? 'done' : dd && dd < today ? 'late' : '', stCls: ok ? 'done' : 'wait', stLbl: ok ? 'Checklist done' : m.answered + '/' + m.chkTotal + ' answered' }
    }
    if (ms.kick) {
      const kd = m.state.kick ? new Date(m.state.kick + 'T12:00:00') : null
      return { name: ms.name, when: kd ? fmtDay(kd) : 'Date not set', cls: kd && kd < today ? 'done' : kd ? 'soon' : '', stCls: kd ? (kd < today ? 'done' : 'ready') : 'wait', stLbl: kd ? (kd < today ? 'Held' : 'Scheduled') : 'Set at PIM' }
    }
    if (ms.sr0) {
      return {
        name: ms.name,
        when: base ? fmtDay(base) : 'Date not set',
        cls: base && base < today ? 'done' : base ? 'soon' : '',
        stCls: base ? 'ready' : 'wait',
        stLbl: base ? Math.max(0, Math.round((base.getTime() - today.getTime()) / DAY)) + ' days away' : 'Set at PIM',
      }
    }
    const list = tasks.filter((d) => (ms.prefix ? d.id.indexOf(ms.prefix) === 0 : (ms.ids || []).indexOf(d.id) >= 0))
    if (!list.length) return null
    const last = list.reduce((a, d) => (m.lastDay(d) < m.lastDay(a) ? d : a), list[0])
    const dd = m.dueDate(last)
    const ok = list.every(isDone)
    const late = !ok && !!dd && dd < today
    const soon = !ok && !!dd && !late && (dd.getTime() - today.getTime()) / DAY <= 5
    return {
      name: ms.name,
      when: m.dueLbl(last) + (list.length > 1 ? ' · ' + list.filter(isDone).length + '/' + list.length + ' done' : ''),
      cls: ok ? 'done' : late ? 'late' : soon ? 'soon' : '',
      stCls: ok ? 'done' : late ? 'na' : 'wait',
      stLbl: ok ? 'Done' : late ? 'Overdue' : soon ? 'Due soon' : 'Upcoming',
    }
  }).filter(<T,>(x: T | null): x is T => !!x)

  const groups = Object.keys(WHO)
    .filter((w) => w !== PIM)
    .map((w) => {
      const list = tasks.filter((d) => d.who.indexOf(w) >= 0)
      if (!list.length) return null
      const dn = list.filter(isDone).length
      const ppl = m.pplT(w).map((p) => p.name)
      return { w, l: WHO[w][0] + (ppl.length ? ' · ' + ppl.join(', ') : ''), c: WHO[w][1], pct: Math.round((100 * dn) / list.length), count: dn + '/' + list.length }
    })
    .filter(<T,>(x: T | null): x is T => !!x)

  const short = (d: Item, extra?: 'wait') => {
    const [sc, sl] = m.status(d.id)
    const late = m.isLate(d)
    const due = m.dueLbl(d).replace('Due ', '')
    if (extra === 'wait')
      return (
        <button key={d.id} type="button" className="pa-dep" style={{ alignItems: 'flex-start' }} onClick={() => ui.openTask(d.id)}>
          <St cls="wait">{sl}</St>
          <span className="stack-s" style={{ gap: 0, flex: '1 1 auto' }}>
            <span>{d.id}</span>
            <span className="muted">Waiting on: {m.waitingOn(d).join(', ')}</span>
          </span>
          <span className={'pa-due' + (late ? ' late' : '')}>{due}</span>
        </button>
      )
    return (
      <button key={d.id} type="button" className="pa-dep" onClick={() => ui.openTask(d.id)}>
        <St cls={sc}>{sl}</St>
        <span style={{ flex: '1 1 auto' }}>{d.id}</span>
        <span className={'pa-due' + (late ? ' late' : '')}>{due}</span>
      </button>
    )
  }

  return (
    <>
      {!base && (
        <div className="surface" style={{ padding: '12px 16px' }}>
          <span className="muted">Set the SR-0 date on the PIM checklist to track real dates and on-time status. Until then, timing is shown in SR weeks.</span>
        </div>
      )}
      <div className="pa-kpis">
        <div className="surface pa-kpi">
          <span className="flabel">Pre-arc progress</span>
          <span className="n">{pct}%</span>
          <div className="pa-bar">
            <span style={{ width: pct + '%' }} />
          </div>
          <span className="muted">{m.doneN + ' of ' + m.needN + ' tasks done'}</span>
        </div>
        <div className="surface pa-kpi">
          <span className="flabel">On time</span>
          <span className={'n ' + (base ? (over ? 'bad' : 'good') : '')}>{base ? (over ? over + ' overdue' : 'On track') : '—'}</span>
          <span className="muted">{base ? doneOk + ' done · ' + onT + ' on track · ' + risk + ' due within 3 days' : 'Set SR-0 to track dates'}</span>
        </div>
        <div className="surface pa-kpi">
          <span className="flabel">Up next</span>
          <span className="n">{readyList.length}</span>
          <span className="muted">{readyList.length ? 'Next due: ' + readyList[0].id : 'Nothing ready yet'}</span>
        </div>
        <div className="surface pa-kpi">
          <span className="flabel">Blocked</span>
          <span className="n">{blockedList.length}</span>
          <span className="muted">{blockedList.length ? 'Waiting on earlier work or PIM answers' : 'Nothing blocked'}</span>
        </div>
      </div>
      <div className="pa-split">
        <div className="stack">
          <section className="surface stack" aria-labelledby="pa-d-wk">
            <div className="between" style={{ flexWrap: 'wrap', gap: 8 }}>
              <h2 id="pa-d-wk" className="h2">
                Progress by week
              </h2>
              <span className="muted">Done of needed tasks, by start week</span>
            </div>
            {weeks.map((w) => (
              <div key={w.k} className="pa-wk">
                <span className="pa-wkl">
                  <b>{w.label}</b>
                  <span className="muted">{w.sub}</span>
                </span>
                <div className="pa-bar" role="img" aria-label={w.label + ': ' + w.count}>
                  <span style={{ width: w.pct + '%' }} />
                </div>
                <span className="mono">{w.count}</span>
                <St cls={w.cls}>{w.tag}</St>
              </div>
            ))}
          </section>
          <section className="surface stack" aria-labelledby="pa-d-next">
            <div className="between">
              <h2 id="pa-d-next" className="h2">
                Up next
              </h2>
              <button
                type="button"
                className="mini-btn"
                onClick={() => {
                  ui.setTab('flow')
                  ui.setFv('list')
                }}
              >
                Open work board
              </button>
            </div>
            {!readyList.length && <span className="muted">Nothing is ready yet.</span>}
            {readyList.slice(0, 6).map((d) => short(d))}
          </section>
          <section className="surface stack" aria-labelledby="pa-d-blk">
            <h2 id="pa-d-blk" className="h2">
              Blocked
            </h2>
            {!blockedList.length && <span className="muted">Nothing is blocked.</span>}
            {blockedList.slice(0, 6).map((d) => short(d, 'wait'))}
          </section>
        </div>
        <div className="stack">
          <section className="surface stack" aria-labelledby="pa-d-ms">
            <h2 id="pa-d-ms" className="h2">
              Milestones
            </h2>
            {miles.map((ms) => (
              <div key={ms.name} className="pa-ms">
                <span className={'pa-msdot ' + ms.cls} aria-hidden="true" />
                <span className="stack-s" style={{ gap: 0, flex: '1 1 auto' }}>
                  <b style={{ fontWeight: 600 }}>{ms.name}</b>
                  <span className="muted">{ms.when}</span>
                </span>
                <St cls={ms.stCls}>{ms.stLbl}</St>
              </div>
            ))}
          </section>
          <section className="surface stack" aria-labelledby="pa-d-late">
            <div className="between" style={{ flexWrap: 'wrap', gap: 8 }}>
              <h2 id="pa-d-late" className="h2">
                On-time status
              </h2>
              <span className="muted">{base ? 'Due dates count back from SR-0' : 'Needs the SR-0 date'}</span>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <St cls="done">{doneOk} done</St>
              <St cls="ready">{onT} on track</St>
              <St cls="doing">{risk} at risk</St>
              <St cls="na late">{over} overdue</St>
            </div>
            {lateRows
              .sort((a, b) => m.dueKey(a) - m.dueKey(b))
              .slice(0, 6)
              .map((d) => short(d))}
          </section>
          <section className="surface stack" aria-labelledby="pa-d-grp">
            <h2 id="pa-d-grp" className="h2">
              Progress by group
            </h2>
            {groups.map((g) => (
              <div key={g.w} className="pa-wk">
                <span className="pa-own">
                  <i style={{ background: g.c }} />
                  {g.l}
                </span>
                <div className="pa-bar">
                  <span style={{ width: g.pct + '%', background: g.c }} />
                </div>
                <span className="mono">{g.count}</span>
              </div>
            ))}
          </section>
        </div>
      </div>
    </>
  )
}
