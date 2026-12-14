/** Combines network, statistics and geometry into the final measurements. */
import { circumferences, extreme, mean, median, missingSides, type Profile, type Stance } from './geometry'
import type { Clothing, Key, Person, Source, Values } from './measurements'
import { stature, type Network } from './network'
import { medianEdges, viewOf, VIEWS } from './outline'
import statureModel from './stature.json'

/** Outer arm length minus the distance between the joints */
export const ARM_OUTSIDE = 3
/** The bones lie outside the centres of the joints. Approximations. */
const SHOULDERS_OUTSIDE = 3, UPPER_ARM_OUTSIDE = 1.5
/** Shoulder bone to the tip of the elbow as a share of arm length, median in ANSUR II, nearly the same for both sexes */
export const ELBOW_SHARE = 0.615
/** Height of the navel as a share of body height, mean in ANSUR II */
const NAVEL = 0.602
/** The narrowest place lies this much above the navel, as a share of body height. Median of 1,457 men in NOMO-3d-4K. */
const WAIST_ABOVE_NAVEL = 0.038
/** Height of the 7th cervical vertebra as a share of body height, approximation */
const NAPE = 0.855
/** Distance from the hip landmark to the crotch as a share of body height */
const CROTCH_BELOW_HIP = 0.06
/** Beyond this disagreement in cm between network and geometry, the ± grows */
const DOUBT = 6

/** Mean values by height, weight and sex, fitted on ANSUR II (training/stature.py) */
const usual = (person: Person) => {
  const features = stature(person)
  return (key: keyof typeof statureModel) => {
    const { w, b, error } = statureModel[key]
    return { cm: w.reduce((s, v, i) => s + v * features[i], b), error }
  }
}

/** Waist, bust and hips from geometry alone. Serves as an independent check of the network. */
function torso(profiles: Profile[], H: number) {
  const clean = circumferences(profiles), fallback = circumferences(profiles, 'raw')
  const c = clean.map((v, h) => Number.isFinite(v) ? v : fallback[h])
  let waist = extreme(c, 0.57 * H, 0.69 * H, 'min')
  // If the narrowest place lies at the end of the search range there is no visible waist
  const hasWaist = waist.h > 0.57 * H + 1.5 && waist.h < 0.69 * H - 1.5
  if (!hasWaist) { const h = Math.round(0.61 * H); waist = { h, cm: mean([c[h - 1], c[h], c[h + 1]]) } }
  // The silhouette suddenly widens where the arms begin. The bust lies just below.
  let armpit = Math.round(0.76 * H)
  for (let h = Math.round(0.68 * H); h < armpit; h++) if (c[h + 2] - c[h] > 8) armpit = h - 2
  const bust = extreme(c, 0.68 * H, Math.max(armpit, Math.round(0.695 * H)), 'max')
  return {
    waist, bust, hasWaist, belly: c[Math.round(NAVEL * H)], underbust: c[Math.round(bust.h - 0.045 * H)],
    hip: extreme(c, 0.49 * H, Math.min(0.57 * H, waist.h - 0.05 * H), 'max'), head: extreme(c, 0.91 * H, 0.96 * H, 'max').cm,
  }
}

