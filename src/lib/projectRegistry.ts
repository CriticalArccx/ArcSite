import { supabase } from './supabaseClient'
import { cachedLoad } from './offline'
import { PROJECT_KEY_PATTERN, PROJECTS, applyProjectRegistry, type Capabilities, type ProjectRegistryRow } from './project'

/**
 * ARC-756: projects added in ArcSite (arcapp_projects, see supabase/projects-registry.sql), their
 * settings, and the checks behind the setup card on Projects → New project.
 */

/** Loads arcapp_projects into PROJECTS. If the table isn't there yet, the built-in projects stay. */
export async function loadProjectRegistry(): Promise<void> {
  try {
    const { value } = await cachedLoad('projects-registry', async () => {
      const res = await supabase.from('arcapp_projects').select('project_key, label, site_name, capabilities')
      if (res.error) throw new Error(res.error.message)
      return (res.data ?? []) as ProjectRegistryRow[]
    })
    applyProjectRegistry(value)
  } catch {
    // Table missing or unreadable: keep whatever PROJECTS already has.
  }
}

/** Everything the New project form collects. Settings use arcapp_settings' own keys. */
export type ProjectDraft = {
  key: string
  label: string
  siteName: string
  capabilities: Capabilities
  settings: Record<string, string>
}

/** The settings the form sets, with the values a new project starts with. */
export const DRAFT_SETTING_DEFAULTS: Record<string, string> = {
  joint_pack_enabled: 'false',
  joint_pack_script_url: '',
  joint_pack_photos_folder: '',
  asset_attributes_enabled: 'false',
  neta_tracker_enabled: 'false',
  neta_tracker_script_url: '',
  equipment_tracker_script_url: '',
  cxalloy_link_base_override: '',
  google_chat_webhook_url: '',
  show_prearc: 'true',
  show_todo: 'true',
  show_milestones: 'true',
  show_schedule: 'true',
  show_checklists: 'true',
  show_issues: 'true',
  show_submittals: 'true',
  show_lessons_learned: 'true',
  show_tamper_seals: 'true',
  show_rtft: 'true',
  show_equipment_tracker: 'true',
}

export function validateDraft(d: ProjectDraft, isNew: boolean): string {
  if (!PROJECT_KEY_PATTERN.test(d.key)) return 'The project key must be 2–16 upper-case letters and digits, starting with a letter (e.g. PHX1A).'
  if (isNew && PROJECTS.some((p) => p.key === d.key)) return `There's already a project with the key ${d.key}.`
  if (!d.label.trim()) return 'Give the project a display name.'
  if (d.settings.joint_pack_enabled === 'true' && (!d.settings.joint_pack_script_url.trim() || !d.settings.joint_pack_photos_folder.trim()))
    return 'Joint Pack Photos needs its Apps Script URL and Drive folder ID, or turn it off for now.'
  if (d.settings.neta_tracker_enabled === 'true' && !d.settings.neta_tracker_script_url.trim()) return 'NETA Tracker needs its Apps Script URL, or turn it off for now.'
  return ''
}

/** A project's current settings (only the keys the form manages), for editing. */
export async function getProjectSettings(key: string): Promise<Record<string, string>> {
  const res = await supabase.from('arcapp_settings').select('setting_key, setting_value').eq('project_key', key).in('setting_key', Object.keys(DRAFT_SETTING_DEFAULTS))
  if (res.error) throw new Error(res.error.message)
  const out = { ...DRAFT_SETTING_DEFAULTS }
  for (const r of (res.data ?? []) as Array<{ setting_key: string; setting_value: string | null }>) out[r.setting_key] = r.setting_value ?? ''
  return out
}

