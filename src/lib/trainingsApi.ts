/**
 * Help & Training guides (arcapp_trainings, see supabase/arclab-redesign.sql). Each module's help
 * panel lists the guides recorded for it; admins add and remove them from the panel.
 */
import { supabase } from './supabaseClient'
import { CURRENT_PROJECT } from './project'

export type Training = {
  id: string
  module: string
  title: string
  url: string
  steps: number | null
  /** true when the guide shows on every project, false when only on this one. */
  allProjects: boolean
}

type Row = { id: string; module: string; title: string; url: string; steps: number | null; project_key: string | null; sort_order: number }

export async function getTrainings(module: string): Promise<Training[]> {
  const res = await supabase
    .from('arcapp_trainings')
    .select('id, module, title, url, steps, project_key, sort_order')
    .eq('module', module)
    .or(`project_key.is.null,project_key.eq.${CURRENT_PROJECT}`)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
  if (res.error) throw new Error(res.error.message)
  return ((res.data ?? []) as Row[]).map((r) => ({
    id: r.id,
    module: r.module,
    title: r.title,
    url: r.url,
    steps: r.steps,
    allProjects: r.project_key == null,
  }))
}

export type TrainingInput = { id?: string; module: string; title: string; url: string; steps: number | null; allProjects: boolean }

export async function saveTraining(input: TrainingInput): Promise<void> {
  const title = input.title.trim()
  const url = input.url.trim()
  if (!title) throw new Error('Give the guide a title.')
  if (!/^https:\/\/\S+$/i.test(url)) throw new Error('The guide link must start with https://')
  const { data } = await supabase.auth.getUser()
  const record = {
    module: input.module,
    title,
    url,
    steps: input.steps && input.steps > 0 ? Math.round(input.steps) : null,
    project_key: input.allProjects ? null : CURRENT_PROJECT,
    updated_at: new Date().toISOString(),
  }
  const res = input.id
    ? await supabase.from('arcapp_trainings').update(record).eq('id', input.id)
    : await supabase.from('arcapp_trainings').insert({ ...record, created_by: data.user?.email ?? null })
  if (res.error) throw new Error(res.error.message)
}

export async function deleteTraining(id: string): Promise<void> {
  const res = await supabase.from('arcapp_trainings').delete().eq('id', id)
  if (res.error) throw new Error(res.error.message)
}

/** ScribeHow share links (scribehow.com/shared/...) can be shown in-page through their embed URL. */
export function embedUrlFor(url: string): string | null {
  const m = /^https:\/\/scribehow\.com\/(?:shared|embed)\/([^?#]+)/i.exec(url.trim())
  return m ? `https://scribehow.com/embed/${m[1]}` : null
}
