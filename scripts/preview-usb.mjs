import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import qr from 'qrcode-terminal'

// Preview archives omit the app ID prefix used by release builds.
const { app } = JSON.parse(readFileSync('app.json', 'utf8'))
const prefix = `${app.appName}-${app.version.name}-`
const file = readdirSync('dist').filter(name => name.startsWith(prefix) && name.endsWith('.zab')).sort().pop()
if (!file) throw new Error('Run npm run build:preview before starting a USB preview.')
const extract = name => execFileSync('unzip', ['-p', 'dist/' + file, name])
const { zpks } = JSON.parse(extract('manifest.json'))
if (zpks.length !== 1) throw new Error('Expected a single watch package.')
const payload = extract(zpks[0].name)
const path = '/dist/Twice.zip'

const server = createServer((request, response) => {
  // Zepp appends parameters when fetching a scanned URL.
  if (request.method !== 'GET' || request.url.split('?')[0] !== path) {
    response.writeHead(404).end()
    return
  }
  response.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Length': payload.length,
    'Cache-Control': 'no-store'
  })
  response.end(payload)
})

function reverse(...args) {
  return execFileSync(process.env.ADB || 'adb', ['-d', 'reverse', ...args], {
    encoding: 'utf8', timeout: 8000
  }).trim()
}

server.listen(0, '127.0.0.1', () => {
  // Ask Android for an unused port so other development sessions stay intact.
  const port = reverse('tcp:0', 'tcp:' + server.address().port)
  if (!/^\d+$/.test(port)) throw new Error('ADB did not assign a preview port.')
  process.on('exit', () => {
    try {
      reverse('--remove', 'tcp:' + port)
    } catch {
      console.warn('Could not remove the USB mapping. Check whether the phone disconnected.')
    }
  })
  const quit = () => process.exit(0)
  process.once('SIGINT', quit)
  process.once('SIGTERM', quit)
  setTimeout(quit, 60 * 60 * 1000)
  const url = 'zpkd1://127.0.0.1:' + port + path
  console.log('Scan in Zepp Developer Mode. Keep USB connected. Ctrl+C stops the preview.')
  console.log(url)
  qr.generate(url, { small: true })
})
