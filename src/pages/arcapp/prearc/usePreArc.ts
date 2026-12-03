import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  addPreArcEntry,
  answerValue,
  deletePreArcEntry,
  isPreArcSetupMissing,
  loadPreArcState,
  patchPreArcTask,
  putPreArcKey,
  resetPreArcProofRules,
  runPreArcAutomation,
  subscribePreArc,
} from '../../../lib/prearcApi'
import type { AutomationRequest, AutomationResult } from '../../../lib/prearcApi'
import { buildModel, emptyState } from './core'
import type { Answer, Entry, Member, PreArcState, TaskSettings } from './core'

/**
 * Loads the project's Pre-Arc data, keeps it live (realtime + refresh on focus) and exposes the
 * edits the screen makes. Every edit is applied locally first so the screen responds at once,
 * then saved; if the save fails the error is shown and the data is reloaded from Supabase.
 */
export function usePreArc(meName: string) {
  const [state, setState] = useState<PreArcState>(emptyState)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [setupMissing, setSetupMissing] = useState(false)
  const [busy, setBusy] = useState('')
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const stateRef = useRef(state)
  stateRef.current = state
  const pending = useRef(0)

  const reload = useCallback(async () => {
    try {
      const s = await loadPreArcState()
      // Don't let a refresh that started before a local edit finished undo it on screen.
      if (pending.current === 0) setState(s)
      setError('')
      setSetupMissing(false)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (isPreArcSetupMissing(msg)) setSetupMissing(true)
      else setError(msg)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
    let t: ReturnType<typeof setTimeout> | null = null
    const soon = () => {
      if (t) clearTimeout(t)
      t = setTimeout(() => void reload(), 400)
    }
    const unsub = subscribePreArc(soon)
    const onFocus = () => soon()
    window.addEventListener('focus', onFocus)
    return () => {
      unsub()
      window.removeEventListener('focus', onFocus)
      if (t) clearTimeout(t)
    }
  }, [reload])

  /** Apply locally, then persist. */
  const commit = useCallback(
    (local: (s: PreArcState) => PreArcState, save: () => Promise<unknown>, after?: () => void) => {
      setState((s) => local(s))
      pending.current++
      save()
        .then(() => after?.())
        .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
        .finally(() => {
          pending.current--
          if (pending.current === 0) void reload()
        })
    },
    [reload],
  )

  const model = useMemo(() => buildModel(state), [state])

  // ---- PIM checklist ----
  const setAnswer = useCallback(
    (id: string, v: Answer | null) => {
      const s = stateRef.current
      const asked = v === 'later' ? true : v ? !!s.asked[id] : false
      commit(
        (cur) => {
          const ans = { ...cur.ans }
          if (v) ans[id] = v
          else delete ans[id]
          const ak = { ...cur.asked }
          if (asked) ak[id] = true
          else delete ak[id]
          return { ...cur, ans, asked: ak }
        },
        () => putPreArcKey('answer:' + id, answerValue(v, asked)),
      )
    },
    [commit],
  )
  const setText = useCallback(
    (field: 'sr0' | 'kick' | 'team', v: string, after?: () => void) => {
      commit((cur) => ({ ...cur, [field]: v }), () => putPreArcKey(field, v.trim() ? v : null), after)
    },
    [commit],
  )
  const setReqs = useCallback((reqs: string[]) => commit((cur) => ({ ...cur, reqs }), () => putPreArcKey('reqs', reqs.length ? reqs : null)), [commit])
  const setGear = useCallback(
    (key: string, list: string[]) => commit((cur) => ({ ...cur, gear: { ...cur.gear, [key]: list } }), () => putPreArcKey('gear:' + key, list.length ? list : null)),
    [commit],
  )
  const setStdOff = useCallback(
    (key: string, off: boolean) => commit((cur) => ({ ...cur, stdOff: { ...cur.stdOff, [key]: off } }), () => putPreArcKey('std:' + key, off ? { off: true } : null)),
    [commit],
  )
  const setConfig = useCallback(
    (key: 'driveFolder' | 'rtftTemplate', v: string) =>
      commit((cur) => ({ ...cur, config: { ...cur.config, [key]: v } }), () => putPreArcKey('config:' + key, v.trim() ? v.trim() : null)),
    [commit],
  )

  // ---- people ----
  const setMembers = useCallback(
    (group: string, list: Member[], after?: () => void) => {
      const s = stateRef.current
      const before = s.members[group] || []
      const removed = before.filter((m) => !list.some((x) => x.name === m.name)).map((m) => m.name)
      const others = Object.keys(s.members).filter((g) => g !== group)
      // A removed person who isn't in any other group loses their task assignments.
      const orphaned = removed.filter((n) => !others.some((g) => (s.members[g] || []).some((m) => m.name === n)))
      const unassign = Object.keys(s.tasks).filter((id) => s.tasks[id].assignee && orphaned.indexOf(s.tasks[id].assignee as string) >= 0)
      commit(
        (cur) => {
          const tasks = { ...cur.tasks }
          unassign.forEach((id) => { tasks[id] = { ...tasks[id], assignee: null } })
          return { ...cur, members: { ...cur.members, [group]: list }, tasks }
        },
        async () => {
          await putPreArcKey('members:' + group, list.length ? list : null)
          await Promise.all(unassign.map((id) => patchPreArcTask(id, { assignee: null })))
        },
        after,
      )
    },
    [commit],
  )

  // ---- tasks ----
  const patchTask = useCallback(
    (id: string, patch: TaskSettings) => commit((cur) => ({ ...cur, tasks: { ...cur.tasks, [id]: { ...(cur.tasks[id] || {}), ...patch } } }), () => patchPreArcTask(id, patch)),
    [commit],
  )
  const resetProofRules = useCallback(
    () =>
      commit(
        (cur) => {
          const tasks: PreArcState['tasks'] = {}
          Object.keys(cur.tasks).forEach((id) => { tasks[id] = { ...cur.tasks[id], proofRequired: null, proofType: null, proofLabel: null } })
          return { ...cur, tasks }
        },
        () => resetPreArcProofRules(),
      ),
    [commit],
  )

  // ---- notes and proofs ----
  const addEntry = useCallback(
    async (taskId: string, kind: 'note' | 'proof', e: { text: string; link?: string; code?: string; by?: string }, thenDone?: boolean) => {
      const by = e.by || meName
      const temp: Entry = { id: 'tmp-' + Math.random().toString(36).slice(2), taskId, kind, text: e.text, link: e.link ?? '', code: e.code ?? '', by, at: new Date().toISOString() }
      const key = kind === 'proof' ? 'proofs' : 'notes'
      commit(
        (cur) => {
          const map = { ...cur[key], [taskId]: (cur[key][taskId] || []).concat([temp]) }
          const next = { ...cur, [key]: map }
          if (thenDone) next.tasks = { ...cur.tasks, [taskId]: { ...(cur.tasks[taskId] || {}), status: 'done' } }
          return next
        },
        async () => {
          await addPreArcEntry(taskId, kind, { ...e, by })
          if (thenDone) await patchPreArcTask(taskId, { status: 'done' })
        },
      )
    },
    [commit, meName],
  )
  const removeEntry = useCallback(
    (entry: Entry) => {
      const key = entry.kind === 'proof' ? 'proofs' : 'notes'
      commit(
        (cur) => ({ ...cur, [key]: { ...cur[key], [entry.taskId]: (cur[key][entry.taskId] || []).filter((x) => x.id !== entry.id) } }),
        () => (entry.id.startsWith('tmp-') ? Promise.resolve() : deletePreArcEntry(entry.id)),
      )
    },
    [commit],
  )

  // ---- automations ----
  const runAutomation = useCallback(
    async (req: AutomationRequest, label: string): Promise<AutomationResult> => {
      setBusy(label)
      try {
        const r = await runPreArcAutomation(req)
        setFlash({ ok: r.ok, text: r.message })
        return r
      } finally {
        setBusy('')
        void reload()
      }
    },
    [reload],
  )

  return {
    state, model, loading, error, setupMissing, busy, flash,
    clearError: () => setError(''), clearFlash: () => setFlash(null), reload,
    setAnswer, setText, setReqs, setGear, setStdOff, setConfig, setMembers,
    patchTask, resetProofRules, addEntry, removeEntry, runAutomation,
  }
}

export type PreArcStore = ReturnType<typeof usePreArc>
