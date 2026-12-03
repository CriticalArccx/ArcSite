import { useState } from 'react'
import { useSaveWorkflowItem, useDeleteWorkflowItem, slugifyItemKey } from '../../../lib/api'
import type { WorkflowItem } from '../workflowItems'
import { Card, EmptyState, Field, Icon, Modal, Notice, Switch } from '../../../arclab/ui'

type Workflow = { id: string; activities: string[]; items: string[] }

/**
 * Item keys that have an on-site form today — the cases ActivityDrawer.tsx's renderItem handles.
 * Any other catalog item shows as "Not built yet" (the drawer shows a placeholder for it). Add a
 * key here when its form is built.
 */
const BUILT_ITEM_KEYS = new Set(['late_time_personnel', 'tamper_seal', 'joint_pack_photos', 'rtft', 'cmms_data_collection'])

type Props = {
  /** Full catalog (including disabled items), any order — sorted alphabetically here. */
  items: WorkflowItem[]
  /** Used to show usage and block deleting an item a workflow still uses. */
  workflows: Workflow[]
  canEdit: boolean
  /** Re-fetch the catalog in the parent after a change. */
  onChanged: () => void
}

type FormState = { key: string; label: string; description: string; enabled: boolean }
const EMPTY_FORM: FormState = { key: '', label: '', description: '', enabled: true }

