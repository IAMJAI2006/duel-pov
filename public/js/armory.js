import { drawWeaponPreview } from './emitter.js'
import { WEAPONS } from './weapons.js'
import { icon } from './icons.js'

const names = {pistol:'Pulse pistol', carbine:'Rapid carbine', heavy:'Heavy pistol'}
const get = id => document.getElementById(id)
const dialog = get('armory')
let choice = 'pistol'
export const selectedWeapon = () => choice
try {
  const saved = localStorage.getItem('duel.weapon')
  if (Object.hasOwn(WEAPONS,saved)) choice = saved
} catch {}

// Cache each transparent side view once, including when the menu is hidden.
const previews = new Map()
function preview(canvas,id) {
  if (!previews.has(id)) {
    const source = document.createElement('canvas')
    source.width = 520
    source.height = 260
    drawWeaponPreview(source,id)
    previews.set(id,source)
  }
  const image = previews.get(id)
  canvas.width = image.width
  canvas.height = image.height
  canvas.getContext('2d').drawImage(image,0,0)
}

const launchers = document.querySelectorAll('.weapon-choice')
function render() {
  for (const button of launchers) {
    button.querySelector('b').textContent = WEAPONS[choice].name
    preview(button.querySelector('canvas'),choice)
  }
  for (const option of dialog.querySelectorAll('[data-weapon]')) {
    option.setAttribute('aria-pressed',String(option.dataset.weapon === choice))
  }
}
for (const button of launchers) {
  button.innerHTML = '<canvas aria-hidden="true"></canvas><span><small>Weapon</small><b></b></span><strong>Change</strong><i></i>'
  icon(button.querySelector('i'),'next')
  button.onclick = () => {
    dialog.showModal()
    dialog.querySelector('[aria-pressed=true]').focus({preventScroll:true})
  }
}
for (const [id,w] of Object.entries(WEAPONS)) {
  const option = document.createElement('button')
  option.dataset.weapon = id
  option.innerHTML = '<canvas aria-hidden="true"></canvas><span class="model"><small>'+names[id]+'</small><b>'+w.name+'</b></span><i></i>'
  icon(option.querySelector('i'),'check')
  const stats = document.createElement('span')
  stats.className = 'weapon-stats'
  for (const [key,value] of [['Damage',w.dmg],['Rounds',w.capacity],['Rate',Math.round(1000/w.interval*10)/10+'/s'],['Reload',w.reload/1000+'s']]) {
    const row = document.createElement('span')
    row.innerHTML = key+'<b>'+value+'</b>'
    stats.append(row)
  }
  option.append(stats)
  option.onclick = () => {
    choice = id
    try { localStorage.setItem('duel.weapon',id) } catch {}
    render()
    dialog.close()
  }
  get('weapons').append(option)
  preview(option.querySelector('canvas'),id)
}
get('closeArmory').onclick = () => dialog.close()
render()
