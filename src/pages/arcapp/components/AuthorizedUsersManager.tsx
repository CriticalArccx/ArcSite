import { useEffect, useState } from 'react'
import { useGetAuthorizedUsers, useSaveAuthorizedUser, useBulkAddAuthorizedUsers, useDeleteAuthorizedUser } from '../../../lib/api'
import type { AuthorizedUser, UserRole } from '../../../lib/api'
import { PROJECTS, projectLabel } from '../../../lib/project'
import type { ProjectKey } from '../../../lib/project'
import { DataTable, Drawer, EmptyState, Field, Icon, Modal, Notice, Seg } from '../../../arclab/ui'
import type { Column } from '../../../arclab/ui'

type Props = { canEdit: boolean }

type ParsedLine = { email: string; name: string; role: UserRole }

const ROLE_OPTS: Array<{ value: UserRole; label: string }> = [
  { value: 'editor', label: 'Editor' },
  { value: 'admin', label: 'Admin' },
]

/** One person per line, comma or tab separated (so a column pasted from a spreadsheet works):
 * `email`, `email, name`, or `email, name, role`. A trailing field only counts as the role if it
 * reads "admin" or "editor"; otherwise it's part of the name. Lines with no '@' are dropped and
 * counted. */
function parseBulkLines(text: string, defaultRole: UserRole): { parsed: ParsedLine[]; invalidCount: number } {
  const parsed: ParsedLine[] = []
  let invalidCount = 0
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim()
    if (!line) continue
    const parts = line.split(/[,\t]/).map((p) => p.trim()).filter((p) => p !== '')
    const email = parts[0] ?? ''
    if (!email.includes('@')) {
      invalidCount++
      continue
    }
    const last = parts[parts.length - 1]?.toLowerCase()
    const hasRoleField = parts.length > 1 && (last === 'admin' || last === 'editor')
    const role: UserRole = hasRoleField ? (last as UserRole) : defaultRole
    const name = parts.slice(1, hasRoleField ? parts.length - 1 : parts.length).join(' ')
    parsed.push({ email, name, role })
  }
  return { parsed, invalidCount }
}

