import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { ShellContext } from '../ShellContext'
import { useSendChatTestMessage } from '../../../lib/api'
import { useTheme } from '../../../arclab/theme'
import type { Theme } from '../../../arclab/theme'
import { Card, Notice, Switch, Tabs } from '../../../arclab/ui'
import WorkflowsBuilder from './WorkflowsBuilder'
import SiteAccessManager from './SiteAccessManager'
import SandboxDataCard from './SandboxDataCard'

type TabId = 'users' | 'modules' | 'wf' | 'int'
const TABS: Array<{ value: TabId; label: string }> = [
  { value: 'users', label: 'Access' },
  { value: 'modules', label: 'Modules and tabs' },
  { value: 'wf', label: 'Workflows' },
  { value: 'int', label: 'Integrations' },
]

const THEME_OPTS: Array<{ value: Theme; label: string; pv: string }> = [
  { value: 'dark', label: 'Dark (default)', pv: 'd' },
  { value: 'light', label: 'Light', pv: 'l' },
]

/**
 * Settings (ArcLab redesign "Settings"): the per-device Appearance picker, then four tabs —
 * Access (who can open this site, ARC-838), Modules and tabs, Workflows and Integrations. Each module's own settings
 * (script URLs, folders, To-Do options) live on that module's page; what's here is app-wide or
 * decides whether a module exists at all. Everyone can view; only admins of this site can change
 * (Workflows stay open to any editor, as before).
 */
export default function SettingsPanel({ ctx }: { ctx: ShellContext }) {
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab: TabId = TABS.some((t) => t.value === raw) ? (raw as TabId) : 'users'
  const setTab = (t: TabId) => {
    const next = new URLSearchParams(params)
    if (t === 'users') next.delete('tab')
    else next.set('tab', t)
    setParams(next, { replace: true })
  }
  const [theme, setTheme] = useTheme()
  const { isAdmin } = ctx

  return (
    <>
      <Card style={{ display: 'block' }}>
        <div className="stack" style={{ padding: 4 }}>
          <div className="between">
            <div className="stack-s" style={{ gap: 0 }}>
              <h2 className="h2">Appearance</h2>
              <span className="muted">Just for you, on this device. Dark is the default.</span>
            </div>
          </div>
          <div className="row" role="radiogroup" aria-label="Theme" style={{ gap: 12 }}>
            {THEME_OPTS.map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                className={'theme-pick' + (theme === o.value ? ' on' : '')}
                aria-checked={theme === o.value}
                onClick={() => setTheme(o.value)}
              >
                <span className={`tp-prev ${o.pv}`} aria-hidden="true">
                  <i />
                  <span>
                    <b className="g" />
                    <b />
                    <b />
                  </span>
                </span>
                <span>{o.label}</span>
              </button>
            ))}
          </div>
        </div>
      </Card>

      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Settings sections" />

      {!isAdmin && tab !== 'wf' && <Notice>You can see how this project is configured, but only an admin of this site can change it.</Notice>}

      {tab === 'users' && <SiteAccessManager canEdit={isAdmin} userEmail={ctx.userEmail} />}
      {tab === 'modules' && <ModulesTab ctx={ctx} />}
      {tab === 'wf' && <WorkflowsBuilder canEdit={ctx.canManageWorkflows} canEditItems={ctx.canEdit} />}
      {tab === 'int' && <IntegrationsTab ctx={ctx} />}
    </>
  )
}

/* ---------- Modules and tabs ---------- */

