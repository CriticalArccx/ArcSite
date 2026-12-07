// prearc-automations — runs the Pre-Arc screen's Google Workspace automations.
//
// Called by the ArcSite web client (src/lib/prearcApi.ts, runPreArcAutomation) via
// supabase.functions.invoke('prearc-automations', { body: { projectKey, action, ... } }), and
// optionally by a pg_cron job (see the end of supabase/prearc.sql) with { mode: 'cron', job, secret }.
//
// Deployed WITH the default JWT verification on. A browser call is re-checked against
// arcapp_user_allowed_project(projectKey), like chat-notify and seal-decision-email.
//
// The browser only says WHAT to run (a task id, "ready", "welcome" for one group member, or an
// always-on rule). Everything else (whether the task's automation applies and is allowed to run,
// recipients, subject, body, dates) is worked out here from the stored Pre-Arc data with the
// shared rules in ./core.ts (a verbatim copy of src/pages/arcapp/prearc/core.ts), so this can't be
// used to send arbitrary mail. Internal recipients must be ArcSite authorized users or have an
// address on an allowed domain (PREARC_INTERNAL_DOMAINS, default criticalarccx.com); only the
// External team contacts may be outside addresses, and they only ever get the review template.
//
// Google actions go through the arclab@ Apps Script web app (apps-script/arclab-mailer/Code.gs):
// Gmail (send), Calendar (events, optional Meet link), Drive (folders, sharing) and Sheets. Google
// Chat goes to the project's incoming webhook (Settings → Google Chat). Creating a Chat space or
// adding people to one isn't possible with a webhook, so those two tasks post the list to the
// project space and are logged as "manual" for someone to finish.
//
// Every run is written to arcapp_prearc_runs. A run that completes its task also marks the task
// done and logs a note (and proof, when the task needs it).
//
// Deploy:   supabase functions deploy prearc-automations
// Secrets:  ARCLAB_MAILER_URL, ARCLAB_MAILER_SECRET   (same as seal-decision-email)
//           ARCSITE_URL               optional, the app's address for links (default: the caller's origin)
//           PREARC_INTERNAL_DOMAINS   optional, comma-separated (default criticalarccx.com)
//           PREARC_CRON_SECRET        optional, only for the scheduled digest / critical-path alerts

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'
import { AUTO_RULES, EXT, ROLE_DESC, buildModel, fmtDay, plural, rowsToState, whoLabel } from './core.ts'
import type { EntryRow, Item, Member, Model, PreArcState, RunRow, StateRow, TaskRow } from './core.ts'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const AUTOMATION = 'ArcSite automation'
const EMAIL_OK = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } })
}
function esc(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

type Outcome = 'sent' | 'manual' | 'failed' | 'skipped'
type RunResult = { outcome: Outcome; summary: string; recipients?: string; detail?: string; link?: string }

// ---------------------------------------------------------------------------------------------
// Context for one project
// ---------------------------------------------------------------------------------------------

type Ctx = {
  admin: SupabaseClient
  projectKey: string
  runBy: string
  appUrl: string
  s: PreArcState
  m: Model
  /** lower-cased email → name, and lower-cased name → email, for ArcSite authorized users */
  usersByEmail: Map<string, string>
  usersByName: Map<string, string>
  /** lower-cased email → that user's allowed_projects (null = every project) */
  usersAccess: Map<string, string[] | null>
  internalDomains: string[]
}

async function loadCtx(admin: SupabaseClient, projectKey: string, runBy: string, appUrl: string): Promise<Ctx> {
  const [st, tk, en, rn, us] = await Promise.all([
    admin.from('arcapp_prearc_state').select('state_key, value').eq('project_key', projectKey),
    admin.from('arcapp_prearc_tasks').select('task_id, status, assignee, auto_off, proof_required, proof_type, proof_label').eq('project_key', projectKey),
    admin.from('arcapp_prearc_entries').select('id, task_id, kind, body, link, code, author, created_at').eq('project_key', projectKey).order('created_at'),
    admin.from('arcapp_prearc_runs').select('id, task_id, rule, service, outcome, summary, recipients, detail, run_by, created_at').eq('project_key', projectKey).order('created_at', { ascending: false }).limit(300),
    admin.from('arcapp_authorized_users').select('email, name, allowed_projects'),
  ])
  const err = st.error || tk.error || en.error || rn.error || us.error
  if (err) throw new Error(err.message)
  const s = rowsToState((st.data ?? []) as StateRow[], (tk.data ?? []) as TaskRow[], (en.data ?? []) as EntryRow[], (rn.data ?? []) as RunRow[])
  const usersByEmail = new Map<string, string>()
  const usersByName = new Map<string, string>()
  const usersAccess = new Map<string, string[] | null>()
  ;((us.data ?? []) as Array<{ email: string; name: string | null; allowed_projects: string[] | null }>).forEach((u) => {
    if (!u.email) return
    usersByEmail.set(u.email.toLowerCase(), u.name || u.email)
    usersAccess.set(u.email.toLowerCase(), Array.isArray(u.allowed_projects) ? u.allowed_projects : null)
    if (u.name) usersByName.set(u.name.toLowerCase(), u.email)
  })
  const internalDomains = (Deno.env.get('PREARC_INTERNAL_DOMAINS') || 'criticalarccx.com')
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean)
  return { admin, projectKey, runBy, appUrl, s, m: buildModel(s), usersByEmail, usersByName, usersAccess, internalDomains }
}

