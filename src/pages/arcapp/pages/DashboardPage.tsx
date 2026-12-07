import { useState } from 'react'
import type { MouseEvent } from 'react'
import { Link, useNavigate, useOutletContext } from 'react-router-dom'
import type { ShellContext } from '../ShellContext'
import { useMilestonesWithProgress } from '../milestones'
import type { ComputedMilestone } from '../milestones'
import { isTodoMine, fmtDate, localIsoDate, scheduleStatusClass, todoDueDisplay, todoTagLabel, todoAssignmentLabel } from '../utils'
import type { ScheduleRow, Todo } from '../types'
import type { ItemType } from '../../../lib/api'
import KpiRow from '../components/KpiRow'
import { todoSummaryRoute } from '../components/OpenItemsTodoPanel'
import type { MyItemEntry } from '../components/OpenItemsTodoPanel'
import AssignPopover from '../components/AssignPopover'
import type { AssignResult } from '../components/AssignPopover'
import ModuleBand from '../../../arclab/ModuleBand'
import { Card, Icon, Ring, StatusBadge, EmptyState } from '../../../arclab/ui'
import type { Status } from '../../../arclab/ui'

/** Query param the To-Do page honours to open its "Add to-do" form straight away. */
const NEW_TODO_ROUTE = '/todo?new=1'

const PROMPT_LABELS: Record<ItemType, string> = {
  checklist: 'Checklists',
  issue: 'Issues',
  neta_submission: 'NETA submissions',
  neta_returned: 'NETA returned files',
}

const MILESTONE_BADGE: Record<ComputedMilestone['progress']['status'], Status> = {
  go: 'inProgress',
  caution: 'partial',
  hold: 'failure',
  complete: 'success',
}

const SCHEDULE_BADGE: Record<string, Status> = {
  muted: 'notStarted',
  complete: 'success',
  hold: 'failure',
  caution: 'partial',
  go: 'inProgress',
}

const PRIO_ORDER: Record<Todo['tag'], number> = { crit: 0, high: 1, norm: 2 }
const TODO_LIMIT = 6

function dayLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00`)
  if (isNaN(d.getTime())) return iso
  const txt = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  return iso === localIsoDate() ? `Today · ${txt}` : txt
}

const ROW_LINK_CSS = `.dash-row{all:unset;box-sizing:border-box;cursor:pointer;width:100%;color:var(--neutrals-lightmode-light-mode-Textprimary);border-top:1px solid var(--neutrals-lightmode-light-mode-Subtle);padding:10px 0;font-family:'Roboto',sans-serif}
.dash-row:hover{background:var(--as-sunk)}
.dash-row:focus-visible{outline:2px solid #4ebd4f;outline-offset:-2px}
.dash-act{display:grid;grid-template-columns:80px minmax(0,1fr) auto;gap:12px;align-items:center}
.dash-act.sel{background:var(--as-sunk);box-shadow:inset 3px 0 0 #4ebd4f}
.dash-deliv{display:flex;align-items:center;gap:14px;text-decoration:none}
.dash-check{all:unset;box-sizing:border-box;cursor:pointer;width:28px;height:28px;margin:-3px;display:inline-flex;align-items:center;justify-content:center;flex:none;border-radius:8px}
.dash-check > i{width:20px;height:20px;border-radius:5px;border:1.5px solid var(--neutrals-lightmode-light-mode-Borderstrong);display:block}
.dash-check:hover > i{border-color:#4ebd4f}
.dash-check:focus-visible{outline:2px solid #4ebd4f}
@media (max-width:1100px){.dash-check{width:44px;height:44px;margin:-10px -6px}}
@media (max-width:640px){.dash-act{grid-template-columns:64px minmax(0,1fr)}.dash-act > :last-child{grid-column:2}}`

/** The landing page: summary tiles, "Your To-Dos", the day's Activities and Deliverable rings. */
export default function DashboardPage() {
  const ctx = useOutletContext<ShellContext>()
  const navigate = useNavigate()

  // The same live, criteria-driven progress the Deliverables page computes, with the same
  // configured thresholds and status styles, so the two never disagree.
  const { computed: milestoneRows, loading: milestonesLoading, error: milestonesError } = useMilestonesWithProgress(
    { neta: ctx.netaTrackerEnabled, jointPack: ctx.jointPackEnabled },
    { complete: ctx.milestoneCompleteThreshold, go: ctx.milestoneGoThreshold, caution: ctx.milestoneCautionThreshold },
    ctx.milestoneStatusStyles,
  )

  // Mine + my teams' once someone's signed in; every task otherwise.
  const myTodos = ctx.currentUserEmail ? ctx.todos.filter((t) => isTodoMine(t, ctx.currentUserEmail, ctx.teams)) : ctx.todos
  const openTodos = myTodos
    .filter((t) => !t.done)
    .sort((a, b) => {
      const da = a.dueDate ?? '9999-12-31'
      const db = b.dueDate ?? '9999-12-31'
      return da === db ? PRIO_ORDER[a.tag] - PRIO_ORDER[b.tag] : da.localeCompare(db)
    })
  const shownTodos = openTodos.slice(0, TODO_LIMIT)

  // Checklist/Issue/NETA review prompts (Settings default assignee = you) and items assigned to you
  // individually — the same shared data the To-Do page's "My Tasks" uses (ctx.openItems).
  const { myItems, mySummaries, onAssign } = ctx.openItems
  const extraOpen = myItems.length + mySummaries.length

  return (
    <>
      <style>{ROW_LINK_CSS}</style>
      <ModuleBand
        id="dashboard"
        actions={
          <Link className="btn btn-primary" to={NEW_TODO_ROUTE}>
            <Icon name="plus" size={16} />
            Add to-do
          </Link>
        }
      />

      <KpiRow milestones={milestoneRows} todos={myTodos} extraOpenCount={extraOpen} scheduleRows={ctx.rows} />

      <div className="as-split-w">
        <div className="stack">
          <Card style={{ display: 'block' }}>
            <div className="stack" style={{ padding: 4 }}>
              <div className="between">
                <h2 className="h2">Your To-Dos</h2>
                <Link className="link-btn" to="/todo">
                  Open To-Do
                </Link>
              </div>

              {mySummaries.length > 0 && (
                <div className="as-grid3">
                  {mySummaries.map((p) => (
                    <Link key={p.itemType} className="prompt-card" to={todoSummaryRoute(p.itemType)} title={p.title}>
                      <span style={{ color: 'var(--lp-ink)' }}>
                        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M8 5h9M8 10h9M8 15h9" />
                          <path d="m3 5 1 1 2-2M3 10l1 1 2-2M3 15l1 1 2-2" />
                        </svg>
                      </span>
                      <span className="stack-s" style={{ gap: 0 }}>
                        <b style={{ fontWeight: 600, fontSize: 14 }}>{PROMPT_LABELS[p.itemType]}</b>
                        <span className="muted">needs review</span>
                      </span>
                      <span className="n">{p.count.toLocaleString()}</span>
                    </Link>
                  ))}
                </div>
              )}

              <div className="stack-s" style={{ gap: 0 }}>
                {ctx.tasksLoading && myTodos.length === 0 ? (
                  <EmptyState>Loading your To-Dos…</EmptyState>
                ) : ctx.tasksError ? (
                  <EmptyState tone="error">Couldn’t load To-Dos ({ctx.tasksError}).</EmptyState>
                ) : shownTodos.length === 0 && myItems.length === 0 ? (
                  <EmptyState>Nothing open. Nice work.</EmptyState>
                ) : null}
                {shownTodos.map((t) => (
                  <TodoRow key={t.id} todo={t} teams={ctx.teams} onToggle={() => ctx.onToggleTodo(t.id)} onOpen={() => navigate('/todo')} />
                ))}
                {myItems.map((entry) => (
                  <AssignedItemRow key={`${entry.itemType}:${entry.item.id}`} entry={entry} teams={ctx.teams} onAssign={onAssign} />
                ))}
                {openTodos.length > TODO_LIMIT && (
                  <div style={{ paddingTop: 10, borderTop: '1px solid var(--neutrals-lightmode-light-mode-Subtle)' }}>
                    <Link className="link-btn" to="/todo">
                      {openTodos.length - TODO_LIMIT} more on the To-Do page
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </Card>

          <Card style={{ display: 'block' }}>
            <div className="stack" style={{ padding: 4 }}>
              <div className="between">
                <h2 className="h2">
                  <Link to="/schedule" style={{ color: 'inherit', textDecoration: 'none' }}>
                    Activities
                  </Link>
                </h2>
                <div className="row">
                  {ctx.selectedDate !== localIsoDate() && (
                    <button type="button" className="btn btn-outline" style={{ minHeight: 36 }} onClick={ctx.onToday}>
                      Today
                    </button>
                  )}
                  <button type="button" className="icon-btn" aria-label="Previous day" onClick={ctx.onPrevDay}>
                    <Icon name="chevronLeft" />
                  </button>
                  <span style={{ fontWeight: 600, fontSize: 14, minWidth: 120, textAlign: 'center' }}>{dayLabel(ctx.selectedDate)}</span>
                  <button type="button" className="icon-btn" aria-label="Next day" onClick={ctx.onNextDay}>
                    <Icon name="chevronRight" />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Refresh activities"
                    title={ctx.lastSync ? `Last synced ${ctx.lastSync}` : 'Refresh'}
                    disabled={ctx.refreshing}
                    onClick={ctx.onRefresh}
                  >
                    <Icon name="refresh" />
                  </button>
                </div>
              </div>
              <div className="stack-s" style={{ gap: 0 }}>
                {ctx.scheduleState === 'loading' ? (
                  <EmptyState>Loading activities…</EmptyState>
                ) : ctx.scheduleState === 'error' ? (
                  <EmptyState tone="error">
                    Couldn’t load activities ({ctx.scheduleError}).{' '}
                    <button type="button" className="link-btn" onClick={ctx.onScheduleRetry}>
                      Retry
                    </button>
                  </EmptyState>
                ) : ctx.rows.length === 0 ? (
                  <EmptyState>Nothing scheduled for this day.</EmptyState>
                ) : (
                  ctx.rows.map((r) => <ActivityRow key={r.id} row={r} selected={ctx.selectedRowId === r.id} answered={ctx.answeredIds.has(r.id)} onOpen={() => ctx.onRowClick(r)} />)
                )}
              </div>
            </div>
          </Card>
        </div>

        <Card style={{ display: 'block' }}>
          <div className="stack" style={{ padding: 4, gap: 0 }}>
            <div className="between" style={{ marginBottom: 16 }}>
              <h2 className="h2">Deliverables</h2>
              <Link className="link-btn" to="/milestones">
                All deliverables
              </Link>
            </div>
            {milestonesLoading ? (
              <EmptyState>Loading deliverables…</EmptyState>
            ) : milestonesError ? (
              <EmptyState tone="error">Couldn’t load deliverables ({milestonesError}).</EmptyState>
            ) : milestoneRows.length === 0 ? (
              <EmptyState>No deliverables yet.</EmptyState>
            ) : (
              milestoneRows.map((m) => (
                <Link key={m.id} to="/milestones" className="dash-row dash-deliv">
                  <Ring pct={m.progress.pct} size={64} stroke={7} />
                  <span className="stack-s" style={{ gap: 4, minWidth: 0 }}>
                    <b style={{ fontWeight: 600, fontSize: 14 }}>{m.name}</b>
                    <span className="row" style={{ gap: 8 }}>
                      <StatusBadge status={MILESTONE_BADGE[m.progress.status]} label={m.progress.label} size="compact" />
                      <span className="muted">{m.dueDate ? `Due ${fmtDate(m.dueDate)}` : 'No due date'}</span>
                    </span>
                  </span>
                </Link>
              ))
            )}
          </div>
        </Card>
      </div>
    </>
  )

}

function TodoRow({ todo, teams, onToggle, onOpen }: { todo: Todo; teams: ShellContext['teams']; onToggle: () => void; onOpen: () => void }) {
  const due = todoDueDisplay(todo)
  const assignee = todoAssignmentLabel(todo, teams)
  return (
    <div className="between" style={{ padding: '10px 0', borderTop: '1px solid var(--neutrals-lightmode-light-mode-Subtle)', flexWrap: 'nowrap' }}>
      <div className="row" style={{ minWidth: 0, flex: '1 1 320px' }}>
        <button type="button" className="dash-check" role="checkbox" aria-checked={false} aria-label={`Mark "${todo.text}" done`} onClick={onToggle}>
          <i aria-hidden="true" />
        </button>
        <span className={`prio ${todo.tag}`}>{todoTagLabel(todo.tag)}</span>
        {todo.sys && <span className="tag">{todo.sys}</span>}
        <button type="button" className="link-btn" style={{ fontWeight: 430, color: 'var(--neutrals-lightmode-light-mode-Textprimary)', minWidth: 0, overflowWrap: 'anywhere' }} onClick={onOpen}>
          {todo.text}
        </button>
        {assignee && <span className="muted">· {assignee}</span>}
      </div>
      <span className="muted" style={{ whiteSpace: 'nowrap', color: due.today ? '#d64545' : undefined }}>
        {due.text}
      </span>
    </div>
  )
}

function ActivityRow({ row, selected, answered, onOpen }: { row: ScheduleRow; selected: boolean; answered: boolean; onOpen: () => void }) {
  const cls = scheduleStatusClass(row.status)
  return (
    <button type="button" className={'dash-row dash-act' + (selected ? ' sel' : '')} onClick={onOpen}>
      <span className="mono">{row.time || '—'}</span>
      <span className="stack-s" style={{ gap: 0, minWidth: 0 }}>
        <b style={{ fontWeight: 600, fontSize: 14 }}>
          {row.activity}
          {row.asset ? ` · ${row.asset}` : ''}
        </b>
        <span className="muted">
          {[row.place, row.trade].filter(Boolean).join(' · ')}
          {row.loto ? ' · LOTO' : ''}
          {answered ? ' · Notes recorded' : ''}
        </span>
      </span>
      <StatusBadge status={SCHEDULE_BADGE[cls] ?? 'notStarted'} label={row.status || 'Not started'} size="compact" />
    </button>
  )
}

/** A Checklist/Issue/NETA item assigned to you individually, with inline reassign. */
function AssignedItemRow({
  entry,
  teams,
  onAssign,
}: {
  entry: MyItemEntry
  teams: ShellContext['teams']
  onAssign: ShellContext['openItems']['onAssign']
}) {
  const [pop, setPop] = useState<{ top: number; left: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const a = entry.assignment

  function open(e: MouseEvent<HTMLButtonElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    let left = rect.left
    if (left + 260 > window.innerWidth) left = window.innerWidth - 270
    setPop({ top: rect.bottom + 6, left })
  }

  async function apply(result: AssignResult) {
    setBusy(true)
    try {
      await onAssign([{ itemType: entry.itemType, itemId: entry.item.id }], result)
      setPop(null)
    } catch (err) {
      window.alert('Failed to reassign: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="between" style={{ padding: '10px 0', borderTop: '1px solid var(--neutrals-lightmode-light-mode-Subtle)', flexWrap: 'nowrap' }}>
      <div className="row" style={{ minWidth: 0, flex: '1 1 320px' }}>
        <span className="tag">{entry.typeLabel}</span>
        {entry.item.link ? (
          <a href={entry.item.link} target="_blank" rel="noreferrer" style={{ fontSize: 14, overflowWrap: 'anywhere' }}>
            {entry.item.title}
          </a>
        ) : (
          <span style={{ fontSize: 14 }}>{entry.item.title}</span>
        )}
        {entry.item.subtitle && <span className="muted">{entry.item.subtitle}</span>}
      </div>
      <button type="button" className="btn btn-outline" style={{ minHeight: 32, padding: '0 10px', fontSize: 13 }} disabled={busy} onClick={open}>
        {todoAssignmentLabel(a, teams) || 'Reassign'}
      </button>
      {pop && (
        <AssignPopover
          top={pop.top}
          left={pop.left}
          teams={teams}
          itemCount={1}
          initial={{ teamId: a.assignedTeamId, email: a.assignedEmail, name: a.assignedName }}
          onApply={(r) => void apply(r)}
          onClose={() => setPop(null)}
        />
      )}
    </div>
  )
}
