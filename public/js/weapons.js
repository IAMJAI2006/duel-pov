// Shared by the loadout screen and authoritative combat simulation.
// Interval and reload times are in milliseconds.
export const WEAPONS = Object.freeze({
  pistol: Object.freeze({ name: 'Vector P12', capacity: 12, interval: 300, reload: 1600, dmg: 10 }),
  carbine: Object.freeze({ name: 'Arc C24', capacity: 24, interval: 165, reload: 2050, dmg: 6 }),
  heavy: Object.freeze({ name: 'Titan H6', capacity: 6, interval: 550, reload: 1900, dmg: 20 })
});
