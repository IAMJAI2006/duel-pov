let dictionary

function validId(id) {
  return /^[1-9]\d{0,3}$/.test(String(id)) && Number(id) <= 1022
}

// ARUCO has 5×5 data cells, a one-cell black frame, then a white quiet zone.
// Use integer pixel boundaries to keep both downloaded and inline badges sharp.
export function drawBadge(canvas, id, cell = 16) {
  if (!validId(id) || !Number.isInteger(cell) || cell < 1 || cell > 256) {
    throw new RangeError('Invalid badge ID or cell size')
  }
  dictionary ??= new window.AR.Dictionary('ARUCO')
  const bits = dictionary.codeList[Number(id)]
  canvas.width = canvas.height = cell * 9
  const ctx = canvas.getContext('2d', { alpha: false })
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#000'
  ctx.fillRect(cell, cell, cell * 7, cell * 7)
  ctx.fillStyle = '#fff'
  for (let i = 0; i < 25; i++) {
    if (bits[i] === '1') ctx.fillRect((i % 5 + 2) * cell, (Math.floor(i / 5) + 2) * cell, cell, cell)
  }
}

function displayBadges(view) {
  const params = new URLSearchParams(location.search)
  const pair = params.has('b')
  const ids = pair ? [params.get('a'), params.get('b')] : [params.get('a')]
  const instructions = view.querySelector('#instructions')
  const print = view.querySelector('#print')
  const sheet = view.querySelector('#sheet')
  if (!ids.every(validId) || new Set(ids).size !== ids.length ||
      params.getAll('a').length !== 1 || params.getAll('b').length > 1) {
    instructions.textContent = 'This badge link is invalid. Open the badge link again from your game.'
    return
  }
  if (!window.AR?.Dictionary) {
    instructions.textContent = 'Badges could not load. Check your connection and reload this page.'
    return
  }
  view.classList.toggle('pair', pair)
  view.querySelector('h1').textContent = pair ? 'Player badges' : 'Player badge'
  print.querySelector('span').textContent = pair ? 'Print both' : 'Print badge'
  print.hidden = false
  print.addEventListener('click', () => window.print())
  instructions.textContent = pair
    ? 'Print at 100% scale and cut along the dashed line. Keep the white borders. Place each badge flat at mid-torso.'
    : 'Display on a spare device or print at 100% scale. Keep the whole badge visible and flat at mid-torso.'

  // The CSS view also works on mobile browsers without the Fullscreen API.
  let active = null
  function toggle(card) {
    const entering = !active
    const button = card.querySelector('.expand')
    active = entering ? card : null
    document.documentElement.classList.toggle('showing', entering)
    card.classList.toggle('selected', entering)
    button.setAttribute('aria-pressed', String(entering))
    button.querySelector('span').textContent = entering ? 'Exit full screen' : 'Full screen'
    button.focus({ preventScroll: true })
    if (entering && document.fullscreenEnabled) {
      document.documentElement.requestFullscreen().catch(() => {})
    } else if (!entering && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {})
    }
  }
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && active) toggle(active)
  })
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && active) toggle(active)
  })

  ids.forEach((id, index) => {
    const card = document.querySelector('#badge-template').content.firstElementChild.cloneNode(true)
    const player = pair ? String(index + 1) : params.get('p')
    const label = player === '1' || player === '2' ? 'Player ' + player : 'Your badge'
    card.querySelector('h2 span').textContent = label
    card.querySelector('small').textContent = 'ID ' + id
    const canvas = card.querySelector('canvas')
    canvas.setAttribute('aria-label', label + ', tracking badge ' + id)
    drawBadge(canvas, id, 200)
    card.querySelector('.expand').addEventListener('click', () => toggle(card))
    card.querySelector('.save').addEventListener('click', () => {
      const link = document.createElement('a')
      link.download = 'duel-pov-badge-' + id + '.png'
      link.href = canvas.toDataURL('image/png')
      link.click()
    })
    sheet.append(card)
  })
}

const view = document.getElementById('badge-view')
if (view) displayBadges(view)
