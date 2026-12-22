import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync,readFileSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import https from 'node:https'
import { WebSocket } from 'ws'
import { createGameServer } from '../server/index.js'

test('HTTPS and WSS share the same local certificate', async t => {
  const folder = mkdtempSync(join(tmpdir(),'rift-rush-test-'))
  const key = join(folder,'key.pem'), cert = join(folder,'cert.pem')
  t.after(() => rmSync(folder,{force:true,recursive:true}))
  const result = spawnSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes',
    '-keyout',key,'-out',cert,'-days','1','-subj','/CN=127.0.0.1',
    '-addext','subjectAltName=IP:127.0.0.1'])
  if (result.error?.code === 'ENOENT' || /unknown option|unknown argument/i.test(result.stderr)) {
    return t.skip('OpenSSL supporting -addext is required for the temporary test certificate.')
  }
  assert.equal(result.status,0,String(result.stderr))
  const server = createGameServer({env:{TLS_KEY_FILE:key,TLS_CERT_FILE:cert}})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const address = '127.0.0.1:' + server.address().port
  const ca = readFileSync(cert)
  const ws = new WebSocket('wss://'+address+'/ws',{ca,origin:'https://'+address})
  t.after(async () => {
    ws.terminate()
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  })
  await once(ws,'open')
  ws.send(JSON.stringify({type:'login',name:'Comet'}))
  const [data] = await once(ws,'message')
  assert.equal(JSON.parse(data).name,'Comet')
  const request = https.get('https://'+address+'/',{ca})
  const [res] = await once(request,'response')
  assert.equal(res.statusCode,200)
  let html = ''
  for await (const part of res) html += part
  assert.match(html,/DUEL POV/)
})
