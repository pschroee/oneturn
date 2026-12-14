import { createContext, useContext } from 'react'
import de from './de'
import en, { type Text } from './en'

export type { Text }
const languages = { en, de }
export type Language = keyof typeof languages
export const textFor = (l: Language): Text => languages[l]

const supported = (l: string): l is Language => l in languages
/** ?lang=de in the address wins, then the languages of the device, then English. Nothing is stored. */
export function detectLanguage(): Language {
  const wanted = new URLSearchParams(location.search).get('lang')
  return [wanted ?? '', ...navigator.languages.map(l => l.slice(0, 2).toLowerCase())].find(supported) ?? 'en'
}

const Context = createContext<Text>(en)
export const TextProvider = Context.Provider
export const useText = () => useContext(Context)

export const formatNumber = (t: Text, n: number) => n.toLocaleString(t.locale, { maximumFractionDigits: 2, useGrouping: false })
export const formatDate = (t: Text, d: Date) => d.toLocaleDateString(t.locale, { day: 'numeric', month: 'long', year: 'numeric' })
