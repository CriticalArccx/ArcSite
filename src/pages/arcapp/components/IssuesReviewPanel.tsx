import { useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useGetIssues, useGetPeople, cxAlloyIssueUrl } from '../../../lib/api'
import type { IssueRow, PersonRow } from '../../../lib/api'
import { hasCapability, CURRENT_PROJECT, projectLabel } from '../../../lib/project'
import ModuleBand from '../../../arclab/ModuleBand'
import { DataTable, Drawer, EmptyState, Icon, Seg, StatusBadge } from '../../../arclab/ui'
import type { Column, Status } from '../../../arclab/ui'
import type { ShellContext } from '../ShellContext'
import CapabilityNotice from './CapabilityNotice'
import ModuleSettingsSection from './ModuleSettingsSection'
import CxAlloyStatusPicker from './CxAlloyStatusPicker'
import DefaultAssigneePicker from './DefaultAssigneePicker'
import { Field, ToggleField } from './SettingsControls'
import { DetailRow, GBoard, GCards, SearchBox, ViewSeg, ageDays, ageOf, useViewMode } from './GroupViews'
import type { GItem } from './GroupViews'

type Row = IssueRow & { id: string; age: string }

const NO_PRIORITY = '(No priority)'

/** "Ready to verify"-style statuses read as part-done; everything else in the review list as open. */
function statusTone(s: string): Status {
  const t = (s || '').toLowerCase()
  if (t.includes('verif') || t.includes('ready') || t.includes('resolved') || t.includes('review')) return 'partial'
  if (t.includes('closed') || t.includes('complete')) return 'success'
  return 'failure'
}

/** High/critical first, then moderate/medium, then low, then anything else alphabetically. */
function priorityRank(p: string): number {
  const t = (p || '').toLowerCase()
  if (t.includes('critical') || t.includes('p0')) return 0
  if (t.includes('high') || t.includes('urgent') || t.includes('p1')) return 1
  if (t.includes('mod') || t.includes('med') || t.includes('p2')) return 2
  if (t.includes('low') || t.includes('p3')) return 3
  return 4
}

function prioClass(p: string): string {
  const r = priorityRank(p)
  return r === 0 ? 'prio crit' : r === 1 ? 'prio high' : 'prio norm'
}

/**
 * Settings → Issues creator company filter, as the redesign's select ("Any company" + the
 * companies in the People tab). When the People tab is empty (getPeople not deployed yet) it
 * falls back to the free-text field so the setting can still be typed in.
 */