/** Resolves people to email addresses. Internal people must be ArcSite users or on an allowed
 * domain; external contacts (allowExternal) may be any valid address. */
function resolve(ctx: Ctx, people: Member[], allowExternal = false): { emails: string[]; missing: string[] } {
  const emails: string[] = []
  const missing: string[] = []
  people.forEach((p) => {
    let e = (p.email || '').trim()
    if (!e) e = ctx.usersByName.get(p.name.trim().toLowerCase()) || ''
    const lower = e.toLowerCase()
    const ok = EMAIL_OK.test(e) && (allowExternal || ctx.usersByEmail.has(lower) || ctx.internalDomains.some((d) => lower.endsWith('@' + d)))
    if (ok) {
      if (emails.indexOf(lower) < 0) emails.push(lower)
    } else missing.push(p.name)
  })
  return { emails, missing }
}
// ---------------------------------------------------------------------------------------------
// ArcSite access for the people named on the Pre-Arc team
// ---------------------------------------------------------------------------------------------

type AccessResult = { added: string[]; extended: string[]; already: string[]; refused: string[] }

/**
 * Makes sure each person can sign in to ArcSite and open this project:
 *  - not on the ArcSite roster yet: added as an editor for this project only, but only when the
 *    address is on an internal domain (PREARC_INTERNAL_DOMAINS), so naming an outside address
 *    on the Pre-Arc screen never lets that person in;
 *  - on the roster but limited to other projects: this project is added to their list;
 *  - on the roster for every project, or already for this one: left alone.
 * Never changes anyone's role and never removes access.
 */
async function grantAccess(ctx: Ctx, people: Member[]): Promise<AccessResult> {
  const out: AccessResult = { added: [], extended: [], already: [], refused: [] }
  const seen = new Set<string>()
  for (const p of people) {
    let e = (p.email || '').trim()
    if (!e) e = ctx.usersByName.get(p.name.trim().toLowerCase()) || ''
    const lower = e.toLowerCase()
    if (!EMAIL_OK.test(e)) {
      out.refused.push(`${p.name} (no email address)`)
      continue
    }
    if (seen.has(lower)) continue
    seen.add(lower)
    if (ctx.usersAccess.has(lower)) {
      const allowed = ctx.usersAccess.get(lower) ?? null
      if (allowed === null || allowed.indexOf(ctx.projectKey) >= 0) {
        out.already.push(lower)
        continue
      }
      const next = allowed.concat([ctx.projectKey])
      const { error } = await ctx.admin.from('arcapp_authorized_users').update({ allowed_projects: next }).ilike('email', lower)
      if (error) out.refused.push(`${lower} (${error.message})`)
      else {
        ctx.usersAccess.set(lower, next)
        out.extended.push(lower)
      }
      continue
    }
    if (!ctx.internalDomains.some((d) => lower.endsWith('@' + d))) {
      out.refused.push(`${lower} (not a ${ctx.internalDomains.join(' / ')} address; an ArcSite admin can add them in Settings)`)
      continue
    }
    const name = p.name.trim() && p.name.trim().toLowerCase() !== lower ? p.name.trim() : ''
    const { error } = await ctx.admin
      .from('arcapp_authorized_users')
      .insert({ email: lower, name, role: 'editor', allowed_projects: [ctx.projectKey], added_by: `Pre-Arc (${ctx.runBy})` })
    if (error) out.refused.push(`${lower} (${error.message})`)
    else {
      ctx.usersAccess.set(lower, [ctx.projectKey])
      ctx.usersByEmail.set(lower, name || lower)
      if (name) ctx.usersByName.set(name.toLowerCase(), lower)
      out.added.push(lower)
    }
  }
  return out
}

function accessRun(ctx: Ctx, r: AccessResult): RunResult {
  const changed = r.added.length + r.extended.length
  const parts = [
    r.added.length ? `Added to ArcSite: ${r.added.join(', ')}.` : '',
    r.extended.length ? `Given access to ${ctx.projectKey}: ${r.extended.join(', ')}.` : '',
    r.already.length ? `Already had access: ${r.already.join(', ')}.` : '',
    r.refused.length ? `No access given: ${r.refused.join('; ')}.` : '',
  ].filter(Boolean)
  if (!changed && !r.refused.length) return { outcome: 'skipped', summary: r.already.length ? 'Everyone named already has ArcSite access.' : 'Nobody to give ArcSite access to.', detail: parts.join(' ') }
  return {
    outcome: r.refused.length && !changed ? 'failed' : 'sent',
    summary: changed ? `ArcSite access given to ${changed === 1 ? '1 person' : changed + ' people'}.` : 'ArcSite access not given.',
    recipients: r.added.concat(r.extended).join(', '),
    detail: parts.join(' '),
  }
}