function ModulesTab({ ctx }: { ctx: ShellContext }) {
  const canEdit = ctx.isAdmin && !ctx.settingsLoading
  const mods: Array<{ key: string; label: string; desc: string; on: boolean }> = [
    { key: 'joint_pack_enabled', label: 'Joint Pack Photos', desc: 'Top, side and bottom photos saved to Drive. Needs this project’s Joint Pack Sheet and Apps Script deployed first.', on: ctx.jointPackEnabled },
    { key: 'asset_attributes_enabled', label: 'Asset Attributes', desc: 'Nameplate and spec data, with photo scan.', on: ctx.assetAttributesEnabled },
    { key: 'neta_tracker_enabled', label: 'NETA Tracker', desc: 'The project’s NETA sheet inside ArcSite. Needs this project’s NETA Sheet and Apps Script deployed first.', on: ctx.netaTrackerEnabled },
  ]
  const tabsVis: Array<{ key: string; label: string; on: boolean }> = [
    { key: 'show_prearc', label: 'Pre-Arc', on: ctx.showPreArc },
    { key: 'show_todo', label: 'To-Do', on: ctx.showTodo },
    { key: 'show_milestones', label: 'Deliverables', on: ctx.showMilestones },
    { key: 'show_schedule', label: 'Activities', on: ctx.showSchedule },
    { key: 'show_checklists', label: 'Checklists', on: ctx.showChecklists },
    { key: 'show_issues', label: 'Issues', on: ctx.showIssues },
    { key: 'show_submittals', label: 'Submittals', on: ctx.showSubmittals },
    { key: 'show_lessons_learned', label: 'Lessons Learned', on: ctx.showLessonsLearned },
    { key: 'show_tamper_seals', label: 'Tamper Seals', on: ctx.showTamperSeals },
    { key: 'show_rtft', label: 'RTFT', on: ctx.showRtft },
    { key: 'show_equipment_tracker', label: 'Equipment Tracker', on: ctx.showEquipmentTracker },
  ]
  return (
    <div className="as-grid2">
      <Card style={{ display: 'block' }}>
        <div className="stack-s" style={{ padding: 4 }}>
          <h2 className="h2">Modules</h2>
          <span className="muted">Turn per-project modules on or off. A module’s own settings are on its page once it’s on.</span>
          <div>
            {mods.map((m) => (
              <SettingSwitch
                key={m.key}
                label={m.label}
                desc={m.desc}
                on={m.on}
                disabled={!canEdit}
                onSave={(v) => ctx.onSaveSetting(m.key, v ? 'true' : '')}
              />
            ))}
          </div>
        </div>
      </Card>
      <Card style={{ display: 'block' }}>
        <div className="stack-s" style={{ padding: 4 }}>
          <h2 className="h2">Sidebar tabs</h2>
          <span className="muted">
            Hiding a tab tidies the menu; it doesn’t restrict access. Dashboard and Settings are always shown. Checklists, Issues, Tamper Seals and RTFT also need the project wired up for them.
          </span>
          <div>
            {tabsVis.map((m) => (
              <SettingSwitch
                key={m.key}
                label={m.label}
                ariaLabel={`Show ${m.label}`}
                on={m.on}
                disabled={!canEdit}
                onSave={(v) => ctx.onSaveSetting(m.key, v ? '' : 'false')}
              />
            ))}
          </div>
        </div>
      </Card>
      <SandboxDataCard isAdmin={ctx.isAdmin} />
    </div>
  )
}

/** One `.set-row` with a switch. Flips immediately, saves, and rolls back with a message on failure. */
function SettingSwitch({
  label,
  desc,
  ariaLabel,
  on,
  disabled,
  onSave,
}: {
  label: string
  desc?: string
  ariaLabel?: string
  on: boolean
  disabled: boolean
  onSave: (v: boolean) => Promise<void>
}) {
  const [pending, setPending] = useState<boolean | null>(null)
  const [error, setError] = useState('')
  const shown = pending ?? on

  useEffect(() => {
    if (pending !== null && pending === on) setPending(null)
  }, [on, pending])

  async function flip(v: boolean) {
    setPending(v)
    setError('')
    try {
      await onSave(v)
      // The settings refetch normally brings `on` round to match (clearing `pending` above); don't
      // leave the switch locked if it never does.
      window.setTimeout(() => setPending(null), 8000)
    } catch (err) {
      setPending(null)
      setError('Couldn’t save: ' + (err instanceof Error ? err.message : String(err)))
    }
  }

  return (
    <div className="set-row" style={{ flexWrap: 'wrap' }}>
      <span style={{ flex: 1, minWidth: 0 }}>
        {desc ? (
          <>
            <b style={{ fontWeight: 600 }}>{label}</b>
            <br />
            <span className="muted">{desc}</span>
          </>
        ) : (
          label
        )}
      </span>
      <Switch on={shown} onChange={(v) => void flip(v)} label={ariaLabel ?? label} disabled={disabled || pending !== null} />
      {error && (
        <span className="muted" role="alert" style={{ flexBasis: '100%', color: '#d64545' }}>
          {error}
        </span>
      )}
    </div>
  )
}

/* ---------- Integrations ---------- */

