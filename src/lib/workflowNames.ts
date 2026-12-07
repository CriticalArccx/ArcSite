import { supabase } from './supabaseClient'
import { CURRENT_PROJECT } from './project'

/**
 * Optional workflow names (Settings → Workflows), stored in arcapp_workflows.name — see
 * supabase/workflow-names.sql (NOT YET APPLIED). Kept apart from getWorkflows/saveWorkflows in
 * api.ts so the rest of the app keeps working whether or not the column exists yet:
 * `getWorkflowNames` returns null when the column is missing, and the builder then hides the
 * name field.
 */
export async function getWorkflowNames(): Promise<Record<string, string> | null> {
  const res = await supabase.from('arcapp_workflows').select('id, name').eq('project_key', CURRENT_PROJECT)
  if (res.error) return null
  const out: Record<string, string> = {}
  for (const r of (res.data ?? []) as Array<{ id: string; name: string | null }>) out[String(r.id)] = r.name ?? ''
  return out
}

/** Call after saveWorkflows has upserted the row. */
export async function saveWorkflowName(id: string, name: string): Promise<void> {
  const res = await supabase.from('arcapp_workflows').update({ name: name.trim() }).eq('id', id).eq('project_key', CURRENT_PROJECT)
  if (res.error) throw new Error(res.error.message)
}
