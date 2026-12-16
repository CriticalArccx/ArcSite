/**
 * Which LaunchPad project (site) ArcSite is currently scoped to. Read once at module load and
 * treated as immutable for the page's lifetime — switching projects (setCurrentProject) writes the
 * choice to localStorage and reloads the page, rather than trying to make every fetch/hook in the
 * app reactive to a live project change. That keeps this a plain constant every plain function in
 * api.ts can read synchronously (no React context, no stale-closure risk), at the cost of a page
 * reload on switch — an acceptable trade for an action taken rarely (picking which site you're
 * working on), not per click.
 *
 * Projects come from two places:
 *  - BUILT_IN below: STY4, SAN-NT1B and RSE1A, each an already-existing `launchpad_projects` row
 *    with its own Sheet-backed tables and Apps Script deployment.
 *  - ARC-756: the arcapp_projects table, for projects added in ArcSite (Projects → New project, see
 *    projectRegistry.ts). Kept in localStorage too, so CURRENT_PROJECT can be one of them at
 *    module load, before Supabase has answered; applyProjectRegistry refreshes it after sign-in.
 *
 * A project's key is also its LaunchPad table prefix (<KEY>dropdownoptions, <KEY>BackEndData, …)
 * and the project_key stamped on every arcapp_* row.
 */

/** Upper-case letters and digits, e.g. 'STY4'. Any key in PROJECTS. */
export type ProjectKey = string

/**
 * Capability gaps found while wiring up SAN-NT1B, requiring manual setup on the LaunchPad/Sheet
 * side that this app can't do for you — pages depending on either show an "unavailable for this
 * project" notice instead of silently erroring or (worse) rendering broken data:
 *
 *  - `siteLogging`: Tamper Seals and RTFT write to <prefix>Assets/<prefix>RTFT — those tables
 *    only exist once built for a project (STY4 today).
 *  - `cxAlloyActions`: Checklists, Issues, Asset Attributes (+ its photo-crop OCR), and the
 *    Checklist/Issue To-Do sections all call custom actions (getChecklists/getIssues/
 *    getCxAlloySettings/getEquipmentAttributes/saveAttributes/saveImageOnly/ocrImage) that were
 *    added specifically to STY4's Apps Script deployment (see the "ADDED FOR ArcApp" block
 *    mentioned in api.ts) — another project's separately-deployed script doesn't have them until
 *    AppendToCxAlloyScript.gs is added, so an unrecognized `action` param there falls through to a
 *    different, equipment-tracker-shaped default response instead of an error, which would
 *    otherwise render as a page full of blank/malformed rows rather than fail cleanly.
 *
 * NETA Tracker used to be a third capability here (`netaTracker`) but moved to a per-project
 * Settings toggle instead (`netaTrackerEnabled` in AppSettings, `neta_tracker_enabled` in
 * arcapp_settings — see api.ts/SettingsPanel.tsx) as of 2026-09-25, by request.
 */
export type Capability = 'siteLogging' | 'cxAlloyActions'
export type Capabilities = Record<Capability, boolean>

export type ProjectInfo = {
  key: ProjectKey
  /** Shown in the header and picker, e.g. 'SAN-NT1B' for key 'SANNT1B'. */
  label: string
  /** The site's friendly name shown next to the label in the header and project picker. */
  siteName: string
  capabilities: Capabilities
  /** true for the three projects defined in code; false for ones added in ArcSite. */
  builtIn: boolean
}

const BUILT_IN: ProjectInfo[] = [
  { key: 'STY4', label: 'STY4', siteName: '', builtIn: true, capabilities: { siteLogging: true, cxAlloyActions: true } },
  // cxAlloyActions flipped on 2026-09-25 — SAN-NT1B's Apps Script now has getChecklists/
  // getIssues/getCxAlloySettings added (see AppendToCxAlloyScript.gs), confirmed deployed.
  { key: 'SANNT1B', label: 'SAN-NT1B', siteName: '', builtIn: true, capabilities: { siteLogging: false, cxAlloyActions: true } },
  // Added 2026-11-02 — RSE1A's base LaunchPad project exists, but neither ArcSite-specific
  // capability has been confirmed yet: siteLogging needs RSE1AAssets/RSE1ARTFT tables, and
  // cxAlloyActions needs AppendToCxAlloyScript.gs added to RSE1A's own deployment. Flip to true
  // here once verified, not before.
  { key: 'RSE1A', label: 'RSE1A', siteName: '', builtIn: true, capabilities: { siteLogging: false, cxAlloyActions: false } },
]

