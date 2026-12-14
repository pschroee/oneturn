import { useState } from 'react'
import { asAiMessage, asText } from './exports'
import { formatDate, formatNumber, useText } from './i18n'
import { GROUPS, type Group, type Key, type Measurement, type Values } from './measurements'
import { parseNumber } from './numbers'
import { asPdf } from './pdf'

interface Props { m: Measurement; change: (m: Measurement) => void; again: () => void; guide: () => void; reset: () => void }

export function Results({ m, change, again, guide, reset }: Props) {
  const t = useText(), [note, setNote] = useState('')

  const correct = (key: Key, text: string) => {
    const cm = parseNumber(text)
    if (!(cm > 0) || cm === m.values[key]?.cm) return
    if (key !== 'height') return change({ ...m, values: { ...m.values, [key]: { cm, source: 'tape', error: 1 } } })
    // Height is the scale: everything the camera measured grows with it
    const f = cm / m.values.height!.cm
    const values: Values = Object.fromEntries(Object.entries(m.values).map(([k, v]) => [k, v.source === 'tape' ? v : { ...v, cm: Math.round(v.cm * f * 2) / 2, check: v.check && Math.round(v.check * f * 2) / 2 }]))
    change({ ...m, person: { ...m.person, height: cm }, values: { ...values, height: { cm, source: 'entered' } } })
  }
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => setNote(t.copied), () => setNote(t.copyFailed))
  const download = () => {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(asPdf(m, t)), download: `${t.file}.pdf` })
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  }
  const row = (key: Key) => {
    const v = m.values[key], [name, how] = t.measures[key]
    if (!v) return null
    return (
      <li key={key}>
        <label>
          <span><b>{name}</b><small>{how}</small></span>
          <span className="value">
            <input key={v.cm} inputMode="decimal" defaultValue={formatNumber(t, v.cm)} onBlur={e => correct(key, e.target.value)} aria-label={t.inCm(name)} />
            <small className={v.source}>{t.sources[v.source]}{v.error !== undefined && ` ±${formatNumber(t, v.error)}`}</small>
            {v.check !== undefined && <small className="estimate">{t.check(formatNumber(t, v.check))}</small>}
          </span>
        </label>
      </li>
    )
  }
  return (
    <main className="page">
      <h1>{t.resultsTitle}</h1>
      <p>{t.resultsIntro(formatDate(t, m.date))}</p>
      {m.uncertain && <p className="warning"><b>{t.uncertain[0]}</b> {t.uncertain[1]}</p>}
      {m.clothing !== 'tight' && <p className="warning"><b>{t.throughClothing[0]}</b> {t.throughClothing[1]}</p>}
      <details>
        <summary>{t.tapeTitle}</summary>
        <ul>{t.tape.map(line => <li key={line}>{line}</li>)}</ul>
      </details>
      {(Object.keys(GROUPS) as Group[]).map(group => (
        <section key={group}>
          <h2>{t.groups[group]}</h2>
          <ul className="values">{GROUPS[group].map(row)}</ul>
        </section>
      ))}
      <h2>{t.share}</h2>
      <p className="private"><b>{t.notStored[0]}</b> {t.notStored[1]}</p>
      <button className="primary" onClick={() => copy(asAiMessage(m, t))} data-test="copy-ai">{t.copyAi}</button>
      <button onClick={() => copy(asText(m, t))} data-test="copy-text">{t.copyText}</button>
      <button onClick={download} data-test="pdf">{t.downloadPdf}</button>
      <p role="status">{note}</p>
      <div className="buttons">
        <button onClick={again}>{t.again}</button>
        <button onClick={guide}>{t.guide}</button>
      </div>
      <button onClick={() => { if (confirm(t.resetConfirm)) reset() }}>{t.reset}</button>
    </main>
  )
}
