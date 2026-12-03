import { useRef } from 'react'
import type { ScheduleRow, ScheduleState } from '../types'
import { fmtDateLong, localIsoDate } from '../utils'
import ScheduleTable from './ScheduleTable'
import { Card, Icon } from '../../../arclab/ui'
import './workViews.css'

type SchedulePanelProps = {
  state: ScheduleState
  rows: ScheduleRow[]
  errorMsg: string
  selectedDate: string
  sourceLabel: string
  lastSync: string | null
  refreshing: boolean
  selectedRowId: string | number | null
  answeredIds: Set<string | number>
  onPrevDay: () => void
  onNextDay: () => void
  onToday: () => void
  onPickDate: (iso: string) => void
  onRefresh: () => void
  onExpand: () => void
  onRowClick: (row: ScheduleRow) => void
  onRetry: () => void
}

/** Live / Syncing / Offline pill for the LaunchPad connection. */
export function ConnPill({ state }: { state: ScheduleState }) {
  const label = state === 'loading' ? 'Syncing' : state === 'ready' ? 'Live' : 'Offline'
  return (
    <span className={'ws-conn ' + state} role="status">
      <i aria-hidden="true" /> {label}
    </span>
  )
}

export function syncNote(state: ScheduleState, sourceLabel: string, lastSync: string | null) {
  if (state === 'loading') return <>Source: <b>{sourceLabel}</b> · syncing…</>
  if (state === 'ready')
    return (
      <>
        Source: <b>{sourceLabel}</b> · last synced {lastSync}
      </>
    )
  return <>Source: <b>{sourceLabel}</b> · connection failed</>
}

/** Previous / date / next day navigation used on the Activities band and the Dashboard card. */
export function DayNav({
  selectedDate,
  onPrevDay,
  onNextDay,
  onToday,
  onPickDate,
}: Pick<SchedulePanelProps, 'selectedDate' | 'onPrevDay' | 'onNextDay' | 'onToday' | 'onPickDate'>) {
  const isToday = selectedDate === localIsoDate()
  const dateRef = useRef<HTMLInputElement>(null)
  return (
    <div className="row" style={{ flexWrap: 'nowrap' }}>
      <button type="button" className="icon-btn" aria-label="Previous day" title="Previous day" onClick={onPrevDay}>
        <Icon name="chevronLeft" />
      </button>
      <span style={{ position: 'relative', display: 'inline-flex' }}>
        <button
          type="button"
          className="seg-btn"
          style={{ fontWeight: 600, fontSize: 14, minWidth: 150, justifyContent: 'center', minHeight: 40, color: 'inherit' }}
          title="Pick a date"
          onClick={() => {
            const el = dateRef.current
            if (!el) return
            try {
              el.showPicker()
            } catch {
              el.focus()
            }
          }}
        >
          {fmtDateLong(selectedDate)}
        </button>
        <input
          ref={dateRef}
          type="date"
          aria-label="Pick a date"
          tabIndex={-1}
          value={selectedDate}
          onChange={(e) => e.target.value && onPickDate(e.target.value)}
          style={{ position: 'absolute', left: 0, bottom: 0, width: '100%', height: 1, opacity: 0, pointerEvents: 'none', border: 0, padding: 0 }}
        />
      </span>
      <button type="button" className="icon-btn" aria-label="Next day" title="Next day" onClick={onNextDay}>
        <Icon name="chevronRight" />
      </button>
      {!isToday && (
        <button type="button" className="mini-btn" onClick={onToday}>
          Today
        </button>
      )}
    </div>
  )
}

export default function SchedulePanel(props: SchedulePanelProps) {
  const { state, rows, sourceLabel, lastSync, refreshing, onRefresh, onExpand } = props
  return (
    <Card>
      <div className="stack" style={{ padding: 4 }}>
        <div className="between">
          <div className="row">
            <h2 className="h2">Activities</h2>
            <span className="cnt-chip">{state === 'ready' ? rows.length : '—'}</span>
            <ConnPill state={state} />
          </div>
          <div className="row">
            <DayNav {...props} />
            <button type="button" className={'icon-btn' + (refreshing ? ' ws-spin' : '')} title="Refresh" aria-label="Refresh activities" onClick={onRefresh}>
              <Icon name="refresh" />
            </button>
            <button type="button" className="icon-btn" title="Open Activities" aria-label="Open Activities" onClick={onExpand}>
              <Icon name="external" size={18} />
            </button>
          </div>
        </div>
        <span className="muted">{syncNote(state, sourceLabel, lastSync)}</span>
        <ScheduleTable
          state={props.state}
          rows={props.rows}
          errorMsg={props.errorMsg}
          filter=""
          selectedDate={props.selectedDate}
          selectedRowId={props.selectedRowId}
          answeredIds={props.answeredIds}
          onRowClick={props.onRowClick}
          onRetry={props.onRetry}
        />
      </div>
    </Card>
  )
}
