import { useEffect, useMemo, useState } from 'react'
import type { EquipmentTrackerConfig } from '../../../lib/api'
import { StatusBadge } from '../../../arclab/ui'
import { currentPhase, phaseBadgeStatus, phaseCount, type BoardGroup, type EqAsset, type PhaseLevel } from '../lib/equipmentTracker'

/** Cards drawn per column (or per grid) before a "Show more" button. A big site has well over a
 * thousand assets, and most of them pile into one column. */
const PAGE_SIZE = 60

type Props = {
  assets: EqAsset[]
  levels: PhaseLevel[]
  config: EquipmentTrackerConfig
  selectedId: string | null
  onSelect: (id: string) => void
}

export function phaseTitle(level: BoardGroup, config: EquipmentTrackerConfig): string {
  if (level === 'Complete') return 'Complete'
  const h = config.customHeaders
  return (level === 'L2' ? h.l2Phase : level === 'L3' ? h.l3Phase : h.l4Phase) || level
}

function issueText(a: EqAsset): string {
  const g = a.card.openGatingIssues.length
  const n = a.card.openNonGatingIssues.length
  return `${g} gating · ${n} non-gating issue${n === 1 ? '' : 's'}`
}

function useShown(dep: unknown) {
  const [shown, setShown] = useState(PAGE_SIZE)
  // A new filter or search starts back at the first page.
  useEffect(() => setShown(PAGE_SIZE), [dep])
  return [shown, () => setShown((n) => n + PAGE_SIZE)] as const
}

function MoreButton({ total, shown, onMore }: { total: number; shown: number; onMore: () => void }) {
  if (total <= shown) return null
  return (
    <button type="button" className="btn btn-outline" style={{ width: '100%' }} onClick={onMore}>
      Show {Math.min(PAGE_SIZE, total - shown)} more of {total - shown}
    </button>
  )
}

/**
 * ARC-324 / ArcLab "Board" view: one card per asset, in columns by the commissioning phase the
 * asset is in now (L2, L3, L4, Complete). Grouping comes from buildAssetCards in
 * lib/equipmentTracker.ts; the panel applies filters and search before passing assets in.
 * Picking a card opens the asset's details panel.
 */
export default function EquipmentStatusBoard({ assets, levels, config, selectedId, onSelect }: Props) {
  const groups: BoardGroup[] = [...levels, 'Complete']
  const byGroup = useMemo(() => {
    const map = new Map<BoardGroup, EqAsset[]>(groups.map((g) => [g, []]))
    for (const a of assets) map.get(a.card.group)?.push(a)
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assets, levels.join(',')])

  return (
    <div className="ecols" style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
      {groups.map((g) => (
        <BoardColumn key={g} title={phaseTitle(g, config)} assets={byGroup.get(g) ?? []} selectedId={selectedId} onSelect={onSelect} />
      ))}
    </div>
  )
}

function BoardColumn({ title, assets, selectedId, onSelect }: { title: string; assets: EqAsset[]; selectedId: string | null; onSelect: (id: string) => void }) {
  const [shown, more] = useShown(assets)
  return (
    <section className="ecol" aria-label={`${title}: ${assets.length} assets`}>
      <div className="kcol-h" style={{ padding: '0 4px' }}>
        <span>{title}</span>
        <span className="cnt-chip">{assets.length}</span>
      </div>
      {assets.length === 0 && <span className="muted" style={{ padding: '0 4px' }}>No assets.</span>}
      {assets.slice(0, shown).map((a) => {
        const on = a.id === selectedId
        const hasIss = a.card.openGatingIssues.length + a.card.openNonGatingIssues.length > 0
        return (
          <button
            key={a.id}
            type="button"
            className={'ecard ecard-btn' + (on ? ' sel' : '')}
            onClick={() => onSelect(a.id)}
            aria-pressed={on}
            aria-label={`${a.card.asset || 'Asset'} details`}
          >
            <div className="between">
              <b className="mono">{a.card.asset || '(no tag)'}</b>
              <span className="muted">{a.card.area}</span>
            </div>
            {a.card.phases.map((p) => (
              <div className="lv" key={p.level}>
                <b>{p.level}</b>
                <StatusBadge status={phaseBadgeStatus(p)} label={p.status} size="compact" />
                <span className="mono" title={p.level === 'L4' ? 'Tests done / total' : 'Checklists done / total'}>
                  {phaseCount(p).text}
                </span>
              </div>
            ))}
            {hasIss && <span className="open-flag">{issueText(a)}</span>}
          </button>
        )
      })}
      <MoreButton total={assets.length} shown={shown} onMore={more} />
    </section>
  )
}

/** ArcLab "Cards" view: a flat grid of asset cards showing the current phase. */
export function EquipmentCardGrid({ assets, selectedId, onSelect }: Omit<Props, 'levels' | 'config'>) {
  const [shown, more] = useShown(assets)
  if (!assets.length) return <div className="surface muted">No assets match the current filters.</div>
  return (
    <div className="stack">
      <div className="as-grid4">
        {assets.slice(0, shown).map((a) => {
          const on = a.id === selectedId
          const cp = currentPhase(a.card)
          const hasIss = a.card.openGatingIssues.length + a.card.openNonGatingIssues.length > 0
          return (
            <button key={a.id} type="button" className={'gcard' + (on ? ' sel' : '')} onClick={() => onSelect(a.id)} aria-pressed={on}>
              <span className="between" style={{ width: '100%' }}>
                <span className="tag">{a.card.asset || '(no tag)'}</span>
                {cp && <StatusBadge status={phaseBadgeStatus(cp)} label={`${cp.level} · ${cp.status}`} size="compact" />}
              </span>
              <b className="gc-t">{a.card.area || 'No area'}</b>
              <span className="muted">{a.card.phases.map((p) => `${p.level} ${phaseCount(p).text}`).join(' · ')}</span>
              {hasIss && <span className="muted gc-m">{issueText(a)}</span>}
            </button>
          )
        })}
      </div>
      <MoreButton total={assets.length} shown={shown} onMore={more} />
    </div>
  )
}
