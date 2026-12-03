import { useSyncExternalStore } from 'react'

/**
 * Light or dark ("matte") theme, chosen per browser and kept in localStorage under the same key
 * the redesign uses. Dark is the default, matching how ArcSite has always looked. The header's
 * sun/moon button and the Settings theme picker share this store, so they never disagree.
 */
export type Theme = 'dark' | 'light'

const KEY = 'arcsite-theme'
const listeners = new Set<() => void>()

function read(): Theme {
  try {
    const v = window.localStorage.getItem(KEY)
    if (v === 'light' || v === 'dark') return v
  } catch {
    // localStorage unavailable: fall back to the default.
  }
  return 'dark'
}

let current: Theme = typeof window === 'undefined' ? 'dark' : read()

export function setTheme(t: Theme) {
  current = t
  try {
    window.localStorage.setItem(KEY, t)
  } catch {
    // Not persisted, but still applied for this visit.
  }
  listeners.forEach((l) => l())
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) {
      current = read()
      listeners.forEach((l) => l())
    }
  })
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const t = useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => current,
  )
  return [t, setTheme]
}

/** Class names for the `.as-root` element. */
export function themeClass(t: Theme) {
  return t === 'dark' ? 'matte' : 'lite'
}