/** Creates or updates the project row and its settings, then refreshes the project list. */
export async function saveProject(d: ProjectDraft, isNew: boolean): Promise<void> {
  const problem = validateDraft(d, isNew)
  if (problem) throw new Error(problem)
  const { data } = await supabase.auth.getSession()
  const email = data.session?.user.email ?? ''
  const now = new Date().toISOString()
  const row = {
    project_key: d.key,
    label: d.label.trim(),
    site_name: d.siteName.trim(),
    capabilities: d.capabilities,
    updated_by: email,
    updated_at: now,
    ...(isNew ? { created_by: email } : {}),
  }
  const res = isNew ? await supabase.from('arcapp_projects').insert(row) : await supabase.from('arcapp_projects').update(row).eq('project_key', d.key)
  if (res.error) {
    if (/arcapp_projects/.test(res.error.message) && /does not exist|schema cache/i.test(res.error.message))
      throw new Error('The projects table isn’t set up yet. Run supabase/projects-registry.sql in the Supabase SQL editor first.')
    throw new Error(res.error.message)
  }
  const settings = Object.keys(DRAFT_SETTING_DEFAULTS).map((k) => ({
    project_key: d.key,
    setting_key: k,
    setting_value: (d.settings[k] ?? DRAFT_SETTING_DEFAULTS[k]).trim(),
    updated_by: email || 'admin',
    updated_at: now,
  }))
  // ARC-838: a new site starts with nobody on it, so whoever creates it is its first admin. Done
  // before the settings, which need an admin of the site to write.
  if (isNew && email) {
    const mres = await supabase
      .from('arcapp_project_members')
      .upsert({ email: email.toLowerCase(), project_key: d.key, role: 'admin', added_by: email }, { onConflict: 'email,project_key' })
    if (mres.error && !/does not exist|schema cache/i.test(mres.error.message)) throw new Error(`The project was saved, but you couldn’t be made its admin: ${mres.error.message}`)
  }
  const sres = await supabase.from('arcapp_settings').upsert(settings, { onConflict: 'project_key,setting_key' })
  if (sres.error) throw new Error(`The project was saved, but its settings weren’t: ${sres.error.message}`)
  await loadProjectRegistry()
}

// ---------------------------------------------------------------------------
// Setup checks: what exists outside ArcSite for a project key.

/** true = found, false = missing, null = couldn't tell (no access, offline). */
export type CheckResult = boolean | null

async function tableExists(name: string): Promise<CheckResult> {
  // A GET for no rows (not HEAD), so a missing table comes back with PostgREST's error body.
  const res = await supabase.from(name).select('*').limit(0)
  if (!res.error) return true
  const msg = `${res.error.code ?? ''} ${res.error.message ?? ''}`
  if (res.status === 404 || /42P01|PGRST205|does not exist|could not find the table|schema cache/i.test(msg)) return false
  return null
}

export type SetupChecks = {
  launchpadRow: CheckResult
  launchpadScript: CheckResult
  dropdownOptions: CheckResult
  backEndData: CheckResult
  assets: CheckResult
  rtft: CheckResult
  equipmentData: CheckResult
}

export async function checkProjectSetup(key: string): Promise<SetupChecks> {
  const lp = supabase
    .from('launchpad_projects')
    .select('google_script_url')
    .eq('table_prefix', key)
    .maybeSingle()
    .then((r) => (r.error ? { row: null as CheckResult, script: null as CheckResult } : { row: !!r.data, script: !!(r.data as { google_script_url: string | null } | null)?.google_script_url }))
  const eq = supabase
    .from('launchpad_equipment_tracker_data')
    .select('project_key')
    .eq('project_key', key)
    .maybeSingle()
    .then((r): CheckResult => (r.error ? null : !!r.data))
  const [launchpad, dropdownOptions, backEndData, assets, rtft, equipmentData] = await Promise.all([
    lp,
    tableExists(`${key}dropdownoptions`),
    tableExists(`${key}BackEndData`),
    tableExists(`${key}Assets`),
    tableExists(`${key}RTFT`),
    eq,
  ])
  return { launchpadRow: launchpad.row, launchpadScript: launchpad.script, dropdownOptions, backEndData, assets, rtft, equipmentData }
}
