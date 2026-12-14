import { facing, P, sample, scaleOf, type Frame } from './geometry'
import type { Text } from './i18n'
import type { Device } from './measurements'

export type Phase = 'loading' | 'position' | 'hold' | 'turning'
/** check: position in the checklist (device, picture, direction, arms, feet). Also the order in which things are checked. */
export interface Hint { check: number; key: keyof Text['hints'] }

/** Says what is in the way right now, or null if measuring can go ahead. */
export function findHint(f: Frame | null, tilt: number, phase: Phase, height: number, device: Device): Hint | null {
  const hint = (check: number, key: Hint['key']): Hint => ({ check, key }), helper = device === 'helper', laptop = device === 'laptop'
  if (Math.abs(tilt) > 8) return hint(0, helper ? 'tiltedHelper' : 'tilted')
  if (!f) return hint(1, helper ? 'nobodyHelper' : 'nobody')
  const q = f.points, floor = Math.max(q[P.ankleL].y, q[P.ankleR].y), head = q[P.nose].y, tall = floor - head
  if (floor > 0.96) return hint(1, laptop && head > 0.12 ? 'feetLaptop' : helper ? 'feetHelper' : 'feet')
  if (!scaleOf(f, height) || head < 0.07) return hint(1, laptop && floor < 0.9 ? 'headLaptop' : helper ? 'headHelper' : 'head')
  if (tall < 0.42) return hint(1, helper ? 'farHelper' : 'far')
  const x = (q[P.hipL].x + q[P.hipR].x) / 2
  // Facing the camera, the person's left side is on the right of the unmirrored picture
  if (Math.abs(x - 0.5) > 0.2) return hint(1, helper ? 'centreHelper' : phase === 'turning' ? 'centreTurning' : x > 0.5 ? 'stepRight' : 'stepLeft')
  if (phase === 'turning') return null
  if (Math.abs(facing(f.world)) > 25) return hint(2, 'faceCamera')
  const distance = (wrist: number, hip: number) => (Math.abs(q[wrist].x - q[hip].x) * f.width) / f.height / tall
  if (Math.min(distance(P.wristL, P.hipL), distance(P.wristR, P.hipR)) < 0.08) return hint(3, 'armsDown')
  // There has to be background between elbow and torso, otherwise arm and body merge
  const gap = (elbow: number, hip: number) => Array.from({ length: 19 }, (_, i) => (i + 1) / 20).some(t =>
    sample(f, (q[elbow].x + t * (q[hip].x - q[elbow].x)) * f.width, (q[elbow].y + 0.2 * (q[hip].y - q[elbow].y)) * f.height) < 0.5)
  if (!gap(P.elbowL, P.hipL) || !gap(P.elbowR, P.hipR)) return hint(3, 'armsGap')
  if (sample(f, ((q[P.kneeL].x + q[P.kneeR].x) / 2) * f.width, ((q[P.kneeL].y + q[P.kneeR].y) / 2) * f.height) > 0.5) return hint(4, 'feetApart')
  return null
}
