import type { ScheduleRow, ScheduleState } from '../types'
import { fmtDate } from '../utils'
import { StatusBadge } from '../../../arclab/ui'
import type { Status } from '../../../arclab/ui'
import './workViews.css'

/**
 * LaunchPad's free-text activity status → the design system's StatusBadge status (and the
 * Activities board column it sits in).
 */
export function activityStatus(text: string): Status {
  const t = (text || '').trim().toLowerCase()
  if (!t || t === 'na' || t === 'n/a' || t === '—') return 'notStarted'
  if (/(fail|hold|issue|cancel|reject)/.test(t)) return 'failure'
  if (/(complete|pass|done|closed|finished)/.test(t)) return 'success'
  if (/(caution|risk|delay|defer|partial|resched)/.test(t)) return 'partial'
  if (/(progress|ongoing|started|active|underway|on ?site|go\b)/.test(t) && !/not started/.test(t)) return 'inProgress'
  return 'notStarted'
}

export function scheduleFilter(rows: ScheduleRow[], filter: string): ScheduleRow[] {
  const f = filter.trim().toLowerCase()
  if (!f) return rows
  return rows.filter((r) => (r.time + ' ' + r.place + ' ' + r.activity + ' ' + r.asset + ' ' + r.trade + ' ' + r.status + ' ' + r.result).toLowerCase().includes(f))
}

type ScheduleTableProps = {
  state: ScheduleState
  rows: ScheduleRow[]
  errorMsg: string
  filter: string
  selectedDate: string
  selectedRowId: string | number | null
  answeredIds: Set<string | number>
  onRowClick: (row: ScheduleRow) => void
  onRetry: () => void
}

/** The day's activities as the design's `.tbl` list (Time · Place · Activity · Asset · …). */
export default function ScheduleTable({ state, rows, errorMsg, filter, selectedDate, selectedRowId, answeredIds, onRowClick, onRetry }: ScheduleTableProps) {
  const filtered = scheduleFilter(rows, filter)
  return (
    <div className="tbl-wrap">
      <table className="tbl tbl--rows">
        <caption className="dd-sr">Activities for the day</caption>
        <thead>
          <tr>
            <th>Time</th>
            <th>Place</th>
            <th>Activity</th>
            <th>Asset</th>
            <th>Trade partners</th>
            <th>Status</th>
            <th>LOTO</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {state === 'loading' &&
            Array.from({ length: 5 }).map((_, i) => (
              <tr key={`sk-${i}`}>
                {Array.from({ length: 8 }).map((__, j) => (
                  <td key={j}>
                    <div className="skeleton-bar" style={{ width: '80%' }} />
                  </td>
                ))}
              </tr>
            ))}

          {state === 'error' && (
            <tr>
              <td colSpan={8} style={{ padding: 24, textAlign: 'center' }}>
                <span className="ws-err">Couldn’t reach LaunchPad ({errorMsg}).</span>{' '}
                <button type="button" className="rowbtn" onClick={onRetry}>
                  Retry
                </button>
              </td>
            </tr>
          )}

          {state === 'ready' && filtered.length === 0 && (
            <tr>
              <td colSpan={8} className="muted" style={{ padding: 24, textAlign: 'center' }}>
                {rows.length ? 'No activities match the filter.' : `No scheduled activities on ${fmtDate(selectedDate)}.`}
              </td>
            </tr>
          )}

          {state === 'ready' &&
            filtered.map((r) => {
              const sel = String(r.id) === String(selectedRowId)
              return (
                <tr key={r.id} data-id={r.id} className={'click' + (sel ? ' sel' : '')} onClick={() => onRowClick(r)}>
                  <td className="mono" data-ph="lead">{r.time}</td>
                  <td data-ph="line">{r.place}</td>
                  <td data-ph="title">
                    {answeredIds.has(r.id) && <span className="ws-dot" title="Notes recorded" aria-label="Notes recorded" />}
                    <button
                      type="button"
                      className="rowbtn"
                      aria-pressed={sel}
                      onClick={(e) => {
                        e.stopPropagation()
                        onRowClick(r)
                      }}
                    >
                      {r.activity || 'Activity'}
                    </button>
                  </td>
                  <td data-ph="line">{r.asset && <span className="tag">{r.asset}</span>}</td>
                  <td data-ph="line">{r.trade}</td>
                  <td data-ph={r.status ? 'end' : 'hide'}>{r.status ? <StatusBadge status={activityStatus(r.status)} label={r.status} size="compact" /> : <span className="muted">—</span>}</td>
                  <td data-ph={r.loto ? 'line' : 'hide'} data-ph-label="LOTO">{r.loto ? <b style={{ fontWeight: 600 }}>Yes</b> : <span className="muted">No</span>}</td>
                  <td data-ph={r.result && r.result !== '—' ? 'line' : 'hide'} data-ph-label="Result">{r.result && r.result !== '—' ? r.result : <span className="muted">—</span>}</td>
                </tr>
              )
            })}
        </tbody>
      </table>
    </div>
  )
}
