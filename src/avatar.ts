/** Works back from body measurements to the sliders of FashionCraft's avatar_maker. The model comes from training/avatar_fit.py. */
import model from './avatar.json'
import { ARM_OUTSIDE, ELBOW_SHARE } from './estimate'
import type { Key, Measurement } from './measurements'

/** tolerance: how closely a target has to be met, in cm */
type Targets = Record<string, { cm: number; tolerance: number }>
/** Distance between the shoulder joints compared with the shoulder width across the back, the same for both sexes */
const SHOULDER_JOINTS = 0.84
/** Base of the neck → narrowest part of the neck, ratio of both measurements in ANSUR II */
const NARROW_NECK = 0.9
/** Distance between shoulder and elbow joint as a share of outer arm length */
const ELBOW_JOINT_SHARE = 0.53
const N = model.parameters.length, MUSCLE = 0.37

const features = (x: number[]) => {
  const f = [1, ...x]
  for (let i = 0; i < N; i++) for (let j = i; j < N; j++) f.push(x[i] * x[j])
  const bent = x.map((v, i) => Math.max(0, v - model.knots[i]))
  f.push(...bent, ...x.map(v => bent[1] * v))
  return f
}
const predict = (weights: number[][], x: number[]) => {
  const f = features(x)
  return weights.map(w => w.reduce((s, v, i) => s + v * f[i], 0))
}

/** Solves linear equations with pivoting */
function solve(M: number[][], b: number[]) {
  const A = M.map((row, i) => [...row, b[i]]), n = b.length
  for (let i = 0; i < n; i++) {
    let pivot = i
    for (let k = i + 1; k < n; k++) if (Math.abs(A[k][i]) > Math.abs(A[pivot][i])) pivot = k
    ;[A[i], A[pivot]] = [A[pivot], A[i]]
    for (let k = 0; k < n; k++) if (k !== i) {
      const factor = A[k][i] / A[i][i]
      for (let j = i; j <= n; j++) A[k][j] -= factor * A[i][j]
    }
  }
  return A.map((row, i) => row[n] / row[i])
}

/** shift: -1 = all circumferences at the lower end of the tolerance, 1 = at the upper end */
export function targets({ values: v, person }: Pick<Measurement, 'values' | 'person'>, shift = 0): Targets {
  const all: Targets = {}
  const set = (k: string, cm: number | undefined, tolerance: number) => { if (cm !== undefined) all[k] = { cm, tolerance } }
  const girths: [Key, number][] = [
    ['bust', 0.5], ['waist', 0.5], ['belly', 0.5], ['hip', 0.5], ['thigh', 1], ['knee', 1.5], ['calf', 1], ['ankle', 1], ['upper_arm', 0.7], ['wrist', 0.5], ['neck', 1.5],
  ]
  set('height', v.height?.cm, 0.3)
  for (const [k, tolerance] of girths) set(k === 'belly' ? 'navel' : k, v[k] && v[k].cm + shift * (v[k].error ?? 1), tolerance)
  if (all.neck) all.neck.cm *= NARROW_NECK
  set('shoulder_joints', v.shoulder_width && v.shoulder_width.cm * SHOULDER_JOINTS, 1)
  if (v.arm_length) {
    const arm = v.arm_length.cm - ARM_OUTSIDE, upper = ((v.shoulder_to_elbow?.cm ?? ELBOW_SHARE * v.arm_length.cm) * ELBOW_JOINT_SHARE) / ELBOW_SHARE
    set('upper_arm_length', upper, 0.7)
    set('forearm_length', arm - upper, 0.7)
  }
  set('inseam', v.inseam?.cm, 1)
  if (v.waist_to_floor) {
    set('waist_height', v.waist_to_floor.cm, 3)
    set('hip_height', v.waist_to_hip && v.waist_to_floor.cm - v.waist_to_hip.cm, 4)
    set('knee_height', v.waist_to_knee && v.waist_to_floor.cm - v.waist_to_knee.cm, 1.5)
  }
  if (!shift && person.weight) set('volume', person.weight / 1.01, 0.04 * person.weight)
  return all
}

export interface Avatar {
  command: { make: true; start: 'typical'; sex: 'male' | 'female'; height_cm: number; weight: number; muscle: number; measures: Record<string, number> }
  reached: Record<string, number>
  /** cm per 0.1 on the slider */
  effect: Record<'waist-circ' | 'hips-circ' | 'bust-circ', number>
}

/** Bounded least squares. The sliders should stray no further from the typical figure than necessary. */
export function buildAvatar(goal: Targets, male: boolean): Avatar {
  const weights = model.models[male ? 'male' : 'female'], rest = N - 3
  const used = model.measures.map((m, i) => ({ i, goal: goal[m] })).filter(u => u.goal)
  const start = [((goal.height?.cm ?? 170) - 170) / 10, 0.5, MUSCLE, ...Array(rest).fill(0)], spread = [1, 0.4, 0.12, ...Array(rest).fill(0.8)]
  const low = [-3, 0, 0.1, ...Array(rest).fill(-1)], high = [4, 1, 0.9, ...Array(rest).fill(1)]
  const residuals = (x: number[]) => {
    const p = predict(weights, x)
    return [...used.map(u => (p[u.i] - u.goal.cm) / u.goal.tolerance), ...x.map((v, i) => (v - start[i]) / spread[i])]
  }
  const squares = (r: number[]) => r.reduce((s, v) => s + v * v, 0)
  let x = start.slice(), r = residuals(x), damping = 1
  for (let round = 0; round < 60 && damping < 1e8; round++) {
    const step = 1e-3
    const J = x.map((_, i) => residuals(x.map((v, k) => k === i ? v + step : v)).map((v, j) => (v - r[j]) / step))
    const gradient = J.map(a => -a.reduce((s, v, j) => s + v * r[j], 0))
    const A = J.map((a, i) => J.map((b, j) => a.reduce((s, v, m) => s + v * b[m], 0) * (i === j ? 1 + damping : 1)))
    const d = solve(A, gradient), next = x.map((v, i) => Math.min(high[i], Math.max(low[i], v + d[i]))), rNext = residuals(next)
    const gain = squares(r) - squares(rNext)
    if (gain <= 0) { damping *= 5; continue }
    x = next; r = rNext; damping /= 4
    if (gain < 1e-6) break
  }
  const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits
  const effect = (slider: string, measure: string) => {
    const i = model.parameters.indexOf(slider), m = model.measures.indexOf(measure)
    const at = (d: number) => predict(weights, x.map((v, k) => k === i ? v + d : v))[m]
    return round((at(0.1) - at(-0.1)) / 2, 2)
  }
  const p = predict(weights, x)
  return {
    command: {
      make: true, start: 'typical', sex: male ? 'male' : 'female', height_cm: round(170 + 10 * x[0], 1), weight: round(x[1], 3), muscle: round(x[2], 3),
      measures: Object.fromEntries(model.parameters.slice(3).map((name, i) => [name, round(x[i + 3], 3)])),
    },
    effect: { 'waist-circ': effect('waist-circ', 'navel'), 'hips-circ': effect('hips-circ', 'hip'), 'bust-circ': effect('bust-circ', 'bust') },
    reached: Object.fromEntries(model.measures.map((m, i) => [m, round(p[i], 1)])),
  }
}
