import { useEffect } from 'react'
import {
  useGetChecklists,
  useGetOpenChecklists,
  useGetIssues,
  useGetOpenIssues,
  useGetSubmittalsList,
  useGetNetaTrackerData,
  useGetJointPackData,
  useGetAssetPlaceOptions,
  useGetMilestoneRecords,
  type ChecklistRow,
  type IssueRow,
  type Submittal,
  type NetaTrackerData,
  type JointPackRow,
  type MilestoneCriterion,
  type MilestoneRecord,
  type CriterionScope,
  type NetaFlag,
  type MilestoneStatusStyles,
  DEFAULT_MILESTONE_STATUS_STYLES,
} from '../../lib/api'
import type { Milestone } from './types'

export type CriterionResult = { satisfied: number; total: number; pct: number | null }

export type ModuleData = {
  checklists: ChecklistRow[]
  issues: IssueRow[]
  submittals: Submittal[]
  neta: NetaTrackerData
  jointPacks: JointPackRow[]
  /** Asset<->Place pairing (STY4dropdownoptions) — lets a criterion scope by area instead of
   * listing assets one by one; see resolveScopeAssets. */
  assetPlaces: Array<{ asset: string; place: string }>
}

const norm = (s: string) => s.trim().toLowerCase()

/** Turns a criterion's scope into the concrete set of asset names it covers right now — either
 * the explicit list, or every asset currently paired with one of the selected areas (places), so
 * a criterion keeps tracking "everything in Electrical Room 3" as assets are added to that area
 * rather than freezing on whatever was in it when the criterion was created. */
function resolveScopeAssets(scope: CriterionScope, assetPlaces: Array<{ asset: string; place: string }>): Set<string> {
  if (scope.by === 'assets') return new Set(scope.assets.map(norm))
  const areaSet = new Set(scope.areas.map(norm))
  if (areaSet.size === 0) return new Set()
  const assets = new Set<string>()
  for (const { asset, place } of assetPlaces) if (areaSet.has(norm(place))) assets.add(norm(asset))
  return assets
}

/**
 * Checklists/Issues/Submittals/Joint Pack Photos criteria all reduce to the same shape: how many
 * of the rows scoped to this criterion (by asset list or by area) already count as done — in a
 * target status for the first three, or "all three sides photographed" for Joint Pack Photos,
 * which has no status vocabulary of its own. `total` is 0 (and `pct` null, excluded from the
 * milestone's average) whenever nothing's picked yet, or the scope currently matches no rows in
 * that module — a misconfigured/empty criterion shouldn't silently count as either 0% or 100% done.
 */
export function evaluateCriterion(c: MilestoneCriterion, data: ModuleData): CriterionResult {
  switch (c.module) {
    case 'checklists': {
      const assetSet = resolveScopeAssets(c.scope, data.assetPlaces)
      const scoped = assetSet.size === 0 ? [] : data.checklists.filter((r) => assetSet.has(norm(r.asset_name)))
      const satisfied = scoped.filter((r) => c.targetStatuses.includes(r.status)).length
      return { satisfied, total: scoped.length, pct: scoped.length === 0 ? null : (satisfied / scoped.length) * 100 }
    }
    case 'issues': {
      const assetSet = resolveScopeAssets(c.scope, data.assetPlaces)
      const prioritySet = new Set(c.priorities.map(norm))
      let scoped = assetSet.size === 0 ? [] : data.issues.filter((r) => assetSet.has(norm(r.asset_name)))
      if (prioritySet.size > 0) scoped = scoped.filter((r) => prioritySet.has(norm(r.priority)))
      const satisfied = scoped.filter((r) => c.targetStatuses.includes(r.status)).length
      return { satisfied, total: scoped.length, pct: scoped.length === 0 ? null : (satisfied / scoped.length) * 100 }
    }
    case 'submittals': {
      const assetSet = resolveScopeAssets(c.scope, data.assetPlaces)
      const scoped = assetSet.size === 0 ? [] : data.submittals.filter((s) => s.assets.some((a) => assetSet.has(norm(a))))
      const satisfied = scoped.filter((s) => c.targetStatuses.includes(s.reviewStatus)).length
      return { satisfied, total: scoped.length, pct: scoped.length === 0 ? null : (satisfied / scoped.length) * 100 }
    }
    case 'neta': {
      const zoneSet = new Set(c.zones.map(norm))
      const rows = c.tab === 'Submissions' ? data.neta.submissions : data.neta.returnedFiles
      const scoped = zoneSet.size === 0 ? rows : rows.filter((r) => zoneSet.has(norm(r.zone)))
      const satisfied = scoped.filter((r) => {
        const v = (r as unknown as Record<string, unknown>)[c.flag]
        return v === true || v === 'N/A' // N/A means the check doesn't apply here, not that it's outstanding
      }).length
      return { satisfied, total: scoped.length, pct: scoped.length === 0 ? null : (satisfied / scoped.length) * 100 }
    }
    case 'jointpack': {
      const assetSet = resolveScopeAssets(c.scope, data.assetPlaces)
      const scoped = assetSet.size === 0 ? [] : data.jointPacks.filter((r) => assetSet.has(norm(r.asset)))
      const satisfied = scoped.filter((r) => r.topUrl && r.sideUrl && r.bottomUrl).length
      return { satisfied, total: scoped.length, pct: scoped.length === 0 ? null : (satisfied / scoped.length) * 100 }
    }
  }
}

