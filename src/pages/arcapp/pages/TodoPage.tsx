import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import type { ShellContext } from '../ShellContext'
import type { TaskInput } from '../../../lib/api'
import { isPreArcSetupMissing, loadMyPreArcTodos, setPreArcTaskStatus, subscribePreArc } from '../../../lib/prearcApi'
import type { PreArcTodo } from '../../../lib/prearcApi'
import type { Todo, TaskStatus, TaskTag } from '../types'
import { isTodoMine, todoAssignmentLabel, todoDueDisplay, todoTagLabel } from '../utils'
import TodoBoard, { BOARD_COLUMNS } from '../components/TodoBoard'
import type { BoardTask } from '../components/TodoBoard'
import TeamsManager from '../components/TeamsManager'
import GoogleTasksConnect from '../components/GoogleTasksConnect'
import { MyItemRow, MySummaryCard, todoSummaryRoute } from '../components/OpenItemsTodoPanel'
import { useAuthorizedUsersOptions } from '../components/PersonSelect'
import { GCard, ViewSeg, useStoredView } from '../components/WorkViews'
import ModuleBand from '../../../arclab/ModuleBand'
import { Card, EmptyState, Icon, Notice, Seg } from '../../../arclab/ui'
import type { Status } from '../../../arclab/ui'

/* ---------------------------------------------------------------------------------------------
 * Form
 * ------------------------------------------------------------------------------------------- */

/** One "Assign to" select covering teams and people: '', 'team:<id>' or 'person:<email>'. */
type FormState = {
  text: string
  tag: TaskTag
  sys: string
  dueDate: string
  assign: string
  /** Saved name of a person no longer in the directory, so a stale assignment stays visible. */
  staleName: string
}
function emptyForm(): FormState {
  return { text: '', tag: 'norm', sys: '', dueDate: '', assign: '', staleName: '' }
}
function formFromTodo(t: Todo): FormState {
  return {
    text: t.text,
    tag: t.tag,
    sys: t.sys,
    dueDate: t.dueDate ?? '',
    assign: t.assignedTeamId ? `team:${t.assignedTeamId}` : t.assignedEmail ? `person:${t.assignedEmail}` : '',
    staleName: t.assignedName ?? '',
  }
}

/* ---------------------------------------------------------------------------------------------
 * Pre-Arc tasks for the signed-in person (the design's Pre-Arc "inbox" on the board)
 * ------------------------------------------------------------------------------------------- */

const PRE_COL: Partial<Record<PreArcTodo['status'], TaskStatus>> = { ready: 'todo', doing: 'in_progress', done: 'done' }

