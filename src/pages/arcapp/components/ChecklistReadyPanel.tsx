import { useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useGetChecklists, cxAlloyChecklistUrl } from '../../../lib/api'
import type { ChecklistRow } from '../../../lib/api'
import { hasCapability, CURRENT_PROJECT, projectLabel } from '../../../lib/project'
import ModuleBand from '../../../arclab/ModuleBand'
import { DataTable, Drawer, EmptyState, Icon, StatusBadge } from '../../../arclab/ui'
import type { Column } from '../../../arclab/ui'
import type { ShellContext } from '../ShellContext'
import CapabilityNotice from './CapabilityNotice'
import ModuleSettingsSection from './ModuleSettingsSection'
import CxAlloyStatusPicker from './CxAlloyStatusPicker'
import DefaultAssigneePicker from './DefaultAssigneePicker'
import { ToggleField } from './SettingsControls'
import { DetailRow, GBoard, GCards, SearchBox, ViewSeg, useViewMode } from './GroupViews'
import type { GItem } from './GroupViews'

type Row = ChecklistRow & { id: string }

const NO_TYPE = '(No type)'

export default function ChecklistReadyPanel() {
  const ctx = useOutletContext<ShellContext>()
  const { cxAlloyLinkBase } = ctx
  const available = hasCapability('cxAlloyActions')
  const fn = useGetChecklists()
  const [q, setQ] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [view, setView] = useViewMode('checklists', 'list')
  const [openId, setOpenId] = useState<string | null>(null)

  useEffect(() => {
    if (available) void fn.trigger()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const data = fn.data as { rows: ChecklistRow[]; readyStatuses: string[] } | null
  const rows: Row[] = useMemo(() => (data?.rows ?? []).map((r, i) => ({ ...r, id: `${r.checklist_id || r.number}-${i}` })), [data])
  const state = fn.error ? 'error' : fn.loading || !fn.data ? 'loading' : 'ready'

  // Derived from whatever's actually loaded (the statuses selected in settings), not from the
  // CxAlloy Settings tab's Checklist Type list — that list doesn't currently match the type
  // names real checklists use, so a type-filter option pulled from there could filter to zero.
  const types = useMemo(() => Array.from(new Set(rows.map((r) => r.type_name || NO_TYPE))).sort(), [rows])

  if (!available) {
    return (
      <>
        <ModuleBand id="checklists" />
        <CapabilityNotice feature="Checklists" id="checklists" reason="This project's Apps Script doesn't have the ArcSite getChecklists action added yet." />
      </>
    )
  }

  const f = q.trim().toLowerCase()
  const filtered = rows.filter(
    (r) =>
      (!typeFilter || (r.type_name || NO_TYPE) === typeFilter) &&
      (!f || (r.number + r.name + r.asset_name + r.type_name + r.discipline + r.assigned_name + r.status).toLowerCase().includes(f)),
  )

  const link = (r: Row) => (r.checklist_id && cxAlloyLinkBase ? cxAlloyChecklistUrl(r.checklist_id, cxAlloyLinkBase) : '')
  const numberCell = (r: Row) => {
    const url = link(r)
    return url ? (
      <a className="link-btn" style={{ fontFamily: 'inherit', fontSize: 'inherit' }} href={url} target="_blank" rel="noopener noreferrer" title="Open in CxAlloy">
        {r.number || r.checklist_id}
      </a>
    ) : (
      r.number || r.checklist_id
    )
  }

  const columns: Column<Row>[] = [
    { key: 'number', label: 'Checklist', type: 'id', sortable: true, render: numberCell, sortValue: (r) => r.number },
    { key: 'name', label: 'Name', sortable: true },
    { key: 'asset_name', label: 'Asset', type: 'id', sortable: true },
    { key: 'type_name', label: 'Type', sortable: true },
    { key: 'discipline', label: 'Discipline', sortable: true },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge status="inProgress" label={r.status} size="compact" />, sortValue: (r) => r.status },
    { key: 'assigned_name', label: 'Assigned', sortable: true },
    { key: 'date_created', label: 'Created', sortable: true },
  ]

  const items: GItem[] = filtered.map((r) => ({
    id: r.id,
    ref: r.number,
    title: r.asset_name || r.name,
    sub: [r.type_name, r.name && r.name !== r.asset_name ? r.name : ''].filter(Boolean).join(' · '),
    meta: [r.assigned_name || r.discipline, r.date_created ? `Created ${r.date_created}` : ''].filter(Boolean).join(' · '),
    s: 'inProgress',
    l: r.status,
    g: r.type_name || NO_TYPE,
  }))

  const open = openId ? rows.find((r) => r.id === openId) ?? null : null

  return (
    <>
      <ModuleBand
        id="checklists"
        actions={
          <>
            <span className="cnt-chip">{state === 'ready' ? `${rows.length} ready` : '— ready'}</span>
            <button type="button" className="icon-btn" title="Refresh" aria-label="Refresh checklists" disabled={fn.loading} onClick={() => void fn.trigger()}>
              <Icon name="refresh" />
            </button>
          </>
        }
      />

      <ModuleSettingsSection>
        <span className="muted">
          Admins can change · editors view only. Source: {projectLabel(CURRENT_PROJECT)} API Database · Checklists.
        </span>
        <div className="as-grid2">
          <CxAlloyStatusPicker
            label="Statuses that count as ready"
            hint="Pulled live from the CxAlloy Settings tab. Ready statuses show in the list below; any status not picked here counts as still open for the Checklist To-Do."
            column="checklistStatuses"
            value={ctx.checklistReadyStatuses}
            canEdit={ctx.isAdmin}
            loading={ctx.settingsLoading}
            onSave={(values) => ctx.onSaveSetting('checklist_ready_statuses', values.join(', '))}
          />
          <DefaultAssigneePicker
            label="Default reviewer"
            hint="When set and at least one checklist is ready, this team or person gets a single “Checklists need to be reviewed” card in their To-Dos."
            value={ctx.checklistDefaultAssignee}
            teams={ctx.teams}
            canEdit={ctx.isAdmin}
            loading={ctx.settingsLoading}
            onSave={(v) => ctx.onSaveDefaultAssignee('checklist_default_assignee', v)}
          />
        </div>
        <ToggleField
          label="Show a review prompt in the reviewer’s To-Dos"
          hint="Turns on the Checklists default-reviewer summary card, plus My Tasks entries for individually assigned checklists."
          initial={ctx.checklistTodoEnabled}
          canEdit={ctx.isAdmin}
          loading={ctx.settingsLoading}
          onSave={(v) => ctx.onSaveSetting('checklist_todo_enabled', v ? 'true' : '')}
        />
      </ModuleSettingsSection>

      <div className="row m-tools">
        <SearchBox id="cl-q" label="Search checklists" value={q} onChange={setQ} />
        <label htmlFor="cl-type" className="dd-sr">
          Checklist type
        </label>
        <select id="cl-type" className="input" style={{ width: 'auto', minWidth: 200 }} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
          <option value="">All checklist types</option>
          {types.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        {state === 'ready' && (
          <span className="muted">
            {filtered.length} of {rows.length}
          </span>
        )}
        {data?.readyStatuses?.length ? <span className="muted">· {data.readyStatuses.join(', ')}</span> : null}
        <span style={{ marginLeft: 'auto' }}>
          <ViewSeg value={view} onChange={setView} />
        </span>
      </div>

      {state === 'loading' && (
        <div className="surface">
          <EmptyState>Loading checklists…</EmptyState>
        </div>
      )}
      {state === 'error' && (
        <div className="surface">
          <EmptyState tone="error">
            Couldn&apos;t load checklists ({fn.error}).{' '}
            <button type="button" className="btn btn-outline" onClick={() => void fn.trigger()}>
              Retry
            </button>
          </EmptyState>
        </div>
      )}
      {state === 'ready' && view === 'board' && (
        <GBoard cols={types.filter((t) => !typeFilter || t === typeFilter).map((t) => ({ key: t, label: t }))} items={items} selectedId={openId} onPick={setOpenId} />
      )}
      {state === 'ready' && view === 'cards' &&
        (items.length ? (
          <GCards items={items} selectedId={openId} onPick={setOpenId} />
        ) : (
          <div className="surface">
            <EmptyState>No checklists match.</EmptyState>
          </div>
        ))}
      {state === 'ready' && view === 'list' && (
        <DataTable<Row>
          columns={columns}
          rows={filtered}
          caption="Checklists ready for review"
          onRowClick={(r) => setOpenId(r.id)}
          activeRowId={openId}
          empty="No checklists match."
        />
      )}

      {open && (
        <Drawer
          title={open.number || open.checklist_id}
          sub={open.name}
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
          <div>
            <StatusBadge status="inProgress" label={open.status} />
          </div>
          <div className="as-grid2">
            <DetailRow label="Asset">{open.asset_name}</DetailRow>
            <DetailRow label="Type">{open.type_name}</DetailRow>
            <DetailRow label="Discipline">{open.discipline}</DetailRow>
            <DetailRow label="Assigned">{open.assigned_name}</DetailRow>
            <DetailRow label="Created">{open.date_created}</DetailRow>
            <DetailRow label="CxAlloy ID">{open.checklist_id}</DetailRow>
          </div>
        </Drawer>
      )}
    </>
  )
}
