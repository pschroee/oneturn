/**
 * Pure geometry without browser or AI: silhouettes in, widths and lengths out.
 *
 * Circumference: for any convex shape, circumference = π × mean width over all directions (Cauchy).
 * A taut tape measure follows exactly that convex hull. When a person turns once, the silhouette widths
 * therefore give the circumference without assuming a cross-section shape.
 */
import { edges } from './outline'

export interface Point { x: number; y: number; z: number }
export interface Frame {
  width: number
  height: number
  mask: Float32Array   // probability of "person" per pixel
  points: Point[]      // 33 MediaPipe landmarks, image coordinates 0…1
  world: Point[]       // the same landmarks in metres, z pointing away from the camera
  tilt: number         // camera tilt in degrees, 0 = level, positive = looking down
}
/**
 * What one frame of the turn says about the torso.
 * widths: one value per cm above the floor, NaN where an arm distorts the outline.
 * raw: also the distorted heights, cut off at the arm. Only used when nothing better exists.
 * edges: input for the neural network, only for exact front, back and side views.
 */
export interface Profile { angle: number; widths: Float32Array; raw: Float32Array; edges: number[] | null }
/** Lengths, heights and limb widths from one front view, in cm */
export interface Stance {
  arm: number; upperArmLength: number; shoulders: number; crotch: number; kneeHeight: number; hipHeight: number
  upperArm: number; wrist: number; neck: number; thigh: number; knee: number; calf: number; ankle: number
}

export const P = {
  nose: 0, shoulderL: 11, shoulderR: 12, elbowL: 13, elbowR: 14, wristL: 15, wristR: 16, fingerL: 19, fingerR: 20,
  hipL: 23, hipR: 24, kneeL: 25, kneeR: 26, ankleL: 27, ankleR: 28,
}
export const THRESHOLD = 0.5
/** Height of the ankle joint as a share of body height (Drillis and Contini 1966) */
const ANKLE = 0.039
const RAD = Math.PI / 180

const middle = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
export const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
export const median = (values: number[]) => {
  const s = values.filter(Number.isFinite).sort((a, b) => a - b), n = s.length
  return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : NaN
}
const quantile = (values: number[], q: number) => {
  const s = [...values].sort((a, b) => a - b)
  return s.length ? s[Math.floor(q * (s.length - 1))] : NaN
}

/** Converts between the image and an upright plane at the body, compensating for a slightly tilted phone. */
export class Scale {
  readonly cmPerUnit: number
  readonly floor: number
  private cos: number
  private sin: number
  private focal: number
  constructor(readonly frame: Frame, readonly bodyHeight: number, crownY: number) {
    this.cos = Math.cos(frame.tilt * RAD)
    this.sin = Math.sin(frame.tilt * RAD)
    this.focal = 0.8 * Math.max(frame.width, frame.height)   // a common focal length, only used to undo the tilt
    const ankle = middle(frame.points[P.ankleL], frame.points[P.ankleR])
    const top = this.plane(frame.width / 2, crownY).y, bottom = this.plane(ankle.x * frame.width, ankle.y * frame.height).y
    this.cmPerUnit = (bodyHeight * (1 - ANKLE)) / (bottom - top)
    this.floor = bottom + (bodyHeight * ANKLE) / this.cmPerUnit
  }
  private plane(px: number, py: number) {
    const x = (px - this.frame.width / 2) / this.focal, y = (py - this.frame.height / 2) / this.focal
    const z = this.cos - y * this.sin
    return { x: x / z, y: (y * this.cos + this.sin) / z }
  }
  /** Pixel → cm (x sideways, h above the floor) */
  cm(px: number, py: number) {
    const p = this.plane(px, py)
    return { x: p.x * this.cmPerUnit, h: (this.floor - p.y) * this.cmPerUnit }
  }
  /** Height above the floor in cm → image row */
  row(h: number) {
    const y = this.floor - h / this.cmPerUnit
    return ((y * this.cos - this.sin) / (this.cos + y * this.sin)) * this.focal + this.frame.height / 2
  }
}

