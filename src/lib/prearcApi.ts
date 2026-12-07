/**
 * Pre-Arc data access (tables in supabase/prearc.sql, automations in the prearc-automations Edge
 * Function). Everything is scoped to CURRENT_PROJECT.
 *
 * Writes are deliberately small so two people working at once don't overwrite each other:
 * project-level settings are one row per key (arcapp_prearc_state), per-task settings are upserted
 * column by column (arcapp_prearc_tasks), and notes/proofs are separate rows.
 *
 * The To-Do board can show each person's Pre-Arc tasks with loadMyPreArcTodos() and move them
 * with setPreArcTaskStatus() (the design's "inbox" between the two screens).
 */
import { supabase } from './supabaseClient'
import { CURRENT_PROJECT } from './project'
import { buildModel, rowsToState, whoLabel } from '../pages/arcapp/prearc/core'
import type { Answer, Entry, EntryRow, Member, PreArcState, ProofKind, RunRow, StateRow, StatusCls, TaskRow, TaskSettings, TaskStatus } from '../pages/arcapp/prearc/core'

const T_STATE = 'arcapp_prearc_state'
const T_TASKS = 'arcapp_prearc_tasks'
const T_ENTRIES = 'arcapp_prearc_entries'
const T_RUNS = 'arcapp_prearc_runs'

/** True when the error means supabase/prearc.sql hasn't been run yet. */
export function isPreArcSetupMissing(message: string): boolean {
  return /relation .*arcapp_prearc_.* does not exist|Could not find the table .*arcapp_prearc_|schema cache/i.test(message)
}

async function myEmail(): Promise<string> {
  const { data } = await supabase.auth.getSession()
  return data.session?.user.email ?? ''
}

// ---------------------------------------------------------------------------------------------
// Load
// ---------------------------------------------------------------------------------------------

export async function loadPreArcState(): Promise<PreArcState> {
  const [st, tk, en, rn] = await Promise.all([
    supabase.from(T_STATE).select('state_key, value').eq('project_key', CURRENT_PROJECT),
    supabase.from(T_TASKS).select('task_id, status, assignee, auto_off, proof_required, proof_type, proof_label').eq('project_key', CURRENT_PROJECT),
    supabase.from(T_ENTRIES).select('id, task_id, kind, body, link, code, author, created_at').eq('project_key', CURRENT_PROJECT).order('created_at', { ascending: true }),
    supabase.from(T_RUNS).select('id, task_id, rule, service, outcome, summary, recipients, detail, run_by, created_at').eq('project_key', CURRENT_PROJECT).order('created_at', { ascending: false }).limit(300),
  ])
  const err = st.error || tk.error || en.error || rn.error
  if (err) throw new Error(err.message)
  return rowsToState((st.data ?? []) as StateRow[], (tk.data ?? []) as TaskRow[], (en.data ?? []) as EntryRow[], (rn.data ?? []) as RunRow[])
}

// ---------------------------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------------------------

/** Upserts one project-level setting; null deletes it. */
export async function putPreArcKey(key: string, value: unknown | null): Promise<void> {
  if (value === null || value === undefined) {
    const { error } = await supabase.from(T_STATE).delete().eq('project_key', CURRENT_PROJECT).eq('state_key', key)
    if (error) throw new Error(error.message)
    return
  }
  const { error } = await supabase
    .from(T_STATE)
    .upsert({ project_key: CURRENT_PROJECT, state_key: key, value, updated_by: await myEmail(), updated_at: new Date().toISOString() }, { onConflict: 'project_key,state_key' })
  if (error) throw new Error(error.message)
}

export function answerValue(answer: Answer | null, asked: boolean): { answer: Answer | null; asked: boolean } | null {
  return answer || asked ? { answer, asked } : null
}

/** Upserts only the given per-task columns, leaving the others as they are. */
export async function patchPreArcTask(taskId: string, patch: TaskSettings): Promise<void> {
  const row: Record<string, unknown> = { project_key: CURRENT_PROJECT, task_id: taskId, updated_by: await myEmail(), updated_at: new Date().toISOString() }
  if ('status' in patch) row.status = patch.status ?? null
  if ('assignee' in patch) row.assignee = patch.assignee ?? null
  if ('autoOff' in patch) row.auto_off = patch.autoOff ? true : null
  if ('proofRequired' in patch) row.proof_required = patch.proofRequired ?? null
  if ('proofType' in patch) row.proof_type = (patch.proofType as ProofKind | null | undefined) ?? null
  if ('proofLabel' in patch) row.proof_label = patch.proofLabel ?? null
  const { error } = await supabase.from(T_TASKS).upsert(row, { onConflict: 'project_key,task_id' })
  if (error) throw new Error(error.message)
}

/** Clears the proof rules on every task ("Reset to defaults"). */
export async function resetPreArcProofRules(): Promise<void> {
  const { error } = await supabase
    .from(T_TASKS)
    .update({ proof_required: null, proof_type: null, proof_label: null, updated_by: await myEmail(), updated_at: new Date().toISOString() })
    .eq('project_key', CURRENT_PROJECT)
  if (error) throw new Error(error.message)
}

