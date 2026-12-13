// The night sky drawn on the sky sphere (skyScene): constellation stick figures with their names, and the
// planets, moons and small bodies of every system as point lights at their real place and brightness.
// Everything here lives at radius 50 around the sky camera, like the HYG star field (materials.js buildStars).
import * as THREE from 'three';
import { CONSTELLATIONS } from '../sky-constellations.js';
import { starMaterial } from './materials.js';

// ---------------------------------------------------------------- constellations
// Each vertex is a real star (direction from the Sun and distance in pc), so uObs, the observer's offset from
// the Sun in pc, distorts the figures exactly like the star field when you travel. A segment fades out when one
// of its stars is very close (you are inside that star's system and the star is drawn by the simulation).
export function buildConstellations() {
  const pos = [], dist = [];
  for (const c of CONSTELLATIONS) for (const poly of c.lines) for (let k = 0; k + 1 < poly.length; k++) {
    for (const v of [poly[k], poly[k + 1]]) { pos.push(v[0], v[1], v[2]); dist.push(v[3]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('dist', new THREE.Float32BufferAttribute(dist, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uObs: { value: new THREE.Vector3() }, uYr: { value: 0 }, uColor: { value: new THREE.Color(0.32, 0.5, 0.78) }, uOpacity: { value: 0.5 } },
    vertexShader: /* glsl */`
      attribute float dist; attribute vec3 vel; uniform vec3 uObs; uniform float uYr; varying float vA;
      void main() {
        vec3 p = position * dist + vel * uYr - uObs;
        float d = max(length(p), 1e-6);
        vA = smoothstep(0.03, 0.12, d);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p / d * 50.0, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uOpacity; varying float vA;
      void main() { gl_FragColor = vec4(uColor * uOpacity * vA, 1.0); }`,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true,
  });
  const lines = new THREE.LineSegments(g, m);
  lines.frustumCulled = false;
  lines.renderOrder = -1; // under the stars
  // label anchor: the label direction pushed out to the figure's typical star distance
  const labels = CONSTELLATIONS.map((c) => {
    const ds = c.lines.flat().map((v) => v[3]).sort((a, b) => a - b);
    const d = ds[ds.length >> 1];
    const el = document.createElement('div');
    el.className = 'clabel' + (c.rank === 1 ? ' major' : '');
    el.textContent = c.pl;
    el.title = c.la;
    return { c, el, p: new THREE.Vector3(...c.lab).multiplyScalar(d), near: Math.min(...ds) };
  });
  return { lines, labels };
}

const _v = new THREE.Vector3(), _q = new THREE.Vector3();
// place the HTML names: dir from the observer, projected with the sky camera; hidden() lets the caller drop a
// name that sits behind the ground or a nearby planet. Returns nothing; sets display and transform.
export function placeConstellationLabels(C, skyCam, obs, W, H, alpha, hidden) {
  const boxes = [];
  skyCam.updateMatrixWorld();
  for (const L of C.labels) {
    _v.copy(L.p).sub(obs);
    const d = _v.length();
    _v.divideScalar(d);
    let show = alpha > 0.02 && d > 0.1;
    let x = 0, y = 0;
    if (show) {
      if (hidden && hidden(_v)) show = false;
      else {
        const q = _q.copy(_v).multiplyScalar(50).project(skyCam);
        x = (q.x + 1) / 2 * W; y = (1 - q.y) / 2 * H;
        if (q.z > 1 || x < -80 || x > W + 80 || y < -20 || y > H + 20) show = false;
        // no two names on top of each other: the more prominent constellation (lower rank) wins
        if (show) for (const b of boxes) if (Math.abs(b.x - x) < 70 && Math.abs(b.y - y) < 14) { show = false; break; }
        if (show) boxes.push({ x, y });
      }
    }
    if (!show) { if (L.shown !== false) { L.el.style.display = 'none'; L.shown = false; } continue; }
    if (L.shown !== true) { L.el.style.display = ''; L.shown = true; }
    L.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    L.el.style.opacity = alpha.toFixed(3);
  }
}

// ---------------------------------------------------------------- planets as points of light
// The simulation draws a body as a mesh, which is far below a pixel for a planet seen from another planet.
// These points carry the body's apparent magnitude (reflected light of its star, phase, distance); the mesh takes
// over as the disc grows to a few pixels.
export function buildSkyPoints(max = 1024) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('mag', new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('dist', new THREE.BufferAttribute(new Float32Array(max).fill(1e9), 1));
  g.setDrawRange(0, 0);
  const pts = new THREE.Points(g, starMaterial());
  pts.frustumCulled = false;
  pts.userData.max = max;
  return pts;
}

// geometric albedos (planetary fact sheets); others: 0.3 for moons and asteroids, 0.04 for comet nuclei
export const ALBEDO = {
  mercury: 0.142, venus: 0.689, earth: 0.434, moon: 0.12, mars: 0.17, phobos: 0.071, deimos: 0.068, jupiter: 0.538, io: 0.63,
  europa: 0.67, ganymede: 0.43, callisto: 0.22, saturn: 0.499, titan: 0.22, enceladus: 1.375, rhea: 0.949, iapetus: 0.6,
  dione: 0.998, tethys: 1.229, mimas: 0.962, uranus: 0.488, titania: 0.35, oberon: 0.31, ariel: 0.53, umbriel: 0.26,
  miranda: 0.32, neptune: 0.442, triton: 0.76, pluto: 0.52, charon: 0.41, ceres: 0.09, vesta: 0.42, pallas: 0.16,
  eris: 0.96, makemake: 0.81, haumea: 0.8, sedna: 0.32,
};

// Lambert phase function: share of full-phase light seen at phase angle a (rad)
export const lambert = (a) => (Math.sin(a) + (Math.PI - a) * Math.cos(a)) / Math.PI;