function projectsText(p: ProjectKey[] | null): string {
  if (p === null) return 'All projects'
  if (p.length === 0) return 'No projects'
  return p.map(projectLabel).join(', ')
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** "All projects" plus one toggle per project. `null` = every project (including future ones). */
function ProjectsPicker({ value, onChange, disabled }: { value: ProjectKey[] | null; onChange: (v: ProjectKey[] | null) => void; disabled?: boolean }) {
  function toggle(key: ProjectKey) {
    const cur = value ?? []
    const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]
    onChange(next.length === 0 ? null : next)
  }
  return (
    <div className="seg" role="group" aria-label="Projects">
      <button type="button" className={'seg-btn' + (value === null ? ' on' : '')} aria-pressed={value === null} disabled={disabled} onClick={() => onChange(null)}>
        All projects
      </button>
      {PROJECTS.map((p) => {
        const on = value !== null && value.includes(p.key)
        return (
          <button key={p.key} type="button" className={'seg-btn' + (on ? ' on' : '')} aria-pressed={on} disabled={disabled} onClick={() => toggle(p.key)}>
            {p.label}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Authorized users (Settings → first tab): arcapp_authorized_users, ArcSite's whole access list —
 * who may sign in, whether they're an admin (can change Settings) or an editor, and which projects
 * they can reach. Managing it is admin-only (`canEdit` is `isAdmin` from SettingsPanel). Anyone not
 * on the list is signed straight back out after Google/magic-link auth (useCurrentUser.ts).
 */
export default function AuthorizedUsersManager({ canEdit }: Props) {
  const listFn = useGetAuthorizedUsers()
  const saveFn = useSaveAuthorizedUser()
  const bulkFn = useBulkAddAuthorizedUsers()
  const deleteFn = useDeleteAuthorizedUser()

  const [selected, setSelected] = useState<Array<string | number>>([])
  const [addOpen, setAddOpen] = useState(false)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState<string[] | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [actionError, setActionError] = useState('')

  // RLS only lets a non-admin read their own row (see policies.sql), so a non-admin would see a
  // misleadingly short list — don't fetch until canEdit.
  useEffect(() => {
    if (canEdit) void listFn.trigger()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEdit])

  const users = (listFn.data as AuthorizedUser[] | undefined) ?? []
  const editing = users.find((u) => u.id === editId) ?? null
  const reload = () => void listFn.trigger()

  async function setRoleFor(ids: Array<string | number>, role: UserRole) {
    setBulkBusy(true)
    setActionError('')
    try {
      for (const u of users.filter((x) => ids.includes(x.id) && x.role !== role)) {
        await saveFn.trigger({ id: u.id, email: u.email, name: u.name, role, allowedProjects: u.allowedProjects }).result
      }
      setSelected([])
    } catch (err) {
      setActionError('Couldn’t change role: ' + errText(err))
    } finally {
      setBulkBusy(false)
      reload()
    }
  }

  async function removeIds(ids: string[]) {
    setBulkBusy(true)
    setActionError('')
    try {
      for (const id of ids) await deleteFn.trigger({ id }).result
      setSelected([])
      setConfirmRemove(null)
      if (editId && ids.includes(editId)) setEditId(null)
    } catch (err) {
      setActionError('Couldn’t remove: ' + errText(err))
      setConfirmRemove(null)
    } finally {
      setBulkBusy(false)
      reload()
    }
  }

  const columns: Column<AuthorizedUser>[] = [
    {
      key: 'email',
      label: 'Email',
      render: (u) => (
        <span className="stack-s" style={{ gap: 0 }}>
          <span>{u.email}</span>
          {u.name && <span className="muted">{u.name}</span>}
        </span>
      ),
      sortValue: (u) => u.email.toLowerCase(),
    },
    { key: 'role', label: 'Role', render: (u) => (u.role === 'admin' ? 'Admin' : 'Editor'), sortValue: (u) => u.role },
    { key: 'proj', label: 'Projects', sortable: false, render: (u) => projectsText(u.allowedProjects) },
    {
      key: 'edit',
      label: '',
      sortable: false,
      align: 'right',
      width: 72,
      render: (u) => (
        <button
          type="button"
          className="icon-btn"
          aria-label={`Edit ${u.email}`}
          onClick={(e) => {
            e.stopPropagation()
            setEditId(u.id)
          }}
        >
          <Icon name="edit" size={18} />
        </button>
      ),
    },
  ]

  return (
    <>
      <div className="between">
        <h2 className="h2">Authorized users</h2>
        {canEdit && (
          <div className="row">
            <button type="button" className="btn btn-outline" onClick={() => setBulkOpen(true)}>
              Bulk add
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setAddOpen(true)}>
              <Icon name="plus" size={16} />
              Add person
            </button>
          </div>
        )}
      </div>

      {!canEdit ? (
        <Notice>Only admins can see the authorized users list. Ask a project admin if someone needs access.</Notice>
      ) : listFn.error ? (
        <EmptyState tone="error">
          Couldn’t load authorized users ({listFn.error}).{' '}
          <button type="button" className="link-btn" onClick={reload}>
            Retry
          </button>
        </EmptyState>
      ) : listFn.loading && !listFn.data ? (
        <EmptyState>Loading authorized users…</EmptyState>
      ) : (
        <DataTable
          columns={columns}
          rows={users}
          getRowId={(u) => u.id}
          selectable
          selected={selected}
          onSelectionChange={setSelected}
          bulkActions={[
            { label: bulkBusy ? 'Working…' : 'Make admin', onClick: (ids) => void setRoleFor(ids, 'admin') },
            { label: 'Make editor', onClick: (ids) => void setRoleFor(ids, 'editor') },
            { label: 'Remove', onClick: (ids) => setConfirmRemove(ids.map(String)) },
          ]}
          defaultSort={{ key: 'email', dir: 'asc' }}
          caption="Authorized users"
          empty="No authorized users yet. Nobody can sign in until at least one is added."
        />
      )}
      {actionError && <Notice warn>{actionError}</Notice>}
      <span className="muted">
        Admins can change Settings, including this list; editors can do everything else. Project limits are enforced in the database as well as in the screens. Bulk add
        never overwrites someone already listed.
      </span>

      {addOpen && (
        <AddPersonModal
          onClose={() => setAddOpen(false)}
          onSave={async (input) => {
            await saveFn.trigger(input).result
            reload()
          }}
        />
      )}

      {bulkOpen && (
        <BulkAddModal
          onClose={() => setBulkOpen(false)}
          onAdd={async (entries) => {
            const res = await bulkFn.trigger({ entries }).result
            reload()
            return res
          }}
        />
      )}

      {editing && (
        <EditPersonDrawer
          key={editing.id}
          user={editing}
          onClose={() => setEditId(null)}
          onSave={async (input) => {
            await saveFn.trigger({ id: editing.id, email: editing.email, ...input }).result
            reload()
          }}
          onRemove={() => setConfirmRemove([editing.id])}
        />
      )}

      {confirmRemove && (
        <Modal
          title={confirmRemove.length === 1 ? 'Remove person?' : `Remove ${confirmRemove.length} people?`}
          onClose={() => setConfirmRemove(null)}
          footer={
            <div className="row">
              <button type="button" className="btn btn-outline" disabled={bulkBusy} onClick={() => setConfirmRemove(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" style={{ background: '#d64545', color: '#fff' }} disabled={bulkBusy} onClick={() => void removeIds(confirmRemove)}>
                {bulkBusy ? 'Removing…' : 'Remove'}
              </button>
            </div>
          }
        >
          <p style={{ margin: 0 }}>
            {users
              .filter((u) => confirmRemove.includes(u.id))
              .map((u) => u.email)
              .join(', ')}{' '}
            will no longer be able to sign in to ArcSite.
          </p>
        </Modal>
      )}
    </>
  )
}

function AddPersonModal({
  onClose,
  onSave,
}: {
  onClose: () => void
  onSave: (input: { email: string; name: string; role: UserRole; allowedProjects: ProjectKey[] | null }) => Promise<void>
}) {
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState<UserRole>('editor')
  const [projects, setProjects] = useState<ProjectKey[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    const trimmed = email.trim()
    if (!trimmed.includes('@')) {
      setError('Enter a valid email address.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await onSave({ email: trimmed, name: name.trim(), role, allowedProjects: projects })
      onClose()
    } catch (err) {
      setError('Couldn’t add: ' + errText(err))
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Add person"
      onClose={onClose}
      width={560}
      footer={
        <div className="row">
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={busy || !email.trim()} onClick={() => void save()}>
            {busy ? 'Adding…' : 'Add person'}
          </button>
        </div>
      }
    >
      <div className="stack">
        <Field label="Email" htmlFor="au-email">
          <input id="au-email" className="input" type="email" autoComplete="off" placeholder="name@criticalarccx.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Name (optional)" htmlFor="au-name">
          <input id="au-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="field">
          <span className="flabel">Role</span>
          <Seg options={ROLE_OPTS} value={role} onChange={setRole} label="Role" />
        </div>
        <div className="field">
          <span className="flabel">Projects</span>
          <ProjectsPicker value={projects} onChange={setProjects} />
          <span className="muted">Narrow this to keep someone out of a project’s data and off its switcher.</span>
        </div>
        {error && <Notice warn>{error}</Notice>}
      </div>
    </Modal>
  )
}

function BulkAddModal({
  onClose,
  onAdd,
}: {
  onClose: () => void
  onAdd: (entries: ParsedLine[]) => Promise<{ added: string[]; skipped: string[] }>
}) {
  const [text, setText] = useState('')
  const [defaultRole, setDefaultRole] = useState<UserRole>('editor')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null)
  const { parsed, invalidCount } = parseBulkLines(text, defaultRole)

  async function add() {
    if (parsed.length === 0) {
      setMsg({ text: 'Paste at least one line with a valid email.', err: true })
      return
    }
    setBusy(true)
    setMsg(null)
    try {
      const { added, skipped } = await onAdd(parsed)
      const parts = [`Added ${added.length}.`]
      if (skipped.length) parts.push(`Skipped ${skipped.length} already on the list (${skipped.join(', ')}), unchanged.`)
      if (invalidCount) parts.push(`Ignored ${invalidCount} line(s) with no valid email.`)
      setMsg({ text: parts.join(' '), err: false })
      if (added.length) setText('')
    } catch (err) {
      setMsg({ text: 'Failed: ' + errText(err), err: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Bulk add"
      onClose={onClose}
      width={640}
      hint={`${parsed.length} valid line${parsed.length === 1 ? '' : 's'}${invalidCount ? `, ${invalidCount} without a valid email` : ''}`}
      footer={
        <div className="row">
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>
            Close
          </button>
          <button type="button" className="btn btn-primary" disabled={busy || parsed.length === 0} onClick={() => void add()}>
            {busy ? 'Adding…' : `Add ${parsed.length || ''} ${parsed.length === 1 ? 'person' : 'people'}`}
          </button>
        </div>
      }
    >
      <div className="stack">
        <span className="muted">
          One person per line: <code>email</code>, <code>email, name</code> or <code>email, name, role</code> (role must read “admin” or “editor”, otherwise the default
          below applies). Paste straight from a spreadsheet; comma or tab separated both work. Someone already on the list is left untouched. Bulk-added people can reach
          every project; narrow that per person afterwards.
        </span>
        <Field label="People" htmlFor="au-bulk">
          <textarea
            id="au-bulk"
            className="input"
            rows={8}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={'jane@criticalarccx.com, Jane Smith, editor\njohn@criticalarccx.com'}
            style={{ fontFamily: "ui-monospace,'Roboto Mono',Menlo,monospace", fontSize: 13 }}
          />
        </Field>
        <div className="field">
          <span className="flabel">Default role</span>
          <Seg options={ROLE_OPTS} value={defaultRole} onChange={setDefaultRole} label="Default role" />
        </div>
        {msg && (msg.err ? <Notice warn>{msg.text}</Notice> : <Notice>{msg.text}</Notice>)}
      </div>
    </Modal>
  )
}

function EditPersonDrawer({
  user,
  onClose,
  onSave,
  onRemove,
}: {
  user: AuthorizedUser
  onClose: () => void
  onSave: (input: { name: string; role: UserRole; allowedProjects: ProjectKey[] | null }) => Promise<void>
  onRemove: () => void
}) {
  const [name, setName] = useState(user.name)
  const [role, setRole] = useState<UserRole>(user.role)
  const [projects, setProjects] = useState<ProjectKey[] | null>(user.allowedProjects)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const dirty =
    name.trim() !== user.name ||
    role !== user.role ||
    JSON.stringify(projects ? [...projects].sort() : null) !== JSON.stringify(user.allowedProjects ? [...user.allowedProjects].sort() : null)

  async function save() {
    setBusy(true)
    setError('')
    try {
      await onSave({ name: name.trim(), role, allowedProjects: projects })
      onClose()
    } catch (err) {
      setError('Couldn’t save: ' + errText(err))
      setBusy(false)
    }
  }

  return (
    <Drawer
      title={user.email}
      sub={user.role === 'admin' ? 'Admin' : 'Editor'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" style={{ marginRight: 'auto', color: '#d64545' }} disabled={busy} onClick={onRemove}>
            <Icon name="trash" size={16} />
            Remove
          </button>
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={busy || !dirty} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <Field label="Name" htmlFor="au-edit-name">
        <input id="au-edit-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="field">
        <span className="flabel">Role</span>
        <Seg options={ROLE_OPTS} value={role} onChange={setRole} label="Role" />
      </div>
      <div className="field">
        <span className="flabel">Projects</span>
        <ProjectsPicker value={projects} onChange={setProjects} />
      </div>
      {error && <Notice warn>{error}</Notice>}
    </Drawer>
  )
}
