// One short-lived voice per layer. Audio-clock scheduling keeps cues together
// even when a frame takes longer than expected on a phone.
let context, output, noise
let volume = 0.65
let lastGesture = -Infinity

// Locally edited CC0 recordings and source credits are listed in docs/sounds.md.
// Each key is decoded once, asynchronously, after the first audio gesture.
const samples = {
  pistol:  { gain: .47, rate: 1 },
  carbine: { gain: .36, rate: 1.035 },
  heavy:   { gain: .56, rate: .955 },
  destroy: { gain: .46, rate: 1 },
  crush:   { gain: .49, rate: 1 },
  grenade: { gain: .58, rate: 1 }
}

async function preload(ctx, bank, name) {
  try {
    const url = new URL('../sounds/' + name + '.wav', import.meta.url)
    const response = await fetch(url)
    if (!response.ok) return
    const bytes = await response.arrayBuffer()
    bank[name] = await ctx.decodeAudioData(bytes)
  } catch {
    // A missing clip leaves the immediate, synthesized version available.
  }
}

function initialize(Context) {
  const ctx = new Context()
  const master = ctx.createGain()
  master.gain.value = volume
  master.connect(ctx.destination)

  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -10
  limiter.knee.value = 6
  limiter.ratio.value = 10
  limiter.attack.value = 0.002
  limiter.release.value = 0.1
  limiter.connect(master)

  const hiss = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 1.2), ctx.sampleRate)
  const data = hiss.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1

  // Start a silent sample within the gesture for older mobile WebKit.
  const prime = ctx.createBufferSource()
  prime.buffer = ctx.createBuffer(1, 1, ctx.sampleRate)
  prime.connect(master)
  prime.start()
  context = ctx
  output = { master, limiter, bank: {}, next: {} }
  noise = hiss
  for (const name of Object.keys(samples)) preload(ctx, output.bank, name)
}

function unlock() {
  const Context = globalThis.AudioContext || globalThis.webkitAudioContext
  if (!Context) return
  try {
    if (!context || context.state === 'closed') initialize(Context)
    lastGesture = performance.now()
    if (context.state !== 'running') context.resume?.()?.catch(() => {})
  } catch {
    // Permission or hardware failure must never prevent playing the game.
  }
}

function setVolume(value) {
  if (!Number.isFinite(value)) return
  volume = Math.max(0, Math.min(1, value))
  if (context && context.state !== 'closed') {
    output.master.gain.setTargetAtTime(volume, context.currentTime, 0.006)
  }
}