/** Grants access and logs it on the Activity list as an "ArcSite" run. */
async function runAccess(ctx: Ctx, people: Member[]): Promise<RunResult> {
  let r: RunResult
  try {
    r = accessRun(ctx, await grantAccess(ctx, people))
  } catch (e) {
    r = { outcome: 'failed', summary: 'ArcSite access not given.', detail: e instanceof Error ? e.message : String(e) }
  }
  if (r.outcome !== 'skipped') await record(ctx, null, 'access', 'ArcSite', r)
  return r
}

const missingNote = (missing: string[]) => (missing.length ? `No usable email address for: ${missing.join(', ')}.` : '')

// ---------------------------------------------------------------------------------------------
// The arclab@ Apps Script (Gmail / Calendar / Drive / Sheets)
// ---------------------------------------------------------------------------------------------

async function callScript(payload: Record<string, unknown>): Promise<{ ok: boolean; error?: string; id?: string; url?: string; eventId?: string }> {
  const url = Deno.env.get('ARCLAB_MAILER_URL') ?? ''
  const secret = Deno.env.get('ARCLAB_MAILER_SECRET') ?? ''
  if (!url || !secret) return { ok: false, error: "Google automations aren't set up yet (ARCLAB_MAILER_URL and ARCLAB_MAILER_SECRET function secrets)." }
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ secret, ...payload }) })
    const raw = await res.text()
    try {
      return JSON.parse(raw)
    } catch {
      return { ok: false, error: `The arclab@ script didn't answer as expected (${res.status}): ${raw.slice(0, 200)}` }
    }
  } catch (e) {
    return { ok: false, error: `Couldn't reach the arclab@ script: ${e instanceof Error ? e.message : String(e)}` }
  }
}

