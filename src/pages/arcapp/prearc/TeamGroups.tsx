import { useState } from 'react'
import type { PersonOption } from '../../../lib/api'
import { CATALOG, CONTACT_ONLY, EMAIL_RE, OPTIONAL_GROUPS, ROLE_DESC, plural, whoColor, whoLabel } from './core'
import type { Member } from './core'
import type { PreArcProps } from './shared'

/** "Team members by group": a people picker per group (ArcSite's authorized users, or a name as
 * typed), and email-only contacts for the External team. */
/** Shown in the help text; the server's PREARC_INTERNAL_DOMAINS decides (criticalarccx.com by default). */
const INTERNAL_HINT = '@criticalarccx.com'

export default function TeamGroups(props: PreArcProps) {
  const { m, store } = props
  return (
    <section className="surface stack" aria-labelledby="pa-team-h">
      <div className="between" style={{ flexWrap: 'wrap', gap: 8, alignItems: 'flex-start' }}>
        <div className="stack-s">
          <h2 id="pa-team-h" className="h2">
            Team members by group
          </h2>
          <span className="muted">
            Tasks owned by a group go to the people listed here. Everyone added to a group (not External contacts) is given ArcSite access to this project. New people need a{' '}
            {INTERNAL_HINT} email address; anyone else is added by an ArcSite admin in Settings.
          </span>
        </div>
        <button
          type="button"
          className="btn btn-outline"
          disabled={!!store.busy}
          title="Give everyone in the groups and the initial site team access to this project, and list anyone who couldn't be added"
          onClick={() => void store.runAutomation({ action: 'access' }, 'access')}
        >
          Check ArcSite access
        </button>
      </div>
      {m.roleKeys.map((w, i) => (
        <Group key={w} {...props} w={w} idx={i} />
      ))}
    </section>
  )
}

