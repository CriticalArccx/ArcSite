import { syncJointPackOutbox } from '../../../lib/api'
import { useJointPackOutbox } from '../../../lib/jointPackOutbox'
import { CURRENT_PROJECT } from '../../../lib/project'

/**
 * ARC-716: a small pill, bottom left on every page, shown while offline or while joint pack photos
 * are waiting on this device to upload, so it's clear nothing has been lost.
 */
export default function OfflineStatus() {
  const { items, syncing: bgSync, uploading, online } = useJointPackOutbox()
  const syncing = bgSync || uploading > 0
  const mine = items.filter((i) => i.project === CURRENT_PROJECT)
  const photos = mine.reduce((n, i) => n + i.sides.length, 0)
  if (online && photos === 0) return null

  const plural = (n: number) => `${n} photo${n === 1 ? '' : 's'}`
  const text = !online
    ? photos
      ? `Offline · ${plural(photos)} saved on this device`
      : 'Offline · photos you take are saved on this device'
    : syncing
      ? `Uploading ${plural(photos)}…`
      : `${plural(photos)} waiting to upload`

  return (
    <div className={'offline-pill' + (online ? '' : ' off')} role="status" aria-live="polite">
      <span className="offline-pill-dot" aria-hidden="true" />
      <span>{text}</span>
      {online && !syncing && photos > 0 && (
        <button type="button" className="mini-btn" onClick={() => void syncJointPackOutbox(true)}>
          Upload now
        </button>
      )}
    </div>
  )
}
