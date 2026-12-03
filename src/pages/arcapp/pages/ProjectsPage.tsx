import { useNavigate, useOutletContext } from 'react-router-dom'
import type { ShellContext } from '../ShellContext'
import { PROJECTS, CURRENT_PROJECT, setCurrentProject, type ProjectKey } from '../../../lib/project'
import { PageBand } from '../../../arclab/ui'
import ProjectCards from '../components/ProjectCards'

/**
 * In-app "Switch project" (nav rail), the same cards as the post-sign-in project picker. Picking a
 * different project stores it and reloads into that project (see setCurrentProject); picking the
 * current one just goes back to the Dashboard.
 */
export default function ProjectsPage() {
  const ctx = useOutletContext<ShellContext>()
  const navigate = useNavigate()
  const options: ProjectKey[] = ctx.allowedProjects === null ? PROJECTS.map((p) => p.key) : ctx.allowedProjects

  function choose(key: ProjectKey) {
    if (key === CURRENT_PROJECT) navigate('/')
    else setCurrentProject(key)
  }

  return (
    <>
      <PageBand
        icon="switch"
        over="Projects"
        title="Choose a project"
        desc="To-Dos, teams, submittals, settings and workflows are kept separately per project. Modules a project isn’t wired for are hidden."
      />
      {options.length === 0 ? (
        <p className="muted">You don’t have access to any project yet. Ask a project admin to add you.</p>
      ) : (
        <ProjectCards options={options} currentKey={CURRENT_PROJECT} currentLabel="Current" onChoose={choose} />
      )}
    </>
  )
}
