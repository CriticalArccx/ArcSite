import { useEffect, useState, useCallback, useRef } from 'react'
import type { User as SupabaseUser } from '@supabase/supabase-js'
import { supabase } from './supabaseClient'
import type { UserRole } from './api'
import { CURRENT_PROJECT, PROJECTS, isProjectKey, setCurrentProject } from './project'
import type { ProjectKey } from './project'
import { isNetworkError, readCache, writeCache } from './offline'
import { loadProjectRegistry } from './projectRegistry'

/**
 * Google sign-in options. ARC-644: Google Drive isn't asked for at sign-in for now, and no Google
 * tokens are stored; Joint Pack photos save with the fallback account's Drive (see the
 * google-drive function). To ask again, add `scopes: 'https://www.googleapis.com/auth/drive'` and
 * `queryParams: { access_type: 'offline', include_granted_scopes: 'true' }`, and hand
 * session.provider_refresh_token to storeGoogleDriveFromSignIn after sign-in (ARC-640/642/643).
 */
function googleSignInOptions() {
  return { redirectTo: window.location.origin }
}

/** Set once per browser session (sessionStorage, not localStorage — cleared when the tab/browser
 * closes, not just on sign-out) after someone confirms which project to work in via
 * ProjectPickerPage. Lets a mid-session project switch (which reloads the page via
 * setCurrentProject) or a plain page refresh skip straight back into the app instead of asking
 * again — "every sign-in" means once per real sign-in, not once per reload. */
const PROJECT_CONFIRMED_KEY = 'arcapp_project_confirmed'

function hasConfirmedProjectThisSession(): boolean {
  try {
    return sessionStorage.getItem(PROJECT_CONFIRMED_KEY) === '1'
  } catch {
    return false
  }
}

export type CurrentUser = {
  id: string
  email: string
  firstName: string
  lastName: string
  /** Display name — from arcapp_authorized_users if an admin set one, else Google's profile name, else the email. */
  name: string
  /** ARC-838: this person's role on the CURRENT site (arcapp_project_members.role). 'admin' can
   * edit this site's Settings and manage who has access to it; 'editor' can't. Roles are per site,
   * like LaunchPad: someone can be an admin on one site and an editor on another. */
  role: UserRole
  /** The sites this person is a member of (never "all sites"). Topbar's switcher and the project
   * picker list only these; RLS enforces the same thing (arcapp_user_allowed_project() in
   * supabase/site-access.sql). */
  allowedProjects: ProjectKey[]
  /** Their role on each of those sites. */
  siteRoles: Record<ProjectKey, UserRole>
}

/** ARC-838: signed in, but not a member of any site yet — AppShell shows RequestAccessPage. */
export type NeedsAccess = { email: string; name: string }

type Membership = { project_key: string; role: string }
type AuthRow = { name: string; memberships: Membership[] }

/** True when Supabase says the table isn't there (site-access.sql not applied yet). */
function isMissingTable(err: { code?: string; message: string }): boolean {
  return err.code === '42P01' || err.code === 'PGRST205' || /does not exist|schema cache|could not find the table/i.test(err.message)
}

/**
 * This person's name and site memberships. Reads arcapp_project_members (ARC-838). Until
 * site-access.sql has been applied it falls back to the old single-row arcapp_authorized_users
 * model, turning "all projects" into every known site, so the app keeps working either way.
 */
async function loadAccess(email: string): Promise<AuthRow | null> {
  const [members, person] = await Promise.all([
    supabase.from('arcapp_project_members').select('project_key, role').eq('email', email),
    supabase.from('arcapp_authorized_users').select('name, role, allowed_projects').ilike('email', email).limit(1).maybeSingle(),
  ])
  const p = person.data as { name: string | null; role: string | null; allowed_projects: string[] | null } | null
  if (!members.error) return { name: p?.name ?? '', memberships: (members.data ?? []) as Membership[] }
  if (!isMissingTable(members.error)) throw new Error(members.error.message)
  if (person.error) throw new Error(person.error.message)
  if (!p) return { name: '', memberships: [] }
  const keys = Array.isArray(p.allowed_projects) ? p.allowed_projects : PROJECTS.map((x) => x.key)
  return { name: p.name ?? '', memberships: keys.map((k) => ({ project_key: k, role: p.role ?? 'editor' })) }
}

function toRawUser(u: SupabaseUser | null): { id: string; email: string; firstName: string; lastName: string; googleName: string } | null {
  if (!u || !u.email) return null
  const meta = (u.user_metadata ?? {}) as Record<string, unknown>
  const googleName = typeof meta['full_name'] === 'string' ? (meta['full_name'] as string) : typeof meta['name'] === 'string' ? (meta['name'] as string) : ''
  return {
    id: u.id,
    email: u.email,
    firstName: typeof meta['first_name'] === 'string' ? (meta['first_name'] as string) : '',
    lastName: typeof meta['last_name'] === 'string' ? (meta['last_name'] as string) : '',
    googleName,
  }
}