/** Settings → Workflows → "Workflow items": the catalog workflows draw from, with Built / Not built yet. */
export default function WorkflowItemsManager({ items, workflows, canEdit, onChanged }: Props) {
  const saveFn = useSaveWorkflowItem()
  const deleteFn = useDeleteWorkflowItem()

  const [formOpen, setFormOpen] = useState(false)
  const [editingKey, setEditingKey] = useState<string | null>(null) // null = adding
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [keyTouched, setKeyTouched] = useState(false)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const sorted = [...items].sort((a, b) => a.label.localeCompare(b.label))
  const usageCount = (key: string) => workflows.filter((w) => w.items.includes(key)).length

  function openNew() {
    setEditingKey(null)
    setForm(EMPTY_FORM)
    setKeyTouched(false)
    setFormError('')
    setConfirmDelete(false)
    setFormOpen(true)
  }
  function openEdit(it: WorkflowItem) {
    setEditingKey(it.key)
    setForm({ key: it.key, label: it.label, description: it.description, enabled: it.enabled })
    setFormError('')
    setConfirmDelete(false)
    setFormOpen(true)
  }
  function closeForm() {
    setFormOpen(false)
    setEditingKey(null)
    setFormError('')
  }

  function onLabelChange(label: string) {
    setForm((f) => ({ ...f, label, key: keyTouched || editingKey ? f.key : slugifyItemKey(label) }))
  }

  async function save() {
    const key = form.key.trim()
    const label = form.label.trim()
    if (!label) {
      setFormError('A label is required.')
      return
    }
    if (!key) {
      setFormError('A key is required.')
      return
    }
    if (!editingKey && items.some((i) => i.key === key)) {
      setFormError(`"${key}" is already in use.`)
      return
    }
    // sort_order is a stable insertion order; new items go after everything so far.
    const sortOrder = editingKey
      ? (items.find((i) => i.key === editingKey)?.sortOrder ?? 0)
      : items.length
        ? Math.max(...items.map((i) => i.sortOrder)) + 10
        : 10

    setSaving(true)
    setFormError('')
    try {
      await saveFn.trigger({ key, label, description: form.description, enabled: form.enabled, sortOrder }).result
      onChanged()
      closeForm()
    } catch (err) {
      setFormError('Failed to save: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  async function remove(key: string) {
    setSaving(true)
    setFormError('')
    try {
      await deleteFn.trigger({ key }).result
      onChanged()
      closeForm()
    } catch (err) {
      setFormError('Failed to delete: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  const editingUses = editingKey ? usageCount(editingKey) : 0

  return (
    <Card style={{ display: 'block' }}>
      <div className="stack-s" style={{ padding: 4 }}>
        <div className="between">
          <h2 className="h2">Workflow items</h2>
          {canEdit && (
            <button type="button" className="btn btn-outline" onClick={openNew}>
              <Icon name="plus" size={16} />
              New item
            </button>
          )}
        </div>
        <span className="muted">The list workflows can draw from. Each workflow sets its own order.</span>
        <div>
          {sorted.length === 0 && <EmptyState>No items yet.</EmptyState>}
          {sorted.map((it) => {
            const uses = usageCount(it.key)
            const built = BUILT_ITEM_KEYS.has(it.key)
            return (
              <div className="set-row" key={it.key} style={{ alignItems: 'flex-start' }}>
                <span style={{ flex: 1, minWidth: 0 }} className="stack-s">
                  <span style={{ fontSize: 14, opacity: it.enabled ? 1 : 0.6 }}>{it.label}</span>
                  {(it.description || uses > 0 || !it.enabled) && (
                    <span className="muted" style={{ gap: 0 }}>
                      {[!it.enabled ? 'Disabled' : '', uses > 0 ? `Used by ${uses} workflow${uses === 1 ? '' : 's'}` : '', it.description].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </span>
                <span className={built ? 'ready-chip' : 'na'} style={{ whiteSpace: 'nowrap', alignSelf: 'center' }}>
                  {built ? 'Built' : 'Not built yet'}
                </span>
                {canEdit && (
                  <button type="button" className="icon-btn" aria-label={`Edit ${it.label}`} style={{ alignSelf: 'center' }} onClick={() => openEdit(it)}>
                    <Icon name="edit" size={18} />
                  </button>
                )}
              </div>
            )
          })}
        </div>
        {!canEdit && <span className="muted">Only authorized editors can manage workflow items.</span>}
      </div>

      {formOpen && canEdit && (
        <Modal
          title={editingKey ? 'Edit item' : 'New item'}
          onClose={closeForm}
          width={560}
          footer={
            <div className="row" style={{ width: '100%' }}>
              {editingKey && !confirmDelete && (
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ marginRight: 'auto', color: '#d64545' }}
                  disabled={saving || editingUses > 0}
                  title={editingUses > 0 ? 'Remove it from every workflow first.' : undefined}
                  onClick={() => setConfirmDelete(true)}
                >
                  <Icon name="trash" size={16} />
                  Delete
                </button>
              )}
              {editingKey && confirmDelete && (
                <span className="row" style={{ marginRight: 'auto' }}>
                  <span className="muted">Delete this item?</span>
                  <button type="button" className="btn btn-primary" style={{ background: '#d64545', color: '#fff' }} disabled={saving} onClick={() => void remove(editingKey)}>
                    {saving ? 'Deleting…' : 'Yes, delete'}
                  </button>
                  <button type="button" className="btn btn-outline" disabled={saving} onClick={() => setConfirmDelete(false)}>
                    Keep
                  </button>
                </span>
              )}
              <button type="button" className="btn btn-outline" disabled={saving} onClick={closeForm}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
                {saving ? 'Saving…' : editingKey ? 'Save changes' : 'Add item'}
              </button>
            </div>
          }
        >
          <div className="stack">
            <Field label="Label" htmlFor="wfi-label">
              <input id="wfi-label" className="input" value={form.label} placeholder="e.g. Equipment photos" onChange={(e) => onLabelChange(e.target.value)} />
            </Field>
            <Field label="Key" htmlFor="wfi-key" hint={editingKey ? 'Fixed once created — workflows store it.' : 'Filled in from the label; edit if needed.'}>
              <input
                id="wfi-key"
                className="input mono"
                value={form.key}
                placeholder="e.g. equipment_photos"
                disabled={!!editingKey}
                onChange={(e) => {
                  setKeyTouched(true)
                  setForm((f) => ({ ...f, key: e.target.value.toLowerCase() }))
                }}
              />
            </Field>
            <Field label="Description" htmlFor="wfi-desc">
              <textarea
                id="wfi-desc"
                className="input"
                value={form.description}
                placeholder="What this item captures — shown as a hint on-site"
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              />
            </Field>
            <div className="set-row" style={{ borderTop: 0, padding: 0 }}>
              <span style={{ flex: 1 }}>
                <b style={{ fontWeight: 600 }}>Enabled</b>
                <br />
                <span className="muted">Can be added to new or edited workflows. Workflows already using it keep it either way.</span>
              </span>
              <Switch on={form.enabled} onChange={(v) => setForm((f) => ({ ...f, enabled: v }))} label="Enabled" />
            </div>
            {formError && <Notice warn>{formError}</Notice>}
          </div>
        </Modal>
      )}
    </Card>
  )
}
