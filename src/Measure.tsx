import { useEffect, useRef, useState } from 'react'
import { estimate, merge, retake, type Result } from './estimate'
import { fold, profileOf, sideOf, SIDES, stanceOf, torsoVisible, type Frame, type Profile, type Stance } from './geometry'
import { StandPicture } from './Guide'
import { findHint, type Phase } from './hints'
import { useText } from './i18n'
import type { Clothing, Device, Person } from './measurements'
import { Network } from './network'
import { Pose } from './pose'
import { say, silence } from './speech'

/** After this time the app measures even without a gap at arms or legs. Impossible values are dropped later. */
const PATIENCE = 15000
/** How often the app asks for a repetition by itself. After that it shows what it has. */
const RETAKES = 1
/** Once every direction has been seen for this long, the turn counts even if sleeves hide the torso */
const TURN_TIME = 22000
const SETTLE = 2000, FRONT_FRAMES = 12, SECTORS = 24

const sectorAngle = (i: number) => (i + 0.5) * (360 / SECTORS)
/** Sides of the body that still have open sectors in the ring, the one with most gaps first */
const openSides = (sectors: number[]) => SIDES
  .map(side => ({ side, n: sectors.filter((count, i) => !count && sideOf(sectorAngle(i)) === side).length }))
  .filter(s => s.n).sort((a, b) => b.n - a.n).map(s => s.side)

interface Props {
  person: Person; clothing: Clothing; device: Device; tilt: { current: number | null }
  done: (r: Result) => void; quit: () => void; restart: () => void
}