/** A row of arcapp_projects, as stored. */
export type ProjectRegistryRow = {
  project_key: string
  label: string
  site_name: string | null
  capabilities: Partial<Capabilities> | null
}

export const PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9]{1,15}$/

const REGISTRY_CACHE_KEY = 'arcapp_projects_registry'

function fromRow(r: ProjectRegistryRow): ProjectInfo {
  return {
    key: r.project_key,
    label: r.label || r.project_key,
    siteName: r.site_name ?? '',
    builtIn: false,
    capabilities: { siteLogging: r.capabilities?.siteLogging === true, cxAlloyActions: r.capabilities?.cxAlloyActions === true },
  }
}

function readRegistryCache(): ProjectInfo[] {
  try {
    const rows = JSON.parse(localStorage.getItem(REGISTRY_CACHE_KEY) ?? '[]') as ProjectRegistryRow[]
    return Array.isArray(rows) ? rows.filter((r) => r && PROJECT_KEY_PATTERN.test(r.project_key) && !BUILT_IN.some((b) => b.key === r.project_key)).map(fromRow) : []
  } catch {
    return []
  }
}

/** Every project, built-in first. Updated in place by applyProjectRegistry. */
export const PROJECTS: ProjectInfo[] = [...BUILT_IN, ...readRegistryCache()]

/** Replaces the ArcSite-added projects with these rows (from arcapp_projects) and keeps them for next time. */
export function applyProjectRegistry(rows: ProjectRegistryRow[]) {
  const valid = rows.filter((r) => PROJECT_KEY_PATTERN.test(r.project_key) && !BUILT_IN.some((b) => b.key === r.project_key))
  try {
    localStorage.setItem(REGISTRY_CACHE_KEY, JSON.stringify(valid))
  } catch {
    // Storage full or blocked: the list still updates for this page.
  }
  PROJECTS.splice(BUILT_IN.length, PROJECTS.length - BUILT_IN.length, ...valid.sort((a, b) => a.project_key.localeCompare(b.project_key)).map(fromRow))
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(PROJECTS_CHANGED_EVENT))
}
export const PROJECTS_CHANGED_EVENT = 'arcsite:projects-changed'

export function projectSiteName(key: ProjectKey): string {
  return PROJECTS.find((p) => p.key === key)?.siteName ?? ''
}

const STORAGE_KEY = 'arcapp_project'
const DEFAULT_PROJECT: ProjectKey = 'STY4'

export function isProjectKey(v: unknown): v is ProjectKey {
  return typeof v === 'string' && PROJECTS.some((p) => p.key === v)
}

function readInitial(): ProjectKey {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    if (isProjectKey(v)) return v
  } catch {
    // localStorage unavailable (private browsing, etc.) — fall back to the default below.
  }
  return DEFAULT_PROJECT
}

export const CURRENT_PROJECT: ProjectKey = readInitial()

export function projectLabel(key: ProjectKey): string {
  return PROJECTS.find((p) => p.key === key)?.label ?? key
}

export function hasCapability(cap: Capability, project: ProjectKey = CURRENT_PROJECT): boolean {
  return PROJECTS.find((p) => p.key === project)?.capabilities[cap] ?? false
}

export function setCurrentProject(key: ProjectKey) {
  if (key === CURRENT_PROJECT) return
  try {
    localStorage.setItem(STORAGE_KEY, key)
  } catch {
    // If this fails, the reload below still picks up the old project — better than a silent
    // no-op that leaves the picker showing a project that didn't actually switch anything.
  }
  window.location.href = '/'
}

/**
 * ARC-756: the only person who can add projects or change ArcSite-added ones. The database
 * enforces the same rule (arcapp_is_project_creator() in supabase/projects-registry.sql).
 */
export const PROJECT_CREATOR_EMAIL = 'cbaldwin@criticalarccx.com'
export function canCreateProjects(email: string | null | undefined): boolean {
  return (email ?? '').trim().toLowerCase() === PROJECT_CREATOR_EMAIL
}
