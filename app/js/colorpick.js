// App-styled colour picker: saturation/value field, hue strip, HEX and RGB fields, eyedropper.
import { icon } from './icons.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const hex2 = (n) => Math.round(n).toString(16).padStart(2, '0');
export function rgbToHex(r, g, b) { return '#' + hex2(r) + hex2(g) + hex2(b); }
export function hexToRgb(h) {
  let s = String(h || '').trim().replace('#', '');
  if (s.length === 3) s = s.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(s)) return null;
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}
function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, mx ? d / mx : 0, mx];
}
function hsvToRgb(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5) * 255, f(3) * 255, f(1) * 255];
}

let pop = null, cur = null;
function build() {
  pop = document.createElement('div');
  pop.id = 'colorPop'; pop.className = 'panel';
  pop.innerHTML = `
    <div class="cp-sv"><div class="cp-knob"></div></div>
    <div class="cp-row">
      <button class="icon-btn cp-drop" title="Pobierz kolor z ekranu">${icon('dropper')}</button>
      <div class="cp-prev"></div>
      <div class="cp-hue"><div class="cp-knob"></div></div>
    </div>
    <div class="cp-fields">
      <label class="cp-hex"><input data-k="hex" spellcheck="false" maxlength="7"><span>HEX</span></label>
      <label><input data-k="r" type="number" min="0" max="255"><span>R</span></label>
      <label><input data-k="g" type="number" min="0" max="255"><span>G</span></label>
      <label><input data-k="b" type="number" min="0" max="255"><span>B</span></label>
    </div>
    <div class="cp-foot"><button class="cp-auto">Kolor obiektu</button><button class="primary cp-ok">Gotowe</button></div>`;
  document.body.appendChild(pop);
  const sv = pop.querySelector('.cp-sv'), hue = pop.querySelector('.cp-hue');
  const drag = (el, fn) => el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId);
    const mv = (ev) => { const r = el.getBoundingClientRect(); fn(clamp((ev.clientX - r.left) / r.width, 0, 1), clamp((ev.clientY - r.top) / r.height, 0, 1)); };
    mv(e);
    el.onpointermove = mv;
    el.onpointerup = () => { el.onpointermove = null; el.onpointerup = null; };
  });
  drag(sv, (x, y) => { cur.s = x; cur.v = 1 - y; fromHsv(); });
  drag(hue, (x) => { cur.h = x * 360; fromHsv(); });
  pop.querySelectorAll('.cp-fields input').forEach((inp) => {
    inp.addEventListener('input', () => {
      const k = inp.dataset.k;
      if (k === 'hex') { const rgb = hexToRgb(inp.value); if (rgb) setRgb(rgb, 'hex'); return; }
      const rgb = ['r', 'g', 'b'].map((c) => clamp(parseInt(pop.querySelector(`[data-k=${c}]`).value, 10) || 0, 0, 255));
      setRgb(rgb, 'rgb');
    });
  });
  const drop = pop.querySelector('.cp-drop');
  if (!('EyeDropper' in window)) drop.style.display = 'none';
  drop.onclick = async () => { try { const r = await new window.EyeDropper().open(); const rgb = hexToRgb(r.sRGBHex); if (rgb) setRgb(rgb); } catch { /* cancelled */ } };
  pop.querySelector('.cp-auto').onclick = () => { const c = cur; close(); c.onChange(null); };
  pop.querySelector('.cp-ok').onclick = close;
  document.addEventListener('pointerdown', (e) => { if (cur && !pop.contains(e.target) && !cur.anchor.contains(e.target)) close(); }, true);
  document.addEventListener('keydown', (e) => { if (cur && e.key === 'Escape') close(); });
}
function setRgb(rgb, skip) {
  const [h, s, v] = rgbToHsv(...rgb);
  if (s > 0 && v > 0) cur.h = h;
  cur.s = s; cur.v = v;
  paint(rgb, skip);
}
function fromHsv() { paint(hsvToRgb(cur.h, cur.s, cur.v)); }
function paint(rgb, skip) {
  const hex = rgbToHex(...rgb);
  const sv = pop.querySelector('.cp-sv');
  sv.style.setProperty('--hue', `hsl(${cur.h} 100% 50%)`);
  sv.querySelector('.cp-knob').style.cssText = `left:${cur.s * 100}%;top:${(1 - cur.v) * 100}%;background:${hex}`;
  pop.querySelector('.cp-hue .cp-knob').style.cssText = `left:${cur.h / 360 * 100}%;background:hsl(${cur.h} 100% 50%)`;
  pop.querySelector('.cp-prev').style.background = hex;
  if (skip !== 'hex') pop.querySelector('[data-k=hex]').value = hex.toUpperCase();
  if (skip !== 'rgb') ['r', 'g', 'b'].forEach((c, i) => { pop.querySelector(`[data-k=${c}]`).value = Math.round(rgb[i]); });
  if (hex !== cur.hex) { cur.hex = hex; cur.onChange(hex); }
}
function close() { if (!cur) return; pop.classList.remove('show'); cur.anchor.classList.remove('open'); cur = null; }

export function openColorPicker(anchor, value, onChange, allowAuto) {
  if (!pop) build();
  if (cur && cur.anchor === anchor) { close(); return; }
  close();
  const rgb = hexToRgb(value) || [255, 255, 255];
  const [h, s, v] = rgbToHsv(...rgb);
  cur = { anchor, onChange, h, s, v, hex: rgbToHex(...rgb) };
  pop.querySelector('.cp-auto').style.display = allowAuto ? '' : 'none';
  anchor.classList.add('open');
  pop.classList.add('show');
  paint(rgb);
  const zoom = parseFloat(document.body.style.zoom) || 1;
  const b = anchor.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
  const r = { right: b.right / zoom, bottom: b.bottom / zoom, top: b.top / zoom };
  let x = r.right - pw, y = r.bottom + 6;
  x = clamp(x, 8, window.innerWidth / zoom - pw - 8);
  if (y + ph > window.innerHeight / zoom - 8) y = r.top - ph - 6;
  pop.style.left = x + 'px'; pop.style.top = Math.max(8, y) + 'px';
}

// A compact button showing the current colour; opens the picker.
export function colorButton(el, value, onChange, opts = {}) {
  el.innerHTML = '';
  const b = document.createElement('button');
  b.className = 'color-btn';
  const sw = document.createElement('span'); sw.className = 'cb-sw' + (value ? '' : ' auto');
  if (value) sw.style.background = value;
  const tx = document.createElement('span'); tx.className = 'cb-tx';
  tx.textContent = value ? value.toUpperCase() : (opts.autoLabel || 'Kolor obiektu');
  b.append(sw, tx);
  b.insertAdjacentHTML('beforeend', icon('chev'));
  b.onclick = () => openColorPicker(b, value || opts.autoValue || '#6cc7ff', (c) => {
    value = c;
    sw.className = 'cb-sw' + (c ? '' : ' auto'); sw.style.background = c || '';
    tx.textContent = c ? c.toUpperCase() : (opts.autoLabel || 'Kolor obiektu');
    onChange(c);
  }, !!opts.allowAuto);
  el.appendChild(b);
  return b;
}