export type MilestoneProgress = {
  pct: number
  status: Milestone['status']
  label: string
  color: string
  results: CriterionResult[]
  /** false for a milestone with zero criteria yet — distinct from a configured one that's just at 0%. */
  configured: boolean
}

export type StatusThresholds = { complete: number; go: number; caution: number }
export const DEFAULT_STATUS_THRESHOLDS: StatusThresholds = { complete: 100, go: 70, caution: 40 }

/** pct >= thresholds.complete → Complete, else >= thresholds.go → Go, else >= thresholds.caution
 * → Caution, else Hold — checked in that order, so if thresholds are set out of order (e.g.
 * caution higher than go) the higher one just never gets reached from below. Configurable from the
 * Milestones page's own Settings drawer (Settings → milestone_*_threshold). */
function statusForPct(pct: number, thresholds: StatusThresholds): Milestone['status'] {
  if (pct >= thresholds.complete) return 'complete'
  if (pct >= thresholds.go) return 'go'
  if (pct >= thresholds.caution) return 'caution'
  return 'hold'
}

/** Weighted-average-of-criteria-pct, each criterion weighted equally (not by item count) — picked
 * over all-or-nothing so a milestone resting on, say, 3 criteria shows real partial progress
 * instead of staying at 0% until the very last one clears. Criteria with no matching items (see
 * evaluateCriterion) are left out of the average rather than counted as 0 or 100. */
export function computeMilestoneProgress(
  criteria: MilestoneCriterion[],
  data: ModuleData,
  thresholds: StatusThresholds,
  styles: MilestoneStatusStyles = DEFAULT_MILESTONE_STATUS_STYLES,
): MilestoneProgress {
  if (criteria.length === 0) return { pct: 0, status: 'hold', label: 'NO CRITERIA', color: styles.hold.color, results: [], configured: false }
  const results = criteria.map((c) => evaluateCriterion(c, data))
  const valid = results.filter((r): r is CriterionResult & { pct: number } => r.pct !== null)
  const pct = valid.length === 0 ? 0 : Math.round(valid.reduce((sum, r) => sum + r.pct, 0) / valid.length)
  const status = statusForPct(pct, thresholds)
  const style = styles[status]
  return { pct, status, label: style.label, color: style.color, results, configured: true }
}

export const NETA_FLAG_LABELS: Record<NetaFlag, string> = {
  clericalReview: 'Clerical Review complete',
  submittedToGoogle: 'Submitted to Google',
  technicalReview: 'Technical Review complete',
  stampPresent: 'Stamp Present',
  netaCompleted: 'NETA Completed',
  uploadedToAcc: 'Uploaded to ACC',
}
export const NETA_FLAGS_BY_TAB: Record<'Submissions' | 'Returned Files', NetaFlag[]> = {
  Submissions: ['clericalReview', 'submittedToGoogle'],
  'Returned Files': ['technicalReview', 'stampPresent', 'netaCompleted', 'uploadedToAcc'],
}

