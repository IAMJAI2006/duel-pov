// Shared, currentColor outline glyphs.
const icons = {
  pan: '<path d="M12 2v20m-4-16 4-4 4 4M8 18l4 4 4-4M2 12h20M6 8l-4 4 4 4m12-8 4 4-4 4"/>',
  grenade: '<g transform="rotate(25 12 12)"><path d="M9 8V4h6v4M8 3h9l4 7M8 8h8l2 5v5l-3 4H9l-3-4v-5z"/><path d="M6 13h12M6 17h12M2 6a3 3 0 1 0 6 0 3 3 0 0 0-6 0Z"/></g>',
  crown: '<path d="M3 6l5 4 4-7 4 7 5-4-2.3 11H5.3zM6 21h12"/>',
  team: '<circle cx="9" cy="7" r="3.5"/><path d="M2 20v-1.4a7 6 0 0 1 14 0V20M15.5 4a3.5 3.5 0 0 1 0 6.5M18 14q4 1 4 6"/>',
  reload: '<path stroke-width="2.4" d="M20 5v6h-6M20 11a8 8 0 1 0-.8 5"/>',
  expand: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5"/>',
  shrink: '<path d="M4 9h5V4m6 0v5h5M9 20v-5H4m11 5v-5h5"/>',
  rotate: '<rect x="3" y="6.5" width="18" height="11" rx="2.5"/><path d="M17.5 11v2M6 3h6m0 18h6"/>',
  qr: '<path stroke-linejoin="miter" d="M3 3h6v6H3zm12 0h6v6h-6zM3 15h6v6H3zm10-2h3v3h-3zm8 0v3m-8 4v1m4-1h4v1"/>',
  badge: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 7h3v3H7zm7 0h3v3h-3zm-7 7h3v3H7zm7 0v3h3"/>',
  player: '<circle cx="12" cy="7.5" r="4"/><path d="M4.5 21v-2a6 6 0 0 1 6-6h3a6 6 0 0 1 6 6v2"/>',
  die: '<g transform="rotate(13 12 12)"><rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/><path stroke-width="2.7" d="M8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01"/></g>',
  sound: '<path d="M3 9h4l5-4v14l-5-4H3zM16 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  muted: '<path d="M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5"/>',
  settings: '<path d="M10 2h4l.8 2.45 2 .98L19.4 5 22 9l-2 2v2l2 2-2.6 4-2.6-.43-2 .98L14 22h-4l-.8-2.45-2-.98L4.6 19 2 15l2-2v-2L2 9l2.6-4 2.6.43 2-.98z"/><circle cx="12" cy="12" r="3.3"/>',
  right: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  rush: '<path stroke-width="3.5" stroke-linecap="butt" stroke-linejoin="miter" d="M3 4l7 8-7 8M12 4l7 8-7 8"/>',
  back: '<path d="M19 12H5m6 6-6-6 6-6"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  help: '<circle cx="12" cy="12" r="9.5"/><path d="M9 9a3 3 0 1 1 4.5 2.6Q12 12.5 12 14m0 2.8h.01"/>',
  shield: '<path d="M12 2 4 5v6q0 7 8 11 8-4 8-11V5z"/><path d="m8.5 11.5 2.5 2.4 4.6-4.8"/>',
  cover: '<path d="M12 2 3.5 5v6q0 7 8.5 11 8.5-4 8.5-11V5z"/><path stroke-width="0" fill="currentColor" d="M12 5v14q5.5-3 5.5-8V7z"/>',
  copy: '<rect x="8.5" y="8.5" width="12.5" height="13" rx="2.5"/><path d="M5 16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2"/>',
  link: '<path d="m10 14 4-4m-2.7-3.3 2.3-2.3a4.3 4.3 0 0 1 6.1 6.1l-3 3a4.3 4.3 0 0 1-6.1 0m2.1 3.8-2.3 2.3a4.3 4.3 0 0 1-6.1-6.1l3-3a4.3 4.3 0 0 1 6.1 0"/>',
  close: '<path d="m6 6 12 12m0-12L6 18"/>',
  camera: '<path d="M8 7l2-3h4l2 3h3a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3z"/><circle cx="12" cy="13" r="4"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
  focus: '<circle cx="12" cy="12" r="7.5"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5m-10 0h.01"/>',
  pause: '<path stroke-width="4" d="M8 5v14M16 5v14"/>',
  bolt: '<path fill="currentColor" stroke-width="1" d="M14 1 3.8 14H11l-2 9 11.2-13.5H13z"/>',
  left: '<path stroke-width="2.7" d="m14.5 5-7 7 7 7"/>',
  next: '<path stroke-width="2.7" d="m9.5 5 7 7-7 7"/>',
  pulse: '<path fill="currentColor" stroke="none" d="M8.5 2h7v6.5H22v7h-6.5V22h-7v-6.5H2v-7h6.5z"/>',
  network: '<path stroke-width="3" d="M5 18v-3m7 3V9m7 9V4"/>',
  exit: '<path d="M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5"/>',
  trophy: '<path d="M6 3h12v4c0 5-2 9-6 9s-6-4-6-9zm0 2H2c0 5 1 7 6 7m10-7h4c0 5-1 7-6 7m-4 4v5m-4 0h8"/>'
}
export function icon(el, name) {
  el.innerHTML = '<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + icons[name] + '</svg>'
}
document.querySelectorAll('[data-icon]').forEach(el => icon(el, el.dataset.icon))
