import { useState } from 'react'
import type { ProjectKey } from '../../../lib/project'
import { useTheme } from '../../../arclab/theme'
import { Icon } from '../../../arclab/ui'
import ProjectCards from './ProjectCards'
import { RequestAccessModal } from './RequestAccess'

type Props = {
  /** The sites this person is a member of (ARC-838: there's no "every site" access). Always length > 1: useCurrentUser only shows
   * this page at all when there's a real choice to make. */
  options: ProjectKey[]
  /** Pre-highlighted as "Last used" — CURRENT_PROJECT if it's one of `options`, else options[0]. */
  defaultKey: ProjectKey
  onChoose: (key: ProjectKey) => void
  onSignOut: () => void
}

/**
 * "Choose a project" (ArcLab redesign "ProjectPicker"), shown once per browser session right after
 * sign-in for anyone who can reach more than one project (see PROJECT_CONFIRMED_KEY in
 * useCurrentUser.ts). Picking a project other than CURRENT_PROJECT reloads the page (see
 * confirmProject in useCurrentUser.ts); picking the current one continues straight into the app.
 */
export default function ProjectPickerPage({ options, defaultKey, onChoose, onSignOut }: Props) {
  const [theme, setTheme] = useTheme()
  const dark = theme === 'dark'
  const themeLabel = dark ? 'Switch to light mode' : 'Switch to dark mode'
  const [requesting, setRequesting] = useState(false)
  return (
    <div style={{ minHeight: '100vh', background: 'var(--neutrals-lightmode-light-mode-Page)', color: 'var(--neutrals-lightmode-light-mode-Textprimary)', fontFamily: "'Roboto', sans-serif", display: 'flex', flexDirection: 'column' }}>
      <header className="app-header" style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '8px 24px', minHeight: 64 }}>
        <span className="brand" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img className="brand-logo" src="/icon.svg" alt="" />
          <span style={{ fontSize: 20, fontWeight: 600, lineHeight: 1.5 }}>ArcSite</span>
        </span>
        <div style={{ flexGrow: 1 }} />
        <span className="ca-word hide-phone" role="img" aria-label="CriticalArc">
          Critical<b>Arc</b>
        </span>
        <button type="button" className="icon-btn theme-btn" aria-label={themeLabel} title={themeLabel} onClick={() => setTheme(dark ? 'light' : 'dark')}>
          <Icon name={dark ? 'sun' : 'moon'} />
        </button>
      </header>
      <main className="app-main" style={{ width: '100%', maxWidth: 1120, margin: '0 auto', padding: '48px 24px', display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div className="stack-s">
          <h1 style={{ margin: 0, fontSize: 32, fontWeight: 600, lineHeight: 1.5 }}>Choose a project</h1>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            To-Dos, teams, submittals, settings and workflows are kept separately per project. Modules a project isn’t wired for are hidden.
          </p>
        </div>
        <ProjectCards options={options} currentKey={defaultKey} currentLabel="Last used" onChoose={onChoose} />
        <div className="row">
          <button type="button" className="btn btn-outline" onClick={() => setRequesting(true)}>
            Request access to another site
          </button>
          <button type="button" className="link-btn" onClick={onSignOut}>
            Sign out
          </button>
        </div>
        {requesting && <RequestAccessModal memberOf={options} defaultName="" onClose={() => setRequesting(false)} />}
      </main>
    </div>
  )
}