function play(name) {
  if (!volume || !context || context.state === 'closed') return
  // Allow the first tap while resume() settles, but don't queue a burst of
  // stale sounds when the OS suspends audio in the background.
  if (context.state !== 'running' && performance.now() - lastGesture > 100) return
  const now = context.currentTime

  // Separate budgets keep an eight-player volley or multi-kill from
  // drowning out the local trigger, health, and low-ammo cues.
  function allow(group, seconds) {
    if (now < output.next[group]) return false
    output.next[group] = now + seconds
    return true
  }

  function sample(key, delay = 0, distant = false) {
    const buffer = output.bank[key]
    if (!buffer) return false
    const clip = samples[key]
    const source = context.createBufferSource()
    const gain = context.createGain()
    source.buffer = buffer
    source.playbackRate.value = clip.rate * (.967 + Math.random() * .066) * (distant ? .89 : 1)
    gain.gain.value = clip.gain * (.93 + Math.random() * .07) * (distant ? .36 : 1)
    if (distant) {
      const filter = context.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = 2100
      source.connect(filter)
      filter.connect(gain)
    } else source.connect(gain)
    gain.connect(output.limiter)
    source.start(now + delay)
    return true
  }

  function voice(source, signal, delay, seconds, peak, attack) {
    const start = now + delay
    const end = start + seconds
    const envelope = context.createGain()
    envelope.gain.setValueAtTime(0, start)
    envelope.gain.linearRampToValueAtTime(peak, start + attack)
    envelope.gain.exponentialRampToValueAtTime(0.0001, end - 0.004)
    envelope.gain.linearRampToValueAtTime(0, end)
    signal.connect(envelope)
    envelope.connect(output.limiter)
    source.start(start)
    source.stop(end)
  }

  function tone(hz, toHz, seconds, peak, delay = 0, wave = 'sine', attack = 0.006) {
    const osc = context.createOscillator()
    osc.type = wave
    osc.frequency.setValueAtTime(hz, now + delay)
    osc.frequency.exponentialRampToValueAtTime(toHz, now + delay + seconds * 0.75)
    voice(osc, osc, delay, seconds, peak, attack)
  }

  function sweep(hz, toHz, seconds, peak, delay = 0, attack = 0.005) {
    const source = context.createBufferSource()
    source.buffer = noise
    const band = context.createBiquadFilter()
    band.type = 'bandpass'
    band.Q.value = 0.85
    band.frequency.setValueAtTime(hz, now + delay)
    band.frequency.exponentialRampToValueAtTime(toHz, now + delay + seconds)
    source.connect(band)
    voice(source, band, delay, seconds, peak, attack)
  }

  function chime(notes, spacing, duration) {
    notes.forEach((hz, index) => {
      const delay = spacing * index
      tone(hz, hz, duration, 0.135, delay, 'triangle', 0.014)
      tone(hz * 2.005, hz * 2, duration * 0.62, 0.04, delay)
    })
  }

  function shot(key, distant = false) {
    if (sample(key, 0, distant)) return
    // Sharp crack, short low-pressure transient and a filtered reflection.
    const scale = distant ? .32 : key === 'carbine' ? .77 : 1
    const pitch = (key === 'heavy' ? .74 : key === 'carbine' ? 1.18 : 1) * (.955 + Math.random() * .09)
    sweep((distant ? 1450 : 3600) * pitch, 960, .124 / pitch, .52 * scale, 0, .001)
    sweep(890 * pitch, 185, .27 / pitch, .62 * scale, .002, .002)
    tone(169 * pitch, 67, .24 / pitch, .21 * scale, .003, 'triangle', .003)
    if (!distant) sweep(1580, 360, .35 / pitch, .21 * scale, .047, .007)
  }

  function explosion(key) {
    const grenade = key === 'grenade'
    if (!allow(grenade ? 'grenade' : 'kill', grenade ? .35 : .15)) return
    // Space a confirmed kill just behind the shot. Suppress redundant
    // destruction cues arriving in the same burst as a grenade.
    if (grenade) output.next.kill = now + .22
    const delay = grenade ? 0 : .043
    if (!sample(key, delay)) {
      const scale = grenade ? 1 : key === 'crush' ? .85 : .72
      sweep(2140, 490, .29 * scale, .47, delay, .002)
      sweep(498, 104, .92 * scale, .88, delay + .004, .013)
      tone(134, 48, .76 * scale, .26, delay + .007, 'triangle', .014)
      sweep(1420, 310, .61 * scale, .3, delay + .087, .015)
    }
    if (key === 'crush') {
      tone(1170, 747, .12, .063, .094, 'triangle')
      sweep(2870, 825, .18, .18, .155)
    } else if (key === 'destroy') {
      sweep(3650, 1150, .175, .21, .065)
      tone(1610, 1530, .125, .04, .13)
    } else {
      sweep(2890, 740, .31, .19, .014)
      sweep(1040, 190, .68, .22, .108, .032)
    }
  }

  switch (name) {
    case 'tap':
      tone(720, 530, 0.075, 0.12)
      tone(1320, 1300, 0.045, 0.044)
      break
    case 'join':
      chime([440, 659], 0.08, 0.36)
      break
    case 'ready':
      chime([659, 880], 0.065, 0.26)
      break
    case 'count':
      tone(440, 440, 0.2, 0.18)
      tone(880, 880, 0.09, 0.065)
      break
    case 'go':
      chime([880, 1109, 1319], 0.035, 0.45)
      tone(220, 220, 0.41, 0.14)
      break
    case 'fire':
    case 'pistol':
    case 'carbine':
    case 'heavy':
      if (allow('local', .07)) shot(name === 'fire' ? 'pistol' : name)
      break
    case 'allyFire':
      if (allow('ally', .105)) shot('carbine', true)
      break
    case 'down':
      chime([494, 330], 0.116, 0.29)
      tone(246, 123, 0.38, 0.115, 0.108, 'triangle', 0.024)
      break
    case 'revive':
      tone(180, 660, 0.32, 0.104, 0, 'sine', 0.088)
      chime([554, 740, 1109], 0.106, 0.39)
      break
    case 'warning':
      tone(587, 659, 0.125, 0.107, 0, 'triangle', 0.017)
      tone(784, 880, 0.156, 0.115, 0.115, 'triangle', 0.019)
      break
    case 'growl':
      // Close pitches beat together like a motor straining under load.
      tone(194, 133, 0.46, 0.133, 0, 'triangle', 0.09)
      tone(211, 142, 0.46, 0.107, 0, 'triangle', 0.083)
      tone(411, 634, 0.31, 0.072, 0.124, 'triangle', 0.107)
      sweep(530, 1480, 0.27, 0.13, 0.116, 0.112)
      break
    case 'claw':
      sweep(650, 4300, 0.145, 0.25, 0, 0.04)
      sweep(2840, 370, 0.132, 0.22, 0.063)
      tone(560, 136, 0.14, 0.107, 0.061, 'triangle')
      tone(234, 72, 0.235, 0.221, 0.067, 'triangle')
      break
    case 'crush':
    case 'destroy':
    case 'grenade':
      explosion(name)
      break
    case 'wave':
      chime([330, 494, 659], 0.077, 0.32)
      break
    // The animation cues each stage separately, so pausing a swap cannot
    // leave a future insert or charge scheduled on the audio clock.
    case 'reload':
      // Unlatch and vent the depleted cell.
      sweep(3600, 1050, 0.06, 0.22, 0, 0.002)
      tone(1060, 640, 0.085, 0.105, 0, 'triangle', 0.002)
      tone(398, 160, 0.19, 0.14, 0.028, 'triangle')
      sweep(2250, 375, 0.29, 0.23, 0.04, 0.052)
      tone(615, 168, 0.35, 0.069, 0.055, 'sine', 0.043)
      break
    case 'insert':
      // A solid two-part impact with a short metallic resonance.
      tone(284, 102, 0.205, 0.24, 0, 'triangle', 0.003)
      sweep(1590, 410, 0.115, 0.32, 0, 0.003)
      sweep(3300, 1520, 0.068, 0.18, 0.047, 0.002)
      tone(775, 690, 0.13, 0.086, 0.048, 'triangle', 0.003)
      tone(1160, 1100, 0.166, 0.046, 0.05)
      break
    case 'charge':
      // Lock and rise to the ready pitch within the final 250 ms.
      sweep(2450, 900, 0.075, 0.22, 0, 0.002)
      tone(390, 156, 0.098, 0.14, 0, 'triangle', 0.003)
      tone(280, 880, 0.198, 0.102, 0.006, 'sine', 0.114)
      tone(880, 880, 0.104, 0.098, 0.14, 'triangle')
      tone(1320, 1320, 0.082, 0.052, 0.146)
      break
    case 'lowAmmo':
      tone(988, 740, 0.16, 0.105, 0, 'triangle')
      break
    case 'empty':
      sweep(2100, 790, 0.049, 0.17, 0, 0.002)
      tone(305, 178, 0.082, 0.112, 0, 'triangle', 0.002)
      break
    case 'hit':
      tone(1568, 1480, 0.115, 0.115)
      tone(2093, 2060, 0.16, 0.076, 0.02)
      sweep(4400, 1450, 0.065, 0.12)
      break
    case 'flyby':
      tone(960, 205, 0.19, 0.073, 0, 'sine', 0.028)
      sweep(3750, 480, 0.24, 0.16)
      break
    case 'shield':
      tone(170, 99, 0.22, 0.13, 0, 'triangle')
      tone(607, 545, 0.21, 0.07, 0.018)
      break
    case 'damage':
      tone(245, 57, 0.27, 0.23, 0, 'triangle')
      tone(174, 85, 0.3, 0.17, 0.018)
      sweep(1500, 180, 0.27, 0.36)
      break
    case 'low':
      for (const delay of [0, 0.18]) tone(370, 311, 0.17, 0.16, delay, 'triangle', 0.02)
      break
    case 'cover':
      sweep(2600, 320, 0.29, 0.2)
      tone(587, 147, 0.24, 0.11)
      tone(294, 294, 0.28, 0.095, 0.065)
      break
    case 'win':
      chime([440, 554, 659, 988, 1319], 0.095, 0.64)
      tone(220, 220, 0.78, 0.14, 0.38, 'triangle', 0.03)
      break
    case 'lose':
      chime([392, 330, 294, 247], 0.145, 0.56)
      tone(124, 110, 0.72, 0.13, 0.43, 'triangle', 0.03)
      break
  }
}

export const audio = { unlock, setVolume, play }