function CreatorCompanySetting({ value, canEdit, loading, onSave }: { value: string; canEdit: boolean; loading: boolean; onSave: (v: string) => Promise<void> }) {
  const peopleFn = useGetPeople()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; cls: string }>({ text: '', cls: 'muted' })
  useEffect(() => {
    void peopleFn.trigger()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const people = (peopleFn.data as PersonRow[] | null) ?? []
  const companies = Array.from(new Set(people.map((p) => p.company).filter(Boolean))).sort()
  const hint =
    'Only shows issues created by this company, or by a person listed under it in the People tab (Name, Company) of the API Database sheet. “Any company” shows every issue.'

  if (peopleFn.data && companies.length === 0) {
    return <Field label="Creator company filter" hint={hint + ' The People tab is empty, so type the company name.'} initial={value} canEdit={canEdit} loading={loading} onSave={onSave} />
  }

  async function change(v: string) {
    setBusy(true)
    setMsg({ text: 'Saving…', cls: 'muted' })
    try {
      await onSave(v)
      setMsg({ text: 'Saved.', cls: 'q-hint ok' })
    } catch (err) {
      setMsg({ text: 'Failed: ' + (err instanceof Error ? err.message : String(err)), cls: 'q-hint err' })
    } finally {
      setBusy(false)
    }
  }

  const opts = value && !companies.includes(value) ? [value, ...companies] : companies
  return (
    <div className="field">
      <label htmlFor="is-co">Creator company filter</label>
      <select id="is-co" className="input" value={value} disabled={!canEdit || loading || busy || !peopleFn.data} onChange={(e) => void change(e.target.value)}>
        <option value="">Any company</option>
        {opts.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      {peopleFn.loading && <span className="muted">Loading companies from the People tab…</span>}
      {peopleFn.error && <span className="q-hint err">Couldn&apos;t load the People tab ({peopleFn.error}).</span>}
      <span className="muted">{hint}</span>
      {msg.text && <span className={msg.cls}>{msg.text}</span>}
      {!canEdit && <span className="muted">Only admins can change settings.</span>}
    </div>
  )
}

export default function IssuesReviewPanel() {
  const ctx = useOutletContext<ShellContext>()
  const { cxAlloyLinkBase } = ctx
  const available = hasCapability('cxAlloyActions')
  const fn = useGetIssues()
  const [q, setQ] = useState('')
  const [prio, setPrio] = useState('all')
  const [view, setView] = useViewMode('issues', 'list')
  const [openId, setOpenId] = useState<string | null>(null)

  useEffect(() => {
    if (available) void fn.trigger()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const data = fn.data as { rows: IssueRow[]; reviewStatuses: string[] } | null
  const rows: Row[] = useMemo(() => (data?.rows ?? []).map((r, i) => ({ ...r, id: `${r.issue_id || r.name}-${i}`, age: ageOf(r.date_created) })), [data])
  const state = fn.error ? 'error' : fn.loading || !fn.data ? 'loading' : 'ready'

  // Derived from what's actually loaded, not the CxAlloy Settings tab's Issue Priority list —
  // that list (P0 - Critical, etc.) doesn't currently match the priority names real issues use
  // (Low/Moderate/High), so a filter option pulled from there could filter to zero.
  const priorities = useMemo(
    () => Array.from(new Set(rows.map((r) => r.priority || NO_PRIORITY))).sort((a, b) => priorityRank(a) - priorityRank(b) || a.localeCompare(b)),
    [rows],
  )

  if (!available) {
    return (
      <>
        <ModuleBand id="issues" />
        <CapabilityNotice feature="Issues" id="issues" reason="This project's Apps Script doesn't have the ArcSite getIssues action added yet." />
      </>
    )
  }

  const f = q.trim().toLowerCase()
  const filtered = rows.filter(
    (r) =>
      (prio === 'all' || (r.priority || NO_PRIORITY) === prio) &&
      (!f || (r.name + r.description + r.asset_name + r.created_by + r.assigned_name + r.status).toLowerCase().includes(f)),
  )

  const link = (r: Row) => (r.issue_id && cxAlloyLinkBase ? cxAlloyIssueUrl(r.issue_id, cxAlloyLinkBase) : '')
  const numberCell = (r: Row) => {
    const url = link(r)
    return url ? (
      <a className="link-btn" style={{ fontFamily: 'inherit', fontSize: 'inherit' }} href={url} target="_blank" rel="noopener noreferrer" title="Open in CxAlloy">
        {r.name || r.issue_id}
      </a>
    ) : (
      r.name || r.issue_id
    )
  }

  const columns: Column<Row>[] = [
    { key: 'name', label: 'Issue', type: 'id', sortable: true, render: numberCell, sortValue: (r) => r.name },
    { key: 'asset_name', label: 'Asset', type: 'id', sortable: true },
    { key: 'description', label: 'Description' },
    {
      key: 'priority',
      label: 'Priority',
      sortable: true,
      render: (r) => (r.priority ? <span className={prioClass(r.priority)}>{r.priority}</span> : '—'),
      sortValue: (r) => priorityRank(r.priority),
    },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge status={statusTone(r.status)} label={r.status} size="compact" />, sortValue: (r) => r.status },
    { key: 'created_by', label: 'Raised by', sortable: true },
    { key: 'age', label: 'Age', sortable: true, sortValue: (r) => ageDays(r.date_created) },
    { key: 'due_date', label: 'Due', sortable: true },
  ]

  const items: GItem[] = filtered.map((r) => ({
    id: r.id,
    ref: r.name,
    title: r.description || r.name,
    sub: [r.asset_name, r.created_by ? `raised by ${r.created_by}` : ''].filter(Boolean).join(' · '),
    meta: [r.age, r.due_date ? `Due ${r.due_date}` : ''].filter(Boolean).join(' · '),
    s: statusTone(r.status),
    l: r.status,
    g: r.priority || NO_PRIORITY,
  }))

  const open = openId ? rows.find((r) => r.id === openId) ?? null : null

  return (
    <>
      <ModuleBand
        id="issues"
        actions={
          <>
            <span className={'cnt-chip' + (rows.length ? ' alert' : '')}>{state === 'ready' ? `${rows.length} for review` : '— for review'}</span>
            <button type="button" className="icon-btn" title="Refresh" aria-label="Refresh issues" disabled={fn.loading} onClick={() => void fn.trigger()}>
              <Icon name="refresh" />
            </button>
          </>
        }
      />

      <ModuleSettingsSection>
        <span className="muted">
          Admins can change · editors view only. Source: {projectLabel(CURRENT_PROJECT)} API Database · Issues.
        </span>
        <div className="as-grid3">
          <CxAlloyStatusPicker
            label="Statuses for review"
            hint="Pulled live from the CxAlloy Settings tab. These statuses show below; any status not picked here counts as still open for the Issues To-Do."
            column="issueStatuses"
            value={ctx.issueReviewStatuses}
            canEdit={ctx.isAdmin}
            loading={ctx.settingsLoading}
            onSave={(values) => ctx.onSaveSetting('issue_review_statuses', values.join(', '))}
          />
          <CreatorCompanySetting
            value={ctx.issueCreatorCompanyFilter}
            canEdit={ctx.isAdmin}
            loading={ctx.settingsLoading}
            onSave={(v) => ctx.onSaveSetting('issue_creator_company_filter', v)}
          />
          <DefaultAssigneePicker
            label="Default reviewer"
            hint="When set and at least one issue is for review, this team or person gets a single “Issues need to be reviewed” card in their To-Dos."
            value={ctx.issueDefaultAssignee}
            teams={ctx.teams}
            canEdit={ctx.isAdmin}
            loading={ctx.settingsLoading}
            onSave={(v) => ctx.onSaveDefaultAssignee('issue_default_assignee', v)}
          />
        </div>
        <ToggleField
          label="Show a review prompt in the reviewer’s To-Dos"
          hint="Turns on the Issues default-reviewer summary card, plus My Tasks entries for individually assigned issues."
          initial={ctx.issueTodoEnabled}
          canEdit={ctx.isAdmin}
          loading={ctx.settingsLoading}
          onSave={(v) => ctx.onSaveSetting('issue_todo_enabled', v ? 'true' : '')}
        />
      </ModuleSettingsSection>

      <div className="row m-tools">
        <SearchBox id="is-q" label="Search issues" value={q} onChange={setQ} />
        <Seg
          label="Priority"
          options={[{ value: 'all', label: 'All priorities' }, ...priorities.map((p) => ({ value: p, label: p }))]}
          value={prio}
          onChange={setPrio}
        />
        {state === 'ready' && (
          <span className="muted">
            {filtered.length} of {rows.length}
          </span>
        )}
        <span style={{ marginLeft: 'auto' }}>
          <ViewSeg value={view} onChange={setView} />
        </span>
      </div>

      {state === 'loading' && (
        <div className="surface">
          <EmptyState>Loading issues…</EmptyState>
        </div>
      )}
      {state === 'error' && (
        <div className="surface">
          <EmptyState tone="error">
            Couldn&apos;t load issues ({fn.error}).{' '}
            <button type="button" className="btn btn-outline" onClick={() => void fn.trigger()}>
              Retry
            </button>
          </EmptyState>
        </div>
      )}
      {state === 'ready' && view === 'board' && (
        <GBoard
          cols={priorities.filter((p) => prio === 'all' || p === prio).map((p) => ({ key: p, label: p === NO_PRIORITY ? p : `${p} priority` }))}
          items={items}
          selectedId={openId}
          onPick={setOpenId}
        />
      )}
      {state === 'ready' && view === 'cards' &&
        (items.length ? (
          <GCards items={items} selectedId={openId} onPick={setOpenId} />
        ) : (
          <div className="surface">
            <EmptyState>No issues match.</EmptyState>
          </div>
        ))}
      {state === 'ready' && view === 'list' && (
        <DataTable<Row> columns={columns} rows={filtered} caption="Issues for review" onRowClick={(r) => setOpenId(r.id)} activeRowId={openId} empty="No issues match." />
      )}

      {open && (
        <Drawer
          title={open.name || open.issue_id}
          sub={open.asset_name}
          onClose={() => setOpenId(null)}
          footer={
            link(open) ? (
              <a className="btn btn-primary" href={link(open)} target="_blank" rel="noopener noreferrer">
                <Icon name="external" size={16} />
                Open in CxAlloy
              </a>
            ) : (
              <span className="muted">No CxAlloy link configured for this project.</span>
            )
          }
        >
          <div className="row">
            <StatusBadge status={statusTone(open.status)} label={open.status} />
            {open.priority && <span className={prioClass(open.priority)}>{open.priority}</span>}
          </div>
          <DetailRow label="Description">{open.description}</DetailRow>
          <div className="as-grid2">
            <DetailRow label="Raised by">{open.created_by}</DetailRow>
            <DetailRow label="Assigned">{open.assigned_name}</DetailRow>
            <DetailRow label="Source">{open.source_type}</DetailRow>
            <DetailRow label="Due">{open.due_date}</DetailRow>
            <DetailRow label="Created">{[open.date_created, open.age && open.age !== open.date_created ? `(${open.age})` : ''].filter(Boolean).join(' ')}</DetailRow>
            <DetailRow label="CxAlloy ID">{open.issue_id}</DetailRow>
          </div>
        </Drawer>
      )}
    </>
  )
}
