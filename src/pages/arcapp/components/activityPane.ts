import { useSyncExternalStore } from 'react'

/**
 * Where the Activity details should render. The Activities screen registers its right-hand
 * `.drawer-pane` here (as in the design); while it's registered, ActivityDrawer (rendered by
 * AppShell, so it can also open from the Dashboard) portals into that pane instead of opening the
 * overlay drawer.
 */
let slot: HTMLElement | null = null
const listeners = new Set<() => void>()

export function setActivityPaneSlot(el: HTMLElement | null) {
  if (slot === el) return
  slot = el
  listeners.forEach((l) => l())
}

export function useActivityPaneSlot(): HTMLElement | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => slot,
    () => null,
  )
}
