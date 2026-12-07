import { useEffect, useRef, useState } from 'react'
import { CURRENT_PROJECT, PROJECTS, projectLabel, projectSiteName, setCurrentProject } from '../../../lib/project'
import type { ProjectKey } from '../../../lib/project'
import { Icon } from '../../../arclab/ui'
import type { Theme } from '../../../arclab/theme'

type TopbarProps = {
  userName: string | null
  userEmail: string | null
  userInitials: string
  userRole: string | null
  /** null = every project; otherwise only these (writes are restricted the same way by RLS). */
  allowedProjects: ProjectKey[] | null
  theme: Theme
  onToggleTheme: () => void
  onSignOut: () => void
}

/** Project button in the header: shows the current project and switches between allowed ones. */
function ProjectButton({ allowedProjects }: { allowedProjects: ProjectKey[] | null }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const options = allowedProjects === null ? PROJECTS : PROJECTS.filter((p) => allowedProjects.includes(p.key))
  const siteName = projectSiteName(CURRENT_PROJECT)

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const inner = (
    <>
      <span className="mono">{projectLabel(CURRENT_PROJECT)}</span>
      {siteName && (
        <span className="hdr-sub" style={{ fontWeight: 430 }}>
          {siteName}
        </span>
      )}
      {options.length > 1 && <Icon name="chevronDown" size={16} />}
    </>
  )

  if (options.length <= 1) {
    return (
      <span className="proj-btn btn" style={{ minHeight: 36, borderWidth: 1, borderStyle: 'solid', cursor: 'default' }}>
        {inner}
      </span>
    )
  }
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        type="button"
        className="proj-btn btn"
        style={{ minHeight: 36, borderWidth: 1, borderStyle: 'solid' }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Switch project, current ${projectLabel(CURRENT_PROJECT)}`}
        onClick={() => setOpen((v) => !v)}
      >
        {inner}
      </button>
      {open && (
        <div className="proj-menu" role="listbox" aria-label="Projects">
          {options.map((p) => (
            <button
              key={p.key}
              type="button"
              role="option"
              aria-selected={p.key === CURRENT_PROJECT}
              className={'proj-opt' + (p.key === CURRENT_PROJECT ? ' on' : '')}
              onClick={() => {
                setOpen(false)
                setCurrentProject(p.key)
              }}
            >
              <span className="mono">{p.label}</span>
              {p.siteName && <span className="muted">{p.siteName}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function UserButton({ name, email, initials, role, onSignOut }: { name: string | null; email: string | null; initials: string; role: string | null; onSignOut: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])
  const roleLabel = role === 'admin' ? 'Admin' : 'Editor'
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        type="button"
        aria-label={`Signed in as ${name ?? email ?? ''}, ${roleLabel}`}
        aria-haspopup="menu"
        aria-expanded={open}
        className="avatar"
        onClick={() => setOpen((v) => !v)}
        style={{ width: 36, height: 36, borderRadius: 9999, border: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'Roboto, sans-serif' }}
      >
        {initials}
      </button>
      {open && (
        <div className="proj-menu user-menu" role="menu">
          <div style={{ padding: '8px 10px 10px', display: 'flex', flexDirection: 'column', gap: 2 }}>
            <b style={{ fontSize: 14 }}>{name}</b>
            <span className="muted">{email}</span>
            <span className="muted">{roleLabel}</span>
          </div>
          <button type="button" role="menuitem" className="proj-opt" onClick={onSignOut}>
            <Icon name="logout" size={18} />
            Log out
          </button>
        </div>
      )}
    </div>
  )
}

/** The app header from the ArcLab redesign: brand, project button, CriticalArc mark, theme toggle, user. */
export default function Topbar({ userName, userEmail, userInitials, userRole, allowedProjects, theme, onToggleTheme, onSignOut }: TopbarProps) {
  const dark = theme === 'dark'
  const themeLabel = dark ? 'Switch to light mode' : 'Switch to dark mode'
  return (
    <header className="app-header" style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '8px 24px', minHeight: 64, flexWrap: 'wrap', position: 'sticky', top: 0, zIndex: 30 }}>
      <a className="brand" href="/" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none' }}>
        <img className="brand-logo" src="/icon.svg" alt="" />
        <span style={{ fontSize: 20, fontWeight: 600, lineHeight: 1.5 }}>ArcSite</span>
      </a>
      <ProjectButton allowedProjects={allowedProjects} />
      <div style={{ flexGrow: 1 }} />
      <span className="ca-word hide-phone" role="img" aria-label="CriticalArc">
        Critical<b>Arc</b>
      </span>
      <button type="button" className="icon-btn theme-btn" aria-label={themeLabel} title={themeLabel} onClick={onToggleTheme}>
        <Icon name={dark ? 'sun' : 'moon'} />
      </button>
      <UserButton name={userName} email={userEmail} initials={userInitials} role={userRole} onSignOut={onSignOut} />
    </header>
  )
}
