import { useEffect, useState } from 'react'
import { STD_AUTOS, SVC_CLS, fmtDay, fmtStamp } from './core'
import TaskDetails from './TaskDetails'
import { St } from './shared'
import type { PreArcProps } from './shared'

const OUTCOME: Record<string, [string, string]> = { sent: ['done', 'Done'], manual: ['doing', 'Needs a manual step'], failed: ['na late', 'Failed'], skipped: ['wait', 'Skipped'] }

/** "Automations" tab: the Google Workspace automations per task, the always-on ones, the
 * Drive settings they use, and the run log. */
export default function AutomationsView(props: PreArcProps) {
  const { store, m, ui } = props
  const rows = m.allTasks.filter((d) => m.needed(d.id) && m.autoOf(d)).sort((a, b) => m.dueKey(a) - m.dueKey(b))
  const readyN = m.allTasks.filter(m.autoReady).length
  const svcs = (['Chat', 'Gmail', 'Calendar', 'Drive', 'Sheets'] as const).map((v) => ({ v, n: rows.filter((d) => m.autoOf(d)?.svc === v).length })).filter((x) => x.n)
  const log = m.state.runs.slice().reverse().slice(0, 25)
  const kick = m.state.kick ? fmtDay(new Date(m.state.kick + 'T12:00:00')) : 'date not set'
  const sr0 = m.base ? fmtDay(m.base) : 'date not set'

  return (
    <>
      <section className="surface stack" aria-labelledby="pa-au-h">
        <div className="between" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div className="stack-s">
            <h2 id="pa-au-h" className="h2">
              Google Workspace automations
            </h2>
            <span className="muted">Pre-Arc tasks that Google Chat, Gmail, Calendar and Drive can do or set up for you. Each runs when its task is ready; turn any off on the task.</span>
          </div>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {svcs.map((x) => (
              <span key={x.v} className={'pa-svc ' + SVC_CLS[x.v]}>
                {x.v} · {x.n}
              </span>
            ))}
            <button type="button" className="btn btn-primary" disabled={!readyN || !!store.busy} onClick={() => void store.runAutomation({ action: 'ready' }, 'ready')}>
              {store.busy === 'ready' ? 'Running…' : 'Run ready automations (' + readyN + ')'}
            </button>
          </div>
        </div>
      </section>

      <div className="pa-split">
        <section className="surface stack" aria-labelledby="pa-au-t">
          <h2 id="pa-au-t" className="h2">
            Task automations
          </h2>
          {!rows.length && <span className="muted">No task with an automation is in the flow yet.</span>}
          {rows.map((d) => {
            const a = m.autoOf(d)
            if (!a) return null
            const sc = m.status(d.id)[0]
            const st: [string, string] = a.off
              ? ['na', 'Off']
              : a.ran
                ? a.ran.outcome === 'manual'
                  ? ['doing', 'Manual step · ' + new Date(a.ran.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })]
                  : ['done', 'Ran ' + new Date(a.ran.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })]
                : sc === 'ready' || sc === 'doing'
                  ? ['ready', 'Ready to run']
                  : sc === 'done'
                    ? ['done', 'Task done']
                    : ['wait', 'Waiting']
            return (
              <div key={d.id} className={'pa-arow' + (ui.sel === d.id ? ' sel' : '')}>
                <span className={'pa-svc ' + a.cls}>{a.svc}</span>
                <button type="button" className="pa-rowt" aria-pressed={ui.sel === d.id} onClick={() => ui.pick(d.id)}>
                  <b>{d.id}</b>
                  <span className="muted">{a.what}</span>
                  <span className="muted">When: {a.trigger}</span>
                </button>
                <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                  <St cls={st[0]}>{st[1]}</St>
                  {m.autoReady(d) && (
                    <button type="button" className="mini-btn" disabled={!!store.busy} onClick={() => void store.runAutomation({ action: 'task', taskId: d.id }, d.id)}>
                      {store.busy === d.id ? 'Running…' : 'Run now'}
                    </button>
                  )}
                </span>
              </div>
            )
          })}
        </section>
        <TaskDetails {...props} />
      </div>

      <div className="pa-split">
        <div className="stack">
          <section className="surface stack" aria-labelledby="pa-au-s">
            <h2 id="pa-au-s" className="h2">
              Always on
            </h2>
            {STD_AUTOS.map(([key, svc, name, desc]) => {
              const off = !!m.state.stdOff[key]
              const runnable = key === 'crit' || key === 'digest' || key === 'cal'
              const text = key === 'cal' ? 'Adds the PIM, QCx Site Kickoff (' + kick + ') and SR-0 (' + sr0 + ') to the project calendar, and moves them when the dates change.' : desc
              return (
                <div key={key} className="set-row" style={{ alignItems: 'flex-start' }}>
                  <button type="button" className={'switch' + (off ? '' : ' on')} role="switch" aria-checked={!off} aria-label={name} onClick={() => store.setStdOff(key, !off)} />
                  <span className="stack-s" style={{ gap: 2, flex: '1 1 auto' }}>
                    <span className="row" style={{ gap: 6 }}>
                      <b style={{ fontWeight: 600 }}>{name}</b>
                      <span className={'pa-svc ' + SVC_CLS[svc]}>{svc}</span>
                    </span>
                    <span className="muted">{text}</span>
                    {key === 'tasks' && <span className="muted">Pre-Arc tasks reach Google Tasks through the To-Do board’s Google Tasks sync.</span>}
                  </span>
                  {runnable && !off && (
                    <button type="button" className="mini-btn" disabled={!!store.busy} onClick={() => void store.runAutomation({ action: 'std', rule: key }, key)}>
                      {store.busy === key ? 'Running…' : 'Run now'}
                    </button>
                  )}
                </div>
              )
            })}
          </section>
          <section className="surface stack" aria-labelledby="pa-au-l">
            <h2 id="pa-au-l" className="h2">
              Activity
            </h2>
            {!log.length && <span className="muted">Nothing has run yet.</span>}
            {log.map((l) => (
              <div key={l.id} className="pa-note">
                <div className="between" style={{ gap: 8, alignItems: 'flex-start' }}>
                  <span>
                    <span className={'pa-svc ' + (SVC_CLS[l.service] || '')} style={{ marginRight: 6 }}>
                      {l.service}
                    </span>
                    {l.taskId ? <b style={{ fontWeight: 600 }}>{l.taskId}: </b> : null}
                    {l.summary}
                  </span>
                  <St cls={(OUTCOME[l.outcome] || OUTCOME.failed)[0]}>{(OUTCOME[l.outcome] || OUTCOME.failed)[1]}</St>
                </div>
                {l.recipients && <span className="muted">To: {l.recipients}</span>}
                {l.detail && <span className="muted" style={{ whiteSpace: 'pre-wrap' }}>{l.detail}</span>}
                <span className="muted">{fmtStamp(l.at) + (l.runBy ? ' · ' + l.runBy : '')}</span>
              </div>
            ))}
          </section>
        </div>
        <DriveSettings {...props} />
      </div>
    </>
  )
}