function listPart(items: string[], noneLabel: string, nounPlural: string): string {
  return items.length === 0 ? noneLabel : items.length === 1 ? items[0] : `${items.length} ${nounPlural}`
}
function scopePart(scope: CriterionScope): string {
  return scope.by === 'areas' ? `area ${listPart(scope.areas, '(none picked yet)', 'areas')}` : listPart(scope.assets, 'no assets picked yet', 'assets')
}
function zonePart(zones: string[]): string {
  return zones.length === 0 ? 'all zones' : zones.length === 1 ? zones[0] : `${zones.length} zones`
}
const MODULE_LABEL: Record<MilestoneCriterion['module'], string> = {
  checklists: 'Checklists',
  issues: 'Issues',
  submittals: 'Submittals',
  neta: 'NETA Tracker',
  jointpack: 'Joint Pack Photos',
}

export function describeCriterion(c: MilestoneCriterion): string {
  if (c.module === 'neta') return `${MODULE_LABEL.neta} (${c.tab}) for ${zonePart(c.zones)} — ${NETA_FLAG_LABELS[c.flag]}`
  if (c.module === 'jointpack') return `${MODULE_LABEL.jointpack} for ${scopePart(c.scope)} fully photographed (Top/Side/Bottom)`
  const statusPart = c.targetStatuses.length === 0 ? 'no target status picked yet' : c.targetStatuses.join(' or ')
  const priorityPart = c.module === 'issues' && c.priorities.length > 0 ? ` (${c.priorities.join('/')} only)` : ''
  return `${MODULE_LABEL[c.module]} for ${scopePart(c.scope)}${priorityPart} reach ${statusPart}`
}

export function distinctAreas(assetPlaces: Array<{ asset: string; place: string }>): string[] {
  const set = new Set<string>()
  for (const { place } of assetPlaces) if (place.trim()) set.add(place.trim())
  return Array.from(set).sort((a, b) => a.localeCompare(b))
}

export type ComputedMilestone = MilestoneRecord & { progress: MilestoneProgress }

/**
 * Fetches a milestone's criteria inputs — Checklists/Issues (ready + open, merged, so a criterion
 * can target any status regardless of which bucket it's normally filtered into elsewhere),
 * Submittals, and (when this project has them enabled) NETA Tracker + Joint Pack Photos data — and
 * turns every milestone into a live computed pct/status. `enabled.neta`/`enabled.jointPack` gate
 * those two fetches since both throw outright when the project hasn't configured them (see
 * getNetaScriptUrl/getJointPackScriptUrl in api.ts).
 *
 * Checklists/Issues in particular go through CxAlloy's Apps Script (cold-start + Sheets-read
 * latency — the same cost that made the Equipment Tracker move off live Apps Script calls
 * entirely), so firing all five module fetches on every page that shows milestone progress — the
 * Dashboard included, which never lets you edit criteria — used to make visiting the Dashboard pay
 * for Checklists/Issues/Submittals/NETA/Joint Pack data even when no milestone's criteria touch
 * them at all. `fetchAll: false` (the default) waits for the cheap milestones-table read, looks at
 * what modules its criteria actually reference, and only fetches those — a Dashboard with
 * Submittals-only milestones no longer waits on Checklists/Issues/NETA/Joint Pack round trips it
 * has no use for. MilestonesPage passes `fetchAll: true` instead, since its criteria *builder* UI
 * needs every module's picker options available even before a criterion using that module exists.
 */
