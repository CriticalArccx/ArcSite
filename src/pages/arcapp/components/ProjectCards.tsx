import { Card, StatusBadge } from '../../../arclab/ui'
import { PROJECTS, hasCapability, type ProjectKey } from '../../../lib/project'

/**
 * The project cards from the ArcLab "ProjectPicker" design, shared by the post-sign-in picker
 * (ProjectPickerPage) and the in-app "Switch project" page (/projects). Each card lists what the
 * project is wired up for, read from the per-project capability table in src/lib/project.ts.
 */
export default function ProjectCards({
  options,
  currentKey,
  currentLabel,
  onChoose,
}: {
  options: ProjectKey[]
  /** Highlighted with a chip, e.g. "Last used" or "Current". */
  currentKey?: ProjectKey
  currentLabel?: string
  onChoose: (key: ProjectKey) => void
}) {
  const items = PROJECTS.filter((p) => options.includes(p.key))
  return (
    <div className="as-grid3">
      <style>{`.pp-card{all:unset;box-sizing:border-box;cursor:pointer;display:block;color:var(--neutrals-lightmode-light-mode-Textprimary);border-radius:12px}.pp-card:focus-visible{outline:2px solid #4ebd4f;outline-offset:2px}.pp-card:hover .al-card{border-color:var(--neutrals-lightmode-light-mode-Borderstrong)}`}</style>
      {items.map((p) => {
        const logging = hasCapability('siteLogging', p.key)
        const cx = hasCapability('cxAlloyActions', p.key)
        const lines: Array<{ ok: boolean; text: string }> = [
          { ok: logging, text: logging ? 'Tamper Seals and RTFT' : 'Tamper Seals and RTFT not set up' },
          { ok: cx, text: cx ? 'Checklists and Issues' : 'Checklists and Issues not set up' },
          { ok: true, text: 'Activities, To-Do, Deliverables and Equipment Tracker' },
        ]
        const isCurrent = p.key === currentKey
        return (
          <button
            key={p.key}
            type="button"
            onClick={() => onChoose(p.key)}
            aria-label={`Open ${p.label}${p.siteName ? ` (${p.siteName})` : ''}`}
            className="pp-card"
          >
            <Card style={{ display: 'block', height: '100%', boxShadow: isCurrent ? '0 0 0 2px #4ebd4f' : undefined }}>
              <div className="stack" style={{ padding: 4 }}>
                <div className="between">
                  <span className="stack-s" style={{ gap: 0 }}>
                    <b className="mono" style={{ fontSize: 20 }}>
                      {p.label}
                    </b>
                    {p.siteName && <span className="muted">{p.siteName}</span>}
                  </span>
                  <span className="row" style={{ gap: 6 }}>
                    {isCurrent && currentLabel && <span className="chip">{currentLabel}</span>}
                    <span className="chip">{logging && cx ? 'All modules' : 'Core modules'}</span>
                  </span>
                </div>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {lines.map((l) => (
                    <li key={l.text} className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                      <StatusBadge status={l.ok ? 'success' : 'notStarted'} label={l.ok ? 'Ready' : 'Not available'} size="compact" />
                      <span style={{ fontSize: 13 }}>{l.text}</span>
                    </li>
                  ))}
                </ul>
                <span className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>
                  Open {p.label}
                </span>
              </div>
            </Card>
          </button>
        )
      })}
    </div>
  )
}