export async function addPreArcEntry(taskId: string, kind: 'note' | 'proof', e: { text: string; link?: string; code?: string; by: string }): Promise<Entry> {
  const { data, error } = await supabase
    .from(T_ENTRIES)
    .insert({ project_key: CURRENT_PROJECT, task_id: taskId, kind, body: e.text, link: e.link ?? '', code: e.code ?? '', author: e.by, created_by: await myEmail() })
    .select('id, task_id, kind, body, link, code, author, created_at')
    .single()
  if (error) throw new Error(error.message)
  const r = data as EntryRow
  return { id: r.id, taskId: r.task_id, kind, text: r.body, link: r.link, code: r.code, by: r.author, at: r.created_at }
}

export async function deletePreArcEntry(id: string): Promise<void> {
  const { error } = await supabase.from(T_ENTRIES).delete().eq('project_key', CURRENT_PROJECT).eq('id', id)
  if (error) throw new Error(error.message)
}

// ---------------------------------------------------------------------------------------------
// Automations (prearc-automations Edge Function)
// ---------------------------------------------------------------------------------------------

export type AutomationRequest =
  | { action: 'task'; taskId: string }
  | { action: 'ready' }
  | { action: 'welcome'; group: string; name: string }
  | { action: 'access' }
  | { action: 'std'; rule: 'crit' | 'digest' | 'cal' }

export type AutomationResult = { ok: boolean; message: string }

export async function runPreArcAutomation(req: AutomationRequest): Promise<AutomationResult> {
  try {
    const { data, error } = await supabase.functions.invoke('prearc-automations', { body: { projectKey: CURRENT_PROJECT, ...req } })
    if (error) {
      const ctx = (error as { context?: Response }).context
      const detail = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null
      return { ok: false, message: detail?.error || error.message || 'The automation service returned an error.' }
    }
    return { ok: !!data?.ok, message: String(data?.message || data?.error || (data?.ok ? 'Done.' : 'Nothing was run.')) }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : 'The automation could not be run.' }
  }
}

// ---------------------------------------------------------------------------------------------
// Live updates
// ---------------------------------------------------------------------------------------------

/** Calls onChange whenever any Pre-Arc row of this project changes. Returns an unsubscribe. */
export function subscribePreArc(onChange: () => void): () => void {
  const filter = `project_key=eq.${CURRENT_PROJECT}`
  const ch = supabase.channel(`prearc-${CURRENT_PROJECT}-${Math.random().toString(36).slice(2)}`)
  ;[T_STATE, T_TASKS, T_ENTRIES, T_RUNS].forEach((table) => {
    ch.on('postgres_changes', { event: '*', schema: 'public', table, filter }, () => onChange())
  })
  ch.subscribe()
  return () => {
    void supabase.removeChannel(ch)
  }
}

// ---------------------------------------------------------------------------------------------
// To-Do integration (the design's Pre-Arc "inbox")
// ---------------------------------------------------------------------------------------------

export type PreArcTodo = {
  /** The Pre-Arc task id (its name). */
  id: string
  status: StatusCls
  statusLabel: string
  /** e.g. "Mon, Jan 5 · SR-3 D2" */
  due: string
  overdue: boolean
  needProof: boolean
  proofed: boolean
  /** Owner groups, e.g. "PreCx + PreCx Liaisons". */
  groups: string
  /** Assigned to this person alone (not just their group). */
  personal: boolean
  crit: boolean
  follow: boolean
}

/** The needed Pre-Arc tasks that belong to a person (matched by email, or by name if the
 * member was added without one). */
export async function loadMyPreArcTodos(person: { email?: string | null; name?: string | null }): Promise<PreArcTodo[]> {
  const m = buildModel(await loadPreArcState())
  const email = (person.email || '').toLowerCase()
  const name = (person.name || '').trim()
  const isMe = (x: Member) => (!!email && (x.email || '').toLowerCase() === email) || (!!name && x.name === name)
  return m.neededTasks
    .filter((d) => !d.pim && m.peopleFor(d).some(isMe))
    .sort((a, b) => m.dueKey(a) - m.dueKey(b))
    .map((d) => {
      const [sc, sl] = m.status(d.id)
      return {
        id: d.id,
        status: sc,
        statusLabel: sl,
        due: m.dueLbl(d).replace('Due ', ''),
        overdue: m.isLate(d),
        needProof: m.needsProof(d),
        proofed: m.hasProof(d.id),
        groups: d.who.map(whoLabel).join(' + '),
        personal: !!m.assignee(d),
        crit: !!d.crit,
        follow: !!d.follow,
      }
    })
}

/** Moves a Pre-Arc task (from the To-Do board). Refuses "done" when proof is still needed. */
export async function setPreArcTaskStatus(taskId: string, status: TaskStatus | null): Promise<{ ok: boolean; message: string }> {
  if (status === 'done') {
    const m = buildModel(await loadPreArcState())
    const d = m.byId[taskId]
    if (d && m.needsProof(d) && !m.hasProof(taskId)) return { ok: false, message: 'Log proof of completion on the Pre-Arc screen before marking this task done.' }
  }
  await patchPreArcTask(taskId, { status })
  return { ok: true, message: '' }
}
