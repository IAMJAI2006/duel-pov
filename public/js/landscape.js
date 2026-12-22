import { icon } from './icons.js'

const root = document.documentElement
const button = document.getElementById('fullscreen')
const canExpand = document.fullscreenEnabled && !!root.requestFullscreen
const isTouch = () => navigator.maxTouchPoints > 0 && matchMedia('(pointer:coarse)').matches
let ownsFullscreen = false, ownsOrientation = false, request = 0

const stage = document.getElementById('game')
const visible = window.visualViewport
let frame
function viewport() {
  frame = 0
  // Fixed positioning is relative to the layout viewport. Safari may
  // expose a smaller visible rectangle while the browser bars animate.
  // Leave deliberate pinch zoom in the menus to the browser.
  if (visible && Math.abs(visible.scale-1) > .01) return
  const width = visible?.width || innerWidth
  const height = visible?.height || innerHeight
  if (!width || !height) return
  root.style.setProperty('--ratio',width/height)
  const dims = {width,height,top:Math.max(0,visible?.offsetTop || 0),left:Math.max(0,visible?.offsetLeft || 0)}
  for (const [key,value] of Object.entries(dims)) stage.style.setProperty('--game-'+key,value+'px')
}
function queueViewport() {
  if (!frame) frame=requestAnimationFrame(viewport)
}
viewport()
for (const type of ['resize','scroll']) visible?.addEventListener(type,queueViewport,{passive:true})
for (const type of ['resize','pageshow','orientationchange']) window.addEventListener(type,queueViewport)
document.addEventListener('fullscreenchange',queueViewport)
document.addEventListener('visibilitychange',queueViewport)
// Capture the final dimensions after a keyboard or browser bar transition.
new MutationObserver(() => {
  document.querySelector('meta[name="theme-color"]').content=stage.hidden ? '#f6f7f5' : '#080a0a'
  queueViewport()
}).observe(stage,{attributeFilter:['hidden']})

function refresh() {
  const expanded = document.fullscreenElement === root
  if (!expanded && ownsFullscreen) releaseOrientation()
  ownsFullscreen = expanded && ownsFullscreen
  icon(button,expanded ? 'shrink' : 'expand')
  button.title = expanded ? 'Exit fullscreen' : 'Enter fullscreen'
  button.setAttribute('aria-label',button.title)
}
function releaseOrientation() {
  if (ownsOrientation) {
    try { screen.orientation.unlock() } catch {}
    ownsOrientation = false
  }
}
// A browser can support fullscreen without supporting orientation locking.
// All controls remain usable in a regular tab and when manually rotated.
async function enter() {
  const id = ++request
  if (canExpand && !document.fullscreenElement) {
    try {
      await root.requestFullscreen({navigationUI:'hide'})
      ownsFullscreen = document.fullscreenElement === root
    } catch {}
  }
  if (id !== request) return leaveLandscape()
  if (isTouch() && screen.orientation?.lock) {
    try {
      await screen.orientation.lock('landscape')
      ownsOrientation = true
      if (id !== request || (ownsFullscreen && !document.fullscreenElement)) releaseOrientation()
    } catch {}
  }
}
export function startLandscape() {
  if (isTouch()) enter()
}
export function leaveLandscape() {
  request++
  releaseOrientation()
  if (ownsFullscreen && document.fullscreenElement === root) document.exitFullscreen().catch(()=>{})
  ownsFullscreen = false
}
button.hidden = !canExpand
button.onclick = () => {
  if (document.fullscreenElement) {
    request++
    releaseOrientation()
    document.exitFullscreen().catch(()=>{})
  } else enter()
}
document.addEventListener('fullscreenchange',refresh)
refresh()