function IntegrationsTab({ ctx }: { ctx: ShellContext }) {
  const canEdit = ctx.isAdmin
  const detected = ctx.cxAlloyLinkBaseDetected
  return (
    <div className="as-grid2">
      <Card style={{ display: 'block' }}>
        <div className="stack" style={{ padding: 4 }}>
          <h2 className="h2">CxAlloy project</h2>
          <TextSetting
            id="se-cx"
            label="CxAlloy address override"
            placeholder={detected ? `${detected.domain}/${detected.projectId}` : 'e.g. google.cxalloy.com/70'}
            initial={ctx.cxalloyLinkBaseOverride}
            canEdit={canEdit}
            loading={ctx.settingsLoading}
            onSave={(v) => ctx.onSaveSetting('cxalloy_link_base_override', v)}
          />
          <span className="muted">
            Format: domain/projectId. Checklist and Issue links use it. Leave blank to use the auto-detected address
            {detected ? (
              <>
                {' '}
                (currently <span className="mono">{`${detected.domain}/${detected.projectId}`}</span>, from Equipment Tracker data).
              </>
            ) : (
              '. Nothing has been detected for this project yet, so set it here until Equipment Tracker data with links is synced.'
            )}
          </span>
        </div>
      </Card>
      <Card style={{ display: 'block' }}>
        <div className="stack" style={{ padding: 4 }}>
          <h2 className="h2">Google Chat</h2>
          <TextSetting
            id="se-hook"
            label="Webhook URL"
            placeholder="https://chat.googleapis.com/v1/spaces/…"
            initial={ctx.googleChatWebhookUrl}
            canEdit={canEdit}
            loading={ctx.settingsLoading}
            onSave={(v) => ctx.onSaveSetting('google_chat_webhook_url', v)}
          />
          {canEdit && <ChatTestButton disabled={!ctx.googleChatWebhookUrl} />}
          <span className="muted">
            Critical To-Dos and new lessons post here. In the Chat space: Apps &amp; integrations → Webhooks → Add webhook, then paste the URL. Leave blank to turn
            notifications off. The interactive bot (/status, /todo, /lesson) is set up separately — see the README.
          </span>
        </div>
      </Card>
    </div>
  )
}

/** A text setting with its own Save button, shown once the value differs from what's stored. */
function TextSetting({
  id,
  label,
  placeholder,
  initial,
  canEdit,
  loading,
  onSave,
}: {
  id: string
  label: string
  placeholder?: string
  initial: string
  canEdit: boolean
  loading: boolean
  onSave: (v: string) => Promise<void>
}) {
  const [value, setValue] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null)

  useEffect(() => {
    setValue(initial)
  }, [initial])

  const dirty = value.trim() !== initial.trim()

  async function save() {
    setBusy(true)
    setMsg(null)
    try {
      await onSave(value.trim())
      setMsg({ text: 'Saved.', err: false })
    } catch (err) {
      setMsg({ text: 'Couldn’t save: ' + (err instanceof Error ? err.message : String(err)), err: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack-s">
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          className="input"
          value={value}
          placeholder={placeholder}
          disabled={!canEdit || loading || busy}
          onChange={(e) => {
            setValue(e.target.value)
            setMsg(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && dirty) void save()
          }}
        />
      </div>
      {canEdit && dirty && (
        <div className="row">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save'}
          </button>
          <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setValue(initial)}>
            Cancel
          </button>
        </div>
      )}
      {msg && (
        <span className="muted" role={msg.err ? 'alert' : 'status'} style={{ color: msg.err ? '#d64545' : 'var(--lp-ink)' }}>
          {msg.text}
        </span>
      )}
    </div>
  )
}

/** Its own state, so a settings refetch doesn't wipe the send result. */
function ChatTestButton({ disabled }: { disabled: boolean }) {
  const sendTestFn = useSendChatTestMessage()
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null)

  async function send() {
    setMsg({ text: 'Sending…', err: false })
    try {
      await sendTestFn.trigger().result
      setMsg({ text: 'Sent. Check the Google Chat space.', err: false })
    } catch (err) {
      setMsg({ text: 'Failed: ' + (err instanceof Error ? err.message : String(err)), err: true })
    }
  }

  return (
    <div className="stack-s">
      <button
        type="button"
        className="btn btn-outline"
        style={{ alignSelf: 'flex-start' }}
        disabled={disabled || sendTestFn.loading}
        title={disabled ? 'Save a webhook URL first' : undefined}
        onClick={() => void send()}
      >
        Send test message
      </button>
      {msg && (
        <span className="muted" role={msg.err ? 'alert' : 'status'} style={{ color: msg.err ? '#d64545' : undefined }}>
          {msg.text}
        </span>
      )}
    </div>
  )
}
