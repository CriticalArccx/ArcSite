import { useState } from 'react'
import type { Team, TeamMember, Todo } from '../types'
import PersonSelect, { useAuthorizedUsersOptions } from './PersonSelect'
import { Card, Icon } from '../../../arclab/ui'
import './workViews.css'

type Props = {
  teams: Team[]
  /** Used only to warn (not block — a deleted team's tasks just fall back to unassigned) how many tasks reference a team. */
  tasks: Todo[]
  onSave: (input: { id?: string; name: string; members: TeamMember[] }) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onClose?: () => void
}

type FormState = { name: string; members: TeamMember[] }
const EMPTY_FORM: FormState = { name: '', members: [] }

function shortName(n: string): string {
  const parts = n.trim().split(/\s+/)
  return parts.length > 1 ? `${parts[0][0]}. ${parts.slice(1).join(' ')}` : n
}

/** "4 members · J. Ortiz, M. Chen, +2" */
export function teamMembersSummary(team: Team): string {
  const n = team.members.length
  if (!n) return 'No members'
  const names = team.members.slice(0, 2).map((m) => shortName(m.name || m.email))
  return `${n} member${n === 1 ? '' : 's'} · ${names.join(', ')}${n > 2 ? `, +${n - 2}` : ''}`
}

/** The design's "Teams" card on the To-Do page: one tile per team, plus the add / edit form. */
export default function TeamsManager({ teams, tasks, onSave, onDelete, onClose }: Props) {
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const { users, loading: loadingUsers } = useAuthorizedUsersOptions()

  const usageCount = (teamId: string) => tasks.filter((t) => t.assignedTeamId === teamId).length

  function openNew() {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setFormError('')
    setFormOpen(true)
  }
  function openEdit(team: Team) {
    setEditingId(team.id)
    setForm({ name: team.name, members: team.members.map((m) => ({ ...m })) })
    setFormError('')
    setFormOpen(true)
  }
  function closeForm() {
    setFormOpen(false)
    setEditingId(null)
    setFormError('')
  }

  function addMemberRow() {
    setForm((f) => ({ ...f, members: [...f.members, { name: '', email: '' }] }))
  }
  function pickMember(idx: number, email: string) {
    const person = users.find((u) => u.email.toLowerCase() === email.toLowerCase())
    setForm((f) => ({ ...f, members: f.members.map((m, i) => (i === idx ? { name: person?.name || '', email } : m)) }))
  }
  function removeMember(idx: number) {
    setForm((f) => ({ ...f, members: f.members.filter((_, i) => i !== idx) }))
  }

  async function save(e?: React.FormEvent) {
    e?.preventDefault()
    const name = form.name.trim()
    if (!name) {
      setFormError('A team name is required.')
      return
    }
    // A member picked from the directory always has an email; keep a stale name-only member too.
    const members = form.members.filter((m) => m.name.trim() || m.email.trim()).map((m) => ({ name: m.name.trim() || m.email, email: m.email }))
    setSaving(true)
    setFormError('')
    try {
      await onSave({ id: editingId ?? undefined, name, members })
      closeForm()
    } catch (err) {
      setFormError('Failed to save: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  async function confirmDelete(id: string) {
    setSaving(true)
    setDeleteError('')
    try {
      await onDelete(id)
      setDeleteId(null)
    } catch (err) {
      setDeleteError('Failed to delete: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <div className="stack" style={{ padding: 4 }}>
        <div className="between">
          <h2 className="h2">Teams</h2>
          <div className="row">
            {!formOpen && (
              <button type="button" className="btn btn-secondary" onClick={openNew}>
                <Icon name="plus" size={16} />
                New team
              </button>
            )}
            {onClose && (
              <button type="button" className="icon-btn" aria-label="Close teams" onClick={onClose}>
                <Icon name="close" />
              </button>
            )}
          </div>
        </div>

        {formOpen && (
          <form className="stack" onSubmit={save}>
            <h3 className="h3">{editingId ? 'Edit team' : 'New team'}</h3>
            <div className="field">
              <label htmlFor="team-name">Team name</label>
              <input id="team-name" className="input" value={form.name} placeholder="e.g. Electrical team" onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </div>
            <div className="field">
              <label>Members</label>
              {form.members.length === 0 && <span className="muted">No members yet.</span>}
              <div className="stack-s">
                {form.members.map((m, idx) => (
                  <div className="row" key={idx} style={{ flexWrap: 'nowrap' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <PersonSelect users={users} loadingUsers={loadingUsers} value={m.email} onChange={(email) => pickMember(idx, email)} staleName={m.name} />
                    </div>
                    <button type="button" className="icon-btn" aria-label="Remove member" title="Remove" onClick={() => removeMember(idx)}>
                      <Icon name="close" size={18} />
                    </button>
                  </div>
                ))}
              </div>
              <button type="button" className="btn btn-outline" style={{ alignSelf: 'flex-start' }} onClick={addMemberRow}>
                <Icon name="plus" size={16} />
                Add member
              </button>
            </div>
            {formError && <span className="ws-err">{formError}</span>}
            <div className="row">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving…' : editingId ? 'Save changes' : 'Add team'}
              </button>
              <button type="button" className="btn btn-outline" disabled={saving} onClick={closeForm}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {!formOpen &&
          (teams.length === 0 ? (
            <span className="muted">No teams yet. Create one to start assigning tasks to a group.</span>
          ) : (
            <div className="as-grid3">
              {teams.map((tm) => {
                const uses = usageCount(tm.id)
                return (
                  <div className="tcard" key={tm.id}>
                    <b style={{ fontWeight: 600 }}>{tm.name}</b>
                    <span className="muted" title={tm.members.map((m) => m.name || m.email).join(', ')}>
                      {teamMembersSummary(tm)}
                    </span>
                    {uses > 0 && (
                      <span className="muted">
                        Assigned {uses} task{uses === 1 ? '' : 's'}
                      </span>
                    )}
                    {deleteId === tm.id ? (
                      <div className="stack-s">
                        <span className="ws-err">Delete this team?{uses > 0 ? ` ${uses} task${uses === 1 ? '' : 's'} will become unassigned.` : ''}</span>
                        <div className="row">
                          <button type="button" className="mini-btn no" disabled={saving} onClick={() => confirmDelete(tm.id)}>
                            {saving ? '…' : 'Delete'}
                          </button>
                          <button type="button" className="mini-btn" disabled={saving} onClick={() => setDeleteId(null)}>
                            Cancel
                          </button>
                        </div>
                        {deleteError && <span className="ws-err">{deleteError}</span>}
                      </div>
                    ) : (
                      <div className="row">
                        <button type="button" className="mini-btn" onClick={() => openEdit(tm)}>
                          <Icon name="edit" size={14} />
                          Edit
                        </button>
                        <button
                          type="button"
                          className="mini-btn"
                          onClick={() => {
                            setDeleteError('')
                            setDeleteId(tm.id)
                          }}
                        >
                          <Icon name="trash" size={14} />
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
        <p className="muted" style={{ margin: 0 }}>
          Deleting a team leaves its tasks in place, unassigned.
        </p>
      </div>
    </Card>
  )
}
