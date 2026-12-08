import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Icon, Notice } from '../../../arclab/ui'
import { connectGoogleDrive, disconnectGoogleDrive, getGoogleDriveStatus } from '../../../lib/api'
import type { GoogleDriveStatus } from '../../../lib/api'

/**
 * ARC-638: the signed-in person's Google Drive connection, on the Joint Packs page. Connecting
 * sends them through Google's consent screen once; after that the photos they save are uploaded
 * with their own Google account, so Drive's history shows their email. Saving photos needs it.
 *
 * Renders nothing until the google-drive function is deployed and configured, so the page looks
 * the same as before until the setup is done.
 */
export default function GoogleDriveConnect() {
  const location = useLocation()
  const navigate = useNavigate()
  const [status, setStatus] = useState<GoogleDriveStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const refresh = useCallback(async () => {
    try {
      setStatus(await getGoogleDriveStatus())
    } catch {
      setStatus(null)
    }
  }, [])

  // Coming back from Google's consent screen: /jointpacks?gdrive=connected|error&reason=…
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const result = params.get('gdrive')
    if (result) {
      setMessage(
        result === 'connected'
          ? { ok: true, text: 'Google Drive connected. Photos you save are created by your Google account.' }
          : { ok: false, text: params.get('reason') || 'Google Drive could not be connected.' },
      )
      params.delete('gdrive')
      params.delete('reason')
      navigate({ pathname: location.pathname, search: params.toString() }, { replace: true })
    }
    void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!status || !status.configured) return null

  async function connect() {
    setBusy(true)
    setMessage(null)
    try {
      await connectGoogleDrive() // navigates away to Google
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : 'Could not start the Google connection.' })
      setBusy(false)
    }
  }

  async function disconnect() {
    setBusy(true)
    try {
      await disconnectGoogleDrive()
      setMessage({ ok: true, text: 'Google Drive disconnected. Connect again before saving more photos.' })
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : 'Could not disconnect.' })
    } finally {
      setBusy(false)
      void refresh()
    }
  }

  const msg = message && (
    <span className="muted" role={message.ok ? 'status' : 'alert'} style={{ color: message.ok ? 'var(--lp-ink)' : '#d64545' }}>
      {message.text}
    </span>
  )

  if (!status.connected) {
    return (
      <Notice warn>
        <span className="stack-s" style={{ gap: 6 }}>
          <span>
            Connect Google Drive to save photos. Each photo is created in Drive by your Google account, so Drive&apos;s history shows who took it. You approve it once. Your Google account needs edit access to the Joint Pack Photos folder.
          </span>
          <span className="row">
            <button type="button" className="btn btn-outline" disabled={busy} onClick={connect}>
              <Icon name="link" size={16} />
              {busy ? 'Opening Google…' : 'Connect Google Drive'}
            </button>
          </span>
          {msg}
        </span>
      </Notice>
    )
  }

  return (
    <div className="stack-s" style={{ gap: 4 }}>
      <span className="row" style={{ gap: 8 }}>
        <span className="muted">
          <Icon name="check" size={14} /> Photos you save go to Drive as {status.googleEmail ?? 'you'}.
        </span>
        <button type="button" className="mini-btn" disabled={busy} onClick={disconnect}>
          Disconnect
        </button>
      </span>
      {status.lastError && !message && (
        <span className="muted" role="alert" style={{ color: '#d64545' }}>
          {status.lastError}{' '}
          <button type="button" className="mini-btn" onClick={connect}>
            Reconnect
          </button>
        </span>
      )}
      {msg}
    </div>
  )
}