export function Measure({ person, clothing, device, tilt, done, quit, restart }: Props) {
  const t = useText(), helper = device === 'helper'
  const video = useRef<HTMLVideoElement>(null), overlay = useRef<HTMLCanvasElement>(null)
  const [phase, setPhase] = useState<Phase>('loading')
  const [hint, setHint] = useState<{ check: number; text: string } | null>(null)
  const [request, setRequest] = useState<string | null>(null)   // reason for a repetition
  const [sectors, setSectors] = useState<number[]>(() => Array(SECTORS).fill(0))
  const [view, setView] = useState(0)
  const [failure, setFailure] = useState<string | null>(null)

  const sideNames = (sides: number[]) => sides.map(s => t.sides[s]).join(t.and)
  const instruction = (p: Phase) => (p === 'position' ? t.phases.position[device] : t.phases[p])

  useEffect(() => {
    const speak = (text: string, now = false) => say(text, t.speech, now)
    let stopped = false, completed = false, timer = 0
    let stream: MediaStream | undefined, pose: Pose | undefined, network: Network, wakeLock: WakeLockSentinel | undefined
    let current: Phase = 'loading', goodSince = 0, turnStart = 0, phaseStart = 0, quietUntil = 0, announced = 0, lastProgress = 0
    let obstacle = '', obstacleSince = 0, hiddenSince = 0, crashes = 0, turned = false, repeating = false
    const stances: Stance[] = [], profiles: Profile[] = [], results: Result[] = []
    const free: number[] = Array(SECTORS).fill(0), seen: number[] = Array(SECTORS).fill(0)   // frames per direction

    const enter = (p: Phase, reason: string | null = null) => {
      const now = performance.now()
      current = p
      goodSince = hiddenSince = 0
      obstacle = ''
      repeating = !!reason
      if (p === 'position') { phaseStart = now; quietUntil = reason ? now + 4000 : 0 }
      if (p === 'turning') { turnStart = now; quietUntil = lastProgress = now + (reason ? 4000 : 1500); announced = 0 }
      setPhase(p)
      setHint(null)
      setRequest(reason)
      speak(reason ?? instruction(p), true)
    }

    /** Evaluate. If something essential is missing, record only that part again, otherwise finish. */
    const evaluate = () => {
      const result = estimate(profiles, stances, person, clothing, network), again = retake(result)
      results.push(result)
      if (again && results.length <= RETAKES) {
        if (again.part === 'stand') {
          stances.length = 0
          return enter('position', t.retakeStand)
        }
        // Discard only the sides in question
        const affected = (angle: number) => !again.sides.length || again.sides.includes(sideOf(angle))
        profiles.splice(0, Infinity, ...profiles.filter(p => !affected(p.angle)))
        for (let i = 0; i < SECTORS; i++) if (affected(sectorAngle(i))) free[i] = seen[i] = 0
        setSectors([...free])
        turned = false
        return enter('turning', again.sides.length ? t.retakeSides(sideNames(again.sides)) : t.retakeTurn)
      }
      speak(t.done, true)
      stopped = completed = true
      done(merge(results))
    }

    const hold = (f: Frame) => {
      const stance = stanceOf(f, person.height), profile = profileOf(f, person.height)
      if (stance) stances.push(stance)
      if (profile) profiles.push(profile)   // also shows the front, but does not count as turning
      if (stances.length < FRONT_FRAMES) return
      if (turned) evaluate()
      else enter('turning')
    }

    const turn = (f: Frame, now: number) => {
      const p = profileOf(f, person.height)
      if (p) {
        const sector = Math.floor((((p.angle % 360) + 360) % 360) / (360 / SECTORS)) % SECTORS
        setView(p.angle)
        seen[sector]++
        profiles.push(p)   // hidden heights are empty in it and do not count
        // A narrow hidden angle is fine if the one right beside it was recorded freely
        const beside = free[(sector + 1) % SECTORS] || free[(sector + SECTORS - 1) % SECTORS]
        if (torsoVisible(p, person.height) || (seen[sector] >= 4 && beside)) {
          hiddenSince = 0
          if (!free[sector]++) lastProgress = now
          setSectors([...free])
        } else {
          // An arm in front of the outer edge: say so at once, not at the end
          hiddenSince ||= now
          if (now - hiddenSince > 1200 && !free[sector]) {
            const text = fold(p.angle) < 45 ? t.hints.armsWider : t.hints.armsSideways
            setHint({ check: 3, text })
            speak(text)
          }
        }
        const open = openSides(free), share = free.filter(Boolean).length / SECTORS
        if (now - lastProgress > 6000 && open.length) speak(t.sideMissing(sideNames(open.slice(0, 1))))
        else if (!repeating && share >= (announced + 1) / 4 && announced < 3) speak(t.progress[announced++], true)
      }
      // If a side cannot be seen freely, evaluate after a while anyway. It is then requested specifically.
      const complete = free.every(Boolean) || (now - turnStart > TURN_TIME && seen.filter(Boolean).length >= SECTORS - 3)
      if (!complete) return
      turned = true
      evaluate()
    }

    const tick = async () => {
      const v = video.current!
      if (v.readyState < 2 || !pose || document.hidden) return
      // With the screen facing up, the front camera looks up and the rear camera looks down
      const angle = (tilt.current ?? 0) * (helper ? 1 : -1), now = performance.now()
      let f: Frame | null = null, crashed = false
      try { f = pose.frame(v, angle) } catch (e) { if (++crashes > 3) throw e; crashed = true }
      // Model crashed or returns empty silhouettes: reload it on the CPU and carry on
      if (crashed || pose.broken) {
        try { pose.close() } catch { /* already gone */ }
        pose = undefined
        const next = await Pose.load('CPU')
        if (stopped) return next.close()
        pose = next
      }
      draw(overlay.current!, f)
      const found = findHint(f, angle, current, person.height, device), text = found ? t.hints[found.key] : ''
      // Do not show or announce brief flickers of the detection
      if (text !== obstacle) { obstacle = text; obstacleSince = now }
      const stable = now - obstacleSince > 700
      if (stable) setHint(found && now >= quietUntil ? { check: found.check, text } : null)
      if (now < quietUntil) return   // wait for the announcement
      if (found && !(found.check >= 3 && now - phaseStart > PATIENCE)) {
        goodSince = 0
        if (stable) speak(text)
      } else if (current === 'position') {
        goodSince ||= now
        if (now - goodSince > SETTLE) enter('hold')
      } else if (current === 'hold') hold(f!)
      else if (current === 'turning') turn(f!, now)
    }
    const loop = () => {
      if (!stopped) timer = window.setTimeout(() => void tick().then(loop).catch(report), 15)
    }
    const report = (e: unknown) => {
      if (stopped) return
      const name = e instanceof DOMException ? e.name : ''
      setFailure(name === 'NotAllowedError' ? t.cameraBlocked : name === 'NotFoundError' ? t.cameraMissing
        : t.failed(e instanceof Error ? e.message : String(e)))
    }

    const begin = async () => {
      if (!navigator.mediaDevices) return setFailure(t.cameraInsecure)
      // resizeMode: Chrome must not crop the picture to the requested format, the feet would be missing
      const wish = { facingMode: helper ? 'environment' : 'user', width: { ideal: 1280 }, height: { ideal: 720 }, resizeMode: { ideal: 'none' } }
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: wish as MediaTrackConstraints })
      if (stopped) return stream.getTracks().forEach(track => track.stop())
      stream.getVideoTracks()[0].onended = () => { if (!stopped) restart() }   // camera interrupted by the system
      video.current!.srcObject = stream
      await video.current!.play()
      network = await Network.load()
      const loaded = await Pose.load()
      if (stopped) return loaded.close()
      pose = loaded
      const lock = await navigator.wakeLock?.request('screen').catch(() => undefined)
      if (stopped) return void lock?.release()
      wakeLock = lock
      enter('position')
      loop()
    }
    // App switched or phone locked: stop completely instead of running in the background
    const hidden = () => { if (document.hidden && !stopped) quit() }
    document.addEventListener('visibilitychange', hidden)
    begin().catch(report)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', hidden)
      if (!completed) silence()   // only "Done" may still be spoken
      if (video.current) video.current.srcObject = null
      clearTimeout(timer)
      stream?.getTracks().forEach(track => track.stop())
      pose?.close()
      void wakeLock?.release()
    }
  }, [])

  const percent = Math.round((sectors.filter(Boolean).length / SECTORS) * 100), open = openSides(sectors), standing = phase === 'position' || phase === 'hold'
  // Towards the end, say exactly which side is still missing
  const rest = phase === 'turning' && percent >= 60 && open.length > 0 && open.length <= 2 ? t.sideMissing(sideNames(open)) : null
  const failedCheck = phase === 'hold' && !hint ? t.checks.length : hint?.check ?? t.checks.length
  return (
    <main className={`measure ${helper ? '' : 'mirrored'}`} data-phase={phase}>
      <div className="stage">
        <video ref={video} playsInline muted />
        <canvas ref={overlay} />
        <nav><button onClick={restart} data-test="restart">{t.restart}</button><button onClick={quit} data-test="quit">{t.quit}</button></nav>
        {standing && <div className="example"><StandPicture /></div>}
        {phase === 'turning' && <Ring sectors={sectors} view={view} percent={percent} />}
      </div>
      <div className={`message ${hint && !failure ? 'alert' : ''}`} role="status">
        {!failure && standing && (
          <ul className="checks">
            {t.checks.map((name, i) => <li key={name} className={i < failedCheck ? 'good' : i === failedCheck ? 'now' : ''}>{i < failedCheck ? '✓' : '○'} {name}</li>)}
          </ul>
        )}
        {!failure && phase !== 'loading' && <small>{phase === 'turning' ? t.stepTurn : t.stepStand}</small>}
        {failure ?? hint?.text ?? rest ?? request ?? instruction(phase)}
      </div>
    </main>
  )
}

