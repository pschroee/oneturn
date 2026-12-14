// Sends registered bodies through the app's own person detection, so that the network learns from the outlines it will really see.
// node training/gap.mjs <nicp.zip> <names.json> <out.jsonl> [part] [parts] [gpu]
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const [zip, list, out, part = '0', parts = '1', gpu] = process.argv.slice(2)
const done = new Set(existsSync(out) ? readFileSync(out, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l).name) : [])
const entries = execFileSync('unzip', ['-Z1', zip], { maxBuffer: 1e8 }).toString().split('\n').filter(n => n.endsWith('.obj'))
const path = Object.fromEntries(entries.map(e => [e.split('/').pop().slice(0, -4), e]))
const { test, train } = JSON.parse(readFileSync(list, 'utf8')), names = [...test, ...train]

const server = await createServer({ server: { port: 5180 + +part, hmr: false }, cacheDir: `node_modules/.vite-gap${part}`, logLevel: 'silent' })
await server.listen()
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu'] })
const page = await browser.newPage({ ignoreHTTPSErrors: true })
page.on('pageerror', e => console.log(e.message))
await page.goto(`${server.resolvedUrls.local[0]}training/gap.html${gpu ? '?gpu=1' : ''}`)
await page.waitForFunction('window.ready', null, { timeout: 120000 })
for (const [i, name] of names.entries()) {
  if (i % +parts !== +part || done.has(name)) continue
  const text = execFileSync('unzip', ['-p', zip, path[name]], { maxBuffer: 1e8 }).toString()
  const views = await page.evaluate(([t, n]) => window.capture(t, n), [text, i])
  appendFileSync(out, JSON.stringify({ name, views: views.map(v => v && v.map(x => +x.toFixed(5))) }) + '\n')
  if (i < 6) writeFileSync(`${out}-${i}.jpg`, Buffer.from((await page.evaluate(() => window.picture)).split(',')[1], 'base64'))
}
await browser.close()
await server.close()
process.exit(0)
