import { expect, test } from 'vitest'
import { estimate, implausible, merge, retake } from '../src/estimate'
import { circumferences, fold, missingSides, profileOf, scaleOf, stanceOf, type Frame, type Point, type Profile } from '../src/geometry'
import { KEYS, type Clothing, type Person } from '../src/measurements'
import { tiltOf } from '../src/numbers'
import { loadNetwork } from './network'

const W = 360, H = 640, FOCAL = 0.8 * H, DISTANCE = 230, HEIGHT = 170, CAMERA = 95

/** Puts a model figure through a pinhole camera: elliptical torso, head, two legs, arms held away from the body. */
function camera(angle: number, tilt = 0): Frame {
  const a = (angle * Math.PI) / 180, n = (tilt * Math.PI) / 180
  const inside = (x: number, h: number) => {
    if (h < 0 || h > HEIGHT) return false
    if (h > 145) return Math.abs(x) < 8
    if (h > 78) {
      const r = h < 92 ? 18 : h < 106 ? 13 : 16
      if (Math.abs(x) < Math.hypot(r * Math.cos(a), 0.7 * r * Math.sin(a))) return true
    } else if (Math.abs(Math.abs(x) - 11 * Math.cos(a)) < 7) return true
    const s = (138 - h) / 45    // arms reach 45 cm down and 30 cm out
    return angle === 0 && s > 0 && s < 1 && Math.abs(Math.abs(x) - 18 - 30 * s) < 5
  }
  const project = (x: number, h: number): Point => {
    const y = CAMERA - h, depth = y * Math.sin(n) + DISTANCE * Math.cos(n)
    return { x: ((x / depth) * FOCAL + W / 2) / W, y: (((y * Math.cos(n) - DISTANCE * Math.sin(n)) / depth) * FOCAL + H / 2) / H, z: 0 }
  }
  const mask = new Float32Array(W * H)
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = (i - W / 2) / FOCAL, v = (j - H / 2) / FOCAL, z = Math.cos(n) - v * Math.sin(n)
    if (inside((u / z) * DISTANCE, CAMERA - ((v * Math.cos(n) + Math.sin(n)) / z) * DISTANCE)) mask[j * W + i] = 1
  }
  const points: Point[] = Array(33).fill(project(0, 100))
  const pair = (i: number, x: number, h: number) => { points[i] = project(x, h); points[i + 1] = project(-x, h) }
  points[0] = project(0, 155)
  pair(11, 18, 138); pair(13, 33, 115.5); pair(15, 48, 93); pair(19, 52, 87); pair(23, 9, 88); pair(25, 11, 45); pair(27, 11, 0.039 * HEIGHT)
  const world: Point[] = Array(33).fill({ x: 0, y: 0, z: 0 })
  for (const i of [11, 23]) { world[i] = { x: Math.cos(a), y: 0, z: Math.sin(a) }; world[i + 1] = { x: -Math.cos(a), y: 0, z: -Math.sin(a) } }
  return { width: W, height: H, mask, points, world, tilt }
}
const ellipse = (a: number, b: number) => Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))
const turn = (tilt = 0) => Array.from({ length: 24 }, (_, i) => profileOf(camera(i * 15 + 1, tilt), HEIGHT)!)

const network = loadNetwork(), stances = [stanceOf(camera(0), HEIGHT)!], MAN: Person = { height: HEIGHT, weight: 70, male: true }
const run = (profiles: Profile[], clothing: Clothing = 'tight', person = MAN) => estimate(profiles, stances, person, clothing, network)

test.each([0, 6, -6])('circumference of an ellipse from silhouettes, camera tilted by %i°', tilt => {
  const c = circumferences(turn(tilt))
  expect(Math.abs(c[85] - ellipse(18, 12.6))).toBeLessThan(1.5)
  expect(Math.abs(c[100] - ellipse(13, 9.1))).toBeLessThan(1.5)
})

test('lengths from the front view', () => {
  expect(Math.abs(stances[0].crotch - 78)).toBeLessThan(1.5)
  expect(Math.abs(stances[0].arm - Math.hypot(30, 45))).toBeLessThan(1)
  expect(Math.abs(stances[0].shoulders - 36)).toBeLessThan(0.5)
})

test('missing angles are bridged, too few are rejected', () => {
  expect(scaleOf(camera(0), HEIGHT)!.cm(W / 2, 0).h).toBeGreaterThan(HEIGHT)
  const all = turn()
  expect(Math.abs(circumferences(all.filter(p => Math.abs(fold(p.angle) - 55) > 15))[85] - circumferences(all)[85])).toBeLessThan(1)
  expect(circumferences(all.filter(p => fold(p.angle) < 50))[85]).toBeNaN()
})

test('oblique views with a sleeve do not inflate the circumference', () => {
  const sleeves = turn().map(p => (fold(p.angle) > 25 && fold(p.angle) < 68 ? { ...p, widths: p.widths.map(w => w * 1.4) } : p))
  expect(Math.abs(circumferences(sleeves)[85] - circumferences(turn())[85])).toBeLessThan(2)
})

test('impossible values are recognised', () => {
  const raw = { bust: 100, waist: 85, hip: 100, arm_length: 60, inseam: 50, upper_arm: 190, wrist: 26, neck: 48, head: 105, rise: 50, thigh: 50, knee: 49, calf: 40 }
  expect([...implausible(raw, 180)].sort()).toEqual(['head', 'inseam', 'knee', 'neck', 'rise', 'thigh', 'upper_arm', 'wrist'])
})

test('every measurement is present and they agree with each other', () => {
  for (const male of [true, false, undefined]) for (const weight of [70, undefined]) {
    const v = run(turn(), 'tight', { ...MAN, male, weight }).values
    expect(KEYS.filter(k => !v[k])).toEqual(male ? ['underbust'] : [])
    expect(Object.values(v).every(x => Number.isFinite(x.cm))).toBe(true)
    expect(Math.abs(v.waist_to_floor!.cm - v.inseam!.cm - v.rise!.cm)).toBeLessThanOrEqual(0.5)
  }
})

test('the clothing stated by the person is never changed silently', () => {
  const tight = run(turn()), loose = run(turn(), 'loose')   // the angular figure has impossible legs
  expect(tight).toMatchObject({ clothing: 'tight', uncertain: true, values: { hip: { source: 'camera' } } })
  expect(loose).toMatchObject({ clothing: 'loose', uncertain: false, values: { hip: { source: 'estimate' } } })
  expect(loose.values.hip!.error).toBeGreaterThan(tight.missing.side ? 0 : 1.9)
})

test('names the missing sides and asks only for those', () => {
  const all = turn(), noSides = all.filter(p => Math.abs(Math.abs(p.angle) - 90) > 46)
  expect(missingSides(all, HEIGHT)).toEqual([])
  expect(retake(run(all))).toBeNull()
  expect(retake(run(noSides))).toEqual({ part: 'turn', sides: [1, 3] })
  expect(retake(run(noSides, 'loose'))).toBeNull()
  expect(retake({ ...run(all), missing: { front: false, side: false, arms: true, sides: [] } })).toEqual({ part: 'stand' })
  expect(merge([run(noSides), run(all)]).values.hip).toEqual(run(all).values.hip)
})

test('tilt from the motion sensor', () => {
  expect(tiltOf(90, 0)).toBeCloseTo(0)
  expect(tiltOf(80, 0)).toBeCloseTo(10)
})
