import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { createHash } from 'node:crypto'

const root = new URL('../../', import.meta.url)
const dist = new URL('../dist/', import.meta.url)
const types = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.txt':'text/plain; charset=utf-8',
  '.svg':'image/svg+xml', '.json':'application/json', '.webmanifest':'application/manifest+json',
  '.png':'image/png', '.wav':'audio/wav', '.woff2':'font/woff2'
}

// Pull the same public files as the Sites client import, without copying a
// second game tree into the repository. No server or private configuration.
const table = []
async function add(path, source = 'public/' + path) {
  const ext = extname(path)
  if (!types[ext]) throw new Error('Unexpected asset ' + path)
  let bytes = await readFile(new URL(source, root))
  if (path === 'vendor/aruco-LICENSE.txt') {
    bytes = Buffer.from(new TextDecoder('windows-1252').decode(bytes))
  }
  const encoded = ['.png','.wav','.woff2'].includes(ext)
  const tag = '"' + createHash('sha256').update(bytes).digest('hex').slice(0,24) + '"'
  table.push(['/' + path, [types[ext], tag, encoded, bytes.toString(encoded ? 'base64' : 'utf8')]])
}
async function include(directory, pattern) {
  const entries = await readdir(new URL('public/' + directory, root), { withFileTypes: true })
  for (const entry of entries) {
    if (entry.isFile() && !entry.name.startsWith('.') && pattern.test(entry.name)) {
      await add(directory + entry.name)
    }
  }
}

await include('', /\.(?:html|css)$/)
await add('manifest.webmanifest')
await add('config.json')
await include('js/', /\.js$/)
await include('sounds/', /\.wav$/)
await include('art/', /^(?:mark\.svg|duel-.*\.png)$/)
await include('fonts/', /^(?:barlow-latin-(?:500|700)-normal\.woff2|barlow-LICENSE\.txt|(?:ibm-plex-mono|space-grotesk)-.*)$/)
await include('vendor/', /^(?:(?:aruco|cv|qrcode|vision_bundle|vision_wasm_internal)\.js|.*-LICENSE\.txt)$/)
await add('vendor/three.module.js', 'node_modules/three/build/three.module.min.js')
await add('vendor/three.core.min.js', 'node_modules/three/build/three.core.min.js')

table.sort(([a], [b]) => a < b ? -1 : 1)
const relay = await readFile(new URL('../worker/relay.js', import.meta.url), 'utf8')
const source = 'const files = new Map(' + JSON.stringify(table) + ')\n' + relay
const manifest = { d1: null, r2: null }
const projectId = process.env.SITES_PROJECT_ID?.trim()
if (projectId) manifest.project_id = projectId
await mkdir(new URL('server/', dist), { recursive: true })
await mkdir(new URL('.openai/', dist), { recursive: true })
await writeFile(new URL('server/index.js', dist), source)
await writeFile(new URL('.openai/hosting.json', dist), JSON.stringify(manifest, null, 2) + '\n')
console.log('Embedded', table.length, 'assets in sites/dist/server/index.js')
console.log(projectId ? 'Sites project configured' : 'Local build without a Sites project ID')
