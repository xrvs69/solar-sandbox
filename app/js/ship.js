import * as THREE from 'three';

function rng(seed) { let x = seed; return () => ((x = (x * 16807) % 2147483647) / 2147483647); }
function canvasTex(w, h, draw, srgb = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// thermal-protection tiles: a grid of slightly different tiles with dark gaps (colour + bump)
function tileTex(base, spread, gap, n, seed, bump) {
  return canvasTex(1024, 1024, (g, w, h) => {
    const R = rng(seed), c = w / n;
    g.fillStyle = bump ? '#000' : gap; g.fillRect(0, 0, w, h);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const off = (j % 2) * c * 0.5; // staggered rows
      const v = (R() - 0.5) * spread;
      if (bump) { const l = Math.round(200 + v * 40); g.fillStyle = `rgb(${l},${l},${l})`; }
      else { const [r, gg, b] = base; g.fillStyle = `rgb(${Math.round(r + v)},${Math.round(gg + v)},${Math.round(b + v * 1.1)})`; }
      g.fillRect(i * c + off + 1.5, j * c + 1.5, c - 3, c - 3);
      if (i === 0) g.fillRect(off - c + 1.5, j * c + 1.5, c - 3, c - 3);
    }
    if (!bump) { // weathering streaks
      g.globalAlpha = 0.06; g.fillStyle = '#000';
      for (let k = 0; k < 90; k++) g.fillRect(R() * w, R() * h, 2 + R() * 6, 30 + R() * 160);
      g.globalAlpha = 1;
    }
  }, !bump);
}
function panelBump(n, seed) { // panel lines and rivets for metal / blanket surfaces
  return canvasTex(1024, 1024, (g, w, h) => {
    const R = rng(seed);
    g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#3a3a3a'; g.lineWidth = 2.5;
    for (let k = 1; k < n; k++) { const x = k * w / n + (R() - 0.5) * 20; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let k = 1; k < n; k++) { const y = k * h / n; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.fillStyle = '#7a7a7a';
    for (let k = 0; k < 900; k++) { const x = Math.round(R() * n) * w / n + 6, y = R() * h; g.fillRect(x, y, 2, 2); }
  }, false);
}
function nozzleTex() { // niobium nozzle: dark bronze at the throat to straw-blue heat tint at the lip, with cooling tubes
  return canvasTex(512, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#3b2f27'); gr.addColorStop(0.35, '#6e5a44'); gr.addColorStop(0.7, '#8d7b62'); gr.addColorStop(0.92, '#5b6680'); gr.addColorStop(1, '#2f3340');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.globalAlpha = 0.35; g.strokeStyle = '#1d1712'; g.lineWidth = 1;
    for (let x = 0; x < w; x += 4) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    g.globalAlpha = 1;
  });
}
function decalTex(text, sub) {
  return canvasTex(1024, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(28,32,40,0.92)'; g.font = '600 120px "Segoe UI", Arial, sans-serif'; g.textBaseline = 'middle';
    g.fillText(text, 20, h * 0.45);
    if (sub) { g.font = '500 46px "Segoe UI", Arial, sans-serif'; g.fillStyle = 'rgba(28,32,40,0.75)'; g.fillText(sub, 26, h * 0.86); }
  });
}
function flameTex() { // exhaust plume: bright core, shock diamonds, fading tail
  return canvasTex(128, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.08, 'rgba(190,215,255,0.95)'); gr.addColorStop(0.5, 'rgba(110,150,255,0.45)'); gr.addColorStop(1, 'rgba(60,80,200,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let k = 0; k < 5; k++) { const y = 40 + k * 70, r = g.createRadialGradient(w / 2, y, 0, w / 2, y, 30 - k * 3); r.addColorStop(0, `rgba(255,240,230,${0.6 - k * 0.1})`); r.addColorStop(1, 'rgba(255,240,230,0)'); g.fillStyle = r; g.fillRect(0, y - 40, w, 80); }
    const s = g.createLinearGradient(0, 0, w, 0); s.addColorStop(0, 'rgba(0,0,0,1)'); s.addColorStop(0.3, 'rgba(0,0,0,0)'); s.addColorStop(0.7, 'rgba(0,0,0,0)'); s.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = s; g.fillRect(0, 0, w, h);
  });
}

export function shipEnvironment(renderer) {
  // a soft studio-like space environment: faint blue rim from above, warm key from the Sun side, black below
  const pm = new THREE.PMREMGenerator(renderer);
  const sc = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying vec3 vP; void main(){ float u = vP.y * 0.5 + 0.5; vec3 c = mix(vec3(0.015,0.016,0.02), vec3(0.20,0.24,0.32), pow(u, 2.2)); c += vec3(1.6,1.45,1.25) * pow(max(dot(vP, normalize(vec3(-0.6,0.5,0.6))),0.0), 64.0) * 6.0; gl_FragColor = vec4(c,1.0); }',
  }));
  sc.add(sky);
  const env = pm.fromScene(sc, 0.02).texture;
  pm.dispose();
  return env;
}

