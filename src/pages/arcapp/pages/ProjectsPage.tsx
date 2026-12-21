import { useState } from 'react'
import { useNavigate, useOutletContext } from 'react-router-dom'
import type { ShellContext } from '../ShellContext'
import { PROJECTS, CURRENT_PROJECT, canCreateProjects, setCurrentProject, type ProjectKey } from '../../../lib/project'
import { Icon, PageBand } from '../../../arclab/ui'
import ProjectCards from '../components/ProjectCards'
import { RequestAccessModal } from '../components/RequestAccess'

/**
 * In-app "Switch project" (nav rail), the same cards as the post-sign-in project picker. Picking a
 * different project stores it and reloads into that project (see setCurrentProject); picking the
 * current one just goes back to the Dashboard.
 */
export default function ProjectsPage() {
  const ctx = useOutletContext<ShellContext>()
  const navigate = useNavigate()
  const options: ProjectKey[] = ctx.allowedProjects
  const [requesting, setRequesting] = useState(false)
  // ARC-756: only the project creator adds projects and sets up the ones added in ArcSite.
  const creator = canCreateProjects(ctx.userEmail)
  const added = PROJECTS.filter((p) => !p.builtIn)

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
        actions={
          <div className="row">
            <button type="button" className="btn btn-outline" onClick={() => setRequesting(true)}>
              Request access to another site
            </button>
            {creator && (
              <button type="button" className="btn btn-primary" onClick={() => navigate('/projects/new')}>
                <Icon name="plus" size={16} />
                New project
              </button>
            )}
          </div>
        }
      />
      {options.length === 0 ? (
        <p className="muted">You don’t have access to any project yet. Ask a project admin to add you.</p>
      ) : (
        <ProjectCards options={options} currentKey={CURRENT_PROJECT} currentLabel="Current" onChoose={choose} />
      )}
      {requesting && <RequestAccessModal memberOf={options} defaultName={ctx.userName} onClose={() => setRequesting(false)} />}
      {creator && added.length > 0 && (
        <div className="stack-s">
          <span className="flabel">Added in ArcSite</span>
          <div className="row">
            {added.map((p) => (
              <button key={p.key} type="button" className="btn btn-outline" onClick={() => navigate(`/projects/${p.key}/setup`)}>
                <Icon name="edit" size={16} />
                {p.label} setup
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}
