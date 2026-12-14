import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom'
import type { ShellContext } from '../ShellContext'
import { CURRENT_PROJECT, PROJECTS, PROJECT_KEY_PATTERN, canCreateProjects, setCurrentProject } from '../../../lib/project'
import { DRAFT_SETTING_DEFAULTS, checkProjectSetup, getProjectSettings, saveProject, validateDraft, type ProjectDraft, type SetupChecks } from '../../../lib/projectRegistry'
import { Card, Field, Icon, Notice, PageBand, Switch } from '../../../arclab/ui'
import ProjectSetupCard from '../components/ProjectSetupCard'

/**
 * ARC-756: Projects → New project (/projects/new) and a project's setup (/projects/:key/setup).
 * Collects everything a site needs in ArcSite — key, names, which CxAlloy/site-logging pieces
 * its Apps Script and tables support, modules and their scripts, tabs shown, Chat webhook — and
 * saves it as an arcapp_projects row plus its arcapp_settings. The setup card beside the form
 * fills in as you go and checks what must exist outside ArcSite. Only the project creator
 * (PROJECT_CREATOR_EMAIL) can open it; the database enforces the same.
 */

const TABS: Array<{ key: string; label: string }> = [
  { key: 'show_prearc', label: 'Pre-Arc' },
  { key: 'show_todo', label: 'To-Do' },
  { key: 'show_milestones', label: 'Deliverables' },
  { key: 'show_schedule', label: 'Activities' },
  { key: 'show_checklists', label: 'Checklists' },
  { key: 'show_issues', label: 'Issues' },
  { key: 'show_submittals', label: 'Submittals' },
  { key: 'show_lessons_learned', label: 'Lessons Learned' },
  { key: 'show_tamper_seals', label: 'Tamper Seals' },
  { key: 'show_rtft', label: 'RTFT' },
  { key: 'show_equipment_tracker', label: 'Equipment Tracker' },
]

function emptyDraft(): ProjectDraft {
  return { key: '', label: '', siteName: '', capabilities: { siteLogging: false, cxAlloyActions: false }, settings: { ...DRAFT_SETTING_DEFAULTS } }
}

function Section({ title, desc, children }: { title: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <Card style={{ display: 'block' }}>
      <div className="stack-s" style={{ padding: 4 }}>
        <h2 className="h2">{title}</h2>
        {desc && <span className="muted">{desc}</span>}
        {children}
      </div>
    </Card>
  )
}

function Toggle({ label, desc, on, onChange }: { label: string; desc?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="between" style={{ gap: 12, padding: '6px 0', flexWrap: 'nowrap' }}>
      <span className="stack-s" style={{ gap: 0 }}>
        <span style={{ fontWeight: 500 }}>{label}</span>
        {desc && <span className="muted">{desc}</span>}
      </span>
      <Switch on={on} onChange={onChange} label={label} />
    </div>
  )
}

