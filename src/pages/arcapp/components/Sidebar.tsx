import { useEffect, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { hasCapability, type Capability } from '../../../lib/project'
import { MODULES, type ModuleDef, type ModuleId } from '../../../arclab/modules'
import { Icon } from '../../../arclab/ui'

/** Modules that need a project capability (see src/lib/project.ts) to show at all. */
const REQUIRES: Partial<Record<ModuleId, Capability>> = {
  checklists: 'cxAlloyActions',
  issues: 'cxAlloyActions',
  tamperseals: 'siteLogging',
  rtft: 'siteLogging',
}

/** Always in the phone bottom bar (when the project shows them); every other module is under More. */
const PHONE_PINNED: ModuleId[] = ['dashboard', 'activities', 'todo']

type Props = {
  /** Per-module visibility: Settings → "Modules and tabs" switches, plus the per-project module
   * toggles (Joint Packs, Asset Attributes, NETA Tracker). Dashboard and Settings always show. */
  visible: Partial<Record<ModuleId, boolean>>
  onSignOut: () => void
}

function isCurrent(m: ModuleDef, pathname: string) {
  return m.path === '/' ? pathname === '/' : pathname === m.path || pathname.startsWith(m.path + '/')
}

/**
 * The ArcLab nav rail: a 64px icon rail that widens to show labels on hover or keyboard focus.
 * Project switching, Settings and Log out sit in its footer.
 *
 * On phones (ARC-839) it is a bottom bar with Dashboard, Activities, To-Do, the open module when
 * it is not one of those, and More. More opens a sheet with every module, Switch project,
 * Settings and Log out, so nothing hides off the side of a scrolling bar.
 */
export default function Sidebar({ visible, onSignOut }: Props) {
  const { pathname } = useLocation()
  const [more, setMore] = useState(false)
  const items = MODULES.filter((m) => m.id !== 'settings')
    .filter((m) => !REQUIRES[m.id] || hasCapability(REQUIRES[m.id]!))
    .filter((m) => m.id === 'dashboard' || visible[m.id] !== false)
  const settings = MODULES.find((m) => m.id === 'settings')!
  const cls = ({ isActive }: { isActive: boolean }) => 'nav-link' + (isActive ? ' active' : '')
  const pinned = (m: ModuleDef) => PHONE_PINNED.includes(m.id) || isCurrent(m, pathname)
  const moreHasCurrent = !items.some((m) => isCurrent(m, pathname))

  // Close the sheet when the screen changes, and on Escape.
  useEffect(() => setMore(false), [pathname])
  useEffect(() => {
    if (!more) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMore(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [more])

  return (
    <div className="nav-rail" style={{ position: 'sticky', top: 64, left: 0, flex: 'none', width: 64, alignSelf: 'flex-start', height: 'calc(100vh - 64px)', zIndex: 20 }}>
      <nav className="app-nav" aria-label="Modules" style={{ position: 'absolute', top: 0, left: 0, bottom: 0, padding: '16px 10px', display: 'flex', flexDirection: 'column', gap: 4, overflowX: 'hidden', overflowY: 'auto' }}>
        <span className="lbl" style={{ padding: '0 12px 8px' }}>
          Modules
        </span>
        {items.map((m) => (
          <NavLink key={m.id} to={m.path} end={m.path === '/'} className={(s) => cls(s) + (pinned(m) ? ' nav-pin' : '')} title={m.label}>
            <Icon name={m.icon} />
            <span>{m.label}</span>
          </NavLink>
        ))}
        <button
          type="button"
          className={'nav-link nav-more' + (more || moreHasCurrent ? ' active' : '')}
          aria-haspopup="dialog"
          aria-expanded={more}
          onClick={() => setMore(!more)}
        >
          <Icon name="grid" />
          <span>More</span>
        </button>
        <div className="nav-foot" style={{ marginTop: 'auto', paddingTop: 16, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <NavLink to="/projects" className={cls} title="Switch project">
            <Icon name="switch" />
            <span>Switch project</span>
          </NavLink>
          <NavLink to={settings.path} className={cls} title="Settings">
            <Icon name="settings" />
            <span>Settings</span>
          </NavLink>
          <a
            className="nav-link"
            href="/"
            title="Log out"
            onClick={(e) => {
              e.preventDefault()
              onSignOut()
            }}
          >
            <Icon name="logout" />
            <span>Log out</span>
          </a>
        </div>
      </nav>
      {more && (
        <>
          <div className="nav-sheet-back" onClick={() => setMore(false)} />
          <div className="nav-sheet" role="dialog" aria-label="All modules">
            <div className="nav-sheet-head">
              <span className="lbl">Modules</span>
              <button type="button" className="icon-btn" aria-label="Close" onClick={() => setMore(false)}>
                <Icon name="close" />
              </button>
            </div>
            <div className="nav-sheet-grid">
              {items.map((m) => (
                <NavLink key={m.id} to={m.path} end={m.path === '/'} className={({ isActive }) => 'nav-tile' + (isActive ? ' active' : '')} onClick={() => setMore(false)}>
                  <Icon name={m.icon} />
                  <span>{m.label}</span>
                </NavLink>
              ))}
            </div>
            <div className="nav-sheet-foot">
              <NavLink to="/projects" className={({ isActive }) => 'nav-row' + (isActive ? ' active' : '')} onClick={() => setMore(false)}>
                <Icon name="switch" size={18} />
                <span>Switch project</span>
              </NavLink>
              <NavLink to={settings.path} className={({ isActive }) => 'nav-row' + (isActive ? ' active' : '')} onClick={() => setMore(false)}>
                <Icon name="settings" size={18} />
                <span>Settings</span>
              </NavLink>
              <a
                className="nav-row"
                href="/"
                onClick={(e) => {
                  e.preventDefault()
                  setMore(false)
                  onSignOut()
                }}
              >
                <Icon name="logout" size={18} />
                <span>Log out</span>
              </a>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
