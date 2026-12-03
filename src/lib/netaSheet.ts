/**
 * The NETA Tracker's "Open sheet" link (ArcLab redesign). The NETA Apps Script only returns row
 * data, not the spreadsheet's own URL, so the link is a per-project setting an admin pastes into
 * the NETA Tracker's module settings. Stored in arcapp_settings under `neta_tracker_sheet_url`
 * (any key is allowed there; writes are admin-only by RLS), read and written here rather than
 * through api.ts's fixed settings list.
 */
import { supabase } from './supabaseClient'
import { CURRENT_PROJECT } from './project'

const KEY = 'neta_tracker_sheet_url'

export async function getNetaSheetUrl(): Promise<string> {
  const res = await supabase
    .from('arcapp_settings')
    .select('setting_value')
    .eq('project_key', CURRENT_PROJECT)
    .eq('setting_key', KEY)
    .maybeSingle()
  if (res.error) throw new Error(res.error.message)
  return ((res.data as { setting_value: string | null } | null)?.setting_value ?? '').trim()
}

export async function saveNetaSheetUrl(url: string): Promise<string> {
  const value = url.trim()
  if (value && !/^https:\/\//i.test(value)) throw new Error('Use the sheet’s full https:// link.')
  const { data: auth } = await supabase.auth.getUser()
  const res = await supabase.from('arcapp_settings').upsert(
    {
      project_key: CURRENT_PROJECT,
      setting_key: KEY,
      setting_value: value,
      updated_by: auth.user?.email || 'admin',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'project_key,setting_key' },
  )
  if (res.error) throw new Error(res.error.message)
  return value
}
