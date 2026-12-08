// google-drive — saves Joint Pack photos to Google Drive as the person who took them (ARC-638):
// each file is created by their own Google account, so Drive's history shows their email instead
// of the shared Apps Script account. Nothing else records who took a photo.
//
// How it works:
// - Each person clicks "Connect Google Drive" on the Joint Packs page once and approves access to
//   their Google Drive. Their refresh token is kept in arcapp_google_drive_accounts, which only this
//   function (service role) can read. The browser never sees a Google token.
// - Saving photos sends them here. This function uploads each one with that person's own Drive
//   access into Joint Pack Photos / <Asset>, replacing that side's earlier photo, and returns the
//   links. The browser then asks the Joint Pack Apps Script to write the links into the sheet.
// - The person's Google account needs edit access to the Joint Pack Photos folder (share it with
//   them, or with a Google Group they're in). If it doesn't have that, the upload is refused with
//   code 'no_folder_access' and the app shows that message; nothing is saved.
//
// Requests:
//   POST {action:'connect', returnTo}  signed-in user → { url } of Google's consent screen
//   GET  /google-drive/callback        Google redirects here after consent
//   POST {action:'status'}             signed-in user → whether they're connected
//   POST {action:'store', accessToken, refreshToken}
//                                      signed-in user, right after Google sign-in → keeps the Drive
//                                      access they approved there (ARC-640). Only works when this
//                                      function uses the same OAuth client as Supabase's Google
//                                      sign-in provider.
//   POST {action:'disconnect'}         signed-in user → revokes and forgets the token
//   POST {action:'upload', folderId, building, asset, jointPackNumber, photos:[{side, base64}]}
//                                      signed-in, connected user → { results:[{side,url}], folderUrl }
//
// Deploy with --no-verify-jwt, because Google's redirect to /callback carries no Supabase session.
// Every other action checks the caller's session itself (see getCaller).
//   supabase functions deploy google-drive --no-verify-jwt
// Secrets (the same OAuth client as google-tasks; add this function's callback URL to it):
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (APP_ORIGINS optional; see DEFAULT_APP_ORIGINS)

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
// Full Drive scope: the photos go into a folder someone else made, which the narrower drive.file
// scope can't see. Google only lets Workspace-internal OAuth apps use it without verification.
const SCOPES = 'openid email profile https://www.googleapis.com/auth/drive'
const DRIVE = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'
const STATE_MAX_AGE_MS = 15 * 60 * 1000
const SIDES = ['Top', 'Side', 'Bottom']

const env = (k: string) => (Deno.env.get(k) ?? '').trim()
const SUPABASE_URL = env('SUPABASE_URL')
const CLIENT_ID = env('GOOGLE_CLIENT_ID')
const CLIENT_SECRET = env('GOOGLE_CLIENT_SECRET')
// ArcSite addresses allowed to come back to after Google's approval screen. The first is the live
// site (also used for links back into ArcSite); the second covers Vercel preview deployments.
// An APP_ORIGINS secret, if set, replaces this list.
const DEFAULT_APP_ORIGINS = 'https://arc-app-umber.vercel.app,https://*-cbaldwin-oss-projects.vercel.app'
const APP_ORIGINS = (env('APP_ORIGINS') || DEFAULT_APP_ORIGINS)
  .split(',')
  .map((s) => s.trim().replace(/\/+$/, ''))
  .filter(Boolean)
const REDIRECT_URI = `${SUPABASE_URL}/functions/v1/google-drive/callback`

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } })
}

const admin = () => createClient(SUPABASE_URL, env('SUPABASE_SERVICE_ROLE_KEY'))

// ---------------------------------------------------------------------------
// who's calling
// ---------------------------------------------------------------------------

/** The signed-in ArcSite user's email (lowercased) and name, if they're on arcapp_authorized_users. */
async function getCaller(req: Request, db: SupabaseClient): Promise<{ email: string; name: string } | null> {
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!jwt) return null
  const { data, error } = await db.auth.getUser(jwt)
  const email = data?.user?.email?.toLowerCase()
  if (error || !email) return null
  const { data: row } = await db.from('arcapp_authorized_users').select('email, name').ilike('email', email).maybeSingle()
  return row ? { email, name: String(row.name || '') } : null
}

// ---------------------------------------------------------------------------
// signed OAuth state, so the callback knows which ArcSite user started it
// ---------------------------------------------------------------------------

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const enc = new TextEncoder()

async function hmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(CLIENT_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode('drive:' + data))))
}

async function makeState(email: string, returnTo: string): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify({ e: email, r: returnTo, t: Date.now() })))
  return `${payload}.${await hmac(payload)}`
}

