import { syncJointPackOutbox } from '../../../lib/api'
import { refreshOutbox, useJointPackOutbox } from '../../../lib/jointPackOutbox'
import { CURRENT_PROJECT } from '../../../lib/project'
import { Icon } from '../../../arclab/ui'

/**
 * ARC-720: manual Sync in the header (where the CriticalArc wordmark was). Uploads joint pack
 * photos saved on this device while offline right away, instead of waiting for the automatic
 * retry. Shows how many are waiting, and is disabled while offline or already uploading.
 */
export default function SyncButton() {
  const { items, syncing: bgSync, uploading, online } = useJointPackOutbox()
  const syncing = bgSync || uploading > 0
  const mine = items.filter((i) => i.project === CURRENT_PROJECT)
  const photos = mine.reduce((n, i) => n + i.sides.length, 0)
  const lastError = mine.find((i) => i.lastError)?.lastError ?? ''
  const plural = (n: number) => `${n} photo${n === 1 ? '' : 's'}`

  // When it's done, the label itself says so: "Synced", or "Sync (N)" for what couldn't upload.
  const sync = () => void syncJointPackOutbox(true).catch(() => 0).then(() => refreshOutbox())

  const label = !online ? (photos ? `Offline (${photos})` : 'Offline') : syncing ? 'Syncing…' : photos ? `Sync (${photos})` : 'Synced'
  const title = !online
    ? photos
      ? `${plural(photos)} saved on this device. They upload when you're back online.`
      : 'No connection. Photos you take are saved on this device.'
    : syncing
      ? `Uploading ${plural(photos)}…`
      : photos
        ? `${plural(photos)} saved on this device. Tap to upload now.${lastError ? ` Last try: ${lastError}` : ''}`
        : 'Everything on this device is uploaded. Tap to check again.'

  return (
    <button
      type="button"
      className={'btn ' + (photos && online ? 'btn-primary' : 'btn-outline')}
      style={{ minHeight: 36 }}
      disabled={!online || syncing}
      title={title}
      aria-label={title}
      onClick={sync}
    >
      <Icon name="refresh" size={16} />
      {label}
    </button>
  )
}
