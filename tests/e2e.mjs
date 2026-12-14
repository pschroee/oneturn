// Full run: renders a body with known measurements as a video and lets the app measure it through a fake camera.
// --gap never shows one side: the app has to keep asking for it, so there is no result.
// node tests/e2e.mjs --figure a --height 172 --weight 70 --build female [--tilt 6] [--loose 4] [--device helper|laptop] [--cpu] [--lang de] [--gap]
// Without --weight the app measures from height and outline alone.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const text = { type: 'string' }, flag = { type: 'boolean', default: false }
const { values: o } = parseArgs({ options: {
  figure: { ...text, default: 'a' }, height: { ...text, default: '172' }, weight: { ...text, default: '' }, build: { ...text, default: 'none' },
  tilt: { ...text, default: '0' }, loose: { ...text, default: '0' }, device: { ...text, default: 'phone' }, lang: { ...text, default: 'en' }, cpu: flag, gap: flag,
} })
const laptop = o.device === 'laptop', helper = o.device === 'helper', OUT = 'tests/output', FPS = 15
const name = [o.figure, o.tilt, o.device, ...(+o.loose ? [`loose${o.loose}`] : []), ...(o.gap ? ['gap'] : [])].join('-'), video = `${OUT}/${name}.mjpeg`
mkdirSync(OUT, { recursive: true })

const server = await createServer({ server: { port: 5199, hmr: false }, logLevel: 'error' })
await server.listen()
const url = server.resolvedUrls.local[0], chrome = { channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu'] }

if (!existsSync(video)) {
  const browser = await chromium.launch(chrome), page = await browser.newPage({ ignoreHTTPSErrors: true }), folder = `${OUT}/${name}`
  page.on('pageerror', e => console.log('Figure:', e.message))
  await page.goto(`${url}tests/figure.html?figure=${o.figure}&tilt=${o.tilt}&hand=${+helper}&laptop=${+laptop}&loose=${o.loose}`)
  await page.waitForFunction('window.ready')
  mkdirSync(folder, { recursive: true })
  let i = 0
  const write = async degrees => writeFileSync(`${folder}/${String(i++).padStart(4, '0')}.jpg`, Buffer.from((await page.evaluate(d => window.render(d), degrees)).split(',')[1], 'base64'))
  for (let k = 0; k < 9 * FPS; k++) await write(Math.sin(k / 12) * 2)
  for (let k = 0; k < 30 * FPS; k++) {
    const degrees = (Math.max(0, k - 2 * FPS) / (28 * FPS)) * 375
    await write(o.gap && degrees > 50 && degrees < 130 ? (degrees < 90 ? 50 : 130) : degrees)   // --gap: one side is skipped
  }
  await browser.close()
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', FPS, '-i', `${folder}/%04d.jpg`, '-c:v', 'mjpeg', '-q:v', '3', '-pix_fmt', 'yuvj420p', video])
  rmSync(folder, { recursive: true })
}

const fake = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${process.cwd()}/${video}`]
const browser = await chromium.launch({ ...chrome, args: [...chrome.args, ...fake] })
const context = await browser.newContext({
  ignoreHTTPSErrors: true, viewport: laptop ? { width: 1280, height: 720 } : { width: 390, height: 664 },
  ...(!laptop && { deviceScaleFactor: 2, isMobile: true, hasTouch: true }), ...(o.cpu && { userAgent: 'iPhone' }),
})
const page = await context.newPage(), foreign = new Set(), shot = (n, fullPage = false) => page.screenshot({ path: `${OUT}/${name}-${n}.png`, fullPage })
let errors = 0
page.on('pageerror', e => { errors++; console.log('App:', e.message) })
page.on('request', r => { const u = new URL(r.url()); if (/^https?:/.test(u.protocol) && u.hostname !== 'localhost') foreign.add(u.href) })
await page.goto(`${url}?lang=${o.lang}`)
if (+o.tilt && !laptop) await page.evaluate(n => setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 90 + n, gamma: 0 })), 200), +o.tilt)
await shot('home', true)
await page.fill('[name=height]', o.height)
await page.fill('[name=weight]', o.weight)
for (const [group, value] of [['build', o.build], ['clothing', +o.loose ? 'loose' : 'tight'], ['device', o.device]]) await page.check(`[name=${group}][value=${value}]`)
await page.click('[data-test=guide]')
await shot('guide', true)
await page.click('[data-test=camera]')

const start = Date.now(), seconds = () => ((Date.now() - start) / 1000).toFixed(0)
let last = '', pictures = 0
while (Date.now() - start < 300000 && !(await page.locator('[data-test=pdf]').count())) {
  const state = await page.evaluate(() => [document.querySelector('.measure')?.dataset.phase, document.querySelector('.message')?.textContent].join(' | ')).catch(() => '')
  if (state !== last) {
    last = state
    console.log(`${seconds()} s`, state)
    if (pictures < 12) await shot(`run${pictures++}`)
  }
  await new Promise(r => setTimeout(r, 400))
}
await shot('results', true)
const result = await page.evaluate(() => window.measurement ?? null)
if (result) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-test=pdf]')])
  await download.saveAs(`${OUT}/${name}-${o.lang}.pdf`)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  for (const [button, file] of [['copy-ai', 'ai.md'], ['copy-text', 'text.txt']]) {
    await page.click(`[data-test=${button}]`)
    await page.waitForTimeout(300)
    writeFileSync(`${OUT}/${name}-${o.lang}-${file}`, await page.evaluate(() => navigator.clipboard.readText()))
  }
  console.log(`Result after ${seconds()} s`, Object.entries(result.values).map(([k, v]) => `${k} ${v.cm}${v.error ? ` ±${v.error} ${v.source[0]}` : ''}`).join(', '))
}
const stored = await page.evaluate(() => localStorage.length + sessionStorage.length + document.cookie.length)
console.log('uncertain:', result?.uncertain, '· stored:', stored, '· requests to other servers:', [...foreign], '· errors:', errors)
await browser.close()
await server.close()
process.exit(result && !errors && !foreign.size && !stored ? 0 : 1)