function Group({ store, m, directory, w, idx }: PreArcProps & { w: string; idx: number }) {
  const [draft, setDraft] = useState('')
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const [emailErr, setEmailErr] = useState('')
  const people = m.ppl(w)
  const contact = CONTACT_ONLY.indexOf(w) >= 0
  const opt = OPTIONAL_GROUPS.indexOf(w) >= 0
  const n = CATALOG.filter((d) => !d.pim && d.who.indexOf(w) >= 0 && m.needed(d.id)).length
  const label = whoLabel(w) + (contact ? ' contacts' : '')
  const listId = 'pa-dd-' + idx

  const add = (person: Member) => {
    const name = person.name.trim()
    if (!name || people.some((p) => p.name === name || (!!person.email && (p.email || '').toLowerCase() === person.email.toLowerCase()))) {
      setDraft('')
      return
    }
    // Once the new member is saved, the server gives them ArcSite access to this project and sends
    // the "Welcome email" (if that automation is on). It reads the group from the database, so it
    // runs after the save. External contacts get neither.
    const welcome = !contact && person.email ? () => void store.runAutomation({ action: 'welcome', group: w, name }, 'welcome') : undefined
    store.setMembers(w, people.concat([person.email ? { name, email: person.email } : { name }]), welcome)
    setDraft('')
    setOpen(false)
  }
  const remove = (p: Member) => store.setMembers(w, people.filter((x) => x.name !== p.name))

  const txt = draft.trim().toLowerCase()
  const matches = directory
    .filter((u) => !people.some((p) => (p.email || '').toLowerCase() === u.email.toLowerCase() || p.name === (u.name || u.email)))
    .filter((u) => !txt || (u.name || '').toLowerCase().indexOf(txt) >= 0 || u.email.toLowerCase().indexOf(txt) >= 0)
    .slice(0, 8)
  const h = Math.min(hi, Math.max(0, matches.length - 1))
  const pickUser = (u: PersonOption) => add({ name: u.name || u.email, email: u.email })
  /** A typed name: use the directory entry if it matches exactly, else the name (or email) as typed. */
  const addTyped = () => {
    const t = draft.trim()
    if (!t) return
    const exact = directory.find((u) => (u.name || '').toLowerCase() === t.toLowerCase() || u.email.toLowerCase() === t.toLowerCase())
    if (exact) return pickUser(exact)
    add(EMAIL_RE.test(t) ? { name: t, email: t } : { name: t })
  }
  const addEmail = () => {
    const t = draft.trim()
    if (!EMAIL_RE.test(t)) {
      setEmailErr(t ? 'Enter a full email address, like name@company.com.' : 'Enter an email address.')
      return
    }
    setEmailErr('')
    add({ name: t, email: t })
  }

  return (
    <div className="stack-s" style={{ padding: '10px 0', borderTop: '1px solid var(--neutrals-lightmode-light-mode-Subtle)' }}>
      <div className="between" style={{ flexWrap: 'wrap', gap: 6 }}>
        <span className="pa-own">
          <i style={{ background: whoColor(w) }} />
          {label}
        </span>
        <span className="muted">{contact ? 'Optional · for reference only: not assigned tasks or added to the project' : plural(n, 'task') + (opt ? ' · optional' : '')}</span>
      </div>
      <span className="muted" style={{ fontSize: 12.5 }}>
        {ROLE_DESC[w] || ''}
      </span>
      <div className="row" style={{ gap: 6 }}>
        {people.map((p) => (
          <span key={p.name} className="chip" title={p.email || (contact ? 'No email on file' : 'No email on file, so this person cannot be given ArcSite access')}>
            {p.name}{' '}
            <button type="button" className="mini-btn" style={{ padding: '0 6px', minHeight: 20 }} aria-label={'Remove ' + p.name + ' from ' + label} onClick={() => remove(p)}>
              ×
            </button>
          </span>
        ))}
        {!people.length && <span className="muted">{opt ? 'Optional. No one needs to be named.' : 'No one yet'}</span>}
      </div>
      <div className="row" style={{ gap: 6 }}>
        {contact ? (
          <div style={{ flex: '1 1 180px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <input
              className="input"
              type="email"
              style={{ width: '100%' }}
              autoComplete="off"
              aria-label={'Email address for ' + label}
              aria-invalid={!!emailErr}
              placeholder="name@company.com"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addEmail()
                }
              }}
            />
            {emailErr && (
              <span className="pa-err" role="alert" style={{ fontSize: 12 }}>
                {emailErr}
              </span>
            )}
          </div>
        ) : (
          <div style={{ position: 'relative', flex: '1 1 180px', minWidth: 0 }}>
            <input
              className="input"
              style={{ width: '100%' }}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={open}
              aria-controls={listId}
              autoComplete="off"
              aria-label={'Add a person to ' + label}
              placeholder="Type or pick a name"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value)
                setOpen(true)
                setHi(0)
              }}
              onFocus={() => setOpen(true)}
              onClick={() => setOpen(true)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setOpen(true)
                  setHi(Math.min(h + 1, Math.max(0, matches.length - 1)))
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setHi(Math.max(0, h - 1))
                } else if (e.key === 'Escape') setOpen(false)
                else if (e.key === 'Enter') {
                  e.preventDefault()
                  if (open && matches.length) pickUser(matches[h])
                  else addTyped()
                }
              }}
            />
            {open && (
              <>
                <button type="button" className="dd-back" tabIndex={-1} aria-label="Close the list" onClick={() => setOpen(false)} />
                <div className="dd-pop pa-ddpop" id={listId} role="listbox" aria-label="People">
                  <div className="dd-list" style={{ paddingTop: 6 }}>
                    {matches.map((u, k) => (
                      <button key={u.id} type="button" className={'dd-opt' + (k === h ? ' hl' : '')} role="option" aria-selected={k === h} tabIndex={-1} onClick={() => pickUser(u)}>
                        <span className="pa-avatar" aria-hidden="true">
                          {u.name}
                        </span>
                        <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                          <span>{u.name || u.email}</span>
                          <span className="muted" style={{ fontSize: 12 }}>
                            {u.email}
                          </span>
                        </span>
                      </button>
                    ))}
                    {!matches.length && (
                      <span className="muted" style={{ padding: 8 }}>
                        {txt ? 'No one matches. Press Add to use the name as typed.' : 'Everyone in ArcSite is already in this group.'}
                      </span>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
        <button type="button" className="btn btn-outline" onClick={contact ? addEmail : addTyped}>
          Add
        </button>
      </div>
    </div>
  )
}
