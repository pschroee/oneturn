/** Two made-up people with everyday proportions */
import type { Key, Measurement, Values } from '../src/measurements'

const values = (o: Partial<Record<Key, number>>): Values => Object.fromEntries(Object.entries(o).map(([k, cm]) => [k, { cm, source: k === 'height' ? 'entered' : 'camera', ...(k !== 'height' && { error: 2 }) }]))
const body = (weight: number, male: boolean, o: Partial<Record<Key, number>>): Measurement =>
  ({ date: new Date(2026, 0, 2), person: { height: o.height!, weight, male }, clothing: 'tight', uncertain: false, values: values(o) })

export const MAN = body(80, true, { height: 180, bust: 101, waist: 86, belly: 89, hip: 100, thigh: 57, knee: 39, calf: 38, ankle: 23, upper_arm: 32, wrist: 17.5, neck: 39, shoulder_width: 42, arm_length: 60, shoulder_to_elbow: 32, inseam: 82, waist_to_floor: 110, waist_to_hip: 20, waist_to_knee: 60, rise: 28, back_length: 46, head: 57 })
export const WOMAN = body(63, false, { height: 166, bust: 91, waist: 74, belly: 80, hip: 99, thigh: 57, knee: 36, calf: 36, ankle: 22, upper_arm: 28, wrist: 15.5, neck: 33, shoulder_width: 37, arm_length: 55, shoulder_to_elbow: 29.5, inseam: 75, waist_to_floor: 103, waist_to_hip: 19, waist_to_knee: 58, underbust: 78, rise: 28, back_length: 41, head: 55 })
