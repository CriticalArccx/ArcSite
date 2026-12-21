import { useEffect, useState } from 'react'
import { getMyAccessRequests, requestSiteAccess, withdrawAccessRequest } from '../../../lib/api'
import type { AccessRequest, UserRole } from '../../../lib/api'
import { PROJECTS, projectLabel, projectSiteName } from '../../../lib/project'
import type { ProjectKey } from '../../../lib/project'
import { useTheme } from '../../../arclab/theme'
import { Card, Field, Icon, Modal, Notice, Seg } from '../../../arclab/ui'

const ROLE_OPTS: Array<{ value: UserRole; label: string }> = [
  { value: 'editor', label: 'Editor' },
  { value: 'admin', label: 'Admin' },
]

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function siteText(key: ProjectKey): string {
  const site = projectSiteName(key)
  return site ? `${projectLabel(key)} · ${site}` : projectLabel(key)
}

/**
 * ARC-838: ask to join a site, like LaunchPad's access request. The request goes to that site's
 * admins (Settings → Access → Pending requests, plus an email). Also lists this person's own
 * pending requests so they can see what's waiting and withdraw one.
 */
export function RequestAccessForm({ memberOf, defaultName }: { memberOf: ProjectKey[]; defaultName: string }) {
  const [mine, setMine] = useState<AccessRequest[] | null>(null)
  const [site, setSite] = useState<ProjectKey>('')
  const [name, setName] = useState(defaultName)
  const [company, setCompany] = useState('')
  const [role, setRole] = useState<UserRole>('editor')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null)

  const reload = () =>
    void getMyAccessRequests()
      .then(setMine)
      .catch(() => setMine([]))
  useEffect(reload, [])

  const pendingKeys = new Set((mine ?? []).map((r) => r.projectKey))
  const options = PROJECTS.filter((p) => !memberOf.includes(p.key) && !pendingKeys.has(p.key))

  async function submit() {
    if (!site) {
      setMsg({ text: 'Pick the site you need.', err: true })
      return
    }
    if (!company.trim()) {
      setMsg({ text: 'Enter your company.', err: true })
      return
    }
    setBusy(true)
    setMsg(null)
    try {
      const warn = await requestSiteAccess({ projectKey: site, name, company, role, note })
      setMsg({
        text: `Request sent for ${projectLabel(site)}. You’ll get an email when an admin of that site admits you.` + (warn ? ` (Their admins weren’t emailed: ${warn}.)` : ''),
        err: false,
      })
      setSite('')
      setNote('')
      reload()
    } catch (err) {
      setMsg({ text: 'Couldn’t send the request: ' + errText(err), err: true })
    } finally {
      setBusy(false)
    }
  }

  async function withdraw(r: AccessRequest) {
    try {
      await withdrawAccessRequest(r.id)
      reload()
    } catch (err) {
      setMsg({ text: 'Couldn’t withdraw: ' + errText(err), err: true })
    }
  }

  return (
    <div className="stack">
      {mine && mine.length > 0 && (
        <div className="stack-s">
          <span className="flabel">Waiting for an admin</span>
          {mine.map((r) => (
            <div key={r.id} className="between" style={{ gap: 12 }}>
              <span>
                <b>{siteText(r.projectKey)}</b> <span className="muted">as {r.requestedRole === 'admin' ? 'Admin' : 'Editor'}</span>
              </span>
              <button type="button" className="link-btn" onClick={() => void withdraw(r)}>
                Withdraw
              </button>
            </div>
          ))}
        </div>
      )}
      {options.length === 0 ? (
        <Notice>There are no other sites to ask for{mine && mine.length ? ' right now' : ''}.</Notice>
      ) : (
        <>
          <Field label="Site" htmlFor="ra-site">
            <select id="ra-site" className="input" value={site} onChange={(e) => setSite(e.target.value)}>
              <option value="">Choose a site…</option>
              {options.map((p) => (
                <option key={p.key} value={p.key}>
                  {siteText(p.key)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Your name" htmlFor="ra-name">
            <input id="ra-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Company" htmlFor="ra-company">
            <input id="ra-company" className="input" value={company} placeholder="e.g. CriticalArc" onChange={(e) => setCompany(e.target.value)} />
          </Field>
          <div className="field">
            <span className="flabel">Access you need</span>
            <Seg options={ROLE_OPTS} value={role} onChange={setRole} label="Access you need" />
          </div>
          <Field label="Note for the admin (optional)" htmlFor="ra-note">
            <input id="ra-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <button type="button" className="btn btn-primary" disabled={busy || !site} onClick={() => void submit()}>
            {busy ? 'Sending…' : 'Request access'}
          </button>
        </>
      )}
      {msg && (msg.err ? <Notice warn>{msg.text}</Notice> : <Notice>{msg.text}</Notice>)}
    </div>
  )
}

/** For someone already on some sites: the same form in a dialog. */
export function RequestAccessModal({ memberOf, defaultName, onClose }: { memberOf: ProjectKey[]; defaultName: string; onClose: () => void }) {
  return (
    <Modal
      title="Request access to another site"
      onClose={onClose}
      width={520}
      footer={
        <button type="button" className="btn btn-outline" onClick={onClose}>
          Close
        </button>
      }
    >
      <RequestAccessForm memberOf={memberOf} defaultName={defaultName} />
    </Modal>
  )
}

/**
 * Shown instead of the app to someone signed in who isn't on any site yet (useCurrentUser's
 * `needsAccess`). Before ARC-838 they were signed straight back out.
 */
export default function RequestAccessPage({ email, name, onSignOut, onRecheck }: { email: string; name: string; onSignOut: () => void; onRecheck: () => void }) {
  const [theme, setTheme] = useTheme()
  const dark = theme === 'dark'
  const themeLabel = dark ? 'Switch to light mode' : 'Switch to dark mode'
  return (
    <div style={{ minHeight: '100vh', background: 'var(--neutrals-lightmode-light-mode-Page)', color: 'var(--neutrals-lightmode-light-mode-Textprimary)', fontFamily: "'Roboto', sans-serif", display: 'flex', flexDirection: 'column' }}>
      <header className="app-header" style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '8px 24px', minHeight: 64 }}>
        <span className="brand" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img className="brand-logo" src="/icon.svg" alt="" />
          <span style={{ fontSize: 20, fontWeight: 600, lineHeight: 1.5 }}>ArcSite</span>
        </span>
        <div style={{ flexGrow: 1 }} />
        <button type="button" className="icon-btn theme-btn" aria-label={themeLabel} title={themeLabel} onClick={() => setTheme(dark ? 'light' : 'dark')}>
          <Icon name={dark ? 'sun' : 'moon'} />
        </button>
      </header>
      <main className="app-main" style={{ width: '100%', maxWidth: 560, margin: '0 auto', padding: '48px 24px', display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div className="stack-s">
          <h1 style={{ margin: 0, fontSize: 32, fontWeight: 600, lineHeight: 1.5 }}>Request access</h1>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            You’re signed in as <b>{email}</b>, but you aren’t on any site yet. Ask for the site you work on; its admins will admit you.
          </p>
        </div>
        <Card style={{ display: 'block' }}>
          <RequestAccessForm memberOf={[]} defaultName={name} />
        </Card>
        <div className="row">
          <button type="button" className="btn btn-outline" onClick={onRecheck}>
            I’ve been admitted
          </button>
          <button type="button" className="link-btn" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      </main>
    </div>
  )
}
