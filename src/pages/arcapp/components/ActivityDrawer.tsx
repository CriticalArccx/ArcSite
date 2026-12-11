import { useState, useEffect } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { ScheduleRow, ActivityAnswer } from '../types'
import { fmtDate, fmtOffset } from '../utils'
import { getChecklist } from '../checklists'
import TamperSealSection, { type SealPayloadRow } from './TamperSealSection'
import RtftSection, { type RtftPayload } from './RtftSection'
import { FALLBACK_WORKFLOW_ITEMS, workflowForActivity, type WorkflowItem } from '../workflowItems'
import { activityStatus } from './ScheduleTable'
import { useActivityPaneSlot } from './activityPane'
import { useWide } from './WorkViews'
import { Card, Drawer, Icon, StatusBadge } from '../../../arclab/ui'
import './workViews.css'

type Workflow = { id: string; activities: string[]; items: string[] }

type Props = {
  row: ScheduleRow | null
  authUser: string | null
  resultOptions: string[]
  selectedDate: string
  answer: ActivityAnswer
  workflows: Workflow[]
  /** False until workflows have loaded once; the drawer then waits instead of showing every item. */
  workflowsReady?: boolean
  /** Item catalog from arcapp_workflow_items — decides which keys are valid and their labels. */
  workflowItems?: WorkflowItem[]
  onAnswerChange: (rowId: string | number, answer: ActivityAnswer) => void
  onClose: () => void
  onSaveResult: (rowId: string | number, value: string) => Promise<void>
  onSaveSeals: (rows: SealPayloadRow[]) => Promise<void>
  onSubmitRTFT: (payload: RtftPayload) => Promise<void>
  onOpenPhotos: (row: ScheduleRow) => void
}

/**
 * The activity details with its on-site workflow. On the Activities screen (wide layouts) it fills
 * the screen's right-hand pane, as in the design; anywhere else (the Dashboard, tablets, phones)
 * it opens as the right-side drawer.
 */