/** Where the Drive and Sheets automations put what they create. */
function DriveSettings({ store, m }: PreArcProps) {
  const [folder, setFolder] = useState(m.state.config.driveFolder)
  const [tpl, setTpl] = useState(m.state.config.rtftTemplate)
  useEffect(() => setFolder(m.state.config.driveFolder), [m.state.config.driveFolder])
  useEffect(() => setTpl(m.state.config.rtftTemplate), [m.state.config.rtftTemplate])
  return (
    <section className="surface stack" aria-labelledby="pa-au-d">
      <div className="stack-s">
        <h2 id="pa-au-d" className="h2">
          Project Drive
        </h2>
        <span className="muted">Folders and sheets the automations create go here. They are created by arclab@criticalarccx.com, so share the folder with that account as an editor.</span>
      </div>
      <div className="field">
        <label htmlFor="pa-drive">Project Drive folder (link or ID)</label>
        <input id="pa-drive" className="input" placeholder="https://drive.google.com/drive/folders/…" value={folder} onChange={(e) => setFolder(e.target.value)} onBlur={() => folder !== m.state.config.driveFolder && store.setConfig('driveFolder', folder)} />
        <span className="muted">Left empty, new folders go to the arclab@ My Drive.</span>
      </div>
      <div className="field">
        <label htmlFor="pa-rtft">Right the First Time template (Google Sheet link or ID)</label>
        <input id="pa-rtft" className="input" placeholder="https://docs.google.com/spreadsheets/d/…" value={tpl} onChange={(e) => setTpl(e.target.value)} onBlur={() => tpl !== m.state.config.rtftTemplate && store.setConfig('rtftTemplate', tpl)} />
        <span className="muted">Left empty, the automation creates a blank sheet with the standard columns.</span>
      </div>
    </section>
  )
}