function usePreArcTodos(email: string | null, name: string) {
  const [items, setItems] = useState<PreArcTodo[]>([])
  const [error, setError] = useState('')
  const seq = useRef(0)

  const reload = useCallback(async () => {
    if (!email) {
      setItems([])
      return
    }
    const n = ++seq.current
    try {
      const list = await loadMyPreArcTodos({ email, name })
      if (n === seq.current) {
        setItems(list)
        setError('')
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      // Pre-Arc not set up on this database yet: just show no Pre-Arc tasks.
      if (n === seq.current) setError(isPreArcSetupMissing(msg) ? '' : msg)
    }
  }, [email, name])

  useEffect(() => {
    void reload()
    if (!email) return
    let unsub: (() => void) | null = null
    try {
      unsub = subscribePreArc(() => void reload())
    } catch {
      /* realtime unavailable: the list still loads on visit */
    }
    return () => unsub?.()
  }, [email, reload])

  return { items, error, reload }
}

/* ---------------------------------------------------------------------------------------------
 * Page
 * ------------------------------------------------------------------------------------------- */

type Scope = 'mine' | 'all'
const COL_STATUS: Record<TaskStatus, Status> = { todo: 'notStarted', in_progress: 'inProgress', done: 'success' }
const COL_LABEL: Record<TaskStatus, string> = { todo: 'To Do', in_progress: 'In Progress', done: 'Done' }

export default function TodoPage() {
  const ctx = useOutletContext<ShellContext>()
  const { todos, teams, currentUserEmail, openItems } = ctx
  const navigate = useNavigate()
  const location = useLocation()

  const [scope, setScope] = useState<Scope>(currentUserEmail ? 'mine' : 'all')
  const [view, setView] = useStoredView('todo', 'board')
  const [showTeams, setShowTeams] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm())
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [actionMsg, setActionMsg] = useState('')
  const formRef = useRef<HTMLDivElement>(null)
  const { users, loading: loadingUsers } = useAuthorizedUsersOptions()

  const me = currentUserEmail ? users.find((u) => u.email.toLowerCase() === currentUserEmail.toLowerCase()) : undefined
  const myName = me?.name || ''
  const preArc = usePreArcTodos(currentUserEmail, myName)

  // Dashboard's "Add to-do" links to /todo?new=1: open the Add task form straight away.
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    if (params.get('new') !== '1') return
    openNew()
    params.delete('new')
    navigate({ pathname: location.pathname, search: params.toString() }, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search])

  /* ----- data ----- */

  const boardTasks = useMemo<BoardTask[]>(() => {
    const own: BoardTask[] = todos.map((t) => {
      const due = todoDueDisplay(t)
      return {
        key: t.id,
        text: t.text,
        tag: t.tag,
        sysTag: t.sys,
        dueText: due.text,
        late: due.today,
        who: todoAssignmentLabel(t, teams).replace(/^Team: /, ''),
        status: t.status,
        canFinish: true,
        pre: false,
        todo: t,
      }
    })
    const meLabel = myName || currentUserEmail || 'You'
    const pre: BoardTask[] = preArc.items.flatMap((p) => {
      const status = PRE_COL[p.status]
      if (!status) return []
      const needProof = p.needProof && !p.proofed
      return [
        {
          key: `pa:${p.id}`,
          text: p.id,
          tag: p.crit ? 'high' : 'norm',
          sysTag: needProof ? 'Pre-Arc · log proof to finish' : 'Pre-Arc',
          dueText: p.due ? `Due ${p.due}` : 'No due date',
          late: p.overdue,
          who: p.personal ? meLabel : `${meLabel} · ${p.groups}`,
          status,
          canFinish: !needProof,
          pre: true,
        },
      ]
    })
    return [...own, ...pre]
  }, [todos, teams, preArc.items, myName, currentUserEmail])

  const isMineTask = (t: BoardTask) => t.pre || (!!t.todo && isTodoMine(t.todo, currentUserEmail, teams))
  const visible = scope === 'mine' ? boardTasks.filter(isMineTask) : boardTasks
  const mineCount = boardTasks.filter(isMineTask).filter((t) => t.status !== 'done').length
  const allCount = boardTasks.filter((t) => t.status !== 'done').length

  /* ----- form ----- */

  function openNew() {
    setEditingId(null)
    setForm(emptyForm())
    setFormError('')
    setFormOpen(true)
    setShowTeams(false)
    window.setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 0)
  }
  function openEdit(t: Todo) {
    setEditingId(t.id)
    setForm(formFromTodo(t))
    setFormError('')
    setFormOpen(true)
    window.setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 0)
  }
  function closeForm() {
    setFormOpen(false)
    setEditingId(null)
    setFormError('')
  }

  async function save(e?: React.FormEvent) {
    e?.preventDefault()
    const text = form.text.trim()
    if (!text) {
      setFormError('Say what needs doing.')
      return
    }
    const teamId = form.assign.startsWith('team:') ? form.assign.slice(5) : null
    const email = form.assign.startsWith('person:') ? form.assign.slice(7) : null
    const person = email ? users.find((u) => u.email.toLowerCase() === email.toLowerCase()) : undefined
    const input: TaskInput = {
      id: editingId ?? undefined,
      text,
      tag: form.tag,
      sys: form.sys.trim(),
      dueDate: form.dueDate || null,
      assignedTeamId: teamId,
      assignedName: email ? person?.name || form.staleName || null : null,
      assignedEmail: email,
    }
    setSaving(true)
    setFormError('')
    try {
      await ctx.onSaveTask(input)
      closeForm()
    } catch (err) {
      setFormError('Failed to save: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm('Delete this task?')) return
    try {
      await ctx.onDeleteTask(id)
      if (editingId === id) closeForm()
    } catch (err) {
      window.alert('Failed to delete: ' + (err instanceof Error ? err.message : String(err)))
    }
  }

  /* ----- moving ----- */

  async function move(t: BoardTask, status: TaskStatus) {
    setActionMsg('')
    if (t.pre) {
      const id = t.key.slice(3)
      try {
        const res = await setPreArcTaskStatus(id, status === 'todo' ? null : status === 'in_progress' ? 'doing' : 'done')
        if (!res.ok) setActionMsg(res.message)
      } catch (err) {
        setActionMsg('Could not move the Pre-Arc task: ' + (err instanceof Error ? err.message : String(err)))
      }
      void preArc.reload()
      return
    }
    try {
      await ctx.onMoveTaskStatus(t.key, status)
    } catch (err) {
      setActionMsg('Could not move the task: ' + (err instanceof Error ? err.message : String(err)))
    }
  }
  function toggleDone(t: BoardTask) {
    if (t.pre) return void move(t, t.status === 'done' ? 'todo' : 'done')
    ctx.onToggleTodo(t.key)
  }
  function openTask(t: BoardTask) {
    if (t.pre) navigate('/prearc')
    else if (t.todo) openEdit(t.todo)
  }

  /* ----- render ----- */

  const staleEmail = form.assign.startsWith('person:') ? form.assign.slice(7) : ''
  const staleTeam = form.assign.startsWith('team:') && !teams.some((t) => `team:${t.id}` === form.assign)
  const isStalePerson = !!staleEmail && !users.some((u) => u.email.toLowerCase() === staleEmail.toLowerCase())

  const prompts = scope === 'mine' ? openItems.mySummaries : []
  const myItems = scope === 'mine' ? openItems.myItems : []
  const loading = ctx.tasksLoading && !todos.length

  return (
    <>
      <ModuleBand
        id="todo"
        actions={
          <>
            <button type="button" className="btn btn-outline" aria-expanded={showTeams} onClick={() => setShowTeams((v) => !v)}>
              <Icon name="users" size={16} />
              Manage teams
            </button>
            <button type="button" className="btn btn-primary" onClick={() => (formOpen && !editingId ? closeForm() : openNew())}>
              <Icon name="plus" size={16} />
              Add task
            </button>
          </>
        }
      />

      <div className="between m-tools" style={{ alignItems: 'flex-start' }}>
        <div className="row">
          <Seg<Scope>
            label="Whose tasks"
            value={scope}
            onChange={setScope}
            options={[
              { value: 'mine', label: 'My Tasks', count: currentUserEmail ? mineCount + openItems.myItems.length : undefined },
              { value: 'all', label: 'All Tasks', count: allCount },
            ]}
          />
          <ViewSeg value={view} onChange={setView} />
        </div>
        <GoogleTasksConnect signedIn={Boolean(currentUserEmail)} onPulled={ctx.onReloadTasks} />
      </div>

      {scope === 'mine' && !currentUserEmail && <Notice className="m-tools">Sign in to see the tasks assigned to you or a team you’re on.</Notice>}
      {actionMsg && <Notice warn>{actionMsg}</Notice>}
      {preArc.error && <Notice warn>Couldn’t load your Pre-Arc tasks ({preArc.error}).</Notice>}

      {formOpen && (
        <div ref={formRef}>
          <Card>
            <form className="stack" style={{ padding: 4 }} onSubmit={save}>
              <div className="between">
                <h2 className="h2">{editingId ? 'Edit task' : 'New task'}</h2>
                {editingId && (
                  <button type="button" className="btn btn-outline" onClick={() => void handleDelete(editingId)}>
                    <Icon name="trash" size={16} />
                    Delete
                  </button>
                )}
              </div>
              <div className="field">
                <label htmlFor="t-text">Task</label>
                <input id="t-text" className="input" autoFocus placeholder="What needs doing?" value={form.text} onChange={(e) => setForm((f) => ({ ...f, text: e.target.value }))} />
              </div>
              <div className="as-grid4">
                <div className="field">
                  <label htmlFor="t-prio">Priority</label>
                  <select id="t-prio" className="input" value={form.tag} onChange={(e) => setForm((f) => ({ ...f, tag: e.target.value as TaskTag }))}>
                    <option value="norm">Normal</option>
                    <option value="high">High</option>
                    <option value="crit">Critical</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="t-tag">System tag</label>
                  <input id="t-tag" className="input" placeholder="e.g. CHW-01" value={form.sys} onChange={(e) => setForm((f) => ({ ...f, sys: e.target.value }))} />
                </div>
                <div className="field">
                  <label htmlFor="t-due">Due date</label>
                  <input id="t-due" className="input" type="date" value={form.dueDate} onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} />
                </div>
                <div className="field">
                  <label htmlFor="t-who">Assign to</label>
                  <select
                    id="t-who"
                    className="input"
                    value={form.assign}
                    disabled={loadingUsers && !teams.length}
                    onChange={(e) => setForm((f) => ({ ...f, assign: e.target.value }))}
                  >
                    <option value="">Unassigned</option>
                    {teams.length > 0 && (
                      <optgroup label="Teams">
                        {teams.map((t) => (
                          <option key={t.id} value={`team:${t.id}`}>
                            {t.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label={loadingUsers ? 'People (loading…)' : 'People'}>
                      {users.map((u) => (
                        <option key={u.id} value={`person:${u.email}`}>
                          {u.name || u.email}
                        </option>
                      ))}
                    </optgroup>
                    {staleTeam && <option value={form.assign}>Team (removed)</option>}
                    {isStalePerson && <option value={form.assign}>{(form.staleName || staleEmail) + ' — not in Authorized Users'}</option>}
                  </select>
                </div>
              </div>
              {form.tag === 'crit' && ctx.googleChatWebhookUrl && !editingId && (
                <div className="notice warn">
                  <Icon name="mail" size={18} />
                  <span>Critical tasks post an alert to the project’s Google Chat space.</span>
                </div>
              )}
              {formError && <span className="ws-err">{formError}</span>}
              <div className="row">
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving…' : editingId ? 'Save changes' : 'Add task'}
                </button>
                <button type="button" className="btn btn-outline" disabled={saving} onClick={closeForm}>
                  Cancel
                </button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {showTeams && <TeamsManager teams={teams} tasks={todos} onSave={ctx.onSaveTeam} onDelete={ctx.onDeleteTeam} onClose={() => setShowTeams(false)} />}

      {prompts.length > 0 && (
        <div className="as-grid4 m-tools">
          {prompts.map((entry) => (
            <MySummaryCard key={entry.itemType} entry={entry} onView={(itemType) => navigate(todoSummaryRoute(itemType))} />
          ))}
        </div>
      )}

      {myItems.length > 0 && (
        <Card>
          <div className="stack-s" style={{ padding: 4 }}>
            <div className="row">
              <h2 className="h3">Assigned to you</h2>
              <span className="cnt-chip">{myItems.length}</span>
              <span className="muted">Checklists, issues and NETA documents assigned to you or your team.</span>
            </div>
            <div>
              {myItems.map((entry) => (
                <MyItemRow key={`${entry.itemType}:${entry.item.id}`} entry={entry} teams={teams} onAssign={openItems.onAssign} />
              ))}
            </div>
          </div>
        </Card>
      )}

      {ctx.tasksError && (
        <Notice warn>
          Couldn’t load tasks ({ctx.tasksError}).{' '}
          <button type="button" className="rowbtn" onClick={ctx.onReloadTasks}>
            Retry
          </button>
        </Notice>
      )}

      {loading ? (
        <div className="surface">
          <EmptyState>Loading tasks…</EmptyState>
        </div>
      ) : !ctx.tasksError && visible.length === 0 ? (
        <div className="surface">
          <EmptyState>{scope === 'mine' ? 'Nothing assigned to you right now.' : 'No tasks yet. Use “Add task” to create the first one.'}</EmptyState>
        </div>
      ) : view === 'board' ? (
        <TodoBoard tasks={visible} onMove={(t, s) => void move(t, s)} onOpen={openTask} onDelete={(t) => void handleDelete(t.key)} />
      ) : view === 'cards' ? (
        <div className="as-grid3">
          {visible.map((t) => (
            <GCard
              key={t.key}
              it={{
                id: t.key,
                g: t.status,
                ref: t.sysTag,
                s: COL_STATUS[t.status],
                l: COL_LABEL[t.status],
                title: t.text,
                sub: t.who || 'Unassigned',
                meta: `${todoTagLabel(t.tag)} priority · ${t.dueText}`,
                selected: !!t.todo && editingId === t.todo.id,
                onPick: () => openTask(t),
              }}
            />
          ))}
        </div>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl tbl--rows">
            <caption className="dd-sr">Tasks</caption>
            <thead>
              <tr>
                <th style={{ width: 48 }}>
                  <span className="dd-sr">Done</span>
                </th>
                <th>Task</th>
                <th>Priority</th>
                <th>Tag</th>
                <th>Assignee</th>
                <th>Due</th>
                <th style={{ width: 96 }}>
                  <span className="dd-sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {BOARD_COLUMNS.flatMap((c) => visible.filter((t) => t.status === c.status)).map((t) => (
                <tr key={t.key} className={t.status === 'done' ? 'ws-done' : undefined}>
                  <td data-ph="lead">
                    <input
                      type="checkbox"
                      className="chk"
                      aria-label={t.status === 'done' ? 'Mark not done' : 'Mark done'}
                      checked={t.status === 'done'}
                      disabled={t.status !== 'done' && !t.canFinish}
                      title={!t.canFinish ? 'Log proof on the Pre-Arc screen first' : undefined}
                      onChange={() => toggleDone(t)}
                    />
                  </td>
                  <td className="ws-text" data-ph="title">
                    <button type="button" className="ws-tbtn" onClick={() => openTask(t)}>
                      {t.text}
                    </button>
                    {t.status === 'in_progress' && (
                      <span className="muted" style={{ marginLeft: 8 }}>
                        In progress
                      </span>
                    )}
                  </td>
                  <td data-ph="end">
                    <span className={`prio ${t.tag}`}>{todoTagLabel(t.tag)}</span>
                  </td>
                  <td data-ph="line">{t.sysTag && <span className="tag">{t.sysTag}</span>}</td>
                  <td data-ph="line">{t.who || <span className="muted">Unassigned</span>}</td>
                  <td data-ph="line" className={t.late && t.status !== 'done' ? 'ws-due-late' : undefined}>{t.dueText}</td>
                  <td data-ph="end">
                    {!t.pre && t.todo && (
                      <div className="row" style={{ flexWrap: 'nowrap', gap: 4 }}>
                        <button type="button" className="icon-btn" aria-label="Edit task" title="Edit" onClick={() => openEdit(t.todo!)}>
                          <Icon name="edit" size={16} />
                        </button>
                        <button type="button" className="icon-btn" aria-label="Delete task" title="Delete" onClick={() => void handleDelete(t.key)}>
                          <Icon name="trash" size={16} />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
