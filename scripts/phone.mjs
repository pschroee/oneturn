// Serves the app to a phone: HTTPS in the local network with a QR code. With --tunnel through Cloudflare with a valid certificate.
import { spawn } from 'node:child_process'
import { networkInterfaces } from 'node:os'
import qr from 'qrcode-terminal'
import { createServer } from 'vite'

const tunnel = process.argv.includes('--tunnel')
const show = (title, url) => { console.log(`\n${title}\n  ${url}\n`); qr.generate(url, { small: true }) }

const server = await createServer({ server: { host: true, ...(tunnel && { allowedHosts: ['.trycloudflare.com'] }) } })
await server.listen()
const { port } = server.httpServer.address()

if (tunnel) {
  const child = spawn('cloudflared', ['tunnel', '--no-tls-verify', '--url', `https://localhost:${port}`])
  let shown = false
  child.stderr.on('data', data => {
    const url = String(data).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)?.[0]
    if (url && !shown) { shown = true; show('Public address until you quit. Only the page is transferred, no pictures:', url) }
  })
  child.on('error', () => console.log('cloudflared is missing: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/'))
  process.on('exit', () => child.kill())
} else {
  const addresses = Object.values(networkInterfaces()).flat().filter(n => n.family === 'IPv4' && !n.internal).map(n => n.address)
  const ip = addresses.find(a => a.startsWith('192.168.')) ?? addresses[0]
  if (ip) show('Phone in the same Wi-Fi, scan the code:', `https://${ip}:${port}`)
  else console.log('No network found. Computer and phone have to be in the same network.')
  console.log(`On this computer: https://localhost:${port}\n`)
  console.log('The certificate is self-signed, so the browser warns you once.')
  console.log('If the camera stays blocked: npm run phone:tunnel')
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0))
