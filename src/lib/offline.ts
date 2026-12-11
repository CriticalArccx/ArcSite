/**
 * ARC-716: small helpers for working without a connection.
 *
 * - isNetworkError: tells "couldn't reach the server" apart from a real error the server sent back,
 *   so only the first kind is kept for later instead of being reported as a failure.
 * - cachedLoad: runs a loader and keeps its last good answer in localStorage; when the network is
 *   down it hands back that copy instead of failing. Used for the few reads the joint pack screen
 *   needs to open offline (settings, the joint pack list, the sign-in authorization check).
 */

const NETWORK_MESSAGE = /failed to fetch|load failed|networkerror|network request failed|network error|fetch failed|failed to send a request|the internet connection appears to be offline|err_internet_disconnected|timed? ?out/i

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

export function isNetworkError(err: unknown): boolean {
  if (isOffline()) return true
  if (err instanceof TypeError) return true
  const name = err instanceof Error ? err.name : ''
  if (/FetchError|AbortError|TimeoutError/.test(name)) return true
  const message = err instanceof Error ? err.message : String(err ?? '')
  return NETWORK_MESSAGE.test(message)
}

const CACHE_PREFIX = 'arcsite:offline:'

export function readCache<T>(key: string): { value: T; at: number } | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { value: T; at: number }
    return parsed && typeof parsed.at === 'number' ? parsed : null
  } catch {
    return null
  }
}

export function writeCache(key: string, value: unknown): void {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ value, at: Date.now() }))
  } catch {
    // Full or blocked storage: the app still works online, it just can't open offline.
  }
}

/**
 * Runs `load`; on success keeps the result, on a network failure returns the kept copy (with the
 * time it was saved) and otherwise rethrows.
 */
export async function cachedLoad<T>(key: string, load: () => Promise<T>): Promise<{ value: T; cachedAt: number | null }> {
  try {
    const value = await load()
    writeCache(key, value)
    return { value, cachedAt: null }
  } catch (err) {
    if (isNetworkError(err)) {
      const kept = readCache<T>(key)
      if (kept) return { value: kept.value, cachedAt: kept.at }
    }
    throw err
  }
}
