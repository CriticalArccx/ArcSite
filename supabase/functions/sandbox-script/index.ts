// sandbox-script — the SANDBOX project's backend (ARC-777).
//
// SANDBOX is a normal ArcSite project: an arcapp_projects row, its own SANDBOX* tables and
// arcapp_* rows in Supabase, access through People like any other project. What it doesn't have
// yet is a LaunchPad Google Sheet + Apps Script, so this function stands in for one. Its URL is
// the project's launchpad_projects.google_script_url (and the Joint Pack / NETA / Equipment
// Tracker script URLs in arcapp_settings, told apart by ?script=…). It answers the same actions,
// in the same shapes, as the real scripts — see supabase/sandbox-project.sql and api.ts. To move
// SANDBOX onto a real Apps Script later, point those URLs at it; nothing in ArcSite changes.
//
// The data an Apps Script would keep in its Sheet (checklists, issues, asset attributes, joint
// packs, NETA) lives in arcapp_sandbox_store. Photos go to the public `sandbox-files` bucket.
// OCR is simulated (no Google Vision). Nothing is sent to CxAlloy, Drive, Chat or email.
//
// `reset` (POST {action:'reset', today}) rewrites all of SANDBOX's sample data. It needs a
// signed-in ArcSite admin who can open SANDBOX; every other action is open, like an Apps Script
// web app.
//
// Deploy: npx supabase functions deploy sandbox-script --no-verify-jwt
// (no JWT check at the gateway: ArcSite calls script URLs with a plain fetch, as for Apps Script)

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'
import { buildSeed, type Row } from './seed.ts'

const P = 'SANDBOX'
const BUCKET = 'sandbox-files'
const STORE = 'arcapp_sandbox_store'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

const admin = (): SupabaseClient => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

// ---------------------------------------------------------------------------------------------
// Store: one jsonb array per collection, standing in for the Sheet tabs.
async function load(db: SupabaseClient, key: string): Promise<Row[]> {
  const { data, error } = await db.from(STORE).select('value').eq('key', key).maybeSingle()
  if (error) throw new Error(error.message)
  return Array.isArray(data?.value) ? (data!.value as Row[]) : []
}
async function save(db: SupabaseClient, key: string, value: Row[]) {
  const { error } = await db.from(STORE).upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' })
  if (error) throw new Error(error.message)
}

/** Stores a base64 data URL in the public bucket and returns its URL. */
async function storePhoto(db: SupabaseClient, path: string, dataUrl: string): Promise<string> {
  const m = /^data:([^;]+);base64,(.*)$/s.exec(dataUrl)
  if (!m) return ''
  const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0))
  const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType: m[1], upsert: true })
  if (error) throw new Error(error.message)
  return db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
}

