const get = id => document.getElementById(id)
const key = 'motion-arcade.player'
function profile(name) {
  get('player').textContent = name || 'Guest'
  get('name').value = name
  get('intro').textContent = name ? 'Welcome, ' + name + '. Pick a game to get started.' :
    'Use your camera to play. No download needed.'
}
try { profile(localStorage.getItem(key) || '') } catch { profile('') }

document.querySelectorAll('dialog').forEach(dialog => {
  const close = document.createElement('button')
  close.className = 'close'
  close.type = 'button'
  close.setAttribute('aria-label','Close')
  close.textContent = '×'
  close.onclick = () => dialog.close()
  dialog.prepend(close)
  dialog.addEventListener('click',event => {
    if (event.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close()
  })
})
document.querySelectorAll('[data-dialog]').forEach(button => {
  button.onclick = () => {
    get('status').textContent = ''
    get(button.dataset.dialog).showModal()
  }
})
function save(name) {
  try { if(name) localStorage.setItem(key,name); else localStorage.removeItem(key) } catch {}
  profile(name)
  get('account').close()
}
get('guestForm').onsubmit = event => {
  event.preventDefault()
  save(get('name').value.trim())
}
get('reset').onclick = () => save('')
get('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(get('link').value)
    get('status').textContent = 'Link copied'
  } catch {
    get('link').select()
    get('status').textContent = 'Select Copy to share this link'
  }
}
