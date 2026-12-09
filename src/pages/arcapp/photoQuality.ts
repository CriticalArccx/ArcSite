/**
 * ARC-652: Joint Pack photo resolution and the quality check run after each photo is taken.
 *
 * Photos are kept up to PHOTO_MAX_DIM on the long edge (a 12 MP phone/iPad camera's full width)
 * at PHOTO_QUALITY JPEG, instead of the old 1600 px at 0.82.
 *
 * The check looks at a small copy of the photo:
 * - Sharpness: the variance of the Laplacian (how strong the fine edges are), per tile. The photo
 *   counts as sharp if its sharpest tiles are, so a plain background around an in-focus subject
 *   doesn't fail it; camera shake or missed focus blurs every tile.
 * - Exposure: average brightness, and how much of the frame is blown out to white.
 * - Resolution: the long edge of the photo itself.
 * The thresholds are below; raise or lower them if the check is too strict or too lenient.
 */

export const PHOTO_MAX_DIM = 4032
export const PHOTO_QUALITY = 0.92

/** Long edge, in px, of the copy the check analyses. The sharpness threshold depends on it. */
const ANALYSIS_DIM = 800
/** Mean Laplacian variance of the sharpest tiles below which a photo counts as blurry. On a test
 * label scene: sharp ~4800, slightly soft ~600, clearly blurred ~60, badly blurred under 15. */
const BLUR_THRESHOLD = 80
/** Average brightness (0-255) below which a photo counts as too dark. */
const DARK_MEAN = 50
/** Average brightness above which, or share of blown-out pixels above which, it's too bright. */
const BRIGHT_MEAN = 225
const BLOWN_OUT_SHARE = 0.35
/** Long edge, in px, below which a photo counts as low resolution. */
const MIN_LONG_EDGE = 1280

const GRID = 4
const SHARPEST_TILES = 3

/**
 * `problems` are full sentences for the person; `label` is a one- or two-word summary of the first
 * one (ARC-664: shown with a red ✗ under the side's button and on the thumbnail), '' when fine.
 */
export type PhotoCheck = { problems: string[]; label: string; width: number; height: number }

/** Draws an image (scaled down to fit `maxDim`) and encodes it as a JPEG data URL. */
export function toJpeg(src: CanvasImageSource, width: number, height: number, maxDim = PHOTO_MAX_DIM, quality = PHOTO_QUALITY): string {
  const scale = Math.min(1, maxDim / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas not supported on this device.')
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', quality)
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not read the photo.'))
    img.src = dataUrl
  })
}

/** Checks a photo; `problems` is empty when it looks fine, otherwise says what's wrong. */
export async function checkPhoto(dataUrl: string): Promise<PhotoCheck> {
  const img = await loadImage(dataUrl)
  const width = img.naturalWidth
  const height = img.naturalHeight
  const scale = Math.min(1, ANALYSIS_DIM / Math.max(width, height))
  const w = Math.max(3, Math.round(width * scale))
  const h = Math.max(3, Math.round(height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return { problems: [], label: '', width, height }
  ctx.drawImage(img, 0, 0, w, h)
  const px = ctx.getImageData(0, 0, w, h).data

  const gray = new Float32Array(w * h)
  let sum = 0
  let blown = 0
  for (let i = 0; i < w * h; i++) {
    const y = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]
    gray[i] = y
    sum += y
    if (y >= 250) blown++
  }
  const mean = sum / (w * h)

  // Laplacian variance per tile.
  const tiles = GRID * GRID
  const tSum = new Float64Array(tiles)
  const tSq = new Float64Array(tiles)
  const tN = new Float64Array(tiles)
  for (let y = 1; y < h - 1; y++) {
    const ty = Math.min(GRID - 1, Math.floor((y * GRID) / h))
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const lap = gray[i - w] + gray[i + w] + gray[i - 1] + gray[i + 1] - 4 * gray[i]
      const t = ty * GRID + Math.min(GRID - 1, Math.floor((x * GRID) / w))
      tSum[t] += lap
      tSq[t] += lap * lap
      tN[t]++
    }
  }
  const variances: number[] = []
  for (let t = 0; t < tiles; t++) {
    if (!tN[t]) continue
    const m = tSum[t] / tN[t]
    variances.push(tSq[t] / tN[t] - m * m)
  }
  variances.sort((a, b) => b - a)
  const top = variances.slice(0, SHARPEST_TILES)
  const sharpness = top.reduce((a, b) => a + b, 0) / Math.max(1, top.length)

  const problems: string[] = []
  const labels: string[] = []
  if (sharpness < BLUR_THRESHOLD) {
    problems.push('It looks blurry or out of focus. Hold steady, and move back a little if the camera cannot focus that close.')
    labels.push('Blurry')
  }
  if (mean < DARK_MEAN) {
    problems.push('It is too dark. Add light or use a flashlight.')
    labels.push('Too dark')
  } else if (mean > BRIGHT_MEAN || blown / (w * h) > BLOWN_OUT_SHARE) {
    problems.push('It is too bright or washed out. Avoid glare and direct light.')
    labels.push('Too bright')
  }
  if (Math.max(width, height) < MIN_LONG_EDGE) {
    problems.push(`It is low resolution (${width} × ${height}).`)
    labels.push('Low res')
  }
  return { problems, label: labels[0] ?? '', width, height }
}
