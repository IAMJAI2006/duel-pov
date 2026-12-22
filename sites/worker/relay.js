// Built with the game files embedded in "files" by scripts/assemble.mjs.
const upstream = 'https://rift-rush-ar.vercel.app'
const large = new Map([
  ['/art/court.png','image/png'],
  ['/vendor/vision_wasm_internal.wasm','application/wasm'],
  ['/vendor/mediapipe-NOTICE.txt','text/plain; charset=utf-8'],
  ['/models/pose_lite.task','application/octet-stream']
])
const responseHeaders = {
  'Permissions-Policy':'camera=(self), microphone=(), geolocation=()',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer'
}

async function relay(request,url) {
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return new Response('WebSocket upgrade required', {status:426,headers:{Upgrade:'websocket'}})
  }
  if (request.headers.get('Origin') !== url.origin) return new Response('Origin rejected',{status:403})
  // Forward only the handshake. Neither Sites identity headers nor cookies
  // are needed by the guest game server. Never accept a user-supplied URL.
  const result = await fetch(upstream+'/api/ws', {
    headers:{Upgrade:'websocket',Origin:upstream}, redirect:'manual'
  })
  if (result.status===101 && result.webSocket) return result
  return new Response('Match server unavailable',{status:502})
}

export default {
  async fetch(request) {
    const url = new URL(request.url)
    const key = url.pathname==='/' ? '/index.html' : url.pathname
    const head = request.method==='HEAD'
    if (request.method!=='GET' && !head) return new Response(null,{status:405})
    if (key==='/api/ws' && !head) return relay(request,url)
    if (request.headers.has('Upgrade')) return new Response(null,{status:404})
    if (large.has(key)) {
      const source = await fetch(upstream+key,{ method:request.method, redirect:'manual' })
      if (source.status!==200) return new Response('Media unavailable',{status:502})
      return new Response(head ? null : source.body,{headers:{
        ...responseHeaders, 'Content-Type':large.get(key), 'Cache-Control':'public, max-age=86400'
      }})
    }
    const item = files.get(key)
    if (!item) return new Response('Not found',{status:404})
    const [type,etag,binary,bytes] = item
    const headers = {...responseHeaders,'Content-Type':type,ETag:etag,
      'Cache-Control':binary ? 'public, max-age=3600' : 'no-cache'}
    if (request.headers.get('If-None-Match')===etag) return new Response(null,{status:304,headers})
    const body = head ? null : binary ? Uint8Array.from(atob(bytes),c=>c.charCodeAt(0)) : bytes
    return new Response(body,{headers})
  }
}
