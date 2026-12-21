import { useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { sendBreakDecisionEmail, useGetAssetPlaceOptions, useGetBreakRequests, useGetTamperSeals, useLogTamperSeals, useDecideBreakRequests } from '../../../lib/api'
import type { BreakRequestGroup, SealInput, TamperSealRow } from '../../../lib/api'
import { fmtDate, localIsoDate } from '../utils'
import { hasCapability } from '../../../lib/project'
import ModuleBand from '../../../arclab/ModuleBand'
import { Card, DataTable, Drawer, EmptyState, Icon, Notice, Seg, StatusBadge } from '../../../arclab/ui'
import type { Column, Status } from '../../../arclab/ui'
import TamperSealSection from './TamperSealSection'
import AssetPicker from './AssetPicker'
import CapabilityNotice from './CapabilityNotice'
import FilterButtonGroup, { ALL, toggleFilterValue } from './FilterButtonGroup'
import { GBoard, GCards, VIEW_OPTIONS } from './siteLoggingUi'
import type { GCol, GItem, ViewMode } from './siteLoggingUi'
import type { ShellContext } from '../ShellContext'
import './siteLogging.css'

/** The sender the seal-decision-email Edge Function uses (see ARC-323). */
const DECISION_EMAIL_FROM = 'arclab@criticalarccx.com'

/** Maps a seal's free-text status onto the design's status badges and board columns. */
function sealStatus(status: string): { s: Status; l: string; g: string } {
  const t = (status || '').toLowerCase()
  if (t.includes('requested')) return { s: 'partial', l: 'Break requested', g: 'requested' }
  if (t.includes('approved')) return { s: 'inProgress', l: 'Break approved by CCM', g: 'approved' }
  if (t.includes('intact')) return { s: 'success', l: 'Intact', g: 'intact' }
  if (t.includes('broke') || t.includes('missing') || t.includes('tamper')) return { s: 'failure', l: status, g: 'broken' }
  if (t.includes('removed')) return { s: 'removed', l: 'Removed', g: 'removed' }
  return { s: 'notStarted', l: status || 'No status', g: 'other' }
}

const BOARD_COLS: GCol[] = [
  { id: 'intact', label: 'Intact', s: 'success' },
  { id: 'requested', label: 'Break requested', s: 'partial' },
  { id: 'approved', label: 'Break approved by CCM', s: 'inProgress' },
  { id: 'broken', label: 'Broken / missing', s: 'failure' },
  { id: 'removed', label: 'Removed', s: 'removed' },
  { id: 'other', label: 'Other' },
]

function fmtStamp(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return iso
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/** What the last submitted review did, shown above the remaining requests (the decided card
 * itself disappears once its seals are no longer pending). */
type DecisionNotice = { summary: string; email: { sent: boolean; message: string } | null }

/** One batch submission's card: the request-level info once (requestor/reason/date, or "no
 * request details" for the legacy orphan rows that predate the BreakRequests table), then every
 * seal in that submission with its own Approve/Deny toggle.
 *
 * ARC-323: Submit stays disabled until every seal in the batch has a decision, a denied seal gets
 * an optional reason, and there's a general notes box for the whole review. Both kinds of note are
 * saved to the request's decision_notes, and once the decisions are saved the requestor is
 * emailed the outcome (sendBreakDecisionEmail). */
function BreakRequestGroupCard({ group, canDecide, onDecided }: { group: BreakRequestGroup; canDecide: boolean; onDecided: (notice: DecisionNotice) => void }) {
  const decideFn = useDecideBreakRequests()
  const [choices, setChoices] = useState<Record<number, 'approve' | 'deny'>>({})
  const [denyNotes, setDenyNotes] = useState<Record<number, string>>({})
  const [notes, setNotes] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [emailing, setEmailing] = useState(false)

  const total = group.seals.length
  const chosenCount = group.seals.filter((s) => choices[s.assetId]).length
  const allChosen = total > 0 && chosenCount === total
  const approveCount = group.seals.filter((s) => choices[s.assetId] === 'approve').length
  const denyCount = chosenCount - approveCount
  const busy = decideFn.loading || emailing
  // Orphan batches have no BreakRequests row, so there's no requestor to email.
  const willEmail = group.requestId != null && Boolean(group.requestor_email)
  const cardKey = group.requestId ?? group.asset_name.replace(/\W+/g, '-')

  function setChoice(assetId: number, choice: 'approve' | 'deny') {
    setConfirming(false)
    setChoices((prev) => {
      const next = { ...prev }
      if (next[assetId] === choice) delete next[assetId]
      else next[assetId] = choice
      return next
    })
  }
  function setAll(choice: 'approve' | 'deny') {
    setConfirming(false)
    setChoices(Object.fromEntries(group.seals.map((s) => [s.assetId, choice])))
  }

  async function submitDecisions() {
    if (!allChosen) return
    const decisions = group.seals.map((s) => ({
      assetId: s.assetId,
      approve: choices[s.assetId] === 'approve',
      sealLabel: s.sub_area ? `${s.seal_number} / ${s.sub_area}` : s.seal_number,
      note: choices[s.assetId] === 'deny' ? denyNotes[s.assetId] || '' : '',
    }))
    try {
      await decideFn.trigger({ requestId: group.requestId, decisions, notes }).result
    } catch {
      return // decideFn.error is shown on the card
    }
    const summary = `${group.asset_name}: ${approveCount} approved, ${denyCount} denied.`
    let email: DecisionNotice['email'] = null
    if (willEmail && group.requestId != null) {
      setEmailing(true)
      email = await sendBreakDecisionEmail(group.requestId)
      setEmailing(false)
    }
    onDecided({ summary, email })
  }

  const hasRequestDetails = group.requestor_name || group.requestor_email || group.requestor_company || group.reason || group.requested_at
  const who = [group.requestor_name || (hasRequestDetails ? 'Unknown requester' : group.asset_name), group.requestor_company || (hasRequestDetails ? '' : group.location)].filter(Boolean).join(' · ')
  const contact = [group.requestor_email, fmtStamp(group.requested_at)].filter(Boolean).join(' · ')

  return (
    <Card>
      <div className="stack" style={{ padding: 4 }}>
        <div className="between">
          <div className="stack-s" style={{ gap: 0 }}>
            <b style={{ fontWeight: 600, fontSize: 15 }}>{who}</b>
            <span className="muted">{hasRequestDetails ? contact || '—' : 'No request details on file for this batch.'}</span>
          </div>
          <span className="muted">
            {chosenCount} of {total} decided
          </span>
        </div>
        {group.reason && (
          <p style={{ margin: 0, fontSize: 14 }}>
            <span className="lbl">Reason</span>
            <br />
            {group.reason}
          </p>
        )}
        <div className="tbl-wrap">
          <table className="tbl" style={{ minWidth: 560 }}>
            <thead>
              <tr>
                <th>Seal</th>
                <th>Asset</th>
                <th>Sub area</th>
                {canDecide && <th>Decision</th>}
                {canDecide && <th>Denial reason</th>}
              </tr>
            </thead>
            <tbody>
              {group.seals.map((s) => {
                const choice = choices[s.assetId]
                const drId = `dr-${cardKey}-${s.assetId}`
                return (
                  <tr key={s.assetId}>
                    <td className="mono">{s.seal_number}</td>
                    <td>
                      <span className="tag">{group.asset_name}</span>
                    </td>
                    <td>{s.sub_area || '—'}</td>
                    {canDecide && (
                      <td>
                        <div className="row" style={{ flexWrap: 'nowrap' }}>
                          <button type="button" className={'mini-btn' + (choice === 'approve' ? ' ok' : '')} aria-pressed={choice === 'approve'} disabled={busy} onClick={() => setChoice(s.assetId, 'approve')}>
                            {choice === 'approve' && <Icon name="check" size={14} />}
                            Approve
                          </button>
                          <button type="button" className={'mini-btn' + (choice === 'deny' ? ' no' : '')} aria-pressed={choice === 'deny'} disabled={busy} onClick={() => setChoice(s.assetId, 'deny')}>
                            {choice === 'deny' && <Icon name="close" size={14} />}
                            Deny
                          </button>
                        </div>
                      </td>
                    )}
                    {canDecide && (
                      <td style={{ minWidth: 200 }}>
                        {choice === 'deny' ? (
                          <>
                            <label className="dd-sr" htmlFor={drId}>
                              Denial reason for seal {s.seal_number}
                            </label>
                            <input
                              id={drId}
                              className="input sl-tbl-input"
                              placeholder="Why it was denied (optional)"
                              value={denyNotes[s.assetId] ?? ''}
                              disabled={busy}
                              onChange={(e) => setDenyNotes((prev) => ({ ...prev, [s.assetId]: e.target.value }))}
                            />
                          </>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {canDecide ? (
          <>
            {total > 1 && (
              <div className="row">
                <button type="button" className="mini-btn" disabled={busy} onClick={() => setAll('approve')}>
                  Approve all
                </button>
                <button type="button" className="mini-btn" disabled={busy} onClick={() => setAll('deny')}>
                  Deny all
                </button>
              </div>
            )}
            <div className="field sl-form">
              <label htmlFor={`rn-${cardKey}`}>Notes to requester</label>
              <textarea
                id={`rn-${cardKey}`}
                className="input"
                style={{ minHeight: 64 }}
                placeholder="Notes for the whole review (optional, sent to the requester)"
                value={notes}
                disabled={busy}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
            {confirming && allChosen ? (
              <div className="between">
                <span style={{ fontSize: 14, fontWeight: 600 }}>
                  Approve {approveCount}, deny {denyCount}
                  {willEmail ? ` and email ${group.requestor_email}?` : '?'}
                </span>
                <div className="row">
                  <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setConfirming(false)}>
                    Cancel
                  </button>
                  <button type="button" className="btn btn-primary" disabled={busy} onClick={submitDecisions}>
                    {decideFn.loading ? 'Saving…' : emailing ? 'Emailing…' : 'Confirm'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="between">
                <span className="muted">
                  {!allChosen
                    ? `Choose Approve or Deny for every seal (${chosenCount} of ${total} done).`
                    : willEmail
                      ? `The requester is emailed each seal’s outcome from ${DECISION_EMAIL_FROM}.`
                      : 'No requester email on file, so no email is sent for this batch.'}
                </span>
                <button type="button" className="btn btn-primary" disabled={!allChosen || busy} onClick={() => setConfirming(true)}>
                  Submit decisions
                </button>
              </div>
            )}
          </>
        ) : (
          <span className="muted">Sign in as an authorized editor to approve or deny these seals.</span>
        )}
        {decideFn.error && (
          <span className="muted" role="alert" style={{ color: '#d64545' }}>
            {decideFn.error}
          </span>
        )}
      </div>
    </Card>
  )
}

/** The CCM approval step LaunchPad's field form starts but never finishes: it flips the selected
 * seals (a worker can request several in one submission) to "Break Requested (Pending Approval)"
 * and logs the request, but there's no approve/deny UI anywhere in LaunchPad itself. This groups
 * those pending seals back into their original batch submissions and lets a CCM decide them. */
function BreakRequestsSection({ canDecide, onDecided }: { canDecide: boolean; onDecided: () => void }) {
  const breakFn = useGetBreakRequests()
  const [notice, setNotice] = useState<DecisionNotice | null>(null)

  useEffect(() => {
    breakFn.trigger().result.catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const groups = (breakFn.data as BreakRequestGroup[] | undefined) ?? []
  const sealCount = groups.reduce((n, g) => n + g.seals.length, 0)

  function refresh(n: DecisionNotice) {
    setNotice(n)
    breakFn.trigger().result.catch(() => {})
    onDecided()
  }

  return (
    <section className="stack" aria-label="Pending break requests">
      <div className="between">
        <h2 className="h2">Pending break requests</h2>
        {breakFn.data && <span className={'cnt-chip' + (sealCount ? ' alert' : '')}>{sealCount} seal{sealCount === 1 ? '' : 's'} waiting</span>}
      </div>
      {notice && (
        <Notice style={{ alignItems: 'center' }}>
          <div className="between" style={{ width: '100%' }}>
            <div className="stack-s" style={{ gap: 2 }}>
              <span>Saved. {notice.summary}</span>
              {notice.email && <span style={notice.email.sent ? undefined : { color: '#d64545' }}>{notice.email.sent ? notice.email.message : `Email not sent: ${notice.email.message}`}</span>}
            </div>
            <button type="button" className="btn btn-outline" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </div>
        </Notice>
      )}
      {breakFn.loading && !breakFn.data && <p className="muted" style={{ margin: 0 }}>Loading break requests…</p>}
      {breakFn.error && (
        <Notice warn>
          Couldn&apos;t load break requests ({breakFn.error}).{' '}
          <button type="button" className="mini-btn" onClick={() => breakFn.trigger().result.catch(() => {})}>
            Retry
          </button>
        </Notice>
      )}
      {breakFn.data && groups.length === 0 && <p className="muted" style={{ margin: 0 }}>No break requests are waiting for a decision.</p>}
      {groups.map((g) => (
        <BreakRequestGroupCard key={g.requestId ?? `orphan:${g.asset_name}`} group={g} canDecide={canDecide} onDecided={refresh} />
      ))}
    </section>
  )
}

function SealDrawer({ seal, onClose }: { seal: TamperSealRow; onClose: () => void }) {
  const st = sealStatus(seal.status)
  const rows: Array<[string, string]> = [
    ['Asset', seal.asset_name],
    ['Location', seal.location],
    ['Sub area', seal.sub_area],
    ['Inspected', seal.inspection_date ? fmtDate(seal.inspection_date) : ''],
    ['Sign-off', seal.signoff],
    ['Notes', seal.inspection_notes],
    ['Responsible party', seal.responsible_party],
    ['Break date', seal.break_date ? fmtDate(seal.break_date.slice(0, 10)) : ''],
    ['Break reason', seal.break_reason],
    ['Logged', fmtStamp(seal.created_at)],
  ]
  return (
    <Drawer title={`Seal ${seal.seal_number}`} sub={seal.asset_name} onClose={onClose}>
      <div>
        <StatusBadge status={st.s} label={seal.status || st.l} />
      </div>
      {rows.map(([k, v]) => (
        <div className="stack-s" style={{ gap: 2 }} key={k}>
          <span className="lbl">{k}</span>
          <span style={{ fontSize: 14, overflowWrap: 'anywhere' }}>{v || '—'}</span>
        </div>
      ))}
    </Drawer>
  )
}

function TamperSealsScreen() {
  const { currentUserEmail, canEdit } = useOutletContext<ShellContext>()
  const fn = useGetTamperSeals()
  const assetPlaceFn = useGetAssetPlaceOptions()
  const logFn = useLogTamperSeals()

  const loadSeals = () => fn.trigger().result.catch(() => {})
  useEffect(() => {
    void loadSeals()
    assetPlaceFn.trigger().result.catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const rows = useMemo(() => (fn.data as TamperSealRow[] | undefined) ?? [], [fn.data])
  const assetPlaceOptions = assetPlaceFn.data ?? []
  const state = fn.error ? 'error' : !fn.data ? 'loading' : 'ready'

  // Filtering ported from LaunchPad's Tamper Seal log: multi-select Location/Status toggles (both
  // default to "All") plus a free-text search.
  const [locationFilter, setLocationFilter] = useState<Set<string>>(new Set([ALL]))
  const [statusFilter, setStatusFilter] = useState<Set<string>>(new Set([ALL]))
  const [search, setSearch] = useState('')
  const [view, setView] = useState<ViewMode>('list')
  const [openSealId, setOpenSealId] = useState<number | null>(null)

  const locations = useMemo(() => [ALL, ...Array.from(new Set(rows.map((r) => r.location.trim() || 'Unassigned'))).sort()], [rows])
  const statuses = useMemo(() => [ALL, ...Array.from(new Set(rows.map((r) => r.status).filter(Boolean))).sort()], [rows])

  const q = search.trim().toLowerCase()
  const filteredRows = useMemo(
    () =>
      rows.filter((r) => {
        const loc = r.location.trim() || 'Unassigned'
        if (!locationFilter.has(ALL) && !locationFilter.has(loc)) return false
        if (!statusFilter.has(ALL)) {
          const s = (r.status || '').toLowerCase()
          if (!Array.from(statusFilter).some((f) => s.includes(f.toLowerCase()))) return false
        }
        if (q) {
          const searchStr = `${r.asset_name} ${r.location} ${r.seal_number} ${r.sub_area} ${r.inspection_notes} ${r.signoff}`.toLowerCase()
          if (!searchStr.includes(q)) return false
        }
        return true
      }),
    [rows, locationFilter, statusFilter, q],
  )

  const items: GItem[] = useMemo(
    () =>
      filteredRows.map((r) => {
        const st = sealStatus(r.status)
        return {
          id: r.id,
          ref: r.seal_number,
          title: r.asset_name || '—',
          sub: [r.location, r.sub_area].filter(Boolean).join(' · ') || undefined,
          meta: [r.inspection_date ? `Inspected ${fmtDate(r.inspection_date)}` : '', r.signoff].filter(Boolean).join(' · ') || undefined,
          s: st.s,
          l: st.g === 'broken' || st.g === 'other' ? r.status || st.l : st.l,
          g: st.g,
        }
      }),
    [filteredRows],
  )

  const columns: Column<TamperSealRow>[] = [
    { key: 'seal_number', label: 'Seal #', type: 'id' },
    { key: 'asset_name', label: 'Asset', type: 'id' },
    { key: 'location', label: 'Location', render: (r) => r.location || '—' },
    { key: 'sub_area', label: 'Sub area', render: (r) => r.sub_area || '—' },
    {
      key: 'status',
      label: 'Status',
      render: (r) => {
        const st = sealStatus(r.status)
        return <StatusBadge status={st.s} label={st.g === 'broken' || st.g === 'other' ? r.status || st.l : st.l} size="compact" />
      },
    },
    { key: 'inspection_date', label: 'Inspected', render: (r) => (r.inspection_date ? fmtDate(r.inspection_date) : '—') },
    { key: 'signoff', label: 'Sign-off', render: (r) => r.signoff || '—' },
    { key: 'inspection_notes', label: 'Notes', sortable: false, render: (r) => <span className="muted">{r.inspection_notes || '—'}</span> },
  ]

  const [logOpen, setLogOpen] = useState(false)
  const [asset, setAsset] = useState('')
  const [date, setDate] = useState(localIsoDate())

  // The place isn't picked separately — it's whatever this asset is paired with in
  // STY4dropdownoptions, same source the Activities/Results dropdowns already read from.
  const place = useMemo(() => assetPlaceOptions.find((o) => o.asset === asset)?.place ?? '', [assetPlaceOptions, asset])

  async function submitSeals(sealRows: SealInput[]) {
    await logFn.trigger({ rows: sealRows }).result
    void loadSeals()
  }

  const openSeal = openSealId != null ? rows.find((r) => r.id === openSealId) ?? null : null

  return (
    <>
      <ModuleBand
        id="tamperseals"
        actions={
          <>
            <button type="button" className="btn btn-outline" onClick={() => void loadSeals()} disabled={fn.loading} aria-label="Refresh tamper seals">
              <Icon name="refresh" size={16} />
              {fn.loading ? 'Refreshing…' : 'Refresh'}
            </button>
            <button type="button" className="btn btn-primary" aria-expanded={logOpen} onClick={() => setLogOpen((v) => !v)}>
              <Icon name={logOpen ? 'close' : 'plus'} size={16} />
              {logOpen ? 'Close' : 'Log seals'}
            </button>
          </>
        }
      />

      {logOpen && (
        <Card>
          <div className="stack sl-form" style={{ padding: 4 }}>
            <div className="between">
              <h2 className="h2">Log seals</h2>
              <button type="button" className="icon-btn" aria-label="Close seal form" onClick={() => setLogOpen(false)}>
                <Icon name="close" />
              </button>
            </div>
            <div className="as-grid3">
              <div className="field">
                <label htmlFor="ts-a">Asset</label>
                <AssetPicker id="ts-a" options={assetPlaceOptions.map((o) => o.asset)} value={asset} onChange={setAsset} loading={assetPlaceFn.loading && !assetPlaceFn.data} />
              </div>
              <div className="field">
                <label htmlFor="ts-p">Place</label>
                <input id="ts-p" className="input" readOnly value={place} placeholder={asset ? 'No place on file for this asset' : 'Filled in from the asset'} />
              </div>
              <div className="field">
                <label htmlFor="ts-d">Inspection date</label>
                <input id="ts-d" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
            </div>
            {asset ? (
              <TamperSealSection assetName={asset} location={place} authUser={currentUserEmail} selectedDate={date} onSubmit={submitSeals} />
            ) : (
              <span className="muted">Pick an asset above to start a seal range.</span>
            )}
          </div>
        </Card>
      )}

      <BreakRequestsSection canDecide={canEdit} onDecided={() => void loadSeals()} />

      <section className="stack" aria-label="Seal log">
        <div className="between">
          <div className="row">
            <h2 className="h2">Seal log</h2>
            {state === 'ready' && <span className="cnt-chip">{filteredRows.length === rows.length ? rows.length : `${filteredRows.length} of ${rows.length}`}</span>}
          </div>
          <div className="m-tools" style={{ position: 'relative', flex: '1 1 240px', maxWidth: 360 }}>
            <label htmlFor="ts-q" className="dd-sr">
              Search seals
            </label>
            <span style={{ position: 'absolute', left: 12, top: 11, color: 'var(--neutrals-lightmode-light-mode-Textsecondary)' }}>
              <Icon name="search" size={18} />
            </span>
            <input id="ts-q" className="input" type="search" placeholder="Search seal #, asset, notes, sign-off" value={search} onChange={(e) => setSearch(e.target.value)} style={{ paddingLeft: 38 }} />
          </div>
        </div>
        {state === 'ready' && rows.length > 0 && (
          <div className="between m-tools" style={{ alignItems: 'flex-start' }}>
            <div className="stack-s">
              <FilterButtonGroup label="Location" options={locations} selected={locationFilter} onToggle={(v) => setLocationFilter((cur) => toggleFilterValue(cur, v))} />
              <FilterButtonGroup label="Status" options={statuses} selected={statusFilter} onToggle={(v) => setStatusFilter((cur) => toggleFilterValue(cur, v))} />
            </div>
            <Seg label="View" options={VIEW_OPTIONS} value={view} onChange={setView} />
          </div>
        )}

        {state === 'loading' && (
          <div className="surface">
            <EmptyState>Loading seals…</EmptyState>
          </div>
        )}
        {state === 'error' && (
          <div className="surface">
            <EmptyState tone="error">
              Couldn&apos;t load tamper seals ({fn.error}).{' '}
              <button type="button" className="mini-btn" onClick={() => void loadSeals()}>
                Retry
              </button>
            </EmptyState>
          </div>
        )}
        {state === 'ready' && view === 'board' && <GBoard cols={BOARD_COLS} items={items} hideEmptyExtra={3} selectedId={openSealId} onPick={(it) => setOpenSealId(Number(it.id))} />}
        {state === 'ready' && view === 'cards' &&
          (items.length ? (
            <GCards items={items} selectedId={openSealId} onPick={(it) => setOpenSealId(Number(it.id))} />
          ) : (
            <div className="surface">
              <EmptyState>{rows.length ? 'No seals match the current filters.' : 'No tamper seals logged yet.'}</EmptyState>
            </div>
          ))}
        {state === 'ready' && view === 'list' && (
          <DataTable
            caption="Seal log"
            columns={columns}
            rows={filteredRows}
            getRowId={(r) => r.id}
            onRowClick={(r) => setOpenSealId(r.id)}
            activeRowId={openSealId}
            empty={rows.length ? 'No seals match the current filters.' : 'No tamper seals logged yet. Use “Log seals” to add some.'}
          />
        )}
      </section>

      {openSeal && <SealDrawer seal={openSeal} onClose={() => setOpenSealId(null)} />}
    </>
  )
}

export default function TamperSealLogPanel() {
  if (!hasCapability('siteLogging')) {
    return (
      <>
        <ModuleBand id="tamperseals" />
        <CapabilityNotice feature="Tamper Seals" id="tamperseals" reason="This project has no <prefix>Assets table yet — that's what Tamper Seal entries write to." />
      </>
    )
  }
  return <TamperSealsScreen />
}
