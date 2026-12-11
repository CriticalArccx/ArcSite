/*
 * ARC-716: lets ArcSite open with no connection, so joint pack photos can be taken offline.
 *
 * Only this site's own files are handled; Supabase, Google and Apps Script requests pass straight
 * through. Pages load from the network first (so a new deploy shows up as soon as there's signal)
 * and fall back to the copy kept here. The built JS/CSS in /assets has a hash in every file name,
 * so it's kept once and served from here.
 */
const CACHE = 'arcsite-shell-v1'

async function precache() {
  const cache = await caches.open(CACHE)
  const res = await fetch('/', { cache: 'no-store' })
  if (!res.ok) return
  const html = await res.clone().text()
  await cache.put('/', res)
  // The script and stylesheets the page loads, plus the icons and manifest.
  const urls = new Set(['/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/favicon-32.png', '/apple-touch-icon.png'])
  for (const m of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) urls.add(m[1])
  await Promise.all(
    Array.from(urls).map((u) =>
      fetch(u)
        .then((r) => (r.ok ? cache.put(u, r) : undefined))
        .catch(() => undefined),
    ),
  )
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().catch(() => undefined).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

/** Keeps the assets this page uses and drops those of older builds. */
async function syncAssets(cache, html) {
  const wanted = new Set(Array.from(html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g), (m) => m[1]))
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname
    if (path.startsWith('/assets/') && !wanted.has(path) && !/\/assets\/jszip/i.test(path)) await cache.delete(req)
  }
  for (const u of wanted) {
    if (!(await cache.match(u))) await fetch(u).then((r) => r.ok && cache.put(u, r)).catch(() => undefined)
  }
}

/** Weak site Wi-Fi can leave a request hanging instead of failing: after this, use the kept copy. */
const PAGE_TIMEOUT_MS = 6000

async function networkFirstPage(request) {
  const cache = await caches.open(CACHE)
  const network = fetch(request).then(async (res) => {
    if (res.ok) {
      // Every route is the same single page; keep the latest copy under '/'.
      await cache.put('/', res.clone())
      res
        .clone()
        .text()
        .then((html) => syncAssets(cache, html))
        .catch(() => undefined)
    }
    return res
  })
  const timeout = new Promise((resolve) => setTimeout(resolve, PAGE_TIMEOUT_MS)).then(() => cache.match('/'))
  try {
    const first = await Promise.race([network, timeout])
    return first || (await network)
  } catch (err) {
    const kept = await cache.match('/')
    if (kept) return kept
    throw err
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(request)
  if (hit) return hit
  const res = await fetch(request)
  if (res.ok) await cache.put(request, res.clone())
  return res
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(request)
  const fresh = fetch(request)
    .then((res) => {
      if (res.ok) cache.put(request, res.clone())
      return res
    })
    .catch(() => undefined)
  return hit || (await fresh) || Response.error()
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname === '/sw.js') return
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstPage(request))
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request))
  } else {
    event.respondWith(staleWhileRevalidate(request))
  }
})
