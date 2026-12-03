import { NavLink } from 'react-router-dom'
import { hasCapability, type Capability } from '../../../lib/project'
import { MODULES, type ModuleId } from '../../../arclab/modules'
import { Icon } from '../../../arclab/ui'

/** Modules that need a project capability (see src/lib/project.ts) to show at all. */
const REQUIRES: Partial<Record<ModuleId, Capability>> = {
  checklists: 'cxAlloyActions',
  issues: 'cxAlloyActions',
  tamperseals: 'siteLogging',
  rtft: 'siteLogging',
}

type Props = {
  /** Per-module visibility: Settings → "Modules and tabs" switches, plus the per-project module
   * toggles (Joint Packs, Asset Attributes, NETA Tracker). Dashboard and Settings always show. */
  visible: Partial<Record<ModuleId, boolean>>
  onSignOut: () => void
}

/**
 * The ArcLab nav rail: a 64px icon rail that widens to show labels on hover or keyboard focus,
 * and becomes a scrolling bottom bar on phones. Project switching, Settings and Log out sit in
 * its footer.
 */
export default function Sidebar({ visible, onSignOut }: Props) {
  const items = MODULES.filter((m) => m.id !== 'settings')
    .filter((m) => !REQUIRES[m.id] || hasCapability(REQUIRES[m.id]!))
    .filter((m) => m.id === 'dashboard' || visible[m.id] !== false)
  const settings = MODULES.find((m) => m.id === 'settings')!
  const cls = ({ isActive }: { isActive: boolean }) => 'nav-link' + (isActive ? ' active' : '')
  return (
    <div className="nav-rail" style={{ position: 'sticky', top: 64, left: 0, flex: 'none', width: 64, alignSelf: 'flex-start', height: 'calc(100vh - 64px)', zIndex: 20 }}>
      <nav className="app-nav" aria-label="Modules" style={{ position: 'absolute', top: 0, left: 0, bottom: 0, padding: '16px 10px', display: 'flex', flexDirection: 'column', gap: 4, overflowX: 'hidden', overflowY: 'auto' }}>
        <span className="lbl" style={{ padding: '0 12px 8px' }}>
          Modules
        </span>
        {items.map((m) => (
          <NavLink key={m.id} to={m.path} end={m.path === '/'} className={cls} title={m.label}>
            <Icon name={m.icon} />
            <span>{m.label}</span>
          </NavLink>
        ))}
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
    </div>
  )
}
