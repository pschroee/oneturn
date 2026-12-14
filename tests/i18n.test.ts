import { expect, test } from 'vitest'
import { textFor } from '../src/i18n'

/** Every text of a language with its path */
const entries = (value: unknown, path = ''): [string, string][] =>
  typeof value === 'function' ? [[path, value('1', '2')]]
    : typeof value === 'object' ? Object.entries(value!).flatMap(([k, v]) => entries(v, `${path}.${k}`)) : [[path, String(value)]]

test('both languages are complete', () => {
  const en = entries(textFor('en')), de = entries(textFor('de'))
  expect(de.map(([path]) => path)).toEqual(en.map(([path]) => path))
  expect([...en, ...de].filter(([, text]) => !text)).toEqual([])
  // Same text in both languages is usually a forgotten translation
  const same = en.filter(([path, text], i) => text === de[i][1] && text.length > 12).map(([path]) => path)
  expect(same).toEqual([])
})
