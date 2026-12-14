/** The measurements, all in cm. Names and definitions live in the language files. */
export const KEYS = [
  'height', 'bust', 'waist', 'hip', 'arm_length', 'inseam',
  'belly', 'shoulder_to_elbow', 'underbust', 'upper_arm', 'wrist', 'neck', 'shoulder_width', 'back_length', 'waist_to_hip', 'head',
  'waist_to_floor', 'waist_to_knee', 'rise', 'thigh', 'knee', 'calf', 'ankle',
] as const
export type Key = (typeof KEYS)[number]

/** How the results are grouped on the page, in the text and in the PDF */
export const GROUPS = {
  main: ['height', 'bust', 'waist', 'belly', 'hip', 'arm_length', 'inseam'],
  top: ['underbust', 'neck', 'shoulder_width', 'back_length', 'waist_to_hip', 'shoulder_to_elbow', 'upper_arm', 'wrist', 'head'],
  bottom: ['waist_to_floor', 'waist_to_knee', 'rise', 'thigh', 'knee', 'calf', 'ankle'],
} as const satisfies Record<string, readonly Key[]>
export type Group = keyof typeof GROUPS

/** entered: typed in. camera: seen by the camera. estimate: from height, weight and sex or from other values. tape: corrected by hand. */
export type Source = 'entered' | 'camera' | 'estimate' | 'tape'
/** phone: propped up, front camera. helper: a second person films with the rear camera. laptop: on a table, landscape */
export type Device = 'phone' | 'helper' | 'laptop'
export type Clothing = 'tight' | 'normal' | 'loose'

/** error: ± in cm. For two out of three people the true value lies within it. */
/** check: result of the independent geometric calculation, only given if it disagrees clearly */
export interface Value { cm: number; source: Source; error?: number; check?: number }
export type Values = Partial<Record<Key, Value>>

/** weight: optional, the network also works without it */
export interface Person { height: number; weight?: number; male?: boolean }

/** Everything the result page and the exports need. Only ever kept in memory. */
export interface Measurement { date: Date; person: Person; clothing: Clothing; uncertain: boolean; values: Values }
