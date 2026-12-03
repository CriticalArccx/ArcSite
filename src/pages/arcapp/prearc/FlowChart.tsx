import { useMemo } from 'react'
import { ASSIGN_PIM, CLIENT_Q, EXT, LANES, TEXTQ, fmtDay } from './core'
import type { Item } from './core'
import { St, matchOwner } from './shared'
import type { PreArcProps } from './shared'

const LW = 160
const COLW = 228
const NW = 200
const NH = 60
const GAP = 10
const HEAD = 46
const PADY = 12

/** Lanes × SR weeks, one box per task, dependency edges (critical path in red, the selected
 * task's chain in black). */
export default function FlowChart({ m, ui }: PreArcProps) {
  const fc = useMemo(() => {
    const { ans } = m.state
    const ansLbl = (d: Item) => {
      const g = ASSIGN_PIM[d.id]
      if (g) return m.pimSatisfied(d) ? (g === EXT ? 'Optional' : 'Members named') : 'Name members on the checklist'
      if (TEXTQ[d.id]) return m.pimSatisfied(d) ? 'Answered' : 'Not answered'
      const a = ans[d.id]
      if (!d.decision) return m.needed(d.id) ? 'Covered at PIM' : 'Not used'
      return a === 'yes' ? 'Yes' : a === 'no' ? 'No' : a === 'later' ? 'Ask later' : 'Not answered'
    }
    const pimNodes = Object.values(m.byId).filter((d) => d.pim && (ui.showNa || m.needed(d.id)) && !(d.clientOpt && ans[CLIENT_Q] !== 'yes' && !ui.showNa))
    const taskNodes = m.allTasks.filter((d) => (ui.showNa || m.needed(d.id)) && matchOwner(m, ui.owner, d))
    const nodesAll = pimNodes.concat(taskNodes)
    const colKeyOf = (d: Item) => (d.pim ? 'pim' : m.colKey(d))
    const keys = ['pim'].concat(m.allWeeks).filter((k) => nodesAll.some((d) => colKeyOf(d) === k))
    const laneOrder = ['PIM follow-ups'].concat(LANES, ['Client Requirements']).filter((l, i, a) => a.indexOf(l) === i)
    const lanesUsed = laneOrder
      .filter((l) => nodesAll.some((d) => d.ws === l))
      .concat(Array.from(new Set(nodesAll.map((d) => d.ws))).filter((l) => laneOrder.indexOf(l) < 0))
    const pos: Record<string, { x: number; y: number }> = {}
    const lanes: Array<{ label: string; y: number; h: number; alt: boolean }> = []
    let y = HEAD
    lanesUsed.forEach((l, li) => {
      const per: Record<string, number> = {}
      let rows = 1
      nodesAll
        .filter((d) => d.ws === l)
        .sort((a, b) => (b.start || 0) - (a.start || 0))
        .forEach((d) => {
          const k = colKeyOf(d)
          const r = per[k] || 0
          per[k] = r + 1
          rows = Math.max(rows, r + 1)
          pos[d.id] = { x: LW + keys.indexOf(k) * COLW + (COLW - NW) / 2, y: y + PADY + r * (NH + GAP) }
        })
      const h = rows * (NH + GAP) - GAP + PADY * 2
      lanes.push({ label: l, y, h, alt: li % 2 === 1 })
      y += h
    })
    const W = LW + keys.length * COLW + 20
    const H = y + 10
    const cols = keys.map((k, i) => {
      if (k === 'pim') return { k, x: LW + i * COLW, label: 'PIM', sub: 'Decisions' }
      const w = +k.slice(1)
      const isPost = k[0] === 'p'
      return {
        k,
        x: LW + i * COLW,
        label: isPost ? 'SR+' + w : 'SR-' + w,
        sub: isPost ? 'After arrival' : m.base ? fmtDay(m.shift(w * 5)) + ' – ' + fmtDay(m.shift(w * 5 - 4)) : w === 1 ? 'Week before SR-0' : w + ' weeks out',
      }
    })
    const { sel, up, dn } = ui
    const seg = { p: [] as string[], c: [] as string[], h: [] as string[] }
    const arr = { p: [] as string[], c: [] as string[], h: [] as string[] }
    const inHl = (b: string, d: Item) => !!sel && (((up.has(b) || b === sel) && (up.has(d.id) || d.id === sel)) || (dn.has(d.id) && (dn.has(b) || b === sel)))
    nodesAll.forEach((d) =>
      d.blk.forEach((b) => {
        const A = pos[b]
        const B = pos[d.id]
        if (!A || !B) return
        const x1 = A.x + NW
        const y1 = A.y + NH / 2
        const x2 = B.x - 3
        const y2 = B.y + NH / 2
        const path = x2 > x1 + 8 ? `M${x1},${y1}H${B.x - (COLW - NW) / 2 + 4}V${y2}H${x2}` : `M${x1},${y1}h8V${B.y - 6}H${B.x - 10}V${y2}H${x2}`
        const tri = `M${x2 + 3},${y2}l-8,-4.5l0,9z`
        const k = inHl(b, d) ? 'h' : m.byId[b]?.crit && d.crit && m.needed(b) && m.needed(d.id) ? 'c' : 'p'
        seg[k].push(path)
        arr[k].push(tri)
      }),
    )
    const nodes = nodesAll.map((d) => {
      const P = pos[d.id]
      const [sc, sl] = m.status(d.id)
      const cls = [
        d.pim ? (m.needed(d.id) ? 's-pim' : 's-na') : 's-' + sc,
        d.crit && m.needed(d.id) && !d.pim ? 'crit' : '',
        sel === d.id ? 'sel' : '',
        sel && sel !== d.id && !up.has(d.id) && !dn.has(d.id) ? 'dim' : '',
      ]
        .filter(Boolean)
        .join(' ')
      const who0 = d.pim ? 'PIM · ' + ansLbl(d) : m.owners(d).map((o) => o.l).join(' + ') + ' · ' + sl
      const sub = (d.pim ? '' : (d.post ? 'SR+' : 'SR-' + m.wk(m.startOf(d))) + ' · ' + m.durOf(d) + 'd · ') + who0
      return { id: d.id, x: P.x, y: P.y, cls, sub }
    })
    // Today line: the SR week we're in now (only once SR-0 is set).
    let todayX: number | null = null
    if (m.base) {
      let k = 0
      const d = new Date(m.today)
      d.setHours(12, 0, 0, 0)
      while (d < m.base && k < 400) {
        d.setDate(d.getDate() + 1)
        if (d.getDay() !== 0 && d.getDay() !== 6) k++
      }
      const key = m.today >= m.base ? 'p0' : 'w' + Math.max(1, m.wk(k))
      const col = cols.find((c) => c.k === key)
      if (col) todayX = col.x + (COLW * ((m.today >= m.base ? 1 : m.dow(Math.max(1, k))) - 0.5)) / 5
    }
    const j = (a: string[]) => a.join(' ') || 'M0,0'
    return { W, H, lanes, cols, nodes, todayX, e: { p: j(seg.p), c: j(seg.c), h: j(seg.h) }, a: { p: j(arr.p), c: j(arr.c), h: j(arr.h) } }
  }, [m, ui])

  return (
    <>
      <div className="surface stack-s" style={{ padding: '12px 16px' }}>
        <span className="muted">
          Every task the PIM answers keep, by lane and SR week, with what it waits on. Colors show status; red edges and arrows are the critical path. Click a box for its details.
        </span>
        <div className="row" style={{ gap: 6 }}>
          <St cls="done">Done</St>
          <St cls="doing">In progress</St>
          <St cls="ready">Ready</St>
          <St cls="wait">Waiting</St>
          <St cls="na">Not needed</St>
          <St cls="pim">PIM answer</St>
        </div>
      </div>
      <div className="pa-fcwrap" role="region" aria-label="Flow chart" tabIndex={0}>
        <div className="pa-fc" style={{ width: fc.W, height: fc.H }}>
          {fc.lanes.map((ln) => (
            <div key={ln.label} className={'pa-fclane' + (ln.alt ? ' alt' : '')} style={{ top: ln.y, height: ln.h, width: fc.W }}>
              <span className="pa-fclab">{ln.label}</span>
            </div>
          ))}
          {fc.cols.map((cl) => (
            <div key={cl.k} className="pa-fccol" style={{ left: cl.x, width: COLW, height: fc.H }}>
              <b>{cl.label}</b>
              <span className="muted">{cl.sub}</span>
            </div>
          ))}
          {fc.todayX !== null && (
            <div className="pa-fctoday" style={{ left: fc.todayX, height: fc.H }} aria-hidden="true">
              <span>Today</span>
            </div>
          )}
          <svg className="pa-fcsvg" width={fc.W} height={fc.H} viewBox={`0 0 ${fc.W} ${fc.H}`} aria-hidden="true">
            <path className="e" d={fc.e.p} />
            <path className="ea" d={fc.a.p} />
            <path className="e crit" d={fc.e.c} />
            <path className="ea crit" d={fc.a.c} />
            <path className="e hl" d={fc.e.h} />
            <path className="ea hl" d={fc.a.h} />
          </svg>
          {fc.nodes.map((n) => (
            <button key={n.id} type="button" className={'pa-fcn ' + n.cls} style={{ left: n.x, top: n.y }} aria-pressed={ui.sel === n.id} onClick={() => ui.pick(n.id)} title={n.id}>
              <span className="t">{n.id}</span>
              <span className="m">{n.sub}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  )
}
