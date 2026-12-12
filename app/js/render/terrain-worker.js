// Builds terrain chunks off the main thread (see terrain.js): elevation from the real maps plus the procedural
// octaves larger than the mesh spacing, smooth normals across chunk borders, skirts against cracks.
import { loadDem, loadPngRGBA } from './dem.js';
import { TerrainFn, PERIOD, BODY, FACES } from './terrain-fn.js';

let T = null;
const queue = [];
let ready = false;

const loadAux = loadPngRGBA; // not through a canvas: see dem.js

function build(msg) {
  const { id, face, level, x, y, N } = msg;
  const F = FACES[face], n = 2 ** level, Rm = T.R * 1000, B = BODY[T.body];
  const spacing = Rm * Math.PI / 2 / n / N;
  const kSplit = Math.ceil(Math.log2(Math.max(2 * spacing, 1e-3)));
  const kMin = Math.max(kSplit, -4);
  const G = N + 3; // grid with one extra ring for normals
  const px = new Float64Array(G * G * 3), hs = new Float32Array(G * G), fn = new Float32Array(G * G), dirs = new Float64Array(G * G * 3);
  const cls = [0, 0, 0, 0];
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const s = -1 + 2 * (x + (i - 1) / N) / n, t = -1 + 2 * (y + (j - 1) / N) / n;
    const a = Math.tan(s * Math.PI / 4), b = Math.tan(t * Math.PI / 4);
    let cx = F[0][0] + F[1][0] * a + F[2][0] * b, cy = F[0][1] + F[1][1] * a + F[2][1] * b, cz = F[0][2] + F[1][2] * a + F[2][2] * b;
    const l = Math.hypot(cx, cy, cz); cx /= l; cy /= l; cz /= l;
    const lat = Math.asin(Math.max(-1, Math.min(1, cy))), lon = Math.atan2(-cz, cx);
    T.classesAt(lat, lon, cls);
    let h = T.demKm(lat, lon) * T.exag;
    let fine = 0;
    if (kMin <= B.kMax) { h += T.detail(cx * Rm, cy * Rm, cz * Rm, kMin, cls) / 1000; fine = T.lastFine / 1000; }
    const k = j * G + i, r = T.R + h;
    fn[k] = fine;
    hs[k] = h; dirs[k * 3] = cx; dirs[k * 3 + 1] = cy; dirs[k * 3 + 2] = cz;
    px[k * 3] = cx * r; px[k * 3 + 1] = cy * r; px[k * 3 + 2] = cz * r;
  }
  const W1 = N + 1, nv = W1 * W1, ns = 4 * W1, total = nv + ns;
  const pos = new Float32Array(total * 3), nrm = new Float32Array(total * 3), uv = new Float32Array(total * 2);
  const loc = new Float32Array(total * 3), abs = new Float32Array(total * 3), info = new Float32Array(total * 2), morph = new Float32Array(total * 2);
  const morphD = msg.morphD || 0; // camera distance (km) at which this chunk gives way to its parent
  const ck = (Math.floor(G / 2)) * G + Math.floor(G / 2);
  const C = [px[ck * 3], px[ck * 3 + 1], px[ck * 3 + 2]];
  const Cs = [dirs[ck * 3] * Rm, dirs[ck * 3 + 1] * Rm, dirs[ck * 3 + 2] * Rm];
  const O = Cs.map((c) => Math.round(c / PERIOD) * PERIOD);
  const lon0 = Math.atan2(-dirs[ck * 3 + 2], dirs[ck * 3]);
  const lam = 2 ** kSplit;
  let minH = Infinity, maxH = -Infinity;
  const put = (v, k, drop) => {
    const r = T.R + hs[k] - drop;
    for (let c = 0; c < 3; c++) {
      pos[v * 3 + c] = dirs[k * 3 + c] * r - C[c];
      loc[v * 3 + c] = dirs[k * 3 + c] * Rm - O[c];
      abs[v * 3 + c] = dirs[k * 3 + c] * Rm;
    }
    const dx = dirs[k * 3], dy = dirs[k * 3 + 1], dz = dirs[k * 3 + 2];
    let lon = Math.atan2(-dz, dx);
    while (lon - lon0 > Math.PI) lon -= 2 * Math.PI; while (lon - lon0 < -Math.PI) lon += 2 * Math.PI; // no wrap inside a chunk
    uv[v * 2] = lon / (2 * Math.PI) + 0.5; uv[v * 2 + 1] = 0.5 + Math.asin(Math.max(-1, Math.min(1, dy))) / Math.PI;
    info[v * 2] = lam; info[v * 2 + 1] = hs[k]; morph[v * 2] = fn[k]; morph[v * 2 + 1] = morphD;
  };
  const normalAt = (v, i, j) => { // grid index of the interior vertex (i, j in 1..N+1)
    const k = j * G + i, l = k - 1, r = k + 1, d = k - G, u = k + G;
    const ax = px[r * 3] - px[l * 3], ay = px[r * 3 + 1] - px[l * 3 + 1], az = px[r * 3 + 2] - px[l * 3 + 2];
    const bx = px[u * 3] - px[d * 3], by = px[u * 3 + 1] - px[d * 3 + 1], bz = px[u * 3 + 2] - px[d * 3 + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    if (nx * dirs[k * 3] + ny * dirs[k * 3 + 1] + nz * dirs[k * 3 + 2] < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const ln = Math.hypot(nx, ny, nz) || 1;
    nrm[v * 3] = nx / ln; nrm[v * 3 + 1] = ny / ln; nrm[v * 3 + 2] = nz / ln;
  };
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const v = j * W1 + i, k = (j + 1) * G + i + 1;
    put(v, k, 0); normalAt(v, i + 1, j + 1);
    morph[v * 2] *= Math.min(1, Math.min(i, j, N - i, N - j) / 3); // no geomorph on the edges: they must meet the neighbours (also of other levels) exactly
    if (hs[k] < minH) minH = hs[k]; if (hs[k] > maxH) maxH = hs[k];
  }
  // skirts hang below the four edges
  const drop = Math.max(0.0005, spacing / 1000 * N * 0.1 + (maxH - minH) * 0.25); // deep enough to close every crack against a coarser neighbour
  const edge = (e, q) => e === 0 ? [q, 0] : e === 1 ? [N, q] : e === 2 ? [N - q, N] : [0, N - q];
  let v = nv;
  for (let e = 0; e < 4; e++) for (let q = 0; q <= N; q++, v++) {
    const [i, j] = edge(e, q), k = (j + 1) * G + i + 1;
    put(v, k, drop); morph[v * 2] = 0;
    info[v * 2] = -lam; // a skirt: the shader keeps its smooth normal (a wall seen through a crack must not look like a dark seam)
    const src = j * W1 + i; nrm[v * 3] = nrm[src * 3]; nrm[v * 3 + 1] = nrm[src * 3 + 1]; nrm[v * 3 + 2] = nrm[src * 3 + 2];
  }
  // corner heights for the main thread's level-of-detail test (km, relative to the centre)
  return { type: 'chunk', id, center: C, minH, maxH, kSplit, pos, nrm, uv, loc, abs, info, morph };
}