/** Mask value with bilinear interpolation */
export function sample(f: Frame, x: number, y: number) {
  if (x < 0 || y < 0 || x > f.width - 1 || y > f.height - 1) return 0
  const i = Math.min(Math.floor(x), f.width - 2), j = Math.min(Math.floor(y), f.height - 2)
  const u = x - i, v = y - j, o = j * f.width + i, m = f.mask
  return (m[o] * (1 - u) + m[o + 1] * u) * (1 - v) + (m[o + f.width] * (1 - u) + m[o + f.width + 1] * u) * v
}

/** Distance from (x, y) along (dx, dy) to the edge of the silhouette, with sub-pixel precision. NaN if the start lies outside. */
function toEdge(f: Frame, x: number, y: number, dx: number, dy: number) {
  let previous = sample(f, x, y)
  if (previous < THRESHOLD) return NaN
  for (let s = 1; s < Math.max(f.width, f.height); s++) {
    const value = sample(f, x + dx * s, y + dy * s)
    if (value < THRESHOLD) return s - 1 + (previous - THRESHOLD) / (previous - value)
    previous = value
  }
  return NaN
}

/** Image row of the top of the head */
export function crown(f: Frame) {
  const nose = f.points[P.nose], x0 = nose.x * f.width, y0 = nose.y * f.height, reach = 0.03 * f.height
  let best = NaN
  for (let x = x0 - reach; x <= x0 + reach; x += 2) {
    const s = toEdge(f, x, y0, 0, -1)
    if (Number.isFinite(s) && !(y0 - s > best)) best = y0 - s
  }
  return best
}

export function scaleOf(f: Frame, bodyHeight: number) {
  const top = crown(f)
  return Number.isFinite(top) ? new Scale(f, bodyHeight, top) : null
}

/** Direction the upper body faces, in degrees. 0 = towards the camera. */
export function facing(world: Point[]) {
  const x = world[P.shoulderL].x - world[P.shoulderR].x + world[P.hipL].x - world[P.hipR].x
  const z = world[P.shoulderL].z - world[P.shoulderR].z + world[P.hipL].z - world[P.hipR].z
  return Math.atan2(z, x) / RAD
}

/** Bodies are nearly symmetric and opposite views show the same width: fold every angle to 0…90 degrees. */
export const fold = (angle: number) => {
  const a = ((angle % 180) + 180) % 180
  return Math.min(a, 180 - a)
}

/** Which side of the body faces the camera: 0 front, 1 right, 2 back, 3 left */
export const sideOf = (angle: number) => Math.round((((angle % 360) + 360) % 360) / 90) % 4
export const SIDES = [0, 1, 2, 3]

/** Horizontal extent of the arms in image row y, from the joints and a common arm thickness */
function arms(f: Frame, y: number, thickness: number): [number, number][] {
  const px = (i: number) => ({ x: f.points[i].x * f.width, y: f.points[i].y * f.height })
  const chains = [[P.shoulderL, P.elbowL, P.wristL, P.fingerL], [P.shoulderR, P.elbowR, P.wristR, P.fingerR]]
  return chains.flatMap(chain => chain.slice(1).flatMap((joint, i): [number, number][] => {
    const p = px(chain[i]), q = px(joint), dy = q.y - p.y
    if (y < Math.min(p.y, q.y) - thickness || y > Math.max(p.y, q.y) + thickness) return []
    const t = Math.abs(dy) < 1 ? 0.5 : Math.min(1, Math.max(0, (y - p.y) / dy)), x = p.x + t * (q.x - p.x)
    const r = Math.min(3 * thickness, (thickness * Math.hypot(q.x - p.x, dy)) / Math.max(1, Math.abs(dy)))
    return [[x - r, x + r]]
  }))
}

/**
 * Width of the silhouette at every height. Where an arm reaches the outer edge of the torso the width is wrong and left out.
 * An arm entirely in front of the torso, or with a gap beside it, does no harm.
 */