function page(title: string, paras: string[], list?: string[], footer?: string): { text: string; html: string } {
  const text = [title, '', ...paras, ...(list && list.length ? ['', ...list.map((x) => '  - ' + x)] : []), ...(footer ? ['', footer] : [])].join('\n')
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222;line-height:1.5">
<p><strong>${esc(title)}</strong></p>
${paras.map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n')}
${list && list.length ? `<ul>${list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
${footer ? `<p style="color:#555">${esc(footer)}</p>` : ''}
</div>`
  return { text, html }
}

async function sendMail(to: string[], cc: string[], subject: string, body: { text: string; html: string }): Promise<{ ok: boolean; error?: string }> {
  return callScript({ action: 'mail', to, cc, subject, text: body.text, html: body.html })
}

/** The Drive folder id from a link or a bare id. */
function folderId(v: string): string {
  const t = v.trim()
  const m = t.match(/\/folders\/([A-Za-z0-9_-]{10,})/) || t.match(/[?&]id=([A-Za-z0-9_-]{10,})/) || t.match(/\/d\/([A-Za-z0-9_-]{10,})/)
  if (m) return m[1]
  return /^[A-Za-z0-9_-]{10,}$/.test(t) ? t : ''
}

// ---------------------------------------------------------------------------------------------
// Task automations
// ---------------------------------------------------------------------------------------------

async function runTask(ctx: Ctx, d: Item): Promise<RunResult> {
  const { m, projectKey } = ctx
  const a = m.autoOf(d)
  if (!a) return { outcome: 'skipped', summary: 'This task has no automation.' }
  const label = `${projectKey} Pre-Arc`
  const due = m.dueDate(d)
  const dueTxt = m.dueLbl(d).replace('Due ', '')
  const link = ctx.appUrl ? `${ctx.appUrl}/prearc?tab=flow&task=${encodeURIComponent(d.id)}` : ''
  const footer = 'Sent by ArcSite from arclab@criticalarccx.com.' + (link ? ` Task: ${link}` : '')

  // ---- Gmail ----
  if (a.svc === 'Gmail') {
    const ext = a.audience.kind === 'external'
    const to = resolve(ctx, a.audience.to, ext)
    const cc = resolve(ctx, a.audience.cc)
    if (!to.emails.length) return { outcome: 'skipped', summary: 'Nobody to email yet.', detail: missingNote(to.missing) || (ext ? 'Add the client/GC contacts on the PIM checklist.' : 'Name the people on the PIM checklist.') }
    let subject = ''
    let body: { text: string; html: string }
    if (/^Invite initial members to BlueBeam Session/i.test(d.id)) {
      const code = m.proofsOf('BlueBeam Site Session Built').filter((x) => x.code).slice(-1)[0]?.code || ''
      if (!code) return { outcome: 'skipped', summary: 'No BlueBeam Session ID yet.', detail: 'Log the Session ID as proof on "BlueBeam Site Session Built" first.' }
      subject = `${label}: join the BlueBeam site session ${code}`
      body = page(subject, [`You're on the initial site team for ${projectKey}. The site drawings and specs are in BlueBeam Studio session ${code}.`, 'In Bluebeam Revu, open Studio → Sessions → Join, and enter the Session ID above.'], undefined, footer)
    } else if (/^Invite initial users to CxAlloy project/i.test(d.id)) {
      const pr = m.proofsOf('CxAlloy project creation').slice(-1)[0]
      subject = `${label}: CxAlloy project access`
      body = page(subject, [`You're on the initial site team for ${projectKey}. The project has been set up in CxAlloy and you're being invited to it.`, pr?.link ? `Project: ${pr.link}` : 'Watch for the CxAlloy invitation email to set your password.'], undefined, footer)
    } else if (/^Invite initial users to ArcSite/i.test(d.id)) {
      // Give the initial site team access before telling them to sign in.
      await runAccess(ctx, a.audience.to)
      subject = `${label}: sign in to ArcSite`
      body = page(subject, [`You're on the initial site team for ${projectKey}. ArcSite is ready for the project.`, ctx.appUrl ? `Sign in with your Google account at ${ctx.appUrl}` : 'Sign in to ArcSite with your Google account.', "If ArcSite says you aren't authorized, ask the project's ArcSite admin to add you."], undefined, footer)
    } else if (ext) {
      const anc = new Set<string>()
      const walk = (id: string) => (m.byId[id]?.blk || []).forEach((b) => { if (!anc.has(b)) { anc.add(b); walk(b) } })
      walk(d.id)
      const pkg = m.allTasks.filter((t) => anc.has(t.id)).flatMap((t) => m.proofsOf(t.id).map((p) => `${t.id}: ${p.text.split('\n')[0]}${p.link ? ' ' + p.link : ''}`))
      subject = `${label}: ${d.id} (due ${due ? fmtDay(due) : dueTxt})`
      body = page(
        subject,
        [`CriticalArc is asking for your review: ${d.id}.`, `Please send your comments by ${due ? fmtDay(due) : dueTxt}.`, pkg.length ? 'The review package:' : 'The review package will follow from the CriticalArc team.'],
        pkg.slice(0, 20),
        'Sent by CriticalArc ArcSite from arclab@criticalarccx.com. Reply to this email with any questions.',
      )
    } else if (d.follow) {
      subject = `${label}: answer needed: ${d.follow}`
      body = page(subject, [`At the PIM, "${d.follow}" was marked Ask later. Please get the answer and record it on the Pre-Arc screen (the follow-up task "${d.id}").`], undefined, footer)
    } else if (d.gear) {
      subject = `${label}: purchase request: ${d.id}`
      body = page(subject, [`Please arrange: ${d.id}.`, `It needs to be on site by SR-0${m.base ? ` (${fmtDay(m.base)})` : ''}. Task due ${dueTxt}.`, 'Log the order or delivery on the task when it is done.'], undefined, footer)
    } else {
      subject = `${label}: ${d.id}`
      body = page(subject, [a.what, `Due ${dueTxt}.`], undefined, footer)
    }
    const r = await sendMail(to.emails, cc.emails, subject, body)
    if (!r.ok) return { outcome: 'failed', summary: `Email not sent: ${subject}`, recipients: to.emails.join(', '), detail: r.error || '' }
    let detail = missingNote(to.missing.concat(cc.missing))
    // External reviews also go on the reviewers' calendars on the due date, with a reminder.
    if (ext && due) {
      const ev = await callScript({ action: 'calendar', title: `Review due: ${d.id} (${projectKey})`, description: `Review comments for ${d.id} are due to CriticalArc today.`, date: ymd(due), allDay: true, guests: to.emails.concat(cc.emails), reminderMinutes: 2 * 24 * 60 })
      detail = [detail, ev.ok ? 'Due date added to the reviewers’ calendars, with a reminder two days before.' : `Calendar invite not created: ${ev.error}`].filter(Boolean).join(' ')
    }
    if (d.follow) detail = [detail, 'Google Tasks: the follow-up shows on the PreCx Lead’s To-Do board.'].filter(Boolean).join(' ')
    return { outcome: 'sent', summary: `Emailed: ${subject}`, recipients: to.emails.concat(cc.emails.map((e) => 'cc ' + e)).join(', '), detail }
  }

  // ---- Calendar ----
  if (a.svc === 'Calendar') {
    const start = m.startDate(d)
    if (!start) return { outcome: 'skipped', summary: 'Set the SR-0 date first.', detail: 'Calendar automations book the task on its start date, which counts back from SR-0.' }
    const people = resolve(ctx, a.audience.to.concat(a.audience.cc), a.audience.kind === 'external')
    const ext = /external|Client/i.test(d.id) ? resolve(ctx, m.ppl(EXT), true) : { emails: [] as string[], missing: [] as string[] }
    const guests = people.emails.concat(ext.emails.filter((e) => people.emails.indexOf(e) < 0))
    if (!guests.length) return { outcome: 'skipped', summary: 'Nobody to invite yet.', detail: missingNote(people.missing) || 'Name the people on the PIM checklist.' }
    const visit = /site visit/i.test(d.id)
    const end = visit ? m.dueDate(d) : null
    const ev = await callScript({
      action: 'calendar',
      title: `${d.id} (${projectKey})`,
      description: `${a.what}\n\nPre-Arc task, ${m.when(d)}.${link ? `\n${link}` : ''}\nThe time is a placeholder: move it to suit everyone.`,
      date: ymd(start),
      endDate: visit && end ? ymd(end) : undefined,
      allDay: visit,
      time: '10:00',
      minutes: /training/i.test(d.id) ? 120 : 60,
      guests,
      meet: !visit,
    })
    if (!ev.ok) return { outcome: 'failed', summary: `Calendar invite not created: ${d.id}`, recipients: guests.join(', '), detail: ev.error || '' }
    return { outcome: 'sent', summary: `Booked on Google Calendar for ${fmtDay(start)}: ${d.id}`, recipients: guests.join(', '), detail: [missingNote(people.missing.concat(ext.missing)), ev.url ? `Event: ${ev.url}` : ''].filter(Boolean).join(' '), link: ev.url }
  }

  // ---- Drive / Sheets ----
  if (a.svc === 'Drive' || a.svc === 'Sheets') {
    const parent = folderId(ctx.s.config.driveFolder)
    const editors = resolve(ctx, a.audience.to).emails
    if (/^Upload requirements to project drive/i.test(d.id)) {
      const f = await callScript({ action: 'folder', name: `${projectKey} General Requirements`, parentId: parent, editors })
      if (!f.ok) return { outcome: 'failed', summary: 'Drive folder not created.', detail: f.error || '' }
      return { outcome: 'sent', summary: `Created the General Requirements folder${editors.length ? ' and shared it with PreCx' : ''}.`, recipients: editors.join(', '), detail: f.url || '', link: f.url }
    }
    if (/^Gather Right the First Time sheet/i.test(d.id)) {
      const sh = await callScript({ action: 'sheet', name: `${projectKey} Right the First Time`, parentId: parent, templateId: folderId(ctx.s.config.rtftTemplate), headers: ['Asset', 'Asset type', 'Checklist / test', 'First attempt result', 'Retest needed', 'Notes'], editors })
      if (!sh.ok) return { outcome: 'failed', summary: 'Right the First Time sheet not created.', detail: sh.error || '' }
      return { outcome: 'sent', summary: 'Created the Right the First Time sheet in the project Drive.', recipients: editors.join(', '), detail: sh.url || '', link: sh.url }
    }
    if (/^Build out drive and connections for NETA requirements/i.test(d.id)) {
      const f = await callScript({ action: 'folder', name: `${projectKey} NETA`, parentId: parent, editors })
      if (!f.ok || !f.id) return { outcome: 'failed', summary: 'NETA folder not created.', detail: f.error || '' }
      const sh = await callScript({ action: 'sheet', name: `${projectKey} NETA tracker`, parentId: f.id, headers: ['Asset', 'Test', 'Report', 'Submitted', 'Client review', 'Returned', 'Notes'], editors })
      if (!sh.ok) return { outcome: 'failed', summary: 'NETA folder created, tracker sheet not.', detail: `${f.url} ${sh.error || ''}`, link: f.url }
      return { outcome: 'sent', summary: 'Created the NETA folder and tracker sheet. Link the folder in ArcSite Settings (NETA Tracker) to finish.', recipients: editors.join(', '), detail: `${f.url} · ${sh.url}`, link: f.url }
    }
    return { outcome: 'skipped', summary: 'No Drive action is defined for this task.' }
  }

  // ---- Chat (webhook can post, not create spaces or add members) ----
  if (a.svc === 'Chat') {
    const names = a.audience.to.map((p) => p.name + (p.email ? ` (${p.email})` : ''))
    if (!names.length) return { outcome: 'skipped', summary: 'Nobody to add yet.', detail: 'Name the people on the PIM checklist.' }
    const text = `*${projectKey} Pre-Arc: ${d.id}*\nPlease make sure these people are in the project Google Chat space:\n${names.map((n) => '• ' + n).join('\n')}`
    const posted = await postChat(ctx, text)
    return {
      outcome: 'manual',
      summary: `${posted.ok ? 'Posted the member list to the project Chat space' : 'Listed the members'}; someone needs to create the space / add them in Google Chat.`,
      recipients: names.join(', '),
      detail: posted.ok ? 'Google Chat webhooks cannot create spaces or add members, so this step is finished by hand. Mark the task done once everyone is in.' : posted.error,
    }
  }
  return { outcome: 'skipped', summary: 'Unknown automation.' }
}

async function postChat(ctx: Ctx, text: string): Promise<{ ok: boolean; error: string }> {
  const { data } = await ctx.admin.from('arcapp_settings').select('setting_value').eq('project_key', ctx.projectKey).eq('setting_key', 'google_chat_webhook_url').maybeSingle()
  const url = String(data?.setting_value ?? '').trim()
  if (!/^https:\/\/chat\.googleapis\.com\//.test(url)) return { ok: false, error: "Google Chat isn't configured for this project (Settings → Google Chat webhook URL)." }
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })
  if (!res.ok) return { ok: false, error: `Google Chat rejected the message (${res.status}).` }
  return { ok: true, error: '' }
}

async function record(ctx: Ctx, taskId: string | null, rule: string, service: string, r: RunResult): Promise<void> {
  await ctx.admin.from('arcapp_prearc_runs').insert({
    project_key: ctx.projectKey,
    task_id: taskId,
    rule,
    service,
    outcome: r.outcome,
    summary: r.summary.slice(0, 500),
    recipients: (r.recipients || '').slice(0, 2000),
    detail: (r.detail || '').slice(0, 2000),
    run_by: ctx.runBy,
  })
}

/** After a successful run: finish the task (if the rule does that) and log proof/notes. */
async function afterRun(ctx: Ctx, d: Item, r: RunResult): Promise<void> {
  const a = ctx.m.autoOf(d)
  if (!a || r.outcome !== 'sent') return
  const needsProof = ctx.m.needsProof(d)
  const kind = ctx.m.proofKind(d)
  const entries: Array<Record<string, unknown>> = []
  const base = { project_key: ctx.projectKey, task_id: d.id, author: AUTOMATION, created_by: ctx.runBy, code: '' }
  const proofLink = r.link && /^https?:\/\//.test(r.link) ? r.link : ''
  if (a.complete) {
    await ctx.admin.from('arcapp_prearc_tasks').upsert({ project_key: ctx.projectKey, task_id: d.id, status: 'done', updated_by: AUTOMATION, updated_at: new Date().toISOString() }, { onConflict: 'project_key,task_id' })
    entries.push({ ...base, kind: 'note', body: `Done automatically by ${a.svc}.`, link: '' })
    if (needsProof && kind !== 'auto') entries.push({ ...base, kind: 'proof', body: `Done by ${a.svc}: ${r.summary}${r.recipients ? ` Sent to: ${r.recipients}.` : ''}`, link: proofLink })
  }
  if (needsProof && kind === 'auto') entries.push({ ...base, kind: 'proof', body: `Logged automatically by ${a.svc}: ${r.summary}${r.recipients ? ` Sent to: ${r.recipients}.` : ''}`, link: proofLink })
  if (entries.length) await ctx.admin.from('arcapp_prearc_entries').insert(entries)
}

async function runOne(ctx: Ctx, d: Item): Promise<RunResult> {
  const a = ctx.m.autoOf(d)
  let r: RunResult
  try {
    r = await runTask(ctx, d)
  } catch (e) {
    r = { outcome: 'failed', summary: `Automation failed: ${d.id}`, detail: e instanceof Error ? e.message : String(e) }
  }
  await record(ctx, d.id, 'task', a?.svc || 'Gmail', r)
  await afterRun(ctx, d, r)
  return r
}

// ---------------------------------------------------------------------------------------------
// Always-on automations
// ---------------------------------------------------------------------------------------------

async function welcome(ctx: Ctx, group: string, name: string): Promise<RunResult> {
  const p = ctx.m.ppl(group).find((x) => x.name === name)
  if (!p || group === EXT) return { outcome: 'skipped', summary: 'That person is not in the group.' }
  const to = resolve(ctx, [p])
  if (!to.emails.length) return { outcome: 'skipped', summary: `No welcome email for ${name}.`, detail: missingNote(to.missing) }
  const mine = ctx.m.neededTasks.filter((d) => !d.pim && d.who.indexOf(group) >= 0).sort((a, b) => ctx.m.dueKey(a) - ctx.m.dueKey(b))
  const subject = `${ctx.projectKey} Pre-Arc: you're in ${whoLabel(group)}`
  const body = page(
    subject,
    [`Hi ${name}, you've been added to ${whoLabel(group)} for ${ctx.projectKey}.`, ROLE_DESC[group] || '', mine.length ? `${plural(mine.length, 'task')} belong to this group, earliest due first:` : ''],
    mine.slice(0, 15).map((d) => `${d.id} (due ${ctx.m.dueLbl(d).replace('Due ', '')})`),
    ctx.appUrl ? `See your tasks: ${ctx.appUrl}/prearc?tab=flow` : 'See your tasks on the ArcSite Pre-Arc screen.',
  )
  const r = await sendMail(to.emails, [], subject, body)
  return r.ok ? { outcome: 'sent', summary: `Welcome email to ${name} (${whoLabel(group)}).`, recipients: to.emails.join(', ') } : { outcome: 'failed', summary: `Welcome email to ${name} not sent.`, detail: r.error }
}

async function critAlerts(ctx: Ctx): Promise<RunResult> {
  const { m } = ctx
  if (!m.base) return { outcome: 'skipped', summary: 'No SR-0 date, so nothing can be overdue.' }
  const late = m.neededTasks.filter((d) => d.crit && m.isLate(d))
  if (!late.length) return { outcome: 'skipped', summary: 'No critical-path task is overdue.' }
  const text = `*${ctx.projectKey} Pre-Arc: ${plural(late.length, 'critical-path task')} overdue*\n${late.map((d) => `• ${d.id} (due ${m.dueLbl(d).replace('Due ', '')}; ${m.owners(d).map((o) => o.l).join(' + ')})`).join('\n')}`
  const r = await postChat(ctx, text)
  return r.ok ? { outcome: 'sent', summary: `Posted ${plural(late.length, 'overdue critical-path task')} to Google Chat.` } : { outcome: 'failed', summary: 'Critical-path alert not posted.', detail: r.error }
}

async function digest(ctx: Ctx): Promise<RunResult> {
  const { m } = ctx
  let sent = 0
  const failed: string[] = []
  const missing: string[] = []
  for (const p of m.allMembers) {
    const tasks = m.neededTasks
      .filter((d) => !d.pim && m.peopleFor(d).some((x) => x.name === p.name))
      .filter((d) => { const sc = m.status(d.id)[0]; return sc === 'ready' || sc === 'doing' || m.isLate(d) })
      .sort((a, b) => m.dueKey(a) - m.dueKey(b))
    if (!tasks.length) continue
    const to = resolve(ctx, [p])
    if (!to.emails.length) { missing.push(p.name); continue }
    const line = (d: Item) => `${d.id} (${m.status(d.id)[1]}; due ${m.dueLbl(d).replace('Due ', '')}${m.isLate(d) ? ', overdue' : ''})`
    const subject = `${ctx.projectKey} Pre-Arc: your week (${plural(tasks.length, 'task')})`
    const body = page(subject, [`Hi ${p.name}, here are your Ready, In progress and overdue Pre-Arc tasks.`], tasks.slice(0, 30).map(line), ctx.appUrl ? `Open Pre-Arc: ${ctx.appUrl}/prearc?tab=flow` : '')
    const r = await sendMail(to.emails, [], subject, body)
    if (r.ok) sent++
    else failed.push(`${p.name}: ${r.error}`)
  }
  if (!sent && !failed.length) return { outcome: 'skipped', summary: 'Nobody has Ready, In progress or overdue tasks.', detail: missingNote(missing) }
  return { outcome: failed.length && !sent ? 'failed' : 'sent', summary: `Weekly digest sent to ${plural(sent, 'person')}.`, detail: [missingNote(missing), failed.join(' ')].filter(Boolean).join(' ') }
}

async function milestones(ctx: Ctx): Promise<RunResult> {
  const { m, s } = ctx
  const { data } = await ctx.admin.from('arcapp_prearc_state').select('value').eq('project_key', ctx.projectKey).eq('state_key', 'calEvents').maybeSingle()
  const ids = { ...((data?.value as Record<string, string>) || {}) }
  const guests = resolve(ctx, m.allMembers).emails
  const kick = s.kick && /^\d{4}-\d{2}-\d{2}$/.test(s.kick) ? s.kick : ''
  const pimBy = m.shift(m.pimBy)
  const items: Array<{ key: string; date: string; title: string }> = [
    { key: 'pim', date: pimBy ? ymd(pimBy) : '', title: `PIM needed by (${ctx.projectKey})` },
    { key: 'kick', date: kick, title: `QCx Site Kickoff (${ctx.projectKey})` },
    { key: 'sr0', date: m.base ? ymd(m.base) : '', title: `SR-0: personnel fully on site (${ctx.projectKey})` },
  ]
  const done: string[] = []
  const errors: string[] = []
  for (const it of items) {
    if (!it.date) {
      if (ids[it.key]) {
        await callScript({ action: 'calendarDelete', eventId: ids[it.key] })
        delete ids[it.key]
        done.push(`removed ${it.key}`)
      }
      continue
    }
    const r = await callScript({ action: 'calendar', eventId: ids[it.key] || '', title: it.title, description: 'Pre-Arc milestone from ArcSite. It moves when the date changes on the PIM checklist.', date: it.date, allDay: true, guests })
    if (r.ok && r.eventId) {
      ids[it.key] = r.eventId
      done.push(`${it.title.split(' (')[0]} on ${it.date}`)
    } else errors.push(r.error || 'unknown error')
  }
  await ctx.admin.from('arcapp_prearc_state').upsert({ project_key: ctx.projectKey, state_key: 'calEvents', value: ids, updated_by: AUTOMATION, updated_at: new Date().toISOString() }, { onConflict: 'project_key,state_key' })
  if (!done.length && !errors.length) return { outcome: 'skipped', summary: 'No milestone dates are set yet.' }
  return { outcome: errors.length && !done.length ? 'failed' : 'sent', summary: `Milestone calendar updated: ${done.join('; ') || 'nothing'}.`, recipients: guests.join(', '), detail: errors.join(' ') }
}

const STD_SERVICE: Record<string, string> = { welcome: 'Gmail', crit: 'Chat', cal: 'Calendar', digest: 'Gmail' }

async function runStd(ctx: Ctx, rule: string, fn: () => Promise<RunResult>): Promise<RunResult> {
  if (ctx.s.stdOff[rule]) return { outcome: 'skipped', summary: 'That automation is switched off.' }
  let r: RunResult
  try {
    r = await fn()
  } catch (e) {
    r = { outcome: 'failed', summary: `Automation failed: ${rule}`, detail: e instanceof Error ? e.message : String(e) }
  }
  await record(ctx, null, rule, STD_SERVICE[rule] || 'Gmail', r)
  return r
}

const msg = (r: RunResult) => [r.summary, r.detail].filter(Boolean).join(' ')

// ---------------------------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  let body: { projectKey?: string; action?: string; taskId?: string; group?: string; name?: string; rule?: string; mode?: string; job?: string; secret?: string }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Invalid JSON body' }, 400)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const admin = createClient(supabaseUrl, serviceKey)
  const appUrl = (Deno.env.get('ARCSITE_URL') || req.headers.get('origin') || '').replace(/\/+$/, '')

  // ---- scheduled runs (pg_cron) ----
  if (body.mode === 'cron') {
    const secret = Deno.env.get('PREARC_CRON_SECRET') ?? ''
    if (!secret || body.secret !== secret) return json({ error: 'Not authorized.' }, 403)
    const job = body.job === 'crit' ? 'crit' : body.job === 'digest' ? 'digest' : ''
    if (!job) return json({ error: 'job must be crit or digest' }, 400)
    const { data, error } = await admin.from('arcapp_prearc_state').select('project_key')
    if (error) return json({ error: error.message }, 500)
    const projects = Array.from(new Set((data ?? []).map((r: { project_key: string }) => r.project_key)))
    const out: Record<string, string> = {}
    for (const p of projects) {
      const ctx = await loadCtx(admin, p, 'scheduled', appUrl)
      out[p] = msg(await runStd(ctx, job, () => (job === 'crit' ? critAlerts(ctx) : digest(ctx))))
    }
    return json({ ok: true, results: out })
  }

  // ---- calls from the app ----
  const projectKey = (body.projectKey ?? '').trim()
  if (!/^[A-Za-z0-9]{1,32}$/.test(projectKey)) return json({ error: 'projectKey is required' }, 400)
  const callerClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const { data: allowed, error: allowedErr } = await callerClient.rpc('arcapp_user_allowed_project', { p: projectKey })
  if (allowedErr || !allowed) return json({ error: 'Not authorized for this project.' }, 403)
  const { data: who } = await callerClient.auth.getUser()
  const runBy = who?.user?.email ?? 'unknown'

  let ctx: Ctx
  try {
    ctx = await loadCtx(admin, projectKey, runBy, appUrl)
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500)
  }
  const { m } = ctx

  if (body.action === 'task') {
    const d = m.byId[String(body.taskId ?? '')]
    if (!d) return json({ ok: false, error: 'Unknown task.' })
    if (!AUTO_RULES.some((r) => r[0].test(d.id)) || !m.autoOf(d)) return json({ ok: false, error: 'This task has no automation.' })
    if (m.autoOf(d)?.off) return json({ ok: false, error: 'The automation is switched off for this task.' })
    if (!m.canRunAuto(d)) return json({ ok: false, error: 'This task is not ready yet (it is waiting on other work or not needed).' })
    const r = await runOne(ctx, d)
    return json({ ok: r.outcome === 'sent' || r.outcome === 'manual', message: msg(r) })
  }

  if (body.action === 'ready') {
    const ready = m.allTasks.filter(m.autoReady).slice(0, 25)
    if (!ready.length) return json({ ok: true, message: 'No automation is ready to run.' })
    const counts: Record<Outcome, number> = { sent: 0, manual: 0, failed: 0, skipped: 0 }
    for (const d of ready) counts[(await runOne(ctx, d)).outcome]++
    return json({
      ok: counts.failed === 0,
      message: `Ran ${plural(ready.length, 'automation')}: ${counts.sent} done, ${counts.manual} need a manual step, ${counts.skipped} skipped, ${counts.failed} failed. See Activity for details.`,
    })
  }

  if (body.action === 'welcome') {
    // Someone was added to a group: give them ArcSite access for this project first, then send the
    // welcome email (if that automation is on). External contacts get neither.
    const group = String(body.group ?? '')
    const name = String(body.name ?? '')
    const p = m.ppl(group).find((x) => x.name === name)
    const acc = p && group !== EXT ? await runAccess(ctx, [p]) : null
    const r = ctx.s.stdOff.welcome ? null : await runStd(ctx, 'welcome', () => welcome(ctx, group, name))
    const parts = [acc && acc.outcome !== 'skipped' ? msg(acc) : '', r ? msg(r) : ''].filter(Boolean)
    return json({ ok: (!acc || acc.outcome !== 'failed') && (!r || r.outcome !== 'failed'), message: parts.join(' ') || 'Saved.' })
  }

  if (body.action === 'access') {
    // "Check ArcSite access" on the team list: everyone in the working groups (not the External
    // contacts) plus the initial site team.
    const team = m.roleKeys.filter((w) => w !== EXT).flatMap((w) => m.ppl(w))
    const initial = m.allTasks.filter((d) => /^Invite initial users to ArcSite/i.test(d.id)).flatMap((d) => m.autoOf(d)?.audience.to ?? [])
    const r = await runAccess(ctx, team.concat(initial))
    return json({ ok: r.outcome !== 'failed', message: msg(r) })
  }

  if (body.action === 'std') {
    const rule = String(body.rule ?? '')
    const fn = rule === 'crit' ? () => critAlerts(ctx) : rule === 'digest' ? () => digest(ctx) : rule === 'cal' ? () => milestones(ctx) : null
    if (!fn) return json({ ok: false, error: 'Unknown automation.' })
    const r = await runStd(ctx, rule, fn)
    return json({ ok: r.outcome === 'sent' || r.outcome === 'skipped', message: msg(r) })
  }

  return json({ ok: false, error: 'Unknown action.' }, 400)
})
