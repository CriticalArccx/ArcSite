import { useState, useEffect } from 'react'
import { useGetRtft } from '../../../lib/api'
import type { RtftRow } from '../../../lib/api'
import { hasCapability } from '../../../lib/project'
import { Notice, Seg } from '../../../arclab/ui'
import './siteLogging.css'

export type RtftPayload = {
  date: string
  equipment: string
  equipmentType: string
  ofe: boolean
  inspector: string
  opsTeamPresent: string
  cxaPresent: string
  gcPresent: string
  issuesFound: string
  correctedImmediately: string
  issueDescription: string
  enteredBIM: string
  bimIssueNumber: string
  l2Pass: string
}

type Props = {
  /** The asset/equipment this entry is logged against — a scheduled activity's row.asset when
   * run from the Activity Drawer, or whatever's picked in the standalone RTFT Tracker form. */
  equipment: string
  authUser: string | null
  selectedDate: string
  onSubmit: (payload: RtftPayload) => Promise<void>
  /** Shows a Cancel button next to Save (the RTFT Tracker's own form). */
  onCancel?: () => void
}

const YES_NO = [
  { value: 'Yes', label: 'Yes' },
  { value: 'No', label: 'No' },
]

/** A Yes/No question as the design's segmented control: big enough to tap on site, and it can
 * start unanswered (neither button on) so required questions can't be skipped by accident. */
function YesNo({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <div className="field">
      <span className="flabel">{label}</span>
      <div style={disabled ? { pointerEvents: 'none', opacity: 0.55 } : undefined}>
        <Seg<string> label={label} options={YES_NO} value={value} onChange={(v) => onChange(v === value ? '' : v)} />
      </div>
    </div>
  )
}

