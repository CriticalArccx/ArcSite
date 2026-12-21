import { useEffect, useMemo, useState } from 'react'
import { useGetLessonsLearned, useSaveLessonLearned, useDeleteLessonLearned, LESSON_CATEGORIES } from '../../../lib/api'
import type { LessonLearned } from '../../../lib/api'
import ModuleBand from '../../../arclab/ModuleBand'
import { Card, DataTable, Drawer, EmptyState, Icon, Seg } from '../../../arclab/ui'
import type { Column } from '../../../arclab/ui'
import { localIsoDate } from '../utils'
import { DetailRow, GBoard, SearchBox, ViewSeg, useViewMode } from './GroupViews'
import type { GItem } from './GroupViews'

type FormState = { title: string; description: string; category: string; loggedAt: string }
function emptyForm(): FormState {
  return { title: '', description: '', category: LESSON_CATEGORIES[0], loggedAt: localIsoDate() }
}

function fmtDay(iso: string): string {
  if (!iso) return '—'
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

/** "Edited by X, Nov 18" when the entry was changed after it was first logged. */
function editedNote(l: LessonLearned): string {
  if (!l.updatedAt || !l.createdAt) return ''
  const diff = Date.parse(l.updatedAt) - Date.parse(l.createdAt)
  if (!(diff > 60_000)) return ''
  return `Edited${l.updatedBy ? ` by ${l.updatedBy}` : ''}, ${fmtDay(l.updatedAt)}`
}

const CHAT_TIP = (
  <>
    Tip: in the project’s Google Chat space, type <code className="mono">/lesson &lt;what you learned&gt;</code> to log one straight from Chat (it’s
    filed under Other).
  </>
)

/**
 * A quick, project-scoped log of things learned during commissioning — not asset/system-linked and
 * not attachment-bearing like Submittals, deliberately: this is meant for "write it down before
 * it's forgotten," not a formal root-cause record. New entries post to the project's Google Chat
 * space (saveLessonLearned → chat-notify).
 */
export default function LessonsLearnedManager({ canEdit }: { canEdit: boolean }) {
  const listFn = useGetLessonsLearned()
  const saveFn = useSaveLessonLearned()
  const deleteFn = useDeleteLessonLearned()

  function load() {
    void listFn.trigger()
  }
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const lessons = useMemo(() => listFn.data ?? [], [listFn.data])
  const state = listFn.error ? 'error' : !listFn.data ? 'loading' : 'ready'

  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')
  const [view, setView] = useViewMode('lessons', 'cards')
  const [openId, setOpenId] = useState<string | null>(null)

  const filtered = useMemo(() => {
    const f = q.trim().toLowerCase()
    return lessons.filter((l) => (cat === 'all' || l.category === cat) && (!f || (l.title + ' ' + l.description + ' ' + l.loggedBy).toLowerCase().includes(f)))
  }, [lessons, cat, q])

  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm())
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [savedMsg, setSavedMsg] = useState('')

  function openNew() {
    setEditingId(null)
    setForm(emptyForm())
    setFormError('')
    setSavedMsg('')
    setFormOpen(true)
  }
  function openEdit(l: LessonLearned) {
    setEditingId(l.id)
    setForm({ title: l.title, description: l.description, category: l.category, loggedAt: l.loggedAt || localIsoDate() })
    setFormError('')
    setSavedMsg('')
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
    setSaving(true)
    setFormError('')
    try {
      const wasNew = !editingId
      await saveFn.trigger({
        id: editingId ?? undefined,
        title: form.title.trim(),
        description: form.description.trim(),
        category: form.category,
        loggedAt: form.loggedAt || localIsoDate(),
      }).result
      load()
      closeForm()
      setSavedMsg(wasNew ? 'Lesson saved and posted to the project’s Chat space.' : 'Lesson updated.')
    } catch (err) {
      setFormError('Failed to save: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  async function confirmDelete(id: string) {
    setSaving(true)
    setActionError('')
    try {
      await deleteFn.trigger({ id }).result
      setDeleteId(null)
      setOpenId(null)
      load()
    } catch (err) {
      setActionError('Couldn’t delete: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  const items: GItem[] = filtered.map((l) => ({
    id: l.id,
    title: l.title,
    sub: l.description,
    meta: [fmtDay(l.loggedAt), l.loggedBy].filter(Boolean).join(' · '),
    g: l.category,
  }))

  type LRow = LessonLearned & { d: string }
  const lrows: LRow[] = filtered.map((l) => ({ ...l, d: fmtDay(l.loggedAt) }))
  const lcols: Column<LRow>[] = [
    { key: 'title', label: 'Lesson', sortable: true },
    { key: 'category', label: 'Category', sortable: true },
    { key: 'd', label: 'Date', sortable: true, sortValue: (l) => l.loggedAt },
    { key: 'loggedBy', label: 'Logged by', sortable: true },
  ]

  const open = openId ? lessons.find((l) => l.id === openId) ?? null : null

  const deleteControls = (l: LessonLearned, inFooter?: boolean) =>
    deleteId === l.id ? (
      <>
        <span className="muted" style={inFooter ? { marginRight: 'auto' } : undefined}>
          Delete this lesson?
        </span>
        <button type="button" className="btn btn-outline" disabled={saving} onClick={() => setDeleteId(null)}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" style={{ background: '#d64545', color: '#fff' }} disabled={saving} onClick={() => void confirmDelete(l.id)}>
          {saving ? 'Deleting…' : 'Yes, delete'}
        </button>
      </>
    ) : (
      <>
        <button type="button" className="btn btn-outline" style={inFooter ? { marginRight: 'auto' } : undefined} onClick={() => setDeleteId(l.id)}>
          <Icon name="trash" size={16} />
          Delete
        </button>
        <button type="button" className={inFooter ? 'btn btn-primary' : 'btn btn-outline'} onClick={() => openEdit(l)}>
          <Icon name="edit" size={16} />
          Edit
        </button>
      </>
    )

  return (
    <>
      <ModuleBand
        id="lessons"
        actions={
          <>
            {state === 'ready' && <span className="cnt-chip">{lessons.length} logged</span>}
            {canEdit && (
              <button type="button" className="btn btn-primary" onClick={() => (formOpen && !editingId ? closeForm() : openNew())}>
                <Icon name="plus" size={16} />
                Log a lesson
              </button>
            )}
            <button type="button" className="icon-btn" title="Refresh" aria-label="Refresh lessons learned" disabled={listFn.loading} onClick={load}>
              <Icon name="refresh" />
            </button>
          </>
        }
      />

      {!canEdit && <span className="muted m-tools">Sign in as an authorized editor to log or edit lessons.</span>}
      {savedMsg && <span className="q-hint ok">{savedMsg}</span>}
      {actionError && <span className="q-hint err">{actionError}</span>}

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
            <h2 className="h2">{editingId ? 'Edit lesson' : 'New lesson'}</h2>
            <div className="field">
              <label htmlFor="ll-t">Title</label>
              <input
                id="ll-t"
                className="input"
                placeholder="e.g. Book load bank 3 weeks out, not 1"
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              />
            </div>
            <div className="field">
              <label htmlFor="ll-d">What happened and what to do next time</label>
              <textarea
                id="ll-d"
                className="input"
                style={{ minHeight: 96, padding: '8px 12px', resize: 'vertical' }}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              />
            </div>
            <div className="as-grid2">
              <div className="field">
                <label htmlFor="ll-c">Category</label>
                <select id="ll-c" className="input" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>
                  {LESSON_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="ll-date">Date it applies to</label>
                <input id="ll-date" type="date" className="input" value={form.loggedAt} onChange={(e) => setForm((f) => ({ ...f, loggedAt: e.target.value }))} />
              </div>
            </div>
            {!editingId && <span className="muted">Saving posts the new lesson to the project’s Google Chat space. {CHAT_TIP}</span>}
            {formError && <span className="q-hint err">{formError}</span>}
            <div className="row">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving…' : editingId ? 'Save changes' : 'Save lesson'}
              </button>
              <button type="button" className="btn btn-outline" disabled={saving} onClick={closeForm}>
                Cancel
              </button>
            </div>
          </form>
        </Card>
      )}

      <div className="row m-tools">
        <SearchBox id="ll-q" label="Search lessons" value={q} onChange={setQ} />
        <Seg label="Category" options={[{ value: 'all', label: 'All' }, ...LESSON_CATEGORIES.map((c) => ({ value: c as string, label: c as string }))]} value={cat} onChange={setCat} />
        <span style={{ marginLeft: 'auto' }}>
          <ViewSeg value={view} onChange={setView} />
        </span>
      </div>

      {state === 'loading' && (
        <div className="surface">
          <EmptyState>Loading lessons…</EmptyState>
        </div>
      )}
      {state === 'error' && (
        <div className="surface">
          <EmptyState tone="error">
            Couldn&apos;t load lessons learned ({listFn.error}).{' '}
            <button type="button" className="btn btn-outline" onClick={load}>
              Retry
            </button>
          </EmptyState>
        </div>
      )}
      {state === 'ready' && lessons.length === 0 && (
        <div className="surface">
          <EmptyState>
            No lessons logged yet.{canEdit ? ' Use “Log a lesson” to add the first one.' : ''}
            <br />
            {CHAT_TIP}
          </EmptyState>
        </div>
      )}

      {state === 'ready' && lessons.length > 0 && view === 'board' && (
        <GBoard
          cols={LESSON_CATEGORIES.filter((c) => cat === 'all' || c === cat).map((c) => ({ key: c, label: c }))}
          items={items}
          selectedId={openId}
          onPick={setOpenId}
        />
      )}

      {state === 'ready' && lessons.length > 0 && view === 'cards' &&
        (filtered.length === 0 ? (
          <div className="surface">
            <EmptyState>No lessons match.</EmptyState>
          </div>
        ) : (
          <div className="stack">
            {filtered.map((l) => {
              const edited = editedNote(l)
              return (
                <Card style={{ display: 'block' }} key={l.id}>
                  <div className="stack-s" style={{ padding: 4 }}>
                    <div className="between" style={{ alignItems: 'flex-start' }}>
                      <h2 className="h3">{l.title}</h2>
                      <span className="chip">{l.category}</span>
                    </div>
                    {l.description && <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{l.description}</p>}
                    <div className="between" style={{ flexWrap: 'wrap', gap: 8 }}>
                      <span className="muted">
                        {fmtDay(l.loggedAt)}
                        {l.loggedBy ? ` · Logged by ${l.loggedBy}` : ''}
                        {edited ? ` · ${edited}` : ''}
                      </span>
                      {canEdit && <span className="row">{deleteControls(l)}</span>}
                    </div>
                  </div>
                </Card>
              )
            })}
          </div>
        ))}

      {state === 'ready' && lessons.length > 0 && view === 'list' && (
        <DataTable<LRow> columns={lcols} rows={lrows} caption="Lessons learned" onRowClick={(r) => setOpenId(r.id)} activeRowId={openId} empty="No lessons match." />
      )}

      {open && (
        <Drawer
          title={open.title}
          sub={open.category}
          onClose={() => {
            setOpenId(null)
            setDeleteId(null)
          }}
          footer={canEdit ? deleteControls(open, true) : undefined}
        >
          {open.description ? (
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{open.description}</p>
          ) : (
            <span className="muted">No description.</span>
          )}
          <div className="as-grid2">
            <DetailRow label="Date it applies to">{fmtDay(open.loggedAt)}</DetailRow>
            <DetailRow label="Logged by">{open.loggedBy}</DetailRow>
            <DetailRow label="Category">{open.category}</DetailRow>
            <DetailRow label="Last edit">{editedNote(open)}</DetailRow>
          </div>
        </Drawer>
      )}
    </>
  )
}
