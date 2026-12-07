import type { MilestoneCriterion, NetaFlag, NetaTab } from '../../../lib/api'
import { NETA_FLAGS_BY_TAB, NETA_FLAG_LABELS, MILESTONE_MODULE_LABEL as MODULE_LABEL, blankCriterion as defaultCriterion } from '../milestones'
import MultiSelectPicker from './MultiSelectPicker'
import { Icon, Seg } from '../../../arclab/ui'

type Options = {
  assets: string[]
  areas: string[]
  checklistStatuses: string[]
  issueStatuses: string[]
  issuePriorities: string[]
  submittalStatuses: readonly string[]
  netaZones: string[]
  netaEnabled: boolean
  jointPackEnabled: boolean
}

/**
 * The editable list of a deliverable's completion criteria — each row picks a module (Checklists/
 * Issues/Submittals/NETA Tracker/Joint Pack Photos), then the fields that module needs to decide
 * which of its rows count. Used by the add / edit deliverable form on the Deliverables screen.
 */
export default function MilestoneCriteriaBuilder({
  criteria,
  onChange,
  disabled,
  options,
}: {
  criteria: MilestoneCriterion[]
  onChange: (next: MilestoneCriterion[]) => void
  disabled?: boolean
  options: Options
}) {
  const moduleOptions = (Object.keys(MODULE_LABEL) as MilestoneCriterion['module'][]).filter(
    (m) => (m !== 'neta' || options.netaEnabled) && (m !== 'jointpack' || options.jointPackEnabled),
  )

  function updateAt(i: number, next: MilestoneCriterion) {
    onChange(criteria.map((c, idx) => (idx === i ? next : c)))
  }
  function removeAt(i: number) {
    onChange(criteria.filter((_, idx) => idx !== i))
  }
  function addRow() {
    onChange([...criteria, defaultCriterion(moduleOptions[0])])
  }

  const statusOptionsFor = (module: 'checklists' | 'issues' | 'submittals'): string[] =>
    module === 'checklists' ? options.checklistStatuses : module === 'issues' ? options.issueStatuses : [...options.submittalStatuses]

  return (
    <div className="stack">
      <div className="stack-s" style={{ gap: 2 }}>
        <h3 className="h3">Completion criteria</h3>
        <span className="muted">
          The deliverable’s % is the plain average of these criteria. Each one checks how many of its scoped items already count as done. Criteria with no matching
          items are left out.
        </span>
      </div>
      {criteria.length === 0 && <span className="muted">No criteria yet, so there is no automatic progress.</span>}
      {criteria.map((c, i) => (
        <div key={i} className="wf-item">
          <div className="between" style={{ flexWrap: 'nowrap' }}>
            <div className="row" style={{ flex: 1, minWidth: 0, flexWrap: 'nowrap' }}>
              <span className="wf-num">{i + 1}</span>
              <select
                className="input"
                aria-label={`Criterion ${i + 1} module`}
                value={c.module}
                disabled={disabled}
                onChange={(e) => updateAt(i, defaultCriterion(e.target.value as MilestoneCriterion['module']))}
                style={{ maxWidth: 240 }}
              >
                {moduleOptions.map((m) => (
                  <option key={m} value={m}>
                    {MODULE_LABEL[m]}
                  </option>
                ))}
              </select>
            </div>
            <button type="button" className="icon-btn" disabled={disabled} onClick={() => removeAt(i)} title="Remove criterion" aria-label={`Remove criterion ${i + 1}`}>
              <Icon name="trash" size={18} />
            </button>
          </div>

          {c.module === 'neta' ? (
            <div className="stack-s">
              <div className="as-grid2">
                <div className="field">
                  <label htmlFor={`crit-tab-${i}`}>Tab</label>
                  <select
                    id={`crit-tab-${i}`}
                    className="input"
                    value={c.tab}
                    disabled={disabled}
                    onChange={(e) => {
                      const tab = e.target.value as NetaTab
                      updateAt(i, { ...c, tab, flag: NETA_FLAGS_BY_TAB[tab as 'Submissions' | 'Returned Files'][0] })
                    }}
                  >
                    <option value="Submissions">Submissions</option>
                    <option value="Returned Files">Returned Files</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor={`crit-flag-${i}`}>Counts as done</label>
                  <select id={`crit-flag-${i}`} className="input" value={c.flag} disabled={disabled} onChange={(e) => updateAt(i, { ...c, flag: e.target.value as NetaFlag })}>
                    {NETA_FLAGS_BY_TAB[c.tab as 'Submissions' | 'Returned Files'].map((f) => (
                      <option key={f} value={f}>
                        {NETA_FLAG_LABELS[f]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <MultiSelectPicker
                label={`Zones (${c.zones.length === 0 ? 'all zones' : `${c.zones.length} selected`})`}
                options={options.netaZones}
                selected={c.zones}
                onChange={(zones) => updateAt(i, { ...c, zones })}
                placeholder="Search zones… (none selected = all zones)"
                disabled={disabled}
              />
            </div>
          ) : (
            <div className="stack-s">
              <div className="row">
                <span className="lbl">Scope by</span>
                <Seg<'assets' | 'areas'>
                  label="Scope by"
                  value={c.scope.by}
                  onChange={(by) => !disabled && by !== c.scope.by && updateAt(i, { ...c, scope: by === 'assets' ? { by: 'assets', assets: [] } : { by: 'areas', areas: [] } })}
                  options={[
                    { value: 'assets', label: 'Asset' },
                    { value: 'areas', label: 'Area' },
                  ]}
                />
              </div>
              {c.scope.by === 'assets' ? (
                <MultiSelectPicker
                  label={`Assets (${c.scope.assets.length} selected)`}
                  options={options.assets}
                  selected={c.scope.assets}
                  onChange={(assets) => updateAt(i, { ...c, scope: { by: 'assets', assets } })}
                  placeholder="Search assets…"
                  disabled={disabled}
                />
              ) : (
                <MultiSelectPicker
                  label={`Areas (${c.scope.areas.length} selected)`}
                  options={options.areas}
                  selected={c.scope.areas}
                  onChange={(areas) => updateAt(i, { ...c, scope: { by: 'areas', areas } })}
                  placeholder="Search areas… (every asset placed there counts)"
                  disabled={disabled}
                />
              )}
              {c.module === 'issues' && (
                <MultiSelectPicker
                  label={`Priority (${c.priorities.length === 0 ? 'all priorities' : `${c.priorities.length} selected`})`}
                  options={options.issuePriorities}
                  selected={c.priorities}
                  onChange={(priorities) => updateAt(i, { ...c, priorities })}
                  placeholder="Search priorities… (none selected = all priorities)"
                  disabled={disabled}
                />
              )}
              {c.module === 'jointpack' ? (
                <span className="muted">Counts as done when a joint pack has all three sides (top, side and bottom) photographed.</span>
              ) : (
                <MultiSelectPicker
                  label={`Counts as done (${c.targetStatuses.length} selected)`}
                  options={statusOptionsFor(c.module)}
                  selected={c.targetStatuses}
                  onChange={(targetStatuses) => updateAt(i, { ...c, targetStatuses })}
                  placeholder="Search statuses…"
                  disabled={disabled}
                />
              )}
            </div>
          )}
        </div>
      ))}
      <button type="button" className="btn btn-secondary" style={{ alignSelf: 'flex-start' }} disabled={disabled || moduleOptions.length === 0} onClick={addRow}>
        <Icon name="plus" size={16} />
        Add criterion
      </button>
    </div>
  )
}
