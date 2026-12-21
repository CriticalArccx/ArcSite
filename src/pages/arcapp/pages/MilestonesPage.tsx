import { useEffect, useMemo, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useGetCxAlloySettingsSheet, useSaveMilestone, useDeleteMilestone, SUBMITTAL_STATUSES, type MilestoneCriterion, type MilestoneStatusStyles } from '../../../lib/api'
import {
  useMilestonesWithProgress,
  distinctAreas,
  criterionParts,
  blankCriterion,
  niceStatusLabel,
  MILESTONE_BADGE,
  type ComputedMilestone,
  type StatusThresholds,
} from '../milestones'
import { MilestoneRing } from '../components/MilestonesPanel'
import MilestoneCriteriaBuilder from '../components/MilestoneCriteriaBuilder'
import MilestoneStatusThresholdsManager from '../components/MilestoneStatusThresholdsManager'
import MilestoneStatusStylesManager from '../components/MilestoneStatusStylesManager'
import ModuleSettingsSection from '../components/ModuleSettingsSection'
import { GBoard, ViewSeg, useStoredView } from '../components/WorkViews'
import type { GItem } from '../components/WorkViews'
import { fmtDate } from '../utils'
import type { ShellContext } from '../ShellContext'
import ModuleBand from '../../../arclab/ModuleBand'
import { Bar, Card, DataTable, EmptyState, Icon, Modal, Notice, StatusBadge } from '../../../arclab/ui'
import type { Column, Status } from '../../../arclab/ui'
import '../components/workViews.css'

type FormState = { name: string; dueDate: string; criteria: MilestoneCriterion[] }
const EMPTY_FORM: FormState = { name: '', dueDate: '', criteria: [] }

function distinctZones(...lists: Array<Array<{ zone: string }>>): string[] {
  const set = new Set<string>()
  for (const list of lists) for (const r of list) if (r.zone.trim()) set.add(r.zone.trim())
  return Array.from(set).sort((a, b) => a.localeCompare(b))
}

/** StatusBadge status + label for a deliverable (unconfigured ones read "No criteria"). */
function badgeOf(m: ComputedMilestone): { s: Status; l: string } {
  if (!m.progress.configured) return { s: 'draft', l: 'No criteria' }
  return { s: MILESTONE_BADGE[m.progress.status], l: niceStatusLabel(m.progress.label) }
}

type Row = { id: string; name: string; due: string; dueSort: string; pct: number; s: Status; l: string }

