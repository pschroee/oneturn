import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { loadNetwork } from './network'

test('the app computes the same as the training', () => {
  const s = JSON.parse(readFileSync('tests/network-sample.json', 'utf8')), network = loadNetwork()
  const seen = network.fromSilhouette(s.x.slice(0, 480), s.x.slice(480), s), usual = network.fromStature(s)
  for (const [k, v] of Object.entries(s.expected as Record<string, number>)) expect(Math.abs(seen[k as keyof typeof seen].cm - v), k).toBeLessThan(0.05)
  for (const [k, v] of Object.entries(s.stature as Record<string, number>)) expect(Math.abs(usual[k as keyof typeof usual].cm - v), k).toBeLessThan(0.01)
})
