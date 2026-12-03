import { useCallback, useEffect, useMemo, useState } from 'react'
import { useOutletContext, useSearchParams } from 'react-router-dom'
import ModuleBand from '../../../arclab/ModuleBand'
import { EmptyState, Notice, Tabs } from '../../../arclab/ui'
import { useGetAuthorizedUsersDirectory } from '../../../lib/api'
import type { ShellContext } from '../ShellContext'
import AutomationsView from '../prearc/AutomationsView'
import ChecklistView from '../prearc/ChecklistView'
import DashboardView from '../prearc/DashboardView'
import FlowView from '../prearc/FlowView'
import ProofSettingsView from '../prearc/ProofSettingsView'
import RolesView from '../prearc/RolesView'
import type { FlowView as FlowViewKind, PreArcProps, PreArcTab, PreArcUi } from '../prearc/shared'
import { usePreArc } from '../prearc/usePreArc'
import '../prearc/prearc-extra.css'

const TABS: Array<{ value: PreArcTab; label: string }> = [
  { value: 'flow', label: 'Task flow' },
  { value: 'chk', label: 'PIM checklist' },
  { value: 'dash', label: 'Dashboard' },
  { value: 'roles', label: 'Roles' },
  { value: 'auto', label: 'Automations' },
  { value: 'proof', label: 'Proof settings' },
]
const isTab = (v: string | null): v is PreArcTab => !!v && TABS.some((t) => t.value === v)

/**
 * Pre-Arc: the PIM checklist and the pre-arc tasks it opens up, scheduled back from SR-0.
 * Data lives in Supabase (supabase/prearc.sql) and is shared by everyone on the project; the
 * rules are in ../prearc/core.ts. Deep links: /prearc?tab=flow&task=<task name>.
 */
export default function PreArcPage() {
  const ctx = useOutletContext<ShellContext>()
  const dir = useGetAuthorizedUsersDirectory()
  useEffect(() => {
    dir.trigger().result.catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const directory = useMemo(() => dir.data ?? [], [dir.data])
  const email = (ctx.currentUserEmail || '').toLowerCase()
  const meEntry = directory.find((p) => p.email.toLowerCase() === email)
  const me = { name: meEntry?.name || ctx.currentUserEmail || '', email }

  const store = usePreArc(me.name)
  const m = store.model

  const [params, setParams] = useSearchParams()
  const [tab, setTabState] = useState<PreArcTab>(isTab(params.get('tab')) ? (params.get('tab') as PreArcTab) : 'flow')
  const [fv, setFvState] = useState<FlowViewKind>('list')
  const [sel, setSelState] = useState<string | null>(params.get('task'))
  const [owner, setOwner] = useState('')
  const [showNa, setShowNa] = useState(false)
  const [proofAsk, setProofAsk] = useState<string | null>(null)

  // Keep ?tab= and ?task= in the URL so a task can be linked to (e.g. from the To-Do board).
  useEffect(() => {
    const next = new URLSearchParams(params)
    next.set('tab', tab)
    if (sel) next.set('task', sel)
    else next.delete('task')
    if (next.toString() !== params.toString()) setParams(next, { replace: true })
  }, [tab, sel, params, setParams])

  const setTab = useCallback((t: PreArcTab) => setTabState(t), [])
  const setFv = useCallback((v: FlowViewKind) => {
    setFvState(v)
    setTabState('flow')
  }, [])
  const setSel = useCallback((id: string | null) => {
    setSelState(id)
    setProofAsk(null)
  }, [])

  const ui: PreArcUi = useMemo(() => {
    const selId = sel && m.byId[sel] ? sel : null
    const up = new Set<string>()
    const dn = new Set<string>()
    if (selId) {
      const walkU = (id: string) => (m.byId[id]?.blk || []).forEach((b) => { if (!up.has(b)) { up.add(b); walkU(b) } })
      const walkD = (id: string) => (m.kids[id] || []).forEach((k) => { if (!dn.has(k)) { dn.add(k); walkD(k) } })
      walkU(selId)
      walkD(selId)
    }
    return {
      tab, setTab, fv, setFv,
      sel: selId, setSel,
      pick: (id: string) => setSel(selId === id ? null : id),
      openTask: (id: string) => {
        setTabState('flow')
        setFvState('list')
        setSel(id)
      },
      owner, setOwner, showNa, setShowNa,
      proofAsk, setProofAsk,
      setStatus: (id: string, v: 'todo' | 'doing' | 'done') => {
        const d = m.byId[id]
        if (v === 'done' && d && m.needsProof(d) && !m.hasProof(id)) {
          setSelState(id)
          setProofAsk(id)
          return
        }
        setProofAsk(null)
        store.patchTask(id, { status: v === 'todo' ? null : v })
      },
      up, dn,
    }
  }, [tab, setTab, fv, setFv, sel, setSel, owner, showNa, proofAsk, m, store])

  const props: PreArcProps = { store, m, ui, me, directory }
  const answeredLbl = m.answered + ' of ' + m.chkTotal + ' PIM items answered'

  return (
    <>
      <ModuleBand
        id="prearc"
        actions={
          <>
            <span className="cnt-chip">{answeredLbl}</span>
            <span className="cnt-chip">{m.doneN + ' of ' + m.needN + ' tasks done'}</span>
            <span className="cnt-chip">{'PIM by SR-' + m.wk(m.pimBy)}</span>
          </>
        }
      />
      {!ctx.showPreArc && <Notice>Pre-Arc is hidden from the navigation for this project (Settings → Sidebar tabs). It still works here.</Notice>}
      {store.setupMissing ? (
        <Notice warn>
          Pre-Arc isn’t set up in the database yet. An admin needs to run <span className="mono">supabase/prearc.sql</span> in the Supabase SQL editor; until then nothing can be saved.
        </Notice>
      ) : null}
      {store.error && (
        <Notice warn>
          <div className="between" style={{ gap: 8 }}>
            <span>Couldn’t save or load Pre-Arc data: {store.error}</span>
            <button type="button" className="mini-btn" onClick={store.clearError}>
              Dismiss
            </button>
          </div>
        </Notice>
      )}
      {store.flash && (
        <Notice warn={!store.flash.ok}>
          <div className="between" style={{ gap: 8 }}>
            <span>{store.flash.text}</span>
            <button type="button" className="mini-btn" onClick={store.clearFlash}>
              Dismiss
            </button>
          </div>
        </Notice>
      )}
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Pre-Arc views" />
      {store.loading ? (
        <div className="surface">
          <EmptyState>Loading Pre-Arc…</EmptyState>
        </div>
      ) : (
        <>
          {tab === 'flow' && <FlowView {...props} />}
          {tab === 'chk' && <ChecklistView {...props} />}
          {tab === 'dash' && <DashboardView {...props} />}
          {tab === 'roles' && <RolesView {...props} />}
          {tab === 'auto' && <AutomationsView {...props} />}
          {tab === 'proof' && <ProofSettingsView {...props} />}
        </>
      )}
    </>
  )
}
