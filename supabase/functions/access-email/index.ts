// access-email — the emails around ArcSite site access (ARC-838), like LaunchPad's notifyAdmit /
// notifyDecline plus a heads-up to admins when someone asks to join.
//
// Called by the web client (src/lib/api.ts, sendAccessEmail / declineAccessRequest) with
//   supabase.functions.invoke('access-email', { body: { action, projectKey, email?, requestId? } })
// Deployed WITH the default JWT verification on. Every action is checked against the database
// with the caller's own session, and recipients are always read from the database, so this can't
// be used to send mail to arbitrary addresses:
//   requested  the caller has a pending request for projectKey → emails that site's admins.
//   admitted / invited
//              the caller is an admin of projectKey and `email` is now a member there → emails them.
//   declined   the caller is an admin of projectKey → deletes request `requestId` and emails its
//              requester. The request is deleted even when email isn't set up.
//
// Sends from arclab@ through the same Apps Script mailer as seal-decision-email.
// Secrets: ARCLAB_MAILER_URL, ARCLAB_MAILER_SECRET (already set for seal-decision-email).
// Optional: ARCSITE_URL, the link put in emails when the request has no Origin header.
//
// Deploy: supabase functions deploy access-email

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const BUILT_IN_LABELS: Record<string, string> = { STY4: 'STY4', SANNT1B: 'SAN-NT1B', RSE1A: 'RSE1A' }

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } })
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

type Mail = { to: string; subject: string; lines: string[]; link: string; linkText: string; replyTo?: string }

async function send(m: Mail): Promise<{ sent: boolean; error?: string }> {
  const url = Deno.env.get('ARCLAB_MAILER_URL') ?? ''
  const secret = Deno.env.get('ARCLAB_MAILER_SECRET') ?? ''
  if (!url || !secret) return { sent: false, error: "Email isn't set up yet (access-email needs ARCLAB_MAILER_URL and ARCLAB_MAILER_SECRET)." }
  const text = [...m.lines, '', `${m.linkText}: ${m.link}`].join('\n')
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222;line-height:1.5">${m.lines
    .map((l) => (l ? `<p style="margin:0 0 10px">${esc(l)}</p>` : ''))
    .join('')}<p><a href="${esc(m.link)}" style="display:inline-block;background:#4ebd4f;color:#141718;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:600">${esc(m.linkText)}</a></p></div>`
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ secret, to: m.to, subject: m.subject, text, html, replyTo: m.replyTo ?? '' }),
    })
    const raw = await res.text()
    let reply: { ok?: boolean; error?: string } = {}
    try {
      reply = JSON.parse(raw)
    } catch {
      return { sent: false, error: `The arclab@ mailer didn't answer as expected (${res.status}).` }
    }
    return reply.ok ? { sent: true } : { sent: false, error: `The arclab@ mailer refused the message: ${reply.error || 'no reason given'}` }
  } catch (e) {
    return { sent: false, error: `Couldn't reach the arclab@ mailer: ${e instanceof Error ? e.message : String(e)}` }
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  let body: { action?: string; projectKey?: string; email?: string; requestId?: string }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Invalid JSON body' }, 400)
  }
  const action = String(body.action ?? '')
  const projectKey = String(body.projectKey ?? '').trim()
  if (!/^[A-Z][A-Z0-9]{1,15}$/.test(projectKey)) return json({ error: 'A valid projectKey is required.' }, 400)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const caller = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const admin = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  const { data: who } = await caller.auth.getUser()
  const callerEmail = (who?.user?.email ?? '').trim().toLowerCase()
  if (!callerEmail) return json({ error: 'Sign in first.' }, 401)

  const { data: proj } = await admin.from('arcapp_projects').select('label, site_name').eq('project_key', projectKey).maybeSingle()
  const label = (proj?.label as string) || BUILT_IN_LABELS[projectKey] || projectKey
  const site = proj?.site_name ? `${label} (${proj.site_name})` : label
  const appUrl = (req.headers.get('Origin') || Deno.env.get('ARCSITE_URL') || 'https://arc-app-umber.vercel.app').replace(/\/+$/, '')

  if (action === 'requested') {
    const { data: request } = await admin
      .from('arcapp_access_requests')
      .select('email, name, company, requested_role, note')
      .eq('email', callerEmail)
      .eq('project_key', projectKey)
      .maybeSingle()
    if (!request) return json({ error: 'No pending request found for you on this site.' }, 404)
    const { data: admins } = await admin.from('arcapp_project_members').select('email').eq('project_key', projectKey).eq('role', 'admin')
    const to = Array.from(new Set((admins ?? []).map((a) => String(a.email)))).join(',')
    if (!to) return json({ sent: false, error: `${site} has no admins to notify yet.` })
    const who = request.name ? `${request.name} (${request.email})` : request.email
    return json(
      await send({
        to,
        subject: `ArcSite access request for ${label}: ${request.email}`,
        lines: [
          `${who}${request.company ? ` from ${request.company}` : ''} has asked for ${request.requested_role === 'admin' ? 'admin' : 'editor'} access to ${site} in ArcSite.`,
          request.note ? `Their note: ${request.note}` : '',
          `Open ArcSite on ${label}, then Settings → Access → Pending requests to admit or decline it.`,
        ],
        link: appUrl,
        linkText: 'Open ArcSite',
        replyTo: request.email,
      }),
    )
  }

  const { data: isAdmin } = await caller.rpc('arcapp_is_project_admin', { p: projectKey })
  const { data: isCreator } = await caller.rpc('arcapp_is_project_creator')
  if (!isAdmin && !isCreator) return json({ error: `Only an admin of ${label} can do that.` }, 403)

  if (action === 'admitted' || action === 'invited') {
    const email = String(body.email ?? '').trim().toLowerCase()
    const { data: member } = await admin.from('arcapp_project_members').select('role').eq('email', email).eq('project_key', projectKey).maybeSingle()
    if (!member) return json({ error: `${email} isn't a member of ${label}.` }, 404)
    const role = member.role === 'admin' ? 'an admin' : 'an editor'
    return json(
      await send({
        to: email,
        subject: action === 'admitted' ? `ArcSite access to ${label} approved` : `You've been added to ${label} in ArcSite`,
        lines: [
          action === 'admitted' ? `Your request for ArcSite access to ${site} was approved.` : `${callerEmail} has given you access to ${site} in ArcSite.`,
          `You're ${role} on this site. Sign in with this email address (Google, or the emailed sign-in link) and pick ${label}.`,
        ],
        link: appUrl,
        linkText: 'Open ArcSite',
        replyTo: callerEmail,
      }),
    )
  }

  if (action === 'declined') {
    const requestId = String(body.requestId ?? '')
    const { data: request } = await admin.from('arcapp_access_requests').select('id, email').eq('id', requestId).eq('project_key', projectKey).maybeSingle()
    if (!request) return json({ error: 'That request is no longer pending.' }, 404)
    const { error: delErr } = await admin.from('arcapp_access_requests').delete().eq('id', requestId)
    if (delErr) return json({ error: delErr.message }, 500)
    const mail = await send({
      to: String(request.email),
      subject: `ArcSite access request for ${label}`,
      lines: [`Your request for ArcSite access to ${site} wasn't approved.`, `If you think this is a mistake, reply to this email to reach the site admin.`],
      link: appUrl,
      linkText: 'Open ArcSite',
      replyTo: callerEmail,
    })
    return json({ declined: true, ...mail })
  }

  return json({ error: `Unknown action "${action}".` }, 400)
})
