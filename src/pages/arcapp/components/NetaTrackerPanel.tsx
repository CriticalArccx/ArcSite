import { Fragment, useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useGetNetaTrackerData, useUpdateNetaField } from '../../../lib/api'
import type { NetaReturnedRow, NetaSubmissionRow, NetaTab } from '../../../lib/api'
import { getNetaSheetUrl, saveNetaSheetUrl } from '../../../lib/netaSheet'
import { CURRENT_PROJECT, projectLabel } from '../../../lib/project'
import ModuleBand from '../../../arclab/ModuleBand'
import { EmptyState, Icon, Switch, Tabs } from '../../../arclab/ui'
import type { ShellContext } from '../ShellContext'
import CapabilityNotice from './CapabilityNotice'
import ModuleSettingsSection from './ModuleSettingsSection'
import DefaultAssigneePicker from './DefaultAssigneePicker'
import { Field, ToggleField } from './SettingsControls'

type TabKey = 'submissions' | 'returned'

// ---------------------------------------------------------------------------
// Zone > Area > Asset Category grouping — mirrors the marker rows the live sheet uses in place of
// native row grouping. Built generically off the fields every NETA row shares; only how each
// leaf row itself renders differs between the two tabs.
// ---------------------------------------------------------------------------

type NetaTreeRow = { row: number; zone: string; area: string; category: string; documentName: string }

type CategoryGroup<T> = { key: string; label: string; rows: T[] }
type AreaGroup<T> = { key: string; zone: string; area: string; count: number; categories: Array<CategoryGroup<T>> }

function buildGroups<T extends NetaTreeRow>(rows: T[]): Array<AreaGroup<T>> {
  const map = new Map<string, AreaGroup<T>>()
  for (const r of rows) {
    const z = r.zone || ''
    const a = r.area || 'Ungrouped'
    const c = r.category || 'Ungrouped'
    const key = `${z}::${a}`
    let g = map.get(key)
    if (!g) {
      g = { key, zone: z, area: a, count: 0, categories: [] }
      map.set(key, g)
    }
    g.count++
    let cat = g.categories.find((x) => x.label === c)
    if (!cat) {
      cat = { key: `${key}::${c}`, label: c, rows: [] }
      g.categories.push(cat)
    }
    cat.rows.push(r)
  }
  return Array.from(map.values())
}

// ---------------------------------------------------------------------------
// Field editors — each writes straight back to the live sheet cell it mirrors (see
// updateNetaField in api.ts). Optimistic with rollback.
// ---------------------------------------------------------------------------