export default function ProjectSetupPage() {
  const ctx = useOutletContext<ShellContext>()
  const navigate = useNavigate()
  const location = useLocation()
  const params = useParams<{ key?: string }>()
  const editKey = params.key ?? null
  const isNew = editKey === null
  const existing = editKey ? PROJECTS.find((p) => p.key === editKey) : undefined

  const [draft, setDraft] = useState<ProjectDraft>(emptyDraft)
  const [loading, setLoading] = useState(!isNew)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // Set after Create project, which reopens this page on the project's setup address.
  const [savedMsg, setSavedMsg] = useState(() => (location.state as { created?: string } | null)?.created ?? '')
  const [checks, setChecks] = useState<SetupChecks | null>(null)
  const [checking, setChecking] = useState(false)
  const checkRun = useRef(0)

  // Editing: start from the project's saved row and settings.
  useEffect(() => {
    if (isNew || !existing) return
    let cancelled = false
    getProjectSettings(existing.key)
      .then((settings) => {
        if (cancelled) return
        setDraft({ key: existing.key, label: existing.label, siteName: existing.siteName, capabilities: { ...existing.capabilities }, settings })
      })
      .catch((e) => !cancelled && setError('Couldn’t load this project’s settings: ' + (e instanceof Error ? e.message : String(e))))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editKey])

  // The card's outside-ArcSite checks, re-run shortly after the key changes.
  function runChecks(key: string) {
    if (!PROJECT_KEY_PATTERN.test(key)) {
      setChecks(null)
      return
    }
    const n = ++checkRun.current
    setChecking(true)
    checkProjectSetup(key)
      .then((c) => n === checkRun.current && setChecks(c))
      .catch(() => n === checkRun.current && setChecks(null))
      .finally(() => n === checkRun.current && setChecking(false))
  }
  useEffect(() => {
    const t = window.setTimeout(() => runChecks(draft.key), 600)
    return () => window.clearTimeout(t)
  }, [draft.key])

  if (!canCreateProjects(ctx.userEmail)) {
    return (
      <>
        <PageBand icon="switch" over="Projects" title="New project" />
        <Notice warn>Only the ArcSite owner can add or set up projects.</Notice>
      </>
    )
  }
  if (!isNew && !existing) {
    return (
      <>
        <PageBand icon="switch" over="Projects" title="Project setup" />
        <Notice warn>There’s no project with the key {editKey}.</Notice>
      </>
    )
  }
  if (existing?.builtIn) {
    return (
      <>
        <PageBand icon="switch" over="Projects" title={`${existing.label} setup`} />
        <Notice>{existing.label} is built into ArcSite (src/lib/project.ts). Change its settings in Settings while it’s the open project.</Notice>
      </>
    )
  }

  const set = (patch: Partial<ProjectDraft>) => {
    setDraft((d) => ({ ...d, ...patch }))
    setSavedMsg('')
  }
  const setSetting = (k: string, v: string) => set({ settings: { ...draft.settings, [k]: v } })
  const on = (k: string) => draft.settings[k] === 'true'
  const problem = validateDraft(draft, isNew)

  async function save() {
    setSaving(true)
    setError('')
    try {
      await saveProject({ ...draft, key: draft.key.trim() }, isNew)
      if (isNew) {
        navigate(`/projects/${draft.key}/setup`, { replace: true, state: { created: `${draft.label.trim()} is created and in the project picker. Finish the steps on its card, then open it.` } })
        return
      }
      setSavedMsg('Saved.')
      runChecks(draft.key)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  const textField = (k: string, label: string, hint: string, placeholder = '') => (
    <Field label={label} hint={hint} htmlFor={`np-${k}`}>
      <input id={`np-${k}`} className="input" value={draft.settings[k] ?? ''} placeholder={placeholder} onChange={(e) => setSetting(k, e.target.value)} />
    </Field>
  )

  return (
    <>
      <PageBand
        icon="switch"
        over="Projects"
        title={isNew ? 'New project' : `${existing?.label ?? editKey} setup`}
        desc="Everything a site needs in ArcSite. The card fills in as you go and checks what has to exist in LaunchPad first. Statuses, thresholds and default assignees can be changed later in Settings."
        actions={
          <button type="button" className="btn btn-outline" onClick={() => navigate('/projects')}>
            Back to projects
          </button>
        }
      />

      {loading ? (
        <p className="muted">Loading…</p>
      ) : (
        <div className="as-split">
          <div className="stack">
            <Section title="Project" desc="The key is the LaunchPad table prefix and can’t be changed later.">
              <Field label="Project key" hint="Upper-case letters and digits, e.g. PHX1A. Matches its LaunchPad tables (PHX1Adropdownoptions…)." htmlFor="np-key">
                <input
                  id="np-key"
                  className="input mono"
                  value={draft.key}
                  disabled={!isNew}
                  placeholder="PHX1A"
                  onChange={(e) => set({ key: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16) })}
                />
              </Field>
              <Field label="Display name" hint="Shown in the header and project picker, e.g. PHX-1A." htmlFor="np-label">
                <input id="np-label" className="input" value={draft.label} placeholder="PHX-1A" onChange={(e) => set({ label: e.target.value })} />
              </Field>
              <Field label="Site name (optional)" hint="Shown next to the display name." htmlFor="np-site">
                <input id="np-site" className="input" value={draft.siteName} placeholder="Phoenix DC" onChange={(e) => set({ siteName: e.target.value })} />
              </Field>
            </Section>

            <Section title="LaunchPad and CxAlloy" desc="The LaunchPad project and its Apps Script are set up in LaunchPad; the card checks for them.">
              <Toggle
                label="Checklists and Issues"
                desc="Turn on once AppendToCxAlloyScript.gs is added to this project’s LaunchPad Apps Script."
                on={draft.capabilities.cxAlloyActions}
                onChange={(v) => set({ capabilities: { ...draft.capabilities, cxAlloyActions: v } })}
              />
              <Toggle
                label="Tamper Seals and RTFT"
                desc="Turn on once this project’s Assets and RTFT tables exist."
                on={draft.capabilities.siteLogging}
                onChange={(v) => set({ capabilities: { ...draft.capabilities, siteLogging: v } })}
              />
              {textField('cxalloy_link_base_override', 'CxAlloy link base (optional)', 'Only if links to CxAlloy can’t be worked out from Equipment Tracker data.', 'https://tq.cxalloy.com/project/…')}
              {textField('equipment_tracker_script_url', 'Equipment Tracker Apps Script URL (optional)', 'The /exec URL of this project’s Equipment Tracker script.')}
            </Section>

            <Section title="Modules" desc="Per-project modules. Each needs its own Sheet and Apps Script deployed first.">
              <Toggle label="Joint Pack Photos" desc="Top, side and bottom photos saved to Drive." on={on('joint_pack_enabled')} onChange={(v) => setSetting('joint_pack_enabled', String(v))} />
              {on('joint_pack_enabled') && (
                <>
                  {textField('joint_pack_script_url', 'Joint Pack Apps Script URL', 'The /exec URL of this project’s Joint Pack script.')}
                  {textField('joint_pack_photos_folder', 'Joint Pack Drive folder ID', 'From the folder’s URL: …/folders/<THIS PART>.')}
                </>
              )}
              <Toggle label="Asset Attributes" desc="Nameplate and spec data, with photo scan." on={on('asset_attributes_enabled')} onChange={(v) => setSetting('asset_attributes_enabled', String(v))} />
              <Toggle label="NETA Tracker" desc="The project’s NETA sheet inside ArcSite." on={on('neta_tracker_enabled')} onChange={(v) => setSetting('neta_tracker_enabled', String(v))} />
              {on('neta_tracker_enabled') && textField('neta_tracker_script_url', 'NETA Tracker Apps Script URL', 'The /exec URL of this project’s NETA script.')}
            </Section>

            <Section title="Tabs shown" desc="Which pages appear in the nav for this project.">
              <div className="as-grid2" style={{ gap: '0 24px' }}>
                {TABS.map((t) => (
                  <Toggle key={t.key} label={t.label} on={on(t.key)} onChange={(v) => setSetting(t.key, String(v))} />
                ))}
              </div>
            </Section>

            <Section title="Notifications">
              {textField('google_chat_webhook_url', 'Google Chat webhook URL (optional)', 'Where this project’s ArcSite notifications are posted.')}
            </Section>

            {error && <Notice warn>{error}</Notice>}
            {savedMsg && <Notice>{savedMsg}</Notice>}
            <div className="row">
              <button type="button" className="btn btn-primary" disabled={saving || !!problem} title={problem || undefined} onClick={() => void save()}>
                <Icon name={isNew ? 'plus' : 'check'} size={16} />
                {saving ? 'Saving…' : isNew ? 'Create project' : 'Save changes'}
              </button>
              {!isNew && draft.key !== CURRENT_PROJECT && (
                <button type="button" className="btn btn-outline" onClick={() => setCurrentProject(draft.key)}>
                  Open {draft.label || draft.key}
                </button>
              )}
              {problem && draft.key && <span className="muted">{problem}</span>}
            </div>
          </div>

          <aside className="stack-s" style={{ position: 'sticky', top: 88 }}>
            <ProjectSetupCard draft={draft} checks={checks} checking={checking} saved={!isNew} />
            <button type="button" className="mini-btn" style={{ alignSelf: 'flex-start' }} disabled={checking || !PROJECT_KEY_PATTERN.test(draft.key)} onClick={() => runChecks(draft.key)}>
              <Icon name="refresh" size={14} />
              Check again
            </button>
            <span className="muted" style={{ fontSize: 12 }}>
              People with access to every project see it right away. For anyone limited to certain projects, add it under Settings → People.
            </span>
          </aside>
        </div>
      )}
    </>
  )
}