export function profileOf(f: Frame, bodyHeight: number): Profile | null {
  const scale = scaleOf(f, bodyHeight)
  if (!scale) return null
  const q = f.points
  const axis = [q[P.nose], middle(q[P.shoulderL], q[P.shoulderR]), middle(q[P.hipL], q[P.hipR]), middle(q[P.ankleL], q[P.ankleR])]
  const widths = new Float32Array(Math.ceil(bodyHeight)).fill(NaN), raw = widths.slice()
  const pxPerCm = (scale.row(0) - scale.row(100)) / 100
  for (let cm = 0; cm < widths.length; cm++) {
    const y = scale.row(cm), t = y / f.height
    let i = axis.findIndex(p => p.y > t)
    i = i < 0 ? axis.length - 1 : Math.max(1, i)
    const u = Math.min(1, Math.max(0, (t - axis[i - 1].y) / (axis[i].y - axis[i - 1].y)))
    const x = (axis[i - 1].x + u * (axis[i].x - axis[i - 1].x)) * f.width
    const left = x - toEdge(f, x, y, -1, 0), right = x + toEdge(f, x, y, 1, 0)
    if (!Number.isFinite(left + right)) continue
    const margin = 0.006 * bodyHeight * pxPerCm
    const inTheWay = arms(f, y, 0.03 * bodyHeight * pxPerCm)
      .filter(([from, to]) => [left, right].some(edge => from < edge + margin && to > edge - margin))
    if (!inTheWay.length) {
      widths[cm] = scale.cm(right, y).x - scale.cm(left, y).x
      continue
    }
    // Arm and torso have merged: cut at the inner edge of the arm, provided enough torso is left
    let l = left, r = right
    for (const [from, to] of inTheWay) {
      if ((from + to) / 2 < x) l = Math.max(l, Math.min(to, x))
      else r = Math.min(r, Math.max(from, x))
    }
    if (r - l < 0.7 * (right - left)) { l = left; r = right }
    raw[cm] = scale.cm(r, y).x - scale.cm(l, y).x
  }
  const angle = facing(f.world)
  // From the front, arm and rib cage merge just below the armpit. The sides run almost straight up there.
  if (Math.abs(Math.cos(angle * RAD)) > 0.8) {
    let last = -99
    for (let cm = Math.round(0.62 * bodyHeight); cm < 0.75 * bodyHeight; cm++) {
      if (Number.isFinite(widths[cm])) last = cm
      else if (cm - last <= 0.06 * bodyHeight) widths[cm] = widths[last]
    }
  }
  for (let i = 0; i < raw.length; i++) if (Number.isFinite(widths[i])) raw[i] = widths[i]
  const folded = fold(angle)
  return { angle, widths, raw, edges: folded < 12 || folded > 78 ? edges(f, scale, folded > 78 && angle < 0) : null }
}