let busy = false;
function pump() { // one chunk per task, so new messages are seen between chunks
  if (!ready || busy || !queue.length) return;
  busy = true;
  setTimeout(() => {
    busy = false;
    const m = queue.shift();
    if (m && !m.cancelled) {
      const out = build(m);
      postMessage(out, [out.pos.buffer, out.nrm.buffer, out.uv.buffer, out.loc.buffer, out.abs.buffer, out.info.buffer, out.morph.buffer]);
    }
    pump();
  }, 0);
}

onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'init') {
    try {
      const [dem, aux] = await Promise.all([loadDem(m.dem), loadAux(m.aux)]);
      T = new TerrainFn(m.body, m.R, dem, aux);
      T.exag = m.exag || 1;
      ready = true;
      const copy = m.wantCopy ? dem.data.slice() : null, auxCopy = m.wantCopy ? aux.data.slice() : null;
      postMessage({ type: 'ready', w: dem.w, h: dem.h, lo: dem.lo, step: dem.step, data: copy, aux: auxCopy ? { w: aux.w, h: aux.h, data: auxCopy } : null }, [copy?.buffer, auxCopy?.buffer].filter(Boolean));
      pump();
    } catch (err) { postMessage({ type: 'error', error: String(err) }); }
  } else if (m.type === 'build') { queue.push(m); pump(); }
  else if (m.type === 'exag') { if (T) T.exag = m.exag; }
  else if (m.type === 'cancel') { for (const q of queue) if (q.id === m.id) q.cancelled = true; }
};
