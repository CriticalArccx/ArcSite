import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { ModuleDef } from './modules'
import { deleteTraining, embedUrlFor, getTrainings, saveTraining } from '../lib/trainingsApi'
import type { Training } from '../lib/trainingsApi'

const HelpMark = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M6.2 6.1a1.9 1.9 0 0 1 3.7.6c0 1.3-1.9 1.6-1.9 2.9M8 11.4v.01" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" />
  </svg>
)

const DOCK_KEY = 'arcsite-help-dock'
const WIDTH_KEY = 'arcsite-help-width'

type Draft = { id?: string; title: string; url: string; steps: string; allProjects: boolean }

/**
 * The round "?" button in the corner of every screen. Opens the current module's Help & Training
 * panel: what the module does, what it tracks, and its step-by-step guides. The panel can be
 * docked to the side (and resized) so people can follow a guide while they use ArcSite. Admins
 * add, edit and remove guides right here.
 */
export default function HelpWidget({ module, isAdmin }: { module: ModuleDef; isAdmin: boolean }) {
  const [open, setOpen] = useState(false)
  const [docked, setDocked] = useState(() => {
    try {
      return window.localStorage.getItem(DOCK_KEY) === '1'
    } catch {
      return false
    }
  })
  const [width, setWidth] = useState(() => {
    try {
      return Number(window.localStorage.getItem(WIDTH_KEY)) || 460
    } catch {
      return 460
    }
  })
  const [guides, setGuides] = useState<Training[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [guideIdx, setGuideIdx] = useState<number | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const w = Math.max(360, Math.min(760, width))

  // Moving to another module closes any open guide and reloads that module's guides.
  useEffect(() => {
    setGuideIdx(null)
    setDraft(null)
    setGuides(null)
  }, [module.id])

  useEffect(() => {
    if (!open || guides) return
    let live = true
    getTrainings(module.id)
      .then((g) => live && (setGuides(g), setLoadError('')))
      .catch((e: unknown) => live && (setGuides([]), setLoadError(e instanceof Error ? e.message : String(e))))
    return () => {
      live = false
    }
  }, [open, guides, module.id])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  function toggleDock() {
    const next = !docked
    setDocked(next)
    try {
      window.localStorage.setItem(DOCK_KEY, next ? '1' : '0')
    } catch {
      // not persisted
    }
  }

  function startResize(e: React.MouseEvent) {
    e.preventDefault()
    const mv = (ev: MouseEvent) => setWidth(Math.round(window.innerWidth - ev.clientX))
    const up = () => {
      window.removeEventListener('mousemove', mv)
      window.removeEventListener('mouseup', up)
      setWidth((cur) => {
        try {
          window.localStorage.setItem(WIDTH_KEY, String(cur))
        } catch {
          // not persisted
        }
        return cur
      })
    }
    window.addEventListener('mousemove', mv)
    window.addEventListener('mouseup', up)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!draft) return
    setSaving(true)
    setSaveError('')
    try {
      await saveTraining({
        id: draft.id,
        module: module.id,
        title: draft.title,
        url: draft.url,
        steps: draft.steps ? Number(draft.steps) : null,
        allProjects: draft.allProjects,
      })
      setDraft(null)
      setGuides(null)
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  async function remove(g: Training) {
    if (!window.confirm(`Remove the guide "${g.title}"?`)) return
    try {
      await deleteTraining(g.id)
      setGuideIdx(null)
      setGuides(null)
    } catch (err) {
      window.alert(err instanceof Error ? err.message : String(err))
    }
  }

  const H = module.help
  const gd = guideIdx != null && guides ? guides[guideIdx] : null
  const embed = gd ? embedUrlFor(gd.url) : null

  return (
    <>
      <div className="hw-wrap">
        <button type="button" className="hw-btn" aria-label="Help and training" onClick={() => setOpen(true)}>
          <HelpMark />
        </button>
        <span className="hw-tip">Help</span>
      </div>
      {open && (
        <>
          <div className={docked ? 'hw-back-clear' : 'hw-back-dim'} onClick={() => setOpen(false)} />
          <section className={'hw-panel ' + (docked ? 'hw-dock' : 'hw-modal')} style={docked ? { width: w } : undefined} role="dialog" aria-label={`${H.name} Help & Training`}>
            {docked && <div className="hw-resize" title="Drag to resize" onMouseDown={startResize} />}
            <header className="hw-head">
              <span className="hw-mark">
                <HelpMark size={16} />
              </span>
              <h2>{H.name} Help &amp; Training</h2>
              <button
                type="button"
                className="hw-ghost"
                title={docked ? 'Return to the centred window' : 'Dock to the side so you can use ArcSite while following along'}
                onClick={toggleDock}
              >
                {docked ? 'Undock' : 'Dock'}
              </button>
              <button type="button" className="hw-x" aria-label="Close help" onClick={() => setOpen(false)}>
                ×
              </button>
            </header>
            <div className="hw-body">
              {!gd && (
                <>
                  <p className="hw-desc">{H.desc}</p>
                  <div className="hw-chips">
                    {H.chips.map((c) => (
                      <span key={c} className="hw-chip">
                        {c}
                      </span>
                    ))}
                  </div>
                  <div className="hw-lab">Tracked per {H.per}</div>
                  <div className="hw-chips">
                    {H.perChips.map((c) => (
                      <span key={c} className="hw-chip soft">
                        {c}
                      </span>
                    ))}
                  </div>
                  <div className="hw-lab" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span>Trainings</span>
                    {isAdmin && !draft && (
                      <button type="button" className="hw-back" style={{ margin: 0, textTransform: 'none', letterSpacing: 0 }} onClick={() => setDraft({ title: '', url: '', steps: '', allProjects: true })}>
                        + Add guide
                      </button>
                    )}
                  </div>
                  {draft && (
                    <form className="stack-s" onSubmit={submit} style={{ marginBottom: 14, padding: 12, border: '1px solid var(--neutrals-lightmode-light-mode-Border)', borderRadius: 8 }}>
                      <div className="field">
                        <label htmlFor="hw-title">Guide title</label>
                        <input id="hw-title" className="input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} required />
                      </div>
                      <div className="field">
                        <label htmlFor="hw-url">ScribeHow link</label>
                        <input
                          id="hw-url"
                          className="input"
                          type="url"
                          placeholder="https://scribehow.com/shared/…"
                          value={draft.url}
                          onChange={(e) => setDraft({ ...draft, url: e.target.value })}
                          required
                        />
                      </div>
                      <div className="row" style={{ alignItems: 'flex-end' }}>
                        <div className="field" style={{ width: 120 }}>
                          <label htmlFor="hw-steps">Steps</label>
                          <input id="hw-steps" className="input" type="number" min={1} value={draft.steps} onChange={(e) => setDraft({ ...draft, steps: e.target.value })} />
                        </div>
                        <label className="row" style={{ minHeight: 40, fontSize: 14 }}>
                          <input type="checkbox" className="chk" checked={draft.allProjects} onChange={(e) => setDraft({ ...draft, allProjects: e.target.checked })} />
                          Show on every project
                        </label>
                      </div>
                      {saveError && <div className="ba-err">{saveError}</div>}
                      <div className="row">
                        <button type="submit" className="btn btn-primary" disabled={saving}>
                          {saving ? 'Saving…' : 'Save guide'}
                        </button>
                        <button type="button" className="btn btn-outline" onClick={() => (setDraft(null), setSaveError(''))}>
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                  {guides === null && <div className="hw-empty">Loading trainings…</div>}
                  {guides !== null && loadError && <div className="hw-empty">Couldn&apos;t load trainings: {loadError}</div>}
                  {guides !== null && !loadError && guides.length === 0 && (
                    <div className="hw-empty">No trainings recorded for this module yet. {isAdmin ? 'Add one with “+ Add guide”.' : 'Ask your project admin to add one.'}</div>
                  )}
                  {guides?.map((g, i) => (
                    <button key={g.id} type="button" className="hw-guide" onClick={() => setGuideIdx(i)}>
                      <span className="hw-play">
                        <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true">
                          <path d="M5 3.5v9l7-4.5z" fill="currentColor" />
                        </svg>
                      </span>
                      <span className="hw-gt">
                        {g.title}
                        <small>ScribeHow guide{g.steps ? ` · ${g.steps} steps` : ''}</small>
                      </span>
                      <span className="hw-arrow">›</span>
                    </button>
                  ))}
                </>
              )}
              {gd && (
                <>
                  <button type="button" className="hw-back" onClick={() => setGuideIdx(null)}>
                    ← Back to overview
                  </button>
                  <div className="hw-gtitle">{gd.title}</div>
                  {embed ? (
                    <iframe
                      title={gd.title}
                      src={embed}
                      style={{ width: '100%', height: 'min(60vh, 560px)', border: '1px solid var(--neutrals-lightmode-light-mode-Border)', borderRadius: 10, background: '#fff' }}
                      allow="fullscreen"
                    />
                  ) : (
                    <div className="hw-frame">
                      <strong>Step-by-step guide{gd.steps ? ` · ${gd.steps} steps` : ''}</strong>
                      <span>This guide opens in a new tab.</span>
                      <a className="btn btn-primary" href={gd.url} target="_blank" rel="noreferrer noopener">
                        Open guide
                      </a>
                    </div>
                  )}
                  <div className="row" style={{ marginTop: 10 }}>
                    <a className="link-btn" href={gd.url} target="_blank" rel="noreferrer noopener">
                      Open in a new tab
                    </a>
                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => {
                            setDraft({ id: gd.id, title: gd.title, url: gd.url, steps: gd.steps ? String(gd.steps) : '', allProjects: gd.allProjects })
                            setGuideIdx(null)
                          }}
                        >
                          Edit
                        </button>
                        <button type="button" className="link-btn" style={{ color: '#d64545' }} onClick={() => void remove(gd)}>
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                  <p className="hw-note">Tip: dock this panel to the side so you can follow along while you use ArcSite.</p>
                </>
              )}
            </div>
          </section>
        </>
      )}
    </>
  )
}
