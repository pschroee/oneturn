// Checks that camera, model and voice really stop, whichever way the person leaves. Needs tests/output/a-0-phone.mjpeg from e2e.mjs.
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({ server: { port: 5199, hmr: false }, logLevel: 'silent' })
await server.listen()
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: [
  '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${process.cwd()}/tests/output/a-0-phone.mjpeg`,
] })
const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 664 }, userAgent: 'iPhone' })
await context.addInitScript(() => {
  if (!navigator.mediaDevices) return   // about:blank
  const log = window.log = { tracks: [], frames: 0, speaking: false, sentences: 0 }
  const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices), draw = CanvasRenderingContext2D.prototype.drawImage
  navigator.mediaDevices.getUserMedia = async c => { const s = await open(c); log.tracks.push(...s.getTracks()); return s }
  CanvasRenderingContext2D.prototype.drawImage = function (...a) { log.frames++; return draw.apply(this, a) }
  speechSynthesis.speak = () => { log.speaking = true; log.sentences++ }
  speechSynthesis.cancel = () => { log.speaking = false }
})
const page = await context.newPage()
let failures = 0
page.on('pageerror', e => { failures++; console.log('Crash:', e.message) })
const state = () => page.evaluate(() => ({ ...window.log, tracks: window.log.tracks.map(t => t.readyState) }))
const exits = {
  'quit button': () => page.click('[data-test=quit]'),
  'back button': () => page.goBack(),
  'app switched': () => page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) }),
}
for (const [name, leave] of Object.entries(exits)) for (const phase of ['loading', 'position']) {
  await page.goto('about:blank')
  await page.goto(server.resolvedUrls.local[0])
  await page.fill('[name=height]', '172')
  await page.fill('[name=weight]', '70')
  await page.click('[data-test=guide]')
  await page.click('[data-test=camera]')
  await page.waitForSelector(`[data-phase=${phase}]`)
  if (phase === 'position') await page.waitForFunction(() => window.log.frames > 3)
  await leave()
  await page.waitForSelector('[data-test=guide]')
  await page.waitForTimeout(3000)
  const before = await state()
  await page.waitForTimeout(2000)
  const after = await state()
  const good = after.frames === before.frames && after.sentences === before.sentences && !after.speaking && after.tracks.every(t => t === 'ended')
  if (!good) failures++
  console.log(good ? 'ok    ' : 'FAILED', name, 'while', phase, JSON.stringify(after))
}
await browser.close()
await server.close()
process.exit(failures ? 1 : 0)
