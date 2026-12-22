import {test} from 'node:test'
import assert from 'node:assert/strict'
import worker from '../dist/server/index.js'

const origin='https://game.example'
const get=(path,headers={},method='GET')=>worker.fetch(new Request(origin+path,{headers,method}))
test('room links open the game and static assets are typed', async ()=>{
  const res=await get('/?room=ABCDEF')
  assert.match(await res.text(), /DUEL POV/)
  assert.match(res.headers.get('permissions-policy'), /camera=\(self\)/)
  assert.equal((await (await get('/config.json')).json()).backendUrl,'/api/ws')
  for (const [key,type] of [['js/app.js','text/javascript'],['sounds/destroy.wav','audio/wav'],['art/duel-192.png','image/png'],['vendor/three.core.min.js','text/javascript']]) {
    const asset=await get('/'+key)
    assert.equal(asset.status,200)
    assert.ok(asset.headers.get('Content-Type').startsWith(type))
    assert.ok((await asset.arrayBuffer()).byteLength>100)
    assert.equal((await get('/'+key,{'If-None-Match':asset.headers.get('ETag')})).status,304)
  }
})
test('rejects untrusted requests before accessing the upstream',async()=>{
  assert.equal((await get('/api/ws')).status,426)
  assert.equal((await get('/api/ws',{Upgrade:'websocket',Origin:'https://wrong.example'})).status,403)
  assert.equal((await get('/api/ws',{Upgrade:'websocket'})).status,403)
  assert.equal((await get('/.openai/hosting.json')).status,404)
  assert.equal((await get('/other?url=https://wrong.example')).status,404)
  assert.equal((await get('/',{},'POST')).status,405)
})
test('passes through upgrades and strips unrelated browser and identity data',async t=>{
  const result={status:101,webSocket:{}}
  const proxy=t.mock.method(globalThis,'fetch',async()=>result)
  const response=await get('/api/ws?ignored=1',{Upgrade:'websocket',Origin:origin,Cookie:'ignore',Authorization:'ignore','oai-authenticated-user-email':'ignore'})
  assert.equal(response,result)
  assert.deepEqual(proxy.mock.calls[0].arguments, ['https://rift-rush-ar.vercel.app/api/ws',{headers:{Upgrade:'websocket',Origin:'https://rift-rush-ar.vercel.app'},redirect:'manual'}])
})
