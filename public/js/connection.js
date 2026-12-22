// The guest key lives only in this tab. Reloads may resume a seat for one minute.
export function connect(onMessage, onStatus) {
  let url, socket, heartbeat, retry, lastPong, tries = 0
  let token = '', loginTimer
  try {
    // A newly opened tab can inherit its opener's sessionStorage.
    if (performance.getEntriesByType('navigation')[0]?.type === 'reload') {
      token = sessionStorage.getItem('rr.token') || ''
    }
  } catch {}
  function remember(value) {
    token = value
    try {
      if (token) sessionStorage.setItem('rr.token', token)
      else sessionStorage.removeItem('rr.token')
    } catch {}
  }
  function send(type, data = {}) {
    if (socket?.readyState !== WebSocket.OPEN) return false
    if (type === 'login') {
      const active = socket
      clearTimeout(loginTimer)
      loginTimer = setTimeout(()=>{ if (socket === active) active.close() },13000)
    }
    socket.send(JSON.stringify({type, ...data}))
    return true
  }
  function open() {
    clearTimeout(retry)
    clearTimeout(loginTimer)
    clearInterval(heartbeat)
    const ws = new WebSocket(url)
    socket = ws
    const timeout = setTimeout(() => { if (ws.readyState === 0) ws.close() }, 8500)
    ws.onopen = () => {
      clearTimeout(timeout)
      if (socket !== ws) return ws.close()
      tries = 0
      if (token) send('login', {token})
      else onStatus(true)
      lastPong = Date.now()
      const ping = () => {
        if (Date.now() - lastPong > 9600) return ws.close()
        send('ping', {time:performance.now()})
      }
      heartbeat = setInterval(ping, 2800)
      ping()
    }
    ws.onmessage = event => {
      if (socket !== ws) return
      const msg = JSON.parse(event.data)
      if (msg.type === 'pong') lastPong = Date.now()
      if (msg.type === 'session' || msg.type === 'error') clearTimeout(loginTimer)
      if (msg.type === 'session') {
        remember(msg.token)
        onStatus(true)
      }
      if (msg.code === 'INVALID_SESSION') {
        remember('')
        onStatus(true)
      }
      onMessage(msg)
    }
    ws.onclose = event => {
      clearTimeout(timeout)
      if (socket !== ws) return
      clearInterval(heartbeat)
      onStatus(false)
      if (event.code === 4001) {
        remember('')
        onMessage({type:'error',code:'INVALID_SESSION',message:'Session resumed in another tab.'})
      }
      retry = setTimeout(open, Math.min(5000, 500 * 2 ** tries++))
    }
  }
  async function start() {
    const config = await fetch('/config.json').then(res => res.json()).catch(() => ({}))
    const base = new URL(config.backendUrl || location.origin, location.href)
    base.protocol = ['https:', 'wss:'].includes(base.protocol) ? 'wss:' : 'ws:'
    if (base.pathname === '/') base.pathname = '/ws'
    url = base.href
    open()
  }
  window.addEventListener('offline', () => socket?.close())
  window.addEventListener('online', () => { if (url && socket?.readyState > 1) open() })
  window.addEventListener('pageshow', event => { if (event.persisted && url) open() })
  window.addEventListener('pagehide', () => socket?.close())
  start()
  return {
    send,
    signOut() {
      remember('')
      onStatus(false)
      socket?.close()
      open()
    }
  }
}