// ---------------------------------------------------------------- geometry helpers
const lerpTab = (tab, z, k) => { // piecewise-linear lookup: tab rows [z, ...values]
  if (z <= tab[0][0]) return tab[0][k];
  for (let i = 1; i < tab.length; i++) if (z <= tab[i][0]) { const a = tab[i - 1], b = tab[i], t = (z - a[0]) / (b[0] - a[0]); const s = t * t * (3 - 2 * t) * 0.35 + t * 0.65; return a[k] + (b[k] - a[k]) * s; }
  return tab[tab.length - 1][k];
};
// indexed mesh from a grid of rings; classify(quad centroid) -> material index
function gridGeometry(rings, closed, classify, nMat, flip = false) {
  const nr = rings.length, nk = rings[0].length;
  const pos = new Float32Array(nr * nk * 3), uv = new Float32Array(nr * nk * 2);
  for (let i = 0; i < nr; i++) {
    let arc = 0;
    for (let k = 0; k < nk; k++) {
      const p = rings[i][k], o = (i * nk + k);
      pos[o * 3] = p[0]; pos[o * 3 + 1] = p[1]; pos[o * 3 + 2] = p[2];
      if (k) { const q = rings[i][k - 1]; arc += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }
      uv[o * 2] = arc / 4; uv[o * 2 + 1] = p[3] / 4;
    }
  }
  const lists = Array.from({ length: nMat }, () => []);
  const kk = closed ? nk : nk - 1;
  for (let i = 0; i < nr - 1; i++) for (let k = 0; k < kk; k++) {
    const k2 = (k + 1) % nk, a = i * nk + k, b = i * nk + k2, c = (i + 1) * nk + k, d = (i + 1) * nk + k2;
    const cx = (pos[a * 3] + pos[d * 3]) / 2, cy = (pos[a * 3 + 1] + pos[d * 3 + 1]) / 2, cz = (pos[a * 3 + 2] + pos[d * 3 + 2]) / 2;
    if (flip) lists[classify(cx, cy, cz, i, k)].push(a, b, c, b, d, c); else lists[classify(cx, cy, cz, i, k)].push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const all = []; let st = 0;
  lists.forEach((l, m) => { all.push(...l); g.addGroup(st, l.length, m); st += l.length; });
  g.setIndex(all); g.computeVertexNormals();
  return g;
}
// a thin strip a few millimetres above a surface: seams, hinge lines, door edges
function ribbon(points, side, w, mat, lift) {
  const pos = [], idx = [];
  points.forEach((p, i) => {
    const l = lift(p);
    pos.push(p.x - side.x * w / 2 + l.x, p.y - side.y * w / 2 + l.y, p.z - side.z * w / 2 + l.z, p.x + side.x * w / 2 + l.x, p.y + side.y * w / 2 + l.y, p.z + side.z * w / 2 + l.z);
    if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}
// symmetric airfoil half thickness (NACA 4-digit), u = 0 leading edge .. 1 trailing edge, for thickness 1
const naca = (u) => 5 * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1015 * u ** 4);
// lifting surface (wing, fin): span stations s 0..1, each an airfoil loop upper TE -> LE -> lower TE
// station(s) -> { le, te (chord coordinate), a (span coordinate), T (thickness) }; place(a, c, t) -> [x, y, z]
function liftingSurface(N, M, station, place, upperK = 1.12, lowerK = 0.88, flip = false) {
  const rings = [], us = [];
  for (let j = 0; j <= M; j++) us.push((1 - Math.cos(Math.PI * j / M)) / 2); // cosine spacing: dense at the edges
  const loopU = [...us.slice().reverse().map((u) => [u, 1]), ...us.slice(1).map((u) => [u, -1])];
  for (let i = 0; i <= N; i++) {
    const st = station(i / N), ring = [];
    for (const [u, sgn] of loopU) {
      const c = st.le + (st.te - st.le) * u, t = sgn * naca(u) * st.T * (sgn > 0 ? upperK : lowerK);
      const p = place(st.a, c, t); p.push(st.a); ring.push(p);
    }
    rings.push(ring);
  }
  // material: 0 upper, 1 lower, 2 leading edge (RCC)
  const K = loopU.length;
  const g = gridGeometry(rings, true, (cx, cy, cz, i, k) => { const [u, sgn] = loopU[k]; return u < 0.035 && loopU[(k + 1) % K][0] < 0.035 ? 2 : sgn > 0 ? 0 : 1; }, 3, flip);
  // tip cap
  const tip = rings[N], cap = new THREE.BufferGeometry(), cpos = [], cidx = [];
  const cxm = tip.reduce((s, p) => s + p[0], 0) / K, cym = tip.reduce((s, p) => s + p[1], 0) / K, czm = tip.reduce((s, p) => s + p[2], 0) / K;
  cpos.push(cxm, cym, czm); for (const p of tip) cpos.push(p[0], p[1], p[2]);
  for (let k = 0; k < K; k++) cidx.push(0, 1 + k, 1 + (k + 1) % K);
  cap.setAttribute('position', new THREE.Float32BufferAttribute(cpos, 3)); cap.setIndex(cidx); cap.computeVertexNormals();
  return { geo: g, cap, rings, loopU };
}
function glowTex(r, g2, b) {
  return canvasTex(64, 64, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, `rgba(${r},${g2},${b},0.9)`); gr.addColorStop(0.5, `rgba(${r},${g2},${b},0.18)`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
}
function plumeTex() { // vacuum plume along v (0 = nozzle exit): bright core fading out, faint streaks around
  return canvasTex(256, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(255,250,245,1)'); gr.addColorStop(0.05, 'rgba(200,215,255,0.8)'); gr.addColorStop(0.3, 'rgba(120,150,255,0.32)'); gr.addColorStop(0.7, 'rgba(70,90,220,0.08)'); gr.addColorStop(1, 'rgba(40,50,160,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const R = rng(77); g.globalCompositeOperation = 'destination-out';
    for (let k = 0; k < 60; k++) { g.globalAlpha = 0.15 + R() * 0.25; g.fillStyle = '#000'; g.fillRect(R() * w, 0, 1 + R() * 3, h); }
    g.globalAlpha = 1;
  });
}

// ---------------------------------------------------------------- the ship
// Orbiter-class spaceplane, about 37 m long, modelled in metres after the real vehicle's proportions:
// a lofted fuselage (rounded top, square sides, flat belly, sharp chines), double-delta wings with a real airfoil
// and dihedral, swept fin with the rudder / speed-brake split, OMS pods, three gimballed main engines with hatbands
// and steerhorn ducts, body flap, black window surround, side hatch, vent doors, payload-bay door seams, landing gear
// door outlines, 38 reaction-control jets that fire for every turn and translation, and navigation lights.
export function buildSpaceship() {
  const T = {
    white: tileTex([226, 224, 216], 10, '#b4b1aa', 12, 3),
    whiteB: tileTex(null, 1, null, 12, 3, true),
    blanket: tileTex([214, 213, 206], 7, '#c3c1b8', 5, 11),
    blanketB: tileTex(null, 1, null, 5, 11, true),
    black: tileTex([30, 31, 34], 10, '#0c0c0d', 26, 5),
    blackB: tileTex(null, 1, null, 26, 5, true),
    panel: panelBump(8, 9),
  };
  const M = {
    white: new THREE.MeshStandardMaterial({ map: T.white, bumpMap: T.whiteB, bumpScale: 0.35, roughness: 0.72, metalness: 0.0 }),
    blanket: new THREE.MeshStandardMaterial({ map: T.blanket, bumpMap: T.blanketB, bumpScale: 0.5, roughness: 0.85, metalness: 0.0 }),
    black: new THREE.MeshStandardMaterial({ map: T.black, bumpMap: T.blackB, bumpScale: 0.8, roughness: 0.85, metalness: 0.0 }),
    rcc: new THREE.MeshStandardMaterial({ color: 0x45484e, roughness: 0.62, metalness: 0.12 }),
    rccCap: new THREE.MeshStandardMaterial({ color: 0x45484e, roughness: 0.62, metalness: 0.12, side: THREE.DoubleSide }),
    metal: new THREE.MeshStandardMaterial({ color: 0xb7bcc4, roughness: 0.32, metalness: 0.9, bumpMap: T.panel, bumpScale: 0.25 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.45, metalness: 0.8 }),
    nozzle: new THREE.MeshStandardMaterial({ map: nozzleTex(), roughness: 0.38, metalness: 0.85, side: THREE.DoubleSide }),
    nozzleIn: new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 0.6, metalness: 0.6, emissive: 0xff8a40, emissiveIntensity: 0, side: THREE.BackSide }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0b1018, roughness: 0.04, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.03, reflectivity: 0.9, polygonOffset: true, polygonOffsetFactor: -4 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.5, metalness: 0.4 }),
    seam: new THREE.MeshStandardMaterial({ color: 0x2c2d30, roughness: 0.9, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -2 }),
    seamDark: new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.9, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -2 }),
    boot: new THREE.MeshStandardMaterial({ color: 0xd9d4c6, roughness: 0.95, metalness: 0.0 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.35, metalness: 1.0 }),
  };
  T.white.repeat.set(1, 1); T.whiteB.repeat.set(1, 1); T.black.repeat.set(1.5, 1.5); T.blackB.repeat.set(1.5, 1.5);
  const g = new THREE.Group(); // x = right wing, y = up, z = tail (nose points to -z); metres
  const add = (geo, mat, x = 0, y = 0, z = 0, parent = g) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };

  // ---- fuselage: lofted superellipse sections. z, half width, top, bottom, top squareness, bottom squareness
  const FUS = [
    [-18.75, 0.02, -0.3, -0.42, 2.0, 2.0],
    [-18.5, 0.5, -0.02, -0.82, 2.0, 2.2],
    [-17.9, 0.98, 0.32, -1.22, 2.1, 2.5],
    [-16.8, 1.5, 0.82, -1.68, 2.2, 3.0],
    [-15.3, 1.98, 1.45, -2.02, 2.3, 3.6],
    [-13.6, 2.32, 2.55, -2.22, 2.3, 4.2],
    [-12.2, 2.5, 3.22, -2.32, 2.4, 4.6],
    [-10.6, 2.6, 3.32, -2.38, 2.6, 5.0],
    [-9.2, 2.64, 3.08, -2.4, 3.2, 5.2],
    [-8.4, 2.65, 3.0, -2.4, 3.6, 5.2],
    [9.0, 2.65, 3.0, -2.4, 3.6, 5.2],
    [12.0, 2.65, 3.0, -2.36, 3.6, 5.0],
    [14.4, 2.6, 2.92, -2.26, 3.4, 4.6],
    [15.4, 2.52, 2.82, -2.12, 3.2, 4.2],
  ];
  const sec = (z) => { const hw = lerpTab(FUS, z, 1), yt = lerpTab(FUS, z, 2), yb = lerpTab(FUS, z, 3); return { hw, yt, yb, nu: lerpTab(FUS, z, 4), nl: lerpTab(FUS, z, 5), yc: yb + (yt - yb) * 0.34 }; };
  const fusPt = (th, z) => {
    const S = sec(z), c = Math.cos(th), s = Math.sin(th), n = s >= 0 ? S.nu : S.nl;
    const x = S.hw * Math.sign(c) * Math.abs(c) ** (2 / n);
    const y = s >= 0 ? S.yc + (S.yt - S.yc) * Math.abs(s) ** (2 / n) : S.yc - (S.yc - S.yb) * Math.abs(s) ** (2 / n);
    return [x, y, z];
  };
  const fusNormal = (th, z) => {
    const p = new THREE.Vector3(...fusPt(th, z)), a = new THREE.Vector3(...fusPt(th + 0.01, z)), b = new THREE.Vector3(...fusPt(th, z + 0.02));
    return a.sub(p).cross(b.sub(p)).normalize();
  };
  const SEG = 112, zs = [];
  for (let z = -18.75; z < -12; z += 0.18) zs.push(z);
  for (let z = -12; z < 15.4; z += 0.6) zs.push(z);
  zs.push(15.4);
  const rings = zs.map((z) => { const r = []; for (let k = 0; k < SEG; k++) { const p = fusPt(-Math.PI / 2 + k / SEG * Math.PI * 2, z); p.push(z); r.push(p); } return r; });
  // materials: 0 black tiles (belly, lower sides, window surround), 1 white tiles, 2 RCC nose cap, 3 white blankets (payload bay doors)
  const fusGeo = gridGeometry(rings, true, (cx, cy, cz) => {
    const S = sec(cz);
    if (cz < -18.05) return 2;
    if (cy < S.yc + 0.12) return 0;
    if (cz > -16.0 && cz < -11.4 && cy > S.yc + 0.55) return 0; // black window surround
    if (cz > -8.4 && cz < 9.0 && cy > S.yt - 0.75) return 3;   // payload bay doors
    return 1;
  }, 4, true);
  add(fusGeo, [M.black, M.white, M.rcc, M.blanket]);
  { // aft bulkhead around the engines
    const ring = rings[rings.length - 1], sh = new THREE.Shape();
    ring.forEach((p, i) => (i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1])));
    for (const [x, y] of [[0, 1.25], [-1.32, -0.55], [1.32, -0.55]]) { const h = new THREE.Path(); h.absarc(x, y, 0.72, 0, Math.PI * 2, true); sh.holes.push(h); }
    add(new THREE.ShapeGeometry(sh, 24), M.black, 0, 0, 15.4);
  }
  // ---- windows: six forward panes, two overhead, two side windows each side; black frames
  const pane = (th, z, w, h, roll = 0) => {
    const p = fusPt(th, z), n = fusNormal(th, z);
    const fr = add(new THREE.PlaneGeometry(w + 0.12, h + 0.12), M.frame, p[0] + n.x * 0.015, p[1] + n.y * 0.015, p[2] + n.z * 0.015);
    fr.lookAt(fr.position.clone().add(n)); fr.rotateZ(roll);
    const gl = add(new THREE.PlaneGeometry(w, h), M.glass, p[0] + n.x * 0.03, p[1] + n.y * 0.03, p[2] + n.z * 0.03);
    gl.quaternion.copy(fr.quaternion);
  };
  for (const [th, rl] of [[1.15, 0.12], [1.39, 0.04], [Math.PI - 1.39, -0.04], [Math.PI - 1.15, -0.12]]) pane(th, -14.05, 0.72, 0.62, rl);
  for (const s of [-1, 1]) pane(Math.PI / 2 - s * 0.88, -13.6, 0.6, 0.55, -s * 0.25);
  for (const s of [-1, 1]) pane(Math.PI / 2 - s * 0.2, -11.9, 0.5, 0.62);
  for (const s of [-1, 1]) for (const z of [-12.9, -12.2]) pane(s > 0 ? 0.55 : Math.PI - 0.55, z, 0.55, 0.42);
  { // side hatch (left), round with a small window
    const th = Math.PI + 0.06, z = -10.2, p = fusPt(th, z), n = fusNormal(th, z);
    const ring = add(new THREE.TorusGeometry(0.5, 0.035, 8, 40), M.seamDark, p[0] + n.x * 0.01, p[1] + n.y * 0.01, p[2]);
    ring.lookAt(ring.position.clone().add(n));
    const w = add(new THREE.CircleGeometry(0.12, 20), M.glass, p[0] + n.x * 0.02, p[1] + n.y * 0.02 + 0.1, p[2]); w.quaternion.copy(ring.quaternion);
  }
  // ---- payload bay doors: centre seam, hinge lines, segment joints, and the forward / aft bulkhead seams
  const lift = (p) => { const th = Math.atan2(p.y - sec(p.z).yc, p.x); return fusNormal(th, p.z).multiplyScalar(0.012); };
  const topPt = (x, z) => { const S = sec(z), n = S.nu, t = Math.max(0, 1 - Math.abs(x / S.hw) ** n); return new THREE.Vector3(x, S.yc + (S.yt - S.yc) * t ** (1 / n), z); };
  const along = (x, z0, z1, n = 40) => Array.from({ length: n + 1 }, (_, i) => topPt(x, z0 + (z1 - z0) * i / n));
  const across = (z, x0, x1, n = 24) => Array.from({ length: n + 1 }, (_, i) => topPt(x0 + (x1 - x0) * i / n, z));
  g.add(ribbon(along(0, -8.4, 9.0), new THREE.Vector3(1, 0, 0), 0.05, M.seamDark, lift));
  for (const s of [-1, 1]) g.add(ribbon(along(s * 2.38, -8.4, 9.0), new THREE.Vector3(1, 0, 0), 0.04, M.seam, lift));
  for (const z of [-8.4, -3.85, 0.7, 5.0, 9.0]) g.add(ribbon(across(z, -2.38, 2.38), new THREE.Vector3(0, 0, 1), z === -8.4 || z === 9.0 ? 0.06 : 0.03, M.seam, lift));
  // ---- vent doors (a row along each side), star tracker doors, forward RCS module outline
  for (const s of [-1, 1]) {
    for (const z of [-15.3, -9.8, -6.5, -1.5, 3.5, 7.2, 11.2, 13.4]) {
      const th = s > 0 ? 0.18 : Math.PI - 0.18, p = fusPt(th, z), n = fusNormal(th, z);
      const d = add(new THREE.PlaneGeometry(0.32, 0.28), M.seamDark, p[0] + n.x * 0.012, p[1] + n.y * 0.012, p[2] + n.z * 0.012); d.lookAt(d.position.clone().add(n));
    }
  }
  for (const s of [-1, 1]) g.add(ribbon(Array.from({ length: 25 }, (_, i) => { const th = -Math.PI / 2 + (s > 0 ? 1 : -1) * (Math.PI / 2 + 1.0) * i / 24 + (s > 0 ? 0 : 0); return new THREE.Vector3(...fusPt(th, -16.0)); }), new THREE.Vector3(0, 0, 1), 0.03, M.seamDark, (p) => fusNormal(Math.atan2(p.y - sec(p.z).yc, p.x), p.z).multiplyScalar(0.012)));
  { const p = topPt(0.9, -10.0); add(new THREE.BoxGeometry(0.42, 0.04, 0.55), M.gold, p.x, p.y + 0.02, p.z); }
  // landing gear doors and umbilical doors on the belly (outlines)
  const bellyRect = (x, z, w, l) => {
    const y = sec(z).yb - 0.008, pts = [[x - w / 2, z - l / 2], [x + w / 2, z - l / 2], [x + w / 2, z + l / 2], [x - w / 2, z + l / 2], [x - w / 2, z - l / 2]];
    for (let i = 0; i < 4; i++) { const [a, b] = [pts[i], pts[i + 1]]; const m = add(new THREE.PlaneGeometry(Math.hypot(b[0] - a[0], b[1] - a[1]) + 0.04, 0.04), M.seam, (a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2); m.rotation.set(Math.PI / 2, 0, -Math.atan2(b[1] - a[1], b[0] - a[0])); }
  };
  bellyRect(0, -13.6, 0.95, 2.4);
  for (const s of [-1, 1]) bellyRect(s * 1.3, 11.6, 1.05, 1.1);

  // ---- wings: double delta (81 deg glove, 45 deg main), NACA airfoil, 3.5 deg dihedral, low on the fuselage
  const LE = (x) => x < 4.6 ? -9.0 + (x - 2.4) / 2.2 * 10.8 : 1.8 + (x - 4.6) * (7.3 / 7.3);
  const TE = (x) => 13.4 - (x - 2.4) / 9.5 * 1.8;
  const wingY = (x) => -1.32 + (x - 2.4) * Math.tan(3.5 * Math.PI / 180);
  const wst = (s) => { const x = 2.4 + s * 9.5, le = LE(x), te = TE(x); return { a: x, le, te, T: Math.min(0.11 * (te - le), 1.6) }; };
  const wing = liftingSurface(28, 36, wst, (x, z, t) => [x, wingY(x) + t, z]);
  T.black.repeat.set(1.5, 1.5);
  for (const s of [-1, 1]) {
    const w = add(wing.geo, [M.white, M.black, M.rcc]); w.scale.x = s;
    const c = add(wing.cap, M.rccCap); c.scale.x = s;
    // elevon hinge lines (inboard / outboard), top and bottom, and the elevon split
    const hinge = (x0, x1, sgn) => Array.from({ length: 13 }, (_, i) => { const x = x0 + (x1 - x0) * i / 12, st = wst((x - 2.4) / 9.5), u = 1 - 2.3 / (st.te - st.le); return new THREE.Vector3(s * x, wingY(x) + sgn * naca(u) * st.T * (sgn > 0 ? 1.12 : 0.88), st.le + (st.te - st.le) * u); });
    for (const sgn of [1, -1]) {
      g.add(ribbon(hinge(3.0, 11.6, sgn), new THREE.Vector3(0, 0, 1), 0.06, M.seamDark, () => new THREE.Vector3(0, sgn * 0.012, 0)));
      for (const xs of [7.3, 11.6]) { const st = wst((xs - 2.4) / 9.5), u0 = 1 - 2.3 / (st.te - st.le); g.add(ribbon(Array.from({ length: 7 }, (_, i) => { const u = u0 + (1 - u0) * i / 6; return new THREE.Vector3(s * xs, wingY(xs) + sgn * naca(u) * st.T * (sgn > 0 ? 1.12 : 0.88), st.le + (st.te - st.le) * u); }), new THREE.Vector3(1, 0, 0), 0.05, M.seamDark, () => new THREE.Vector3(0, sgn * 0.012, 0))); }
    }
    // main landing gear doors under the wing
    const gy = wingY(4.9) - naca(0.45) * wst(0.26).T * 0.88 - 0.01;
    const gd = add(new THREE.PlaneGeometry(1.4, 4.2), new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }), s * 4.9, gy, 5.2); gd.rotation.x = Math.PI / 2;
  }

  // ---- vertical fin with rudder / speed brake: swept 45 deg, thickness along x
  const fst = (s) => { const y = 2.95 + s * 8.3; return { a: y, le: 6.6 + s * 8.3, te: 16.2 + s * 2.0, T: (0.95 - s * 0.55) }; };
  const fin = liftingSurface(20, 30, fst, (y, z, t) => [t, y, z], 1, 1, true);
  add(fin.geo, [M.white, M.white, M.rcc]); add(fin.cap, M.rccCap);
  for (const sx of [-1, 1]) { // hinge line + four panel joints each side
    const finPt = (s, u) => { const st = fst(s); return new THREE.Vector3(sx * naca(u) * st.T, st.a, st.le + (st.te - st.le) * u); };
    const hingeU = (s) => 1 - 0.36 * (1 + s * 0.15);
    g.add(ribbon(Array.from({ length: 13 }, (_, i) => finPt(0.08 + 0.88 * i / 12, hingeU(0.08 + 0.88 * i / 12))), new THREE.Vector3(0, 0, 1), 0.05, M.seamDark, () => new THREE.Vector3(sx * 0.012, 0, 0)));
    for (const s of [0.08, 0.3, 0.52, 0.74, 0.96]) g.add(ribbon(Array.from({ length: 7 }, (_, i) => finPt(s, hingeU(s) + (1 - hingeU(s)) * i / 6)), new THREE.Vector3(0, 1, 0), 0.035, M.seamDark, () => new THREE.Vector3(sx * 0.012, 0, 0)));
  }
  add(new THREE.BoxGeometry(0.06, 7.6, 0.04), M.seamDark, 0, 7.3, 17.25).rotation.x = -0.235; // speed brake split at the trailing edge

  // ---- OMS pods with their engines and aft RCS thruster faces
  const podPts = [[0.02, 9.4], [0.45, 9.9], [0.78, 10.7], [0.98, 11.8], [1.05, 13.2], [1.05, 15.3], [0.96, 16.1], [0.7, 16.35], [0.02, 16.4]];
  const podGeo = new THREE.LatheGeometry(podPts.map(([r, z]) => new THREE.Vector2(r, z)), 40); podGeo.rotateX(Math.PI / 2); podGeo.scale(1, 0.82, 1);
  const bellPts = []; for (let k = 0; k <= 16; k++) { const t = k / 16; bellPts.push(new THREE.Vector2(0.34 + 0.86 * Math.pow(t, 0.62), t * 3.1)); }
  const smallBell = new THREE.LatheGeometry(bellPts.map((v) => new THREE.Vector2(v.x * 0.36, v.y * 0.42)), 28); smallBell.rotateX(Math.PI / 2);
  const omsBells = [];
  for (const s of [-1, 1]) {
    const pod = add(podGeo, M.white, s * 2.22, 2.62, 0); pod.material = M.white;
    const ob = add(smallBell, M.nozzle, s * 2.22, 2.85, 16.35); ob.rotation.set(-0.12, s * 0.12, 0); omsBells.push(ob);
    for (const [dy, dz] of [[0.35, 14.9], [0.05, 14.9], [-0.25, 14.9], [0.35, 15.5], [0.05, 15.5]]) { const p = add(new THREE.CylinderGeometry(0.09, 0.12, 0.12, 12), M.seamDark, s * (2.22 + 1.04), 2.62 + dy, dz); p.rotation.z = Math.PI / 2; }
    for (const dz of [14.7, 15.3]) add(new THREE.CylinderGeometry(0.09, 0.12, 0.1, 12), M.seamDark, s * 2.22, 2.62 + 0.86, dz);
  }
  // ---- body flap
  const bf = new THREE.Shape(); bf.moveTo(-3.0, 0); bf.lineTo(3.0, 0); bf.lineTo(2.85, 2.1); bf.lineTo(-2.85, 2.1); bf.closePath();
  const flapGeo = new THREE.ExtrudeGeometry(bf, { depth: 0.42, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 2 });
  flapGeo.rotateX(Math.PI / 2);
  const flap = add(flapGeo, [M.black, M.black], 0, -1.72, 15.2); flap.rotation.x = 0.06;
  add(new THREE.PlaneGeometry(5.6, 2.0), M.white, 0, -1.29, 16.25).rotation.x = -Math.PI / 2 + 0.06;
  // ---- main engines: gimballed bells with hatbands, steerhorn duct and the thermal curtain
  const bellGeo = new THREE.LatheGeometry(bellPts, 48); bellGeo.rotateX(Math.PI / 2);
  const engines = [[0, 1.25], [-1.32, -0.55], [1.32, -0.55]];
  const flames = [];
  const pTex = plumeTex();
  const plumeGeo = new THREE.CylinderGeometry(1.1, 6.0, 26, 32, 1, true); plumeGeo.rotateX(-Math.PI / 2); plumeGeo.translate(0, 0, 13);
  const coreGeo = new THREE.CylinderGeometry(0.75, 2.2, 12, 24, 1, true); coreGeo.rotateX(-Math.PI / 2); coreGeo.translate(0, 0, 6);
  for (const [x, y] of engines) {
    add(new THREE.TorusGeometry(0.62, 0.16, 10, 32), M.boot, x, y, 15.5);
    const gim = new THREE.Group(); gim.position.set(x, y, 15.55); g.add(gim);
    add(new THREE.CylinderGeometry(0.42, 0.5, 0.75, 24), M.darkMetal, 0, 0, 0.3, gim).rotation.x = Math.PI / 2;
    const bell = add(bellGeo, M.nozzle, 0, 0, 0.62, gim);
    const inner = add(bellGeo, M.nozzleIn.clone(), 0, 0, 0.62, gim); inner.scale.setScalar(0.985);
    for (const t of [0.12, 0.3, 0.5, 0.72]) { const r = 0.34 + 0.86 * Math.pow(t, 0.62); add(new THREE.TorusGeometry(r + 0.025, 0.035, 6, 40), M.darkMetal, 0, 0, 0.62 + t * 3.1, gim); }
    add(new THREE.TorusGeometry(1.2, 0.05, 8, 48), M.darkMetal, 0, 0, 3.72, gim);
    // steerhorn: the coolant duct running down the outside of the bell
    const sh = []; for (let k = 0; k <= 12; k++) { const t = 0.08 + 0.8 * k / 12, r = 0.34 + 0.86 * Math.pow(t, 0.62) + 0.09; sh.push(new THREE.Vector3(r * Math.cos(2.2), r * Math.sin(2.2), 0.62 + t * 3.1)); }
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sh), 20, 0.06, 8), M.metal, 0, 0, 0, gim);
    const fm = new THREE.MeshBasicMaterial({ map: pTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, opacity: 0 });
    const cm = fm.clone();
    const pl = new THREE.Group(); pl.position.z = 3.72; gim.add(pl);
    pl.add(new THREE.Mesh(plumeGeo, fm), new THREE.Mesh(coreGeo, cm));
    flames.push({ plume: pl, mat: fm, core: cm, inner: inner.material, gim, x });
  }
  // ---- reaction-control jets: position + exhaust direction; each fires when its push helps the commanded turn or move
  const jTex = glowTex(200, 215, 255);
  const jetGeo = new THREE.ConeGeometry(0.28, 2.2, 12, 1, true); jetGeo.translate(0, -1.1, 0); jetGeo.rotateX(Math.PI); // tip at the port, opening along +y
  const jetMat = new THREE.MeshBasicMaterial({ map: plumeTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const jets = [], COM = new THREE.Vector3(0, 0.3, 3.0);
  const jet = (x, y, z, dx, dy, dz) => {
    const d = new THREE.Vector3(dx, dy, dz).normalize(), p = new THREE.Vector3(x, y, z);
    const port = add(new THREE.CylinderGeometry(0.075, 0.1, 0.1, 10), M.seamDark, x, y, z); port.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    const m = new THREE.Mesh(jetGeo, jetMat.clone()); m.position.copy(p); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d); m.visible = false; g.add(m);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: jTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); sp.position.copy(p).addScaledVector(d, 0.2); sp.scale.setScalar(0.9); sp.visible = false; g.add(sp);
    const F = d.clone().negate(), tq = p.clone().sub(COM).cross(F).normalize();
    jets.push({ m, sp, F, tq, lv: 0, ph: Math.random() * 10 });
  };
  for (const s of [-1, 1]) {
    // forward module around the nose
    for (const dz of [0, 0.3]) { const P = fusPt(Math.PI / 2 - s * 0.35, -16.6 + dz); jet(P[0], P[1], P[2], 0, 1, 0.15); }
    for (const dz of [0, 0.3]) { const P = fusPt(-Math.PI / 2 + s * 0.35, -16.4 + dz); jet(P[0], P[1], P[2], 0, -1, 0); }
    for (const dy of [0.15, -0.2]) { const P = fusPt(s > 0 ? 0.0 : Math.PI, -16.5); jet(P[0], P[1] + dy, P[2], s, 0, 0); }
    { const P = fusPt(-Math.PI / 2 + s * 0.9, -17.6); jet(P[0], P[1], P[2], s * 0.15, 0, -1); }
    // aft, on the OMS pods
    for (const dz of [14.9, 15.5]) jet(s * 2.22, 2.62 + 0.86, dz, 0, 1, 0);
    for (const dz of [14.9, 15.5]) jet(s * 2.6, 1.95, dz, 0, -1, 0);
    for (const dy of [0.35, 0.05, -0.25]) jet(s * 3.27, 2.62 + dy, 15.2, s, 0, 0);
    jet(s * 2.7, 2.4, 16.3, 0, 0, 1);
  }
  // ---- navigation lights: red port wingtip, green starboard, white tail and flashing strobes
  const navs = [];
  const nav = (x, y, z, col, strobe) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(...col), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); sp.position.set(x, y, z); sp.scale.setScalar(strobe ? 1.6 : 0.9); g.add(sp); navs.push({ sp, strobe }); add(new THREE.SphereGeometry(0.06, 8, 6), M.glass, x, y, z); };
  const tipY = wingY(11.9);
  nav(-11.95, tipY, 10.5, [255, 40, 30], 0); nav(11.95, tipY, 10.5, [40, 255, 90], 0);
  nav(0, 11.3, 15.6, [255, 255, 255], 0); nav(0, sec(0).yb - 0.05, 0, [255, 255, 255], 1); nav(0, 11.15, 14.9, [255, 255, 255], 2);

  // markings
  for (const s of [-1, 1]) {
    const d = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.6), new THREE.MeshStandardMaterial({ map: decalTex('SOLAR SANDBOX', 'SS-01  ·  ORBITER'), transparent: true, roughness: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    d.position.set(s * 2.67, 1.0, -3.5); d.rotation.y = s * Math.PI / 2;
    g.add(d);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  const _v = new THREE.Vector3();
  return {
    group: g,
    length: 37,
    jets, flames,
    // c.burn 0..~1.8 main engines; c.tq torque and c.force push commanded in body axes (-1..1); t seconds; dt frame time
    update(c, t, dt = 1 / 60) {
      const burn = Math.max(0, c.burn || 0);
      for (const f of flames) {
        const fl = 1 + Math.sin(t * 61 + f.x * 7) * 0.05 + Math.sin(t * 37) * 0.04;
        f.mat.opacity = Math.min(0.55, burn * 0.45) * fl; f.core.opacity = Math.min(1, burn * 0.9) * fl;
        f.plume.scale.set(0.8 + burn * 0.2, 0.8 + burn * 0.2, Math.max(0.05, burn * 0.9 * fl));
        f.plume.visible = burn > 0.01;
        f.inner.emissiveIntensity = burn * 2.4;
        // thrust vector control: the bells gimbal a few degrees with the turn commands
        const tq = c.tq || _v.set(0, 0, 0);
        f.gim.rotation.x += ((burn > 0.05 ? -tq.x * 0.09 : 0) - f.gim.rotation.x) * Math.min(1, dt * 6);
        f.gim.rotation.y += ((burn > 0.05 ? -tq.y * 0.09 + (f.x ? Math.sign(f.x) * tq.z * 0.06 : 0) : 0) - f.gim.rotation.y) * Math.min(1, dt * 6);
      }
      // RCS: forward push is the main engines' job, the jets do braking, sideways / vertical moves and every rotation
      const F = _v.copy(c.force || _v.set(0, 0, 0)); if (F.z < 0) F.z = 0;
      for (const j of jets) {
        const want = Math.min(1, Math.max(0, (c.tq ? c.tq.dot(j.tq) : 0) * 2.2) + Math.max(0, F.dot(j.F) * 2.5));
        j.lv += ((want > 0.06 ? want : 0) - j.lv) * Math.min(1, dt * (want > j.lv ? 30 : 12));
        const on = j.lv > 0.03;
        j.m.visible = j.sp.visible = on;
        if (on) {
          const fl = 0.75 + 0.25 * Math.sin(t * 90 + j.ph * 7) * Math.sin(t * 53 + j.ph);
          j.m.material.opacity = Math.min(1, j.lv) * 0.85 * fl; j.m.scale.set(1, 0.5 + j.lv * 0.7, 1);
          j.sp.material.opacity = Math.min(1, j.lv) * fl;
        }
      }
      for (const n of navs) {
        if (!n.strobe) { n.sp.material.opacity = 0.9; continue; }
        const ph = (t + (n.strobe === 2 ? 0.35 : 0)) % 1.2;
        n.sp.material.opacity = ph < 0.06 ? 1 : 0; n.sp.visible = ph < 0.06;
      }
    },
  };
}