/** Rough limits as a share of body height. Deliberately wide, they only catch measuring errors. */
const LIMITS: Partial<Record<Key, [number, number]>> = {
  bust: [0.4, 0.95], waist: [0.3, 0.95], belly: [0.3, 1], hip: [0.4, 0.95], underbust: [0.35, 0.9], arm_length: [0.27, 0.39], shoulder_to_elbow: [0.13, 0.23],
  inseam: [0.4, 0.52], upper_arm: [0.1, 0.28], wrist: [0.065, 0.115], neck: [0.14, 0.25], shoulder_width: [0.17, 0.29], back_length: [0.18, 0.29],
  waist_to_hip: [0.06, 0.18], head: [0.26, 0.6], waist_to_floor: [0.55, 0.69], waist_to_knee: [0.29, 0.42], rise: [0.11, 0.23],
  thigh: [0.22, 0.52], knee: [0.15, 0.32], calf: [0.14, 0.3], ankle: [0.085, 0.17],
}
/** Values that no body has, or that depend on such a value */
export function implausible(raw: Partial<Record<Key, number>>, H: number): Set<Key> {
  const bad = new Set<Key>(), has = (k: Key) => Number.isFinite(raw[k])
  for (const [k, [from, to]] of Object.entries(LIMITS) as [Key, [number, number]][]) if (has(k) && (raw[k]! < from * H || raw[k]! > to * H)) bad.add(k)
  if (raw.head! > 66) bad.add('head')
  if (bad.has('inseam') || !has('inseam')) for (const k of ['rise', 'thigh'] as const) if (has(k)) bad.add(k)   // both depend on the crotch height
  if (raw.knee! > 0.85 * raw.thigh!) bad.add('thigh').add('knee')
  return bad
}
/** This many impossible values at once point to loose clothing or a disturbed silhouette */
const TOO_MANY = 3

export interface Result {
  values: Values
  clothing: Clothing
  /** Said to be tight, but several raw values were impossible: arms at the body, busy background or loose clothing after all */
  uncertain: boolean
  /** What was not recorded well enough */
  missing: { front: boolean; side: boolean; arms: boolean; sides: number[] }
}

