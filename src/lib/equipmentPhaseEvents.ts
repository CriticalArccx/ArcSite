/**
 * Phase completion dates for the Equipment Tracker's Calendar view (ArcLab redesign).
 *
 * The tracker data synced from the project sheet has no dates, so ArcSite records the day it first
 * sees each asset's L2/L3/L4 phase complete in `arcapp_equipment_phase_events`
 * (supabase/equipment-phase-events.sql). Until that SQL is applied, loadPhaseEvents reports
 * `available: false` and the calendar shows a notice instead.
 */
import { supabase } from './supabaseClient'
import { CURRENT_PROJECT } from './project'

export type PhaseLevelKey = 'L2' | 'L3' | 'L4'

export type PhaseEvent = {
  asset: string
  level: PhaseLevelKey
  /** yyyy-mm-dd */
  completedOn: string
  backfilled: boolean
}

export type PhaseEventsResult = { available: boolean; events: PhaseEvent[]; error?: string }

const TABLE = 'arcapp_equipment_phase_events'

function isMissingTable(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false
  return err.code === '42P01' || err.code === 'PGRST205' || /does not exist|could not find the table/i.test(err.message ?? '')
}

export async function loadPhaseEvents(): Promise<PhaseEventsResult> {
  const events: PhaseEvent[] = []
  // Paged: PostgREST caps a single response at 1000 rows and a big site has several thousand phases.
  for (let from = 0; ; from += 1000) {
    const res = await supabase
      .from(TABLE)
      .select('asset, level, completed_on, backfilled')
      .eq('project_key', CURRENT_PROJECT)
      .order('id')
      .range(from, from + 999)
    if (res.error) {
      if (isMissingTable(res.error)) return { available: false, events: [] }
      return { available: true, events, error: res.error.message }
    }
    const rows = (res.data ?? []) as Array<{ asset: string; level: PhaseLevelKey; completed_on: string; backfilled: boolean }>
    for (const r of rows) events.push({ asset: r.asset, level: r.level, completedOn: r.completed_on, backfilled: !!r.backfilled })
    if (rows.length < 1000) break
  }
  return { available: true, events }
}

export type PhaseObservation = { asset: string; level: PhaseLevelKey; applicable: boolean; complete: boolean }

function localIsoDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/**
 * Brings the stored events in line with what the latest sync shows: adds a dated event for every
 * phase newly complete, and removes the event of any phase that has been reopened. Returns the
 * updated event list. Needs an authorized ArcSite user; RLS refuses the write otherwise and the
 * caller just keeps showing the events it already has.
 */
export async function syncPhaseEvents(observed: PhaseObservation[], existing: PhaseEvent[], syncedAt: string | null): Promise<PhaseEvent[]> {
  const key = (a: string, l: string) => `${a}\u0000${l}`
  const have = new Map(existing.map((e) => [key(e.asset, e.level), e]))
  const firstEver = existing.length === 0
  const day = localIsoDate(syncedAt && !Number.isNaN(Date.parse(syncedAt)) ? new Date(syncedAt) : new Date())

  const toAdd: PhaseEvent[] = []
  const toRemove: PhaseEvent[] = []
  const seen = new Set<string>()
  for (const o of observed) {
    if (!o.asset) continue
    const k = key(o.asset, o.level)
    if (seen.has(k)) continue
    seen.add(k)
    const cur = have.get(k)
    if (o.complete && !cur) toAdd.push({ asset: o.asset, level: o.level, completedOn: day, backfilled: firstEver })
    else if (!o.complete && o.applicable && cur) toRemove.push(cur)
  }
  if (!toAdd.length && !toRemove.length) return existing

  const { data: auth } = await supabase.auth.getUser()
  const who = auth.user?.email ?? null

  for (let i = 0; i < toAdd.length; i += 500) {
    const chunk = toAdd.slice(i, i + 500).map((e) => ({
      project_key: CURRENT_PROJECT,
      asset: e.asset,
      level: e.level,
      completed_on: e.completedOn,
      backfilled: e.backfilled,
      recorded_by: who,
    }))
    const res = await supabase.from(TABLE).upsert(chunk, { onConflict: 'project_key,asset,level', ignoreDuplicates: true })
    if (res.error) throw new Error(res.error.message)
  }
  for (const level of ['L2', 'L3', 'L4'] as const) {
    const assets = toRemove.filter((e) => e.level === level).map((e) => e.asset)
    for (let i = 0; i < assets.length; i += 200) {
      const res = await supabase.from(TABLE).delete().eq('project_key', CURRENT_PROJECT).eq('level', level).in('asset', assets.slice(i, i + 200))
      if (res.error) throw new Error(res.error.message)
    }
  }

  const removed = new Set(toRemove.map((e) => key(e.asset, e.level)))
  return existing.filter((e) => !removed.has(key(e.asset, e.level))).concat(toAdd)
}
