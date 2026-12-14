import { useEffect, useRef, useState } from 'react'
import type { Result } from './estimate'
import { Guide } from './Guide'
import { detectLanguage, formatNumber, TextProvider, textFor, type Language } from './i18n'
import { Measure } from './Measure'
import type { Clothing, Device, Measurement, Person } from './measurements'
import { parseHeight, parseNumber, tiltOf } from './numbers'
import { Results } from './Results'
import { say } from './speech'

const REPOSITORY = 'https://github.com/pschroee/oneturn'
const DEVICES: Device[] = ['phone', 'helper', 'laptop'], CLOTHING: Clothing[] = ['tight', 'normal', 'loose']
const BUILDS = [['female', false], ['male', true], ['none', undefined]] as const

export function App() {
  const [language, setLanguage] = useState<Language>(detectLanguage), t = textFor(language)
  const [screen, setScreen] = useState<'home' | 'guide' | 'measure'>('home')
  const [measurement, setMeasurement] = useState<Measurement | null>(null)   // only in memory, never stored
  const [round, setRound] = useState(0)                                      // a new value starts measuring from scratch
  const [height, setHeight] = useState(''), [weight, setWeight] = useState(''), [male, setMale] = useState<boolean | undefined>()
  const [clothing, setClothing] = useState<Clothing>('tight')
  const [device, setDevice] = useState<Device>(() => matchMedia('(pointer: fine)').matches ? 'laptop' : 'phone')
  const tilt = useRef<number | null>(null), listening = useRef(false)
  const person: Person = { height: parseHeight(height), weight: parseNumber(weight) || undefined, male }
  const valid = person.height >= 80 && person.height <= 220 && (person.weight ? person.weight >= 20 && person.weight <= 300 : clothing === 'tight')

  useEffect(() => {
    document.documentElement.lang = language
    document.title = `OneTurn · ${t.tagline}`
  }, [language])
  const switchLanguage = () => {
    const next = language === 'de' ? 'en' : 'de', url = new URL(location.href)
    url.searchParams.set('lang', next)
    history.replaceState(history.state, '', url)
    setLanguage(next)
  }

  // Guide and measuring sit one step deeper in the history: the back button ends them instead of leaving the page
  const open = (s: 'guide' | 'measure') => {
    if (!history.state?.inside) history.pushState({ inside: true }, '')
    setScreen(s)
  }
  const leave = () => {
    setScreen('home')
    if (history.state?.inside) history.back()
  }
  useEffect(() => {
    const back = () => setScreen('home')
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])

  const start = async () => {
    say(t.go, t.speech, true)   // iOS only allows speech that begins with a tap
    const Orientation = window.DeviceOrientationEvent as (typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> }) | undefined
    await Orientation?.requestPermission?.().catch(() => '')
    if (!listening.current) {
      listening.current = true
      window.addEventListener('deviceorientation', e => { if (e.beta !== null) tilt.current = tiltOf(e.beta, e.gamma ?? 0) })
    }
    setRound(n => n + 1)
    open('measure')
  }

  // Warn before an accidental reload. Not every phone browser shows this, which is why the page also says so.
  useEffect(() => {
    if (!measurement) return
    const stop = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', stop)
    if (import.meta.env.DEV) Object.assign(window, { measurement })   // for the end-to-end test
    return () => window.removeEventListener('beforeunload', stop)
  }, [measurement])

  const accept = ({ values, clothing, uncertain }: Result) => {
    // Own tape measure values survive a repetition
    const tape = Object.fromEntries(Object.entries(measurement?.values ?? {}).filter(([, v]) => v.source === 'tape'))
    setMeasurement({ date: new Date(), person, clothing, uncertain, values: { ...values, ...tape } })
    leave()
  }
  const reset = () => { setMeasurement(null); setHeight(''); setWeight(''); setMale(undefined) }

  const content = () => {
    if (screen === 'measure') return <Measure key={round} {...{ person, clothing, device, tilt }} done={accept} quit={leave} restart={() => setRound(n => n + 1)} />
    if (screen === 'guide') return <Guide device={device} start={start} back={leave} />
    if (measurement) return <Results m={measurement} change={m => { setMeasurement(m); setHeight(formatNumber(t, m.person.height)) }} again={start} guide={() => open('guide')} reset={reset} />
    return (
      <main className="page">
        <header>
          <h1>OneTurn</h1>
          <button className="language" onClick={switchLanguage} lang={language === 'de' ? 'en' : 'de'}>{t.otherLanguage}</button>
        </header>
        <p className="tagline">{t.tagline}</p>
        <p>{t.intro}</p>
        <section className="private"><h2>🔒 {t.privacyTitle}</h2><p>{t.privacy}</p></section>
        <ol className="overview">{t.overview.map(([bold, rest]) => <li key={bold}><b>{bold}</b> {rest}</li>)}</ol>
        <form onSubmit={e => { e.preventDefault(); if (valid) open('guide') }}>
          <label>{t.height}
            <input name="height" inputMode="decimal" value={height} onChange={e => setHeight(e.target.value)} placeholder="170" required />
            <small>{t.heightHint}</small>
          </label>
          <label>{clothing === 'tight' ? t.weightOptional : t.weight}
            <input name="weight" inputMode="decimal" value={weight} onChange={e => setWeight(e.target.value)} placeholder="70" required={clothing !== 'tight'} />
            <small>{t.weightHint}</small>
          </label>
          <fieldset className="inline">
            <legend>{t.build}</legend>
            {BUILDS.map(([k, value]) => <label key={k}><input type="radio" name="build" value={k} checked={male === value} onChange={() => setMale(value)} />{t.builds[k]}</label>)}
          </fieldset>
          <fieldset>
            <legend>{t.wearing}</legend>
            {CLOTHING.map(k => <label key={k}><input type="radio" name="clothing" value={k} checked={clothing === k} onChange={() => setClothing(k)} /><span>{t.clothing[k][0]}<small>{t.clothing[k][1]}</small></span></label>)}
          </fieldset>
          <fieldset>
            <legend>{t.measuringWith}</legend>
            {DEVICES.map(k => <label key={k}><input type="radio" name="device" value={k} checked={device === k} onChange={() => setDevice(k)} /><span>{t.devices[k][0]}<small>{t.devices[k][1]}</small></span></label>)}
          </fieldset>
          <button className="primary" disabled={!valid} data-test="guide">{t.toGuide}</button>
          <small className="note">{t.noHandheld}</small>
        </form>
        <footer>
          <h2>{t.about}</h2>
          {t.aboutText.map(line => <p key={line}>{line}</p>)}
          <p><a href={REPOSITORY} target="_blank" rel="noreferrer">{t.source}</a></p>
        </footer>
      </main>
    )
  }
  return <TextProvider value={t}>{content()}</TextProvider>
}
