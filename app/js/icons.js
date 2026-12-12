// Small line-icon set (24×24, stroke-based), drawn for Solar Sandbox.
const P = {
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/>',
  star: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  hole: '<circle cx="12" cy="12" r="3.2"/><ellipse cx="12" cy="12" rx="9.5" ry="3.6"/>',
  target: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="1.6"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  throw: '<circle cx="6.5" cy="17.5" r="3"/><path d="M9 15 19.5 4.5M13.5 4.5h6v6"/>',
  // transport glyphs are drawn so that their visual centre (centroid) sits on the centre of the 24 px box
  play: '<path d="M9 6.2v11.6L18.2 12z" fill="currentColor" stroke-width="1.6"/>',
  pause: '<rect x="7.5" y="6" width="3" height="12" rx="1" fill="currentColor" stroke="none"/><rect x="13.5" y="6" width="3" height="12" rx="1" fill="currentColor" stroke="none"/>',
  back: '<path d="M11.5 7v10L4.5 12zM19.5 7v10l-7-5z" fill="currentColor" stroke-width="1.4"/>',
  fwd: '<path d="M4.5 7v10l7-5zM12.5 7v10l7-5z" fill="currentColor" stroke-width="1.4"/>',
  minus: '<path d="M6 12h12"/>',
  edit: '<path d="M4.5 19.5h4l10-10-4-4-10 10zM13 7l4 4"/>',
  reverse: '<path d="M4 9h14l-3.5-3.5M20 15H6l3.5 3.5"/>',
  now: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4.5 19.5h15"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  left: '<path d="m14.5 6-6 6 6 6"/>',
  right: '<path d="m9.5 6 6 6-6 6"/>',
  dleft: '<path d="m12 6-6 6 6 6M18 6l-6 6 6 6"/>',
  dright: '<path d="m6 6 6 6-6 6M12 6l6 6-6 6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  orbit: '<circle cx="12" cy="12" r="2.5"/><ellipse cx="12" cy="12" rx="9.5" ry="5" transform="rotate(-20 12 12)"/>',
  dropper: '<path d="m14.5 6.5 3 3M16 5l3 3-9.5 9.5H6.5V14.5z"/><path d="m13 3.5 7.5 7.5"/>',
  chev: '<path d="m7 10 5 5 5-5"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 7.6-1.7"/>',
  layout: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9 4.5v15M9 13.5h11.5"/>',
  restore: '<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4.5v3.8h3.8"/><circle cx="12" cy="12" r="2.6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
};
export function icon(name, cls = '') {
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`;
}
// <i data-icon="name"></i> placeholders in the HTML
export function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => { el.outerHTML = icon(el.dataset.icon); });
}
