import type { Milestone } from '../types'
import { statusColor } from '../utils'
import { MILESTONE_BADGE, niceStatusLabel } from '../milestones'
import { Card, Icon, StatusBadge } from '../../../arclab/ui'

/**
 * The design's progress ring (`.ring-wrap`), drawn in the deliverable's status colour (set per
 * status on the Deliverables screen's settings).
 */
export function MilestoneRing({ pct, color, size = 64, stroke = 7 }: { pct: number; color?: string; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const p = Math.max(0, Math.min(100, pct))
  const mid = size / 2
  return (
    <span className="ring-wrap" style={{ width: size, height: size, flex: 'none' }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={mid} cy={mid} r={r} fill="none" className="ring-track" strokeWidth={stroke} />
        <circle
          cx={mid}
          cy={mid}
          r={r}
          fill="none"
          className="ring-val"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${((c * p) / 100).toFixed(1)} ${c.toFixed(1)}`}
          transform={`rotate(-90 ${mid} ${mid})`}
          style={color ? { stroke: color } : undefined}
        />
      </svg>
      <span>{Math.round(p)}%</span>
    </span>
  )
}

/** Kept for older callers: the ring for a deliverable's pct and status. */
export function MilestoneArc({ pct, status, color }: { pct: number; status: Milestone['status']; color?: string }) {
  return <MilestoneRing pct={pct} color={color ?? statusColor(status)} size={56} stroke={6} />
}

export function MilestoneList({ milestones }: { milestones: Milestone[] }) {
  if (!milestones.length) return <span className="muted">No deliverables yet.</span>
  return (
    <div className="stack-s">
      {milestones.map((m) => (
        <div key={m.name} className="row" style={{ flexWrap: 'nowrap', gap: 14 }}>
          <MilestoneRing pct={m.pct} color={m.color} size={52} stroke={6} />
          <span className="stack-s" style={{ gap: 2, flex: 1, minWidth: 0 }}>
            <b style={{ fontWeight: 600, fontSize: 14, overflowWrap: 'anywhere' }}>{m.name}</b>
            <span className="muted">{m.due}</span>
          </span>
          <StatusBadge status={MILESTONE_BADGE[m.status]} label={niceStatusLabel(m.label)} size="compact" />
        </div>
      ))}
    </div>
  )
}

export default function MilestonesPanel({ milestones, onExpand }: { milestones: Milestone[]; onExpand: () => void }) {
  return (
    <Card>
      <div className="stack" style={{ padding: 4 }}>
        <div className="between">
          <div className="row">
            <h2 className="h2">Deliverables</h2>
            <span className="cnt-chip">{milestones.length} tracked</span>
          </div>
          <button type="button" className="icon-btn" title="Open Deliverables" onClick={onExpand} aria-label="Open Deliverables">
            <Icon name="external" size={18} />
          </button>
        </div>
        <MilestoneList milestones={milestones} />
      </div>
    </Card>
  )
}
