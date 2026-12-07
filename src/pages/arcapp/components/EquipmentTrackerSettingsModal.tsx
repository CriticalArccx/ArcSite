import { useState, type CSSProperties, type ReactNode } from 'react'
import { useSaveEquipmentTrackerSettings } from '../../../lib/api'
import type { EqPhaseRule, EqStatusColor, EquipmentTrackerConfig } from '../../../lib/api'
import { Icon, Notice } from '../../../arclab/ui'
import FullscreenOverlay from './FullscreenOverlay'

type ListKey =
  | 'openStatuses'
  | 'closedStatuses'
  | 'cxCompleteStatuses'
  | 'testOpenStatuses'
  | 'testClosedStatuses'
  | 'issueOpenStatuses'
  | 'issueClosedStatuses'
  | 'gatingIssues'
  | 'nonGatingIssues'

const COLOR_INPUT: CSSProperties = {
  width: 40,
  height: 36,
  padding: 2,
  cursor: 'pointer',
  border: '1px solid var(--neutrals-lightmode-light-mode-Borderstrong)',
  borderRadius: 6,
  background: 'transparent',
  flex: 'none',
}

function StatusColorListEditor({
  label,
  items,
  defaultColor,
  onChange,
}: {
  label: string
  items: EqStatusColor[]
  defaultColor: string
  onChange: (next: EqStatusColor[]) => void
}) {
  function updateAt(i: number, patch: Partial<EqStatusColor>) {
    onChange(items.map((it, idx) => (idx === i ? { ...it, ...patch } : it)))
  }
  function removeAt(i: number) {
    onChange(items.filter((_, idx) => idx !== i))
  }

  return (
    <div className="stack-s" style={{ marginBottom: 12 }}>
      <span className="flabel">{label}</span>
      {items.map((it, i) => (
        <div key={i} className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
          <input
            type="text"
            className="input"
            placeholder="Status text…"
            value={it.name}
            onChange={(e) => updateAt(i, { name: e.target.value })}
            aria-label={`${label} status ${i + 1}`}
          />
          <input type="color" value={it.color} onChange={(e) => updateAt(i, { color: e.target.value })} style={COLOR_INPUT} aria-label={`${label} status ${i + 1} color`} />
          <button type="button" className="icon-btn" onClick={() => removeAt(i)} title="Remove" aria-label="Remove status">
            <Icon name="close" size={16} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn btn-secondary"
        style={{ alignSelf: 'flex-start', minHeight: 36 }}
        onClick={() => onChange([...items, { name: '', color: defaultColor }])}
      >
        <Icon name="plus" size={16} /> Add status
      </button>
    </div>
  )
}

const RULE_INPUT_STYLE: CSSProperties = { width: '100%', minWidth: 80, minHeight: 36, padding: '0 8px', fontSize: 13 }

function PhaseRuleRow({ rule, onChange, onRemove }: { rule: EqPhaseRule; onChange: (next: EqPhaseRule) => void; onRemove: () => void }) {
  const active = rule.active !== false && rule.active !== 'false' && rule.active !== 'FALSE'
  const incChk = rule.includeOpenCHKs === true || String(rule.includeOpenCHKs).toLowerCase() === 'true'
  const incGateIss = rule.includeOpenGatingIssues === true || String(rule.includeOpenGatingIssues).toLowerCase() === 'true'

  const text = (key: keyof EqPhaseRule, placeholder: string, title?: string) => (
    <td>
      <input
        type="text"
        className="input"
        placeholder={placeholder}
        title={title}
        value={(rule[key] as string | undefined) || ''}
        onChange={(e) => onChange({ ...rule, [key]: e.target.value })}
        style={RULE_INPUT_STYLE}
      />
    </td>
  )

  return (
    <tr>
      <td style={{ textAlign: 'center' }}>
        <input type="checkbox" className="chk" aria-label="Active" checked={active} onChange={(e) => onChange({ ...rule, active: e.target.checked })} />
      </td>
      <td>
        <select className="input" value={rule.phase || 'L2'} onChange={(e) => onChange({ ...rule, phase: e.target.value })} style={RULE_INPUT_STYLE} aria-label="Phase">
          <option value="L2">L2</option>
          <option value="L3">L3</option>
          <option value="L4">L4</option>
        </select>
      </td>
      {text('prevStatus', 'e.g. Complete')}
      {text('maxGate', 'e.g. <=0')}
      {text('maxSupport', 'e.g. >0')}
      {text('maxSupportPendingCx', 'e.g. =0', 'Max closed checklists waiting for Cx Approval')}
      {text('maxGatingIssues', '=0')}
      {text('maxNonGatingIssues', '<=5')}
      {text('resultingStatus', 'Result')}
      <td style={{ textAlign: 'center' }}>
        <input type="checkbox" className="chk" aria-label="Include open CHKs" checked={incChk} onChange={(e) => onChange({ ...rule, includeOpenCHKs: e.target.checked })} />
      </td>
      <td style={{ textAlign: 'center' }}>
        <input
          type="checkbox"
          className="chk"
          aria-label="Include open gating issues"
          checked={incGateIss}
          onChange={(e) => onChange({ ...rule, includeOpenGatingIssues: e.target.checked })}
        />
      </td>
      <td>
        <input type="color" value={rule.color || '#e0e0e0'} onChange={(e) => onChange({ ...rule, color: e.target.value })} style={COLOR_INPUT} aria-label="Rule color" />
      </td>
      <td>
        <button type="button" className="icon-btn" onClick={onRemove} aria-label="Remove rule" title="Remove rule">
          <Icon name="trash" size={16} />
        </button>
      </td>
    </tr>
  )
}

const DEFAULT_PHASE_RULE: EqPhaseRule = {
  active: true,
  phase: 'L2',
  prevStatus: '',
  maxGate: '',
  maxSupport: '',
  maxSupportPendingCx: '',
  maxGatingIssues: '',
  maxNonGatingIssues: '',
  resultingStatus: '',
  includeOpenCHKs: false,
  includeOpenGatingIssues: false,
  color: '#e0e0e0',
}

function headerField(label: string, value: string, onChange: (v: string) => void, placeholder?: string) {
  return (
    <div className="field">
      <label>{label}</label>
      <input type="text" className="input" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

function CheckRow({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="row" style={{ gap: 8, minHeight: 36, fontSize: 14, cursor: 'pointer', flexWrap: 'nowrap' }}>
      <input type="checkbox" className="chk" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  )
}

function PhaseSetup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="surface stack-s" style={{ padding: 16 }}>
      <h4 className="h3" style={{ fontSize: 14 }}>
        {title}
      </h4>
      {children}
    </div>
  )
}

function ListGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h4 className="lbl" style={{ margin: '0 0 8px' }}>
        {title}
      </h4>
      {children}
    </div>
  )
}

/**
 * System Config + Phase Rules Engine — LaunchPad's "Settings" modal, ported in full (added
 * 2026-10-29; see the Equipment Status Tracker section in api.ts for why Phase Rules specifically
 * need the Apps Script round trip this makes on save, not just a Supabase write). Field-for-field
 * match of LaunchPad's modal content, in the ArcLab redesign's modal and form styles.
 */
export default function EquipmentTrackerSettingsModal({
  config,
  phaseRules,
  scriptUrlSet,
  onOpenScriptSetting,
  onClose,
  onSaved,
}: {
  config: EquipmentTrackerConfig
  phaseRules: EqPhaseRule[]
  scriptUrlSet: boolean
  /** Closes this modal and opens the page's module settings, where the script URL is set. */
  onOpenScriptSetting?: () => void
  onClose: () => void
  onSaved: () => void
}) {
  const saveFn = useSaveEquipmentTrackerSettings()
  const [draft, setDraft] = useState<EquipmentTrackerConfig>(config)
  const [rules, setRules] = useState<EqPhaseRule[]>(phaseRules)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  function patch(p: Partial<EquipmentTrackerConfig>) {
    setDraft((d) => ({ ...d, ...p }))
  }
  function patchHeaders(p: Partial<EquipmentTrackerConfig['customHeaders']>) {
    setDraft((d) => ({ ...d, customHeaders: { ...d.customHeaders, ...p } }))
  }
  function setList(key: ListKey, next: EqStatusColor[]) {
    setDraft((d) => ({ ...d, [key]: next }))
  }

  function updateRuleAt(i: number, next: EqPhaseRule) {
    setRules((r) => r.map((rule, idx) => (idx === i ? next : rule)))
  }
  function removeRuleAt(i: number) {
    setRules((r) => r.filter((_, idx) => idx !== i))
  }

  async function save() {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const result = await saveFn.trigger({ config: draft, phaseRules: rules }).result
      if (!result.syncedToSheet && rules.length > 0) {
        onSaved()
        setNotice(
          "Config saved. Phase Rules were NOT synced to the Sheet — set the Equipment Tracker Apps Script URL in this page's module settings first, or rule edits here won't actually take effect and may be overwritten by the next sync.",
        )
      } else {
        onSaved()
        onClose()
      }
    } catch (err) {
      setError('Failed to save: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  const h = draft.customHeaders

  return (
    <FullscreenOverlay title="Equipment Tracker — System config" onClose={onClose}>
      {!scriptUrlSet && (
        <Notice warn>
          No Equipment Tracker Apps Script URL is set yet — Phase Rules below will save to Supabase display config but won&apos;t sync to the Sheet (where rule
          evaluation actually happens) until one is set in this page&apos;s module settings. Everything else here (phase names/toggles, status colors) works
          regardless.
          {onOpenScriptSetting && (
            <>
              {' '}
              <button type="button" className="link-btn" onClick={onOpenScriptSetting}>
                Set the script URL
              </button>
            </>
          )}
        </Notice>
      )}

      <section className="stack-s">
        <h3 className="h3">Global</h3>
        <div className="as-grid3">
          <div className="field">
            <label htmlFor="eq-fallback">Fallback color</label>
            <input id="eq-fallback" type="color" value={draft.fallbackColor} onChange={(e) => patch({ fallbackColor: e.target.value })} style={{ ...COLOR_INPUT, width: 56 }} />
          </div>
          {headerField('Area header prefix', h.areaPrefix, (v) => patchHeaders({ areaPrefix: v }), 'e.g. Area')}
        </div>
      </section>

      <section className="stack-s">
        <h3 className="h3">Phase setup &amp; toggles</h3>
        <div className="as-grid4">
          <PhaseSetup title="Phase 1 (L2)">
            {headerField('Phase name', h.l2Phase, (v) => patchHeaders({ l2Phase: v }))}
            {headerField('Gate header', h.l2Gate, (v) => patchHeaders({ l2Gate: v }))}
            {headerField('Status header', h.l2Status, (v) => patchHeaders({ l2Status: v }))}
            <CheckRow checked={draft.showL2Gate} onChange={(v) => patch({ showL2Gate: v })}>
              Show gate column
            </CheckRow>
            <CheckRow checked={draft.showL2Supp} onChange={(v) => patch({ showL2Supp: v })}>
              Enable support CLs
            </CheckRow>
          </PhaseSetup>
          <PhaseSetup title="Phase 2 (L3)">
            {headerField('Phase name', h.l3Phase, (v) => patchHeaders({ l3Phase: v }))}
            {headerField('Gate header', h.l3Gate, (v) => patchHeaders({ l3Gate: v }))}
            {headerField('Status header', h.l3Status, (v) => patchHeaders({ l3Status: v }))}
            <CheckRow checked={draft.showL3Gate} onChange={(v) => patch({ showL3Gate: v })}>
              Show gate column
            </CheckRow>
            <CheckRow checked={draft.showL3Supp} onChange={(v) => patch({ showL3Supp: v })}>
              Enable support CLs
            </CheckRow>
          </PhaseSetup>
          <PhaseSetup title="Phase 3 (L4)">
            {headerField('Phase name', h.l4Phase, (v) => patchHeaders({ l4Phase: v }))}
            {headerField('Gate header', h.l4Gate, (v) => patchHeaders({ l4Gate: v }))}
            {headerField('Status header', h.l4Status, (v) => patchHeaders({ l4Status: v }))}
            <CheckRow checked={draft.showL4Gate} onChange={(v) => patch({ showL4Gate: v })}>
              Show gate column
            </CheckRow>
            <CheckRow checked={draft.showL4Supp} onChange={(v) => patch({ showL4Supp: v })}>
              Enable support CLs
            </CheckRow>
          </PhaseSetup>
          <PhaseSetup title="Global issues">
            {headerField('Phase name', h.issPhase, (v) => patchHeaders({ issPhase: v }))}
            {headerField('Status header', h.issStatus, (v) => patchHeaders({ issStatus: v }))}
          </PhaseSetup>
        </div>
      </section>

      <section className="stack-s">
        <h3 className="h3">Status colors</h3>
        <div className="as-grid4">
          <ListGroup title="Checklists (L2 & L3)">
            <StatusColorListEditor label="Active / open" items={draft.openStatuses} defaultColor="#fff9c4" onChange={(v) => setList('openStatuses', v)} />
            <StatusColorListEditor label="Completed / closed" items={draft.closedStatuses} defaultColor="#c8e6c9" onChange={(v) => setList('closedStatuses', v)} />
            <StatusColorListEditor label="Cx complete" items={draft.cxCompleteStatuses} defaultColor="#81c784" onChange={(v) => setList('cxCompleteStatuses', v)} />
          </ListGroup>
          <ListGroup title="Tests (L4)">
            <StatusColorListEditor label="Active / open" items={draft.testOpenStatuses} defaultColor="#fff9c4" onChange={(v) => setList('testOpenStatuses', v)} />
            <StatusColorListEditor label="Completed / closed" items={draft.testClosedStatuses} defaultColor="#c8e6c9" onChange={(v) => setList('testClosedStatuses', v)} />
          </ListGroup>
          <ListGroup title="Global issues">
            <StatusColorListEditor label="Active / open" items={draft.issueOpenStatuses} defaultColor="#ffcdd2" onChange={(v) => setList('issueOpenStatuses', v)} />
            <StatusColorListEditor label="Completed / closed" items={draft.issueClosedStatuses} defaultColor="#c8e6c9" onChange={(v) => setList('issueClosedStatuses', v)} />
          </ListGroup>
          <ListGroup title="Issue severities">
            <StatusColorListEditor label="Gating issues" items={draft.gatingIssues} defaultColor="#ffcdd2" onChange={(v) => setList('gatingIssues', v)} />
            <StatusColorListEditor label="Non-gating issues" items={draft.nonGatingIssues} defaultColor="#fff9c4" onChange={(v) => setList('nonGatingIssues', v)} />
          </ListGroup>
        </div>
      </section>

      <section className="stack-s">
        <h3 className="h3">Phase rules engine</h3>
        <div className="tbl-wrap">
          <table className="tbl" style={{ minWidth: 1180 }}>
            <thead>
              <tr>
                <th>Active?</th>
                <th>Phase</th>
                <th>Req. prev status</th>
                <th title="Max Gate CL Open">Max gate</th>
                <th title="Max Support CL Open">Max supp</th>
                <th title="Max Support CL Closed but NOT Cx Complete">Max supp pend. Cx</th>
                <th title="Max Gating Issues Open">Max gate iss.</th>
                <th title="Max Non-Gating Issues Open">Max non-gate iss.</th>
                <th>Result status</th>
                <th title="Include Open CHKs Per Phase">Inc. open CHKs</th>
                <th title="Include Open Gating Issues">Inc. gate iss.</th>
                <th>Color</th>
                <th>
                  <span className="dd-sr">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rules.length === 0 && (
                <tr>
                  <td colSpan={13} className="muted" style={{ textAlign: 'center', padding: 16 }}>
                    No phase rules yet.
                  </td>
                </tr>
              )}
              {rules.map((rule, i) => (
                <PhaseRuleRow key={i} rule={rule} onChange={(next) => updateRuleAt(i, next)} onRemove={() => removeRuleAt(i)} />
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" className="btn btn-secondary" style={{ alignSelf: 'flex-start' }} onClick={() => setRules((r) => [...r, { ...DEFAULT_PHASE_RULE }])}>
          <Icon name="plus" size={16} /> Add rule
        </button>
      </section>

      {notice && <Notice warn>{notice}</Notice>}
      {error && <div className="ba-err">{error}</div>}

      <div className="row" style={{ justifyContent: 'flex-end', paddingTop: 4 }}>
        <button type="button" className="btn btn-outline" disabled={saving} onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>
          {saving ? 'Saving…' : 'Save & sync to Sheet'}
        </button>
      </div>
    </FullscreenOverlay>
  )
}
