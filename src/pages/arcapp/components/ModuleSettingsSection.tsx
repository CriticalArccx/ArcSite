import { useState } from 'react'
import { Icon } from '../../../arclab/ui'

/**
 * Collapsed-by-default "Settings" drawer embedded at the top of a module's own page (Checklists,
 * Issues, Joint Packs, NETA Tracker, Submittals) — added 2026-10-26 when most per-module settings
 * moved out of the single Settings tab into the module they actually configure, leaving only
 * cross-cutting/app-wide things (CxAlloy project override, each module's own enable/disable
 * toggle, Workflows, Authorized Users) there. Same collapse-by-default pattern TeamsManager's
 * "Manage" button already uses, so this reads as the same kind of control everywhere it appears.
 * Visible to everyone (an editor can see what's configured), same "Only admins can change
 * settings." messaging on each control inside as the old Settings tab had — this wrapper itself
 * doesn't gate anything, the Field/ToggleField/etc. controls inside already do via their own
 * `canEdit` prop.
 */
type Props = {
  children: React.ReactNode
  /** Controlled open state, for a page that needs to jump straight to its own Settings section
   * (e.g. Joint Packs' "no destination folder set" notice expanding it instead of navigating
   * away) — omit to just manage its own collapsed-by-default state, the common case. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

export default function ModuleSettingsSection({ children, open: openProp, onOpenChange }: Props) {
  const [openState, setOpenState] = useState(false)
  const open = openProp ?? openState
  const setOpen = onOpenChange ?? setOpenState
  return (
    <div className="surface" style={{ padding: 0 }}>
      <button
        type="button"
        className="grp-head"
        style={{ minHeight: 52, padding: '0 20px', borderRadius: 12 }}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <span className={'caret' + (open ? ' open' : '')}>
          <Icon name="chevronRight" size={16} />
        </span>
        <Icon name="settings" size={18} />
        Module settings
      </button>
      {open && (
        <div className="stack" style={{ padding: '4px 20px 20px', borderTop: '1px solid var(--neutrals-lightmode-light-mode-Subtle)' }}>
          {children}
        </div>
      )}
    </div>
  )
}
