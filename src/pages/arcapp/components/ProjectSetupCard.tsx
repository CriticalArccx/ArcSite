import { Bar, Card, StatusBadge, type Status } from '../../../arclab/ui'
import { PROJECT_KEY_PATTERN } from '../../../lib/project'
import type { CheckResult, ProjectDraft, SetupChecks } from '../../../lib/projectRegistry'

/**
 * ARC-756: the project's setup card. Next to the New project form it fills in as the form does,
 * and it checks Supabase for what has to exist outside ArcSite (LaunchPad row and Apps Script,
 * the project's LaunchPad tables, Equipment Tracker data), so it doubles as the checklist of
 * what's left to do before the project is ready.
 */

type Step = { id: string; label: string; detail: string; state: CheckResult }

function stepStatus(state: CheckResult): { status: Status; label: string } {
  if (state === true) return { status: 'success', label: 'Ready' }
  if (state === false) return { status: 'notStarted', label: 'To do' }
  return { status: 'partial', label: 'Can’t tell' }
}

export function setupSteps(d: ProjectDraft, checks: SetupChecks | null, saved: boolean): Step[] {
  const key = PROJECT_KEY_PATTERN.test(d.key) ? d.key : '<KEY>'
  const c = (v: keyof SetupChecks): CheckResult => (checks ? checks[v] : null)
  const s = d.settings
  const steps: Step[] = [
    { id: 'details', label: 'Project details', detail: 'Key, display name and site name.', state: PROJECT_KEY_PATTERN.test(d.key) && !!d.label.trim() },
    { id: 'saved', label: 'Saved in ArcSite', detail: 'Creates the project and its settings; it shows in the project picker.', state: saved },
    { id: 'lp-row', label: 'LaunchPad project', detail: `A launchpad_projects row with table_prefix ${key}, made in LaunchPad.`, state: c('launchpadRow') },
    { id: 'lp-script', label: 'LaunchPad Apps Script', detail: 'That row’s google_script_url: the project’s CxAlloy Sheet script.', state: c('launchpadScript') },
    { id: 'lists', label: 'Activity, asset and result lists', detail: `The ${key}dropdownoptions table, synced from the project Sheet.`, state: c('dropdownOptions') },
    { id: 'schedule', label: 'Activities schedule', detail: `The ${key}BackEndData table, synced from the project Sheet.`, state: c('backEndData') },
    { id: 'equipment', label: 'Equipment Tracker data', detail: 'Synced by LaunchPad’s Equipment Tracker for this project.', state: c('equipmentData') },
  ]
  if (d.capabilities.siteLogging) {
    const a = c('assets')
    const r = c('rtft')
    steps.push({ id: 'logging', label: 'Tamper Seal and RTFT tables', detail: `${key}Assets and ${key}RTFT.`, state: a === true && r === true ? true : a === false || r === false ? false : null })
  }
  if (s.joint_pack_enabled === 'true')
    steps.push({ id: 'jp', label: 'Joint Pack Photos', detail: 'Its Apps Script URL and Drive folder ID.', state: !!s.joint_pack_script_url.trim() && !!s.joint_pack_photos_folder.trim() })
  if (s.neta_tracker_enabled === 'true') steps.push({ id: 'neta', label: 'NETA Tracker', detail: 'Its Apps Script URL.', state: !!s.neta_tracker_script_url.trim() })
  return steps
}

export default function ProjectSetupCard({ draft, checks, checking, saved }: { draft: ProjectDraft; checks: SetupChecks | null; checking: boolean; saved: boolean }) {
  const steps = setupSteps(draft, checks, saved)
  const ready = steps.filter((s) => s.state === true).length
  const s = draft.settings
  const modules = [
    draft.capabilities.cxAlloyActions && 'Checklists & Issues',
    draft.capabilities.siteLogging && 'Tamper Seals & RTFT',
    s.joint_pack_enabled === 'true' && 'Joint Pack Photos',
    s.asset_attributes_enabled === 'true' && 'Asset Attributes',
    s.neta_tracker_enabled === 'true' && 'NETA Tracker',
  ].filter(Boolean) as string[]

  return (
    <Card style={{ display: 'block' }} aria-label="Project setup card">
      <div className="stack" style={{ padding: 4 }}>
        <div className="between">
          <span className="stack-s" style={{ gap: 0 }}>
            <b className="mono" style={{ fontSize: 20 }}>
              {draft.label.trim() || 'New project'}
            </b>
            <span className="muted">{draft.siteName.trim() || 'Site name'}</span>
          </span>
          <span className="chip mono">{draft.key || 'KEY'}</span>
        </div>

        <div className="row" style={{ gap: 6 }}>
          <span className="chip">Activities, To-Do, Deliverables</span>
          {modules.map((m) => (
            <span key={m} className="chip">
              {m}
            </span>
          ))}
        </div>

        <div className="stack-s" style={{ gap: 6 }}>
          <span className="between">
            <span className="flabel">Setup</span>
            <span className="muted">
              {checking ? 'Checking…' : `${ready} of ${steps.length} ready`}
            </span>
          </span>
          <Bar pct={(ready / steps.length) * 100} />
        </div>

        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {steps.map((st) => {
            const b = stepStatus(st.state)
            return (
              <li key={st.id} className="row" style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                <StatusBadge status={b.status} label={b.label} size="compact" />
                <span className="stack-s" style={{ gap: 0 }}>
                  <span style={{ fontSize: 13, fontWeight: 500 }}>{st.label}</span>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {st.detail}
                  </span>
                </span>
              </li>
            )
          })}
        </ul>
      </div>
    </Card>
  )
}
