import { useCallback, useEffect, useState } from 'react'
import {
  EMAIL_RE,
  admitAccessRequest,
  bulkAddSiteMembers,
  declineAccessRequest,
  getAccessRequests,
  getSiteMembers,
  removeSiteMember,
  sendAccessEmail,
  updateSiteMember,
  updateSiteMemberName,
  upsertSiteMember,
} from '../../../lib/api'
import type { AccessRequest, SiteMember, UserRole } from '../../../lib/api'
import { CURRENT_PROJECT, projectLabel } from '../../../lib/project'
import { DataTable, Drawer, EmptyState, Field, Icon, Modal, Notice, Seg } from '../../../arclab/ui'
import type { Column } from '../../../arclab/ui'

type Props = { canEdit: boolean; userEmail: string }
type View = 'requests' | 'members' | 'invite'
type ParsedLine = { email: string; name: string; role: UserRole }

const ROLE_OPTS: Array<{ value: UserRole; label: string }> = [
  { value: 'editor', label: 'Editor' },
  { value: 'admin', label: 'Admin' },
]

const SITE = projectLabel(CURRENT_PROJECT)

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function when(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/** One person per line, comma or tab separated: `email`, `email, name` or `email, name, role`. */
function parseBulkLines(text: string, defaultRole: UserRole): { parsed: ParsedLine[]; invalidCount: number } {
  const parsed: ParsedLine[] = []
  let invalidCount = 0
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim()
    if (!line) continue
    const parts = line.split(/[,\t]/).map((p) => p.trim()).filter((p) => p !== '')
    const email = parts[0] ?? ''
    if (!EMAIL_RE.test(email)) {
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

/**
 * Settings → Access (ARC-838): who can open THIS site, managed the way LaunchPad's Manage Access
 * is — Pending requests (Admit / Decline), Members (role on this site, remove from this site only)
 * and Invite. Each site has its own list and its own admins; there's no "all sites" access. Only
 * admins of this site can see or change it (RLS enforces the same, see supabase/site-access.sql).
 */
export default function SiteAccessManager({ canEdit, userEmail }: Props) {
  const [view, setView] = useState<View>('requests')
  const [members, setMembers] = useState<SiteMember[] | null>(null)
  const [requests, setRequests] = useState<AccessRequest[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [notice, setNotice] = useState<{ text: string; err: boolean } | null>(null)

  const reload = useCallback(async () => {
    setLoadError('')
    try {
      const [m, r] = await Promise.all([getSiteMembers(), getAccessRequests()])
      setMembers(m)
      setRequests(r)
      return r
    } catch (err) {
      setLoadError(errText(err))
      return null
    }
  }, [])

  useEffect(() => {
    if (!canEdit) return
    void reload().then((r) => {
      if (r && r.length === 0) setView('members')
    })
  }, [canEdit, reload])

  if (!canEdit) {
    return (
      <>
        <h2 className="h2">Access to {SITE}</h2>
        <Notice>Only admins of {SITE} can see who has access and let people in. Ask one of them if someone needs access.</Notice>
      </>
    )
  }

  const reqCount = requests?.length ?? 0
  const views: Array<{ value: View; label: string }> = [
    { value: 'requests', label: `Pending requests${reqCount ? ` (${reqCount})` : ''}` },
    { value: 'members', label: `Members${members ? ` (${members.length})` : ''}` },
    { value: 'invite', label: 'Invite' },
  ]
  const companies = Array.from(new Set([...(members ?? []), ...(requests ?? [])].map((x) => x.company.trim()).filter(Boolean))).sort()

  return (
    <>
      <div className="between">
        <h2 className="h2">Access to {SITE}</h2>
        <Seg options={views} value={view} onChange={(v) => { setView(v); setNotice(null) }} label="Access sections" />
      </div>
      <datalist id="sa-companies">
        {companies.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      {loadError ? (
        <EmptyState tone="error">
          Couldn’t load access for {SITE} ({loadError}).{' '}
          <button type="button" className="link-btn" onClick={() => void reload()}>
            Retry
          </button>
        </EmptyState>
      ) : members === null || requests === null ? (
        <EmptyState>Loading…</EmptyState>
      ) : view === 'requests' ? (
        <RequestsView requests={requests} onChanged={reload} onNotice={setNotice} />
      ) : view === 'members' ? (
        <MembersView members={members} userEmail={userEmail} onChanged={reload} onNotice={setNotice} />
      ) : (
        <InviteView members={members} onChanged={reload} onNotice={setNotice} />
      )}
      {notice && (notice.err ? <Notice warn>{notice.text}</Notice> : <Notice>{notice.text}</Notice>)}
      <span className="muted">
        Admins of {SITE} can change its Settings and decide who gets in; editors can do everything else. Roles are per site, so someone can be an admin here and an editor
        elsewhere. Removing someone takes them off {SITE} only.
      </span>
    </>
  )
}

type Notify = (n: { text: string; err: boolean } | null) => void

/* ---------- Pending requests ---------- */

function RequestsView({ requests, onChanged, onNotice }: { requests: AccessRequest[]; onChanged: () => Promise<unknown>; onNotice: Notify }) {
  const [edits, setEdits] = useState<Record<string, { role: UserRole; company: string }>>({})
  const [busy, setBusy] = useState(false)
  const pick = (r: AccessRequest) => edits[r.id] ?? { role: r.requestedRole, company: r.company }
  const setPick = (r: AccessRequest, patch: Partial<{ role: UserRole; company: string }>) => setEdits((e) => ({ ...e, [r.id]: { ...pick(r), ...patch } }))

  async function run(list: AccessRequest[], admit: boolean) {
    if (list.length > 1 && !window.confirm(`${admit ? 'Admit' : 'Decline'} all ${list.length} pending requests${admit ? ' with the roles shown' : ''}?`)) return
    setBusy(true)
    onNotice(null)
    let ok = 0
    const failed: string[] = []
    const warnings: string[] = []
    for (const r of list) {
      try {
        const p = pick(r)
        const warn = admit ? await admitAccessRequest(r, p.role, p.company) : await declineAccessRequest(r)
        if (warn) warnings.push(`${r.email}: ${warn}`)
        ok++
      } catch (err) {
        failed.push(`${r.email} (${errText(err)})`)
      }
    }
    const verb = admit ? 'Admitted' : 'Declined'
    const parts = [`${verb} ${ok}.`]
    if (ok && !warnings.length) parts.push(admit ? 'They’ve been emailed.' : 'They’ve been told by email.')
    if (warnings.length) parts.push(`Email problems: ${warnings.join('; ')}.`)
    if (failed.length) parts.push(`Failed: ${failed.join('; ')}.`)
    onNotice({ text: parts.join(' '), err: failed.length > 0 })
    setBusy(false)
    await onChanged()
  }

  if (requests.length === 0) return <EmptyState>No pending requests for {SITE}.</EmptyState>

  return (
    <div className="stack">
      <div className="row">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run(requests, true)}>
          Admit all ({requests.length})
        </button>
        <button type="button" className="btn btn-outline" style={{ color: '#d64545' }} disabled={busy} onClick={() => void run(requests, false)}>
          Decline all ({requests.length})
        </button>
      </div>
      {requests.map((r) => {
        const p = pick(r)
        return (
          <div key={r.id} className="card stack-s" style={{ padding: 16 }}>
            <div className="between" style={{ gap: 12, alignItems: 'flex-start' }}>
              <span className="stack-s" style={{ gap: 0 }}>
                <b>{r.email}</b>
                <span className="muted">
                  {[r.name, `asked ${when(r.createdAt)} for ${r.requestedRole === 'admin' ? 'Admin' : 'Editor'}`].filter(Boolean).join(' · ')}
                </span>
                {r.note && <span>“{r.note}”</span>}
              </span>
            </div>
            <div className="row" style={{ alignItems: 'flex-end' }}>
              <Field label="Company" htmlFor={`sa-rc-${r.id}`}>
                <input id={`sa-rc-${r.id}`} className="input" list="sa-companies" value={p.company} onChange={(e) => setPick(r, { company: e.target.value })} />
              </Field>
              <div className="field">
                <span className="flabel">Role on {SITE}</span>
                <Seg options={ROLE_OPTS} value={p.role} onChange={(role) => setPick(r, { role })} label="Role" />
              </div>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run([r], true)}>
                Admit
              </button>
              <button type="button" className="btn btn-outline" style={{ color: '#d64545' }} disabled={busy} onClick={() => void run([r], false)}>
                Decline
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/* ---------- Members ---------- */

function MembersView({ members, userEmail, onChanged, onNotice }: { members: SiteMember[]; userEmail: string; onChanged: () => Promise<unknown>; onNotice: Notify }) {
  const [selected, setSelected] = useState<Array<string | number>>([])
  const [editId, setEditId] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const editing = members.find((m) => m.id === editId) ?? null
  const me = userEmail.trim().toLowerCase()

  /** Refuses a change that would leave this site with no admin. */
  function leavesNoAdmin(ids: string[], nextRole: UserRole | 'removed'): boolean {
    if (nextRole === 'admin') return false
    return !members.some((m) => m.role === 'admin' && !ids.includes(m.id))
  }

  async function setRole(ids: string[], role: UserRole) {
    if (leavesNoAdmin(ids, role)) {
      onNotice({ text: `${SITE} needs at least one admin. Make someone else an admin first.`, err: true })
      return
    }
    setBusy(true)
    onNotice(null)
    try {
      for (const m of members.filter((x) => ids.includes(x.id) && x.role !== role)) await updateSiteMember(m.id, { role })
      setSelected([])
    } catch (err) {
      onNotice({ text: 'Couldn’t change role: ' + errText(err), err: true })
    } finally {
      setBusy(false)
      await onChanged()
    }
  }

  async function remove(ids: string[]) {
    if (leavesNoAdmin(ids, 'removed')) {
      onNotice({ text: `${SITE} needs at least one admin. Make someone else an admin first.`, err: true })
      setConfirmRemove(null)
      return
    }
    setBusy(true)
    onNotice(null)
    try {
      for (const id of ids) await removeSiteMember(id)
      setSelected([])
      if (editId && ids.includes(editId)) setEditId(null)
    } catch (err) {
      onNotice({ text: 'Couldn’t remove: ' + errText(err), err: true })
    } finally {
      setConfirmRemove(null)
      setBusy(false)
      await onChanged()
    }
  }

  const columns: Column<SiteMember>[] = [
    {
      key: 'email',
      label: 'Person',
      render: (m) => (
        <span className="stack-s" style={{ gap: 0 }}>
          <span>
            {m.email}
            {m.email === me && <span className="muted"> (you)</span>}
          </span>
          {m.name && <span className="muted">{m.name}</span>}
        </span>
      ),
      sortValue: (m) => m.email,
    },
    { key: 'company', label: 'Company', render: (m) => m.company || <span className="muted">Unknown</span>, sortValue: (m) => m.company.toLowerCase() },
    { key: 'role', label: 'Role', render: (m) => (m.role === 'admin' ? 'Admin' : 'Editor'), sortValue: (m) => m.role },
    {
      key: 'edit',
      label: '',
      sortable: false,
      align: 'right',
      width: 72,
      render: (m) => (
        <button
          type="button"
          className="icon-btn"
          aria-label={`Edit ${m.email}`}
          onClick={(e) => {
            e.stopPropagation()
            setEditId(m.id)
          }}
        >
          <Icon name="edit" size={18} />
        </button>
      ),
    },
  ]

  return (
    <>
      <DataTable
        columns={columns}
        rows={members}
        getRowId={(m) => m.id}
        selectable
        selected={selected}
        onSelectionChange={setSelected}
        bulkActions={[
          { label: busy ? 'Working…' : 'Make admin', onClick: (ids) => void setRole(ids.map(String), 'admin') },
          { label: 'Make editor', onClick: (ids) => void setRole(ids.map(String), 'editor') },
          { label: `Remove from ${SITE}`, onClick: (ids) => setConfirmRemove(ids.map(String)) },
        ]}
        defaultSort={{ key: 'email', dir: 'asc' }}
        caption={`Members of ${SITE}`}
        empty={`Nobody is on ${SITE} yet. Invite someone, or admit a request.`}
      />

      {editing && (
        <EditMemberDrawer
          key={editing.id}
          member={editing}
          onClose={() => setEditId(null)}
          onSave={async (patch) => {
            if (patch.role !== editing.role && leavesNoAdmin([editing.id], patch.role)) throw new Error(`${SITE} needs at least one admin. Make someone else an admin first.`)
            if (patch.role !== editing.role || patch.company !== editing.company) await updateSiteMember(editing.id, { role: patch.role, company: patch.company.trim() })
            if (patch.name.trim() !== editing.name) await updateSiteMemberName(editing.email, patch.name)
            await onChanged()
          }}
          onRemove={() => setConfirmRemove([editing.id])}
        />
      )}

      {confirmRemove && (
        <Modal
          title={confirmRemove.length === 1 ? `Remove from ${SITE}?` : `Remove ${confirmRemove.length} people from ${SITE}?`}
          onClose={() => setConfirmRemove(null)}
          footer={
            <div className="row">
              <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setConfirmRemove(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" style={{ background: '#d64545', color: '#fff' }} disabled={busy} onClick={() => void remove(confirmRemove)}>
                {busy ? 'Removing…' : 'Remove'}
              </button>
            </div>
          }
        >
          <p style={{ margin: 0 }}>
            {members
              .filter((m) => confirmRemove.includes(m.id))
              .map((m) => (m.email === me ? `${m.email} (you)` : m.email))
              .join(', ')}{' '}
            will lose access to {SITE}. Any other sites they’re on are unchanged.
          </p>
        </Modal>
      )}
    </>
  )
}

function EditMemberDrawer({
  member,
  onClose,
  onSave,
  onRemove,
}: {
  member: SiteMember
  onClose: () => void
  onSave: (patch: { name: string; role: UserRole; company: string }) => Promise<void>
  onRemove: () => void
}) {
  const [name, setName] = useState(member.name)
  const [role, setRole] = useState<UserRole>(member.role)
  const [company, setCompany] = useState(member.company)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dirty = name.trim() !== member.name || role !== member.role || company.trim() !== member.company

  async function save() {
    setBusy(true)
    setError('')
    try {
      await onSave({ name, role, company })
      onClose()
    } catch (err) {
      setError('Couldn’t save: ' + errText(err))
      setBusy(false)
    }
  }

  return (
    <Drawer
      title={member.email}
      sub={`${member.role === 'admin' ? 'Admin' : 'Editor'} on ${SITE}${member.addedBy ? ` · added by ${member.addedBy}` : ''}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" style={{ marginRight: 'auto', color: '#d64545' }} disabled={busy} onClick={onRemove}>
            <Icon name="trash" size={16} />
            Remove from {SITE}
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
      <Field label="Name (same on every site)" htmlFor="sa-edit-name">
        <input id="sa-edit-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Company" htmlFor="sa-edit-company">
        <input id="sa-edit-company" className="input" list="sa-companies" value={company} onChange={(e) => setCompany(e.target.value)} />
      </Field>
      <div className="field">
        <span className="flabel">Role on {SITE}</span>
        <Seg options={ROLE_OPTS} value={role} onChange={setRole} label="Role" />
      </div>
      {error && <Notice warn>{error}</Notice>}
    </Drawer>
  )
}

/* ---------- Invite ---------- */

function InviteView({ members, onChanged, onNotice }: { members: SiteMember[]; onChanged: () => Promise<unknown>; onNotice: Notify }) {
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [company, setCompany] = useState('')
  const [role, setRole] = useState<UserRole>('editor')
  const [busy, setBusy] = useState(false)
  const [bulkOpen, setBulkOpen] = useState(false)

  async function invite() {
    const e = email.trim().toLowerCase()
    if (!EMAIL_RE.test(e)) {
      onNotice({ text: 'Enter a valid email address.', err: true })
      return
    }
    const existing = members.find((m) => m.email === e)
    if (existing) {
      onNotice({ text: `${e} is already on ${SITE} (${existing.role === 'admin' ? 'Admin' : 'Editor'}). Change their role on the Members tab.`, err: true })
      return
    }
    setBusy(true)
    onNotice(null)
    try {
      await upsertSiteMember({ email: e, name, role, company })
      const warn = await sendAccessEmail({ action: 'invited', projectKey: CURRENT_PROJECT, email: e })
      onNotice({ text: `${e} now has access to ${SITE} as ${role === 'admin' ? 'an admin' : 'an editor'}.` + (warn ? ` But ${warn}.` : ' They’ve been emailed.'), err: !!warn })
      setEmail('')
      setName('')
      setCompany('')
      setRole('editor')
      await onChanged()
    } catch (err) {
      onNotice({ text: 'Couldn’t invite: ' + errText(err), err: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack" style={{ maxWidth: 560 }}>
      <span className="muted">They get access to {SITE} straight away and are emailed a link. They sign in with this email address (Google or an emailed sign-in link).</span>
      <Field label="Email" htmlFor="sa-inv-email">
        <input id="sa-inv-email" className="input" type="email" autoComplete="off" placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Name (optional)" htmlFor="sa-inv-name">
        <input id="sa-inv-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Company" htmlFor="sa-inv-company">
        <input id="sa-inv-company" className="input" list="sa-companies" placeholder="Pick or type their company" value={company} onChange={(e) => setCompany(e.target.value)} />
      </Field>
      <div className="field">
        <span className="flabel">Role on {SITE}</span>
        <Seg options={ROLE_OPTS} value={role} onChange={setRole} label="Role" />
      </div>
      <div className="row">
        <button type="button" className="btn btn-primary" disabled={busy || !email.trim()} onClick={() => void invite()}>
          {busy ? 'Inviting…' : 'Send invite'}
        </button>
        <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setBulkOpen(true)}>
          Bulk add
        </button>
      </div>
      {bulkOpen && (
        <BulkAddModal
          onClose={() => setBulkOpen(false)}
          onAdd={async (entries) => {
            const res = await bulkAddSiteMembers(entries)
            await onChanged()
            return res
          }}
        />
      )}
    </div>
  )
}

function BulkAddModal({ onClose, onAdd }: { onClose: () => void; onAdd: (entries: ParsedLine[]) => Promise<{ added: string[]; skipped: string[] }> }) {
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
      const parts = [`Added ${added.length} to ${SITE}.`]
      if (skipped.length) parts.push(`Skipped ${skipped.length} already on ${SITE} (${skipped.join(', ')}), unchanged.`)
      if (invalidCount) parts.push(`Ignored ${invalidCount} line(s) with no valid email.`)
      parts.push('Bulk add doesn’t send emails.')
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
      title={`Bulk add to ${SITE}`}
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
          below applies). Paste straight from a spreadsheet; comma or tab separated both work. Everyone is added to {SITE} only, and anyone already on it is left untouched.
        </span>
        <Field label="People" htmlFor="sa-bulk">
          <textarea
            id="sa-bulk"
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