/**
 * ARC-716: the signed-in user from the session supabase-js keeps in localStorage. Offline, once
 * the access token has expired, supabase-js can't refresh it and reports no session, but it keeps
 * the stored one (it only deletes it on sign-out or when the server rejects it). While that stored
 * session is there the person hasn't been signed out, so the app stays open; the token refreshes
 * on its own when the connection is back.
 */
function storedSessionUser(): SupabaseUser | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) ?? ''
      if (!/^sb-.+-auth-token$/.test(key)) continue
      const parsed = JSON.parse(localStorage.getItem(key) ?? 'null') as { user?: SupabaseUser; currentSession?: { user?: SupabaseUser } } | null
      const u = parsed?.user ?? parsed?.currentSession?.user ?? null
      if (u?.email) return u
    }
  } catch {
    // Unreadable storage: treat as signed out.
  }
  return null
}

/**
 * Replaces Retool's platform-provided `useCurrentUser`. Retool used to inject the signed-in
 * user's session automatically; here we use Supabase Auth directly.
 *
 * Sign-in is gated: after ANY successful auth (Google or the magic-link fallback), this reads the
 * signed-in email's site memberships (arcapp_project_members, ARC-838). Someone on no site stays
 * signed in but only gets `needsAccess` (RequestAccessPage), like LaunchPad's access request; they
 * see the app once a site admin admits them. See supabase/site-access.sql.
 */
/** What ProjectPickerPage needs to render — exposed by the hook whenever someone who's allowed
 * into more than one project hasn't yet confirmed one this session (see PROJECT_CONFIRMED_KEY). */
export type ProjectChoice = { options: ProjectKey[]; defaultKey: ProjectKey }

type PendingUser = { base: NonNullable<ReturnType<typeof toRawUser>>; name: string; siteRoles: Record<ProjectKey, UserRole> }

