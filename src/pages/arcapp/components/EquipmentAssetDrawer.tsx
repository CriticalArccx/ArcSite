import { useEffect } from 'react'
import type { ReactNode } from 'react'
import type { EquipmentTrackerConfig } from '../../../lib/api'
import { Card, Icon, StatusBadge } from '../../../arclab/ui'
import { currentPhase, itemBadgeStatus, phaseBadgeStatus, phaseCount, type CardItem, type EqAsset } from '../lib/equipmentTracker'
import { phaseTitle } from './EquipmentStatusBoard'

function ItemRef({ item }: { item: CardItem }) {
  if (!item.link) return <span className="mono">{item.id}</span>
  return (
    <a className="link-btn mono" href={item.link} target="_blank" rel="noreferrer" title="Open in CxAlloy">
      {item.id}
    </a>
  )
}

function Section({ label, count, alert, children }: { label: string; count?: number; alert?: boolean; children: ReactNode }) {
  return (
    <section className="stack-s" aria-label={label} style={{ paddingTop: 12, borderTop: '1px solid var(--neutrals-lightmode-light-mode-Subtle)' }}>
      <div className="between">
        <h3 className="h3">{label}</h3>
        {count != null && <span className={alert ? 'cnt-chip alert' : 'cnt-chip'}>{count}</span>}
      </div>
      {children}
    </section>
  )
}

/** Right-side details panel for the selected asset (the design's `aside.drawer`). No backdrop, so
 * another asset can be picked while it is open. */
export default function EquipmentAssetDrawer({ asset, config, onClose }: { asset: EqAsset; config: EquipmentTrackerConfig; onClose: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  }, [onClose])

  const { card } = asset
  const cp = currentPhase(card)
  const open = card.phases.flatMap((p) => p.openSupport.map((it) => ({ it, level: p.level })))
  const issues = [...card.openGatingIssues.map((it) => ({ it, gating: true })), ...card.openNonGatingIssues.map((it) => ({ it, gating: false }))]
  const gates = card.phases.flatMap((p) => p.gates.map((it) => ({ it, level: p.level })))

  return (
    <aside
      aria-label="Asset details"
      className="drawer"
      style={{ position: 'fixed', top: 80, right: 16, bottom: 16, width: 420, maxWidth: 'calc(100% - 96px)', zIndex: 30, overflowY: 'auto', borderRadius: 12 }}
    >
      <Card style={{ display: 'block', minHeight: '100%' }}>
        <div className="stack">
          <div className="between" style={{ margin: '-8px -8px 0 0' }}>
            <span className="lbl">Asset</span>
            <button type="button" className="icon-btn" aria-label="Close details" onClick={onClose}>
              <Icon name="close" size={18} />
            </button>
          </div>
          <div className="detail-band" style={{ display: 'flex', flexDirection: 'column', gap: 4, margin: '0 -20px', padding: '16px 20px' }}>
            <span className="mono" style={{ color: 'var(--lp-ink)' }}>
              {card.area || 'No area'}
            </span>
            <h2 style={{ margin: 0, fontSize: 20, lineHeight: 1.5, fontWeight: 600, overflowWrap: 'anywhere' }}>{card.asset || '(no tag)'}</h2>
            <div className="row" style={{ paddingTop: 4 }}>
              {card.group === 'Complete' ? (
                <StatusBadge status="success" label="All phases complete" />
              ) : cp ? (
                <StatusBadge status={phaseBadgeStatus(cp)} label={`${phaseTitle(cp.level, config)} · ${cp.status}`} />
              ) : null}
            </div>
          </div>

          <dl style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, card.phases.length)}, minmax(0, 1fr))`, gap: '12px 16px', margin: 0 }}>
            {card.phases.map((p) => (
              <div key={p.level} style={{ minWidth: 0 }}>
                <dt className="lbl">{p.level}</dt>
                <dd style={{ margin: '4px 0 0', display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                  <StatusBadge status={phaseBadgeStatus(p)} label={p.status} size="compact" />
                  <span className="mono" title={p.level === 'L4' ? 'Tests done / total' : 'Checklists done / total'}>
                    {phaseCount(p).text}
                  </span>
                </dd>
              </div>
            ))}
          </dl>

          <Section label="Gate checklists">
            {gates.length === 0 && <span className="muted">No gate checklists.</span>}
            {gates.map(({ it, level }, i) => (
              <div key={level + it.id + i} className="between" style={{ padding: '6px 0', flexWrap: 'nowrap' }}>
                <ItemRef item={it} />
                <span className="muted" style={{ flex: 1 }}>
                  {level} gate
                </span>
                <StatusBadge status={itemBadgeStatus(level, it.status, config)} label={it.status || 'Unknown'} size="compact" />
              </div>
            ))}
          </Section>

          <Section label="Open checklists and tests" count={open.length}>
            {open.length === 0 && <span className="muted">None open.</span>}
            {open.map(({ it, level }, i) => (
              <div key={level + it.id + i} className="between" style={{ padding: '6px 0', flexWrap: 'nowrap' }}>
                <ItemRef item={it} />
                <span className="muted" style={{ flex: 1 }}>
                  {level} {level === 'L4' ? 'test' : 'checklist'}
                  {it.status ? ` · ${it.status}` : ''}
                </span>
              </div>
            ))}
          </Section>

          <Section label="Open issues" count={issues.length} alert={card.openGatingIssues.length > 0}>
            {issues.length === 0 && <span className="muted">No open issues.</span>}
            {issues.map(({ it, gating }, i) => (
              <div key={it.id + i} className="stack-s" style={{ gap: 2, padding: '6px 0' }}>
                <div className="row">
                  <ItemRef item={it} />
                  <span className={gating ? 'cnt-chip alert' : 'cnt-chip'}>{gating ? 'Gating' : 'Non-gating'}</span>
                </div>
                {it.status && <span style={{ fontSize: 13 }}>{it.status}</span>}
              </div>
            ))}
          </Section>

          {card.link && (
            <a className="btn btn-secondary" href={card.link} target="_blank" rel="noreferrer" style={{ alignSelf: 'flex-start' }}>
              Open asset in CxAlloy
            </a>
          )}
        </div>
      </Card>
    </aside>
  )
}
