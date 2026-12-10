import { useEffect, useState, useMemo } from 'react'
import type { CSSProperties } from 'react'
import { useGetActivityOptions, useGetWorkflowItems, useGetWorkflows, useSaveWorkflows } from '../../../lib/api'
import { getWorkflowNames, saveWorkflowName } from '../../../lib/workflowNames'
import { OTHER_ACTIVITY, OTHER_ACTIVITY_LABEL, activityLabel, itemLabels, type WorkflowItem } from '../workflowItems'
import { Card, EmptyState, Field, Icon, Modal, Notice } from '../../../arclab/ui'
import WorkflowItemsManager from './WorkflowItemsManager'

type Workflow = { id: string; activities: string[]; items: string[] }

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `wf_${Date.now()}_${Math.random().toString(16).slice(2)}`
}

type Props = {
  /** Gates creating/editing/deleting Workflows (activity → items links). */
  canEdit: boolean
  /** Gates the Workflow items catalog beside it. */
  canEditItems: boolean
}

const CHECK_ROW: CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, minHeight: 40, fontSize: 14, cursor: 'pointer' }
const BOX: CSSProperties = { width: 18, height: 18, accentColor: '#4ebd4f', flex: 'none' }

/**
 * Settings → Workflows: each workflow links one or more Activity types to the ordered on-site
 * items shown when one is logged (ActivityDrawer). Left: the workflows; right: the item catalog
 * (WorkflowItemsManager). New/edit opens a modal with activity and item pickers and the on-site
 * order (drag, or the arrow buttons on touch screens).
 */
