// The player's spacecraft: an orbiter-class spaceplane (about 37 m long), modelled in metres.
// White reusable-surface insulation on top, black high-temperature tiles underneath, reinforced
// carbon-carbon leading edges, three main engines with heat-tinted niobium nozzles, two OMS pods,
// reaction-control thruster blocks, a payload bay with radiator doors, windows and panel lines.
// Every surface uses physically based materials lit by the Sun and an environment map.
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

export function buildSpaceship() {
  const T = {
    white: tileTex([226, 224, 216], 10, '#b4b1aa', 12, 3),
    whiteB: tileTex(null, 1, null, 12, 3, true),
    black: tileTex([30, 31, 34], 10, '#0c0c0d', 26, 5),
    blackB: tileTex(null, 1, null, 26, 5, true),
    panel: panelBump(8, 9),
  };
  const M = {
    white: new THREE.MeshStandardMaterial({ map: T.white, bumpMap: T.whiteB, bumpScale: 0.35, roughness: 0.72, metalness: 0.0 }),
    whiteTop: new THREE.MeshStandardMaterial({ map: T.white, bumpMap: T.whiteB, bumpScale: 0.35, roughness: 0.72, metalness: 0.0, side: THREE.DoubleSide }),
    black: new THREE.MeshStandardMaterial({ map: T.black, bumpMap: T.blackB, bumpScale: 0.8, roughness: 0.85, metalness: 0.0 }),
    rcc: new THREE.MeshStandardMaterial({ color: 0x3c3f45, roughness: 0.6, metalness: 0.15 }),
    metal: new THREE.MeshStandardMaterial({ color: 0xb7bcc4, roughness: 0.32, metalness: 0.9, bumpMap: T.panel, bumpScale: 0.25 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.45, metalness: 0.8 }),
    nozzle: new THREE.MeshStandardMaterial({ map: nozzleTex(), roughness: 0.38, metalness: 0.85, side: THREE.DoubleSide }),
    nozzleIn: new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 0.6, metalness: 0.6, emissive: 0xff8a40, emissiveIntensity: 0, side: THREE.BackSide }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0b1018, roughness: 0.04, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.03, reflectivity: 0.9 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.5, metalness: 0.4 }),
    radiator: new THREE.MeshStandardMaterial({ color: 0xe8ecf2, roughness: 0.25, metalness: 0.35, bumpMap: panelBump(14, 21), bumpScale: 0.15 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.35, metalness: 1.0 }),
  };
  T.white.repeat.set(2, 2); T.whiteB.repeat.set(2, 2); T.black.repeat.set(3, 3); T.blackB.repeat.set(3, 3);
  const g = new THREE.Group(); // x = right wing, y = up, z = tail (nose points to -z); metres
  const add = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };

  // ---- fuselage: a lathe profile, flattened; underside tiles black, upper white
  const prof = [[0, -18.6], [0.55, -18.2], [1.25, -17.2], [2.0, -15.4], [2.55, -13.0], [2.85, -10.5], [2.95, -6], [2.95, 6], [2.9, 9.5], [2.7, 12.5], [2.2, 14.4], [1.5, 15.2]];
  const lathe = new THREE.LatheGeometry(prof.map(([r, z]) => new THREE.Vector2(r, z)), 64, 0, Math.PI * 2);
  lathe.rotateX(Math.PI / 2); // axis y -> z; lathe angle 0 now points down (-y)
  const pos = lathe.attributes.position;
  for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); pos.setY(i, y > 0 ? y * 1.02 : y * 0.78); pos.setX(i, pos.getX(i) * 1.12); } // flat belly, wider body
  lathe.computeVertexNormals();
  // two materials: belly (angles within ±62° of straight down) and the rest
  const uvs = lathe.attributes.uv, idx = lathe.index ? lathe.index.array : null;
  lathe.clearGroups();
  if (idx) {
    const belly = [], top = [];
    for (let t = 0; t < idx.length; t += 3) {
      const u = (uvs.getX(idx[t]) + uvs.getX(idx[t + 1]) + uvs.getX(idx[t + 2])) / 3;
      (u < 0.17 || u > 0.83 ? belly : top).push(idx[t], idx[t + 1], idx[t + 2]);
    }
    lathe.setIndex([...belly, ...top]);
    lathe.addGroup(0, belly.length, 0); lathe.addGroup(belly.length, top.length, 1);
  }
  add(lathe, [M.black, M.white]);
  // nose cap (RCC) and the black window surround
  add(new THREE.SphereGeometry(0.62, 24, 16), M.rcc, 0, -0.2, -18.15).scale.set(1.12, 0.85, 1);
  // ---- cockpit windows: six forward panes and two overhead, on a black frame
  const winFrame = add(new THREE.SphereGeometry(2.0, 40, 20, -1.1, 2.2, 0.35, 0.75), M.frame, 0, 0.9, -12.6);
  winFrame.scale.set(1.25, 0.95, 1.5); winFrame.rotation.x = -0.35;
  for (let k = 0; k < 6; k++) {
    const a = -0.85 + k * 0.34;
    const pane = add(new THREE.PlaneGeometry(0.62, 0.42), M.glass, Math.sin(a) * 1.95, 2.1 - Math.abs(a) * 0.35, -14.25 + Math.abs(a) * 0.95);
    pane.lookAt(Math.sin(a) * 6, 3.6, -22); pane.rotateZ(0);
  }
  for (const s of [-1, 1]) { const p = add(new THREE.PlaneGeometry(0.5, 0.6), M.glass, s * 0.45, 2.62, -12.6); p.rotation.x = -Math.PI / 2 + 0.25; }
  // ---- payload bay doors with radiator panels (slightly ajar seam) and hinge lines
  for (const s of [-1, 1]) {
    // radiator panels on the inside of the closed bay doors show only as flush, brighter strips with hinge lines
    const rad = add(new THREE.PlaneGeometry(1.7, 17.0), M.radiator, s * 1.05, 3.02, 1.5);
    rad.rotation.set(-Math.PI / 2, s * 0.16, 0);
    add(new THREE.BoxGeometry(0.05, 0.05, 17.2), M.frame, s * 2.15, 2.78, 1.5); // hinge line
  }
  add(new THREE.BoxGeometry(0.06, 0.04, 18), M.frame, 0, 3.08, 1.5); // door centre seam
  // ---- wings: double-delta planform, black underside + white top + RCC leading edge
  const ws = new THREE.Shape();
  ws.moveTo(2.6, -9.5); ws.lineTo(4.2, -6.2); ws.lineTo(11.9, 9.2); ws.lineTo(12.1, 11.4); ws.lineTo(2.6, 12.6); ws.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(ws, { depth: 0.42, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.1, bevelSegments: 2, curveSegments: 4 });
  wingGeo.rotateX(Math.PI / 2); // shape y -> z, extrusion -> -y
  const wingTop = new THREE.ShapeGeometry(ws); wingTop.rotateX(Math.PI / 2);
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(wingGeo, [M.black, M.rcc]); w.scale.x = s; w.position.set(0, -1.15, 0); g.add(w);
    const wt = new THREE.Mesh(wingTop, M.whiteTop); wt.scale.x = s; wt.position.set(0, -0.61, 0); g.add(wt);
    // elevons
    const el = add(new THREE.BoxGeometry(4.2, 0.28, 1.3), M.black, s * 8.6, -1.0, 12.1); el.rotation.y = s * -0.06;
    const elTop = add(new THREE.PlaneGeometry(4.2, 1.3), M.white, s * 8.6, -0.85, 12.1); elTop.rotation.x = -Math.PI / 2;
  }
  // ---- vertical tail with rudder / speed brake split line
  const fs = new THREE.Shape(); fs.moveTo(0, 0); fs.lineTo(6.6, 0); fs.lineTo(7.5, 7.6); fs.lineTo(5.4, 7.6); fs.closePath();
  const fin = new THREE.Mesh(new THREE.ExtrudeGeometry(fs, { depth: 0.36, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 2 }), [M.white, M.rcc]);
  fin.rotation.y = -Math.PI / 2; fin.position.set(0.18, 2.3, 6.4); g.add(fin);
  add(new THREE.BoxGeometry(0.4, 4.6, 0.05), M.frame, 0, 7.2, 13.4).rotation.x = -0.12;
  // ---- aft: OMS pods, engine heat shield, three main engines and the body flap
  for (const s of [-1, 1]) {
    const pod = add(new THREE.CapsuleGeometry(1.05, 6.5, 8, 24), M.white, s * 2.25, 2.05, 11.8); pod.rotation.x = Math.PI / 2; pod.scale.set(1, 0.85, 1);
    const omsBell = add(new THREE.CylinderGeometry(0.32, 0.62, 1.2, 28, 1, true), M.nozzle, s * 2.25, 2.1, 16.6); omsBell.rotation.x = Math.PI / 2;
    // RCC rcs block faces with thruster ports
    for (let k = 0; k < 3; k++) add(new THREE.CylinderGeometry(0.11, 0.15, 0.2, 12), M.darkMetal, s * 2.95, 2.0 - k * 0.32, 14.2).rotation.z = Math.PI / 2;
  }
  add(new THREE.CylinderGeometry(2.6, 3.0, 0.6, 40), M.black, 0, 0, 15.4).rotation.x = Math.PI / 2; // aft heat shield
  const flap = add(new THREE.BoxGeometry(5.6, 0.45, 2.2), M.black, 0, -1.55, 16.0); flap.rotation.x = 0.08;
  // bell profile (throat -> exit), with the powerhead behind it
  const bellPts = []; for (let k = 0; k <= 16; k++) { const t = k / 16; bellPts.push(new THREE.Vector2(0.34 + 0.86 * Math.pow(t, 0.62), t * 3.1)); }
  const bellGeo = new THREE.LatheGeometry(bellPts, 40); bellGeo.rotateX(Math.PI / 2);
  const engines = [[0, 1.45], [-1.35, -0.55], [1.35, -0.55]];
  const flames = [];
  const fTex = flameTex();
  for (const [x, y] of engines) {
    add(new THREE.CylinderGeometry(0.55, 0.62, 1.1, 24), M.darkMetal, x, y, 15.9).rotation.x = Math.PI / 2;
    const bell = add(bellGeo, M.nozzle, x, y, 16.3);
    const inner = add(bellGeo, M.nozzleIn.clone(), x, y, 16.3); inner.scale.setScalar(0.985);
    add(new THREE.TorusGeometry(1.2, 0.045, 8, 40), M.darkMetal, x, y, 19.4);
    // plume: two crossed additive planes + a glow sprite
    const fm = new THREE.MeshBasicMaterial({ map: fTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, opacity: 0 });
    const pl = new THREE.Group(); pl.position.set(x, y, 19.4);
    for (const r of [0, Math.PI / 2]) { const q = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 14), fm); q.rotation.set(Math.PI / 2, r, 0); q.position.z = 7; pl.add(q); }
    g.add(pl);
    flames.push({ plume: pl, mat: fm, inner: inner.material, bell });
  }
  // ---- small details: forward RCS ports, star trackers, antennas, docking target
  for (const s of [-1, 1]) for (let k = 0; k < 4; k++) add(new THREE.CylinderGeometry(0.07, 0.09, 0.12, 10), M.darkMetal, s * 1.05, 0.5 - k * 0.25, -16.6).rotation.z = Math.PI / 2;
  add(new THREE.BoxGeometry(0.5, 0.25, 0.6), M.gold, 0.9, 2.75, -10.3);
  add(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6), M.metal, -0.8, 3.3, -9.6);
  add(new THREE.CylinderGeometry(0.45, 0.45, 0.06, 24), M.metal, 0, 3.15, -8.4);
  // markings
  for (const s of [-1, 1]) {
    const d = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.6), new THREE.MeshStandardMaterial({ map: decalTex('SOLAR SANDBOX', 'SS-01  ·  ORBITER'), transparent: true, roughness: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    d.position.set(s * 3.33, 0.95, -3.5); d.rotation.y = s * Math.PI / 2;
    g.add(d);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return {
    group: g,
    length: 37,
    // burn 0..~1.8 (throttle, afterburner), t = seconds for flicker
    update(burn, t) {
      for (const f of flames) {
        const b = Math.max(0, burn), fl = 1 + Math.sin(t * 61 + f.bell.position.x * 7) * 0.05 + Math.sin(t * 37) * 0.04;
        f.mat.opacity = Math.min(1, b * 0.9) * fl;
        f.plume.scale.set(0.7 + b * 0.3, 0.7 + b * 0.3, Math.max(0.05, b * 1.1 * fl));
        f.plume.visible = b > 0.01;
        f.inner.emissiveIntensity = b * 2.2;
      }
    },
  };
}
