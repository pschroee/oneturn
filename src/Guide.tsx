import { useEffect } from 'react'
import { useText } from './i18n'
import type { Device } from './measurements'

/** Figure made of round strokes. Arms and legs are paths, so every posture shows exactly what is asked for. */
const Figure = ({ arms, legs, x = 0 }: { arms: string; legs: string; x?: number }) => (
  <g transform={`translate(${x} 0)`}>
    <circle cx="0" cy="13" r="8.5" className="skin" />
    <path d="M0 20V28" className="limb" />
    <path d={arms} className="limb" />
    <path d={legs} className="limb" />
    <path d="M-11 29Q0 33 11 29L9 46Q8 50 11 57L12 66Q0 72 -12 66L-11 57Q-8 50 -9 46Z" className="cloth" />
  </g>
)
const LEGS_APART = 'M-6 64L-9 92L-11 118M6 64L9 92L11 118', LEGS = 'M-5 64L-6 92L-7 117M5 64L6 92L7 117'
const ARMS_OUT = 'M-10 32L-21 50L-31 67M10 32L21 50L31 67', ARMS_DOWN = 'M-10 32L-15 50L-17 68M10 32L15 50L17 68'

export const StandPicture = () => (
  <svg viewBox="-45 0 90 125" role="img" aria-label={useText().pictures.stand}><Figure arms={ARMS_OUT} legs={LEGS_APART} /></svg>
)
const TurnPicture = () => (
  <svg viewBox="-45 0 90 125" role="img" aria-label={useText().pictures.turn}>
    <path d="M-30 106A30 8 0 0 0 30 106" className="arrow" /><path d="M24 109L30 105L33 112" className="arrow" />
    <Figure arms={ARMS_OUT} legs={LEGS} />
  </svg>
)
const WearPicture = () => (
  <svg viewBox="-45 0 90 125" role="img" aria-label={useText().pictures.wear}><Figure arms={ARMS_DOWN} legs={LEGS} /></svg>
)
function PlacePicture({ device }: { device: Device }) {
  const { pictures } = useText()
  if (device === 'laptop') return (
    <svg viewBox="0 0 200 125" role="img" aria-label={pictures.laptop}>
      <path d="M8 119H192" className="line" /><path d="M8 70H48M14 70V119M42 70V119" className="line" />
      <path d="M18 68H40" className="lid" /><path d="M19 67L17 48" className="lid" />
      <path d="M22 50L158 4M22 54L158 119" className="sight" />
      <Figure x={165} arms={ARMS_OUT} legs={LEGS_APART} />
      <text x="92" y="112" textAnchor="middle">{pictures.far}</text>
    </svg>
  )
  const helper = device === 'helper'
  return (
    <svg viewBox="0 0 170 125" role="img" aria-label={pictures[device]}>
      <path d="M8 119H162" className="line" />
      {helper
        ? <><path d="M42 56L128 4M42 60L128 119" className="sight" /><Figure x={22} arms="M-8 32L-4 52L14 58M8 32L10 50L14 58" legs={LEGS} /><rect x="37" y="47" width="5" height="22" rx="1.5" className="phone" /></>
        : <><path d="M12 70H36M18 70V119M30 70V119" className="line" /><rect x="21" y="48" width="5" height="22" rx="1.5" className="phone" /><path d="M28 56L128 4M28 60L128 119" className="sight" /></>}
      <Figure x={135} arms="M-10 32L-21 50L-28 64M10 32L21 50L28 64" legs={LEGS_APART} />
      <text x={helper ? 78 : 72} y="112" textAnchor="middle">{pictures.near}</text>
    </svg>
  )
}

export function Guide({ device, start, back }: { device: Device; start: () => void; back: () => void }) {
  const t = useText()
  useEffect(() => { window.scrollTo(0, 0) }, [])
  const steps = [
    { ...t.wear, picture: <WearPicture /> }, { ...t.place[device], picture: <PlacePicture device={device} /> },
    { ...t.stand, picture: <StandPicture /> }, { ...t.turn, picture: <TurnPicture /> },
  ]
  return (
    <main className="page">
      <h1>{t.guideTitle}</h1>
      <p>{t.guideIntro}</p>
      <ol className="steps">
        {steps.map(s => (
          <li key={s.title}>
            <h2>{s.title}</h2>
            <div className="picture">{s.picture}</div>
            <ul>{s.points.map(p => <li key={p}>{p}</li>)}</ul>
          </li>
        ))}
      </ol>
      <p>{t.guideEnd}</p>
      <button className="primary" onClick={start} data-test="camera">{t.startCamera}</button>
      <button onClick={back}>{t.back}</button>
    </main>
  )
}
