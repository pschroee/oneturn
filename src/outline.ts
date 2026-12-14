/** Turns a silhouette into the input of the neural network. Must follow the same rules as edges() in training/edges.py. */
import { crown, median, THRESHOLD, type Frame, type Scale } from './geometry'

/** Runs of "person" pixels in one image row as [start, end) */
function runs(f: Frame, y: number): [number, number][] {
  const found: [number, number][] = [], o = Math.round(y) * f.width
  let start = -1
  for (let x = 0; x <= f.width; x++) {
    const inside = x < f.width && f.mask[o + x] >= THRESHOLD
    if (inside && start < 0) start = x
    else if (!inside && start >= 0) { found.push([start, x]); start = -1 }
  }
  return found
}

/** Crown, sole and body axis of the silhouette, null if it is incomplete */
function bounds(f: Frame, scale: Scale) {
  const top = crown(f)
  let bottom = f.height - 1
  while (bottom > top && runs(f, bottom).reduce((s, [p, q]) => s + q - p, 0) < 3) bottom--
  if (!Number.isFinite(top) || bottom >= f.height - 2) return null
  const centre = f.width / 2, topCm = scale.cm(centre, top).h, height = topCm - scale.cm(centre, bottom + 1).h
  const middles: number[] = []
  for (let t = 0.4; t < 0.5; t += 0.01) {
    const widest = runs(f, Math.min(bottom, scale.row(topCm - t * height))).sort((p, q) => q[1] - q[0] - p[1] + p[0])[0]
    if (widest) middles.push((widest[0] + widest[1]) / 2)
  }
  return middles.length ? { top, bottom, topCm, height, x: median(middles) } : null
}

/** Number of heights per channel */
export const ROWS = 120
/**
 * 4 × 120 values as a share of the silhouette height: left and right of the body axis, total near the axis, total overall.
 * mirror: side views must face right, as in the training data.
 */
export function edges(f: Frame, scale: Scale, mirror: boolean): number[] | null {
  const b = bounds(f, scale)
  if (!b) return null
  const { top, bottom, topCm, height, x } = b, sum = new Float64Array(4 * ROWS), count = new Float64Array(ROWS)
  // Between two pixels, the edge lies where the mask crosses the threshold
  const crossing = (y: number, outer: number, inner: number) => {
    const p = f.mask[y * f.width + outer], q = f.mask[y * f.width + inner]
    return outer < 0 || outer >= f.width || q <= p ? 0.5 : (THRESHOLD - p) / (q - p)
  }
  const total = (list: [number, number][]) => list.reduce((s, [p, q]) => s + q - p, 0)
  for (let y = Math.max(0, Math.floor(top)); y <= bottom; y++) {
    const k = Math.min(ROWS - 1, Math.max(0, Math.floor(((topCm - scale.cm(x, y + 0.5).h) / height) * ROWS)))
    const axis = scale.cm(x, y).x
    const list = runs(f, y).map(([p, q]): [number, number] => [
      scale.cm(p - 1 + crossing(y, p - 1, p) + 0.5, y).x - axis,
      scale.cm(q - crossing(y, q, q - 1) + 0.5, y).x - axis,
    ])
    const centre = list.find(([p, q]) => p <= 0 && q > 0)
    const row = [centre ? -centre[0] : 0, centre ? centre[1] : 0, total(list.filter(([p, q]) => Math.abs(p + q) / 2 < 0.16 * height)), total(list)]
    if (mirror) [row[0], row[1]] = [row[1], row[0]]
    row.forEach((v, c) => { sum[c * ROWS + k] += v / height })
    count[k]++
  }
  // Rows without a pixel repeat the one above
  for (let k = 1; k < ROWS; k++) if (!count[k]) for (let c = 0; c < 4; c++) sum[c * ROWS + k] = sum[c * ROWS + k - 1] / (count[k - 1] || 1)
  return Array.from(sum, (v, i) => v / (count[i % ROWS] || 1))
}

/** Directions the network looks at. Left and right views are mirrored onto each other. */
export const VIEWS = [0, 45, 90, 135]
const VIEW_WIDTH = 12
/** Index of the view a frame belongs to, 4 for the back, -1 if it lies in between. angle: -180…180 */
export const viewOf = (angle: number) => (Math.abs(angle) > 168 ? 4 : VIEWS.findIndex(v => Math.abs(Math.abs(angle) - v) < VIEW_WIDTH))

export const medianEdges = (list: number[][]) => list[0].map((_, i) => median(list.map(e => e[i])))