/** Lengths and limbs from one front view, arms held away from the body, feet apart */
export function stanceOf(f: Frame, bodyHeight: number): Stance | null {
  const scale = scaleOf(f, bodyHeight)
  if (!scale) return null
  type Pixel = { x: number; y: number }
  const px = (i: number): Pixel => ({ x: f.points[i].x * f.width, y: f.points[i].y * f.height })
  const distance = (p: Pixel, q: Pixel) => {
    const u = scale.cm(p.x, p.y), v = scale.cm(q.x, q.y)
    return Math.hypot(u.x - v.x, u.h - v.h)
  }
  /** Thickness across the line between two joints, at the share t of the way */
  const thickness = (from: number, to: number, t: number, atMost = Infinity) => {
    const p = px(from), q = px(to), length = Math.hypot(q.x - p.x, q.y - p.y)
    const nx = -(q.y - p.y) / length, ny = (q.x - p.x) / length, x = p.x + t * (q.x - p.x), y = p.y + t * (q.y - p.y)
    const r = toEdge(f, x, y, nx, ny), s = toEdge(f, x, y, -nx, -ny)
    const d = distance({ x: x + nx * r, y: y + ny * r }, { x: x - nx * s, y: y - ny * s })
    return d <= atMost ? d : NaN   // wider: there was no gap to the torso
  }
  const arm = (s: number, e: number, w: number) => distance(px(s), px(e)) + distance(px(e), px(w))
  const knee = middle(px(P.kneeL), px(P.kneeR)), hip = middle(px(P.hipL), px(P.hipR))
  // Crotch: from the knees upwards until there is no background left between the legs
  let crotch = NaN
  if (sample(f, knee.x, knee.y) < THRESHOLD) {
    for (let y = knee.y; y > hip.y - 1; y -= 0.5) {
      if (sample(f, knee.x + ((knee.y - y) / (knee.y - hip.y)) * (hip.x - knee.x), y) < THRESHOLD) continue
      crotch = scale.cm(knee.x, y).h
      break
    }
  }
  // Neck: narrowest row between nose and shoulders
  const nose = px(P.nose), chest = middle(px(P.shoulderL), px(P.shoulderR))
  const neck = Math.min(...Array.from({ length: 30 }, (_, i) => {
    const t = 0.3 + i * 0.02, x = nose.x + t * (chest.x - nose.x), y = nose.y + t * (chest.y - nose.y)
    return distance({ x: x - toEdge(f, x, y, -1, 0), y }, { x: x + toEdge(f, x, y, 1, 0), y })
  }).filter(Number.isFinite))
  const upperLeg = (t: number) => mean([thickness(P.hipL, P.kneeL, t), thickness(P.hipR, P.kneeR, t)])
  const lowerLeg = (from: number, to: number) => Array.from({ length: 10 }, (_, i) => from + (i / 9) * (to - from))
    .map(t => mean([thickness(P.kneeL, P.ankleL, t), thickness(P.kneeR, P.ankleR, t)])).filter(Number.isFinite)
  const kneeHeight = scale.cm(knee.x, knee.y).h, hipHeight = scale.cm(hip.x, hip.y).h, armLimit = 0.09 * bodyHeight
  return {
    crotch, neck, kneeHeight, hipHeight,
    arm: (arm(P.shoulderL, P.elbowL, P.wristL) + arm(P.shoulderR, P.elbowR, P.wristR)) / 2,
    upperArmLength: (distance(px(P.shoulderL), px(P.elbowL)) + distance(px(P.shoulderR), px(P.elbowR))) / 2,
    shoulders: distance(px(P.shoulderL), px(P.shoulderR)),
    upperArm: median([0.5, 0.6, 0.7].flatMap(t => [thickness(P.shoulderL, P.elbowL, t, armLimit), thickness(P.shoulderR, P.elbowR, t, armLimit)])),
    wrist: mean([0.92, 0.96].flatMap(t => [thickness(P.elbowL, P.wristL, t), thickness(P.elbowR, P.wristR, t)])),
    thigh: upperLeg((hipHeight - crotch + 4) / (hipHeight - kneeHeight)),
    knee: upperLeg(1),
    calf: Math.max(...lowerLeg(0.15, 0.5)),
    ankle: Math.min(...lowerLeg(0.6, 0.92)),
  }
}

const widthAt = (p: Profile, share: number, bodyHeight: number) => {
  const h = Math.round(share * bodyHeight)
  return median([...p.widths.slice(h - 2, h + 3)])
}
/** Heights at which a frame must be usable: hips and waist */
const CHECK_HEIGHTS = [0.52, 0.61]
/** Is the torso in plain view? At oblique angles an arm almost always touches the edge, those may be missing. */
export const torsoVisible = (p: Profile, bodyHeight: number) => {
  const a = fold(p.angle)
  return (a > 30 && a < 72) || CHECK_HEIGHTS.every(share => Number.isFinite(widthAt(p, share, bodyHeight)))
}
/** Sides of the body without a single usable view */
export const missingSides = (profiles: Profile[], bodyHeight: number) => SIDES.filter(side => {
  const there = profiles.filter(p => sideOf(p.angle) === side && Math.min(fold(p.angle), 90 - fold(p.angle)) < 20)
  return CHECK_HEIGHTS.some(share => Number.isNaN(median(there.map(p => widthAt(p, share, bodyHeight)))))
})