export function estimate(profiles: Profile[], stances: Stance[], person: Person, clothing: Clothing, network: Network): Result {
  const H = person.height, tight = clothing === 'tight', values: Values = { height: { cm: H, source: 'entered' } }
  const seen = (k: keyof Stance) => median(stances.map(s => s[k]))
  const set = (k: Key, cm: number, error: number, source: Source) => { values[k] = { cm: Math.round(cm * 2) / 2, error: Math.round(error * 2) / 2, source } }

  // Too little space between the legs means hanging trouser fabric. Then average hip joint and usual share of body height.
  const t = torso(profiles, H), crotch = seen('crotch'), hipBased = (seen('hipHeight') + (0.45 - CROTCH_BELOW_HIP) * H) / 2
  const inseam = crotch > 0.41 * H && crotch < 0.52 * H ? crotch : hipBased
  const raw: Partial<Record<Key, number>> = {
    bust: t.bust.cm, waist: t.waist.cm, belly: t.belly, hip: t.hip.cm, underbust: t.underbust, head: t.head, inseam,
    arm_length: seen('arm') + ARM_OUTSIDE, shoulder_to_elbow: seen('upperArmLength') + UPPER_ARM_OUTSIDE, shoulder_width: seen('shoulders') + SHOULDERS_OUTSIDE,
    thigh: Math.PI * seen('thigh'), knee: Math.PI * seen('knee'), calf: Math.PI * seen('calf'), ankle: Math.PI * seen('ankle'),
    upper_arm: Math.PI * seen('upperArm'), wrist: Math.PI * seen('wrist'), neck: Math.PI * seen('neck'),
    waist_to_floor: t.waist.h, waist_to_knee: t.waist.h - seen('kneeHeight'), rise: t.waist.h - inseam, back_length: NAPE * H - t.waist.h, waist_to_hip: t.waist.h - t.hip.h,
  }
  const bad = implausible(raw, H), good = (k: Key) => Number.isFinite(raw[k]) && !bad.has(k) ? raw[k] : undefined

  // Network: learned from photos and from bodies with garment measurements. Loose clothing hides the body, then only stature counts.
  const views = VIEWS.map((_, v) => {
    const list = profiles.filter(p => p.edges && viewOf(p.angle) === v).map(p => p.edges!)
    return list.length ? medianEdges(list) : null
  })
  // The back shows the same outline as the front
  views[0] ??= (back => back.length ? medianEdges(back) : null)(profiles.filter(p => p.edges && Math.abs(p.angle) > 168).map(p => p.edges!))
  const [front, , side] = views, visible = tight && !!front && !!side
  const e = visible ? network.fromSilhouette(views, person) : network.fromStature(person)
  const source = visible ? 'camera' : 'estimate'
  for (const k of ['bust', 'waist', 'belly', 'hip', 'thigh', 'knee', 'calf', 'ankle', 'upper_arm', 'wrist', 'neck', 'shoulder_width', 'inseam', 'underbust'] as const) {
    if (k === 'underbust' && person.male) continue   // irrelevant for menswear
    const other = visible && (k === 'waist' || k === 'belly' || k === 'hip') ? good(k) : undefined
    const gap = other === undefined ? 0 : Math.abs(other - e[k].cm)
    set(k, e[k].cm, Math.max(e[k].error, gap > DOUBT ? gap / 2 : 0), source)
    if (gap > DOUBT) values[k]!.check = Math.round(other! * 2) / 2
  }

  // Lengths: joints in the image and the usual length for this stature are two independent sources
  const s = usual({ ...person, weight: person.weight ?? e.weight.cm }), arm = good('arm_length'), armLength = arm === undefined ? s('arm_length').cm : (arm + s('arm_length').cm) / 2
  set('head', s('head').cm, s('head').error, 'estimate')
  set('arm_length', armLength, s('arm_length').error, arm === undefined ? 'estimate' : 'camera')
  // Not from the joints in the image: the tip of the elbow lies clearly below the centre of the joint
  set('shoulder_to_elbow', ELBOW_SHARE * armLength, 1.5, 'estimate')

  // Waist height: learned for women. Many men have no clearly narrowest place, so what the camera sees there jumps between
  // two measurements. The usual height is repeatable, but less certain.
  const navel = s('navel_height').cm, women = person.male === false, doubt = women ? 2.5 : 4
  const waist = women ? e.waist_height.cm : navel + WAIST_ABOVE_NAVEL * H
  set('waist_to_floor', waist, women ? Math.max(1, e.waist_height.error) : doubt, women ? source : 'estimate')
  set('back_length', s('back_length').cm - (waist - navel), doubt, 'estimate')
  set('waist_to_hip', waist - s('hip_height').cm, Math.max(3, doubt), 'estimate')
  set('waist_to_knee', waist - s('knee_height').cm, doubt, 'estimate')
  set('rise', waist - e.inseam.cm, doubt, 'estimate')

  return {
    values, clothing, uncertain: tight && bad.size >= TOO_MANY,
    missing: { front: !front, side: !side, arms: arm === undefined, sides: missingSides(profiles, H) },
  }
}

/** sides: record only these sides again, empty = the whole turn */
export type Retake = { part: 'stand' } | { part: 'turn'; sides: number[] }
/**
 * Does anything have to be repeated? Only if something is really missing. Loose clothing is no reason:
 * it hangs differently next time and the result does not get better.
 */
export function retake({ clothing, missing }: Result): Retake | null {
  if (clothing !== 'tight') return null
  if (missing.front || missing.side) {
    const sides = new Set([...missing.sides, ...(missing.front ? [0] : []), ...(missing.side ? [1, 3] : [])])
    return { part: 'turn', sides: sides.size < 4 ? [...sides].sort() : [] }
  }
  return missing.arms ? { part: 'stand' } : null
}

/** Merges several attempts: per measurement the median of the most reliable source */
export function merge(all: Result[]): Result {
  const last = all[all.length - 1], values: Values = {}
  for (const k of new Set(all.flatMap(r => Object.keys(r.values) as Key[]))) {
    const there = all.map(r => r.values[k]).filter(v => v !== undefined)
    const best = there.filter(v => v.source === 'camera'), list = best.length ? best : there
    values[k] = { ...list[list.length - 1], cm: Math.round(median(list.map(v => v.cm)) * 2) / 2 }
  }
  return { ...last, values }
}
