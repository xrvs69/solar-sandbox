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