export function useMilestonesWithProgress(
  enabled: { neta: boolean; jointPack: boolean },
  thresholds: StatusThresholds = DEFAULT_STATUS_THRESHOLDS,
  styles: MilestoneStatusStyles = DEFAULT_MILESTONE_STATUS_STYLES,
  opts: { fetchAll?: boolean } = {},
) {
  const fetchAll = opts.fetchAll ?? false
  const milestonesFn = useGetMilestoneRecords()
  const checklistsFn = useGetChecklists()
  const openChecklistsFn = useGetOpenChecklists()
  const issuesFn = useGetIssues()
  const openIssuesFn = useGetOpenIssues()
  const submittalsFn = useGetSubmittalsList()
  const netaFn = useGetNetaTrackerData()
  const jointPackFn = useGetJointPackData()
  const assetPlacesFn = useGetAssetPlaceOptions()

  async function reload() {
    void assetPlacesFn.trigger()
    let milestones: MilestoneRecord[]
    try {
      milestones = await milestonesFn.trigger().result
    } catch {
      return // milestonesFn.error is already set by useApiFn; nothing else to fetch without knowing criteria
    }
    const used = new Set(milestones.flatMap((m) => m.criteria.map((c) => c.module)))
    if (fetchAll || used.has('checklists')) {
      void checklistsFn.trigger()
      void openChecklistsFn.trigger()
    }
    if (fetchAll || used.has('issues')) {
      void issuesFn.trigger()
      void openIssuesFn.trigger()
    }
    if (fetchAll || used.has('submittals')) void submittalsFn.trigger()
    if (enabled.neta && (fetchAll || used.has('neta'))) void netaFn.trigger()
    if (enabled.jointPack && (fetchAll || used.has('jointpack'))) void jointPackFn.trigger()
  }

  useEffect(() => {
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled.neta, enabled.jointPack, fetchAll])

  const data: ModuleData = {
    checklists: [...(checklistsFn.data?.rows ?? []), ...(openChecklistsFn.data?.rows ?? [])],
    issues: [...(issuesFn.data?.rows ?? []), ...(openIssuesFn.data?.rows ?? [])],
    submittals: submittalsFn.data ?? [],
    neta: netaFn.data ?? { submissions: [], returnedFiles: [], syncedAt: null },
    jointPacks: jointPackFn.data?.rows ?? [],
    assetPlaces: assetPlacesFn.data ?? [],
  }

  const computed: ComputedMilestone[] = (milestonesFn.data ?? []).map((m) => ({ ...m, progress: computeMilestoneProgress(m.criteria, data, thresholds, styles) }))

  return {
    computed,
    data,
    loading: milestonesFn.loading && !milestonesFn.data,
    error: milestonesFn.error,
    reload,
  }
}

/* ---------------------------------------------------------------------------------------------
 * Display helpers for the ArcLab redesign (Deliverables screen)
 * ------------------------------------------------------------------------------------------- */

export const MILESTONE_MODULE_LABEL = MODULE_LABEL

/** Deliverable status bucket → the design system's StatusBadge status, as the design maps them. */
export const MILESTONE_BADGE: Record<Milestone['status'], 'success' | 'inProgress' | 'partial' | 'failure'> = {
  complete: 'success',
  go: 'inProgress',
  caution: 'partial',
  hold: 'failure',
}

/** "COMPLETE" → "Complete"; labels someone typed in mixed case are left alone. */
export function niceStatusLabel(label: string): string {
  const t = label.trim()
  if (!t) return t
  return t === t.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase() : t
}

function shortList(items: string[], noun: string): string {
  if (items.length === 0) return `no ${noun} picked yet`
  if (items.length <= 3) return items.join(', ')
  return `${items.slice(0, 2).join(', ')} +${items.length - 2} more`
}

/** The three lines the design shows per criterion: module, scope and what counts as done. */
export function criterionParts(c: MilestoneCriterion): { module: string; scope: string; done: string } {
  if (c.module === 'neta') {
    return {
      module: MODULE_LABEL.neta,
      scope: `${c.tab} · ${c.zones.length === 0 ? 'All zones' : shortList(c.zones, 'zones')}`,
      done: NETA_FLAG_LABELS[c.flag],
    }
  }
  const scope = c.scope.by === 'areas' ? `Area · ${shortList(c.scope.areas, 'areas')}` : `Assets · ${shortList(c.scope.assets, 'assets')}`
  if (c.module === 'jointpack') return { module: MODULE_LABEL.jointpack, scope, done: 'Top, side and bottom photographed' }
  const pri = c.module === 'issues' && c.priorities.length > 0 ? ` · ${c.priorities.join('/')}` : ''
  return {
    module: MODULE_LABEL[c.module],
    scope: scope + pri,
    done: c.targetStatuses.length === 0 ? 'No target status picked yet' : c.targetStatuses.join(', '),
  }
}

/** A fresh criterion for the given module, with nothing picked yet. */
export function blankCriterion(module: MilestoneCriterion['module']): MilestoneCriterion {
  if (module === 'neta') return { module: 'neta', tab: 'Submissions', zones: [], flag: 'submittedToGoogle' }
  if (module === 'jointpack') return { module, scope: { by: 'assets', assets: [] } }
  if (module === 'issues') return { module, scope: { by: 'assets', assets: [] }, targetStatuses: [], priorities: [] }
  return { module, scope: { by: 'assets', assets: [] }, targetStatuses: [] }
}
