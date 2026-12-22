import { GRENADE_COST, GRENADE_COOLDOWN_MS } from './rewards.js'

const get = id => document.getElementById(id)
function setText(el, text) {
  if (el.textContent !== String(text)) el.textContent = text
}

// Money and cooldown are read directly from the latest server snapshot.
// Visual feedback never spends points or predicts a kill locally.
export function combatHud(settings) {
  const center = get('recenter'), grenade = get('grenade'), note = get('rewardNotice')
  let centerTimer
  function resetCenter() {
    clearTimeout(centerTimer)
    setText(center.querySelector('span'),'Recalibrate')
    center.classList.remove('calibrated')
  }
  function notice(message) {
    setText(note,message)
    note.getAnimations().forEach(a => a.cancel())
    note.animate([{opacity:1},{opacity:1,offset:.72},
      {opacity:0,transform:settings.reduced?'translateX(-50%)':'translate(-50%,-8px)'}],
      {duration:1050,easing:'ease-out'})
  }
  return {
    centered() {
      clearTimeout(centerTimer)
      setText(center.querySelector('span'),'Centered')
      center.classList.add('calibrated')
      centerTimer = setTimeout(resetCenter,1250)
    },
    status(room,me,canAct) {
      center.disabled = !canAct
      grenade.disabled = grenade.hidden || !canAct || !!me.reviveMs || me.cover ||
        !!room.nextWaveMs || !!me.grenadeMs || (me.points ?? 0) < GRENADE_COST
    },
    rewards(room,me,previous) {
      const pts = me.points ?? 0
      const prior = previous?.players.find(p => p.id === me.id)
      setText(get('points'),pts)
      if (prior && previous.round === room.round && previous.phase === 'active' && room.phase === 'active') {
        const gain = (me.earned ?? 0) - (prior.earned ?? 0)
        if (gain > 0) notice((me.score > prior.score ? 'Kill' : 'Assist')+'  +'+gain+' pts')
      }
      const ms = me.grenadeMs ?? 0
      const label = ms ? (Math.ceil(ms/100)/10).toFixed(1)+'s' : GRENADE_COST+' pts'
      grenade.classList.toggle('charged',!ms && pts >= GRENADE_COST)
      setText(get('grenadeLabel'),label)
      get('grenadeMeter').style.transform = 'scaleX(' + (ms ?
        1-ms/GRENADE_COOLDOWN_MS : Math.min(1,pts/GRENADE_COST)) + ')'
      grenade.setAttribute('aria-label','Throw pulse grenade for '+GRENADE_COST+' points. '+
        pts+' points available.'+(ms ? ' Ready in '+label : ''))
    },
    blast(n) { notice((n ? n+' hit' : 'Miss')+'  −'+GRENADE_COST+' pts') },
    clear() {
      resetCenter()
      note.getAnimations().forEach(a => a.cancel())
      note.textContent = ''
    }
  }
}
