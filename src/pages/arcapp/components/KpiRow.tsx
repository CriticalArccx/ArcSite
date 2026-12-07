import type { ComputedMilestone } from '../milestones'
import type { ScheduleRow, Todo } from '../types'
import { localIsoDate, todoDueDisplay, fmtDate } from '../utils'
import { StatCard } from '../../../arclab/ui'

type Props = {
  milestones: ComputedMilestone[]
  /** Same `todos` + `extraOpenCount` the Dashboard's "Your To-Dos" card is given, so this tile's
   * count matches it exactly. */
  todos: Todo[]
  extraOpenCount: number
  /** The currently-loaded Activities rows (ctx.rows), for whatever day the Dashboard is showing. */
  scheduleRows: ScheduleRow[]
}

/** Whole days from today to an ISO due date — negative once it's past. */
function daysUntil(dueDateIso: string): number {
  const today = new Date(`${localIsoDate()}T00:00:00`)
  const due = new Date(`${dueDateIso}T00:00:00`)
  return Math.round((due.getTime() - today.getTime()) / 86400000)
}

/** The Dashboard's four summary tiles (ArcLab StatCards). */
export default function KpiRow({ milestones, todos, extraOpenCount, scheduleRows }: Props) {
  const goCount = milestones.filter((m) => m.progress.status === 'go').length
  const completeCount = milestones.filter((m) => m.progress.status === 'complete').length
  const attentionCount = milestones.filter((m) => m.progress.status === 'caution' || m.progress.status === 'hold').length
  const milestoneSub =
    milestones.length === 0
      ? 'No deliverables entered yet'
      : attentionCount > 0
        ? `${attentionCount} need${attentionCount === 1 ? 's' : ''} attention`
        : completeCount === milestones.length
          ? 'All complete'
          : 'All on track'

  const openTodos = todos.filter((t) => !t.done).length + extraOpenCount
  const dueToday = todos.filter((t) => !t.done && todoDueDisplay(t).today).length

  const disciplines = new Set(scheduleRows.map((r) => r.trade).filter(Boolean)).size

  const upcoming = milestones
    .filter((m) => m.progress.status !== 'complete' && m.dueDate)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0]
  const upcomingDays = upcoming ? daysUntil(upcoming.dueDate) : null

  let nextValue = '—'
  let nextUnit = ''
  if (upcoming && upcomingDays !== null) {
    if (upcomingDays > 0) {
      nextValue = String(upcomingDays)
      nextUnit = upcomingDays === 1 ? 'day' : 'days'
    } else if (upcomingDays === 0) {
      nextValue = 'Today'
    } else {
      nextValue = String(-upcomingDays)
      nextUnit = -upcomingDays === 1 ? 'day late' : 'days late'
    }
  }

  return (
    <div className="stats-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 16 }}>
      <StatCard
        label="Deliverables GO"
        value={milestones.length === 0 ? '—' : String(goCount)}
        unit={milestones.length === 0 ? undefined : `of ${milestones.length}`}
        source={milestoneSub}
      />
      <StatCard label="Open to-dos" value={String(openTodos)} source={dueToday > 0 ? `${dueToday} due today or overdue` : 'None due today'} />
      <StatCard
        label="Scheduled activities"
        value={String(scheduleRows.length)}
        source={disciplines > 0 ? `${disciplines} discipline${disciplines === 1 ? '' : 's'} active` : 'Nothing scheduled'}
      />
      <StatCard
        label="Next deliverable"
        value={nextValue}
        unit={nextUnit || undefined}
        source={upcoming ? `${upcoming.name} · ${fmtDate(upcoming.dueDate)}` : 'No upcoming deliverables'}
      />
    </div>
  )
}