export function useCurrentUser(): {
  user: CurrentUser | null
  loading: boolean
  /** Set when a sign-in succeeded at the Supabase Auth level but the email isn't authorized — cleared on the next sign-in attempt or sign-out. */
  authError: string | null
  /** Non-null exactly when ProjectPickerPage should be shown instead of either SignInPage or the
   * app shell — someone authorized for more than one project who hasn't picked one this session yet. */
  projectChoice: ProjectChoice | null
  /** Non-null when the signed-in person isn't on any site yet (ARC-838). */
  needsAccess: NeedsAccess | null
  /** Call with the chosen project key. Picking anything other than CURRENT_PROJECT reloads the
   * page (via setCurrentProject); picking CURRENT_PROJECT itself just continues into the app
   * shell without a reload. Either way, this session won't be asked again (see PROJECT_CONFIRMED_KEY) */
  confirmProject: (key: ProjectKey) => void
  signInWithGoogle: () => Promise<{ error: string | null }>
  signInWithEmail: (email: string) => Promise<{ error: string | null }>
  signOut: () => Promise<void>
  clearAuthError: () => void
} {
  const [user, setUser] = useState<CurrentUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState<string | null>(null)
  const [projectChoice, setProjectChoice] = useState<ProjectChoice | null>(null)
  const [needsAccess, setNeedsAccess] = useState<NeedsAccess | null>(null)
  // Guards against the SIGNED_OUT event we trigger ourselves (below) re-entering this same check.
  const checking = useRef(false)
  const pendingRef = useRef<PendingUser | null>(null)

  // Used by both the normal sign-in path and confirmProject (picking the already-current project
  // from ProjectPickerPage, which doesn't need a reload) — kept as one function so the two paths
  // can't drift apart on what "finishing" sign-in actually means.
  const finish = useCallback(({ base, name, siteRoles }: PendingUser) => {
    const allowed = Object.keys(siteRoles)
    // Signed in fine, but the project this browser last had selected (CURRENT_PROJECT, read from
    // localStorage at module load — see project.ts) isn't one this person can reach. Rather than
    // showing them someone else's project, switch them straight into one they can — setCurrentProject
    // reloads the page, so this request's `user`/`loading` state doesn't need settling; the reload
    // re-runs this whole check against the new project.
    if (!allowed.includes(CURRENT_PROJECT)) {
      setCurrentProject(allowed[0])
      return
    }
    setAuthError(null)
    setProjectChoice(null)
    setNeedsAccess(null)
    setUser({
      id: base.id,
      email: base.email,
      firstName: base.firstName,
      lastName: base.lastName,
      name: name || base.googleName || `${base.firstName} ${base.lastName}`.trim() || base.email,
      role: siteRoles[CURRENT_PROJECT] ?? 'editor',
      allowedProjects: allowed,
      siteRoles,
    })
    setLoading(false)
  }, [])

  useEffect(() => {
    let cancelled = false

    async function applySession(rawUser: SupabaseUser | null) {
      const base = toRawUser(rawUser ?? storedSessionUser())
      if (!base) {
        if (!cancelled) setUser(null)
        if (!cancelled) setProjectChoice(null)
        if (!cancelled) setNeedsAccess(null)
        if (!cancelled) setLoading(false)
        return
      }
      if (checking.current) return
      checking.current = true
      try {
        const email = base.email.toLowerCase().trim()
        // ARC-756: projects added in ArcSite load alongside, so memberships can name them.
        const [res] = await Promise.allSettled([loadAccess(email), loadProjectRegistry()])
        if (cancelled) return
        // ARC-716: offline, use the last answer this device got for this person.
        const authKey = `site-access:${email}`
        let found: AuthRow
        if (res.status === 'rejected') {
          const err = res.reason instanceof Error ? res.reason : new Error(String(res.reason))
          const kept = isNetworkError(err) ? readCache<AuthRow>(authKey) : null
          if (!kept) throw err
          found = kept.value
        } else {
          found = res.value ?? { name: '', memberships: [] }
          writeCache(authKey, found)
        }
        const siteRoles: Record<ProjectKey, UserRole> = {}
        for (const m of found.memberships) if (isProjectKey(m.project_key)) siteRoles[m.project_key] = m.role === 'admin' ? 'admin' : 'editor'
        const choices = PROJECTS.map((p) => p.key).filter((k) => k in siteRoles)

        // ARC-838: not on any site yet. Stay signed in and ask for access, like LaunchPad.
        if (choices.length === 0) {
          setAuthError(null)
          setUser(null)
          setProjectChoice(null)
          setNeedsAccess({ email: base.email, name: found.name || base.googleName })
          setLoading(false)
          return
        }

        if (choices.length > 1 && !hasConfirmedProjectThisSession()) {
          setAuthError(null)
          setNeedsAccess(null)
          pendingRef.current = { base, name: found.name, siteRoles }
          setProjectChoice({ options: choices, defaultKey: choices.includes(CURRENT_PROJECT) ? CURRENT_PROJECT : choices[0] })
          setLoading(false)
          return
        }

        finish({ base, name: found.name, siteRoles })
      } catch (err) {
        if (cancelled) return
        setAuthError('Could not verify authorization: ' + (err instanceof Error ? err.message : String(err)))
        setUser(null)
        setLoading(false)
      } finally {
        checking.current = false
      }
    }

    supabase.auth.getSession().then(({ data }) => void applySession(data.session?.user ?? null))
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      void applySession(session?.user ?? null)
    })

    return () => {
      cancelled = true
      sub.subscription.unsubscribe()
    }
  }, [finish])

  const confirmProject = useCallback(
    (key: ProjectKey) => {
      try {
        sessionStorage.setItem(PROJECT_CONFIRMED_KEY, '1')
      } catch {
        // Private browsing etc. — worst case this asks again next reload, not a functional break.
      }
      if (key !== CURRENT_PROJECT) {
        setCurrentProject(key) // Reloads the page; PROJECT_CONFIRMED_KEY is already set by then.
        return
      }
      // Same project as already current — no reload needed, just hand off from the picker
      // straight into the app shell.
      if (pendingRef.current) {
        const pending = pendingRef.current
        pendingRef.current = null
        finish(pending)
      }
    },
    [finish],
  )

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null)
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: googleSignInOptions() })
    return { error: error?.message ?? null }
  }, [])

  const signInWithEmail = useCallback(async (email: string) => {
    setAuthError(null)
    // Without emailRedirectTo this fell back to the shared Supabase project's default Site URL
    // — which is LaunchPad's, since this project is shared with it — landing the magic-link
    // click there instead of back in ArcSite. Google sign-in already passed its own redirectTo
    // (see signInWithGoogle above); this was the one place it was missing.
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin },
    })
    return { error: error?.message ?? null }
  }, [])

  const signOut = useCallback(async () => {
    setAuthError(null)
    try {
      // So the picker is asked again on the next sign-in in this same tab, not just on a fresh
      // browser session — matches "every sign-in" rather than "every sessionStorage lifetime".
      sessionStorage.removeItem(PROJECT_CONFIRMED_KEY)
    } catch {
      // Private browsing etc. — harmless if this doesn't persist.
    }
    setNeedsAccess(null)
    await supabase.auth.signOut()
  }, [])

  const clearAuthError = useCallback(() => setAuthError(null), [])

  return { user, loading, authError, projectChoice, needsAccess, confirmProject, signInWithGoogle, signInWithEmail, signOut, clearAuthError }
}