async function readState(state: string): Promise<{ e: string; r: string } | null> {
  const [payload, sig] = state.split('.')
  if (!payload || !sig || (await hmac(payload)) !== sig) return null
  try {
    const parsed = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
    if (typeof parsed.e !== 'string' || Date.now() - Number(parsed.t) > STATE_MAX_AGE_MS) return null
    return { e: parsed.e, r: String(parsed.r ?? '') }
  } catch {
    return null
  }
}

/** Only send people back to an ArcSite origin listed in APP_ORIGINS ('*' matches any run of
 * characters, for Vercel preview URLs). Anything else goes to the first listed origin. */
function safeReturnOrigin(returnTo: string): string {
  let origin = ''
  try {
    origin = new URL(returnTo).origin
  } catch {
    /* fall through */
  }
  const ok = APP_ORIGINS.some((pattern) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`).test(origin))
  return ok ? origin : (APP_ORIGINS.find((o) => !o.includes('*')) ?? '')
}

// ---------------------------------------------------------------------------
// Google calls
// ---------------------------------------------------------------------------

class GoogleError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

async function tokenRequest(params: Record<string, string>): Promise<Record<string, string>> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, ...params }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new GoogleError(res.status, body.error === 'invalid_grant' ? 'invalid_grant' : body.error_description || body.error || `token ${res.status}`)
  return body
}

async function drive<T = Record<string, unknown>>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${DRIVE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  })
  if (res.status === 204) return {} as T
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new GoogleError(res.status, body?.error?.message || `Google Drive ${res.status}`)
  return body as T
}

/** Drive query string literal. */
const q = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`

/** Same name rules as the Apps Script: characters Drive names shouldn't contain become '-'. */
const clean = (s: string) => s.trim().replace(/[\\/:*?"<>|]/g, '-')

type DriveFile = { id: string; name: string; webViewLink?: string; capabilities?: { canTrash?: boolean } }

async function findChildren(token: string, parentId: string, name: string, folder: boolean): Promise<DriveFile[]> {
  const qs = new URLSearchParams({
    q: `${q(parentId)} in parents and name = ${q(name)} and trashed = false and mimeType ${folder ? '=' : '!='} 'application/vnd.google-apps.folder'`,
    fields: 'files(id,name,webViewLink,capabilities(canTrash))',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    pageSize: '20',
  })
  const res = await drive<{ files?: DriveFile[] }>(token, `/files?${qs}`)
  return res.files ?? []
}

async function getOrCreateFolder(token: string, parentId: string, name: string): Promise<DriveFile> {
  const found = await findChildren(token, parentId, name, true)
  if (found.length) return found[0]
  return drive<DriveFile>(token, '/files?supportsAllDrives=true&fields=id,name,webViewLink', {
    method: 'POST',
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] }),
  })
}

async function uploadJpeg(token: string, parentId: string, name: string, bytes: Uint8Array): Promise<DriveFile> {
  const boundary = 'arcsite' + crypto.randomUUID().replace(/-/g, '')
  const meta = JSON.stringify({ name, parents: [parentId], mimeType: 'image/jpeg' })
  const head = enc.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: image/jpeg\r\n\r\n`)
  const tail = enc.encode(`\r\n--${boundary}--`)
  const body = new Uint8Array(head.length + bytes.length + tail.length)
  body.set(head, 0)
  body.set(bytes, head.length)
  body.set(tail, head.length + bytes.length)
  const res = await fetch(`${UPLOAD}?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new GoogleError(res.status, out?.error?.message || `Drive upload ${res.status}`)
  return out as DriveFile
}

function decodeBase64(s: string): Uint8Array {
  const comma = s.indexOf(',')
  const raw = comma >= 0 && s.slice(0, comma).includes('base64') ? s.slice(comma + 1) : s
  const bin = atob(raw)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

// ---------------------------------------------------------------------------
// upload
// ---------------------------------------------------------------------------

type UploadBody = { folderId?: string; building?: string; asset?: string; jointPackNumber?: string; photos?: Array<{ side?: string; base64?: string }> }

async function upload(db: SupabaseClient, caller: { email: string }, body: UploadBody): Promise<Response> {
  const folderId = String(body.folderId ?? '').trim()
  const building = String(body.building ?? '').trim()
  const asset = String(body.asset ?? '').trim()
  const jp = String(body.jointPackNumber ?? '').trim()
  const photos = Array.isArray(body.photos) ? body.photos : []
  if (!folderId || !building || !asset || !jp || !photos.length) return json({ error: 'folderId, building, asset, jointPackNumber and photos are required.' }, 400)
  if (photos.some((p) => !SIDES.includes(String(p.side)))) return json({ error: 'Each photo needs a side of Top, Side or Bottom.' }, 400)

  const { data: acct } = await db.from('arcapp_google_drive_accounts').select('refresh_token, google_email').eq('email', caller.email).maybeSingle()
  if (!acct) return json({ error: 'Connect Google Drive first.', code: 'not_connected' }, 409)

  let token: string
  try {
    token = (await tokenRequest({ grant_type: 'refresh_token', refresh_token: acct.refresh_token })).access_token
  } catch (e) {
    const msg = e instanceof GoogleError && e.message === 'invalid_grant' ? 'Your Google Drive connection has expired or was removed. Connect Google Drive again.' : e instanceof Error ? e.message : String(e)
    await db.from('arcapp_google_drive_accounts').update({ last_error: msg }).eq('email', caller.email)
    return json({ error: msg, code: 'not_connected' }, 409)
  }

  // Can this Google account add files to the Joint Pack Photos folder?
  try {
    const root = await drive<{ capabilities?: { canAddChildren?: boolean } }>(token, `/files/${encodeURIComponent(folderId)}?supportsAllDrives=true&fields=capabilities(canAddChildren)`)
    if (!root.capabilities?.canAddChildren) throw new GoogleError(403, 'no add access')
  } catch (e) {
    if (e instanceof GoogleError && (e.status === 403 || e.status === 404)) {
      return json({ error: `Your Google account (${acct.google_email}) can't add files to the Joint Pack Photos folder. Ask the folder's owner to share it with you as an editor.`, code: 'no_folder_access' }, 403)
    }
    throw e
  }

  const groupName = clean([building, asset, jp].join(' - '))
  const assetFolder = await getOrCreateFolder(token, folderId, clean(asset))
  const results: Array<{ side: string; url: string }> = []
  const notes: string[] = []
  for (const p of photos) {
    const side = String(p.side)
    const fileName = `${groupName} - ${side}.jpg`
    // A retake replaces that side's earlier photo. Someone who can't trash the old one (it isn't
    // theirs, in a My Drive folder) leaves it in place; the sheet points at the new photo either way.
    for (const old of await findChildren(token, assetFolder.id, fileName, false)) {
      if (old.capabilities?.canTrash === false) {
        notes.push(`The earlier ${side} photo was left in the folder because your account can't remove it.`)
        continue
      }
      await drive(token, `/files/${encodeURIComponent(old.id)}?supportsAllDrives=true`, { method: 'PATCH', body: JSON.stringify({ trashed: true }) }).catch(() => {
        notes.push(`The earlier ${side} photo couldn't be removed.`)
      })
    }
    const file = await uploadJpeg(token, assetFolder.id, fileName, decodeBase64(String(p.base64 ?? '')))
    results.push({ side, url: `https://drive.google.com/file/d/${file.id}/view` })
  }
  await db.from('arcapp_google_drive_accounts').update({ last_used_at: new Date().toISOString(), last_error: null }).eq('email', caller.email)
  return json({ results, folderUrl: assetFolder.webViewLink ?? `https://drive.google.com/drive/folders/${assetFolder.id}`, notes })
}

// ---------------------------------------------------------------------------
// handlers
// ---------------------------------------------------------------------------

async function handleCallback(url: URL, db: SupabaseClient): Promise<Response> {
  const state = await readState(url.searchParams.get('state') ?? '')
  const back = (origin: string, params: Record<string, string>) =>
    new Response(null, { status: 302, headers: { Location: `${origin}/jointpacks?${new URLSearchParams(params)}` } })
  if (!state) return new Response('This Google Drive link has expired. Go back to ArcSite and click Connect again.', { status: 400 })
  const origin = safeReturnOrigin(state.r)
  if (!origin) return new Response('APP_ORIGINS is not set on the google-drive function.', { status: 500 })

  const code = url.searchParams.get('code')
  if (!code) return back(origin, { gdrive: 'error', reason: url.searchParams.get('error') === 'access_denied' ? 'You cancelled the Google approval.' : 'Google did not approve access.' })

  try {
    const tokens = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI })
    const claims = JSON.parse(atob((tokens.id_token ?? '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    const googleEmail = String(claims.email ?? '').toLowerCase()
    if (googleEmail !== state.e) {
      return back(origin, { gdrive: 'error', reason: `You approved access as ${googleEmail || 'another account'}, but you're signed in to ArcSite as ${state.e}. Connect with ${state.e}.` })
    }
    if (!String(tokens.scope ?? '').includes('https://www.googleapis.com/auth/drive')) {
      return back(origin, { gdrive: 'error', reason: 'Google Drive access was not approved. Connect again and tick the Google Drive box.' })
    }
    if (!tokens.refresh_token) return back(origin, { gdrive: 'error', reason: 'Google did not return offline access. Try connecting again.' })
    const up = await db.from('arcapp_google_drive_accounts').upsert({
      email: state.e,
      google_email: googleEmail,
      refresh_token: tokens.refresh_token,
      connected_at: new Date().toISOString(),
      last_error: null,
    })
    if (up.error) throw new Error(up.error.message)
    return back(origin, { gdrive: 'connected' })
  } catch (e) {
    return back(origin, { gdrive: 'error', reason: e instanceof Error ? e.message : String(e) })
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  const url = new URL(req.url)
  const db = admin()

  if (req.method === 'GET' && url.pathname.endsWith('/callback')) return handleCallback(url, db)
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  let body: { action?: string; returnTo?: string } & UploadBody = {}
  try {
    body = await req.json()
  } catch {
    /* empty body */
  }
  const configured = Boolean(CLIENT_ID && CLIENT_SECRET && APP_ORIGINS.length)

  const caller = await getCaller(req, db)
  if (!caller) return json({ error: 'Sign in to ArcSite first.' }, 401)

  try {
    switch (body.action) {
      case 'status': {
        const { data } = await db.from('arcapp_google_drive_accounts').select('google_email, last_error').eq('email', caller.email).maybeSingle()
        return json({ configured, connected: Boolean(data), googleEmail: data?.google_email ?? null, lastError: data?.last_error ?? null })
      }
      case 'connect': {
        if (!configured) return json({ error: "Google Drive isn't set up yet (the google-drive function needs the GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET secrets)." }, 400)
        const params = new URLSearchParams({
          client_id: CLIENT_ID,
          redirect_uri: REDIRECT_URI,
          response_type: 'code',
          scope: SCOPES,
          access_type: 'offline',
          prompt: 'consent',
          login_hint: caller.email,
          state: await makeState(caller.email, String(body.returnTo ?? '')),
        })
        return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params}` })
      }
      case 'store': {
        // The tokens come from the browser, so check them with Google before keeping anything:
        // issued to this app, for this person, with Drive access.
        if (!configured) return json({ error: 'Google Drive is not configured.', code: 'unavailable' }, 409)
        const accessToken = String((body as { accessToken?: string }).accessToken ?? '')
        const refreshToken = String((body as { refreshToken?: string }).refreshToken ?? '')
        if (!accessToken || !refreshToken) return json({ error: 'accessToken and refreshToken are required.' }, 400)
        const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`)
        const info = (await res.json().catch(() => ({}))) as { aud?: string; email?: string; scope?: string }
        if (!res.ok) return json({ error: 'Google did not accept the sign-in token.' }, 400)
        if (info.aud !== CLIENT_ID) return json({ error: "Google sign-in uses a different OAuth client than this function's GOOGLE_CLIENT_ID.", code: 'client_mismatch' }, 409)
        if (String(info.email ?? '').toLowerCase() !== caller.email) return json({ error: 'That Google account is not the one signed in to ArcSite.' }, 403)
        if (!String(info.scope ?? '').split(' ').includes('https://www.googleapis.com/auth/drive')) return json({ ok: false, skipped: 'Drive access was not approved.' })
        // The refresh token must belong to the same grant; a refresh proves it works.
        await tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken })
        const up = await db.from('arcapp_google_drive_accounts').upsert({
          email: caller.email,
          google_email: caller.email,
          refresh_token: refreshToken,
          connected_at: new Date().toISOString(),
          last_error: null,
        })
        if (up.error) throw new Error(up.error.message)
        return json({ ok: true })
      }
      case 'disconnect': {
        const { data: acct } = await db.from('arcapp_google_drive_accounts').select('refresh_token').eq('email', caller.email).maybeSingle()
        if (acct) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(acct.refresh_token)}`, { method: 'POST' }).catch(() => {})
        await db.from('arcapp_google_drive_accounts').delete().eq('email', caller.email)
        return json({ ok: true })
      }
      case 'upload': {
        // Not set up yet: ArcSite keeps saving through the Apps Script, as before ARC-638.
        if (!configured) return json({ error: 'Google Drive is not configured.', code: 'unavailable' }, 409)
        return await upload(db, caller, body)
      }
      default:
        return json({ error: 'Unknown action' }, 400)
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500)
  }
})