/** Least squares with the normal equations */
function fit(rows: number[][], target: number[]) {
  const n = rows[0].length
  const M = Array.from({ length: n }, (_, i) => [
    ...Array.from({ length: n }, (_, j) => rows.reduce((s, r) => s + r[i] * r[j], 0)),
    rows.reduce((s, r, k) => s + r[i] * target[k], 0),
  ])
  for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) if (k !== i) {
    const factor = M[k][i] / M[i][i]
    for (let j = i; j <= n; j++) M[k][j] -= factor * M[i][j]
  }
  return M.map((row, i) => row[n] / row[i])
}

/** Viewing angle from 0 (front) to 90 degrees (side) in bins of 10 degrees */
const BINS = 9
/**
 * Circumference per cm of height. For an ellipse, width² = a + b·cos 2θ holds exactly.
 * Front and side view define the shape because the torso is most likely to be in plain view there. Arms and fabric only ever make
 * the outline wider, so a value below the middle counts. Oblique views join in when they agree with that shape.
 */
export function circumferences(profiles: Profile[], field: 'widths' | 'raw' = 'widths'): number[] {
  const rows = Math.max(...profiles.map(p => p.widths.length)), angles = profiles.map(p => fold(p.angle))
  return Array.from({ length: rows }, (_, h) => {
    const seen = profiles.map((p, k) => ({ angle: angles[k], width: p[field][h] })).filter(d => Number.isFinite(d.width))
    const view = (matches: (angle: number) => boolean) => {
      const widths = seen.filter(d => matches(d.angle)).map(d => d.width), possible = angles.filter(matches).length
      if (widths.length < 0.2 * possible) return NaN   // almost always hidden: what is left is chance
      const low = quantile(widths, 0.1), mid = quantile(widths, 0.4)
      return mid > 1.08 * low ? low : mid              // two groups, with and without a sleeve: the narrow one is the torso
    }
    const front = view(a => a < 25), side = view(a => a > 68)
    if (!Number.isFinite(front + side)) return NaN     // without both views the cross-section is undetermined
    const shape = (a: number) => Math.sqrt((front * Math.cos(a * RAD)) ** 2 + (side * Math.sin(a * RAD)) ** 2)
    const points = [[0, front], [90, side]]
    for (let i = 2; i < BINS - 2; i++) {
      const bin = seen.filter(d => Math.floor(d.angle / (90 / BINS)) === i)
      const a = median(bin.map(d => d.angle)), width = median(bin.map(d => d.width))
      if (width > 0.93 * shape(a) && width < 1.06 * shape(a)) points.push([a, width])
    }
    const terms = (a: number) => [1, Math.cos(2 * a * RAD)]
    const c = fit(points.map(([a]) => terms(a)), points.map(([, width]) => width * width))
    return Math.PI * mean(Array.from({ length: 45 }, (_, i) => Math.sqrt(Math.max(0, terms(2 * i + 1).reduce((s, v, k) => s + v * c[k], 0)))))
  })
}

/** Narrowest or widest place between two heights, smoothed over 3 cm */
export function extreme(c: number[], from: number, to: number, kind: 'min' | 'max') {
  const at = (h: number) => mean([c[h - 1], c[h], c[h + 1]])
  let best = NaN
  for (let h = Math.round(from); h <= Math.round(to); h++) {
    const value = at(h)
    if (Number.isFinite(value) && (Number.isNaN(best) || (kind === 'min' ? value < c[best] : value > c[best]))) best = h
  }
  return { h: best, cm: Number.isNaN(best) ? NaN : at(best) }
}
