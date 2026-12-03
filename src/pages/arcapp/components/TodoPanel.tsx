import type { ReactNode } from 'react'
import type { Team, Todo } from '../types'
import { todoTagLabel, todoDueDisplay, todoAssignmentLabel } from '../utils'
import { Card, Icon } from '../../../arclab/ui'
import './workViews.css'

type TodoListProps = {
  todos: Todo[]
  onToggle: (id: string) => void
  /** Team roster, used only to resolve assignedTeamId -> a display name. Omit to hide assignment. */
  teams?: Team[]
  /** Omit either to hide that action — the compact Dashboard widget passes neither. */
  onEdit?: (todo: Todo) => void
  onDelete?: (id: string) => void
}

/** Compact checklist of tasks (`.ws-item` rows) — the Dashboard widget's list. */
export function TodoList({ todos, onToggle, teams = [], onEdit, onDelete }: TodoListProps) {
  return (
    <div className="stack-s" style={{ gap: 0 }}>
      {todos.map((t) => {
        const due = todoDueDisplay(t)
        const assignment = todoAssignmentLabel(t, teams)
        return (
          <div key={t.id} className="ws-item">
            <input type="checkbox" className="chk" aria-label={t.done ? 'Mark not done' : 'Mark done'} checked={t.done} onChange={() => onToggle(t.id)} />
            <div className="stack-s" style={{ gap: 4, flex: 1, minWidth: 0 }}>
              <span style={{ fontSize: 14, lineHeight: 1.45, textDecoration: t.done ? 'line-through' : undefined, overflowWrap: 'anywhere' }}>{t.text}</span>
              <div className="row" style={{ gap: 6 }}>
                <span className={`prio ${t.tag}`}>{todoTagLabel(t.tag)}</span>
                {t.sys && <span className="tag">{t.sys}</span>}
                <span className={'muted' + (due.today ? ' ws-due-late' : '')}>{due.text}</span>
                {assignment && <span className="muted">· {assignment}</span>}
              </div>
            </div>
            {onEdit && (
              <button type="button" className="icon-btn" title="Edit" onClick={() => onEdit(t)} aria-label="Edit task">
                <Icon name="edit" size={16} />
              </button>
            )}
            {onDelete && (
              <button type="button" className="icon-btn" title="Delete" onClick={() => onDelete(t.id)} aria-label="Delete task">
                <Icon name="trash" size={16} />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

type TodoPanelProps = {
  todos: Todo[]
  onToggle: (id: string) => void
  onExpand: () => void
  /** Checklist/Issue/NETA "My Tasks" rows + default-assignee summary cards (see useOpenItemsData
   * in AppShell.tsx) — rendered above the manual task list, same as the full To-Do page does. */
  extraRows?: ReactNode
  /** How many of the above count toward the header's "N open". */
  extraOpenCount?: number
}

export default function TodoPanel({ todos, onToggle, onExpand, extraRows, extraOpenCount = 0 }: TodoPanelProps) {
  const open = todos.filter((t) => !t.done).length + extraOpenCount
  return (
    <Card>
      <div className="stack" style={{ padding: 4 }}>
        <div className="between">
          <div className="row">
            <h2 className="h2">Your to-dos</h2>
            <span className="cnt-chip">{open} open</span>
          </div>
          <button type="button" className="icon-btn" title="Open To-Do" onClick={onExpand} aria-label="Open To-Do">
            <Icon name="external" size={18} />
          </button>
        </div>
        {extraRows}
        <TodoList todos={todos} onToggle={onToggle} />
      </div>
    </Card>
  )
}