export default function WorkflowsBuilder({ canEdit, canEditItems }: Props) {
  const activitiesFn = useGetActivityOptions()
  const itemsFn = useGetWorkflowItems()
  const workflowsFn = useGetWorkflows()
  const saveFn = useSaveWorkflows()

  const [workflows, setWorkflows] = useState<Workflow[]>([])
  /** null = the name column isn't there yet (supabase/workflow-names.sql not applied). */
  const [names, setNames] = useState<Record<string, string> | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [formName, setFormName] = useState('')
  const [formActivities, setFormActivities] = useState<string[]>([])
  const [formItems, setFormItems] = useState<string[]>([]) // ordered
  const [activitySearch, setActivitySearch] = useState('')
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)

  function load() {
    void activitiesFn.trigger()
    void itemsFn.trigger()
    void workflowsFn.trigger()
    void getWorkflowNames().then(setNames)
  }
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (workflowsFn.data) setWorkflows(workflowsFn.data as Workflow[])
  }, [workflowsFn.data])

  const activities = (activitiesFn.data as string[] | undefined) ?? []
  const catalog = (itemsFn.data as WorkflowItem[] | undefined) ?? []
  // Retired items stay on existing workflows but can't be added to new ones. Alphabetical here;
  // the order that matters is set per workflow.
  const selectableItems = useMemo(() => catalog.filter((i) => i.enabled).sort((a, b) => a.label.localeCompare(b.label)), [catalog])
  const LABELS = useMemo(() => itemLabels(catalog), [catalog])

  const state = activitiesFn.error || workflowsFn.error || itemsFn.error ? 'error' : !activitiesFn.data || !workflowsFn.data || !itemsFn.data ? 'loading' : 'ready'

  // Activities already claimed by OTHER workflows (excluded from the picker).
  const claimedByOthers = useMemo(() => {
    const s = new Set<string>()
    for (const w of workflows) {
      if (w.id === editingId) continue
      for (const a of w.activities) s.add(a.toLowerCase())
    }
    return s
  }, [workflows, editingId])

  const availableActivities = useMemo(() => {
    const q = activitySearch.trim().toLowerCase()
    return activities.filter((a) => !claimedByOthers.has(a.toLowerCase()) && (!q || a.toLowerCase().includes(q)))
  }, [activities, claimedByOthers, activitySearch])
  /** ARC-703: the workflow (other than this one) that already holds "Other", if any. */
  const otherOwner = workflows.find((w) => w.id !== editingId && w.activities.includes(OTHER_ACTIVITY)) ?? null

  function openNew() {
    setEditingId(null)
    setFormName('')
    setFormActivities([])
    setFormItems([])
    setActivitySearch('')
    setFormError('')
    setFormOpen(true)
  }
  function openEdit(w: Workflow) {
    setEditingId(w.id)
    setFormName(names?.[w.id] ?? '')
    setFormActivities([...w.activities])
    setFormItems(w.items.filter((i) => LABELS[i]))
    setActivitySearch('')
    setFormError('')
    setFormOpen(true)
  }
  function closeForm() {
    setFormOpen(false)
    setEditingId(null)
    setFormError('')
  }

  function toggleActivity(activity: string, checked: boolean) {
    setFormActivities((prev) => (checked ? [...prev.filter((a) => a !== activity), activity] : prev.filter((a) => a !== activity)))
  }
  function toggleItem(key: string, checked: boolean) {
    setFormItems((prev) => (checked ? [...prev.filter((k) => k !== key), key] : prev.filter((k) => k !== key)))
  }

  // "Select all" acts on what's listed (respects the search); "Deselect all" clears everything.
  function selectAllActivities() {
    setFormActivities((prev) => Array.from(new Set([...prev, ...availableActivities])))
  }
  function selectAllItems() {
    setFormItems((prev) => [...prev, ...selectableItems.map((i) => i.key).filter((k) => !prev.includes(k))])
  }

  function reorder(from: number, to: number) {
    setFormItems((prev) => {
      if (from === to || from < 0 || to < 0 || from >= prev.length || to >= prev.length) return prev
      const next = [...prev]
      const [moved] = next.splice(from, 1)
      if (moved === undefined) return prev
      next.splice(to, 0, moved)
      return next
    })
  }

  async function persist(next: Workflow[]) {
    await saveFn.trigger({ workflows: next }).result
    setWorkflows(next)
  }

  async function save() {
    if (formActivities.length === 0) {
      setFormError('Choose at least one activity.')
      return
    }
    if (formItems.length === 0) {
      setFormError('Select at least one item.')
      return
    }
    const conflict = formActivities.find((a) => claimedByOthers.has(a.toLowerCase()))
    if (conflict) {
      setFormError(`"${activityLabel(conflict)}" already belongs to another workflow.`)
      return
    }

    const wf: Workflow = { id: editingId ?? newId(), activities: formActivities, items: formItems }
    const next = editingId ? workflows.map((w) => (w.id === editingId ? wf : w)) : [...workflows, wf]

    setSaving(true)
    setFormError('')
    try {
      await persist(next)
      if (names !== null && (names[wf.id] ?? '') !== formName.trim()) {
        await saveWorkflowName(wf.id, formName)
        setNames({ ...names, [wf.id]: formName.trim() })
      }
      closeForm()
    } catch (err) {
      setFormError('Failed to save: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  async function confirmDelete(id: string) {
    setSaving(true)
    setDeleteError('')
    try {
      await persist(workflows.filter((w) => w.id !== id))
      setDeleteId(null)
    } catch (err) {
      setDeleteError('Failed to delete: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  const deleting = workflows.find((w) => w.id === deleteId) ?? null
  const activitiesText = (w: Workflow) => w.activities.map(activityLabel).join(', ')
  const titleOf = (w: Workflow) => names?.[w.id] || activitiesText(w)

  return (
    <div className="as-split-w">
      <Card style={{ display: 'block' }}>
        <div className="stack" style={{ padding: 4 }}>
          <div className="between">
            <div className="stack-s" style={{ gap: 0 }}>
              <h2 className="h2">Workflows</h2>
              <span className="muted">
                Link Activity types to the ordered on-site items shown when they’re logged. Add <b>{OTHER_ACTIVITY_LABEL}</b> to a workflow to use it for every activity without its own.
              </span>
            </div>
            {canEdit && state === 'ready' && (
              <button type="button" className="btn btn-secondary" onClick={openNew}>
                <Icon name="plus" size={16} />
                New workflow
              </button>
            )}
          </div>

          {state === 'loading' && <EmptyState>Loading workflows…</EmptyState>}
          {state === 'error' && (
            <EmptyState tone="error">
              Couldn’t load workflows or activities.{' '}
              <button type="button" className="link-btn" onClick={load}>
                Retry
              </button>
            </EmptyState>
          )}
          {state === 'ready' && workflows.length === 0 && <EmptyState>No workflows yet. Create one to get started.</EmptyState>}
          {state === 'ready' &&
            workflows.map((w) => {
              const items = w.items.filter((i) => LABELS[i])
              return (
                <div className="wf-item" key={w.id}>
                  <div className="between" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                    <span className="stack-s" style={{ gap: 0, minWidth: 0 }}>
                      <b style={{ fontWeight: 600 }}>{titleOf(w)}</b>
                      {names?.[w.id] ? <span className="muted">{activitiesText(w)}</span> : null}
                      {w.activities.includes(OTHER_ACTIVITY) && <span className="muted">Other: every activity without its own workflow.</span>}
                    </span>
                    {canEdit && (
                      <span className="row" style={{ flexWrap: 'nowrap', gap: 4 }}>
                        <button type="button" className="icon-btn" aria-label={`Edit workflow ${titleOf(w)}`} onClick={() => openEdit(w)}>
                          <Icon name="edit" size={18} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`Delete workflow ${titleOf(w)}`}
                          onClick={() => {
                            setDeleteError('')
                            setDeleteId(w.id)
                          }}
                        >
                          <Icon name="trash" size={18} />
                        </button>
                      </span>
                    )}
                  </div>
                  {items.map((it, idx) => (
                    <div key={it} className="row" style={{ padding: '6px 8px', background: 'var(--as-sunk)', borderRadius: 6, flexWrap: 'nowrap' }}>
                      <span className="wf-num">{idx + 1}</span>
                      <span style={{ flex: 1, fontSize: 14 }}>{LABELS[it]}</span>
                    </div>
                  ))}
                </div>
              )
            })}
          {!canEdit && <span className="muted">Sign in as an editor to manage workflows.</span>}
        </div>
      </Card>

      {state === 'ready' ? (
        <WorkflowItemsManager items={catalog} workflows={workflows} canEdit={canEditItems} onChanged={() => itemsFn.trigger()} />
      ) : (
        <Card style={{ display: 'block' }}>
          <div className="stack-s" style={{ padding: 4 }}>
            <h2 className="h2">Workflow items</h2>
            <EmptyState>{state === 'error' ? 'Couldn’t load the item list.' : 'Loading…'}</EmptyState>
          </div>
        </Card>
      )}

      {formOpen && canEdit && (
        <Modal
          title={editingId ? 'Edit workflow' : 'New workflow'}
          onClose={closeForm}
          width={760}
          hint={formError ? <span style={{ color: '#d64545' }}>{formError}</span> : undefined}
          footer={
            <div className="row">
              <button type="button" className="btn btn-outline" disabled={saving} onClick={closeForm}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
                {saving ? 'Saving…' : editingId ? 'Save changes' : 'Save workflow'}
              </button>
            </div>
          }
        >
          <div className="stack">
            {names !== null && (
              <Field label="Name (optional)" htmlFor="wf-name">
                <input id="wf-name" className="input" value={formName} placeholder="e.g. Functional test" onChange={(e) => setFormName(e.target.value)} />
              </Field>
            )}

            <div className="field">
              <div className="between">
                <span className="flabel">Activities</span>
                <span className="row" style={{ gap: 12 }}>
                  <button
                    type="button"
                    className="link-btn"
                    style={{ fontSize: 13 }}
                    disabled={availableActivities.length === 0 || availableActivities.every((a) => formActivities.includes(a))}
                    onClick={selectAllActivities}
                  >
                    Select all{activitySearch.trim() ? ' shown' : ''}
                  </button>
                  <button type="button" className="link-btn" style={{ fontSize: 13 }} disabled={formActivities.length === 0} onClick={() => setFormActivities([])}>
                    Deselect all
                  </button>
                </span>
              </div>
              {formActivities.length > 0 && (
                <div className="row" style={{ gap: 6 }}>
                  {formActivities.map((a) => (
                    <span key={a} className="chip" style={{ gap: 4, paddingRight: 4 }}>
                      {activityLabel(a)}
                      <button
                        type="button"
                        aria-label={`Remove ${activityLabel(a)}`}
                        onClick={() => toggleActivity(a, false)}
                        style={{ all: 'unset', cursor: 'pointer', display: 'inline-flex', width: 20, height: 20, alignItems: 'center', justifyContent: 'center' }}
                      >
                        <Icon name="close" size={14} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {/* ARC-703: the default for every activity without its own workflow. */}
              <label style={{ ...CHECK_ROW, opacity: otherOwner ? 0.6 : 1, cursor: otherOwner ? 'not-allowed' : 'pointer' }}>
                <input
                  type="checkbox"
                  style={BOX}
                  disabled={Boolean(otherOwner)}
                  checked={formActivities.includes(OTHER_ACTIVITY)}
                  onChange={(e) => toggleActivity(OTHER_ACTIVITY, e.target.checked)}
                />
                <span className="stack-s" style={{ gap: 0 }}>
                  <b style={{ fontWeight: 600 }}>{OTHER_ACTIVITY_LABEL}</b>
                  <span className="muted" style={{ fontSize: 13 }}>
                    {otherOwner ? `Already used by “${titleOf(otherOwner)}”.` : 'Every activity that doesn’t have its own workflow, like a default.'}
                  </span>
                </span>
              </label>
              <input className="input" type="search" placeholder="Search activities…" aria-label="Search activities" value={activitySearch} onChange={(e) => setActivitySearch(e.target.value)} />
              <div style={{ maxHeight: 200, overflowY: 'auto', border: '1px solid var(--neutrals-lightmode-light-mode-Border)', borderRadius: 6, padding: '4px 12px' }}>
                {availableActivities.length === 0 ? (
                  <span className="muted">No matching activities.</span>
                ) : (
                  availableActivities.map((a) => (
                    <label key={a} style={CHECK_ROW}>
                      <input type="checkbox" style={BOX} checked={formActivities.includes(a)} onChange={(e) => toggleActivity(a, e.target.checked)} />
                      {a}
                    </label>
                  ))
                )}
              </div>
            </div>

            <div className="field">
              <div className="between">
                <span className="flabel">Items to include</span>
                <span className="row" style={{ gap: 12 }}>
                  <button type="button" className="link-btn" style={{ fontSize: 13 }} disabled={selectableItems.every((i) => formItems.includes(i.key))} onClick={selectAllItems}>
                    Select all
                  </button>
                  <button type="button" className="link-btn" style={{ fontSize: 13 }} disabled={formItems.length === 0} onClick={() => setFormItems([])}>
                    Deselect all
                  </button>
                </span>
              </div>
              <div className="as-grid2" style={{ gap: '0 16px' }}>
                {selectableItems.map((it) => (
                  <label key={it.key} style={CHECK_ROW} title={it.description || undefined}>
                    <input type="checkbox" style={BOX} checked={formItems.includes(it.key)} onChange={(e) => toggleItem(it.key, e.target.checked)} />
                    {it.label}
                  </label>
                ))}
              </div>
            </div>

            <div className="field">
              <span className="flabel">Order shown on-site</span>
              <span className="muted">Drag to reorder, or use the arrows.</span>
              {formItems.length === 0 ? (
                <span className="muted">Check items above to add them here.</span>
              ) : (
                <div className="stack-s" style={{ gap: 6 }}>
                  {formItems.map((key, idx) => (
                    <div
                      key={key}
                      className="row"
                      draggable
                      onDragStart={() => setDragIndex(idx)}
                      onDragOver={(e) => {
                        e.preventDefault()
                        if (overIndex !== idx) setOverIndex(idx)
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        if (dragIndex !== null) reorder(dragIndex, idx)
                        setDragIndex(null)
                        setOverIndex(null)
                      }}
                      onDragEnd={() => {
                        setDragIndex(null)
                        setOverIndex(null)
                      }}
                      style={{
                        padding: '4px 8px',
                        background: 'var(--as-sunk)',
                        borderRadius: 6,
                        flexWrap: 'nowrap',
                        cursor: 'grab',
                        opacity: dragIndex === idx ? 0.5 : 1,
                        boxShadow: overIndex === idx && dragIndex !== idx ? 'inset 0 2px 0 #4ebd4f' : undefined,
                      }}
                    >
                      <span className="muted" aria-hidden="true">
                        ⋮⋮
                      </span>
                      <span className="wf-num">{idx + 1}</span>
                      <span style={{ flex: 1, fontSize: 14 }}>{LABELS[key]}</span>
                      <button type="button" className="icon-btn" aria-label={`Move ${LABELS[key]} up`} disabled={idx === 0} onClick={() => reorder(idx, idx - 1)}>
                        <Icon name="chevronLeft" size={18} style={{ transform: 'rotate(90deg)' }} />
                      </button>
                      <button type="button" className="icon-btn" aria-label={`Move ${LABELS[key]} down`} disabled={idx === formItems.length - 1} onClick={() => reorder(idx, idx + 1)}>
                        <Icon name="chevronDown" size={18} />
                      </button>
                      <button type="button" className="icon-btn" aria-label={`Remove ${LABELS[key]}`} onClick={() => toggleItem(key, false)}>
                        <Icon name="close" size={18} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}

      {deleting && (
        <Modal
          title="Delete workflow?"
          onClose={() => setDeleteId(null)}
          footer={
            <div className="row">
              <button type="button" className="btn btn-outline" disabled={saving} onClick={() => setDeleteId(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" style={{ background: '#d64545', color: '#fff' }} disabled={saving} onClick={() => void confirmDelete(deleting.id)}>
                {saving ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          }
        >
          <div className="stack-s">
            <p style={{ margin: 0 }}>
              <b>{titleOf(deleting)}</b> will be removed.{' '}
              {deleting.activities.includes(OTHER_ACTIVITY)
                ? 'Activities without their own workflow go back to showing every enabled item.'
                : workflows.some((w) => w.id !== deleting.id && w.activities.includes(OTHER_ACTIVITY))
                  ? 'Its activities move to the Other workflow.'
                  : 'Its activities go back to showing every enabled item.'}
            </p>
            {deleteError && <Notice warn>{deleteError}</Notice>}
          </div>
        </Modal>
      )}
    </div>
  )
}
