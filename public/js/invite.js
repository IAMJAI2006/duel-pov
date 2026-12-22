import qrcode from '../vendor/qrcode.js'

const get = id => document.getElementById(id)
const panel = get('qrDialog')
export function gameLink(code) {
  // Start from the game root, excluding any unrelated search parameters.
  const link = new URL('/',location.origin)
  if (code) link.searchParams.set('room',code)
  return link.href
}
export function showCode(code) {
  const qr = qrcode(0,'Q')
  qr.addData(gameLink(code))
  qr.make()
  const canvas = get('roomQr')
  const side = qr.getModuleCount(), cell = 16, margin = 4
  canvas.width = canvas.height = (side+margin*2)*cell
  const ctx = canvas.getContext('2d',{alpha:false})
  ctx.fillStyle = '#fff'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.fillStyle = '#000'
  for (let y=0;y<side;y++) {
    for (let x=0;x<side;x++) {
      if (qr.isDark(y,x)) ctx.fillRect((x+margin)*cell,(y+margin)*cell,cell,cell)
    }
  }
  get('qrTitle').textContent = code ? 'Scan to join' : 'Scan to play'
  get('qrCaption').textContent = code ? 'Room '+code : location.host
  get('qrNote').textContent = ['localhost','127.0.0.1','[::1]'].includes(location.hostname)
    ? 'This local address only works on this device. Open the hosted game to invite phones.'
    : code ? 'Have your friend scan with their phone camera and tap Play as guest to join this room.'
      : 'Open your phone camera and scan to play DUEL POV in your browser.'
  panel.showModal()
}
get('closeQr').onclick = () => panel.close()
