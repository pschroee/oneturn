import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { loadNetwork } from './network'

const sample = JSON.parse(readFileSync('tests/network-sample.json', 'utf8')), network = loadNetwork()
const compare = (result: object, expected: Record<string, number>, tolerance: number) => {
  for (const [k, v] of Object.entries(expected)) expect(Math.abs((result as Record<string, { cm: number }>)[k].cm - v), k).toBeLessThan(tolerance)
}

test('the app computes the same as the training, with and without the weight', () => {
  for (const s of sample.samples) compare(network.fromSilhouette(sample.views, s.person), s.expected, 0.05)
  compare(network.fromStature({ height: 180, weight: 80, male: true }), sample.stature, 0.01)
})

test('a wrong weight does little harm, missing oblique views neither', () => {
  const at = (weight?: number, views = sample.views) => network.fromSilhouette(views, { height: 180, weight, male: true }).hip.cm
  expect(Math.abs(at(85) - at(75))).toBeLessThan(5)
  expect(Number.isFinite(at(undefined, [sample.views[0], null, sample.views[2], null]))).toBe(true)
})
