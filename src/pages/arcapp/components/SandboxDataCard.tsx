import { useState } from 'react'
import { supabase } from '../../../lib/supabaseClient'
import { CURRENT_PROJECT } from '../../../lib/project'
import { Card, Notice } from '../../../arclab/ui'
import { localIsoDate } from '../utils'

/** The project whose data is sample data, answered by the sandbox-script Edge Function (ARC-777). */
export const SANDBOX_PROJECT = 'SANDBOX'

/**
 * Settings → Modules, SANDBOX only: put the sample data back. Rewrites the schedule (dated from
 * today), seals, RTFT, To-Do, teams, workflows, submittals, lessons, deliverables, equipment
 * tracker, and the stand-in Apps Script's checklists, issues, attributes, joint packs and NETA.
 * Settings and Pre-Arc are left alone.
 */
export default function SandboxDataCard({ isAdmin }: { isAdmin: boolean }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (CURRENT_PROJECT !== SANDBOX_PROJECT) return null

  async function reset() {
    if (!window.confirm('Reset SANDBOX’s sample data for everyone using it? Changes made in SANDBOX since the last reset are replaced. Settings and Pre-Arc are kept.')) return
    setBusy(true)
    setError('')
    const { data, error: err } = await supabase.functions.invoke('sandbox-script', { body: { action: 'reset', today: localIsoDate() } })
    let message = err?.message ?? ''
    const ctxRes = (err as { context?: Response } | null)?.context
    if (ctxRes && typeof ctxRes.json === 'function') message = ((await ctxRes.json().catch(() => null)) as { error?: string } | null)?.error || message
    const problems = (data as { problems?: string[] } | null)?.problems ?? []
    if (message || problems.length) {
      setError(message || `Reset finished with problems:\n${problems.join('\n')}`)
      setBusy(false)
      return
    }
    window.location.reload()
  }

  return (
    <Card style={{ display: 'block' }}>
      <div className="stack-s" style={{ padding: 4 }}>
        <h2 className="h2">Sample data</h2>
        <span className="muted">
          SANDBOX runs on sample data. Its tables are real and shared by everyone on the project; checklists, issues, attributes, joint packs and NETA come from the sandbox-script function standing in
          for an Apps Script. Reset puts the original sample data back, with the schedule dated from today.
        </span>
        {error && <Notice warn>{error}</Notice>}
        <div>
          <button type="button" className="btn btn-outline" disabled={!isAdmin || busy} onClick={() => void reset()} title={isAdmin ? undefined : 'Admins only'}>
            {busy ? 'Resetting…' : 'Reset sample data'}
          </button>
        </div>
      </div>
    </Card>
  )
}
