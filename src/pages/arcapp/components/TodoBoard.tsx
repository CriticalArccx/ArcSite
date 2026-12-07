import type { TaskStatus, TaskTag, Todo } from '../types'
import { todoTagLabel } from '../utils'
import { Icon } from '../../../arclab/ui'
import './workViews.css'

/**
 * One card on the To-Do board / row in its list — either a real ArcSite task (`todo`) or one of
 * the signed-in person's Pre-Arc tasks (`pre`), which move through the same three columns.
 */
export type BoardTask = {
  key: string
  text: string
  tag: TaskTag
  /** System / asset tag, or "Pre-Arc". */
  sysTag: string
  dueText: string
  late: boolean
  who: string
  status: TaskStatus
  /** False when the task can't be finished from here yet (Pre-Arc proof still needed). */
  canFinish: boolean
  pre: boolean
  todo?: Todo
}

export const BOARD_COLUMNS: { status: TaskStatus; label: string }[] = [
  { status: 'todo', label: 'To Do' },
  { status: 'in_progress', label: 'In Progress' },
  { status: 'done', label: 'Done' },
]

type Props = {
  tasks: BoardTask[]
  onMove: (task: BoardTask, status: TaskStatus) => void
  onOpen: (task: BoardTask) => void
  onDelete?: (task: BoardTask) => void
}

/**
 * The To-Do board: To Do / In Progress / Done columns (`.kanban` / `.kcol` / `.tcard`). Cards move
 * with the back / Start / Done buttons rather than drag-and-drop, which is unreliable from touch
 * on the iPads this runs on.
 */
export default function TodoBoard({ tasks, onMove, onOpen, onDelete }: Props) {
  return (
    <div className="kanban">
      {BOARD_COLUMNS.map((col, ci) => {
        const items = tasks.filter((t) => t.status === col.status)
        const prev = BOARD_COLUMNS[ci - 1]
        const next = BOARD_COLUMNS[ci + 1]
        return (
          <section key={col.status} className={'kcol' + (col.status === 'done' ? ' done' : '')} aria-label={col.label}>
            <div className="kcol-h">
              <span>{col.label}</span>
              <span className="cnt-chip">{items.length}</span>
            </div>
            {!items.length && (
              <p className="muted" style={{ margin: 0, padding: '8px 4px' }}>
                Nothing here.
              </p>
            )}
            {items.map((t) => {
              const canFwd = !!next && !(next.status === 'done' && !t.canFinish)
              return (
                <article key={t.key} className="tcard">
                  <div className="row">
                    <span className={`prio ${t.tag}`}>{todoTagLabel(t.tag)}</span>
                    {t.sysTag && <span className="tag">{t.sysTag}</span>}
                    <span className={'muted' + (t.late && col.status !== 'done' ? ' ws-due-late' : '')} style={{ marginLeft: 'auto' }}>
                      {t.dueText}
                    </span>
                  </div>
                  <p>
                    <button type="button" className="ws-tbtn" onClick={() => onOpen(t)} title={t.pre ? 'Open in Pre-Arc' : 'Edit task'}>
                      {t.text}
                    </button>
                  </p>
                  <div className="between">
                    <span className="muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Icon name="users" size={14} /> {t.who || 'Unassigned'}
                    </span>
                    <div className="row">
                      {onDelete && !t.pre && (
                        <button type="button" className="mini-btn" onClick={() => onDelete(t)} aria-label="Delete task" title="Delete">
                          <Icon name="trash" size={14} />
                        </button>
                      )}
                      {prev && (
                        <button type="button" className="mini-btn" onClick={() => onMove(t, prev.status)} aria-label={`Move back to ${prev.label}`}>
                          <Icon name="chevronLeft" size={14} />
                        </button>
                      )}
                      {canFwd && (
                        <button type="button" className="mini-btn" onClick={() => onMove(t, next.status)}>
                          {col.status === 'todo' ? 'Start' : 'Done'}
                          <Icon name="chevronRight" size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              )
            })}
          </section>
        )
      })}
    </div>
  )
}
