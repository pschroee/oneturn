import { writeFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { buildAvatar, targets } from '../src/avatar'
import { asAiMessage, asSlm, asText } from '../src/exports'
import { textFor } from '../src/i18n'
import { asPdf } from '../src/pdf'
import { MAN, WOMAN } from './bodies'

const en = textFor('en'), de = textFor('de')

test.each([['man', MAN], ['woman', WOMAN]] as const)('avatar from measurements: %s', (_, m) => {
  const goal = targets(m), { male } = m.person, a = buildAvatar(goal, male!)
  for (const k of ['height', 'bust', 'waist', 'navel', 'hip']) expect(Math.abs(a.reached[k] - goal[k].cm), k).toBeLessThan(k === 'height' ? 1 : 3)
  expect(Object.values(a.command.measures).every(v => v >= -1 && v <= 1)).toBe(true)
  expect(buildAvatar(targets(m, 1), male!).reached.hip).toBeGreaterThan(buildAvatar(targets(m, -1), male!).reached.hip + 2)
})

test.each([['en', en], ['de', de]] as const)('message for AI: %s', (language, t) => {
  for (const m of [MAN, WOMAN, { ...MAN, clothing: 'loose' as const, uncertain: true }]) {
    const message = asAiMessage(m, t), avatars = [...message.matchAll(/```json\n(\{"make".*\})\n```/g)].map(x => JSON.parse(x[1]))
    expect(avatars.map(a => a.sex)).toEqual(Array(3).fill(m.person.male ? 'male' : 'female'))
    expect(message).not.toMatch(/undefined|NaN|\[object/)
    if (process.env.MESSAGE) writeFileSync(`${process.env.MESSAGE}-${language}.md`, message)
  }
  expect(asAiMessage({ ...MAN, person: { ...MAN.person, male: undefined } }, t)).toContain(t.ai.askSex)
})

test('text, measurement file and PDF', async () => {
  const m = { ...WOMAN, values: { ...WOMAN.values, waist: { cm: 70.5, source: 'tape' as const, error: 1 } } }
  expect(asText(m, en)).toContain('Waist: 70.5 cm ±1 (tape)')
  expect(asText(m, de)).toContain('Taillenumfang: 70,5 cm ±1 (Maßband)')
  expect(JSON.parse(asSlm(m, en))).toMatchObject({ format: 'measurements', units: 'mm' })
  expect(JSON.parse(asSlm(m, en)).measurements.find((x: { key: string }) => x.key === 'waist').value).toBe(705)
  for (const t of [en, de]) {
    const pdf = Buffer.from(await asPdf(m, t).arrayBuffer()).toString('latin1')
    expect(pdf.startsWith('%PDF-1.4')).toBe(true)
    expect(pdf).not.toContain('?')   // every character exists in the font
  }
})
