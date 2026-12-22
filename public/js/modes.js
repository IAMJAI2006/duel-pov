export const MODE_NAMES = Object.freeze({
  duo: 'AR laser tag',
  solo: 'Drone survival',
  coop: 'Drone co-op',
  zombies: 'Zombie survival',
  arena: 'Remote duel',
  tag: 'Badge mode'
})
export const teamMode = mode => mode === 'coop' || mode === 'zombies'
export const survivalMode = mode => mode === 'solo' || teamMode(mode)
