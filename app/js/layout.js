import { load, save as store } from './store.js';
// Movable, resizable panels. Each panel gets a grip along its top edge and resize handles on its edges.
// The layout (position and size of every panel, and whether it is locked) is remembered per viewer.
const KEY = 'solarSandbox.layout.v1';
const SNAP = 10;

export function initLayout(panels, { onChange } = {}) {
  const ghost = document.createElement('div'); ghost.className = 'pn-snap'; document.body.appendChild(ghost);
  let state = {};
  state = load(KEY, {}) || {};
  const save = () => store(KEY, state);
  const top0 = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tb-h')) || 36;
  const vw = () => window.innerWidth / (parseFloat(document.body.style.zoom) || 1);
  const vh = () => window.innerHeight / (parseFloat(document.body.style.zoom) || 1);

  // a panel pushed against a screen edge while dragging sticks to it: it fills that edge (between panels already
  // stuck to the neighbouring edges) and keeps its own width (left/right) or height (top/bottom)
  const EDGE = 28;
  const docked = (side, except) => panels.filter((q) => q !== except && q.el && state.panels?.[q.id]?.dock === side);
  const dockRect = (p, side, r) => {
    const T = top0(), W = vw(), H = vh();
    const sizeOf = (q) => { const b = q.el.getBoundingClientRect(), z = parseFloat(document.body.style.zoom) || 1; return { w: b.width / z, h: b.height / z }; };
    const lw = Math.max(0, ...docked('left', p).map((q) => sizeOf(q).w)), rw = Math.max(0, ...docked('right', p).map((q) => sizeOf(q).w));
    const th = Math.max(0, ...docked('top', p).map((q) => sizeOf(q).h)), bh = Math.max(0, ...docked('bottom', p).map((q) => sizeOf(q).h));
    const h = p.fixedH ? (p.el.offsetHeight || r.h) : r.h;
    if (side === 'left') return { l: 0, t: T + th, w: r.w, h: H - T - th - bh };
    if (side === 'right') return { l: W - r.w, t: T + th, w: r.w, h: H - T - th - bh };
    if (side === 'top') return { l: 0, t: T, w: W, h };
    return { l: 0, t: H - h, w: W, h };
  };
  const apply = (p) => {
    const el = p.el, r = state.panels?.[p.id];
    el.classList.remove('pn-dock-left', 'pn-dock-right', 'pn-dock-top', 'pn-dock-bottom');
    if (r?.dock) {
      const d = dockRect(p, r.dock, r);
      el.classList.add('pn-free', 'pn-dock-' + r.dock);
      Object.assign(el.style, { left: d.l + 'px', top: d.t + 'px', width: Math.max(p.minW, d.w) + 'px', right: 'auto', bottom: 'auto', transform: 'none' });
      if (!p.fixedH) el.style.height = Math.max(p.minH, d.h) + 'px';
      return;
    }
    if (!r) { el.classList.remove('pn-free'); el.style.left = el.style.top = el.style.width = el.style.height = el.style.right = el.style.bottom = el.style.transform = ''; return; }
    const W = Math.min(Math.max(r.w, p.minW), vw() - 8), H = p.fixedH ? null : Math.min(Math.max(r.h, p.minH), vh() - top0() - 8);
    const L = Math.min(Math.max(4, r.l), vw() - W - 4), T = Math.min(Math.max(top0() + 4, r.t), vh() - (H || el.offsetHeight) - 4);
    el.classList.add('pn-free');
    Object.assign(el.style, { left: L + 'px', top: T + 'px', width: W + 'px', right: 'auto', bottom: 'auto', transform: 'none' });
    if (H != null) el.style.height = H + 'px';
  };
  const rectOf = (el) => { const z = parseFloat(document.body.style.zoom) || 1, b = el.getBoundingClientRect(); return { l: b.left / z, t: b.top / z, w: b.width / z, h: b.height / z }; };

  for (const p of panels) {
    const el = p.el;
    if (!el) continue;
    el.classList.add('pn');
    const grip = document.createElement('div'); grip.className = 'pn-grip'; grip.title = `${p.name}: przeciągnij, aby przesunąć (dwuklik przywraca miejsce)`;
    el.appendChild(grip);
    const dirs = p.fixedH ? ['e', 'w'] : ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
    for (const d of dirs) { const h = document.createElement('div'); h.className = 'pn-rz pn-' + d; h.dataset.d = d; el.appendChild(h); }
    const start = (e, mode) => {
      if (document.body.classList.contains('layout-locked') || e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      const z = parseFloat(document.body.style.zoom) || 1;
      const r0 = rectOf(el), x0 = e.clientX / z, y0 = e.clientY / z;
      let snapSide = null;
      const tgt = e.currentTarget; tgt.setPointerCapture(e.pointerId);
      document.body.classList.add('pn-dragging');
      const move = (ev) => {
        const dx = ev.clientX / z - x0, dy = ev.clientY / z - y0;
        let { l, t, w, h } = r0;
        if (mode === 'move') {
          l += dx; t += dy;
          const px = ev.clientX / z, py = ev.clientY / z;
          // the pointer near an edge, or the panel pushed against it
          snapSide = (px < EDGE || l < 2) ? 'left' : (px > vw() - EDGE || l + w > vw() - 2) ? 'right'
            : (py < top0() + EDGE || t < top0() + 2) ? 'top' : (py > vh() - EDGE || t + h > vh() - 2) ? 'bottom' : null;
          if (snapSide && (snapSide === 'top' || snapSide === 'bottom') && p.noDockV) snapSide = null;
          if (snapSide) {
            const d = dockRect(p, snapSide, { w: r0.w, h: r0.h });
            Object.assign(ghost.style, { display: 'block', left: d.l + 'px', top: d.t + 'px', width: d.w + 'px', height: (p.fixedH ? r0.h : d.h) + 'px' });
          } else ghost.style.display = 'none';
        }
        else {
          if (mode.includes('e')) w = r0.w + dx;
          if (mode.includes('s')) h = r0.h + dy;
          if (mode.includes('w')) { w = r0.w - dx; l = r0.l + dx; }
          if (mode.includes('n')) { h = r0.h - dy; t = r0.t + dy; }
          if (w < p.minW) { if (mode.includes('w')) l -= p.minW - w; w = p.minW; }
          if (h < p.minH) { if (mode.includes('n')) t -= p.minH - h; h = p.minH; }
        }
        // snap to the window edges and the title bar
        if (Math.abs(l - 10) < SNAP) l = 10; if (Math.abs(vw() - (l + w) - 10) < SNAP) l = vw() - w - 10;
        if (Math.abs(t - (top0() + 10)) < SNAP) t = top0() + 10; if (Math.abs(vh() - (t + h) - 10) < SNAP) t = vh() - h - 10;
        state.panels = state.panels || {};
        const was = state.panels[p.id]?.dock;
        state.panels[p.id] = { l, t, w, h };
        if (mode !== 'move' && was) state.panels[p.id].dock = was; // resizing a stuck panel keeps it stuck
        apply(p);
        if (mode !== 'move' && was) panels.forEach((q) => q !== p && state.panels?.[q.id]?.dock && apply(q));
      };
      const up = () => {
        ghost.style.display = 'none';
        if (snapSide) { state.panels[p.id] = { ...state.panels[p.id], w: r0.w, h: r0.h, dock: snapSide }; }
        snapSide = null;
        panels.forEach(apply); tgt.removeEventListener('pointermove', move); tgt.removeEventListener('pointerup', up); tgt.removeEventListener('pointercancel', up); document.body.classList.remove('pn-dragging'); save(); onChange?.(); };
      tgt.addEventListener('pointermove', move); tgt.addEventListener('pointerup', up); tgt.addEventListener('pointercancel', up);
    };
    // layout mode: the whole panel becomes a handle, with its name on it
    const cover = document.createElement('div'); cover.className = 'pn-cover';
    cover.innerHTML = `<b></b><span>przeciągnij, aby przesunąć (do krawędzi ekranu: przyklei się) · krawędzie i rogi zmieniają rozmiar · dwuklik przywraca miejsce</span>`;
    cover.querySelector('b').textContent = p.name;
    el.appendChild(cover);
    cover.addEventListener('pointerdown', (e) => start(e, 'move'));
    cover.addEventListener('dblclick', () => { if (state.panels) delete state.panels[p.id]; apply(p); save(); onChange?.(); });
    grip.addEventListener('pointerdown', (e) => start(e, 'move'));
    grip.addEventListener('dblclick', () => { if (state.panels) delete state.panels[p.id]; apply(p); save(); onChange?.(); });
    el.querySelectorAll(':scope > .pn-rz').forEach((h) => h.addEventListener('pointerdown', (e) => start(e, h.dataset.d)));
    apply(p);
  }
  const setLocked = (v) => { state.locked = !!v; document.body.classList.toggle('layout-locked', !!v); save(); };
  setLocked(state.locked);
  window.addEventListener('resize', () => { panels.forEach(apply); requestAnimationFrame(() => panels.forEach(apply)); });
  let editing = false;
  const setEdit = (v) => {
    editing = !!v;
    document.body.classList.toggle('layout-edit', editing);
    if (editing) document.body.classList.remove('layout-locked');
    else setLocked(true); // finished arranging: lock, so a stray drag can't move a panel
    save();
  };
  return {
    get editing() { return editing; },
    setEdit,
    toggleEdit() { setEdit(!editing); return editing; },
    get locked() { return !!state.locked; },
    setLocked,
    toggleLock() { setLocked(!state.locked); return state.locked; },
    reset() { state.panels = {}; panels.forEach(apply); save(); onChange?.(); },
    dock(id, side) { const p = panels.find((q) => q.id === id); if (!p) return; const r = rectOf(p.el); state.panels = state.panels || {}; state.panels[id] = { ...r, dock: side }; panels.forEach(apply); save(); },
    refresh() { panels.forEach(apply); },
  };
}
