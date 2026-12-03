import { PROJECTS, CURRENT_PROJECT, setCurrentProject } from '../../../lib/project'

/** Placeholder: in-app project switcher reached from the nav rail's "Switch project". */
export default function ProjectsPage() {
  return (
    <div className="stack">
      {PROJECTS.map((p) => (
        <button key={p.key} type="button" className="btn btn-outline" disabled={p.key === CURRENT_PROJECT} onClick={() => setCurrentProject(p.key)}>
          {p.label}
        </button>
      ))}
    </div>
  )
}