function NetaCheckbox({ tab, netaRow, field, label, value }: { tab: NetaTab; netaRow: NetaTreeRow; field: string; label: string; value: boolean }) {
  const fn = useUpdateNetaField()
  const [local, setLocal] = useState(value)
  const [err, setErr] = useState('')
  useEffect(() => setLocal(value), [value])

  async function toggle() {
    const next = !local
    setLocal(next)
    setErr('')
    try {
      await fn.trigger({ tab, row: netaRow.row, field, value: next, expectedDocumentName: netaRow.documentName }).result
    } catch (e) {
      setLocal(!next)
      setErr(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <span className="row" style={{ gap: 4, justifyContent: 'center', flexWrap: 'nowrap' }}>
      <input
        type="checkbox"
        className="chk"
        aria-label={`${label}: ${netaRow.documentName}`}
        checked={local}
        disabled={fn.loading}
        onChange={() => void toggle()}
        style={{ cursor: fn.loading ? 'progress' : 'pointer' }}
      />
      {err && (
        <span className="cnt-chip alert" title={err} role="alert">
          Failed
        </span>
      )}
    </span>
  )
}

/** Stamp Present / Uploaded to ACC on Returned Files: the sheet has no checkbox at all here while
 * the row's Issues column isn't "None" (the cell literally holds the text "N/A") — the script
 * refuses to write either field in that state too. Show the same fixed tag the sheet shows instead
 * of a checkbox that would be misleading either way. */
function NetaCheckboxOrNA(props: { tab: NetaTab; netaRow: NetaTreeRow; field: string; label: string; value: boolean | 'N/A' }) {
  if (props.value === 'N/A') {
    return (
      <span className="na" title="Not applicable while this row has an open issue">
        N/A
      </span>
    )
  }
  return <NetaCheckbox tab={props.tab} netaRow={props.netaRow} field={props.field} label={props.label} value={props.value} />
}

function NetaCommentField({ tab, netaRow, value }: { tab: NetaTab; netaRow: NetaTreeRow; value: string }) {
  const fn = useUpdateNetaField()
  const [local, setLocal] = useState(value)
  const [err, setErr] = useState('')
  const [saved, setSaved] = useState(false)
  useEffect(() => setLocal(value), [value])
  const dirty = local !== value

  async function save() {
    if (!dirty) return
    setErr('')
    setSaved(false)
    try {
      await fn.trigger({ tab, row: netaRow.row, field: 'comments', value: local, expectedDocumentName: netaRow.documentName }).result
      setSaved(true)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="stack-s" style={{ gap: 2 }}>
      <input
        className="input"
        aria-label={`Comments: ${netaRow.documentName}`}
        placeholder="Comments…"
        style={{ minWidth: 160 }}
        value={local}
        onChange={(e) => {
          setLocal(e.target.value)
          setSaved(false)
        }}
        onBlur={() => void save()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        }}
      />
      {fn.loading && <span className="muted">Saving…</span>}
      {saved && !fn.loading && !dirty && <span className="muted">Saved to the sheet.</span>}
      {err && (
        <span className="muted" style={{ color: '#d64545' }} role="alert">
          {err}
        </span>
      )}
    </div>
  )
}

type NetaLinkedRow = NetaTreeRow & { submittedDate: string; folderLocation: string; folderLocationUrl: string; documentLinkUrl: string }

/** Document name (opens the Drive file, same as clicking it in the sheet) plus its folder chip. */
function DocCell({ row }: { row: NetaLinkedRow }) {
  return (
    <td>
      {row.documentLinkUrl ? (
        <a className="link-btn" href={row.documentLinkUrl} target="_blank" rel="noreferrer" style={{ fontWeight: 430 }}>
          {row.documentName}
        </a>
      ) : (
        <span>{row.documentName}</span>
      )}{' '}
      {row.folderLocation &&
        (row.folderLocationUrl ? (
          <a className="chip" href={row.folderLocationUrl} target="_blank" rel="noreferrer" style={{ marginLeft: 6, textDecoration: 'none' }} title="Open the Drive folder">
            {row.folderLocation}
          </a>
        ) : (
          <span className="chip" style={{ marginLeft: 6 }}>
            {row.folderLocation}
          </span>
        ))}
    </td>
  )
}

function SubmissionRow({ row }: { row: NetaSubmissionRow }) {
  return (
    <tr>
      <DocCell row={row} />
      <td style={{ whiteSpace: 'nowrap' }}>{row.submittedDate}</td>
      <td className="ck-cell">
        <NetaCheckbox tab="Submissions" netaRow={row} field="clericalReview" label="Clerical review" value={row.clericalReview} />
      </td>
      <td className="ck-cell">
        <NetaCheckbox tab="Submissions" netaRow={row} field="submittedToGoogle" label="Submitted to Google" value={row.submittedToGoogle} />
      </td>
      <td className="ck-cell">
        <NetaCheckbox tab="Submissions" netaRow={row} field="issuesFound" label="Issues found" value={row.issuesFound} />
      </td>
      <td>
        <NetaCommentField tab="Submissions" netaRow={row} value={row.comments} />
      </td>
    </tr>
  )
}

function ReturnedRow({ row }: { row: NetaReturnedRow }) {
  const hasIss = !!row.issues && row.issues.trim().toLowerCase() !== 'none'
  return (
    <tr>
      <DocCell row={row} />
      <td style={{ whiteSpace: 'nowrap' }}>{row.submittedDate}</td>
      <td className="ck-cell">
        <NetaCheckbox tab="Returned Files" netaRow={row} field="technicalReview" label="Technical review" value={row.technicalReview} />
      </td>
      <td className="ck-cell">
        <NetaCheckboxOrNA tab="Returned Files" netaRow={row} field="stampPresent" label="Stamp present" value={row.stampPresent} />
      </td>
      <td className="ck-cell">
        <NetaCheckbox tab="Returned Files" netaRow={row} field="netaCompleted" label="NETA completed" value={row.netaCompleted} />
      </td>
      <td className="ck-cell">
        <NetaCheckboxOrNA tab="Returned Files" netaRow={row} field="uploadedToAcc" label="Uploaded to ACC" value={row.uploadedToAcc} />
      </td>
      <td>{hasIss ? <span className="cnt-chip alert">{row.issues}</span> : <span className="muted">{row.issues || 'None'}</span>}</td>
      <td>
        <NetaCommentField tab="Returned Files" netaRow={row} value={row.comments} />
      </td>
    </tr>
  )
}

const SUB_COLS = ['Clerical review', 'Submitted to Google', 'Issues found']
const RET_COLS = ['Technical review', 'Stamp present', 'NETA completed', 'Uploaded to ACC']

function NetaTable<T extends NetaTreeRow>({
  rows,
  ret,
  collapsed,
  onToggle,
  forceOpen,
  renderRow,
}: {
  rows: T[]
  ret: boolean
  collapsed: Set<string>
  onToggle: (key: string) => void
  forceOpen: boolean
  renderRow: (row: T) => React.ReactNode
}) {
  const groups = useMemo(() => buildGroups(rows), [rows])
  const cols = ret ? RET_COLS : SUB_COLS
  const span = cols.length + (ret ? 4 : 3)
  const isOpen = (key: string) => forceOpen || !collapsed.has(key)

  return (
    <div className="tbl-wrap">
      <table className="tbl">
        <thead>
          <tr>
            <th>Document</th>
            <th>Submitted</th>
            {cols.map((c) => (
              <th key={c} className="ck-cell">
                {c}
              </th>
            ))}
            {ret && <th>Issues</th>}
            <th>Comments</th>
          </tr>
        </thead>
        {rows.length === 0 && (
          <tbody>
            <tr>
              <td colSpan={span}>
                <EmptyState>No documents match.</EmptyState>
              </td>
            </tr>
          </tbody>
        )}
        {groups.map((g) => {
          const open = isOpen(g.key)
          return (
            <tbody key={g.key}>
              <tr>
                <td colSpan={span} className="tree-h" style={{ padding: 0 }}>
                  <button
                    type="button"
                    className="grp-head"
                    aria-expanded={open}
                    onClick={() => onToggle(g.key)}
                    style={{ color: 'inherit', borderRadius: 0, padding: '0 12px', minHeight: 40 }}
                  >
                    <span className={'caret' + (open ? ' open' : '')}>
                      <Icon name="chevronRight" size={16} />
                    </span>
                    {g.zone ? `${g.zone} · ${g.area}` : g.area}
                    <span className="cnt-chip" style={{ marginLeft: 'auto' }}>
                      {g.count}
                    </span>
                  </button>
                </td>
              </tr>
              {open &&
                g.categories.map((cat) => {
                  const catOpen = isOpen(cat.key)
                  return (
                    <Fragment key={cat.key}>
                      <tr>
                        <td colSpan={span} className="tree-h2" style={{ padding: 0 }}>
                          <button
                            type="button"
                            className="grp-head"
                            aria-expanded={catOpen}
                            onClick={() => onToggle(cat.key)}
                            style={{ color: 'inherit', font: 'inherit', textTransform: 'inherit', letterSpacing: 'inherit', borderRadius: 0, padding: '0 12px 0 24px', minHeight: 36 }}
                          >
                            <span className={'caret' + (catOpen ? ' open' : '')}>
                              <Icon name="chevronRight" size={14} />
                            </span>
                            {cat.label}
                            <span className="cnt-chip" style={{ marginLeft: 'auto' }}>
                              {cat.rows.length}
                            </span>
                          </button>
                        </td>
                      </tr>
                      {catOpen && cat.rows.map(renderRow)}
                    </Fragment>
                  )
                })}
            </tbody>
          )
        })}
      </table>
    </div>
  )
}

function NetaModuleSettings({
  ctx,
  open,
  onOpenChange,
  sheetUrl,
  onSheetUrlSaved,
}: {
  ctx: ShellContext
  open: boolean
  onOpenChange: (v: boolean) => void
  sheetUrl: string
  onSheetUrlSaved: (v: string) => void
}) {
  return (
    <ModuleSettingsSection open={open} onOpenChange={onOpenChange}>
      <ToggleField
        label="NETA Tracker enabled"
        hint="Turns this page on for this project once its NETA sheet and Apps Script are set up."
        initial={ctx.netaTrackerEnabled}
        canEdit={ctx.isAdmin}
        loading={ctx.settingsLoading}
        onSave={(v) => ctx.onSaveSetting('neta_tracker_enabled', v ? 'true' : '')}
      />
      <Field
        label="NETA Tracker — Apps Script Web App URL"
        hint="The /exec URL from that project's NETA Tracker Apps Script deployment (Deploy > Manage deployments)."
        initial={ctx.netaTrackerScriptUrl}
        canEdit={ctx.isAdmin}
        loading={ctx.settingsLoading}
        onSave={(v) => ctx.onSaveSetting('neta_tracker_script_url', v)}
      />
      <Field
        label="NETA Tracker — Google Sheet link"
        hint={'The sheet’s own https:// link, for the “Open sheet” button at the top of this page.'}
        initial={sheetUrl}
        canEdit={ctx.isAdmin}
        loading={false}
        onSave={async (v) => onSheetUrlSaved(await saveNetaSheetUrl(v))}
      />
      <span className="muted">
        Powers the &quot;Your To-Dos&quot; widget&apos;s NETA markers. &quot;Still open&quot; isn&apos;t configurable here — it&apos;s the same not-yet-completed
        definition this page itself uses (Submissions: not yet Submitted to Google; Returned Files: not yet Uploaded to ACC).
      </span>
      <ToggleField
        label="NETA Submissions To-Do"
        hint="Turns on the NETA Submissions default-assignee summary card and My Tasks entries."
        initial={ctx.netaSubmissionsTodoEnabled}
        canEdit={ctx.isAdmin}
        loading={ctx.settingsLoading}
        onSave={(v) => ctx.onSaveSetting('neta_submissions_todo_enabled', v ? 'true' : '')}
      />
      <DefaultAssigneePicker
        label="NETA Submissions — default assignee"
        hint="When set and at least one submission is still open, this team/person gets a single 'NETA Submissions need to be reviewed' card in Your To-Dos."
        value={ctx.netaSubmissionsDefaultAssignee}
        teams={ctx.teams}
        canEdit={ctx.isAdmin}
        loading={ctx.settingsLoading}
        onSave={(v) => ctx.onSaveDefaultAssignee('neta_submissions_default_assignee', v)}
      />
      <ToggleField
        label="NETA Returned Files To-Do"
        hint="Turns on the NETA Returned Files default-assignee summary card and My Tasks entries."
        initial={ctx.netaReturnedTodoEnabled}
        canEdit={ctx.isAdmin}
        loading={ctx.settingsLoading}
        onSave={(v) => ctx.onSaveSetting('neta_returned_todo_enabled', v ? 'true' : '')}
      />
      <DefaultAssigneePicker
        label="NETA Returned Files — default assignee"
        hint="When set and at least one returned file is still open, this team/person gets a single 'NETA Returned Files need to be reviewed' card in Your To-Dos."
        value={ctx.netaReturnedDefaultAssignee}
        teams={ctx.teams}
        canEdit={ctx.isAdmin}
        loading={ctx.settingsLoading}
        onSave={(v) => ctx.onSaveDefaultAssignee('neta_returned_default_assignee', v)}
      />
    </ModuleSettingsSection>
  )
}

/**
 * Mirrors the project's NETA Tracker Google Sheet's Submissions/Returned Files tabs — same Zone >
 * Area > Asset Category grouping, same checkboxes, same Comments field — with every edit here
 * writing straight back to that live sheet (see updateNetaField in api.ts) instead of ArcSite
 * keeping a separate copy. Gated by the per-project `netaTrackerEnabled` setting (see
 * ShellContext) rather than a project.ts capability, so an admin can turn it on for a new site.
 */
export default function NetaTrackerPanel() {
  const ctx = useOutletContext<ShellContext>()
  const available = ctx.netaTrackerEnabled
  const fn = useGetNetaTrackerData()

  const [tab, setTab] = useState<TabKey>('submissions')
  const [search, setSearch] = useState('')
  const [showCompleted, setShowCompleted] = useState(false)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [sheetUrl, setSheetUrl] = useState('')

  useEffect(() => {
    if (available) void fn.trigger()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [available])

  useEffect(() => {
    let cancelled = false
    getNetaSheetUrl()
      .then((u) => !cancelled && setSheetUrl(u))
      .catch(() => {
        // No link stored (or the read failed): the "Open sheet" button just isn't shown.
      })
    return () => {
      cancelled = true
    }
  }, [])

  function toggleGroup(key: string) {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const data = fn.data
  const state = fn.error ? 'error' : fn.loading && !data ? 'loading' : !data ? 'loading' : 'ready'

  const submissions = useMemo(() => data?.submissions ?? [], [data])
  const returnedFiles = useMemo(() => data?.returnedFiles ?? [], [data])

  const q = search.trim().toLowerCase()
  const matches = (r: NetaTreeRow & { comments: string }) =>
    !q || r.documentName.toLowerCase().includes(q) || r.category.toLowerCase().includes(q) || r.area.toLowerCase().includes(q) || r.zone.toLowerCase().includes(q) || r.comments.toLowerCase().includes(q)
  const filteredSubmissions = useMemo(
    () => submissions.filter((r) => (showCompleted || !r.submittedToGoogle) && matches(r)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [submissions, showCompleted, q],
  )
  const filteredReturned = useMemo(
    () => returnedFiles.filter((r) => (showCompleted || r.uploadedToAcc !== true) && matches(r)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [returnedFiles, showCompleted, q],
  )

  const openSubs = submissions.filter((r) => !r.submittedToGoogle).length
  const openRet = returnedFiles.filter((r) => r.uploadedToAcc !== true).length

  const actions = (
    <>
      {sheetUrl ? (
        <a className="btn btn-outline" href={sheetUrl} target="_blank" rel="noreferrer">
          <Icon name="external" size={16} />
          Open sheet
        </a>
      ) : (
        ctx.isAdmin && (
          <button type="button" className="btn btn-outline" onClick={() => setSettingsOpen(true)} title="Add the sheet's link in module settings">
            <Icon name="link" size={16} />
            Add sheet link
          </button>
        )
      )}
      {available && (
        <button type="button" className="btn btn-outline" onClick={() => void fn.trigger()} disabled={fn.loading}>
          <Icon name="refresh" size={16} />
          {fn.loading ? 'Refreshing…' : 'Refresh'}
        </button>
      )}
    </>
  )

  const settings = <NetaModuleSettings ctx={ctx} open={settingsOpen} onOpenChange={setSettingsOpen} sheetUrl={sheetUrl} onSheetUrlSaved={setSheetUrl} />

  if (!available) {
    return (
      <>
        <ModuleBand id="neta" actions={actions} />
        <CapabilityNotice feature="NETA Tracker" id="netatracker" reason="This project doesn't have a NETA Tracker sheet/script set up yet. An admin can turn it on in module settings below." />
        {settings}
      </>
    )
  }

  const ret = tab === 'returned'
  const activeTotal = ret ? returnedFiles.length : submissions.length
  const activeFiltered = ret ? filteredReturned.length : filteredSubmissions.length

  return (
    <>
      <ModuleBand id="neta" actions={actions} />

      <Tabs<TabKey>
        label="NETA tabs"
        value={tab}
        onChange={setTab}
        tabs={[
          {
            value: 'submissions',
            label: (
              <>
                Submissions {state === 'ready' && <span className="cnt-chip">{openSubs}</span>}
              </>
            ),
          },
          {
            value: 'returned',
            label: (
              <>
                Returned files {state === 'ready' && <span className="cnt-chip">{openRet}</span>}
              </>
            ),
          },
        ]}
      />

      <div className="between m-tools">
        <div className="row" style={{ flex: '1 1 320px' }}>
          <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 360 }}>
            <label htmlFor="ne-q" className="dd-sr">
              Search documents
            </label>
            <span style={{ position: 'absolute', left: 12, top: 11, color: 'var(--neutrals-lightmode-light-mode-Textsecondary)' }}>
              <Icon name="search" size={18} />
            </span>
            <input
              id="ne-q"
              className="input"
              type="search"
              placeholder={state === 'ready' ? `Search ${activeTotal.toLocaleString()} documents` : 'Search documents'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ paddingLeft: 38 }}
            />
          </div>
          {state === 'ready' && (
            <span className="muted">
              {activeFiltered.toLocaleString()} of {activeTotal.toLocaleString()}
            </span>
          )}
        </div>
        <label className="row" style={{ gap: 10, fontSize: 14 }}>
          <Switch on={showCompleted} onChange={setShowCompleted} label="Show completed" />
          Show completed
        </label>
      </div>

      {state === 'loading' && (
        <section className="surface">
          <EmptyState>Loading the NETA sheet…</EmptyState>
        </section>
      )}
      {state === 'error' && (
        <section className="surface stack" style={{ alignItems: 'center' }}>
          <EmptyState tone="error">Couldn&apos;t load NETA Tracker data ({fn.error}).</EmptyState>
          <button type="button" className="btn btn-primary" onClick={() => void fn.trigger()}>
            Retry
          </button>
        </section>
      )}

      {state === 'ready' &&
        (ret ? (
          <NetaTable rows={filteredReturned} ret collapsed={collapsed} onToggle={toggleGroup} forceOpen={!!q} renderRow={(r) => <ReturnedRow key={r.row} row={r} />} />
        ) : (
          <NetaTable rows={filteredSubmissions} ret={false} collapsed={collapsed} onToggle={toggleGroup} forceOpen={!!q} renderRow={(r) => <SubmissionRow key={r.row} row={r} />} />
        ))}

      <span className="muted">
        Synced live from {projectLabel(CURRENT_PROJECT)} NETA Tracker · {ret ? 'Returned Files' : 'Submissions'}
        {data?.syncedAt ? ` — as of ${new Date(data.syncedAt).toLocaleString()}` : ''}. Every tick and comment is written straight back to the sheet.
        {ret && ' Stamp present and Uploaded to ACC stay N/A until the row’s issues are cleared.'} Writes are refused if the sheet’s rows have shifted since the page
        loaded — refresh and try again.
      </span>

      {settings}
    </>
  )
}
