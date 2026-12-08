import { useState } from 'react'
import type { FormEvent } from 'react'
import { Card, Notice } from '../../../arclab/ui'

type Props = {
  loading: boolean
  authError: string | null
  onGoogle: () => Promise<{ error: string | null }>
  onEmail: (email: string) => Promise<{ error: string | null }>
  onClearError: () => void
}

const MODULE_CHIPS = ['Activities', 'To-Do', 'Deliverables', 'Tamper Seals', 'Equipment Tracker']

const chipStyle = {
  background: '#24272a',
  color: '#ffffff',
  fontSize: 14,
  fontWeight: 600,
  minHeight: 32,
  padding: '0 14px',
  boxShadow: 'inset 0 0 0 1px #5a5954',
}

/**
 * The sign-in screen (ArcLab redesign "SignIn"): a dark brand panel on the left, the sign-in card
 * on the right. ArcSite renders nothing else until a real, authorized session exists. AppShell.tsx
 * shows this whenever `!user`: nobody has signed in yet, a sign-in is still resolving, or the
 * email isn't on arcapp_authorized_users (useCurrentUser.ts signs that case straight back out and
 * passes `authError` here).
 */
export default function SignInPage({ loading, authError, onGoogle, onEmail, onClearError }: Props) {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)

  async function handleGoogle() {
    onClearError()
    setBusy(true)
    setError('')
    const { error: err } = await onGoogle()
    if (err) {
      setError('Google sign-in failed: ' + err)
      setBusy(false)
    }
    // On success the browser navigates away to Google.
  }

  async function handleEmail(e: FormEvent) {
    e.preventDefault()
    const trimmed = email.trim()
    if (!trimmed || !trimmed.includes('@')) {
      setError('Enter your email address.')
      return
    }
    onClearError()
    setBusy(true)
    setError('')
    const { error: err } = await onEmail(trimmed)
    setBusy(false)
    if (err) setError('Couldn’t send the link: ' + err)
    else setSentTo(trimmed)
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexWrap: 'wrap', fontFamily: "'Roboto', sans-serif", color: 'var(--neutrals-lightmode-light-mode-Textprimary)', background: 'var(--neutrals-lightmode-light-mode-Page)' }}>
      <style>{`@media (max-width:640px){.si-brand{min-height:auto !important;padding:32px 24px !important}.si-brand h1{font-size:36px !important}.si-main{min-height:auto !important;padding:32px 16px !important}}`}</style>
      <section
        aria-label="ArcSite"
        className="si-brand"
        style={{ flex: '1 1 520px', minHeight: '100vh', background: '#1c1f21', color: '#ffffff', padding: '48px 64px', display: 'flex', flexDirection: 'column', gap: 32, boxShadow: 'inset -4px 0 0 #4ebd4f' }}
      >
        <span className="ca-word" role="img" aria-label="CriticalArc" style={{ color: '#d6d3cb' }}>
          Critical<b>Arc</b>
        </span>
        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 520 }}>
          <span style={{ width: 64, height: 64, borderRadius: 14, background: '#4ebd4f', color: '#141718', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }} aria-hidden="true">
            <svg width="34" height="34" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <rect x="4" y="3" width="12" height="15" rx="2" />
              <path d="M7.5 3V2h5v1M7 10l2 2 4-4" />
            </svg>
          </span>
          <h1 style={{ margin: 0, fontSize: 48, fontWeight: 600, lineHeight: 1.2 }}>ArcSite</h1>
          <p style={{ margin: 0, fontSize: 18, lineHeight: 1.5, fontWeight: 500, color: '#ffffff' }}>
            CriticalArc&apos;s on-site commissioning app. Daily activities, To-Dos, deliverables, CxAlloy reviews, submittals and field logging in one place.
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {MODULE_CHIPS.map((c) => (
            <span key={c} className="chip" style={chipStyle}>
              {c}
            </span>
          ))}
        </div>
      </section>

      <main className="si-main" style={{ flex: '1 1 520px', minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '48px 24px' }}>
        <div style={{ width: '100%', maxWidth: 440 }}>
          <Card style={{ display: 'block' }}>
            {loading ? (
              <div className="stack" style={{ padding: 12 }}>
                <h2 style={{ margin: 0, fontSize: 32, fontWeight: 600, lineHeight: 1.5 }}>Sign in</h2>
                <p className="muted" style={{ margin: 0 }} role="status">
                  Checking your session…
                </p>
              </div>
            ) : sentTo ? (
              <div className="stack" style={{ padding: 12 }}>
                <span style={{ width: 48, height: 48, borderRadius: 9999, background: 'rgba(78,189,79,.16)', color: 'var(--lp-ink, #358537)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }} aria-hidden="true">
                  <svg width="24" height="24" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="3" width="14" height="14" rx="2.5" />
                    <path d="m7 10 2 2 4-4.5" />
                  </svg>
                </span>
                <h2 style={{ margin: 0, fontSize: 24, fontWeight: 600, lineHeight: 1.5 }}>Check your inbox</h2>
                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: 'var(--neutrals-lightmode-light-mode-Textsecondary)' }}>
                  We sent a sign-in link to <b>{sentTo}</b>. It works once and expires in an hour.
                </p>
                <button
                  type="button"
                  className="link-btn"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => {
                    setSentTo(null)
                    setError('')
                  }}
                >
                  Use a different email
                </button>
              </div>
            ) : (
              <div className="stack" style={{ gap: 20, padding: 12 }}>
                <div className="stack-s" style={{ gap: 4 }}>
                  <h2 style={{ margin: 0, fontSize: 32, fontWeight: 600, lineHeight: 1.5 }}>Sign in</h2>
                  <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: 'var(--neutrals-lightmode-light-mode-Textsecondary)' }}>Use your CriticalArc Google account. Google will also ask to allow Google Drive, so joint pack photos you take are saved under your account.</p>
                </div>
                <button type="button" className="btn btn-primary" style={{ width: '100%', minHeight: 48 }} disabled={busy} onClick={() => void handleGoogle()}>
                  Continue with Google
                </button>
                <div className="row" style={{ gap: 12, color: 'var(--neutrals-lightmode-light-mode-Textsecondary)', fontSize: 13, flexWrap: 'nowrap' }}>
                  <span style={{ flex: 1, height: 1, background: 'var(--neutrals-lightmode-light-mode-Border)' }} />
                  or
                  <span style={{ flex: 1, height: 1, background: 'var(--neutrals-lightmode-light-mode-Border)' }} />
                </div>
                <form className="stack" style={{ gap: 12 }} onSubmit={(e) => void handleEmail(e)} noValidate>
                  <div className="field">
                    <label htmlFor="si-email">Email address</label>
                    <input
                      id="si-email"
                      className="input"
                      type="email"
                      autoComplete="email"
                      placeholder="name@criticalarccx.com"
                      value={email}
                      disabled={busy}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                  <button type="submit" className="btn btn-outline" style={{ width: '100%' }} disabled={busy || !email.trim()}>
                    {busy ? 'Sending…' : 'Email me a magic link'}
                  </button>
                </form>
                {(authError || error) && (
                  <Notice warn>{authError || error}</Notice>
                )}
              </div>
            )}
          </Card>
          <p style={{ margin: '16px 0 0', textAlign: 'center', fontSize: 12, lineHeight: 1.5, color: 'var(--neutrals-lightmode-light-mode-Textsecondary)' }}>
            Only people on the Authorized Users list can sign in. Ask a project admin for access.
          </p>
        </div>
      </main>
    </div>
  )
}