export default function MilestonesPage() {
  const ctx = useOutletContext<ShellContext>()
  const thresholds: StatusThresholds = {
    complete: ctx.milestoneCompleteThreshold,
    go: ctx.milestoneGoThreshold,
    caution: ctx.milestoneCautionThreshold,
  }
  const styles = ctx.milestoneStatusStyles
  const { computed, data, loading, error, reload } = useMilestonesWithProgress(
    { neta: ctx.netaTrackerEnabled, jointPack: ctx.jointPackEnabled },
    thresholds,
    styles,
    { fetchAll: true }, // the criteria builder needs every module's picker options on hand
  )
  const cxSettingsFn = useGetCxAlloySettingsSheet()
  const saveFn = useSaveMilestone()
  const deleteFn = useDeleteMilestone()

  useEffect(() => {
    void cxSettingsFn.trigger()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [view, setView] = useStoredView('deliverables', 'cards')
  const [selId, setSelId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const settingsRef = useRef<HTMLDivElement>(null)

  const canEdit = ctx.canEdit
  const sel = computed.find((m) => m.id === selId) ?? computed[0] ?? null

  useEffect(() => {
    setConfirmDelete(false)
    setDeleteError('')
  }, [sel?.id])

  async function saveThresholds(next: StatusThresholds) {
    await Promise.all([
      ctx.onSaveSetting('milestone_complete_threshold', String(next.complete)),
      ctx.onSaveSetting('milestone_go_threshold', String(next.go)),
      ctx.onSaveSetting('milestone_caution_threshold', String(next.caution)),
    ])
  }
  async function saveStyles(next: MilestoneStatusStyles) {
    await ctx.onSaveSetting('milestone_status_styles', JSON.stringify(next))
  }

  const criteriaOptions = useMemo(
    () => ({
      assets: data.assetPlaces.map((p) => p.asset),
      areas: distinctAreas(data.assetPlaces),
      checklistStatuses: cxSettingsFn.data?.checklistStatuses ?? [],
      issueStatuses: cxSettingsFn.data?.issueStatuses ?? [],
      issuePriorities: cxSettingsFn.data?.issuePriorities ?? [],
      submittalStatuses: SUBMITTAL_STATUSES,
      netaZones: distinctZones(data.neta.submissions, data.neta.returnedFiles),
      netaEnabled: ctx.netaTrackerEnabled,
      jointPackEnabled: ctx.jointPackEnabled,
    }),
    [data.assetPlaces, cxSettingsFn.data, data.neta, ctx.netaTrackerEnabled, ctx.jointPackEnabled],
  )

  function openNew() {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setFormError('')
    setFormOpen(true)
  }
  function openEdit(m: ComputedMilestone, addCriterion = false) {
    setEditingId(m.id)
    setForm({ name: m.name, dueDate: m.dueDate, criteria: addCriterion ? [...m.criteria, blankCriterion('checklists')] : m.criteria })
    setFormError('')
    setFormOpen(true)
  }
  function closeForm() {
    if (saving) return
    setFormOpen(false)
    setEditingId(null)
    setForm(EMPTY_FORM)
    setFormError('')
  }

  async function save() {
    if (!form.name.trim()) {
      setFormError('A name is required.')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const res = await saveFn.trigger({ id: editingId ?? undefined, name: form.name, dueDate: form.dueDate, criteria: form.criteria }).result
      const newId = (res as { id?: string } | undefined)?.id
      if (newId) setSelId(newId)
      setFormOpen(false)
      setEditingId(null)
      setForm(EMPTY_FORM)
      reload()
    } catch (err) {
      setFormError('Failed to save: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  async function doDelete(id: string) {
    setSaving(true)
    setDeleteError('')
    try {
      await deleteFn.trigger({ id }).result
      setConfirmDelete(false)
      setSelId(null)
      reload()
    } catch (err) {
      setDeleteError('Failed to delete: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  function openSettings() {
    setSettingsOpen(true)
    window.setTimeout(() => settingsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0)
  }

  /* ----- view data ----- */

  const items: GItem[] = computed.map((m) => {
    const b = badgeOf(m)
    return {
      id: m.id,
      g: m.progress.configured ? m.progress.status : 'none',
      s: b.s,
      l: b.l,
      title: m.name,
      sub: `${m.dueDate ? `Due ${fmtDate(m.dueDate)}` : 'No due date'} · ${m.criteria.length} criteri${m.criteria.length === 1 ? 'on' : 'a'}`,
      meta: `${m.progress.pct}% complete`,
      selected: sel?.id === m.id,
      onPick: () => setSelId(m.id),
    }
  })
  const groups: Array<[string, string, Status?]> = [
    ['complete', niceStatusLabel(styles.complete.label), 'success'],
    ['go', niceStatusLabel(styles.go.label), 'inProgress'],
    ['caution', niceStatusLabel(styles.caution.label), 'partial'],
    ['hold', niceStatusLabel(styles.hold.label), 'failure'],
    ['none', 'No criteria', 'draft'],
  ]
  const rows: Row[] = computed.map((m) => {
    const b = badgeOf(m)
    return { id: m.id, name: m.name, due: m.dueDate ? fmtDate(m.dueDate) : '—', dueSort: m.dueDate || '9999', pct: m.progress.pct, s: b.s, l: b.l }
  })
  const columns: Column<Row>[] = [
    { key: 'name', label: 'Deliverable' },
    { key: 'due', label: 'Due', sortValue: (r) => r.dueSort },
    { key: 'pct', label: 'Progress', type: 'number', align: 'right', render: (r) => `${r.pct}%`, sortValue: (r) => r.pct },
    { key: 's', label: 'Status', render: (r) => <StatusBadge status={r.s} label={r.l} size="compact" />, sortValue: (r) => r.pct },
  ]

  const selBadge = sel ? badgeOf(sel) : null

  return (
    <>
      <ModuleBand
        id="deliverables"
        actions={
          <>
            <button type="button" className={'icon-btn' + (loading ? ' ws-spin' : '')} title="Refresh" aria-label="Refresh deliverables" onClick={reload}>
              <Icon name="refresh" />
            </button>
            {canEdit && (
              <button type="button" className="btn btn-primary" onClick={openNew}>
                <Icon name="plus" size={16} />
                Add deliverable
              </button>
            )}
          </>
        }
      />

      <div className="row m-tools">
        <span className="lbl">Thresholds</span>
        <StatusBadge status="success" label={`${niceStatusLabel(styles.complete.label)} ${thresholds.complete}%`} size="compact" />
        <StatusBadge status="inProgress" label={`${niceStatusLabel(styles.go.label)} ${thresholds.go}%+`} size="compact" />
        <StatusBadge status="partial" label={`${niceStatusLabel(styles.caution.label)} ${thresholds.caution}%+`} size="compact" />
        <StatusBadge status="failure" label={`${niceStatusLabel(styles.hold.label)} below ${thresholds.caution}%`} size="compact" />
        <button type="button" className="rowbtn" style={{ marginLeft: 4, fontSize: 13 }} onClick={openSettings}>
          Change
        </button>
      </div>

      {error && !loading && (
        <Notice warn>
          Couldn’t load deliverables ({error}).{' '}
          <button type="button" className="rowbtn" onClick={reload}>
            Retry
          </button>
        </Notice>
      )}

      <div className="as-split">
        <div className="stack">
          <div className="between m-tools">
            <ViewSeg value={view} onChange={setView} />
            {!canEdit && <span className="muted">Sign in as an authorized editor to add or edit deliverables.</span>}
          </div>

          {loading ? (
            <div className="surface">
              <EmptyState>Loading deliverables…</EmptyState>
            </div>
          ) : computed.length === 0 ? (
            <div className="surface">
              <EmptyState>No deliverables yet.{canEdit ? ' Use “Add deliverable” to set up the first one.' : ''}</EmptyState>
            </div>
          ) : view === 'board' ? (
            <GBoard items={items} groups={groups} hideEmpty={['none']} />
          ) : view === 'cards' ? (
            <div className="stack">
              {computed.map((m) => {
                const b = badgeOf(m)
                return (
                  <button
                    key={m.id}
                    type="button"
                    className={'dir-item' + (sel?.id === m.id ? ' sel' : '')}
                    aria-pressed={sel?.id === m.id}
                    onClick={() => setSelId(m.id)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 16,
                      background: 'var(--neutrals-lightmode-light-mode-Surface)',
                      border: '1px solid var(--neutrals-lightmode-light-mode-Border)',
                      padding: 16,
                    }}
                  >
                    <MilestoneRing pct={m.progress.pct} color={m.progress.configured ? m.progress.color : undefined} />
                    <span className="stack-s" style={{ flex: 1, gap: 4, minWidth: 0 }}>
                      <b style={{ fontWeight: 600, fontSize: 16, overflowWrap: 'anywhere' }}>{m.name}</b>
                      <span className="muted">
                        {m.dueDate ? `Due ${fmtDate(m.dueDate)}` : 'No due date'} · {m.criteria.length} criteri{m.criteria.length === 1 ? 'on' : 'a'}
                      </span>
                    </span>
                    <StatusBadge status={b.s} label={b.l} />
                  </button>
                )
              })}
            </div>
          ) : (
            <DataTable<Row> columns={columns} rows={rows} caption="Deliverables" onRowClick={(r) => setSelId(r.id)} activeRowId={sel?.id ?? null} />
          )}
        </div>

        <aside className="drawer-pane">
          <Card>
            {!sel ? (
              <EmptyState>Pick a deliverable to see its criteria.</EmptyState>
            ) : (
              <div className="stack" style={{ padding: 4 }}>
                <div className="side-head">
                  <div className="stack-s" style={{ gap: 0, minWidth: 0 }}>
                    <span className="lbl">Deliverable</span>
                    <h2 className="h2" style={{ overflowWrap: 'anywhere' }}>
                      {sel.name}
                    </h2>
                    <span className="muted">{sel.dueDate ? `Due ${fmtDate(sel.dueDate)}` : 'No due date'}</span>
                  </div>
                  {selBadge && <StatusBadge status={selBadge.s} label={selBadge.l} />}
                </div>
                <div className="stack-s">
                  <div className="between">
                    <span className="flabel">Overall</span>
                    <span className="mono">{sel.progress.pct}%</span>
                  </div>
                  <Bar pct={sel.progress.pct} />
                  <span className="muted">Plain average of its criteria. Criteria with no matching items are left out.</span>
                </div>
                <h3 className="h3">Completion criteria</h3>
                {sel.criteria.length === 0 && <span className="muted">No criteria set yet. Add one to track progress automatically.</span>}
                {sel.criteria.map((c, i) => {
                  const p = criterionParts(c)
                  const r = sel.progress.results[i]
                  const pct = r && r.pct !== null ? Math.round(r.pct) : 0
                  return (
                    <div key={i} className="wf-item">
                      <div className="between">
                        <b style={{ fontWeight: 600 }}>{p.module}</b>
                        <span className="mono">{r && r.total > 0 ? `${r.satisfied} of ${r.total}` : 'No matching items'}</span>
                      </div>
                      <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '110px minmax(0,1fr)', gap: '4px 8px', fontSize: 13 }}>
                        <dt className="muted">Scope</dt>
                        <dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{p.scope}</dd>
                        <dt className="muted">Counts as done</dt>
                        <dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{p.done}</dd>
                      </dl>
                      <Bar pct={pct} />
                    </div>
                  )
                })}
                {canEdit && (
                  <div className="row">
                    <button type="button" className="btn btn-secondary" onClick={() => openEdit(sel, true)}>
                      <Icon name="plus" size={16} />
                      Add criterion
                    </button>
                    <button type="button" className="btn btn-outline" onClick={() => openEdit(sel)}>
                      <Icon name="edit" size={16} />
                      Edit
                    </button>
                    {!confirmDelete && (
                      <button type="button" className="btn btn-outline" onClick={() => setConfirmDelete(true)}>
                        <Icon name="trash" size={16} />
                        Delete
                      </button>
                    )}
                  </div>
                )}
                {confirmDelete && (
                  <div className="stack-s">
                    <span className="ws-err">Delete “{sel.name}”? This can’t be undone.</span>
                    <div className="row">
                      <button type="button" className="mini-btn no" disabled={saving} onClick={() => void doDelete(sel.id)}>
                        {saving ? '…' : 'Yes, delete'}
                      </button>
                      <button type="button" className="mini-btn" disabled={saving} onClick={() => setConfirmDelete(false)}>
                        Cancel
                      </button>
                    </div>
                    {deleteError && <span className="ws-err">{deleteError}</span>}
                  </div>
                )}
              </div>
            )}
          </Card>
        </aside>
      </div>

      <div ref={settingsRef}>
        <ModuleSettingsSection open={settingsOpen} onOpenChange={setSettingsOpen}>
          <MilestoneStatusThresholdsManager value={thresholds} canEdit={ctx.isAdmin} loading={ctx.settingsLoading} onSave={saveThresholds} />
          <MilestoneStatusStylesManager value={styles} canEdit={ctx.isAdmin} loading={ctx.settingsLoading} onSave={saveStyles} />
        </ModuleSettingsSection>
      </div>

      {formOpen && canEdit && (
        <Modal
          title={editingId ? 'Edit deliverable' : 'New deliverable'}
          onClose={closeForm}
          width={760}
          hint={formError ? <span className="ws-err">{formError}</span> : 'Progress is worked out live from the criteria.'}
          footer={
            <>
              <button type="button" className="btn btn-outline" disabled={saving} onClick={closeForm}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
                {saving ? 'Saving…' : editingId ? 'Save changes' : 'Add deliverable'}
              </button>
            </>
          }
        >
          <div className="as-split-w">
            <div className="field">
              <label htmlFor="ms-name">Name</label>
              <input id="ms-name" className="input" autoFocus placeholder="e.g. Data Hall A L3 complete" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="ms-due">Due date</label>
              <input id="ms-due" className="input" type="date" value={form.dueDate} onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} />
            </div>
          </div>
          <MilestoneCriteriaBuilder criteria={form.criteria} onChange={(criteria) => setForm((f) => ({ ...f, criteria }))} disabled={saving} options={criteriaOptions} />
        </Modal>
      )}
    </>
  )
}
