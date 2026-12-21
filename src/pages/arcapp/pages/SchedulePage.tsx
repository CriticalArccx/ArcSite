import { useCallback, useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import type { ShellContext } from '../ShellContext'
import type { ScheduleRow } from '../types'
import { ConnPill, DayNav, syncNote } from '../components/SchedulePanel'
import ScheduleTable, { activityStatus, scheduleFilter } from '../components/ScheduleTable'
import { GBoard, GCard, ViewSeg, useStoredView, useWide } from '../components/WorkViews'
import type { GItem } from '../components/WorkViews'
import { setActivityPaneSlot } from '../components/activityPane'
import ModuleBand from '../../../arclab/ModuleBand'
import { Card, EmptyState, Icon, Notice } from '../../../arclab/ui'
import type { Status } from '../../../arclab/ui'
import { CURRENT_PROJECT } from '../../../lib/project'
import { fmtDate } from '../utils'

const SOURCE_LABEL = `${CURRENT_PROJECT}BackEndData`

const GROUPS: Array<[Status, string, Status]> = [
  ['notStarted', 'Not started', 'notStarted'],
  ['inProgress', 'In progress', 'inProgress'],
  ['partial', 'Caution', 'partial'],
  ['success', 'Passed', 'success'],
  ['failure', 'Failed', 'failure'],
]

/**
 * Activities: the day's commissioning schedule from LaunchPad, as a list, cards or a status board,
 * with the selected activity's details and on-site workflow in the right-hand pane (rendered by
 * ActivityDrawer, which AppShell owns, through the pane slot registered here).
 */
export default function SchedulePage() {
  const ctx = useOutletContext<ShellContext>()
  const [filter, setFilter] = useState('')
  const [view, setView] = useStoredView('activities', 'list')
  const wide = useWide()

  const paneRef = useCallback((el: HTMLElement | null) => setActivityPaneSlot(el), [])
  useEffect(() => () => setActivityPaneSlot(null), [])

  const rows = scheduleFilter(ctx.rows, filter)
  const isSel = (r: ScheduleRow) => String(r.id) === String(ctx.selectedRowId)
  const items: GItem[] = rows.map((r) => {
    const s = activityStatus(r.status)
    const result = r.result && r.result !== '—' ? r.result : ''
    return {
      id: String(r.id),
      g: s,
      ref: r.asset,
      s,
      l: r.status || 'Not started',
      title: (
        <>
          {ctx.answeredIds.has(r.id) && <span className="ws-dot" title="Notes recorded" />}
          {r.activity || 'Activity'}
        </>
      ),
      sub: [r.time && r.time !== '—' ? r.time : '', r.place].filter(Boolean).join(' · '),
      meta: [r.trade, `LOTO ${r.loto ? 'Yes' : 'No'}`, result].filter(Boolean).join(' · '),
      selected: isSel(r),
      onPick: () => ctx.onRowClick(r),
    }
  })

  const ready = ctx.scheduleState === 'ready'

  return (
    <>
      <ModuleBand
        id="activities"
        actions={
          <>
            <DayNav selectedDate={ctx.selectedDate} onPrevDay={ctx.onPrevDay} onNextDay={ctx.onNextDay} onToday={ctx.onToday} onPickDate={ctx.onPickDate} />
            <button
              type="button"
              className={'icon-btn' + (ctx.refreshing ? ' ws-spin' : '')}
              title="Refresh from LaunchPad"
              aria-label="Refresh activities"
              onClick={ctx.onRefresh}
            >
              <Icon name="refresh" />
            </button>
          </>
        }
      />

      <div className="as-split">
        <div className="stack">
          <div className="between m-tools">
            <div className="row">
              <ViewSeg value={view} onChange={setView} />
              <input
                className="input"
                type="search"
                aria-label="Filter activities"
                placeholder="Filter by place, activity, asset, status…"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                style={{ width: 280, maxWidth: '100%' }}
              />
            </div>
            <div className="row">
              <ConnPill state={ctx.scheduleState} />
              <span className="muted">
                {ready ? `${ctx.rows.length} activit${ctx.rows.length === 1 ? 'y' : 'ies'} · ` : ''}
                {syncNote(ctx.scheduleState, SOURCE_LABEL, ctx.lastSync)}
              </span>
            </div>
          </div>

          {view === 'list' ? (
            <ScheduleTable
              state={ctx.scheduleState}
              rows={ctx.rows}
              errorMsg={ctx.scheduleError}
              filter={filter}
              selectedDate={ctx.selectedDate}
              selectedRowId={ctx.selectedRowId}
              answeredIds={ctx.answeredIds}
              onRowClick={ctx.onRowClick}
              onRetry={ctx.onScheduleRetry}
            />
          ) : ctx.scheduleState === 'loading' ? (
            <div className="surface">
              <EmptyState>Loading the day’s activities…</EmptyState>
            </div>
          ) : ctx.scheduleState === 'error' ? (
            <Notice warn>
              Couldn’t reach LaunchPad ({ctx.scheduleError}).{' '}
              <button type="button" className="rowbtn" onClick={ctx.onScheduleRetry}>
                Retry
              </button>
            </Notice>
          ) : rows.length === 0 ? (
            <div className="surface">
              <EmptyState>{ctx.rows.length ? 'No activities match the filter.' : `No scheduled activities on ${fmtDate(ctx.selectedDate)}.`}</EmptyState>
            </div>
          ) : view === 'board' ? (
            <GBoard items={items} groups={GROUPS} hideEmpty={['partial']} />
          ) : (
            <div className="as-grid2">
              {items.map((it) => (
                <GCard key={it.id} it={it} />
              ))}
            </div>
          )}
        </div>

        {wide && (
          <aside className="drawer-pane">
            <div ref={paneRef} />
            {ctx.selectedRowId == null && (
              <Card>
                <EmptyState>Open an activity to record its result and work through its on-site workflow.</EmptyState>
              </Card>
            )}
          </aside>
        )}
      </div>
    </>
  )
}