export default function RtftSection({ equipment, authUser, selectedDate, onSubmit, onCancel }: Props) {
  // Just to denote "this asset already has one" — doesn't block re-submitting (a legitimate
  // re-inspection after a failed one still needs a new entry), so no extra prop plumbing from
  // whichever parent (Activity Drawer or the standalone RTFT Tracker form) is fetched instead.
  const existingFn = useGetRtft()
  useEffect(() => {
    existingFn.trigger().result.catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const alreadyLogged = ((existingFn.data as RtftRow[] | undefined) ?? []).some((r) => r.equipment === equipment)

  const [equipmentType, setEquipmentType] = useState('')
  const [inspector, setInspector] = useState(authUser || '')
  const [ofe, setOfe] = useState(false)
  const [opsPresent, setOpsPresent] = useState(false)
  const [cxaPresent, setCxaPresent] = useState(false)
  const [gcPresent, setGcPresent] = useState(false)
  const [issuesFound, setIssuesFound] = useState('')
  const [corrected, setCorrected] = useState('')
  const [issueDesc, setIssueDesc] = useState('')
  const [enteredBim, setEnteredBim] = useState('')
  const [bimNumber, setBimNumber] = useState('')
  const [l2Pass, setL2Pass] = useState('')
  const [msg, setMsg] = useState<{ text: string; tone: 'muted' | 'ok' | 'err' }>({ text: '', tone: 'muted' })
  const [busy, setBusy] = useState(false)

  function resetAnswers() {
    setEquipmentType('')
    setOfe(false)
    setOpsPresent(false)
    setCxaPresent(false)
    setGcPresent(false)
    setIssuesFound('')
    setCorrected('')
    setIssueDesc('')
    setEnteredBim('')
    setBimNumber('')
    setL2Pass('')
  }

  // Reset whenever the asset being logged against changes.
  useEffect(() => {
    resetAnswers()
    setInspector(authUser || '')
    setMsg({ text: '', tone: 'muted' })
  }, [equipment, authUser])

  // No sign-in required to submit an RTFT entry yet — the inspector field is still pre-filled
  // from authUser when available, just not required. Revisit once real auth is in place.
  const disabled = busy
  const showIssueFields = issuesFound === 'Yes'
  const showBimNumber = showIssueFields && enteredBim === 'Yes'

  async function submit() {
    if (!issuesFound || !l2Pass) {
      setMsg({ text: 'Answer "Issues found?" and "L2 pass?" before saving.', tone: 'err' })
      return
    }
    const payload: RtftPayload = {
      date: selectedDate,
      equipment: equipment || '',
      equipmentType: equipmentType.trim(),
      ofe,
      inspector: inspector.trim(),
      opsTeamPresent: opsPresent ? 'Yes' : 'No',
      cxaPresent: cxaPresent ? 'Yes' : 'No',
      gcPresent: gcPresent ? 'Yes' : 'No',
      issuesFound,
      correctedImmediately: issuesFound === 'Yes' ? corrected : '',
      issueDescription: issuesFound === 'Yes' ? issueDesc.trim() : '',
      enteredBIM: issuesFound === 'Yes' ? enteredBim : '',
      bimIssueNumber: issuesFound === 'Yes' && enteredBim === 'Yes' ? bimNumber.trim() : '',
      l2Pass,
    }

    setBusy(true)
    setMsg({ text: 'Saving RTFT entry…', tone: 'muted' })
    try {
      await onSubmit(payload)
      existingFn.trigger().result.catch(() => {})
      setMsg({ text: `Saved RTFT entry for "${equipment}".`, tone: 'ok' })
      resetAnswers()
    } catch (err) {
      setMsg({ text: 'Failed to save: ' + (err instanceof Error ? err.message : String(err)), tone: 'err' })
    } finally {
      setBusy(false)
    }
  }

  if (!hasCapability('siteLogging')) {
    return <p className="muted">RTFT logging isn&apos;t available for this project yet.</p>
  }

  const idp = `rt-${(equipment || 'x').replace(/\W+/g, '-')}`
  const statusText = msg.text || (authUser ? `Signed off as ${authUser}.` : 'Not signed in — the entry saves without a sign-off.')
  const statusColor = msg.tone === 'err' ? '#d64545' : msg.tone === 'ok' ? 'var(--lp-ink)' : undefined

  return (
    <div className="stack sl-form">
      {alreadyLogged && (
        <Notice>
          &quot;{equipment}&quot; already has an RTFT entry. Saving adds another one (for a re-inspection) rather than replacing it.
        </Notice>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16 }}>
        <div className="field">
          <label htmlFor={`${idp}-eq`}>Equipment</label>
          <input id={`${idp}-eq`} className="input mono" value={equipment || ''} readOnly />
        </div>
        <div className="field">
          <label htmlFor={`${idp}-type`}>Equipment type</label>
          <input id={`${idp}-type`} className="input" placeholder="e.g. AHU, Switchgear" value={equipmentType} disabled={disabled} onChange={(e) => setEquipmentType(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={`${idp}-insp`}>Inspector</label>
          <input id={`${idp}-insp`} className="input" value={inspector} disabled={disabled} onChange={(e) => setInspector(e.target.value)} />
        </div>
      </div>

      <div className="field">
        <span className="flabel">Present</span>
        <div className="row" style={{ gap: 16 }}>
          <label className="sl-check">
            <input type="checkbox" className="chk" checked={opsPresent} disabled={disabled} onChange={(e) => setOpsPresent(e.target.checked)} /> Ops team
          </label>
          <label className="sl-check">
            <input type="checkbox" className="chk" checked={cxaPresent} disabled={disabled} onChange={(e) => setCxaPresent(e.target.checked)} /> CxA
          </label>
          <label className="sl-check">
            <input type="checkbox" className="chk" checked={gcPresent} disabled={disabled} onChange={(e) => setGcPresent(e.target.checked)} /> GC
          </label>
        </div>
      </div>
      <label className="sl-check">
        <input type="checkbox" className="chk" checked={ofe} disabled={disabled} onChange={(e) => setOfe(e.target.checked)} /> Owner-furnished equipment (OFE)
      </label>

      <YesNo label="Issues found?" value={issuesFound} onChange={setIssuesFound} disabled={disabled} />
      {showIssueFields && (
        <>
          <div className="field">
            <label htmlFor={`${idp}-iss`}>Issues</label>
            <textarea id={`${idp}-iss`} className="input" style={{ minHeight: 64 }} placeholder="What was found" value={issueDesc} disabled={disabled} onChange={(e) => setIssueDesc(e.target.value)} />
          </div>
          <div className="row" style={{ gap: 24, alignItems: 'flex-start' }}>
            <YesNo label="Corrected immediately?" value={corrected} onChange={setCorrected} disabled={disabled} />
            <YesNo label="Entered into BIM?" value={enteredBim} onChange={setEnteredBim} disabled={disabled} />
            {showBimNumber && (
              <div className="field" style={{ minWidth: 180 }}>
                <label htmlFor={`${idp}-bim`}>BIM issue #</label>
                <input id={`${idp}-bim`} className="input mono" value={bimNumber} disabled={disabled} onChange={(e) => setBimNumber(e.target.value)} />
              </div>
            )}
          </div>
        </>
      )}
      <YesNo label="L2 pass?" value={l2Pass} onChange={setL2Pass} disabled={disabled} />

      <div className="row">
        <button type="button" className="btn btn-primary" disabled={disabled} onClick={submit}>
          {busy ? 'Saving…' : 'Save RTFT'}
        </button>
        {onCancel && (
          <button type="button" className="btn btn-outline" disabled={disabled} onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
      <span className="muted" role={msg.tone === 'err' ? 'alert' : 'status'} style={{ color: statusColor }}>
        {statusText}
      </span>
    </div>
  )
}
