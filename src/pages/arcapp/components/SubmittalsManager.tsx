import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { useOutletContext } from 'react-router-dom'
import {
  useGetAssetOptions,
  useGetSubmittalsList,
  useSaveSubmittalRecord,
  useDeleteSubmittalRecord,
  useUploadSubmittalFile,
  useAddSubmittalNote,
  SUBMITTAL_STATUSES,
} from '../../../lib/api'
import type { Submittal } from '../../../lib/api'
import ModuleBand from '../../../arclab/ModuleBand'
import { Card, DataTable, Drawer, EmptyState, Icon, Modal, Seg, StatusBadge } from '../../../arclab/ui'
import type { Column, Status } from '../../../arclab/ui'
import type { ShellContext } from '../ShellContext'
import { localIsoDate } from '../utils'
import MultiSelectPicker from './MultiSelectPicker'
import SubmittalExemptAssetsManager from './SubmittalExemptAssetsManager'
import { DetailRow, useViewMode } from './GroupViews'

type SubStatus = (typeof SUBMITTAL_STATUSES)[number]

const STATUS_TONE: Record<string, Status> = {
  'Not Started': 'notStarted',
  'In Review': 'inProgress',
  Approved: 'success',
  Rejected: 'failure',
}
const STATUS_LABEL: Record<string, string> = {
  'Not Started': 'Not started',
  'In Review': 'In review',
  Approved: 'Approved',
  Rejected: 'Rejected',
}
const statusOf = (s: Submittal) => s.reviewStatus || 'Not Started'

type FormState = { title: string; reviewStatus: string; assets: string[] }
const EMPTY_FORM: FormState = { title: '', reviewStatus: SUBMITTAL_STATUSES[0], assets: [] }

function fmtAt(iso: string) {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/** Append-only notes log (newest first) with an "Add a note" row for editors. */
function NotesLog({ submittal, canEdit, onChanged }: { submittal: Submittal; canEdit: boolean; onChanged: () => void }) {
  const addFn = useAddSubmittalNote()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const inputId = `nt-${submittal.id}`

  async function addNote() {
    const text = draft.trim()
    if (!text) return
    setError('')
    try {
      await addFn.trigger({ id: submittal.id, text }).result
      setDraft('')
      onChanged()
    } catch (err) {
      setError('Failed to add note: ' + (err instanceof Error ? err.message : String(err)))
    }
  }

  const notes = [...submittal.notesLog].reverse()
  return (
    <div className="stack-s">
      <span className="lbl">Notes</span>
      {notes.length === 0 && <span className="muted">No notes yet.</span>}
      {notes.map((n, i) => (
        <div className="note-log" key={i}>
          <span>
            <b>{n.author || 'Unknown'}</b> · <span className="muted">{fmtAt(n.at)}</span>
          </span>
          <span style={{ whiteSpace: 'pre-wrap' }}>{n.text}</span>
        </div>
      ))}
      {canEdit && (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            void addNote()
          }}
        >
          <label className="dd-sr" htmlFor={inputId}>
            Add a note
          </label>
          <input id={inputId} className="input" placeholder="Add a note" value={draft} onChange={(e) => setDraft(e.target.value)} style={{ flex: 1, width: 'auto' }} />
          <button type="submit" className="btn btn-secondary" disabled={addFn.loading || !draft.trim()}>
            {addFn.loading ? 'Adding…' : 'Add'}
          </button>
        </form>
      )}
      {error && <span className="q-hint err">{error}</span>}
    </div>
  )
}

function FileLink({ s, small }: { s: Submittal; small?: boolean }) {
  if (!s.fileUrl) return <span className="muted">No file attached</span>
  return (
    <a
      className="link-btn"
      href={s.fileUrl}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      style={{ fontWeight: 430, fontSize: small ? 13 : 14, overflowWrap: 'anywhere', display: 'inline-flex', alignItems: 'center', gap: 6 }}
    >
      {!small && <Icon name="submittals" size={16} />}
      {s.fileName || 'View file'}
    </a>
  )
}