export default function ActivityDrawer(props: Props) {
  const { row, onClose } = props
  const slot = useActivityPaneSlot()
  const wide = useWide()
  const inPane = !!slot && wide

  useEffect(() => {
    if (!row || inPane) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [row, inPane, onClose])

  if (!row) return null

  const when = [fmtDate(row.date), row.time && row.time !== '—' ? row.time : ''].filter(Boolean).join(' · ')
  const title = [row.activity || 'Activity', row.asset].filter(Boolean).join(' · ')

  if (inPane && slot) {
    return createPortal(
      <Card>
        <div className="stack" style={{ padding: 4 }}>
          <div className="side-head">
            <div className="stack-s" style={{ gap: 0, minWidth: 0 }}>
              <span className="lbl">
                {row.time && row.time !== '—' ? `${row.time} · ` : ''}
                {row.place}
              </span>
              <h2 className="h2" style={{ overflowWrap: 'anywhere' }}>
                {title}
              </h2>
            </div>
            <button type="button" className="icon-btn" aria-label="Close activity" onClick={onClose}>
              <Icon name="close" />
            </button>
          </div>
          <ActivityBody key={row.id} {...props} row={row} />
        </div>
      </Card>,
      slot,
    )
  }

  return (
    <Drawer title={title} sub={[row.place, when].filter(Boolean).join(' · ')} onClose={onClose} width={520}>
      <ActivityBody key={row.id} {...props} row={row} />
    </Drawer>
  )
}

function ActivityBody(props: Props & { row: ScheduleRow }) {
  const { row, authUser, resultOptions, selectedDate, answer, workflows, onAnswerChange } = props

  const [offset, setOffset] = useState(answer.offsetHrs)
  const [caCount, setCaCount] = useState(answer.caCount)
  const [resultVal, setResultVal] = useState(row.result && row.result !== '—' ? row.result : '')
  const [resultMsg, setResultMsg] = useState<{ text: string; cls: string }>({ text: '', cls: 'muted' })
  const [cmmsEquip, setCmmsEquip] = useState(answer.cmmsEquipmentId ?? '')
  const [cmmsWo, setCmmsWo] = useState(answer.cmmsWorkOrder ?? '')
  const [cmmsNotes, setCmmsNotes] = useState(answer.cmmsNotes ?? '')
  const [cmmsSaved, setCmmsSaved] = useState(false)

  const checklist = getChecklist(row)
  const rowId = row.id

  // Persist any subset of the answer, merging with current local state.
  function commit(next: Partial<ActivityAnswer>) {
    onAnswerChange(rowId, {
      offsetHrs: offset,
      caCount,
      cmmsEquipmentId: cmmsEquip,
      cmmsWorkOrder: cmmsWo,
      cmmsNotes: cmmsNotes,
      ...next,
    })
  }

  function setOffsetTo(v: number) {
    const n = Math.round(v * 100) / 100
    setOffset(n)
    commit({ offsetHrs: n })
  }
  function setCaTo(v: number) {
    const n = Math.max(1, v)
    setCaCount(n)
    commit({ caCount: n })
  }

  async function saveResult(value: string) {
    setResultVal(value)
    setResultMsg({ text: 'Saving…', cls: 'muted' })
    try {
      await props.onSaveResult(rowId, value)
      setResultMsg({ text: 'Saved to LaunchPad.', cls: 'ws-ok' })
    } catch (err) {
      setResultMsg({ text: 'Failed to save: ' + (err instanceof Error ? err.message : String(err)), cls: 'ws-err' })
    }
  }

  const resultStatusText = resultMsg.text || (authUser ? `Saves straight back to LaunchPad · signed in as ${authUser}.` : 'Saves straight back to LaunchPad.')
  const options = Array.from(new Set([...resultOptions, ...(resultVal ? [resultVal] : [])])).sort()

  // Which workflow items to show and in what order.
  const catalog = props.workflowItems?.length ? props.workflowItems : FALLBACK_WORKFLOW_ITEMS
  const validItems = new Set(catalog.map((i) => i.key))
  const itemLabel = (key: string) => catalog.find((i) => i.key === key)?.label ?? key
  const itemDescription = (key: string) => catalog.find((i) => i.key === key)?.description ?? ''

  // The activity's own workflow, else the "Other" workflow (ARC-703).
  const wf = workflowForActivity(workflows, row.activity || '')
  // A matching workflow shows exactly its items; no workflow at all ⇒ every enabled item, in
  // catalog order. Nothing until workflows have loaded, so the full list never flashes up (ARC-704).
  const workflowsReady = props.workflowsReady ?? true
  const orderedItems = !workflowsReady
    ? []
    : (wf ? wf.items : catalog.filter((i) => i.enabled).map((i) => i.key)).filter((k) => validItems.has(k))

  const DEFAULT_DESC: Record<string, string> = {
    late_time_personnel: 'Hours between the scheduled and actual start, and how many CA team members attended.',
    joint_pack_photos: 'Photos for this asset’s joint packs, filed to Google Drive.',
    tamper_seal: 'Seal entries for this asset, same form as the Tamper Seals page.',
    rtft: 'An RTFT entry for this asset.',
    cmms_data_collection: 'Equipment ID, work order number and notes.',
  }

  function itemBody(key: string): ReactNode {
    switch (key) {
      case 'late_time_personnel':
        return (
          <div className="as-grid2">
            <div className="field">
              <label htmlFor="a-late">Hours late</label>
              <div className="ws-step">
                <button type="button" className="mini-btn" aria-label="Decrease hours" onClick={() => setOffsetTo(offset - 0.25)}>
                  −
                </button>
                <input
                  id="a-late"
                  className="input"
                  type="number"
                  step="0.25"
                  value={fmtOffset(offset)}
                  onChange={(e) => setOffsetTo(parseFloat(e.target.value) || 0)}
                />
                <button type="button" className="mini-btn" aria-label="Increase hours" onClick={() => setOffsetTo(offset + 0.25)}>
                  +
                </button>
              </div>
              <span className="muted">Negative = started early.</span>
            </div>
            {offset > 0 ? (
              <div className="field">
                <label htmlFor="a-ppl">CA team present</label>
                <div className="ws-step">
                  <button type="button" className="mini-btn" aria-label="Fewer people" onClick={() => setCaTo(caCount - 1)}>
                    −
                  </button>
                  <input id="a-ppl" className="input" type="number" step="1" min="1" value={caCount} onChange={(e) => setCaTo(parseInt(e.target.value, 10) || 1)} />
                  <button type="button" className="mini-btn" aria-label="More people" onClick={() => setCaTo(caCount + 1)}>
                    +
                  </button>
                </div>
              </div>
            ) : (
              <span className="muted" style={{ alignSelf: 'center' }}>
                CA team count is asked when the start was late.
              </span>
            )}
          </div>
        )
      case 'joint_pack_photos':
        return (
          <button type="button" className="btn btn-secondary" style={{ alignSelf: 'flex-start' }} onClick={() => props.onOpenPhotos(row)}>
            <Icon name="camera" size={16} />
            Open camera
          </button>
        )
      case 'tamper_seal':
        return <TamperSealSection assetName={row.asset} location={row.place} authUser={authUser} selectedDate={selectedDate} onSubmit={props.onSaveSeals} />
      case 'rtft':
        return <RtftSection equipment={row.asset} authUser={authUser} selectedDate={selectedDate} onSubmit={props.onSubmitRTFT} />
      case 'cmms_data_collection':
        return (
          <div className="stack-s">
            <div className="as-grid2">
              <div className="field">
                <label htmlFor="cmms-eq">Equipment ID</label>
                <input
                  id="cmms-eq"
                  className="input"
                  value={cmmsEquip}
                  placeholder="e.g. AHU-04"
                  onChange={(e) => {
                    setCmmsEquip(e.target.value)
                    setCmmsSaved(false)
                  }}
                />
              </div>
              <div className="field">
                <label htmlFor="cmms-wo">Work order #</label>
                <input
                  id="cmms-wo"
                  className="input"
                  value={cmmsWo}
                  placeholder="e.g. WO-10293"
                  onChange={(e) => {
                    setCmmsWo(e.target.value)
                    setCmmsSaved(false)
                  }}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="cmms-notes">Notes</label>
              <textarea
                id="cmms-notes"
                className="input"
                value={cmmsNotes}
                placeholder="CMMS data collection notes"
                onChange={(e) => {
                  setCmmsNotes(e.target.value)
                  setCmmsSaved(false)
                }}
              />
            </div>
            <div className="row">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  commit({ cmmsEquipmentId: cmmsEquip, cmmsWorkOrder: cmmsWo, cmmsNotes: cmmsNotes })
                  setCmmsSaved(true)
                }}
              >
                Save CMMS data
              </button>
              {cmmsSaved && <span className="ws-ok">Saved.</span>}
            </div>
          </div>
        )
      default:
        // A catalog item whose behaviour hasn't been defined yet (arcapp_workflow_items.config).
        // Shown rather than silently dropped so admins can see their workflow took effect.
        return <span className="muted">Not configured yet: no form has been defined for this item.</span>
    }
  }

  return (
    <div className="stack">
      <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '120px minmax(0,1fr)', gap: '6px 8px', fontSize: 13, alignItems: 'center' }}>
        <dt className="muted">Date</dt>
        <dd style={{ margin: 0 }}>
          {fmtDate(row.date)}
          {row.time && row.time !== '—' ? ` · ${row.time}` : ''}
        </dd>
        <dt className="muted">Place</dt>
        <dd style={{ margin: 0 }}>{row.place || '—'}</dd>
        {row.asset && (
          <>
            <dt className="muted">Asset</dt>
            <dd style={{ margin: 0 }}>
              <span className="tag">{row.asset}</span>
            </dd>
          </>
        )}
        <dt className="muted">Trade partners</dt>
        <dd style={{ margin: 0 }}>{row.trade || '—'}</dd>
        <dt className="muted">Status</dt>
        <dd style={{ margin: 0 }}>{row.status ? <StatusBadge status={activityStatus(row.status)} label={row.status} size="compact" /> : '—'}</dd>
        <dt className="muted">LOTO</dt>
        <dd style={{ margin: 0 }}>{row.loto ? <span className="open-flag">LOTO required</span> : 'No'}</dd>
      </dl>

      <div className="field">
        <label htmlFor="a-res">Activity result</label>
        <select id="a-res" className="input" value={resultVal} onChange={(e) => void saveResult(e.target.value)}>
          <option value="">Select a result</option>
          {options.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
        <span className={resultMsg.cls}>{resultStatusText}</span>
      </div>

      <h3 className="h3">Workflow</h3>
      {!workflowsReady && <span className="muted">Loading workflow…</span>}
      {workflowsReady && orderedItems.length === 0 && <span className="muted">No workflow items are set up for this activity.</span>}
      {orderedItems.map((key, i) => (
        <div key={key} className="wf-item">
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <span className="wf-num">{i + 1}</span>
            <b style={{ fontWeight: 600 }}>{itemLabel(key)}</b>
          </div>
          <span className="muted">{itemDescription(key) || DEFAULT_DESC[key] || 'Part of this activity’s workflow.'}</span>
          {itemBody(key)}
        </div>
      ))}

      <details className="wf-item">
        <summary style={{ cursor: 'pointer', fontWeight: 600, minHeight: 32, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Icon name="info" size={16} />
          What you’re inspecting
          <span className="chip" style={{ marginLeft: 'auto' }}>
            Sample reference
          </span>
        </summary>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>{checklist.overview(row)}</p>
        <span className="flabel">Common things to look for</span>
        <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14, lineHeight: 1.6 }}>
          {checklist.items.map((it, idx) => (
            <li key={idx}>{it}</li>
          ))}
        </ul>
      </details>
    </div>
  )
}
