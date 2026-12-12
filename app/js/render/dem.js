// Elevation files (.dem) written by tools/planet-data/build.py: real mission altimetry (MOLA, LOLA, MESSENGER,
// Magellan) at 1 m vertical steps, packed losslessly with the LOCO-I (MED) predictor and zlib.
// Header: 'SSDEM1\0\0', u32 width, u32 height, f32 lo (km), f32 step (km); then the zlib stream of the
// zigzagged prediction residuals, all low bytes first, then all high bytes.
// Works on the main thread and in workers. Returns { w, h, lo, step, hi, data: Uint16Array } (row 0 = north,
// column 0 = longitude -180, east-positive); height in km = lo + data * step.
export async function loadDem(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('DEM ' + url + ': HTTP ' + res.status);
  const buf = await res.arrayBuffer();
  const head = new DataView(buf, 0, 24);
  const magic = String.fromCharCode(...new Uint8Array(buf, 0, 6));
  if (magic !== 'SSDEM1') throw new Error('DEM ' + url + ': not a Solar Sandbox elevation file');
  const w = head.getUint32(8, true), h = head.getUint32(12, true), lo = head.getFloat32(16, true), step = head.getFloat32(20, true);
  const ds = new Blob([new Uint8Array(buf, 24)]).stream().pipeThrough(new DecompressionStream('deflate'));
  const raw = new Uint8Array(await new Response(ds).arrayBuffer());
  const n = w * h;
  if (raw.length !== 2 * n) throw new Error('DEM ' + url + ': corrupt');
  const q = new Uint16Array(n);
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 0; x < w; x++) {
      const k = r + x, z = raw[k] | (raw[n + k] << 8), d = z & 1 ? -((z + 1) >> 1) : z >> 1;
      let p;
      if (y === 0) p = x ? q[k - 1] : 0;
      else if (x === 0) p = q[k - w];
      else {
        const a = q[k - 1], b = q[k - w], c = q[k - w - 1], mx = a > b ? a : b, mn = a > b ? b : a;
        p = c >= mx ? mn : c <= mn ? mx : a + b - c;
      }
      q[k] = p + d;
    }
  }
  return { w, h, lo, step, hi: lo + 65535 * step, data: q };
}

// The surface class maps (*_aux.png, 8-bit RGBA, written by build.py). Decoded here rather than through a canvas:
// a canvas premultiplies by alpha, which wipes the other three channels wherever the fourth class is 0.
// Returns { w, h, data: Uint8Array RGBA } with row 0 = north.
export async function loadPngRGBA(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('PNG ' + url + ': HTTP ' + res.status);
  const b = new Uint8Array(await res.arrayBuffer()), dv = new DataView(b.buffer);
  let p = 8, w = 0, h = 0, depth = 0, ctype = 0, inter = 0;
  const idat = [];
  while (p < b.length) {
    const len = dv.getUint32(p), type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
    if (type === 'IHDR') { w = dv.getUint32(p + 8); h = dv.getUint32(p + 12); depth = b[p + 16]; ctype = b[p + 17]; inter = b[p + 20]; }
    else if (type === 'IDAT') idat.push(b.subarray(p + 8, p + 8 + len));
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  if (depth !== 8 || inter !== 0 || (ctype !== 6 && ctype !== 2)) throw new Error('PNG ' + url + ': unsupported format');
  const bpp = ctype === 6 ? 4 : 3, stride = w * bpp;
  const raw = new Uint8Array(await new Response(new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const out = new Uint8Array(w * h * 4), cur = new Uint8Array(stride), prev = new Uint8Array(stride);
  for (let y = 0, q = 0; y < h; y++) {
    const f = raw[q++];
    for (let i = 0; i < stride; i++) {
      const x = raw[q++], a = i >= bpp ? cur[i - bpp] : 0, up = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v;
      if (f === 0) v = x;
      else if (f === 1) v = x + a;
      else if (f === 2) v = x + up;
      else if (f === 3) v = x + ((a + up) >> 1);
      else { const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c); }
      cur[i] = v & 255;
    }
    const o = y * w * 4;
    if (bpp === 4) out.set(cur, o);
    else for (let i = 0; i < w; i++) { out[o + i * 4] = cur[i * 3]; out[o + i * 4 + 1] = cur[i * 3 + 1]; out[o + i * 4 + 2] = cur[i * 3 + 2]; out[o + i * 4 + 3] = 255; }
    prev.set(cur);
  }
  return { w, h, data: out };
}