function StatusSelect({ s, id, busy, small, onChange }: { s: Submittal; id: string; busy: boolean; small?: boolean; onChange: (v: string) => void }) {
  return (
    <div className="field">
      <label className="dd-sr" htmlFor={id}>
        {small ? 'Move to' : 'Status'}
      </label>
      <select
        id={id}
        className="input"
        style={small ? { minHeight: 36, fontSize: 13 } : undefined}
        value={statusOf(s)}
        disabled={busy}
        onChange={(e) => onChange(e.target.value)}
      >
        {SUBMITTAL_STATUSES.map((st) => (
          <option key={st} value={st}>
            {st}
          </option>
        ))}
      </select>
    </div>
  )
}

export default function SubmittalsManager({ canEdit }: { canEdit: boolean }) {
  const ctx = useOutletContext<ShellContext>()
  const assetsFn = useGetAssetOptions()
  const listFn = useGetSubmittalsList()
  const saveFn = useSaveSubmittalRecord()
  const deleteFn = useDeleteSubmittalRecord()
  const uploadFn = useUploadSubmittalFile()

  function load() {
    void assetsFn.trigger()
    void listFn.trigger()
  }
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const assets = (assetsFn.data as string[] | null) ?? []
  const submittals = useMemo(() => listFn.data ?? [], [listFn.data])
  const exemptAssets = ctx.submittalExemptAssets
  const state = assetsFn.error || listFn.error ? 'error' : !assetsFn.data || !listFn.data ? 'loading' : 'ready'
  const loading = assetsFn.loading || listFn.loading

  // Assets that don't need a submittal at all (marked exempt) never count against the total, so
  // "missing" only ever flags assets that genuinely still need one.
  const missingAssets = useMemo(() => {
    const exemptSet = new Set(exemptAssets)
    const covered = new Set(submittals.flatMap((s) => s.assets))
    return assets.filter((a) => !exemptSet.has(a) && !covered.has(a))
  }, [assets, exemptAssets, submittals])

  const [view, setView] = useViewMode('submittals', 'board')
  const [statusFilter, setStatusFilter] = useState<'all' | SubStatus>('all')
  const filtered = useMemo(
    () => (view === 'board' || statusFilter === 'all' ? submittals : submittals.filter((s) => statusOf(s) === statusFilter)),
    [submittals, statusFilter, view],
  )

  const [exemptOpen, setExemptOpen] = useState(false)
  const [missingOpen, setMissingOpen] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [existingFile, setExistingFile] = useState<{ url: string; name: string } | null>(null)
  const [pickedFile, setPickedFile] = useState<File | null>(null)
  const [fileInputKey, setFileInputKey] = useState(0)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const [selected, setSelected] = useState<Array<string | number>>([])

  function openNew() {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setExistingFile(null)
    setPickedFile(null)
    setFileInputKey((k) => k + 1)
    setFormError('')
    setFormOpen(true)
  }
  function openEdit(s: Submittal) {
    setEditingId(s.id)
    setForm({ title: s.title, reviewStatus: statusOf(s), assets: [...s.assets] })
    setExistingFile(s.fileUrl ? { url: s.fileUrl, name: s.fileName || s.fileUrl } : null)
    setPickedFile(null)
    setFileInputKey((k) => k + 1)
    setFormError('')
    setFormOpen(true)
    setOpenId(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  function closeForm() {
    setFormOpen(false)
    setEditingId(null)
    setFormError('')
  }

  async function save() {
    if (!form.title.trim()) {
      setFormError('A title is required.')
      return
    }
    if (form.assets.length === 0) {
      setFormError('Select at least one asset this submittal covers.')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      let fileUrl = existingFile?.url ?? ''
      let fileName = existingFile?.name ?? ''
      if (pickedFile) {
        const uploaded = await uploadFn.trigger({ file: pickedFile }).result
        fileUrl = uploaded.url
        fileName = uploaded.name
      }
      await saveFn.trigger({
        id: editingId ?? undefined,
        title: form.title.trim(),
        fileUrl,
        fileName,
        assets: form.assets,
        reviewStatus: form.reviewStatus,
      }).result
      load()
      closeForm()
    } catch (err) {
      setFormError('Failed to save: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  async function changeStatus(s: Submittal, reviewStatus: string) {
    setStatusBusyId(s.id)
    setActionError('')
    try {
      await saveFn.trigger({ id: s.id, title: s.title, fileUrl: s.fileUrl, fileName: s.fileName, assets: s.assets, reviewStatus }).result
      load()
    } catch (err) {
      setActionError('Couldn’t change status: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setStatusBusyId(null)
    }
  }

  async function bulkStatus(ids: Array<string | number>, reviewStatus: string) {
    setActionError('')
    try {
      for (const id of ids) {
        const s = submittals.find((x) => x.id === id)
        if (!s || statusOf(s) === reviewStatus) continue
        await saveFn.trigger({ id: s.id, title: s.title, fileUrl: s.fileUrl, fileName: s.fileName, assets: s.assets, reviewStatus }).result
      }
      setSelected([])
    } catch (err) {
      setActionError('Couldn’t change status: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      load()
    }
  }

  async function confirmDelete(id: string) {
    setSaving(true)
    setActionError('')
    try {
      await deleteFn.trigger({ id }).result
      setConfirmDeleteId(null)
      setOpenId(null)
      load()
    } catch (err) {
      setActionError('Couldn’t delete: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  async function exportZip(list: Submittal[], suffix: string) {
    const withFiles = list.filter((s) => s.fileUrl)
    if (!withFiles.length) {
      setExportError('None of these submittals have a file attached.')
      return
    }
    setExporting(true)
    setExportError('')
    try {
      // Loaded on first use so the zip library isn't in every page load's bundle (ARC-321).
      const { default: JSZip } = await import('jszip')
      const zip = new JSZip()
      const usedNames = new Set<string>()
      for (const s of withFiles) {
        const res = await fetch(s.fileUrl)
        if (!res.ok) throw new Error(`Couldn't download "${s.title}" (HTTP ${res.status})`)
        const blob = await res.blob()
        const base = s.fileName || `${s.title}.bin`
        let name = base
        let n = 1
        while (usedNames.has(name)) {
          const dot = base.lastIndexOf('.')
          name = dot > 0 ? `${base.slice(0, dot)} (${n})${base.slice(dot)}` : `${base} (${n})`
          n += 1
        }
        usedNames.add(name)
        zip.file(name, blob)
      }
      const archive = await zip.generateAsync({ type: 'blob' })
      const url = URL.createObjectURL(archive)
      const a = document.createElement('a')
      a.href = url
      a.download = `submittals-${suffix}-${localIsoDate()}.zip`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setExportError('Export failed: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setExporting(false)
    }
  }

  const exportSuffix = view === 'board' || statusFilter === 'all' ? 'all' : statusFilter.toLowerCase().replace(/\s+/g, '-')
  const open = openId ? submittals.find((s) => s.id === openId) ?? null : null

  const titleBtn = (s: Submittal, style?: CSSProperties) => (
    <button
      type="button"
      className="link-btn"
      style={{ color: 'inherit', fontWeight: 600, textAlign: 'left', overflowWrap: 'anywhere', ...style }}
      onClick={(e) => {
        e.stopPropagation()
        setOpenId(s.id)
      }}
    >
      {s.title}
    </button>
  )

  type LRow = Submittal & { status: Status; notes: number; assetList: string }
  const lrows: LRow[] = filtered.map((s) => ({ ...s, status: STATUS_TONE[statusOf(s)] ?? 'notStarted', notes: s.notesLog.length, assetList: s.assets.join(', ') }))
  const lcols: Column<LRow>[] = [
    { key: 'title', label: 'Submittal', sortable: true, render: (s) => titleBtn(s), sortValue: (s) => s.title },
    { key: 'fileName', label: 'File', render: (s) => <FileLink s={s} small /> },
    { key: 'assetList', label: 'Assets', sortValue: (s) => s.assets.length },
    {
      key: 'status',
      label: 'Status',
      type: 'status',
      sortable: true,
      statusLabels: { notStarted: 'Not started', inProgress: 'In review', success: 'Approved', failure: 'Rejected' },
    },
    { key: 'notes', label: 'Notes', type: 'number', align: 'right', sortable: true },
  ]

  const missingLabel = `${missingAssets.length} asset${missingAssets.length === 1 ? '' : 's'} missing a submittal`
  const missingTitle = missingAssets.length
    ? missingAssets.slice(0, 4).join(', ') + (missingAssets.length > 4 ? `, +${missingAssets.length - 4}` : '')
    : 'Every asset that needs a submittal has one.'

  return (
    <>
      <ModuleBand
        id="submittals"
        actions={
          <>
            {state === 'ready' && (
              <button
                type="button"
                className={'cnt-chip' + (missingAssets.length ? ' alert' : '')}
                style={{ border: 0, cursor: 'pointer' }}
                title={missingTitle}
                onClick={() => setMissingOpen(true)}
              >
                {missingLabel}
              </button>
            )}
            <button type="button" className="btn btn-outline" onClick={() => setExemptOpen(true)}>
              Exempt assets
            </button>
            <button
              type="button"
              className="btn btn-outline"
              disabled={exporting || filtered.length === 0}
              title={`Download the ${filtered.length} submittal file(s) shown as one .zip`}
              onClick={() => void exportZip(filtered, exportSuffix)}
            >
              <Icon name="download" size={16} />
              {exporting ? 'Exporting…' : 'Export zip'}
            </button>
            {canEdit && (
              <button type="button" className="btn btn-primary" onClick={() => (formOpen && !editingId ? closeForm() : openNew())}>
                <Icon name="plus" size={16} />
                New submittal
              </button>
            )}
            <button type="button" className="icon-btn" title="Refresh" aria-label="Refresh submittals" disabled={loading} onClick={load}>
              <Icon name="refresh" />
            </button>
          </>
        }
      />

      {exportError && <div className="q-hint err">{exportError}</div>}
      {actionError && <div className="q-hint err">{actionError}</div>}
      {!canEdit && <span className="muted">Sign in as an authorized editor to add submittals, change status or leave notes.</span>}

      {formOpen && canEdit && (
        <Card style={{ display: 'block' }}>
          <form
            className="stack"
            style={{ padding: 4 }}
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <h2 className="h2">{editingId ? 'Edit submittal' : 'New submittal'}</h2>
            <div className="as-grid2">
              <div className="field">
                <label htmlFor="su-t">Title</label>
                <input
                  id="su-t"
                  className="input"
                  placeholder="e.g. ATS-2 factory test report"
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                />
              </div>
              <div className="field">
                <label htmlFor="su-f">File</label>
                <input key={fileInputKey} id="su-f" className="input" type="file" style={{ paddingTop: 6 }} onChange={(e) => setPickedFile(e.target.files?.[0] ?? null)} />
                <span className="muted">
                  {pickedFile
                    ? `Will upload: ${pickedFile.name}`
                    : existingFile
                      ? `Current file: ${existingFile.name} — choose a new one to replace it.`
                      : 'No file attached yet.'}
                </span>
              </div>
            </div>
            <div className="field" style={{ maxWidth: 320 }}>
              <label htmlFor="su-s">Review status</label>
              <select id="su-s" className="input" value={form.reviewStatus} onChange={(e) => setForm((f) => ({ ...f, reviewStatus: e.target.value }))}>
                {SUBMITTAL_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <MultiSelectPicker
              label="Assets covered"
              options={assets}
              selected={form.assets}
              onChange={(next) => setForm((f) => ({ ...f, assets: next }))}
              placeholder="Search assets"
            />
            {formError && <span className="q-hint err">{formError}</span>}
            <div className="row">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving…' : editingId ? 'Save changes' : 'Create submittal'}
              </button>
              <button type="button" className="btn btn-outline" disabled={saving} onClick={closeForm}>
                Cancel
              </button>
            </div>
          </form>
        </Card>
      )}

      <div className="between m-tools" style={{ flexWrap: 'wrap', gap: 12 }}>
        <Seg
          label="View"
          options={[
            { value: 'board', label: 'Board' },
            { value: 'cards', label: 'Cards' },
            { value: 'list', label: 'List' },
          ]}
          value={view}
          onChange={setView}
        />
        {view !== 'board' && (
          <Seg<'all' | SubStatus>
            label="Status filter"
            options={[{ value: 'all', label: 'All' }, ...SUBMITTAL_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))]}
            value={statusFilter}
            onChange={setStatusFilter}
          />
        )}
      </div>

      {state === 'loading' && (
        <div className="surface">
          <EmptyState>Loading submittals…</EmptyState>
        </div>
      )}
      {state === 'error' && (
        <div className="surface">
          <EmptyState tone="error">
            Couldn&apos;t load submittals or assets ({listFn.error || assetsFn.error}).{' '}
            <button type="button" className="btn btn-outline" onClick={load}>
              Retry
            </button>
          </EmptyState>
        </div>
      )}

      {state === 'ready' && submittals.length === 0 && (
        <div className="surface">
          <EmptyState>No submittals yet.{canEdit ? ' Use “New submittal” to upload the first one.' : ''}</EmptyState>
        </div>
      )}

      {state === 'ready' && submittals.length > 0 && view === 'list' && (
        <DataTable<LRow>
          columns={lcols}
          rows={lrows}
          caption="Submittals"
          selectable={canEdit}
          selected={selected}
          onSelectionChange={setSelected}
          bulkActions={[
            ...SUBMITTAL_STATUSES.map((st) => ({ label: `Mark ${STATUS_LABEL[st].toLowerCase()}`, onClick: (ids: Array<string | number>) => void bulkStatus(ids, st) })),
            {
              label: 'Export selected',
              onClick: (ids: Array<string | number>) => void exportZip(submittals.filter((s) => ids.includes(s.id)), 'selected'),
            },
          ]}
          onRowClick={(r) => setOpenId(r.id)}
          activeRowId={openId}
          empty="No submittals match this status."
        />
      )}

      {state === 'ready' && submittals.length > 0 && view === 'board' && (
        <div className="kanban gboard">
          {SUBMITTAL_STATUSES.map((st) => {
            const items = submittals.filter((s) => statusOf(s) === st)
            return (
              <section className="kcol" aria-label={STATUS_LABEL[st]} key={st}>
                <div className="kcol-h">
                  <StatusBadge status={STATUS_TONE[st]} label={STATUS_LABEL[st]} size="compact" />
                  <span className="cnt-chip">{items.length}</span>
                </div>
                {items.length === 0 && (
                  <p className="muted" style={{ margin: 0, padding: '8px 4px' }}>
                    Nothing here.
                  </p>
                )}
                {items.map((s) => {
                  const last = s.notesLog[s.notesLog.length - 1]
                  return (
                    <article className="tcard" key={s.id}>
                      {titleBtn(s, { fontSize: 14, lineHeight: 1.4 })}
                      <FileLink s={s} small />
                      <div className="row" style={{ gap: 4 }}>
                        {s.assets.slice(0, 3).map((a) => (
                          <span className="tag" key={a}>
                            {a}
                          </span>
                        ))}
                        {s.assets.length > 3 && <span className="muted">+{s.assets.length - 3}</span>}
                      </div>
                      {last && (
                        <span className="muted" style={{ fontSize: 12 }}>
                          {last.author}: {last.text}
                        </span>
                      )}
                      {canEdit && <StatusSelect s={s} id={`bs-${s.id}`} small busy={statusBusyId === s.id} onChange={(v) => void changeStatus(s, v)} />}
                    </article>
                  )
                })}
              </section>
            )
          })}
        </div>
      )}

      {state === 'ready' && submittals.length > 0 && view === 'cards' &&
        (filtered.length === 0 ? (
          <div className="surface">
            <EmptyState>No submittals match this status.</EmptyState>
          </div>
        ) : (
          <div className="as-grid2">
            {filtered.map((s) => (
              <Card style={{ display: 'block' }} key={s.id}>
                <div className="stack" style={{ padding: 4 }}>
                  <div className="between" style={{ alignItems: 'flex-start' }}>
                    <h2 className="h3">{titleBtn(s, { fontSize: 15 })}</h2>
                    <StatusBadge status={STATUS_TONE[statusOf(s)]} label={STATUS_LABEL[statusOf(s)]} size="compact" />
                  </div>
                  <FileLink s={s} />
                  <div className="row" style={{ gap: 6 }}>
                    {s.assets.map((a) => (
                      <span className="tag" key={a}>
                        {a}
                      </span>
                    ))}
                  </div>
                  {canEdit && <StatusSelect s={s} id={`st-${s.id}`} busy={statusBusyId === s.id} onChange={(v) => void changeStatus(s, v)} />}
                  <NotesLog submittal={s} canEdit={canEdit} onChanged={load} />
                </div>
              </Card>
            ))}
          </div>
        ))}

      {open && (
        <Drawer
          title={open.title}
          sub={`${open.assets.length} asset${open.assets.length === 1 ? '' : 's'} · updated ${fmtAt(open.updatedAt || open.createdAt)}${open.updatedBy ? ` by ${open.updatedBy}` : ''}`}
          onClose={() => {
            setOpenId(null)
            setConfirmDeleteId(null)
          }}
          footer={
            canEdit ? (
              confirmDeleteId === open.id ? (
                <>
                  <span className="muted" style={{ marginRight: 'auto' }}>
                    Delete this submittal?
                  </span>
                  <button type="button" className="btn btn-outline" disabled={saving} onClick={() => setConfirmDeleteId(null)}>
                    Cancel
                  </button>
                  <button type="button" className="btn btn-primary" style={{ background: '#d64545', color: '#fff' }} disabled={saving} onClick={() => void confirmDelete(open.id)}>
                    {saving ? 'Deleting…' : 'Yes, delete'}
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="btn btn-outline" style={{ marginRight: 'auto' }} onClick={() => setConfirmDeleteId(open.id)}>
                    <Icon name="trash" size={16} />
                    Delete
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => openEdit(open)}>
                    <Icon name="edit" size={16} />
                    Edit
                  </button>
                </>
              )
            ) : undefined
          }
        >
          <div>
            <StatusBadge status={STATUS_TONE[statusOf(open)]} label={STATUS_LABEL[statusOf(open)]} />
          </div>
          {canEdit && <StatusSelect s={open} id={`dr-${open.id}`} busy={statusBusyId === open.id} onChange={(v) => void changeStatus(open, v)} />}
          <DetailRow label="File">
            <FileLink s={open} />
          </DetailRow>
          <div className="stack-s">
            <span className="lbl">Assets covered ({open.assets.length})</span>
            <div className="row" style={{ gap: 6 }}>
              {open.assets.map((a) => (
                <span className="tag" key={a}>
                  {a}
                </span>
              ))}
            </div>
          </div>
          <NotesLog submittal={open} canEdit={canEdit} onChanged={load} />
        </Drawer>
      )}

      {exemptOpen && (
        <Modal title="Exempt assets" onClose={() => setExemptOpen(false)} width={640}>
          <SubmittalExemptAssetsManager
            value={exemptAssets}
            canEdit={ctx.isAdmin}
            loading={ctx.settingsLoading}
            onSave={(values) => ctx.onSaveSetting('submittal_exempt_assets', values.join(', '))}
          />
        </Modal>
      )}

      {missingOpen && (
        <Modal
          title={missingLabel}
          onClose={() => setMissingOpen(false)}
          width={560}
          footer={
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setMissingOpen(false)
                setExemptOpen(true)
              }}
            >
              Manage exempt assets
            </button>
          }
        >
          {missingAssets.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              Every asset that needs a submittal has at least one.
            </p>
          ) : (
            <div className="stack-s">
              <span className="muted">These assets aren’t covered by any submittal and aren’t marked exempt.</span>
              <div className="row" style={{ gap: 6 }}>
                {missingAssets.map((a) => (
                  <span className="tag" key={a}>
                    {a}
                  </span>
                ))}
              </div>
            </div>
          )}
        </Modal>
      )}
    </>
  )
}