/** Shows which directions are recorded and where the person is looking right now */
function Ring({ sectors, view, percent }: { sectors: number[]; view: number; percent: number }) {
  const t = useText()
  return (
    <svg className="ring" viewBox="-62 -62 124 124" role="img" aria-label={t.captured(percent)}>
      {sectors.map((count, i) => {
        const a = (sectorAngle(i) * Math.PI) / 180, s = Math.sin(a), c = Math.cos(a)
        return <line key={i} x1={s * 33} y1={c * 33} x2={s * 44} y2={c * 44} className={count ? 'done' : ''} />
      })}
      <path d="M0 31L-6 20H6Z" className="pointer" transform={`rotate(${-view})`} />
      <text y="57">{t.ring.front}</text><text y="-50">{t.ring.back}</text>
      <text transform="translate(51 0) rotate(90)">{t.ring.right}</text><text transform="translate(-51 0) rotate(-90)">{t.ring.left}</text>
      <text dy="5" className="percent">{percent} %</text>
    </svg>
  )
}

/** Draws the detected silhouette with a clear edge over the video */
function draw(canvas: HTMLCanvasElement, f: Frame | null) {
  const g = canvas.getContext('2d')!
  if (!f) return g.clearRect(0, 0, canvas.width, canvas.height)
  const step = 2, w = Math.floor(f.width / step), h = Math.floor(f.height / step)
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
  const image = g.createImageData(w, h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const m = f.mask[y * step * f.width + x * step]
    image.data.set([255, 122, 89, m < 0.5 ? 0 : m < 0.9 ? 230 : 70], (y * w + x) * 4)
  }
  g.putImageData(image, 0, 0)
}
