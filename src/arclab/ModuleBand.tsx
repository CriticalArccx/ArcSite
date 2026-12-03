import type { ReactNode } from 'react'
import { CURRENT_PROJECT, projectLabel } from '../lib/project'
import { moduleById } from './modules'
import type { ModuleId } from './modules'
import { PageBand } from './ui'

/** A screen's page band, filled in from the module registry. Pass the screen's main actions. */
export default function ModuleBand({ id, actions, title, desc }: { id: ModuleId; actions?: ReactNode; title?: ReactNode; desc?: ReactNode }) {
  const m = moduleById(id)
  return <PageBand icon={m.icon} over={`${projectLabel(CURRENT_PROJECT)} · ${m.over}`} title={title ?? m.title} desc={desc ?? m.desc} actions={actions} />
}