const safe = (s: unknown) => String(s ?? '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'x'
const csv = (v: unknown) =>
  String(v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

/** No Google Vision here, so OCR makes up a plausible value for the attribute. */
function fakeOcr(attribute: string): string {
  const a = attribute.toLowerCase()
  const rnd = (n: number) => Math.floor(Math.random() * n)
  if (a.includes('serial')) return `SN${100000 + rnd(900000)}`
  if (a.includes('model')) return `MX-${1000 + rnd(9000)}`
  if (a.includes('manufacturer') || a.includes('make')) return ['ASCO', 'Eaton', 'Vertiv', 'Schneider'][rnd(4)]
  if (a.includes('volt')) return ['480V', '208V', '277V'][rnd(3)]
  if (a.includes('amp')) return `${(1 + rnd(8)) * 100}A`
  if (a.includes('phase')) return '3'
  if (a.includes('freq') || a.includes('hz')) return '60 Hz'
  if (a.includes('date')) return new Date().toISOString().slice(0, 10)
  return `Scanned ${attribute}`
}

// ---------------------------------------------------------------------------------------------
// The shared LaunchPad script: CxAlloy reads + Asset Attributes.
async function launchpad(db: SupabaseClient, action: string, q: URLSearchParams, b: Row): Promise<Response> {
  switch (action) {
    case 'getCxAlloySettings':
      return json({ status: 'ok', data: await load(db, 'cx_settings') })
    case 'getPeople':
      return json({ status: 'ok', data: await load(db, 'cx_people') })
    case 'getChecklists':
    case 'getIssues': {
      const rows = await load(db, action === 'getChecklists' ? 'cx_checklists' : 'cx_issues')
      const want = csv(q.get('status'))
      return json({ status: 'ok', data: want.length ? rows.filter((r) => want.includes(String(r.status))) : rows })
    }
    case 'getEquipmentAttributes':
      return json({ status: 'ok', data: await load(db, 'attributes') })
    case 'saveAttributes': {
      const rows = await load(db, 'attributes')
      const row = rows.find((r) => String(r['Asset Name']) === String(b.assetName))
      if (!row) return json({ success: false, error: `Asset ${String(b.assetName)} not found`, debug: [] })
      for (const c of (b.changes as Array<{ attribute: string; newValue: string }>) ?? []) row[c.attribute] = c.newValue
      await save(db, 'attributes', rows)
      return json({ success: true, debug: ['✅ Sandbox attributes updated (nothing sent to CxAlloy).'] })
    }
    case 'saveImageOnly': {
      const fileName = `${safe(b.scanType || 'Scan')}_${String(Date.now()).slice(-6)}.jpg`
      await storePhoto(db, `attributes/${safe(b.assetName)}/${fileName}`, String(b.image ?? ''))
      return json({ success: true, fileName })
    }
    case 'ocrImage': {
      const text = fakeOcr(String(b.attributeName ?? ''))
      const scans = await load(db, 'attribute_scans')
      scans.push({ scan_date: new Date().toISOString(), asset_name: b.assetName, attribute_name: b.attributeName, photo_name: b.photoName, scanned_value: text })
      await save(db, 'attribute_scans', scans.slice(-500))
      return json({ success: true, text })
    }
    default:
      return json({ status: 'error', error: `Sandbox: unknown action "${action}"` })
  }
}

async function jointPack(db: SupabaseClient, action: string, b: Row): Promise<Response> {
  const rows = await load(db, 'jp_rows')
  if (action === 'getJointPackData') {
    const { data } = await db.from(`${P}dropdownoptions`).select('Assets').not('Assets', 'is', null)
    const assets = Array.from(new Set((data ?? []).map((r: Row) => String(r.Assets)))).sort()
    return json({ rows, assets })
  }
  if (action === 'recordPhotos' || action === 'logPhotos') {
    const same = (r: Row) => r.building === b.building && r.asset === b.asset && r.jointPackNumber === b.jointPackNumber
    let row = rows.find(same)
    if (!row) {
      row = { row: rows.reduce((m, r) => Math.max(m, Number(r.row) || 0), 1) + 1, building: b.building, asset: b.asset, jointPackNumber: b.jointPackNumber, topUrl: '', sideUrl: '', bottomUrl: '' }
      rows.push(row)
    }
    const results: Array<{ side: string; url: string }> = []
    for (const p of (b.photos as Array<{ side: string; url?: string; base64?: string }>) ?? []) {
      const url = p.url || (await storePhoto(db, `jointpack/${safe(b.asset)}/${safe(b.jointPackNumber)}_${safe(p.side)}_${Date.now()}.jpg`, String(p.base64 ?? '')))
      row[p.side === 'Top' ? 'topUrl' : p.side === 'Side' ? 'sideUrl' : 'bottomUrl'] = url
      results.push({ side: p.side, url })
    }
    await save(db, 'jp_rows', rows)
    return json({ status: 'ok', results })
  }
  return json({ status: 'error', error: `Sandbox: unknown action "${action}"` })
}

async function neta(db: SupabaseClient, action: string, b: Row): Promise<Response> {
  if (action === 'getNetaData') {
    return json({ syncedAt: new Date().toISOString(), submissions: await load(db, 'neta_submissions'), returnedFiles: await load(db, 'neta_returned') })
  }
  if (action === 'updateNetaField') {
    const key = b.tab === 'Returned Files' ? 'neta_returned' : 'neta_submissions'
    const rows = await load(db, key)
    const row = rows.find((r) => Number(r.row) === Number(b.row))
    if (!row) return json({ success: false, error: 'Row not found' })
    if (b.expectedDocumentName && row.documentName !== b.expectedDocumentName) return json({ success: false, error: 'The sheet changed. Reload and try again.' })
    row[String(b.field)] = b.value
    await save(db, key, rows)
    return json({ success: true })
  }
  return json({ success: false, error: `Sandbox: unknown action "${action}"` })
}

// ---------------------------------------------------------------------------------------------
// Reset: rewrite every piece of SANDBOX sample data.

async function reset(req: Request, b: Row): Promise<Response> {
  const url = Deno.env.get('SUPABASE_URL')!
  const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const [{ data: isAdmin }, { data: allowed }, { data: who }] = await Promise.all([caller.rpc('is_arcapp_admin'), caller.rpc('arcapp_user_allowed_project', { p: P }), caller.auth.getUser()])
  if (!isAdmin || !allowed || !who?.user?.email) return json({ error: 'Only an ArcSite admin with access to SANDBOX can reset its sample data.' }, 403)

  const db = admin()
  const email = who.user.email.toLowerCase()
  const meta = (who.user.user_metadata ?? {}) as Record<string, string>
  const seed = buildSeed({ today: String(b.today ?? ''), owner: email, ownerName: meta.full_name || meta.name || email, scriptUrl: `${url}/functions/v1/sandbox-script` })
  const problems: string[] = []
  const note = (where: string, e: { message: string } | null) => e && problems.push(`${where}: ${e.message}`)

  // Empties the SANDBOX* tables and SANDBOX's arcapp_* rows (settings and Pre-Arc are kept).
  // See arcapp_sandbox_clear() in supabase/sandbox-project.sql.
  const cleared = await db.rpc('arcapp_sandbox_clear')
  if (cleared.error) return json({ error: `Couldn't clear the sample data: ${cleared.error.message}` }, 500)

  for (const [key, rows] of Object.entries(seed)) {
    if (key.startsWith('__')) {
      try {
        await save(db, key.slice(2), rows)
      } catch (e) {
        problems.push(`${key}: ${(e as Error).message}`)
      }
      continue
    }
    if (!rows.length) continue
    if (key === 'arcapp_settings') {
      note(key, (await db.from(key).upsert(rows, { onConflict: 'project_key,setting_key' })).error)
    } else if (key === 'launchpad_equipment_tracker_config') {
      note(key, (await db.from(key).upsert(rows, { onConflict: 'project_key' })).error)
    } else if (key === 'arcapp_workflows') {
      // `name` only exists once workflow-names.sql has run; fall back to inserting without it.
      let { error } = await db.from(key).insert(rows)
      if (error && /name/.test(error.message)) ({ error } = await db.from(key).insert(rows.map(({ name: _n, ...r }) => r)))
      note(key, error)
    } else {
      note(key, (await db.from(key).insert(rows)).error)
    }
  }
  await save(db, 'attribute_scans', [])
  return json({ ok: problems.length === 0, problems, resetAt: new Date().toISOString() })
}

// ---------------------------------------------------------------------------------------------
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const q = new URL(req.url).searchParams
    let b: Row = {}
    if (req.method === 'POST') {
      try {
        b = JSON.parse(await req.text())
      } catch {
        b = {}
      }
    }
    const action = String(q.get('action') ?? b.action ?? '')
    if (action === 'reset') return await reset(req, b)

    const db = admin()
    switch (q.get('script') ?? 'launchpad') {
      case 'launchpad':
        return await launchpad(db, action, q, b)
      case 'jointpack':
        return await jointPack(db, action, b)
      case 'neta':
        return await neta(db, action, b)
      case 'eqtracker':
        // Phase Rules are saved to Supabase by ArcSite; a real tracker script would re-evaluate here.
        return json({ success: true })
      default:
        return json({ status: 'error', error: 'Sandbox: unknown script' }, 404)
    }
  } catch (e) {
    return json({ status: 'error', success: false, error: (e as Error).message }, 500)
  }
})
