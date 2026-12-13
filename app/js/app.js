import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { BODIES, PRESETS, AU, G, schwarzschild, SUN_GM, L_SUN, HD_FILES } from './data.js';
import { initialStates, poleFrame, rotationAt, daysSinceJ2000 } from './ephemeris.js';
import { Simulation, Debris, orbitalElements } from './physics.js';
import { add, sub, scale, cross, norm, len, dot, toThree } from './vec.js';
import { buildVisual, disposeVisual, upgradeSurface, buildSky, buildFlare, glowTexture, HD, clearTexCache, setMaxAniso, ultraSphere, SPHERE_HI, terrainHeightAt } from './render/visuals.js';
import { buildStars, LensingShader, MAX_OCC, LIGHT_U, CRAFT_U } from './render/materials.js';
import { SCENARIOS } from './scenarios.js';
import { icon, hydrateIcons } from './icons.js';
import { initLayout } from './layout.js';
import { load as loadPref, save as savePref } from './store.js';
import { buildSpaceship, shipEnvironment } from './ship.js';
import { CATALOG, planetsOf, hostOf } from './catalog.js';
import { colorButton } from './colorpick.js';
import { buildConstellations, placeConstellationLabels, buildSkyPoints, ALBEDO, lambert } from './render/sky.js';
import { ACTIONS, ACTION, comboOf, keyName, isModifier, clash } from './keys.js';
import { stateToElements, elementsToState, frameFromPole, ECLIPTIC, COMP, defaultComp, mixRho, setFraction, tiltAxis, spinBasis, angleDeg } from './editor-math.js';

// real spacecraft (see probes.js)
const PROBE_AIM = Object.fromEntries(PROBES.map((p) => [p.id, p.aim]));
const probeLines = new Map();
// surface recipe of a small body: its own (dwarf planets, KBOs, centaurs), its spectral class, or a comet nucleus
function sbSurface(sb) {
  const r = sb.kind === 'comet' ? SURFACES.comet : SURFACES[SB_SURFACE[sb.id]] || (sb.a > 30 ? SURFACES.quaoar : SURFACES.S);
  return { base: r.base, light: r.light, dark: r.dark, craters: r.crater, recipe: r };
}
const SB_TYPE = { comet: 'comet', asteroid: 'asteroid', dwarf: 'dwarf', kbo: 'kbo', centaur: 'centaur' };
const SB_GROUP = (s) => s.kind === 'comet' ? 'Komety' : (s.kind === 'kbo' || (s.kind === 'dwarf' && s.a > 30)) ? 'Pas Kuipera i dalej' : 'Planetoidy';
const openGroups = new Set();
for (const s of SMALL) CATALOG.push({ id: 'cat_sb_' + s.id, cat: 'small', sb: s.id, name: s.name, GM: s.GM, radius: s.radius, color: s.color, sbKind: s.kind,
  texture: s.texture ? 'textures/' + s.texture : undefined,
  procedural: s.texture ? undefined : sbSurface(s),
  sub: `${s.kindName.toLowerCase()} · a = ${String(s.a).replace('.', ',')} AU · obieg ${s.period < 1000 ? s.period.toFixed(1).replace('.', ',') : Math.round(s.period).toLocaleString('pl-PL')} lat`, note: s.note });
let probePathT = -Infinity;
const DEG_ = Math.PI / 180, roverTracks = new Map();
const terrains = new Map(); // body id -> PlanetTerrain (render/terrain.js), built when the camera comes close
let drive = null; // the rover being driven on Mars, see enterDrive
let daySky = 0, surfExpo = 1; // 0..1 while standing under a sunlit atmosphere: orbits, belts and paths are hidden then
const _sa = new THREE.Vector3(), _sb = new THREE.Vector3(), _sc = new THREE.Vector3(), _sm = new THREE.Matrix4();
function bodyById(id) { return sim.bodies.find((b) => b.id === id); }
for (const p of PROBES) CATALOG.push({ id: 'cat_probe_' + p.id, cat: 'probe', probe: p.id, model: p.model, name: p.name, GM: p.GM, radius: p.size, color: p.color,
  sub: p.kind === 'surface' ? `${p.tag.toLowerCase()} na ${p.host === 'venus' ? 'Wenus' : 'Marsie'} · ${p.agency} · lądowanie ${new Date(p.t0).getFullYear()}` : p.kind === 'hyperbolic' ? `obiekt międzygwiezdny · odkryty ${p.found.slice(0, 4)}` : `${p.id === 'roadster' ? 'samochód na orbicie Słońca' : 'sonda'} · ${p.agency} · start ${new Date(p.t0).getFullYear()}`, note: `${p.status}. ${p.note}` });
import { setSurfaceRenderer, SURFACES, SB_SURFACE } from './render/surface.js';
import { Ground, PROVIDERS, R_EARTH, dirOf } from './render/ground.js';
import { PlanetTerrain } from './render/terrain.js';
import { setExoRenderer, pumpExo, starSurface } from './render/exo.js';
import { buildCosmos, COSMIC, cosmicPos, cosmicPosAt, setCosmicTime, cosmicTime, scaleName } from './render/cosmos.js';
import { SYSTEMS, HOME, LY_KM as TLY, PC_KM } from './travel.js';
import { trackSun, PROBES, ROVERS, probeById, probeRel, probePath, parseTraverse, setLiveState, solOf, buildProbeModel } from './probes.js';
import { SMALL, smallById, smallPos, buildCometFx, buildBelt, beltData } from './smallbodies.js';
import { Swarm, swarmSupported, MAXA as SW_MAXA, GM_UNIT as SW_GM } from './swarm.js';
hydrateIcons();

const $ = (id) => document.getElementById(id);
const IS_ELECTRON = !!window.solar;
if (IS_ELECTRON) document.body.classList.add('electron');

// ================================================================ renderer & post-processing
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
setMaxAniso(renderer.capabilities.getMaxAnisotropy());
setSurfaceRenderer(renderer); setExoRenderer(renderer);
setTimeout(() => starSurface(), 2500); // start the shared 4K photosphere early, it is built a few strips per frame
let pixelRatio = Math.min(window.devicePixelRatio, 2);

const scene = new THREE.Scene();
// starlight: always the same four lights, handed to the brightest stars each frame (see updateVisuals)
const STAR_LIGHTS = [0, 1, 2, 3].map(() => { const L = new THREE.PointLight(0xffffff, 0, 0, 0); scene.add(L); return L; });
const camera = new THREE.PerspectiveCamera(50, 1, 0.001, 1e28);
scene.add(new THREE.AmbientLight(0xffffff, 0.025));

const skyScene = new THREE.Scene();
const skyCam = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
const sky = buildSky(); sky.scale.setScalar(100); skyScene.add(sky);
let stars = null;
buildStars('textures/stars_hyg.bin', 'textures/stars_vel.bin').then((p) => { stars = p; starVelToConstellations(); p.material.uniforms.uPR.value = pixelRatio; skyScene.add(p); });
// constellation figures and names, and planets as points of light (render/sky.js); switched in Settings > Sky
const constel = buildConstellations(); skyScene.add(constel.lines);
for (const L of constel.labels) { L.el.style.display = 'none'; L.shown = false; $('skyLabels').appendChild(L.el); }
const skyPts = buildSkyPoints(); skyPts.material.uniforms.uPR.value = pixelRatio; skyScene.add(skyPts);

const hudScene = new THREE.Scene();
const hudCam = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);
const flare = buildFlare(); hudScene.add(flare);

const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
const skyPass = new RenderPass(skyScene, skyCam);
const mainPass = new RenderPass(scene, camera); mainPass.clear = false; mainPass.clearDepth = true;
const lensPass = new ShaderPass(LensingShader);
const hudPass = new RenderPass(hudScene, hudCam); hudPass.clear = false; hudPass.clearDepth = true;
const sanitizePass = new ShaderPass({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0);
      gl_FragColor = vec4(clamp(c.rgb, 0.0, 40.0), 1.0);
    }`,
});
const bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.45, 0.3, 0.95);
// Objects in front of a black hole must not be lensed: they are hidden while the lensed background is
// drawn and then rendered on top through their own pass (layer FG), so a planet passing between the
// camera and the hole stays a planet instead of being smeared into an Einstein ring.
const FG = 3;
let fgGroups = [];
const _mainRender = mainPass.render.bind(mainPass);
mainPass.render = (...a) => { for (const g of fgGroups) g.visible = false; _mainRender(...a); for (const g of fgGroups) g.visible = true; };
const fgPass = new RenderPass(scene, camera); fgPass.clear = false; fgPass.clearDepth = true; fgPass.enabled = false;
const _fgRender = fgPass.render.bind(fgPass);
fgPass.render = (...a) => {
  scene.traverse((o) => { if (o.isLight) o.layers.enable(FG); });
  const bg = scene.background; scene.background = null;
  camera.layers.set(FG); _fgRender(...a); camera.layers.set(0);
  scene.background = bg;
};
function setForeground(list) {
  for (const g of fgGroups) if (!list.includes(g)) g.traverse((o) => o.layers.disable(FG));
  for (const g of list) if (!fgGroups.includes(g)) g.traverse((o) => o.layers.enable(FG));
  fgGroups = list; fgPass.enabled = list.length > 0;
}
composer.addPass(skyPass); composer.addPass(mainPass); composer.addPass(lensPass); composer.addPass(fgPass); composer.addPass(hudPass); composer.addPass(sanitizePass); composer.addPass(bloomPass);
composer.addPass(new OutputPass());

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  skyCam.aspect = w / h; skyCam.updateProjectionMatrix();
  hudCam.left = -w / h; hudCam.right = w / h; hudCam.updateProjectionMatrix();
  if (stars) stars.material.uniforms.uPR.value = pixelRatio;
  skyPts.material.uniforms.uPR.value = pixelRatio;
}
window.addEventListener('resize', resize); resize();

// ================================================================ state
const sim = new Simulation();
const debris = new Debris(24000);
let belts = {}, swarmsOn = false; // particle belts (set up near the end of this file)
const swState = { host: null, day: null, last: null }; // the swarms' host body, their clock (days since J2000), last host state
let simTime = Date.now();
let paused = false, direction = 1;
let warp = 3600; // s per s
const WARP_MIN = 1, WARP_MAX = 365.25 * 86400 * 1e9; // up to a billion years per second (the universe moves at these speeds)
// JavaScript dates end at ±8.64e15 ms (about the year 275 760); past that the clock shows the year alone,
// and time runs on to 100 billion years either way (the universe began 13.8 billion years ago)
const TIME_LIMIT = 3.15576e10 * 1e11;
const DATE_OK = (t) => Math.abs(t) < 8.6e15;
function fmtYearFar(t) { // a year far from now, in words: "rok 1,25 mln", "1,3 mld lat p.n.e."
  const y = 2000 + (t - Date.UTC(2000, 0, 1, 12)) / 3.15576e10, a = Math.abs(y);
  const [v, u] = a >= 1e9 ? [a / 1e9, ' mld'] : a >= 1e6 ? [a / 1e6, ' mln'] : [a / 1e3, ' tys.'];
  const num = v.toLocaleString('pl-PL', { maximumFractionDigits: v < 10 ? 3 : v < 100 ? 2 : 1 });
  return y < 0 ? `${num}${u} lat p.n.e.` : `rok ${num}${u}`;
}
// user settings (persisted per viewer)
const SET_DEFAULT = { constLines: false, constNames: true, constOpacity: 0.55, skyPlanets: true, trailLen: 600, orbitOpacity: 0.45, labelSize: 12, lineMode: 'body', lineColor: '#6cc7ff', fov: 50, mouseSens: 1, zoomSens: 1, invertZoom: false, uiScale: 1, panelDock: 'float',
  // the speed buttons under the time slider (seconds of simulation per second), editable in Settings
  warpPresets: [1, 60, 3600, 86400, 604800, 2629800, 31557600, 315576000, 3155760000, 31557600000] };
// colours of every window (Settings > Kolory okien); applied as the CSS design tokens in :root
const THEME_DEFAULT = { bg: '#0b0f18', bgA: 0.8, blur: 16, line: '#a0b4dc', lineA: 0.13, rad: 12, shadowA: 0.38, titleBg: '#0b0f18', titleA: 0.8,
  text: '#e6ebf3', dim: '#8e99ad', head: '#8e99ad', hl: '#6cc7ff',
  btn: '#ffffff', btnA: 0.045, btnLine: '#a0b4dc', btnLineA: 0.13, btnText: '#e6ebf3', btnHover: '#6cc7ff', btnOn: '#6cc7ff', btnOnText: '#ffffff', primary: '#6cc7ff', danger: '#ff7a6a',
  field: '#000000', fieldA: 0.35, fieldLine: '#a0b4dc', fieldLineA: 0.13, fieldText: '#e6ebf3', focus: '#6cc7ff',
  rangeFill: '#6cc7ff', rangeThumb: '#e8f4ff', switchOn: '#6cc7ff', tabOn: '#6cc7ff', tabText: '#8e99ad', sel: '#6cc7ff', play: '#6cc7ff',
  lbl: '#e9eff9', lblFocus: '#6cc7ff', tipBg: '#101521', tipText: '#e6ebf3' };
// one accent colour fills all the highlight slots of a preset
const accentSet = (c) => ({ hl: c, btnHover: c, btnOn: c, primary: c, focus: c, rangeFill: c, switchOn: c, tabOn: c, sel: c, play: c, lblFocus: c });
// Settings > Kolory okien: every colour on its own row, grouped [group, key, label, kind (c colour, a share 0-1, px), min, max, step]
const THEME_ROWS = [
  ['Okna i panele', 'bg', 'Tło okien', 'c'], ['Okna i panele', 'bgA', 'Krycie tła', 'a', 0.3, 1, 0.01], ['Okna i panele', 'blur', 'Rozmycie pod oknem', 'px', 0, 30, 1],
  ['Okna i panele', 'line', 'Ramka', 'c'], ['Okna i panele', 'lineA', 'Widoczność ramki', 'a', 0, 0.6, 0.01], ['Okna i panele', 'rad', 'Zaokrąglenie rogów', 'px', 0, 20, 1],
  ['Okna i panele', 'shadowA', 'Cień pod oknem', 'a', 0, 0.9, 0.01],
  ['Górny pasek', 'titleBg', 'Tło górnego paska', 'c'], ['Górny pasek', 'titleA', 'Krycie górnego paska', 'a', 0, 1, 0.01],
  ['Tekst', 'text', 'Tekst', 'c'], ['Tekst', 'dim', 'Tekst drugorzędny', 'c'], ['Tekst', 'head', 'Nagłówki sekcji', 'c'], ['Tekst', 'hl', 'Wartości i wyróżnienia', 'c'],
  ['Przyciski', 'btn', 'Tło przycisków', 'c'], ['Przyciski', 'btnA', 'Krycie przycisków', 'a', 0, 0.4, 0.005], ['Przyciski', 'btnLine', 'Ramka przycisków', 'c'],
  ['Przyciski', 'btnLineA', 'Widoczność ramki przycisków', 'a', 0, 0.8, 0.01], ['Przyciski', 'btnText', 'Tekst przycisków', 'c'], ['Przyciski', 'btnHover', 'Podświetlenie pod myszą', 'c'],
  ['Przyciski', 'btnOn', 'Przycisk włączony', 'c'], ['Przyciski', 'btnOnText', 'Tekst przycisku włączonego', 'c'], ['Przyciski', 'primary', 'Przycisk główny', 'c'], ['Przyciski', 'danger', 'Usuwanie i ostrzeżenia', 'c'],
  ['Pola tekstowe', 'field', 'Tło pól', 'c'], ['Pola tekstowe', 'fieldA', 'Krycie pól', 'a', 0, 1, 0.01], ['Pola tekstowe', 'fieldLine', 'Ramka pól', 'c'],
  ['Pola tekstowe', 'fieldLineA', 'Widoczność ramki pól', 'a', 0, 0.8, 0.01], ['Pola tekstowe', 'fieldText', 'Tekst w polach', 'c'], ['Pola tekstowe', 'focus', 'Ramka pola w edycji', 'c'],
  ['Suwaki i przełączniki', 'rangeFill', 'Ścieżka suwaka', 'c'], ['Suwaki i przełączniki', 'rangeThumb', 'Gałka suwaka', 'c'], ['Suwaki i przełączniki', 'switchOn', 'Przełącznik włączony', 'c'],
  ['Zakładki i listy', 'tabOn', 'Otwarta zakładka', 'c'], ['Zakładki i listy', 'tabText', 'Tekst zakładek', 'c'], ['Zakładki i listy', 'sel', 'Zaznaczony wiersz listy', 'c'],
  ['Pasek czasu', 'play', 'Przycisk odtwarzania', 'c'],
  ['Etykiety w scenie', 'lbl', 'Nazwy obiektów', 'c'], ['Etykiety w scenie', 'lblFocus', 'Nazwa wybranego obiektu', 'c'],
  ['Podpowiedzi', 'tipBg', 'Tło podpowiedzi', 'c'], ['Podpowiedzi', 'tipText', 'Tekst podpowiedzi', 'c'],
];
const THEMES = [
  ['Domyślny', { ...THEME_DEFAULT }],
  ['Grafit', { bg: '#16181c', bgA: 0.92, blur: 10, line: '#ffffff', lineA: 0.1, rad: 8, titleBg: '#16181c', titleA: 0.95, text: '#ececec', dim: '#9a9a9a', head: '#9a9a9a', btn: '#ffffff', btnA: 0.06, btnLine: '#ffffff', btnLineA: 0.1, btnText: '#ececec', field: '#000000', fieldA: 0.4, fieldLine: '#ffffff', fieldLineA: 0.1, fieldText: '#ececec', tabText: '#9a9a9a', tipBg: '#1c1e23', tipText: '#ececec', ...accentSet('#f0a03c') }],
  ['Głęboki kosmos', { bg: '#050814', bgA: 0.7, blur: 22, line: '#7c8cff', lineA: 0.22, rad: 14, titleBg: '#050814', titleA: 0.7, text: '#e2e6ff', dim: '#8a90c0', head: '#a0a8ff', btn: '#8c96ff', btnA: 0.08, btnLine: '#7c8cff', btnLineA: 0.22, btnText: '#e2e6ff', field: '#000010', fieldA: 0.45, fieldLine: '#7c8cff', fieldLineA: 0.22, fieldText: '#e2e6ff', tabText: '#8a90c0', tipBg: '#0a0e24', tipText: '#e2e6ff', ...accentSet('#9d8cff') }],
  ['Wysoki kontrast', { bg: '#000000', bgA: 1, blur: 0, line: '#ffffff', lineA: 0.45, rad: 6, titleBg: '#000000', titleA: 1, text: '#ffffff', dim: '#c8c8c8', head: '#ffffff', btn: '#ffffff', btnA: 0.1, btnLine: '#ffffff', btnLineA: 0.45, btnText: '#ffffff', field: '#000000', fieldA: 1, fieldLine: '#ffffff', fieldLineA: 0.45, fieldText: '#ffffff', tabText: '#c8c8c8', lbl: '#ffffff', tipBg: '#000000', tipText: '#ffffff', ...accentSet('#ffd400'), btnOnText: '#000000' }],
];
// a full theme from a few base colours: background, text, secondary text, frame, accent (+ any overrides)
const themeFrom = (bg, text, dim, line, accent, o = {}) => ({ bg, bgA: 0.86, blur: 14, line, lineA: 0.16, rad: 10, titleBg: bg, titleA: 0.9, text, dim, head: dim,
  btn: line, btnA: 0.07, btnLine: line, btnLineA: 0.16, btnText: text, field: '#000000', fieldA: 0.35, fieldLine: line, fieldLineA: 0.16, fieldText: text,
  tabText: dim, lbl: text, tipBg: bg, tipText: text, rangeThumb: text, ...accentSet(accent), ...o });
THEMES.push(
  ['Lodowy', themeFrom('#0c1820', '#e4f4fb', '#8fb0bf', '#9fd8ee', '#5fe0ff', { rad: 12, blur: 20, bgA: 0.78 })],
  ['Szmaragd', themeFrom('#08140f', '#e2f5ea', '#88ad98', '#7fdcab', '#3ddc84')],
  ['Marsjański', themeFrom('#1a0e0a', '#f6e6dc', '#bf9a88', '#e8a080', '#ff7a45', { rad: 8 })],
  ['Zachód słońca', themeFrom('#1a0f18', '#fbe7ee', '#c09aab', '#f0a0b8', '#ffb35c', { titleBg: '#200f1c' })],
  ['Mgławica', themeFrom('#120a1e', '#f1e6ff', '#a995c4', '#c89cff', '#ff6ad5', { blur: 22, bgA: 0.76, rad: 14 })],
  ['Ocean', themeFrom('#06121e', '#dfeefa', '#8aa6bf', '#6fb0e8', '#2f8cff', { rad: 12 })],
  ['Terminal', themeFrom('#030703', '#b8f5b8', '#5f9a5f', '#4fd14f', '#4fff6a', { rad: 2, blur: 0, bgA: 0.95, titleA: 1, lbl: '#b8f5b8' })],
  ['Monochrom', themeFrom('#111111', '#f2f2f2', '#9c9c9c', '#ffffff', '#ffffff', { btnOnText: '#000000', rad: 4, lineA: 0.14 })],
  ['Złoty', themeFrom('#14110a', '#f7efdc', '#b3a483', '#e8cf8a', '#f2c14e', { btnOnText: '#14110a' })],
  ['Jasny', themeFrom('#f3f5f9', '#1a2230', '#5b6678', '#3a4a66', '#2f7de1', { bgA: 0.9, field: '#ffffff', fieldA: 0.85, btn: '#1a2230', btnA: 0.06, lineA: 0.2, btnLineA: 0.2, fieldLineA: 0.25, rangeThumb: '#ffffff', tipBg: '#1a2230', tipText: '#f3f5f9', lbl: '#e9eff9', shadowA: 0.25 })],
);
const SET = Object.assign({}, SET_DEFAULT, loadPref('solar.settings', {}) || {});
if (SET.accent && SET.accent !== '#6cc7ff' && !SET.theme?.hl) SET.theme = { ...(SET.theme || {}), ...accentSet(SET.accent) }; // the old single accent colour
delete SET.accent;
SET.theme = Object.assign({}, THEME_DEFAULT, SET.theme || {});
function saveSettings() { savePref('solar.settings', SET); }
const styleOf = (b) => b.style || (b.style = {});
const orbitColorOf = (b) => SET.lineMode === 'single' ? SET.lineColor : (styleOf(b).orbitColor || b.color || '#888');
const trailColorOf = (b) => SET.lineMode === 'single' ? SET.lineColor : (styleOf(b).trailColor || styleOf(b).orbitColor || b.color || '#888');
const S = { tiles: true, belt: true, kuiper: true, oort: true, smallOrbits: false, probePaths: true, relief: 2, orbits: true, trails: true, labels: true, grid: false, collisions: true, tidal: true, bloom: true, flare: true, atmo: true, shadows: true, predict: true, hz: false, hill: false, vectors: false, ruler: true };
let focus = null;
let addedCount = 0;
let pendingEvents = [];
const frames = {};
for (const def of BODIES) if (def.pole) frames[def.id] = poleFrame(def.pole);
const cam = { oq: new THREE.Quaternion(), tilt: 0, yaw: 0, dist: 30000, distT: 30000, az: 0.6, azT: 0.6, el: 0.35, elT: 0.35 };
let transition = null;
let origin = [0, 0, 0];
let free = null; // free-flight camera state
const MAX_CAM_DIST = 2e27; // km, ~200 billion ly: the whole observable universe fits in the view
const keys = new Set();
const FLY_KEYS = new Set();
let keyListen = null; // the binding button waiting for a key in Settings > Klawisze
let jumpGoal = null;
const flashes = [];
const pulses = [], sounds = []; // light flashes sent from the object editor
const TRAIL_N = 900;

function makeBody(def, pos, vel, extra = {}) {
  return Object.assign({ id: def.id, name: def.name, def, GM: def.GM, radius: def.radius, pos, vel, color: def.color,
    star: def.type === 'star' || !!def.star, blackHole: !!def.blackHole, heat: 0, gen: 0 }, extra);
}

// ================================================================ visuals per body
const quality = { bump: true };
function detachVisual(b) {
  if (b.vis) { scene.remove(b.vis.group); disposeVisual(b.vis); b.vis = null; }
  for (const k of ['orbit', 'trail']) if (b[k]) { scene.remove(b[k]); b[k].geometry.dispose(); b[k].material.dispose(); b[k] = null; }
  if (b.label) { b.label.remove(); b.label = null; }
}
function attachVisual(b) {
  b.vis = buildVisual(b, quality);
  scene.add(b.vis.group);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(513 * 3), 3));
  b.orbit = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: new THREE.Color(b.color || '#888'), transparent: true, opacity: 0.5, depthWrite: false }));
  b.orbit.frustumCulled = false; b.orbit.visible = false;
  scene.add(b.orbit);
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 3), 3));
  tg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 4), 4));
  b.trail = new THREE.Line(tg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
  b.trail.frustumCulled = false; b.trail.visible = false;
  scene.add(b.trail);
  b.trailBuf = new Float64Array(TRAIL_N * 3); b.trailN = 0; b.trailHead = 0;
  const el = document.createElement('div');
  el.className = 'label ' + (b.def.type || 'custom');
  el.innerHTML = `<i style="background:${b.color}"></i><span></span>`;
  el.querySelector('span').textContent = b.name;
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || throwMode) return;
    e.stopPropagation(); e.preventDefault(); closeCtx();
    canvas.setPointerCapture(e.pointerId);
    const look = e.ctrlKey || e.metaKey || free?.ship; // Ctrl or the ship: a drag over a label only turns the camera
    beginPointer(e, look ? null : b); if (look) drag.noPick = true;
  });
  el.addEventListener('dblclick', (e) => { e.stopPropagation(); if (e.ctrlKey || e.metaKey || free?.ship) return; setFocus(b); });
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); openCtx(b, e.clientX, e.clientY); });
  $('labels').appendChild(el);
  b.label = el;
}
function rebuildVisual(b) { detachVisual(b); attachVisual(b); }
function rebuildAll() { for (const b of sim.bodies) rebuildVisual(b); }

// ================================================================ setup / snapshots / undo
function resetToDate(date, keepCam = false) {
  clearPulses(); clearSounds();
  for (const b of sim.bodies) detachVisual(b);
  debris.clear(); resetSwarms();
  const { states } = initialStates(date);
  sim.setBodies([...states.map((s) => makeBody(s.def, s.pos, s.vel)), ...smallBodies(), ...probeBodies()]);
  simTime = date.getTime();
  updateProbes();
  sim.bodies.forEach(attachVisual);
  addedCount = 0;
  if (!keepCam || !focus || !sim.bodies.find((b) => b.id === focus.id)) {
    focus = sim.bodies.find((b) => b.id === 'earth');
    cam.dist = cam.distT = focus.radius * 3.2;
  } else focus = sim.bodies.find((b) => b.id === focus.id);
  transition = null;
  afterStructureChange();
  clearTrails();
}

function serialize() {
  sim.snapshot();
  return {
    v: 1, simTime, focusId: focus?.id, addedCount,
    bodies: sim.bodies.map((b) => {
      const builtin = BODIES.includes(b.def);
      return { id: b.id, name: b.name, defId: builtin ? b.def.id : null, def: builtin ? null : b.def, GM: b.GM, radius: b.radius,
        pos: [...b.pos], vel: [...b.vel], color: b.color, star: b.star, blackHole: b.blackHole, heat: b.heat, gen: b.gen, style: b.style ? { ...b.style } : undefined, track: b.track || undefined, ...editorState(b) };
    }),
  };
}
function restore(st, keepCam = true) {
  if (st.simTime < simTime) { clearPulses(); clearSounds(); } // flashes sent later than the restored moment never happened
  for (const b of sim.bodies) detachVisual(b);
  debris.clear(); resetSwarms();
  const list = st.bodies.map((o) => {
    const def = o.defId ? BODIES.find((d) => d.id === o.defId) : o.def;
    return makeBody(def, o.pos, o.vel, { id: o.id, name: o.name, GM: o.GM, radius: o.radius, color: o.color, star: o.star, blackHole: o.blackHole, heat: o.heat || 0, gen: o.gen || 0, style: o.style ? { ...o.style } : undefined, track: o.track || null, ...editorState(o) });
  });
  sim.setBodies(list);
  list.forEach(attachVisual);
  simTime = st.simTime; addedCount = st.addedCount || 0;
  const f = list.find((b) => b.id === focus?.id) || list.find((b) => b.id === st.focusId) || list[0];
  focus = f; transition = null;
  if (!keepCam) cam.distT = Math.max(f.radius * 4, 50);
  afterStructureChange();
  clearTrails();
}

// properties set in the object editor that are not part of the body definition
const ED_KEYS = ['spin', 'lockRot', 'parentLock', 'comp', 'albedo', 'gh', 'tAdd', 'heatHold', 'atmK', 'atmF'];
function editorState(b) {
  const o = {};
  for (const k of ED_KEYS) if (b[k] != null) o[k] = typeof b[k] === 'object' ? JSON.parse(JSON.stringify(b[k])) : b[k];
  return o;
}
const undoStack = [], redoStack = [];
function pushUndo(label) {
  undoStack.push({ label, st: serialize() });
  if (undoStack.length > 60) undoStack.shift();
  redoStack.length = 0;
  updateUndoButtons();
}
function undo() {
  const e = undoStack.pop(); if (!e) { toast('Nie ma czego cofnąć'); return; }
  redoStack.push({ label: e.label, st: serialize() });
  restore(e.st); toast('Cofnięto: ' + e.label); updateUndoButtons();
}
function redo() {
  const e = redoStack.pop(); if (!e) { toast('Nie ma czego ponowić'); return; }
  undoStack.push({ label: e.label, st: serialize() });
  restore(e.st); toast('Ponowiono: ' + e.label); updateUndoButtons();
}
function updateUndoButtons() {
  const u = document.querySelector('[data-act=undo]'), r = document.querySelector('[data-act=redo]');
  u.disabled = !undoStack.length; r.disabled = !redoStack.length;
  u.title = undoStack.length ? `Cofnij: ${undoStack.at(-1).label} (Ctrl+Z)` : 'Cofnij (Ctrl+Z)';
  r.title = redoStack.length ? `Ponów: ${redoStack.at(-1).label} (Ctrl+Y)` : 'Ponów (Ctrl+Y)';
}

// time history (rewind)
const history = [];
let lastHist = 0, scrubbing = false;
function recordHistory(now) {
  if (now - lastHist < 1000 || paused || scrubbing || jumpGoal) return;
  lastHist = now;
  history.push(serialize());
  if (history.length > 600) history.shift();
  const sl = $('histSlider'); sl.max = history.length - 1; sl.value = history.length - 1;
}

function afterStructureChange() { predVersion++; computePrimaries(); buildList(); buildInfo(); buildTidalPairs(); }

// ================================================================ primaries (sphere of influence)
function computePrimaries() {
  const list = sim.snapshot();
  if (!list.length) return;
  const byMass = [...list].sort((a, b) => b.GM - a.GM);
  const root = byMass.find((b) => !b.def?.sysId) || byMass[0];
  const soi = new Map([[root, Infinity]]);
  root.primary = null;
  for (const b of byMass) {
    if (b === root) continue;
    if (b.star && b.def?.sysId) { // a star of another system: bound only to a heavier star of its own system
      const host = byMass.find((c) => c !== b && c.star && c.GM > b.GM && c.def?.sysId === b.def.sysId);
      b.primary = host || null;
      soi.set(b, host ? len(sub(b.pos, host.pos)) * Math.pow(b.GM / host.GM, 0.4) : 1e11); // ~670 AU: wider than any known planetary orbit
      continue;
    }
    let best = root, bestS = Infinity;
    const forced = b.parentLock && list.find((c) => c.id === b.parentLock && c !== b);
    if (forced) { b.primary = forced; soi.set(b, len(sub(b.pos, forced.pos)) * Math.pow(b.GM / forced.GM, 0.4)); continue; } // chosen in the orbit editor
    for (const c of byMass) {
      if (c.GM <= b.GM) break;
      if (c === root || !soi.has(c)) continue;
      const s = soi.get(c);
      if (s < bestS && len(sub(b.pos, c.pos)) < s) { best = c; bestS = s; }
    }
    b.primary = best;
    soi.set(b, len(sub(b.pos, best.pos)) * Math.pow(b.GM / best.GM, 0.4));
  }
}

// ================================================================ orbits
const _v = new THREE.Vector3();
function updateOrbit(b) {
  const p = b.primary;
  if (!p || !sim.bodies.includes(p)) { b.orbit.visible = false; b.orbitEl = null; return; }
  const i = b.index, j = p.index;
  const r = sub(sim.pos(i), sim.pos(j)), v = sub(sim.vel(i), sim.vel(j));
  const el = orbitalElements(r, v, sim.gm[i] + sim.gm[j]);
  b.orbitEl = el;
  if (!el) return;
  const W = norm(el.h);
  const P = el.e > 1e-6 ? norm(el.ev) : norm(r);
  const Q = cross(W, P);
  const arr = b.orbit.geometry.attributes.position.array;
  const N = 512;
  let nuMin = -Math.PI, nuMax = Math.PI;
  if (el.e >= 1) { const lim = Math.acos(-1 / el.e) * 0.995; nuMin = -lim; nuMax = lim; }
  const rCap = Math.max(el.rl * 20, 1e6);
  // an orbit light years across (a black hole around another far away): draw it relative to the body itself, so GPU
  // float rounding cannot shift the line off the body; small orbits stay relative to the primary (smooth between updates)
  const sh = len(r) > 1e14 ? r : [0, 0, 0];
  for (let k = 0; k <= N; k++) {
    const nu = nuMin + (nuMax - nuMin) * k / N;
    let rr = el.p / (1 + el.e * Math.cos(nu));
    if (!(rr > 0) || rr > rCap) rr = rCap;
    const c = Math.cos(nu) * rr, s = Math.sin(nu) * rr;
    const x = P[0] * c + Q[0] * s, y = P[1] * c + Q[1] * s, z = P[2] * c + Q[2] * s;
    arr[k * 3] = x - sh[0]; arr[k * 3 + 1] = z - sh[2]; arr[k * 3 + 2] = -(y - sh[1]);
  }
  b.orbitShift = sh;
  b.orbit.geometry.attributes.position.needsUpdate = true;
  b.orbitSize = el.e < 1 ? el.a * (1 + el.e) : el.rl;
}

// ================================================================ trails (relative to the focused body)
let lastTrail = 0, trailRef = null;
function clearTrails() { for (const b of sim.bodies) { b.trailN = 0; b.trailHead = 0; } trailRef = focus; }
function recordTrails(now) {
  if (!S.trails || now - lastTrail < 40 || (paused && !jumpGoal)) return;
  lastTrail = now;
  if (trailRef !== focus) clearTrails();
  const f = focus.index;
  for (const b of sim.bodies) {
    if (b === focus || !b.trailBuf) continue;
    const k = b.trailHead;
    b.trailBuf[k * 3] = sim.px[b.index] - sim.px[f];
    b.trailBuf[k * 3 + 1] = sim.py[b.index] - sim.py[f];
    b.trailBuf[k * 3 + 2] = sim.pz[b.index] - sim.pz[f];
    b.trailHead = (k + 1) % TRAIL_N;
    b.trailN = Math.min(b.trailN + 1, TRAIL_N);
  }
}
const _tcol = new THREE.Color();
function drawTrail(b) {
  if (!S.trails || daySky > 0.4 || b === focus || b.track || b.trailN < 2 || styleOf(b).trail === false) { b.trail.visible = false; return; }
  const pa = b.trail.geometry.attributes.position, ca = b.trail.geometry.attributes.color;
  const n = Math.min(b.trailN, Math.max(2, SET.trailLen | 0)), col = _tcol.set(trailColorOf(b));
  for (let k = 0; k < n; k++) {
    const src = (b.trailHead - n + k + TRAIL_N) % TRAIL_N;
    pa.array[k * 3] = b.trailBuf[src * 3]; pa.array[k * 3 + 1] = b.trailBuf[src * 3 + 2]; pa.array[k * 3 + 2] = -b.trailBuf[src * 3 + 1];
    const a = Math.pow(k / n, 1.6) * 0.9;
    ca.array[k * 4] = col.r; ca.array[k * 4 + 1] = col.g; ca.array[k * 4 + 2] = col.b; ca.array[k * 4 + 3] = a;
  }
  const rel = sub(sim.pos(b.index), sim.pos(focus.index));
  pa.array[(n - 1) * 3] = rel[0]; pa.array[(n - 1) * 3 + 1] = rel[2]; pa.array[(n - 1) * 3 + 2] = -rel[1];
  pa.needsUpdate = true; ca.needsUpdate = true;
  b.trail.geometry.setDrawRange(0, n);
  toThree(sub(sim.pos(focus.index), origin), b.trail.position);
  b.trail.visible = true;
}

// ================================================================ gravity grid
const GRID_N = 96;
const gridGeo = new THREE.BufferGeometry();
gridGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((GRID_N + 1) * (GRID_N + 1) * 3), 3));
{
  const idx = [];
  const id = (i, j) => i * (GRID_N + 1) + j;
  for (let i = 0; i <= GRID_N; i++) for (let j = 0; j < GRID_N; j++) { idx.push(id(i, j), id(i, j + 1)); idx.push(id(j, i), id(j + 1, i)); }
  gridGeo.setIndex(idx);
}
const grid = new THREE.LineSegments(gridGeo, new THREE.LineBasicMaterial({ color: 0x4fb3ff, transparent: true, opacity: 0.22, depthWrite: false }));
grid.frustumCulled = false; grid.visible = false; scene.add(grid);
function updateGrid() {
  grid.visible = S.grid;
  if (!S.grid) return;
  toThree(sub(sim.pos(focus.index), origin), grid.position);
  const ext = Math.pow(2, Math.ceil(Math.log2(cam.dist * 2.5)));
  const arr = gridGeo.attributes.position.array;
  const fi = focus.index;
  const step = 2 * ext / GRID_N;
  const ox = Math.round(sim.px[fi] / step) * step - sim.px[fi], oy = Math.round(sim.py[fi] / step) * step - sim.py[fi];
  const phi0 = sim.gm[fi] / ext;
  let k = 0;
  for (let i = 0; i <= GRID_N; i++) for (let j = 0; j <= GRID_N; j++) {
    const x = -ext + i * step + ox, y = -ext + j * step + oy;
    let phi = 0;
    for (let b = 0; b < sim.n; b++) {
      const dx = sim.px[b] - sim.px[fi] - x, dy = sim.py[b] - sim.py[fi] - y, dz = sim.pz[b] - sim.pz[fi];
      phi += sim.gm[b] / Math.sqrt(dx * dx + dy * dy + dz * dz + (step * 0.7) ** 2 + sim.rad[b] ** 2);
    }
    arr[k++] = x; arr[k++] = -ext * 0.06 * Math.log(1 + phi / phi0); arr[k++] = -y;
  }
  gridGeo.attributes.position.needsUpdate = true;
}

// ================================================================ debris & flashes
const debrisGeo = new THREE.BufferGeometry();
debrisGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(debris.max * 3), 3));
debrisGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(debris.max * 3), 3));
{ // per-particle size: a power-law mix of dust, pebbles and boulders
  const sz = new Float32Array(debris.max); for (let k = 0; k < sz.length; k++) sz[k] = 1.1 + 2.6 * Math.pow(Math.random(), 4);
  debrisGeo.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
}
const debrisMat = new THREE.ShaderMaterial({
  uniforms: { uPx: { value: 1 } },
  vertexShader: `attribute float aSize; attribute vec3 color; varying vec3 vC; varying float vHot;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
      vC = color; vHot = clamp((max(color.r, max(color.g, color.b)) - 0.3) / 1.5, 0.0, 1.0);
      gl_PointSize = aSize * uPx * (1.0 + vHot * 0.8);
      #include <logdepthbuf_vertex>
    }`.replace('void main', 'uniform float uPx;\n    void main'),
  fragmentShader: `varying vec3 vC; varying float vHot;
    #include <logdepthbuf_pars_fragment>
    void main() {
      #include <logdepthbuf_fragment>
      vec2 q = gl_PointCoord - 0.5; float r2 = dot(q, q) * 4.0;
      if (r2 > 1.0) discard;
      float core = exp(-r2 * 3.0);
      // cold rock is a dim lit grain, hot droplets glow with a soft halo
      gl_FragColor = vec4(vC * (0.55 + 0.9 * core), mix(0.85 * (1.0 - r2 * r2), core, vHot));
    }`,
  transparent: true, depthWrite: false, blending: THREE.NormalBlending,
});
const debrisPts = new THREE.Points(debrisGeo, debrisMat);
debrisPts.frustumCulled = false; scene.add(debrisPts);
function drawDebris() {
  const pa = debrisGeo.attributes.position.array, ca = debrisGeo.attributes.color.array;
  for (let i = 0; i < debris.n; i++) {
    pa[i * 3] = debris.px[i] - origin[0]; pa[i * 3 + 1] = debris.pz[i] - origin[2]; pa[i * 3 + 2] = -(debris.py[i] - origin[1]);
    // blackbody-ish: cold dust is dim grey, molten droplets orange, vapour white-yellow
    const h = Math.min(1.6, debris.heat[i]), h1 = Math.min(1, h), hv = Math.max(0, h - 1) / 0.6;
    ca[i * 3] = 0.2 + 2.2 * h1 + 0.6 * hv; ca[i * 3 + 1] = 0.19 + 0.8 * h1 * h1 + 1.4 * hv; ca[i * 3 + 2] = 0.18 + 0.17 * h1 * h1 * h1 + 1.3 * hv;
  }
  debrisGeo.setDrawRange(0, debris.n); debrisMat.uniforms.uPx.value = renderer.getPixelRatio();
  debrisGeo.attributes.position.needsUpdate = true; debrisGeo.attributes.color.needsUpdate = true;
}
function addFlash(pos, size, color = new THREE.Color(4, 2.2, 1.0)) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  scene.add(s);
  flashes.push({ s, pos, size, t: 0 });
}
function updateFlashes(dt) {
  for (let i = flashes.length - 1; i >= 0; i--) {
    const f = flashes[i]; f.t += dt;
    const k = f.t / 3;
    if (k >= 1) { scene.remove(f.s); f.s.material.dispose(); flashes.splice(i, 1); continue; }
    toThree(sub(f.pos, origin), f.s.position);
    const sc = f.size * (0.6 + 2.4 * Math.sqrt(k));
    f.s.scale.set(sc, sc, 1);
    f.s.material.opacity = Math.pow(1 - k, 1.5);
  }
}

// ================================================================ collisions & tidal disruption
let fragCounter = 0;
sim.onCollision = (big, small, info) => pendingEvents.push({ big, small, info });
const rnd = (a, b) => a + Math.random() * (b - a);
function randomUnit() { const z = rnd(-1, 1), t = rnd(0, Math.PI * 2), r = Math.sqrt(1 - z * z); return [r * Math.cos(t), r * Math.sin(t), z]; }

function processEvents() {
  if (!pendingEvents.length) return;
  const evs = pendingEvents; pendingEvents = [];
  const newBodies = [];
  for (const { big, small, info } of evs) {
    if ((big.blackHole || (big.star && !small.star)) && small.vis && sim.bodies.includes(big)) consumeFx(small, big, info);
    else if (!big.blackHole && !big.star && small.vis && sim.bodies.includes(big) && (!small.gen || info.r2 > 50)) impactFx(small, big, info);
    detachVisual(small);
    if (focus === small) { focus = big; transition = null; }
    if (!sim.bodies.includes(big)) continue;
    const vesc = Math.sqrt(2 * (info.m1 + info.m2) / (info.r1 + info.r2));
    const nrm = norm(sub(info.smallPos, info.bigPos));
    if (big.blackHole) {
      addFlash(info.point, Math.max(info.r2 * 6, 2000), new THREE.Color(5, 2.5, 1));
      toast(`${big.name} pochłania ${small.name}`);
      continue;
    }
    if (big.star) {
      addFlash(info.point, info.r2 * 8 + 5000, new THREE.Color(5, 3.5, 2));
      toast(`${small.name} spada na ${big.name}`);
      continue;
    }
    collide(big, small, info, nrm, newBodies);
  }
  if (newBodies.length) { sim.addBodies(newBodies); newBodies.forEach(attachVisual); }
  afterStructureChange();
}

// ---------------------------------------------------------------- impact physics
// Outcome of a collision from the scaling laws of Leinhardt & Stewart (2012, ApJ 745:79), fitted to
// hundreds of hydrocode simulations: the specific impact energy Q_R is compared with the catastrophic
// disruption threshold Q*_RD (half the total mass escapes), corrected for the mass ratio and the impact
// angle. Below the mutual escape speed the bodies simply merge (accretion). Above it the largest remnant
// keeps M_lr = M (1 - Q_R / 2Q*_RD), or M ∝ (Q_R/Q*)^-1.5 in the super-catastrophic regime; the rest
// leaves as fragments with a power-law size distribution N(>D) ∝ D^-2.85 and as fine dust/vapour.
// Total momentum is conserved exactly: the remnant takes whatever the ejecta do not carry.
const G_KM = 6.674e-20; // km^3 kg^-1 s^-2
const MELT = 2.0, VAPOR = 15.0; // specific energies (km^2/s^2 = MJ/kg) to melt / vaporise rock
function collide(big, small, info, nrm, out) {
  const { m1, m2, r1, r2, vrel } = info;
  const M = m1 + m2, gamma = m2 / m1, mu = m1 * m2 / M;
  const dr = sub(info.smallPos, info.bigPos), dv = sub(info.smallVel, info.bigVel);
  const cosT = Math.min(1, Math.abs(dot(norm(dr), norm(dv))) || 1);
  const bImp = Math.sqrt(Math.max(0, 1 - cosT * cosT)); // impact parameter, 0 = head-on, 1 = grazing
  const l = (r1 + r2) * (1 - bImp); // projectile length that actually hits the target
  const alpha = l < 2 * r2 ? Math.max(0.02, Math.min(1, (3 * r2 * l * l - l ** 3) / (4 * r2 ** 3))) : 1;
  const muA = alpha * m1 * m2 / (m1 + alpha * m2);
  const QR = 0.5 * mu * vrel * vrel / M; // km^2/s^2
  const RC1 = Math.cbrt(3 * (M / G_KM) / (4 * Math.PI * 1e12)); // radius of the combined mass at 1 g/cm^3, km
  const QRD0 = 1.9 * 0.8 * Math.PI * 1e12 * G_KM * RC1 * RC1; // c* = 1.9, gravity regime
  const QRD = QRD0 * Math.pow((1 + gamma) ** 2 / (4 * gamma), 2 / (3 * 0.36) - 1) * Math.pow(mu / muA, 2 - 1.5 * 0.36);
  const vesc = Math.sqrt(2 * M / (r1 + r2));
  const x = QR / QRD;
  let Mlr = vrel <= vesc * 1.02 ? M : x < 1.8 ? M * (1 - 0.5 * x) : M * 0.1 * Math.pow(1.8, 1.5) * Math.pow(x, -1.5);
  Mlr = Math.max(M * 0.01, Math.min(M, Mlr));
  if (small.gen && big.gen && Mlr > M * 0.9) Mlr = M; // gentle fragment-on-fragment contact: re-accretion
  const Mej = M - Mlr;
  const rho = (m1 + m2) / (r1 ** 3 + r2 ** 3); // mixed density (in GM per km^3, only ratios matter)
  const bi = big.index, cm = sim.pos(bi), vcm = sim.vel(bi);
  // heating: about half of the impact energy stays as heat in the remnant
  const dE = 0.5 * QR * M / Mlr;
  const melt = dE / MELT, vapor = dE / VAPOR;
  const spot = Math.min(Math.PI, (r2 / r1) * 2.2 * Math.sqrt(Math.max(1, vrel / vesc)) + (melt > 1 ? Math.PI : 0));
  big.heat = Math.min(2.5, Math.max(big.heat || 0, 0.25 + 1.6 * Math.min(1, melt) + 0.6 * Math.min(1, vapor), gamma > 1e-4 ? 0.9 : 0.3));
  const ang0 = Math.min(spot, Math.max(0.003, (r2 / r1) * 1.5)); // the crater itself
  big.heatSpot = { dir: nrm.slice(), ang: spot, ang0, t: simTime, spread: Math.max(60, r1 * Math.max(0, spot - ang0) / 2.5) };
  big.heat0 = big.heat; big.heatT0 = simTime;
  big.heatTau = melt > 1 ? 3e9 : 3e4 * (1 + 8 * Math.min(1, melt)) * Math.max(0.2, Math.min(5, r1 / 3000));
  addFlash(info.point, Math.max(r2 * 4 * (1 + Math.min(4, vapor)), r1 * 0.3), new THREE.Color(6, 3, 1.2));

  const EJ = 0.5 * (mu / G_KM) * (vrel * 1000) ** 2; // impact energy, J
  const mt = EJ / 4.184e15;
  const energy = mt < 1e3 ? `${mt.toPrecision(2)} Mt TNT` : `${(EJ).toExponential(1).replace('e+', '·10^')} J`;
  if (vrel <= vesc * 1.02) { toast(`${big.name} łączy się z ${small.name} (${energy})${melt > 0.3 ? ', powierzchnia częściowo stopiona' : ''}`); return; }

  // ejecta direction: impact-site normal tilted downrange by the oblique component of the impact
  const vt = sub(dv, scale(nrm, dot(dv, nrm))), downrange = len(vt) > 1e-9 ? norm(vt) : randomUnit();
  const baseDir = norm(add(scale(nrm, 0.75), scale(downrange, 0.35 + 0.6 * bImp)));
  const Rlr = Math.cbrt(Mlr / rho);
  // fragments: power-law sizes, the biggest at most ~half of the escaping mass
  // fragments hitting fragments only shed dust: no cascade of ever smaller bodies
  const room = (big.gen && small.gen) ? 0 : Math.max(0, 200 - sim.n - out.length), out0 = out.length;
  const Mslr = Mej * (x < 1 ? 0.18 : 0.35);
  let Pfx = 0, Pfy = 0, Pfz = 0, Xfx = 0, Xfy = 0, Xfz = 0, mBodies = 0;
  const minM = Math.max(Mlr * 1e-7, M * 2e-6);
  const parentCol = new THREE.Color(big.color || '#888').lerp(new THREE.Color(small.color || '#888'), m2 / M);
  const base = '#' + parentCol.clone().multiplyScalar(0.55).getHexString(), light = '#' + parentCol.clone().lerp(new THREE.Color('#ddd'), 0.3).getHexString();
  const fragHeat = Math.min(1.6, 0.3 + 1.1 * Math.min(1, melt) + 0.4 * Math.min(1, vapor));
  for (let k = 1; Mej > 0 && k <= Math.min(12, room) && mBodies < Mej * 0.7; k++) {
    const m = Mslr * Math.pow(k, -3 / 2.85);
    if (m < minM) break;
    const r = Math.max(0.05, Math.cbrt(m / rho));
    const dir = norm(add(baseDir, scale(randomUnit(), 0.55)));
    const sp = vesc * (1.05 + 0.5 * Math.random()) * Math.pow(m / Mslr, -1 / 12) + (x > 1 ? Math.sqrt(QR) * 0.3 * Math.random() : 0);
    const p = add(cm, scale(dir, Rlr * 1.15 + r * 3 + r1 * 0.05));
    const v = add(vcm, scale(dir, sp));
    Pfx += m * v[0]; Pfy += m * v[1]; Pfz += m * v[2]; Xfx += m * p[0]; Xfy += m * p[1]; Xfz += m * p[2]; mBodies += m;
    fragCounter++;
    const def = { id: 'frag' + Date.now() + '_' + fragCounter, name: `Odłamek ${fragCounter}`, type: 'custom', GM: m, radius: r, color: '#' + parentCol.getHexString(),
      procedural: { base, light, dark: '#1c1a18', craters: 0.25 } };
    out.push(makeBody(def, p, v, { gen: (Math.max(big.gen || 0, small.gen || 0)) + 1, heat: fragHeat, heat0: fragHeat, heatT0: simTime, heatTau: 4e3 * Math.max(1, r / 20), rShow: r * 0.3 }));
  }
  // dust and vapour: the remaining ejected mass, shown as particles (massless in the N-body solver)
  const Mdust = Mej - mBodies;
  const nDeb = Math.round(Math.min(5000, 200 + 3000 * Math.min(1, Mej / M * 20) + (small.gen ? 0 : 400)));
  let Dx = 0, Dy = 0, Dz = 0;
  for (let k = 0; k < nDeb; k++) {
    // ejecta curtain: a cone around the tilted normal; speed falls off as a power law, most below escape
    const dir = norm(add(baseDir, scale(randomUnit(), 0.7)));
    const sp = vesc * (0.35 + 1.6 * Math.pow(Math.random(), 3)) + (x > 1 ? Math.sqrt(QR) * Math.random() * 0.5 : 0);
    const p = add(info.point, scale(dir, r2 * rnd(0.3, 1.5) + r1 * 0.02));
    const v = scale(dir, sp);
    Dx += v[0]; Dy += v[1]; Dz += v[2];
    const hot = Math.random() < Math.min(0.9, 0.2 + vapor) ? 1.6 : Math.min(1.2, 0.2 + melt);
    debris.add(p, add(vcm, v), hot);
  }
  // momentum: remnant = total − fragments − dust (dust carries Mdust with the mean ejecta velocity)
  const dm = Mdust / Math.max(1, nDeb);
  const P = scale(vcm, M);
  const vlr = scale([P[0] - Pfx - dm * (Dx + nDeb * vcm[0]), P[1] - Pfy - dm * (Dy + nDeb * vcm[1]), P[2] - Pfz - dm * (Dz + nDeb * vcm[2])], 1 / (Mlr));
  const Xmass = [M * cm[0] - Xfx, M * cm[1] - Xfy, M * cm[2] - Xfz];
  const plr = mBodies < Mlr * 0.2 ? cm : scale(Xmass, 1 / (M - mBodies));
  sim.gm[bi] = Mlr;
  sim.rad[bi] = Math.max(0.05, Math.cbrt(Mlr / rho));
  for (let c = 0; c < 3; c++) { sim['v' + 'xyz'[c]][bi] = vlr[c]; sim['p' + 'xyz'[c]][bi] = plr[c]; }
  big.GM = Mlr; big.radius = sim.rad[bi]; sim.crad[bi] = sim.rad[bi];
  const regime = x >= 1.8 ? 'katastrofalne rozbicie' : Mlr < m1 ? 'erozja celu' : gamma < 1e-6 ? 'krater uderzeniowy' : 'częściowa akrecja';
  const state = vapor > 1 ? ', materia odparowana' : melt > 1 ? ', ocean magmy' : melt > 0.2 ? ', lokalne stopienie' : '';
  toast(`Zderzenie ${fmtSpeed(vrel)}, ${energy}: ${regime}${state}. ${big.name} zachowuje ${(Mlr / M * 100).toFixed(Mlr / M > 0.99 ? 2 : 0)}% masy, ${out.length - out0} odłamków`);
}

let tidalHit = null, tidalPairs = [];
// Candidate pairs are rebuilt once per frame; the hot check inside the integrator only compares squared distances.
function buildTidalPairs() {
  tidalPairs = [];
  if (!S.tidal) return;
  for (const b of sim.bodies) {
    if (b.blackHole || b.gen > 1 || b.radius < 30 || b.track) continue; // tracked bodies follow their real orbits
    const i = b.index;
    for (const p of sim.bodies) {
      if (p === b || sim.gm[p.index] < sim.gm[i] * 5) continue;
      if (b.star && !p.blackHole) continue; // stars are torn apart only by black holes (tidal disruption events)
      const j = p.index;
      // tidal disruption distance: r_t = k R (M/m)^(1/3). k = 1.69 for a strengthless self-gravitating body
      // on a close pass (Sridhar & Tremaine 1992; this is how Shoemaker-Levy 9 broke up at Jupiter),
      // k = 1 for a star passing a black hole (Rees 1988).
      const rt = (b.star ? 1 : 1.69) * b.radius * Math.cbrt(sim.gm[j] / sim.gm[i]);
      const touch = sim.crad[j] + b.radius;
      if (rt > touch) tidalPairs.push({ b, p, i, j, rt2: rt * rt, touch2: touch * touch }); // otherwise they collide first
    }
  }
}
// Breaking up is not instantaneous: the body must feel tides stronger than its self-gravity for about
// its own dynamical time t_dyn = 1/sqrt(G rho). The "dose" integrates (r_t/d)^3 dt / t_dyn while inside
// r_t, so a fast impactor diving straight in hits the planet intact, a slow or deep pass is torn apart.
sim.onCheck = () => false;
function checkTidal(dt = 0) {
  const inside = new Map();
  for (let k = 0; k < tidalPairs.length; k++) {
    const t = tidalPairs[k], i = t.i, j = t.j;
    if (t.b.index !== i || t.p.index !== j || sim.bodies[i] !== t.b) continue; // stale after an edit
    const dx = sim.px[i] - sim.px[j], dy = sim.py[i] - sim.py[j], dz = sim.pz[i] - sim.pz[j];
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < t.rt2 && d2 > t.touch2) { const x = Math.pow(t.rt2 / d2, 1.5), e = inside.get(t.b); if (!e || x > e[1]) inside.set(t.b, [t, x]); }
  }
  let hit = null; const stars = [];
  for (const b of sim.bodies) {
    const e = inside.get(b);
    if (gassy(b)) { if ((e && (e[0].p.blackHole || !b.star)) || b.tde) stars.push([b, e]); continue; } // stars and gas giants shed gas
    if (!e && !b.tidalDose) continue;
    const tdyn = Math.sqrt(4 / 3 * Math.PI * sim.rad[b.index] ** 3 / sim.gm[b.index]);
    if (e) { b.tidalDose = (b.tidalDose || 0) + Math.abs(dt) / tdyn * e[1] * (b.star ? 2 : 1); if (b.tidalDose >= 1 && !hit) hit = [b, e[0].p]; }
    else b.tidalDose *= Math.exp(-Math.abs(dt) / tdyn);
  }
  if (hit) { hit[0].tidalDose = 0; disrupt(hit[0], hit[1]); }
  for (const [b, e] of stars) if (sim.bodies.includes(b)) stripStar(b, e, dt);
  buildTidalPairs();
}
// a body with no solid surface: stars and gas/ice giants (radius > 12 000 km, mean density < 2.2 g/cm³)
function gassy(b) {
  if (b.star) return true;
  if (b.blackHole || b.track) return false;
  const i = b.index, R = sim.rad[i];
  return R > 12000 && (sim.gm[i] / G_KM) / (4.18879 * R ** 3) < 2.2e12;
}
// A black hole that gets inside a body does not bounce off it, and the body does not vanish at once either.
// The hole sinks through the interior (feeling only the enclosed mass) and swallows matter at the
// Bondi-Hoyle-Lyttleton rate dM/dt = 4 pi (G M)^2 rho / (c_s^2 + v^2)^(3/2). That formula assumes the capture
// radius r_B = 2 G M / (c_s^2 + v^2) is smaller than the body; once r_B reaches the body's radius the whole body
// is falling in and the rate is limited by its free-fall time t_ff = (pi/2) sqrt(R^3 / 2G(M+m)) instead.
// So a primordial hole in the Sun is a "Hawking star" that eats it over enormous times, an Earth-mass hole
// in the Earth collapses it within about an hour, and a stellar-mass hole swallows a planet in seconds.
// Swallowed matter carries its momentum (drag: a slow hole settles at the centre). Part of the infall energy
// comes back out as heat and a hot outflow of vaporised rock / plasma.
function bhPassThrough(dt) {
  if (!dt) return;
  const adt = Math.abs(dt);
  for (const h of sim.bodies) {
    if (!h.blackHole) continue;
    const k = h.index;
    for (const b of sim.bodies) {
      if (b === h || b.blackHole || b.track || b.tde) continue; // a star being torn apart is handled by stripStar
      const j = b.index, R = sim.rad[j];
      const dx = sim.px[k] - sim.px[j], dy = sim.py[k] - sim.py[j], dz = sim.pz[k] - sim.pz[j];
      if (dx * dx + dy * dy + dz * dz > R * R) {
        if (h._inside === b) { h._inside = null; toast(`Czarna dziura ${h.name} wyleciała z obiektu ${b.name}. Pochłonęła po drodze ${fmtMass(h._ate / G_KM)} (${(h._ate / (sim.gm[j] + h._ate) * 100).toPrecision(2).replace('.', ',')}% masy)`); }
        continue;
      }
      const vx = sim.vx[k] - sim.vx[j], vy = sim.vy[k] - sim.vy[j], vz = sim.vz[k] - sim.vz[j], v2 = vx * vx + vy * vy + vz * vz;
      const cs = (b.star ? 0.5 : 0.15) * Math.sqrt(sim.gm[j] / R); // sound speed of the interior
      const rB = 2 * sim.gm[k] / (cs * cs + v2);
      if (h._inside !== b) {
        h._inside = b; h._ate = 0; b._m0bh = sim.gm[j]; b._R0bh = R;
        const tff = Math.PI / 2 * Math.sqrt(R ** 3 / (2 * (sim.gm[j] + sim.gm[k])));
        const heavy = rB >= R;
        toast(heavy
          ? `Czarna dziura ${h.name} weszła w obiekt ${b.name}. Jej zasięg przechwytywania obejmuje całe ciało, więc ${b.name} zapada się na nią w czasie swobodnego spadku (~${fmtTime(tff)}), rozgrzewając się i wyrzucając gorącą materię`
          : b.star && sim.gm[k] < 1e-6 * sim.gm[j]
            ? `Czarna dziura ${h.name} weszła w gwiazdę ${b.name}. Jest o wiele za lekka, by ją rozerwać: opada do jądra i bardzo powoli zjada gwiazdę od środka (tzw. gwiazda Hawkinga)`
            : `Czarna dziura ${h.name} weszła w obiekt ${b.name}. Przelatuje przez wnętrze, hamuje i wsysa materię od środka, a ${b.name} się nagrzewa`);
      }
      const rho = (sim.gm[j] / G_KM) / (4.18879 * R ** 3); // kg/km^3
      const tff = Math.PI / 2 * Math.sqrt(R ** 3 / (2 * (sim.gm[j] + sim.gm[k])));
      const bhl = G_KM * 4 * Math.PI * sim.gm[k] ** 2 * rho / (cs * cs + v2) ** 1.5; // GM/s
      const rate = Math.min(bhl, sim.gm[j] / tff * 1.5);
      let dGM = Math.min(rate * adt, sim.gm[j]);
      const f = dGM / (sim.gm[k] + dGM); // accreted matter moves with the host: momentum drag on the hole
      sim.vx[k] -= vx * f; sim.vy[k] -= vy * f; sim.vz[k] -= vz * f;
      // a few percent of the infalling matter is blown back out by the accretion heat
      const blow = b.star ? 0 : dGM * 0.04;
      sim.gm[k] += dGM - blow; h.GM = sim.gm[k]; sim.rad[k] = schwarzschild(sim.gm[k]); h.radius = sim.rad[k]; sim.crad[k] = h.radius * 2;
      sim.gm[j] -= dGM; b.GM = sim.gm[j]; h._ate = (h._ate || 0) + dGM;
      h._flare = Math.min(4, (h._flare || 0) + dGM / sim.gm[k] * 200);
      const lostFrac = 1 - sim.gm[j] / (b._m0bh || sim.gm[j]);
      if (!b.star) {
        // the body falls in on itself: what is left contracts toward the hole
        const Rn = (b._R0bh || R) * Math.cbrt(Math.max(1e-9, sim.gm[j] / (b._m0bh || sim.gm[j])));
        sim.rad[j] = Rn; b.radius = Rn; sim.crad[j] = Rn; sim.soft[j] = Rn * 0.8;
        b.heat = Math.max(b.heat || 0, Math.min(1.6, 0.25 + lostFrac * 3)); // accretion luminosity melts and vaporises it
        if (blow > 0) spewHot(b, h, blow, adt);
      } else b.heat = Math.max(b.heat || 0, Math.min(1.2, h._ate / (sim.gm[j] + h._ate) * 20));
      if (sim.gm[j] <= 1e-3 * sim.gm[k] || sim.rad[j] < 3 * sim.crad[k]) { // nothing meaningful left: the rest falls in
        sim.gm[k] += sim.gm[j]; h.GM = sim.gm[k]; sim.rad[k] = schwarzschild(sim.gm[k]); h.radius = sim.rad[k]; sim.crad[k] = h.radius * 2;
        addFlash(sim.pos(j), Math.max(sim.rad[j], (b._R0bh || R) * 0.6), new THREE.Color(5, 3, 2));
        const wasFocus = focus === b; detachVisual(b); sim.removeBody(b); afterStructureChange(); h._inside = null;
        if (wasFocus) { focus = h; transition = null; }
        toast(`Czarna dziura ${h.name} pochłonęła od środka obiekt ${b.name}`);
        return;
      }
    }
  }
}
// hot vapour / plasma thrown out of a body that is being eaten from inside: particles leave the surface at
// about the escape speed, so some fall back and some escape
function spewHot(b, h, gm, dt) {
  const j = b.index, R = sim.rad[j], c = sim.pos(j), v0 = sim.vel(j);
  const vesc = Math.sqrt(2 * sim.gm[j] / Math.max(R, 1e-3));
  b._spew = (b._spew || 0) + Math.min(60, dt * 4 + 2);
  const n = Math.floor(b._spew); b._spew -= n;
  if (!n) return;
  const per = gm / G_KM / n;
  for (let q = 0; q < n; q++) {
    const u = norm([Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1]);
    const sp = vesc * (0.7 + Math.random() * 0.8);
    debris.add(add(c, scale(u, R * 1.02)), add(v0, scale(u, sp)), 1, per);
  }
}
// ---------------------------------------------------------------- stellar tidal disruption (TDE)
// A star that comes within r_t = R (M_bh/M*)^(1/3) of a black hole is not blown apart at once: it is
// stretched along the line to the hole and loses its outer layers through the inner and outer Lagrange
// points over about a dynamical time (~1 h for the Sun). How much it loses depends on the penetration
// factor beta = r_t / r_p; for a Sun-like (gamma = 4/3) star hydrodynamic simulations give ~10 % at beta = 1
// and total disruption at beta >= 1.85 (Guillochon & Ramirez-Ruiz 2013, ApJ 767:25). The stripped gas
// follows its own orbit in the hole's field: roughly half is bound and comes back as a thin stream that
// feeds an accretion flare, the other half escapes as a tidal tail. The particles carry the mass, so what
// the hole swallows is added to it as it arrives.
const TDE_PARTICLES = 16000;
function stripStar(b, e, dt) {
  const i = b.index;
  if (!b.tde) {
    const p = e[0].p;
    b.tde = { p, m0: sim.gm[i], R0: sim.rad[i], tdyn: Math.sqrt(4 / 3 * Math.PI * sim.rad[i] ** 3 / sim.gm[i]), beta: 0, lost: 0, dmin: Infinity, rt0: Math.sqrt(e[0].rt2), gmP0: sim.gm[p.index] };
    sim.crad[i] = 0; // the envelope is gas: the hole flies through it instead of "hitting" a surface
    p.capR = Math.max(p.capR || 0, 0.25 * b.tde.rt0);
    toast(`${p.blackHole ? 'Czarna dziura ' : ''}${p.name} rozciąga ${b.star ? 'gwiazdę' : 'planetę'} ${b.name} (granica pływowa ${fmtDist(b.tde.rt0)}). ${b.star ? 'Gwiazda' : 'Planeta'} traci zewnętrzne warstwy gazu: spaghettyfikacja`);
  }
  const T = b.tde, p = T.p;
  if (!sim.bodies.includes(p)) { delete b.tde; sim.crad[i] = sim.rad[i]; return; }
  const rel = sub(sim.pos(i), sim.pos(p.index)), d = len(rel), rhat = scale(rel, 1 / d);
  if (d < T.dmin) { T.dmin = d; T.tPeri = simTime; }
  T.beta = Math.max(T.beta, T.R0 * Math.cbrt(sim.gm[p.index] / T.m0) / d);
  // a giant planet (polytrope n ~ 1) is far easier to unbind than a Sun-like star: total loss already at beta ~ 1
  const f = b.star ? (T.beta < 0.6 ? 0 : Math.min(1, ((T.beta - 0.6) / 1.25) ** 2)) : (T.beta < 0.5 ? 0 : Math.min(1, ((T.beta - 0.5) / 0.5) ** 2)); // fraction of the body that is lost
  // Roche-lobe overflow (Eggleton 1983): the star can only hold on to gas inside its Roche lobe around the hole,
  // r_L = d 0.49 q^(2/3) / (0.6 q^(2/3) + ln(1 + q^(1/3))), q = m / M_hole. Everything outside it is pulled off on a
  // dynamical time, so the star can never "cover" a heavier hole: it is cut down to its lobe and streams away.
  const m = sim.gm[i], q3 = Math.cbrt(m / sim.gm[p.index]);
  const rL = d * 0.49 * q3 * q3 / (0.6 * q3 * q3 + Math.log(1 + q3)), x = rL / T.R0;
  const keep = x >= 1 ? 1 : b.star ? 1 - (1 - x) ** 4 : Math.max(0, (Math.sin(Math.PI * x) - Math.PI * x * Math.cos(Math.PI * x)) / Math.PI); // mass inside r_L (Sun-like / n = 1 polytrope)
  T.fL = Math.max(T.fL || 0, 1 - keep);
  const fAll = Math.max(f, T.fL);
  const target = Math.min(fAll * T.m0, T.lost + m * 0.995);
  const tl = T.fL * T.m0 > T.lost ? 0.35 * T.tdyn : 0.7 * T.tdyn / Math.sqrt(Math.max(1, T.beta / 1.85)); // overflow goes on the dynamical time; deeper plunges shred faster
  let dm = Math.max(0, (target - T.lost) * (1 - Math.exp(-Math.abs(dt) / tl)));
  const finish = fAll > 0.98 && (m - dm) < 0.04 * T.m0;
  if (finish) dm = m;
  if (dm > 0) {
    const mp = T.m0 / TDE_PARTICLES, nP = Math.min(6000, Math.floor(dm / mp + Math.random()));
    const R = sim.rad[i], vel = sim.vel(i), vEsc = Math.sqrt(2 * m / R);
    const omega = scale(cross(rel, sub(vel, sim.vel(p.index))), 1 / (d * d)); // co-rotating with the orbit
    const stretch = 1 + (b._eps || 0);
    for (let k = 0; k < nP; k++) {
      // gas leaves through L1 (towards the hole) and L2 (away); a dying star's remnant goes along the whole axis
      const side = Math.random() < 0.5 ? -1 : 1, rr = finish ? Math.random() * stretch : stretch * (0.95 + 0.4 * Math.random());
      const off = add(scale(rhat, side * R * rr), scale(randomUnit(), R * (finish ? 0.35 : 0.22)));
      const v = add(add(vel, cross(omega, off)), add(scale(rhat, side * vEsc * 0.12 * Math.random()), scale(randomUnit(), vEsc * 0.04)));
      debris.add(add(sim.pos(i), off), v, b.star ? 1.3 + 0.3 * Math.random() : 0.12 + 0.1 * Math.random(), nP ? dm / nP : 0);
    }
    T.lost += dm;
  }
  if (finish) {
    // what fraction of the gas is bound to the hole?
    let bound = 0, tot = 0; const P = sim.pos(p.index), V = sim.vel(p.index), gmP = sim.gm[p.index];
    for (let k = 0; k < debris.n; k++) {
      if (!debris.m[k]) continue;
      const dx = debris.px[k] - P[0], dy = debris.py[k] - P[1], dz = debris.pz[k] - P[2];
      const vx = debris.vx[k] - V[0], vy = debris.vy[k] - V[1], vz = debris.vz[k] - V[2];
      tot += debris.m[k]; if ((vx * vx + vy * vy + vz * vz) / 2 - gmP / Math.sqrt(dx * dx + dy * dy + dz * dz) < 0) bound += debris.m[k];
    }
    addFlash(sim.pos(i), sim.rad[i] * 4, new THREE.Color(3, 2.6, 2.2));
    const wasFocus = focus === b;
    detachVisual(b); sim.removeBody(b); afterStructureChange();
    if (wasFocus) { focus = p; transition = null; }
    const held = bound + Math.max(0, sim.gm[p.index] - T.gmP0); // still orbiting + already swallowed
    toast(`${b.name}: całkowite rozerwanie pływowe (β = ${T.beta.toFixed(1).replace('.', ',')}). Ok. ${Math.round(held / T.m0 * 100)}% gazu zostaje przy ${p.blackHole ? 'czarnej dziurze ' : ''}${p.name} i ${p.blackHole ? 'zasila dysk akrecyjny' : 'opada na nią'}, reszta ucieka strumieniem`);
    return;
  }
  sim.gm[i] = m - dm; b.GM = sim.gm[i];
  sim.rad[i] = Math.min(T.R0 * Math.pow(sim.gm[i] / T.m0, 0.3), Math.max(rL, 0.04 * T.R0)); b.radius = sim.rad[i]; // never larger than its Roche lobe sim.soft[i] = sim.rad[i] * (b.star ? 0.5 : 0.8);
  // a partial disruption ends once the star is past the hole and has shed what it is going to lose
  if (!e && d > 1.5 * T.rt0 && target - T.lost < 0.002 * T.m0) {
    toast(`Częściowe rozerwanie pływowe (β = ${T.beta.toFixed(2).replace('.', ',')}): ${b.name}, utrata ${(T.lost / T.m0 * 100).toFixed(T.lost / T.m0 < 0.1 ? 1 : 0).replace('.', ',')}% masy`);
    delete b.tde; sim.crad[i] = sim.rad[i];
  }
}
// gas reaching the inner accretion flow adds its mass to the hole and powers the flare
debris.capR = (j) => { const b = sim.bodies[j]; return b && b.blackHole ? Math.max(sim.rad[j] * 2, b.capR || 0) : sim.rad[j]; };
function feedCaptured(simDt) {
  for (const [j, gm] of debris.captured) {
    const b = sim.bodies[j]; if (!b) continue;
    sim.gm[j] += gm; b.GM = sim.gm[j];
    if (b.blackHole) { sim.rad[j] = schwarzschild(sim.gm[j]); b.radius = sim.rad[j]; sim.crad[j] = b.radius * 2; b._flare = Math.min(4, (b._flare || 0) + gm / sim.gm[j] * 400); }
  }
  debris.captured.clear();
  if (simDt) for (const b of sim.bodies) if (b._flare) { b._flare *= Math.exp(-Math.abs(simDt) / 2e5); if (b._flare < 0.003) b._flare = 0; }
}
function disrupt(b, p) {
  const i = b.index;
  const pos = sim.pos(i), vel = sim.vel(i), m = sim.gm[i], R = sim.rad[i];
  const rel = sub(pos, sim.pos(p.index)), d = len(rel), rhat = scale(rel, 1 / d);
  const vEsc = Math.sqrt(2 * m / R);
  // the body was spinning with its orbit (tidally locked): each piece keeps v + ω × offset
  const omega = scale(cross(rel, sub(vel, sim.vel(p.index))), 1 / (d * d));
  const vAt = (off) => add(vel, cross(omega, off));
  // tidal stretch before the break-up: the body is elongated along the line to the perturber
  const stretch = 1 + Math.min(2.5, Math.cbrt(sim.gm[p.index] / m) * R / d * 1.2);
  stretchFx(b, p);
  detachVisual(b);
  const wasFocus = focus === b;
  sim.removeBody(b);
  const nb = [];
  if (b.star) {
    // tidal disruption event: about half of the star is bound and falls back onto the hole, half escapes
    sim.gm[p.index] += m * 0.5; p.GM = sim.gm[p.index];
    if (p.blackHole) { sim.rad[p.index] = schwarzschild(sim.gm[p.index]); p.radius = sim.rad[p.index]; sim.crad[p.index] = p.radius * 2; }
    const spread = Math.sqrt(2 * sim.gm[p.index] * R) / d; // velocity spread from the energy spread ΔE = GM R / d²
    for (let k = 0; k < 5000; k++) {
      const s = rnd(-1, 1), off = add(scale(rhat, s * R * stretch), scale(randomUnit(), R * 0.3));
      debris.add(add(pos, off), add(vAt(off), add(scale(rhat, s * spread), scale(randomUnit(), vEsc * 0.1))), 1.6);
    }
    addFlash(pos, R * 30, new THREE.Color(6, 5, 4));
    afterStructureChange();
    if (wasFocus) { focus = p; transition = null; }
    toast(`Rozerwanie pływowe gwiazdy (TDE): ${p.name} rozrywa ${b.name}; połowa materii opada na dziurę, reszta ucieka`);
    return;
  }
  // pieces of an already broken body (or a crowded scene) keep stretching into a stream of rubble and dust
  if (b.gen >= 1 || sim.n > 170) {
    const nP = Math.round(Math.min(2500, 300 + 2000 * Math.cbrt(m / 1e3)));
    for (let k = 0; k < nP; k++) {
      const s = rnd(-1, 1), off = add(scale(rhat, s * R * stretch * 1.5), scale(randomUnit(), R * 0.3));
      debris.add(add(pos, off), add(vAt(off), scale(randomUnit(), vEsc * 0.1)), 0.08 + 0.1 * Math.random());
    }
    afterStructureChange();
    if (wasFocus) { focus = p; transition = null; }
    return;
  }
  // a rubble chain ("string of pearls", as Shoemaker-Levy 9): pieces with a power-law size distribution,
  // laid out along the stretch axis. Each keeps the parent velocity, so the different depths in the
  // perturber's potential give them different orbital energies and the chain spreads along the orbit.
  const K = Math.max(4, Math.min(18, 190 - sim.n)), w = [];
  for (let k = 1; k <= K; k++) w.push(Math.pow(k, -3 / 2.85) * (0.7 + 0.6 * Math.random()));
  const wsum = w.reduce((a, c) => a + c, 0);
  const order = w.map((x, k) => k).sort(() => Math.random() - 0.5);
  const rho = m / R ** 3;
  // spacing: pieces must not overlap, or they would merge straight back together
  const rr = order.map((k) => Math.cbrt(m * 0.92 * w[k] / wsum / rho));
  const chain = Math.max(2 * R * stretch, rr.reduce((a, c) => a + 2.3 * c, 0));
  let xAt = -chain / 2;
  for (let q = 0; q < K; q++) {
    const k = order[q], mk = m * 0.92 * w[k] / wsum, rk = rr[q];
    xAt += 1.15 * rk; const sx = xAt; xAt += 1.15 * rk + (chain - rr.reduce((a, c) => a + 2.3 * c, 0)) / K;
    const side = cross(rhat, norm(randomUnit()));
    const off = add(scale(rhat, sx), scale(side, rk * 0.3));
    const def = { id: 'frag' + Date.now() + '_' + (++fragCounter), name: `${b.name.replace(/: fragment.*$/, '')}: fragment ${q + 1}`, type: 'custom', GM: mk, radius: rk,
      color: b.color, texture: b.def.texture, procedural: b.def.texture ? undefined : (b.def.procedural || { base: '#7a6a5a', light: '#cdbca8', dark: '#3a2e24', craters: 0.5 }) };
    nb.push(makeBody(def, add(pos, off), add(vAt(off), scale(randomUnit(), vEsc * 0.05)), { gen: (b.gen || 0) + 1, heat: 0.15 }));
  }
  for (let k = 0; k < 3000; k++) { // the remaining 8%: fine regolith and dust along the chain
    const s = rnd(-1.3, 1.3), off = add(scale(rhat, s * R * stretch), scale(randomUnit(), R * 0.4));
    debris.add(add(pos, off), add(vAt(off), scale(randomUnit(), vEsc * 0.15)), 0.05);
  }
  sim.addBodies(nb); nb.forEach(attachVisual);
  if (wasFocus) { focus = nb[Math.floor(K / 2)]; transition = null; }
  afterStructureChange();
  toast(`Rozerwanie pływowe! ${b.name} przekroczył granicę Roche'a (${fmtDist(1.69 * R * Math.cbrt(sim.gm[p.index] / m))}) przy ${p.name}`);
}

// ================================================================ focus & camera
const focusDist = (b) => b.def?.type === 'probe' ? b.radius * 5 : Math.max(b.radius * 4, 50);
function setFocus(b, keepDist = false) {
  if (!b) return;
  if (free) exitFree(true);
  if (focus && focus !== b && sim.bodies.includes(focus)) {
    transition = { from: focus, to: b, t: 0, dur: 2.2, d0: cam.dist, d1: keepDist ? cam.dist : focusDist(b),
      sep: len(sub(sim.pos(b.index), sim.pos(focus.index))) };
  } else cam.distT = keepDist ? cam.distT : focusDist(b);
  focus = b;
  cam.tilt = cam.yaw = 0; cam.oq.identity();
  buildInfo(); highlightList();
}
const ease = (s) => s < 0.5 ? 4 * s * s * s : 1 - Math.pow(-2 * s + 2, 3) / 2;

function updateCamera(dtReal) {
  if (free) { updateFreeCamera(dtReal); return; }
  if (walk) { origin = sim.pos(walk.body.index); return; }
  if (drive) { origin = sim.pos(drive.body.index); return; }
  stepZoomAnim(dtReal);
  const k = 1 - Math.exp(-dtReal * 10);
  cam.az += (cam.azT - cam.az) * k;
  cam.el += (cam.elT - cam.el) * k;
  const fi = focus.index;
  let o = sim.pos(fi);
  const R = sim.rad[fi];
  if (transition) {
    transition.t += dtReal;
    const s = Math.min(1, transition.t / transition.dur), e = ease(s);
    const from = sim.bodies.includes(transition.from) ? sim.pos(transition.from.index) : o;
    o = add(scale(from, 1 - e), scale(o, e));
    cam.dist = Math.exp(Math.log(transition.d0) * (1 - e) + Math.log(transition.d1) * e) + transition.sep * 0.8 * Math.sin(Math.PI * e);
    cam.distT = transition.d1;
    if (s >= 1) { transition = null; cam.dist = cam.distT; }
  } else {
    let ground = 0;
    if (focus.vis && focus.vis.terrain) {
      _q.copy(focus.vis.mesh.quaternion).invert();
      _a.set(Math.cos(cam.el) * Math.cos(cam.az), Math.sin(cam.el), Math.cos(cam.el) * Math.sin(cam.az)).applyQuaternion(cam.oq).applyQuaternion(_q);
      ground = Math.max(0, terrainHeightAt(focus.vis, _a.x, _a.y, _a.z) * S.relief + 0.05);
    }
    const minD = R * 1.00003 + (focus.def?.type === 'probe' ? R * 0.25 : 0.01) + ground;
    cam.distT = Math.max(cam.distT, minD);
    const a0 = Math.max(cam.dist - R, 1e-6), a1 = Math.max(cam.distT - R, 1e-6);
    cam.dist = Math.max(R + Math.exp(Math.log(a0) + (Math.log(a1) - Math.log(a0)) * k), minD);
  }
  origin = o;
  const surfQ = focus.def?.surface && focus.surfQ && focus.track && !focus.hidden ? focus.surfQ : null;
  if (surfQ) { cam.elT = Math.max(cam.elT, 0.04); cam.el = Math.max(cam.el, 0.02); } // stay above the ground around a rover
  const ce = Math.cos(cam.el);
  camera.position.set(cam.dist * ce * Math.cos(cam.az), cam.dist * Math.sin(cam.el), cam.dist * ce * Math.sin(cam.az));
  camera.up.set(0, 1, 0);
  if (surfQ) { camera.position.applyQuaternion(surfQ); camera.up.applyQuaternion(surfQ); cam.oq.identity(); }
  else { camera.position.applyQuaternion(cam.oq); camera.up.applyQuaternion(cam.oq); } // Ctrl + drag overlook: any angle, over the poles too
  camera.lookAt(0, 0, 0);
  if (cam.tilt || cam.yaw) { camera.rotateY(cam.yaw); camera.rotateX(cam.tilt); }
  const alt = Math.max(cam.dist - R, 0.005);
  camera.near = Math.min(Math.max(alt * 0.05, 0.0002), 1000);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  skyCam.quaternion.copy(camera.quaternion);
}

// ================================================================ input: mouse
let drag = null;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  closeCtx();
  canvas.setPointerCapture(e.pointerId);
  if (throwMode && e.button === 0) { startThrow(e); return; }
  document.activeElement?.blur?.();
  const look = (e.ctrlKey || e.metaKey) || free?.ship; // Ctrl = only turn the camera (never grab, select or copy a body); the ship never grabs bodies
  beginPointer(e, e.button === 0 && !walk && !drive && !look ? pickAt(e.clientX, e.clientY) : null); // on the ground a drag only turns the view, never grabs the rover or the planet
  if (look) drag.noPick = true;
});
function beginPointer(e, b) {
  drag = { x: e.clientX, y: e.clientY, moved: 0, look: e.button === 2 || e.shiftKey, button: e.button, shift: e.shiftKey,
    obj: b && e.button === 0 && !e.shiftKey && canDrag(b) ? b : null, x0: e.clientX, y0: e.clientY };
}
canvas.addEventListener('pointermove', (e) => {
  if (throwState) { moveThrow(e); return; }
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
  if (drag.obj) {
    if (!objDrag && drag.moved >= 4) startObjDrag(drag.obj, drag.x0, drag.y0);
    if (objDrag) { moveObjDrag(e.clientX, e.clientY); return; }
    return;
  }
  if (free) {
    if ((e.ctrlKey || e.metaKey) && free.ship && !trip) shipOrbit(dx, dy);
    else if ((e.ctrlKey || e.metaKey) && !trip && !free.ship) freeOrbit(dx, dy); else freeLook(dx, dy);
    return;
  }
  if (walk) { walkLook(dx, dy); return; }
  if (drive) { driveLook(dx, dy); return; }
  if ((e.ctrlKey || e.metaKey) && !drag.look) { overlook(dx, dy); return; }
  if (drag.look) {
    cam.tilt = Math.max(-1.5, Math.min(1.5, cam.tilt + dy * 0.003 * SET.mouseSens));
    cam.yaw -= dx * 0.003 * SET.mouseSens;
    return;
  }
  const R = sim.rad[focus.index];
  const f = Math.min(1, 0.25 + Math.max(cam.dist - R, 1) / R);
  cam.azT += dx * 0.005 * f * SET.mouseSens;
  cam.elT = Math.max(-1.55, Math.min(1.55, cam.elT + dy * 0.005 * f * SET.mouseSens));
});
canvas.addEventListener('pointerup', (e) => {
  if (throwState) { endThrow(e); return; }
  if (objDrag) { endObjDrag(); drag = null; return; }
  if (drag && drag.moved < 4 && throwMode && drag.button === 2) { setThrowMode(false); drag = null; return; }
  if (drag && drag.moved < 4 && !drag.noPick) {
    const b = drag.obj || pickAt(e.clientX, e.clientY);
    if (drag.button === 2 && b) openCtx(b, e.clientX, e.clientY);
    else if (drag.button === 0) clickSelect(b, drag.shift);
  }
  drag = null;
});
canvas.addEventListener('dblclick', (e) => { if (e.ctrlKey || e.metaKey || free?.ship) return; const b = pickAt(e.clientX, e.clientY); if (b) setFocus(b); });
const onWheel = (e) => {
  e.preventDefault();
  const zs = SET.zoomSens ?? 1;
  if (drive) { drive.camDist = Math.min(0.2, Math.max(0.0025, drive.camDist * Math.exp(Math.sign(e.deltaY) * (SET.invertZoom ? -1 : 1) * 0.15 * zs))); return; }
  if (walk) { walk.alt = Math.min(400, Math.max(0.0017, walk.alt * Math.exp(Math.sign(e.deltaY) * (SET.invertZoom ? -1 : 1) * 0.18 * zs))); return; }
  if (free && trip) { // during an autopilot flight the wheel moves the camera away from (or back to) the craft
    const k = Math.exp((SET.invertZoom ? -1 : 1) * Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 200) * 0.0022 * zs * 1.6);
    if (!trip.cd && k > 1) trip.cd = chaseMin(); else if (trip.cd) { trip.cd *= k; if (trip.cd < chaseMin() * 0.9) trip.cd = 0; }
    trip.cd = Math.min(trip.cd, 1e27);
    return;
  }
  if (free && (e.ctrlKey || e.metaKey) && !trip && !free.ship) { freeOrbitZoom(e.deltaY); return; }
  if (free?.ship && (e.ctrlKey || e.metaKey) && !trip) { const sh = free.ship; sh.camK = Math.min(12, Math.max(0.45, sh.camK * Math.exp((SET.invertZoom ? -1 : 1) * Math.sign(e.deltaY) * 0.12 * zs))); return; }
  if (free) { const k = Math.exp(-Math.sign(e.deltaY) * (SET.invertZoom ? -1 : 1) * 0.25 * Math.sqrt(zs)); if (free.fixed) setFreeSpeed(free.fixed * k); else { free.mult = Math.min(1e9, Math.max(1e-3, free.mult * k)); showFreeHud(); } return; }
  const R = sim.rad[focus.index];
  const alt = Math.max(cam.distT - R, 0.005);
  const big = alt > 1e12 ? 1 + 0.45 * Math.log10(alt / 1e12) : 1; // beyond a light-month every notch zooms further
  const f = Math.exp((SET.invertZoom ? -1 : 1) * Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 200) * 0.0022 * big * zs);
  cam.distT = Math.min(R + alt * f, MAX_CAM_DIST);
};
canvas.addEventListener('wheel', onWheel, { passive: false });
$('labels').addEventListener('wheel', onWheel, { passive: false });

function screenOf(i, out) {
  toThree(sub(sim.pos(i), origin), _v).project(camera);
  out.x = (_v.x * 0.5 + 0.5) * window.innerWidth;
  out.y = (-_v.y * 0.5 + 0.5) * window.innerHeight;
  out.z = _v.z;
  return out;
}
function pickAt(x, y) {
  let best = null, bd = 18;
  const s = {};
  for (const b of sim.bodies) {
    if (b.hidden) continue;
    screenOf(b.index, s);
    if (s.z > 1) continue;
    const d = Math.hypot(s.x - x, s.y - y) - (b.screenR || 0);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

// ================================================================ input: keyboard
const PLANET_KEYS = ['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
// Every shortcut goes through the bindings table (keys.js, Settings > Klawisze); Esc stays fixed.
const BINDS = {}; // action id -> [combo, combo]
let comboMap = { global: new Map(), move: new Map(), ship: new Map(), free: new Map() };
function loadBinds() {
  const own = SET.binds || {};
  for (const a of ACTIONS) BINDS[a.id] = (own[a.id] || a.def).slice(0, 2);
  comboMap = { global: new Map(), move: new Map(), ship: new Map(), free: new Map() };
  for (const a of ACTIONS) for (const c of BINDS[a.id]) if (c) comboMap[a.ctx || 'global'].set(c, a.id);
  FLY_KEYS.clear();
  for (const a of ACTIONS) if (a.ctx === 'move' || a.ctx === 'ship') for (const c of BINDS[a.id]) if (c && !c.includes('+')) FLY_KEYS.add(c);
}
const held = (id) => BINDS[id].some((c) => c && keys.has(c));
const SHIP_IDS = ['shUp', 'shDown', 'shYawL', 'shYawR', 'shRollL', 'shRollR'];
// in the ship a key that also steers does not give thrust (arrow keys steer, W/S thrust)
const heldBut = (id, ship) => BINDS[id].some((c) => c && keys.has(c) && !(ship && SHIP_IDS.some((s) => BINDS[s].includes(c))));
const keyOf = (id) => keyName(BINDS[id]?.[0] || '');
const tabClick = (t) => document.querySelector(`.tabs [data-tab=${t}]`)?.click();
const actClick = (a) => document.querySelector(`[data-act=${a}]`)?.click();
const KEY_DO = {
  pause: () => togglePause(), faster: () => setWarp(warp * 2.5), slower: () => setWarp(warp / 2.5), reverse: () => toggleReverse(),
  jumpF: () => jump(86400), jumpB: () => jump(-86400), jumpFY: () => jump(31557600), jumpBY: () => jump(-31557600), now: () => nowReset(),
  focus: () => { if (free) toggleFree(); setFocus(focus); }, follow: () => $('followBtn').click(),
  freeFly: () => { if (walk) exitWalk(); if (drive) exitDrive(true); toggleFree(); }, ship: () => toggleShip(), shAssist: () => toggleShipAssist(), walk: () => actClick('walk'),
  drive: () => { if (drive) exitDrive(false); else $('driveBtn').click(); }, lockCam: () => actClick('lock'), issCam: () => startIssCam(),
  orbits: () => toggleOpt('orbits', 'optOrbits', 'Orbity'), trails: () => toggleOpt('trails', 'optTrails', 'Ślady'), labels: () => toggleOpt('labels', 'optLabels', 'Etykiety'),
  grid: () => toggleOpt('grid', 'optGrid', 'Siatka grawitacji'), predict: () => toggleOpt('predict', 'optPredict', 'Przewidywanie toru'),
  hz: () => toggleOpt('hz', 'optHZ', 'Strefy życia'), hill: () => toggleOpt('hill', 'optHill', 'Sfera Hilla i granica Roche\'a'), vectors: () => toggleOpt('vectors', 'optVectors', 'Wektory prędkości i grawitacji'),
  constLines: () => { SET.constLines = !SET.constLines; commit(); syncSkySettings(); toast(`Gwiazdozbiory: ${SET.constLines ? 'włączone' : 'wyłączone'}`); },
  constNames: () => { SET.constNames = SET.constNames === false; commit(); syncSkySettings(); toast(`Nazwy gwiazdozbiorów: ${SET.constNames ? 'włączone' : 'wyłączone'}`); },
  skyPlanets: () => { SET.skyPlanets = SET.skyPlanets === false; commit(); syncSkySettings(); toast(`Planety na niebie: ${SET.skyPlanets ? 'włączone' : 'wyłączone'}`); },
  hideUi: () => document.body.classList.toggle('hide-ui'), rightPanel: () => setRightHidden(!rightSide.hidden), leftPanel: () => setLeftHidden(!leftSide.hidden), full: () => actClick('full'),
  throw: () => setThrowMode(!throwMode), lightPulse: () => lightPulse(focus), soundWave: () => soundWave(focus), burst: () => $('burstBtn').click(),
  delete: () => { if (selection.size) deleteBodies([...selection]); else deleteFocus(); }, dup: () => duplicateFocus(), selAll: () => selectPlaced(),
  tabObj: () => tabClick('obj'), tabAdd: () => tabClick('add'), tabCat: () => tabClick('cat'), tabScen: () => tabClick('scen'), tabTrip: () => tabClick('trip'), tabView: () => tabClick('view'),
  settings: () => { if ($('settingsOverlay').classList.contains('show')) $('settingsOverlay').classList.remove('show'); else openSettings(); },
  layout: () => toggleLayoutEdit(), undo: () => undo(), redo: () => redo(), save: () => saveFile(), open: () => $('fileInput').click(),
  real: () => realReset(), shot: () => { wantShot = true; }, help: () => { buildHelpKeys(); $('helpOverlay').classList.toggle('show'); },
};
for (let i = 0; i < 10; i++) {
  KEY_DO['goto' + i] = () => { const b = sim.bodies.find((x) => x.id === PLANET_KEYS[i]); if (b) setFocus(b); };
  KEY_DO['speed' + i] = () => setFreeSpeed(i ? FLY_PRESETS[i - 1][1] : null);
}
loadBinds();
const ANY_TIME = new Set(['save', 'open', 'help', 'shot', 'settings', 'full']); // work even while typing in a field
window.addEventListener('keydown', (e) => {
  if (keyListen) return;
  const t = e.target;
  const typing = (t.tagName === 'INPUT' && !['range', 'checkbox'].includes(t.type)) || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA';
  if (e.key === 'Escape') {
    if (walk) exitWalk(); else if (drive) exitDrive(false); else if (layout.editing) toggleLayoutEdit();
    else { if (objDrag) cancelObjDrag(); else if (selection.size || inspOpen) clearSelection(); setThrowMode(false); closeCtx(); $('helpOverlay').classList.remove('show'); $('settingsOverlay').classList.remove('show'); $('calPop').classList.remove('show'); }
    return;
  }
  const combo = comboOf(e);
  // in the ship the flight keys keep working while Ctrl is held for looking around (Ctrl+D must not copy a body, Ctrl+A select all...)
  if (!typing && (free || walk || drive) && FLY_KEYS.has(e.code) && (free?.ship || (!e.ctrlKey && !e.metaKey)) && !e.altKey) { keys.add(e.code); e.preventDefault(); return; }
  if (e.repeat && !['faster', 'slower', 'jumpF', 'jumpB', 'jumpFY', 'jumpBY'].includes(comboMap.global.get(combo))) { if (comboMap.global.has(combo)) e.preventDefault(); return; }
  const id = (free && comboMap.free.get(combo)) || comboMap.global.get(combo);
  if (!id || (typing && !ANY_TIME.has(id))) return;
  e.preventDefault();
  KEY_DO[id]?.();
});
function toggleOpt(key, id, name) { S[key] = !S[key]; $(id).checked = S[key]; applyOpts(); toast(`${name}: ${S[key] ? 'włączone' : 'wyłączone'}`); }

// ================================================================ throwing bodies
let throwMode = false, throwState = null, presetId = 'rock', withSystem = false;
const arrow = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3)),
  new THREE.LineBasicMaterial({ color: new THREE.Color(0.5, 1.6, 2.2), depthTest: false, transparent: true }));
arrow.visible = false; arrow.frustumCulled = false; arrow.renderOrder = 10; scene.add(arrow);
const ghost = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.6, 2.2), wireframe: true, transparent: true, opacity: 0.5 }));
ghost.visible = false; scene.add(ghost);

function setThrowMode(on) {
  throwMode = on;
  $('throwBtn').classList.toggle('active', on);
  $('throwBtn').querySelector('span').textContent = on ? 'Przestań stawiać' : 'Tryb rzucania';
  document.body.classList.toggle('throwing', on);
  if (on && !['add', 'cat'].includes(activeTab)) selectTab('add');
  if (!on) {
    throwState = null; arrow.visible = ghost.visible = false; withSystem = false;
    document.querySelectorAll('#presetGrid button').forEach((x) => x.classList.remove('active'));
  } else {
    document.querySelectorAll('#presetGrid button').forEach((x) => x.classList.toggle('active', x.dataset.id === presetId));
  }
  const chip = $('placeChip');
  chip.classList.toggle('show', on);
  if (on) {
    const p = currentPreset();
    chip.querySelector('b').textContent = p.name;
    const o = chip.querySelector('.orb'); o.className = 'orb ' + (p.blackHole ? 'bh' : p.star ? 'star' : 'rock'); o.style.setProperty('--c', p.color || '#aaa');
  }
}
// Point in space under the cursor, relative to the focused body (sim coordinates).
// Orbit camera: on the orbital plane through the focus (or a plane facing the camera).
// Free flight: on a plane facing the camera, at the focus' depth (or in front of you).
function rayPoint(x, y) {
  camera.updateMatrixWorld();
  const ndc = new THREE.Vector3((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1, 0.5).unproject(camera);
  const dir = ndc.sub(camera.position).normalize();
  const camDir = new THREE.Vector3(); camera.getWorldDirection(camDir);
  const f3 = toThree(sub(sim.pos(focus.index), origin), new THREE.Vector3());
  let n, P;
  if (free) {
    let depth = f3.clone().sub(camera.position).dot(camDir);
    if (!(depth > 0)) depth = Math.max(nearestSurface(origin).d * 4, 1000);
    n = camDir.clone().negate(); P = camera.position.clone().addScaledVector(camDir, depth);
  } else {
    n = Math.abs(camDir.y) > 0.2 ? new THREE.Vector3(0, 1, 0) : camDir.clone().negate(); P = f3;
  }
  const denom = dir.dot(n);
  let t = Math.abs(denom) > 1e-6 ? P.clone().sub(camera.position).dot(n) / denom : cam.dist;
  if (!(t > 0)) t = free ? P.distanceTo(camera.position) : cam.dist;
  const p = camera.position.clone().addScaledVector(dir, t).sub(f3);
  return [p.x, -p.z, p.y];
}
function startThrow(e) { const p = rayPoint(e.clientX, e.clientY); throwState = { p0: p, p1: p, x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY }; updateArrow(); }
function moveThrow(e) { throwState.p1 = rayPoint(e.clientX, e.clientY); throwState.x1 = e.clientX; throwState.y1 = e.clientY; updateArrow(); }
function updateArrow() {
  const a = arrow.geometry.attributes.position.array;
  const f3 = toThree(sub(sim.pos(focus.index), origin), new THREE.Vector3());
  a.set(toThree(throwState.p0, _v).add(f3).toArray(), 0); a.set(toThree(throwState.p1, _v).add(f3).toArray(), 3);
  arrow.geometry.attributes.position.needsUpdate = true; arrow.visible = true;
  ghost.position.copy(toThree(throwState.p0, _v).add(f3));
  const camD = free ? ghost.position.distanceTo(camera.position) : cam.dist;
  ghost.scale.setScalar(Math.max(currentPreset().radius, camD * 0.004)); ghost.visible = true;
}
function currentPreset() {
  const p = PRESETS.find((x) => x.id === presetId) || CATALOG.find((x) => x.id === presetId) || PRESETS[1];
  const mult = parseFloat($('massMult').value) || 1;
  return { ...p, GM: p.GM * mult, radius: p.blackHole ? schwarzschild(p.GM * mult) : p.radius * Math.cbrt(mult) };
}
function spawnPreset(preset, relPos, relVel, ref = focus, name) {
  addedCount++;
  const src = preset.from ? BODIES.find((d) => d.id === preset.from) : null;
  const base = preset.cat ? preset.name : preset.name.split(' (')[0];
  const nm = name || (preset.cat ? (sim.bodies.some((x) => x.name === base) ? `${base} #${addedCount}` : base) : `${base} #${addedCount}`);
  const def = src
    ? { ...src, id: 'obj' + Date.now() + '_' + addedCount, name: nm, type: 'custom', parent: undefined, locked: false, GM: preset.GM, radius: preset.radius }
    : { id: 'obj' + Date.now() + '_' + addedCount, name: nm, type: preset.star ? 'star' : 'custom',
      GM: preset.GM, radius: preset.radius, color: preset.color, star: preset.star, blackHole: preset.blackHole, agn: preset.agn, texture: preset.texture, teff: preset.teff, fx: preset.fx, brownDwarf: preset.brownDwarf, whiteDwarf: preset.whiteDwarf, spect: preset.spect,
      model: preset.model, probe: preset.probe, ...(preset.cat === 'probe' ? { type: 'probe' } : {}), ...(preset.cat === 'small' ? { type: SB_TYPE[preset.sbKind] || 'asteroid', sbKind: preset.sbKind } : {}),
      bump: !!preset.texture, procedural: preset.star ? null : (preset.procedural || { base: preset.color, light: '#d8d2c8', dark: '#3e3a36', craters: 0.7 }) };
  const b = ref ? makeBody(def, add(sim.pos(ref.index), relPos), add(sim.vel(ref.index), relVel)) : makeBody(def, relPos, relVel);
  sim.addBody(b); attachVisual(b);
  return b;
}
function endThrow() {
  const st = throwState; throwState = null;
  arrow.visible = ghost.visible = false;
  const preset = currentPreset();
  const rel = st.p0, r = len(rel) || 1;
  const vcirc = Math.sqrt(sim.gm[focus.index] / r);
  const dragPx = Math.hypot(st.x1 - st.x0, st.y1 - st.y0);
  let v;
  if ($('circular').checked) {
    let dir = norm(cross([0, 0, 1], rel));
    if (dragPx > 5 && dot(norm(sub(st.p1, st.p0)), dir) < 0) dir = scale(dir, -1);
    v = scale(dir, vcirc);
  } else v = dragPx > 3 ? scale(sub(st.p1, st.p0), vcirc / r) : [0, 0, 0];
  pushUndo('dodanie obiektu');
  const b = spawnPreset(preset, rel, v);
  if (withSystem && preset.cat === 'star') { spawnSystem(b, preset); withSystem = false; }
  afterStructureChange();
  toast(`Dodano: ${b.name}, prędkość względem ${focus.name}: ${fmtSpeed(len(v))}`);
}

// ================================================================ editing the selected body
function editBody(label, fn) {
  pushUndo(label);
  untrack(focus);
  sim.snapshot();
  fn(focus);
  sim.refresh();
  rebuildVisual(focus);
  afterStructureChange();
}
function deleteFocus() {
  if (sim.bodies.length <= 1) return;
  const b = focus;
  pushUndo('usunięcie: ' + b.name);
  const next = (b.primary && sim.bodies.includes(b.primary)) ? b.primary : sim.bodies.find((x) => x !== b);
  detachVisual(b); sim.removeBody(b);
  focus = next; transition = null;
  afterStructureChange();
  toast(`Usunięto: ${b.name}`);
}
function duplicateFocus() {
  const b = focus; if (!b) return;
  pushUndo('duplikat: ' + b.name);
  sim.snapshot();
  const off = scale(randomUnit(), b.radius * 6 + 1000);
  const def = { ...b.def, id: 'dup' + Date.now(), name: b.name + ' (kopia)', type: b.star ? 'star' : 'custom', GM: b.GM, radius: b.radius, star: b.star, blackHole: b.blackHole, W0: undefined };
  const nb = makeBody(def, add(b.pos, off), [...b.vel], { color: b.color, star: b.star, blackHole: b.blackHole });
  sim.addBody(nb); attachVisual(nb); afterStructureChange(); setFocus(nb, true);
  toast('Zduplikowano obiekt');
}
function makeStar(b) {
  b.star = true; b.blackHole = false;
  b.def = { ...b.def, type: 'star', texture: undefined, hd: undefined, atmosphere: undefined, rings: undefined, clouds: undefined, night: undefined };
  if (b.GM < SUN_GM * 0.075) b.GM = SUN_GM * 0.08; // minimum mass for hydrogen fusion
  b.radius = Math.max(b.radius, 695700 * Math.pow(b.GM / SUN_GM, 0.8));
}
function makeBH(b) {
  b.blackHole = true; b.star = false;
  b.def = { ...b.def, type: 'custom', blackHole: true, atmosphere: undefined, rings: undefined, clouds: undefined };
  b.radius = schwarzschild(b.GM);
}

// ================================================================ time
function setWarp(w) {
  warp = Math.max(WARP_MIN, Math.min(WARP_MAX, w));
  $('warpLabel').textContent = (direction < 0 ? 'wstecz, ' : '') + fmtRate(warp);
  $('warpSlider').value = Math.round(Math.log(warp / WARP_MIN) / Math.log(WARP_MAX / WARP_MIN) * 1000);
  document.querySelectorAll('#warpChips button').forEach((b) => b.classList.toggle('on', Math.abs(Math.log(+b.dataset.w / warp)) < 0.02));
}
function fmtRate(w) {
  if (w < 1.05) return 'czas rzeczywisty';
  if (w >= 999.5 * 31557600) return `${Math.round(w / 31557600).toLocaleString('pl-PL')} lat / s`;
  if (w < 60) return `${w.toFixed(w < 10 ? 1 : 0).replace('.', ',')} s / s`;
  const f = (x, d) => x.toFixed(d).replace('.', ',');
  if (w < 3600) return `${f(w / 60, w < 600 ? 1 : 0)} min / s`;
  if (w < 86400) return `${f(w / 3600, w < 36000 ? 1 : 0)} godz. / s`;
  if (w < 30 * 86400) return `${f(w / 86400, w < 864000 ? 1 : 0)} dni / s`;
  if (w < 365.25 * 86400) return `${f(w / 2629800, 1)} mies. / s`;
  return `${f(w / 31557600, w < 315576000 ? 1 : 0)} lat / s`;
}
// "1 stycznia 2026"; years before 1 CE as "p.n.e." (JavaScript counts them as 0, -1, ...)
function fmtDay(d) {
  const y = d.getFullYear();
  return y > 0 ? d.toLocaleDateString('pl-PL', { year: 'numeric', month: 'long', day: 'numeric' }) : `${d.toLocaleDateString('pl-PL', { month: 'long', day: 'numeric' })} ${(1 - y).toLocaleString('pl-PL')} p.n.e.`;
}
function fmtDayShort(d) {
  const y = d.getFullYear(), p2 = (x) => String(x).padStart(2, '0');
  return `${p2(d.getDate())}.${p2(d.getMonth() + 1)}.${y > 0 ? y : (1 - y) + ' p.n.e.'}, ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
// seconds of simulated time left before the calendar runs out in this direction
function timeRoom(sign) { return Math.max(0, (sign < 0 ? simTime + TIME_LIMIT : TIME_LIMIT - simTime) / 1000); }
function calendarEnd() {
  if (!paused) togglePause();
  toast(`Koniec kalendarza: ${DATE_OK(simTime) ? fmtDay(new Date(simTime)) : fmtYearFar(simTime)}. Odwróć bieg czasu (R) albo wybierz datę.`);
}
// the measured speed under the slider: what really passes per second, and the mode the physics is in
function showRate() {
  const el = $('rate');
  let tx = '', cls = '', tip = '';
  if (paused) { tx = 'pauza'; cls = 'paused'; }
  else if (warp > 1.05) {
    const lag = rateAvg < warp * 0.9;
    tx = `faktycznie ${fmtRate(Math.max(rateAvg, 1)).replace('czas rzeczywisty', '1 s / s')}`;
    cls = lag ? 'lag' : 'ok';
    tip = lag ? 'Komputer nie nadąża liczyć ruchu w tym tempie, więc symulacja biegnie wolniej niż ustawiono. Pomaga mniej obiektów w symulacji albo niższa rozdzielczość renderowania (zakładka Widok).' : 'Tyle czasu symulacji naprawdę mija w każdej sekundzie.';
    if (fastOn) tip += fastUltra ? ' Tryb Keplera: księżyce, planety i małe ciała krążą po dokładnych orbitach Keplera wokół swojej gwiazdy lub planety (pełne N-ciał zostaje dla gwiazd i ciał na torach otwartych lub zakłócanych).' : ' Tryb szybki: księżyce, małe ciała i planety innych gwiazd krążą po dokładnych orbitach Keplera, planety Słońca są liczone w pełni (N-ciał).';
  }
  const mode = !paused && fastOn ? (fastUltra ? 'Kepler' : 'szybki') : '';
  if (el.dataset.tx !== tx + mode + cls) {
    el.dataset.tx = tx + mode + cls;
    el.className = cls;
    el.innerHTML = tx ? `<i class="rate-dot"></i><span>${tx}</span>${mode ? `<em class="rate-mode">${mode}</em>` : ''}` : '';
  }
  el.title = tip;
}
function togglePause() { paused = !paused; $('pauseBtn').innerHTML = icon(paused ? 'play' : 'pause'); $('pauseBtn').classList.toggle('paused', paused); if (!paused && scrubbing) commitScrub(); showRate(); }
function toggleReverse() { direction *= -1; $('reverseBtn').classList.toggle('active', direction < 0); setWarp(warp); }
function jump(sec) { jumpGoal = { remaining: Math.abs(sec), sign: Math.sign(sec), total: Math.abs(sec) }; toast(`Przewijam o ${fmtTime(Math.abs(sec))} ${sec < 0 ? 'wstecz' : 'naprzód'}…`); }
// back to the real Solar System today: removes everything added or changed, ends flights, normal time speed (Ctrl+Z undoes it)
function realReset() {
  pushUndo('prawdziwy Układ Słoneczny');
  if (walk) exitWalk(); if (drive) exitDrive(true);
  if (free) exitFree(true);
  trip = null; lockT = null; jumpGoal = null;
  clearSelection();
  if (direction < 0) toggleReverse();
  if (paused) togglePause();
  setWarp(3600);
  resetToDate(new Date(), false);
  toast('Prawdziwy Układ Słoneczny na dziś: usunięto dodane obiekty i zmiany. Ctrl+Z cofa.');
}
function nowReset() { pushUndo('powrót do teraz'); resetToDate(new Date(), true); toast('Układ Słoneczny na chwilę obecną'); }
function commitScrub() { history.length = +$('histSlider').value + 1; scrubbing = false; $('histLabel').textContent = ''; }

// ================================================================ UI: list, info, tabs
function fmtNum(x) {
  if (!isFinite(x)) return '—';
  if (Math.abs(x) >= 1e5 || (x !== 0 && Math.abs(x) < 1e-3)) { const e = Math.floor(Math.log10(Math.abs(x))); return (x / 10 ** e).toFixed(2).replace('.', ',') + ' × 10' + String(e).split('').map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[c] || '⁻').join(''); }
  return x.toFixed(2).replace('.', ',');
}
function fmtDist(km) {
  if (km >= 1e9 * 9.4607e12) return (km / 9.4607e21).toFixed(km > 1e10 * 9.4607e12 ? 1 : 2).replace('.', ',') + ' mld lat św.';
  if (km >= 1e6 * 9.4607e12) return (km / 9.4607e18).toFixed(km > 1e8 * 9.4607e12 ? 0 : 2).replace('.', ',') + ' mln lat św.';
  if (km >= 0.05 * 9.4607e12) return Math.round(km / 9.4607e12) > 100 ? Math.round(km / 9.4607e12).toLocaleString('pl-PL') + ' lat św.' : (km / 9.4607e12).toFixed(2).replace('.', ',') + ' lat św.';
  if (km >= 0.1 * AU) return (km / AU).toFixed(km > 10 * AU ? 2 : 4).replace('.', ',') + ' AU';
  if (km >= 1e6) return (km / 1e6).toFixed(3).replace('.', ',') + ' mln km';
  if (km >= 1) return Math.round(km).toLocaleString('pl-PL') + ' km';
  if (km >= 1e-3) return Math.round(km * 1000) + ' m';
  if (km >= 1e-5) return (km * 1e5).toFixed(1).replace('.', ',') + ' cm';
  return (km * 1e6).toFixed(1).replace('.', ',') + ' mm';
}
function fmtMass(kg) { const e = Math.floor(Math.log10(Math.max(kg, 1))); return e < 3 ? Math.round(kg) + ' kg' : (kg / 10 ** e).toFixed(1).replace('.', ',') + '·10^' + e + ' kg'; }
function fmtSpeed(kms) { return kms >= 1 ? kms.toFixed(2).replace('.', ',') + ' km/s' : (kms * 1000).toFixed(1).replace('.', ',') + ' m/s'; }
function fmtTime(s) {
  if (!isFinite(s)) return '—';
  const f = (x, d) => x.toFixed(d).replace('.', ',');
  if (s < 3600) return f(s / 60, 1) + ' min';
  if (s < 2 * 86400) return f(s / 3600, 2) + ' godz.';
  if (s < 2 * 365.25 * 86400) return f(s / 86400, 2) + ' dni';
  return f(s / 365.25 / 86400, 2) + ' lat';
}
function fmtSci(x, unit = '') { if (!isFinite(x) || x === 0) return '—'; const ex = Math.floor(Math.log10(Math.abs(x))); return (x / 10 ** ex).toFixed(3).replace('.', ',') + ` × 10<sup>${ex}</sup> ${unit}`; }

function buildList() {
  const ul = $('bodyList'); ul.innerHTML = '';
  const q = $('search').value.trim().toLowerCase();
  const kids = new Map();
  for (const b of sim.bodies) {
    const p = b.primary;
    const key = p && !p.star && !p.blackHole ? p : null;
    if (!kids.has(key)) kids.set(key, []);
    kids.get(key).push(b);
  }
  const dist = (b) => (b.primary ? len(sub(b.pos, b.primary.pos)) : -1);
  const addItem = (b, depth) => {
    if (!q || b.name.toLowerCase().includes(q)) {
      const li = document.createElement('li');
      li.style.paddingLeft = 8 + depth * 16 + 'px';
      li.innerHTML = `<i style="background:${b.color}"></i><span></span>${b.blackHole ? '<span class="tag">BH</span>' : b.star ? '<span class="tag">GWIAZDA</span>' : b.def.type === 'probe' ? `<span class="tag">${probeById(b.def.probe)?.tag || (b.def.probe === 'roadster' ? 'AUTO' : 'SONDA')}</span>` : ''}`;
      if (b.hidden) li.classList.add('dim-li');
      li.querySelector('span').textContent = b.name;
      li.onclick = () => setFocus(b);
      li.oncontextmenu = (e) => { e.preventDefault(); openCtx(b, e.clientX, e.clientY); };
      li.dataset.id = b.id;
      ul.appendChild(li);
    }
    for (const c of (kids.get(b) || []).sort((x, y) => dist(x) - dist(y))) addItem(c, depth + 1);
  };
  const groups = new Map();
  for (const b of (kids.get(null) || []).sort((a, b) => dist(a) - dist(b))) {
    const g = b.def.listGroup;
    if (g) { if (!groups.has(g)) groups.set(g, []); groups.get(g).push(b); } else addItem(b, 0);
  }
  for (const [g, arr] of groups) {
    const open = openGroups.has(g) || !!q;
    const shown = arr.filter((b) => !q || b.name.toLowerCase().includes(q));
    if (q && !shown.length) continue;
    const h = document.createElement('li'); h.className = 'grp' + (open ? ' open' : '');
    h.innerHTML = `<span class="chev">${icon('right')}</span><span></span><span class="tag">${arr.length}</span>`;
    h.children[1].textContent = g;
    h.onclick = () => { if (openGroups.has(g)) openGroups.delete(g); else openGroups.add(g); buildList(); };
    ul.appendChild(h);
    if (open) for (const b of arr) addItem(b, 1);
  }
  $('bodyCount').textContent = sim.bodies.length;
  highlightList();
}
function highlightList() { for (const li of $('bodyList').children) li.classList.toggle('sel', !!focus && li.dataset.id === focus.id); }

const TYPES = { planet: 'Planeta', dwarf: 'Planeta karłowata', moon: 'Księżyc', custom: 'Obiekt', probe: 'Sonda kosmiczna', comet: 'Kometa', asteroid: 'Planetoida', kbo: 'Obiekt Pasa Kuipera', centaur: 'Centaur' };
function buildInfo() {
  if (!focus) return;
  $('infoType').textContent = focus.blackHole ? 'Czarna dziura' : focus.star ? 'Gwiazda' : (TYPES[focus.def.type] || 'Obiekt');
  if (document.activeElement !== $('nameInput')) $('nameInput').value = focus.name;
  fillEditor();
}
function fillEditor() {
  const i = focus.index;
  if (document.activeElement !== $('massInput')) $('massInput').value = (sim.gm[i] / G).toExponential(4);
  if (document.activeElement !== $('radiusInput')) $('radiusInput').value = +sim.rad[i].toPrecision(6);
  const p = focus.primary && sim.bodies.includes(focus.primary) ? focus.primary : null;
  $('velRef').textContent = p ? `wzgl. ${p.name}` : 'wzgl. środka masy';
  const v = p ? len(sub(sim.vel(i), sim.vel(p.index))) : len(sim.vel(i));
  if (document.activeElement !== $('velInput')) $('velInput').value = +v.toPrecision(6);
  $('toStarBtn').disabled = focus.star; $('toBHBtn').disabled = focus.blackHole;
}

function stellarFluxAt(i) {
  let F = 0;
  for (const s of sim.bodies) {
    if (!s.star || s.index === i) continue;
    const m = sim.gm[s.index] / SUN_GM;
    const L = L_SUN * Math.pow(m, m < 0.43 ? 2.3 : 4);
    const d = len(sub(sim.pos(i), sim.pos(s.index))) * 1000;
    F += L / (4 * Math.PI * d * d);
  }
  return F;
}
function updateInfo() {
  const i = focus.index;
  if (focus.def.type === 'probe') { $('driveBtn').style.display = focus.def.surface === 'mars' && DRIVABLE.has(focus.def.model) ? '' : 'none'; $('infoRows').innerHTML = probeRows(focus).map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join(''); if (!document.activeElement?.closest?.('#right')) fillEditor(); return; }
  $('driveBtn').style.display = 'none';
  const rows = [];
  const R = sim.rad[i], M = sim.gm[i] / G;
  rows.push(['Masa', fmtSci(M, 'kg')]);
  rows.push(['Promień', fmtDist(R)]);
  if (!focus.blackHole) {
    rows.push(['Gęstość', fmtNum(M / (4 / 3 * Math.PI * (R * 1000) ** 3) / 1000) + ' g/cm³']);
    rows.push(['Grawitacja', fmtNum(sim.gm[i] / (R * R) * 1000) + ' m/s²']);
  } else rows.push(['Horyzont zdarzeń', fmtDist(schwarzschild(sim.gm[i]))]);
  rows.push(['Prędkość ucieczki', fmtSpeed(Math.min(Math.sqrt(2 * sim.gm[i] / R), 299792.458))]);
  if (!focus.star && !focus.blackHole) {
    const T = tempOf(focus).T; // equilibrium + greenhouse + heat (see the structure page of the editor)
    rows.push(['Temperatura', T > 3 ? `${Math.round(T)} K (${Math.round(T - 273.15)} °C)` : '≈ 3 K']);
    const hz = R > 500 ? hzRow(i) : null; if (hz) rows.push(hz);
  }
  const sun = sim.bodies.find((b) => b.id === 'sun');
  if (sun && sun !== focus) rows.push(['Od Słońca', fmtDist(len(sub(sim.pos(i), sim.pos(sun.index))))]);
  const p = focus.primary && sim.bodies.includes(focus.primary) ? focus.primary : null;
  if (p) {
    rows.push(['Krąży wokół', p.name]);
    rows.push(['Odległość', fmtDist(len(sub(sim.pos(i), sim.pos(p.index))))]);
    rows.push(['Prędkość orbitalna', fmtSpeed(len(sub(sim.vel(i), sim.vel(p.index))))]);
    const el = focus.orbitEl;
    if (el) {
      rows.push(['Mimośród', el.e.toFixed(4).replace('.', ',')]);
      if (el.e < 1) { rows.push(['Wielka półoś', fmtDist(el.a)]); rows.push(['Okres orbitalny', fmtTime(el.period)]); }
      else rows.push(['Orbita', '<b class="warn">ucieczka (hiperboliczna)</b>']);
    }
    if (!focus.star && !focus.blackHole) rows.push(['Granica Roche\'a', fmtDist(R * Math.cbrt(2 * sim.gm[p.index] / sim.gm[i]))]);
    const rh = hillRadius(focus); if (rh > R) rows.push(['Sfera Hilla', fmtDist(rh)]);
  }
  if (focus.def.sb) {
    const sb = smallById(focus.def.sb);
    rows.push(['Orbita wokół Słońca', `${String(sb.a).replace('.', ',')} AU, okres ${sb.period < 1000 ? sb.period.toFixed(1).replace('.', ',') : Math.round(sb.period).toLocaleString('pl-PL')} lat`]);
    rows.push(['Peryhelium / aphelium', `${(sb.a * (1 - sb.e)).toFixed(2).replace('.', ',')} / ${(sb.a * (1 + sb.e)).toFixed(1).replace('.', ',')} AU`]);
    rows.push(['Nachylenie orbity', sb.i.toFixed(1).replace('.', ',') + '°']);
    if (sb.kind === 'comet') rows.push(['Następne peryhelium', nextPerihelion(sb)]);
    if (!sb.exact) rows.push(['Pozycja na orbicie', '<span class="dim">przybliżona</span>']);
    if (sb.note) rows.push(['Uwagi', `<span class="dim">${sb.note}</span>`]);
    if (!focus.track) rows.push(['Tryb', '<b class="warn">swobodny lot (fizyka)</b>']);
  }
  const pr = predictionRow(); if (pr) rows.push(pr);
  rows.push(['Wysokość kamery', fmtDist(Math.max(cam.dist - R, 0))]);
  $('infoRows').innerHTML = rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
  if (!document.activeElement?.closest?.('#right')) fillEditor();
}

let activeTab = 'obj';
function selectTab(name) {
  activeTab = name;
  if (throwMode && !['add', 'cat'].includes(name)) setThrowMode(false); // leaving the add/catalogue tabs ends placing
  if (name === 'cat' && window.__catRender) window.__catRender();
  if (name === 'trip') { renderTripList(); renderTripDetail(); syncTripSpeed(); }
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === name));
}
document.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => selectTab(b.dataset.tab); });

// editor handlers
const num = (s) => parseFloat(String(s).replace(',', '.').replace(/\s/g, ''));
$('nameInput').onchange = (e) => { const v = e.target.value.trim(); if (v) { pushUndo('zmiana nazwy'); focus.name = v; focus.label.querySelector('span').textContent = v; buildList(); } };
// mass, radius and density follow the lock chosen with the padlock buttons (see applyMRD)
$('massInput').onchange = (e) => { const v = num(e.target.value); if (v > 0) editBody('zmiana masy', (b) => applyMRD(b, 'mass', v * M_UNIT[ED.mU] * G)); else fillEditor(); };
$('radiusInput').onchange = (e) => { const v = num(e.target.value); if (v > 0) editBody('zmiana promienia', (b) => applyMRD(b, 'rad', v * R_UNIT[ED.rU])); else fillEditor(); };
document.querySelectorAll('[data-mass]').forEach((btn) => { btn.onclick = () => editBody('zmiana masy', (b) => applyMRD(b, 'mass', b.GM * +btn.dataset.mass)); });
document.querySelectorAll('[data-rad]').forEach((btn) => { btn.onclick = () => editBody('zmiana promienia', (b) => applyMRD(b, 'rad', b.radius * +btn.dataset.rad)); });
function relVelEdit(fn) {
  editBody('zmiana prędkości', (b) => {
    const p = b.primary && sim.bodies.includes(b.primary) ? b.primary : null;
    const pv = p ? p.vel : [0, 0, 0];
    b.vel = add(pv, fn(sub(b.vel, pv), p, b));
  });
}
$('velInput').onchange = (e) => { const s = num(e.target.value); if (s >= 0) relVelEdit((rv) => scale(len(rv) ? norm(rv) : [1, 0, 0], s)); };
// live sliders: drag to scale mass / radius / speed in real time (one undo step per drag)
// The slider shows the value itself on a log scale (absOf gives that value of a body); dragging it rescales the
// selected bodies by (new value / value at the start of the drag).
function liveSlider(id, label, apply, targets = () => (focus ? [focus] : []), absOf = null) {
  const el = typeof id === 'string' ? $(id) : id, out = typeof id === 'string' ? $(id + 'Val') : el.parentElement.querySelector('b');
  let base = null;
  const fmtX = (f) => (f >= 1 ? '×' + (f < 10 ? f.toFixed(2) : f.toFixed(1)) : '÷' + (1 / f < 10 ? (1 / f).toFixed(2) : (1 / f).toFixed(1))).replace('.', ',');
  const begin = () => {
    if (base) return;
    const ts = targets().filter((b) => sim.bodies.includes(b));
    if (!ts.length) return;
    pushUndo(label);
    ts.forEach(untrack);
    base = ts.map((b) => {
      const i = b.index, p = b.primary && sim.bodies.includes(b.primary) ? b.primary : null;
      return { b, gm: sim.gm[i], rad: sim.rad[i], crad: sim.crad[i], rv: p ? sub(sim.vel(i), sim.vel(p.index)) : sim.vel(i), pb: p };
    });
  };
  el.addEventListener('pointerdown', begin);
  el.addEventListener('keydown', (e) => { if (!e.ctrlKey && !e.metaKey && /^(Arrow|Page|Home|End)/.test(e.key)) begin(); });
  el.addEventListener('input', () => {
    begin();
    if (!base) return;
    const v0 = absOf ? absOf(base[0]) : 1;
    const f = absOf ? (v0 > 0 ? Math.pow(10, +el.value) / v0 : 1) : Math.pow(10, +el.value);
    for (const B of base) if (sim.bodies.includes(B.b)) { B.p = B.pb && sim.bodies.includes(B.pb) ? B.pb.index : -1; apply(B.b.index, f, B); }
    if (out) out.textContent = absOf ? '' : fmtX(f);
    fillEditor(); refreshInspector(true);
  });
  el.addEventListener('change', () => {
    if (!base) return;
    base = null; if (!absOf) el.value = 0; if (out) out.textContent = '';
    sim.snapshot(); afterStructureChange(); refreshInspector(true);
  });
}
const LIVE_MRD = (what) => (i, f, B) => {
  if (what !== 'mass' && B.b.blackHole) return;
  const o = mrdFor(B.gm, B.rad, B.b.blackHole, what, what === 'mass' ? B.gm * f : what === 'rad' ? B.rad * f : rhoOf(B.gm, B.rad) * f);
  setGMR(B.b, o.gm, o.rad);
};
const LIVE_MASS = LIVE_MRD('mass'), LIVE_RAD = LIVE_MRD('rad'), LIVE_RHO = LIVE_MRD('rho');
const LIVE_VEL = (i, f, B) => {
  const pv = B.p >= 0 ? sim.vel(B.p) : [0, 0, 0];
  const rv = len(B.rv) > 0.01 ? B.rv : scale(len(B.rv) > 0 ? norm(B.rv) : [1, 0, 0], 0.01); // from rest: start along x
  const v = add(pv, scale(rv, f));
  sim.vx[i] = v[0]; sim.vy[i] = v[1]; sim.vz[i] = v[2];
};
const ABS_MASS = (B) => B.gm / G, ABS_RAD = (B) => B.rad, ABS_RHO = (B) => rhoOf(B.gm, B.rad), ABS_VEL = (B) => Math.max(len(B.rv), 0.01);
liveSlider('massLive', 'zmiana masy', LIVE_MASS, undefined, ABS_MASS);
liveSlider('radiusLive', 'zmiana promienia', LIVE_RAD, undefined, ABS_RAD);
liveSlider('rhoLive', 'zmiana gęstości', LIVE_RHO, undefined, ABS_RHO);
liveSlider('velLive', 'zmiana prędkości', LIVE_VEL, undefined, ABS_VEL);
document.querySelectorAll('[data-vel]').forEach((btn) => { btn.onclick = () => {
  const a = btn.dataset.vel;
  relVelEdit((rv, p, b) => {
    if (a === 'stop') return [0, 0, 0];
    if (a === 'rev') return scale(rv, -1);
    if (a === 'circ' && p) {
      const r = sub(b.pos, p.pos); let h = cross(r, rv);
      if (len(h) < 1e-9) h = [0, 0, 1];
      return scale(norm(cross(norm(h), r)), Math.sqrt((p.GM + b.GM) / len(r)));
    }
    return scale(rv, +a || 1);
  });
}; });
$('toStarBtn').onclick = () => { editBody('zapalenie gwiazdy', makeStar); toast(`${focus.name} świeci jako gwiazda`); };
$('toBHBtn').onclick = () => { collapseFx(focus); editBody('zmiana w czarną dziurę', makeBH); toast(`${focus.name} zapada się w czarną dziurę`); };
$('deleteBtn').onclick = deleteFocus;
$('followBtn').onclick = () => setFocus(focus);
$('search').oninput = buildList;

// presets grid
for (const p of PRESETS) {
  const btn = document.createElement('button');
  const kind = p.blackHole ? 'bh' : p.star ? 'star' : 'rock';
  btn.innerHTML = `<span class="orb ${kind}" style="--c:${p.color}"></span><span class="nm"></span>`;
  btn.querySelector('.nm').textContent = p.name;
  btn.dataset.id = p.id;
  btn.onclick = () => {
    if (throwMode && presetId === p.id) { setThrowMode(false); return; } // click again = deselect
    presetId = p.id; withSystem = false; setThrowMode(true);
  };
  $('presetGrid').appendChild(btn);
}
$('throwBtn').onclick = () => setThrowMode(!throwMode);
$('placeCancel').onclick = () => setThrowMode(false);
$('dupBtn').onclick = () => duplicateFocus();

// ================================================================ property editor (Obiekt tab)
// Five sub-pages: general (mass/radius/density with locks, speed, actions), orbit (parent, reference plane, all six
// elements as live sliders), rotation (day length, axial tilt, synchronous rotation), structure (composition,
// temperature, albedo, greenhouse, atmosphere, rings) and appearance. Every edit is one undo step.
function aliveB(b) { return !!b && sim.bodies.includes(b); } // (the shared `alive` is declared further down)
const ED = Object.assign({ lock: 'rho', mU: 'kg', rU: 'km', aU: null, PU: null, dayU: 'h', sub: 'gen', carry: true }, loadPref('solar.editor', {}) || {});
const saveED = () => savePref('solar.editor', { lock: ED.lock, mU: ED.mU, rU: ED.rU, aU: ED.aU, PU: ED.PU, dayU: ED.dayU, carry: ED.carry });
const M_UNIT = { kg: 1, me: 5.9722e24, mj: 1.89813e27, ms: 1.98847e30 }, R_UNIT = { km: 1, re: 6371, rj: 69911, rs: 695700 };
const rhoOf = (gm, r) => gm / G * 1000 / (4 / 3 * Math.PI * (r * 1e5) ** 3); // g/cm³
const radOf = (gm, rho) => Math.cbrt(gm / G * 1000 / (4 / 3 * Math.PI * rho)) / 1e5; // km
const gmOf = (r, rho) => rho * 4 / 3 * Math.PI * (r * 1e5) ** 3 / 1000 * G;
const fmtIn = (x, d = 6) => { if (!isFinite(x)) return '∞'; const a = Math.abs(x); return (a !== 0 && (a >= 1e7 || a < 1e-3) ? x.toExponential(4) : String(+x.toPrecision(d))).replace('.', ','); };
const nonProbe = (b) => b && b.def?.type !== 'probe';

// new mass, radius or density under the lock: the locked quantity keeps its value, the edited one takes the new
// value and the third one follows (density locked: more mass makes a bigger body; radius locked: a denser one)
function mrdFor(gm, rad, bh, what, val) {
  if (bh) return what === 'mass' ? { gm: val, rad: schwarzschild(val) } : { gm, rad };
  const rho = rhoOf(gm, rad);
  const follow = ['mass', 'rad', 'rho'].find((k) => k !== what && k !== ED.lock);
  if (what === 'mass') return follow === 'rad' ? { gm: val, rad: radOf(val, rho) } : { gm: val, rad };
  if (what === 'rad') return follow === 'mass' ? { gm: gmOf(val, rho), rad: val } : { gm, rad: val };
  return follow === 'mass' ? { gm: gmOf(rad, val), rad } : { gm, rad: radOf(gm, val) };
}
function applyMRD(b, what, val) { const o = mrdFor(b.GM, b.radius, b.blackHole, what, val); b.GM = o.gm; b.radius = o.rad; }
// write mass and radius straight into the running simulation (live sliders)
function setGMR(b, gm, rad) {
  const i = b.index;
  sim.gm[i] = gm; sim.rad[i] = rad;
  sim.crad[i] = b.blackHole ? rad * 2 : b.tde ? 0 : rad;
  sim.soft[i] = b.blackHole || b.track ? 0 : rad * (b.star ? 0.5 : 0.8);
  b.GM = gm; b.radius = rad;
}

// ---- sub-pages
function showSub(name) {
  ED.sub = name;
  document.querySelectorAll('#objSeg button').forEach((x) => x.classList.toggle('active', x.dataset.sub === name));
  document.querySelectorAll('[data-pane=obj] .sub').forEach((x) => x.classList.toggle('active', x.dataset.sub === name));
  refreshEditor(true);
}
document.querySelectorAll('#objSeg button').forEach((x) => { x.onclick = () => showSub(x.dataset.sub); });
function subsFor(b) {
  const probe = b.def?.type === 'probe', solid = !b.star && !b.blackHole && !probe;
  return { gen: true, orb: true, rot: !b.blackHole && !probe, phys: solid, look: true };
}

// ---- general: mass / radius / density with locks
function syncLocks() {
  document.querySelectorAll('[data-lock]').forEach((btn) => {
    const on = btn.dataset.lock === ED.lock;
    btn.innerHTML = icon(on ? 'lock' : 'unlock'); btn.classList.toggle('on', on);
    btn.title = on ? 'Zablokowane: ta wartość się nie zmienia. Kliknij inną kłódkę, aby zablokować tamtą wartość.' : 'Zablokuj tę wartość';
    btn.closest('.field').classList.toggle('locked', on);
  });
  const follow = ['mass', 'rad', 'rho'].filter((k) => k !== ED.lock);
  const nm = { mass: 'masa', rad: 'promień', rho: 'gęstość' };
  document.querySelector('[data-pane=obj] .h4note').textContent = `stała: ${nm[ED.lock]}`; void follow;
}
document.querySelectorAll('[data-lock]').forEach((btn) => { btn.onclick = () => { ED.lock = btn.dataset.lock; saveED(); syncLocks(); }; });
$('massUnit').value = ED.mU; $('radUnit').value = ED.rU;
$('massUnit').onchange = (e) => { ED.mU = e.target.value; saveED(); fillEditor(); };
$('radUnit').onchange = (e) => { ED.rU = e.target.value; saveED(); fillEditor(); };
$('rhoInput').onchange = (e) => { const v = num(e.target.value); if (v > 0) editBody('zmiana gęstości', (b) => applyMRD(b, 'rho', v)); };
document.querySelectorAll('[data-rho]').forEach((btn) => { btn.onclick = () => editBody('zmiana gęstości', (b) => applyMRD(b, 'rho', +btn.dataset.rho)); });

// ---- orbit
function orbParent(b) { return aliveB(b.primary) ? b.primary : null; }
function orbFrame(b, p) {
  const want = ED.ref ?? (p && !p.star && !p.blackHole && poleOf(p) ? 'eq' : 'ecl');
  const P = want === 'eq' && p ? poleOf(p) : null;
  return { kind: P ? 'eq' : 'ecl', f: P ? frameFromPole(P) : ECLIPTIC };
}
function relState(b, p) { return { r: sub(sim.pos(b.index), sim.pos(p.index)), v: sub(sim.vel(b.index), sim.vel(p.index)) }; }
function curElements(b) {
  const p = orbParent(b); if (!p) return null;
  const { r, v } = relState(b, p), F = orbFrame(b, p);
  const el = stateToElements(r, v, sim.gm[b.index] + sim.gm[p.index], F.f);
  return el && { el, p, F, mu: sim.gm[b.index] + sim.gm[p.index] };
}
// the satellites of a body that should travel with it when its orbit is edited
function moonsOf(b) { return ED.carry ? sim.bodies.filter((x) => x !== b && x.primary === b && !x.track) : []; }
// place b on the orbit `el` around p; its moons keep their state relative to it
function putOnOrbit(b, p, el, mu, f) {
  const st = elementsToState(el, mu, f);
  const i = b.index, j = p.index;
  const ms = moonsOf(b).map((m) => ({ m, r: sub(sim.pos(m.index), sim.pos(i)), v: sub(sim.vel(m.index), sim.vel(i)) }));
  const P = add(sim.pos(j), st.pos), V = add(sim.vel(j), st.vel);
  if (!P.every(isFinite) || !V.every(isFinite)) return;
  sim.px[i] = P[0]; sim.py[i] = P[1]; sim.pz[i] = P[2]; sim.vx[i] = V[0]; sim.vy[i] = V[1]; sim.vz[i] = V[2];
  for (const o of ms) { const k = o.m.index, q = add(P, o.r), w = add(V, o.v); sim.px[k] = q[0]; sim.py[k] = q[1]; sim.pz[k] = q[2]; sim.vx[k] = w[0]; sim.vy[k] = w[1]; sim.vz[k] = w[2]; }
}
// one element changed from a starting set: keeps the rest, moves the mean anomaly on with the clock while dragging
function withElement(base, key, val, dtSec) {
  const el = { ...base.el };
  if (key === 'e') {
    val = Math.max(0, val);
    if (!(base.el.e < 1 && val < 1)) el.a = base.el.rp / (1 - val); // across the parabola keep the periapsis distance
    if (Math.abs(1 - val) < 1e-4) val = val < 1 ? 1 - 1e-4 : 1 + 1e-4;
    el.e = val;
  } else if (key === 'a') el.a = base.el.e < 1 ? Math.max(val, 1e-6) : -Math.abs(val);
  else if (key === 'P') { if (base.el.e >= 1 || !(val > 0)) return null; el.a = Math.cbrt(base.mu * (val / (2 * Math.PI)) ** 2); }
  else if (key === 'i') el.i = Math.max(0, Math.min(180, val));
  else el[key] = val;
  if (key !== 'M' && el.e < 1 && dtSec) el.M = (el.M + 360 * dtSec / (2 * Math.PI * Math.sqrt(el.a ** 3 / base.mu))) % 360;
  return el;
}
const EL_KEYS = ['a', 'P', 'e', 'i', 'node', 'peri', 'M'];
function aUnitAuto(a) { return Math.abs(a) > 0.05 * AU ? 'au' : 'km'; }
function PUnitAuto(P) { return P < 2 * 86400 ? 'h' : P < 2 * 365.25 * 86400 ? 'd' : 'y'; }
const P_UNIT = { h: 3600, d: 86400, y: 365.25 * 86400 };
function aScale(u, p) { return u === 'au' ? AU : u === 'r' ? (p ? sim.rad[p.index] : 1) : 1; }
function elDisplay(key, el, p) {
  if (key === 'a') { const u = ED.aU || aUnitAuto(el.a); return { v: Math.abs(el.a) / aScale(u, p), u }; }
  if (key === 'P') { const u = ED.PU || PUnitAuto(el.period); return { v: el.period / P_UNIT[u], u }; }
  return { v: el[key] };
}
let elDrag = null; // { b, base, t0 } while an element slider is held
function beginElDrag() {
  if (elDrag || !focus) return null;
  const c = curElements(focus); if (!c) return null;
  pushUndo('zmiana orbity: ' + focus.name);
  untrack(focus); moonsOf(focus).forEach(untrack);
  elDrag = { b: focus, base: c, t0: simTime };
  return elDrag;
}
function endElDrag() {
  if (!elDrag) return;
  elDrag = null; sim.snapshot(); afterStructureChange(); refreshEditor(true);
}
function commitElement(key, val) {
  const c = curElements(focus); if (!c) return;
  const el = withElement(c, key, val, 0); if (!el) return;
  pushUndo('zmiana orbity: ' + focus.name);
  untrack(focus); moonsOf(focus).forEach(untrack);
  putOnOrbit(focus, c.p, el, c.mu, c.F.f);
  sim.snapshot(); afterStructureChange(); refreshEditor(true);
}
document.querySelectorAll('#orbEls .el-row').forEach((row) => {
  const key = row.dataset.el, inp = row.querySelector('.el-in'), sl = row.querySelector('.el-sl'), live = row.querySelector('.el-live'), unit = row.querySelector('.el-unit');
  inp.onchange = () => {
    let v = num(inp.value); if (!isFinite(v)) { refreshEditor(true); return; }
    const c = curElements(focus); if (!c) return;
    if (key === 'a') v *= aScale(unit.value, c.p);
    if (key === 'P') v *= P_UNIT[unit.value];
    if ((key === 'a' || key === 'P') && !(v > 0)) { refreshEditor(true); return; }
    commitElement(key, v);
  };
  inp.onkeydown = (e) => { if (e.key === 'Enter') inp.blur(); };
  if (unit) unit.onchange = () => { if (key === 'a') ED.aU = unit.value; else ED.PU = unit.value; saveED(); refreshEditor(true); };
  if (sl) {
    sl.addEventListener('pointerdown', beginElDrag);
    sl.addEventListener('keydown', (e) => { if (/^(Arrow|Page|Home|End)/.test(e.key)) beginElDrag(); });
    sl.addEventListener('input', () => {
      const d = elDrag || beginElDrag(); if (!d || !aliveB(d.b) || !aliveB(d.base.p)) return;
      const el = withElement(d.base, key, +sl.value, (simTime - d.t0) / 1000); if (!el) return;
      putOnOrbit(d.b, d.base.p, el, d.base.mu, d.base.F.f);
      inp.value = fmtIn(+sl.value, 5);
      predVersion++;
    });
    sl.addEventListener('change', endElDrag);
  }
  if (live) { // semi-major axis: ×/÷10 around the value at the start of the drag
    live.addEventListener('pointerdown', beginElDrag);
    live.addEventListener('input', () => {
      const d = elDrag || beginElDrag(); if (!d || !aliveB(d.b) || !aliveB(d.base.p)) return;
      const el = withElement(d.base, 'a', Math.pow(10, +live.value), (simTime - d.t0) / 1000);
      putOnOrbit(d.b, d.base.p, el, d.base.mu, d.base.F.f);
      inp.value = fmtIn(Math.abs(el.a) / aScale(unit.value, d.base.p), 5);
      predVersion++;
    });
    live.addEventListener('change', endElDrag);
  }
});
function buildParentSelect() {
  const b = focus, sel = $('orbParent');
  if (document.activeElement === sel) return;
  const pos = sim.pos(b.index), cur = orbParent(b);
  const cand = sim.bodies.filter((c) => c !== b && nonProbe(c) && !c.hidden && sim.gm[c.index] > sim.gm[b.index] && !['asteroid', 'comet', 'kbo', 'centaur'].includes(c.def?.type))
    .map((c) => ({ c, d: len(sub(sim.pos(c.index), pos)) })).sort((x, y) => x.d - y.d).slice(0, 40);
  if (cur && !cand.some((x) => x.c === cur)) cand.unshift({ c: cur, d: len(sub(sim.pos(cur.index), pos)) });
  sel.innerHTML = `<option value="">Automatycznie${cur && !b.parentLock ? ` (${cur.name})` : ''}</option>` +
    cand.map(({ c, d }) => `<option value="${c.id}">${c.name.replace(/</g, '&lt;')} · ${fmtDist(d)}</option>`).join('');
  sel.value = b.parentLock && aliveB(cur) && cur.id === b.parentLock ? b.parentLock : '';
}
$('orbParent').onchange = (e) => {
  const b = focus, id = e.target.value;
  pushUndo('zmiana ciała centralnego');
  b.parentLock = id || null;
  computePrimaries(); predVersion++; buildList();
  const p = orbParent(b);
  if (p) toast(`Orbita ${b.name} liczona teraz względem: ${p.name}. „Ustaw orbitę” nada prędkość orbity kołowej.`);
  refreshEditor(true);
};
$('autoOrbitBtn').onclick = () => {
  const b = focus, p = orbParent(b); if (!p) return;
  pushUndo('orbita wokół: ' + p.name);
  untrack(b); moonsOf(b).forEach(untrack);
  const { r, v } = relState(b, p);
  let h = cross(r, v);
  if (len(h) < 1e-9 * len(r) * Math.max(len(v), 1e-9)) h = poleOf(p) || [0, 0, 1];
  let n = norm(h);
  if (Math.abs(dot(n, norm(r))) > 0.999) n = norm(cross(r, [1, 0, 0]));
  const dir = norm(cross(n, r)), vc = Math.sqrt((sim.gm[p.index] + sim.gm[b.index]) / len(r));
  const V = add(sim.vel(p.index), scale(dir, vc)), i = b.index, dv = sub(V, sim.vel(i));
  for (const m of moonsOf(b)) { const k = m.index; sim.vx[k] += dv[0]; sim.vy[k] += dv[1]; sim.vz[k] += dv[2]; }
  sim.vx[i] = V[0]; sim.vy[i] = V[1]; sim.vz[i] = V[2];
  sim.snapshot(); afterStructureChange();
  toast(`${b.name} krąży po orbicie kołowej wokół: ${p.name} (${fmtSpeed(vc)})`);
};
document.querySelectorAll('#orbRef button').forEach((x) => { x.onclick = () => { ED.ref = x.dataset.ref; refreshEditor(true); }; });
$('orbCarry').checked = ED.carry !== false;
$('orbCarry').onchange = (e) => { ED.carry = e.target.checked; saveED(); };

// ---- rotation
// The globe is drawn with its geographic north pole up; `per` < 0 means it turns backwards around that pole
// (Venus, Uranus). The spin axis shown as the tilt is the right-handed one, so Venus has 177°.
function poleOf(b) {
  if (b.spin) return b.spin.P;
  if (b._P) return b._P;
  return frames[b.def?.id]?.P || null;
}
function spinNow(b) {
  if (b.lockRot || (!b.spin && b.def.locked && b.lockRot !== false)) { const el = b.orbitEl; return { locked: true, per: el && el.e < 1 ? el.period : Infinity, P: b._P || [0, 0, 1] }; }
  if (b.spin) return { per: b.spin.per || Infinity, P: b.spin.P }; // stored 0 = not turning
  if (b.def.W0 !== undefined && frames[b.def.id]) return { per: 86400 * 360 / b.def.Wd, P: frames[b.def.id].P, real: true };
  if (b.def.spinH) return { per: b.def.spinH * 3600, P: b._P || [0, 0, 1], tumble: true };
  return { per: 86400, P: [0, 0, 1] };
}
function spinOrient(b, tMs) {
  const s = b.spin, { Q, R } = spinBasis(s.P);
  const ang = s.ph0 + (s.per ? 2 * Math.PI * ((tMs - s.t0) / 1000) / s.per : 0);
  return { P: s.P, PM: add(scale(Q, Math.cos(ang)), scale(R, Math.sin(ang))) };
}
// take over the current orientation as an editable spin, without a visible jump
function ensureSpin(b) {
  if (b.spin) return b.spin;
  const s = spinNow(b);
  const P = b._P || s.P, PM = b._PM || spinBasis(P).Q, { Q, R } = spinBasis(P);
  b.spin = { P: [...P], per: isFinite(s.per) ? s.per : 0, ph0: Math.atan2(dot(PM, R), dot(PM, Q)), t0: simTime };
  b.lockRot = false;
  return b.spin;
}
function tiltRefNormal(b) {
  const p = orbParent(b);
  if (p) { const { r, v } = relState(b, p), h = cross(r, v); if (len(h) > 0) return { N: norm(h), what: 'względem orbity' }; }
  return { N: [0, 0, 1], what: 'względem ekliptyki' };
}
function setSpin(label, fn) {
  const b = focus; pushUndo(label);
  ensureSpin(b);
  const { Q, R } = spinBasis(b.spin.P), PM = b._PM || Q; // keep the meridian where it is
  fn(b.spin, b);
  const B = spinBasis(b.spin.P), pm = norm(sub(PM, scale(b.spin.P, dot(PM, b.spin.P))));
  b.spin.ph0 = len(pm) > 1e-6 ? Math.atan2(dot(pm, B.R), dot(pm, B.Q)) : 0; b.spin.t0 = simTime;
  void Q; void R;
  refreshEditor(true);
}
function setDay(sec) { setSpin('zmiana długości doby', (s) => { s.per = sec === Infinity ? 0 : (s.per < 0 ? -1 : 1) * sec; }); }
$('dayInput').onchange = (e) => { const v = num(e.target.value); if (v > 0) setDay(v * { h: 3600, d: 86400, m: 60 }[$('dayUnit').value]); else refreshEditor(true); };
$('dayUnit').value = ED.dayU;
$('dayUnit').onchange = (e) => { ED.dayU = e.target.value; saveED(); refreshEditor(true); };
document.querySelectorAll('[data-day]').forEach((btn) => { btn.onclick = () => {
  const s = spinNow(focus), a = btn.dataset.day;
  if (a === 'stop') setDay(Infinity); else setDay(Math.abs(isFinite(s.per) ? s.per : 86400) * +a);
}; });
{ // day length slider: ×/÷10 around the value at the start of the drag
  const sl = $('dayLive'); let base = null;
  sl.addEventListener('pointerdown', () => { if (!focus || base) return; pushUndo('zmiana długości doby'); const s = ensureSpin(focus); base = { b: focus, per: s.per || 86400, PM: focus._PM }; });
  sl.addEventListener('input', () => {
    if (!base || !aliveB(base.b)) return;
    const s = base.b.spin, PM = base.b._PM || spinBasis(s.P).Q, B = spinBasis(s.P);
    s.per = (base.per < 0 ? -1 : 1) * Math.pow(10, +sl.value); s.ph0 = Math.atan2(dot(PM, B.R), dot(PM, B.Q)); s.t0 = simTime;
    refreshEditor(true);
  });
  sl.addEventListener('change', () => { base = null; refreshEditor(true); });
}
function setTilt(deg) {
  setSpin('zmiana nachylenia osi', (s, b) => {
    const { N } = tiltRefNormal(b), sgn = Math.sign(s.per || 1);
    const S = tiltAxis(N, scale(s.P, sgn), deg); // right-handed spin axis
    s.P = scale(S, sgn);
  });
}
$('tiltInput').onchange = (e) => { const v = num(e.target.value); if (v >= 0 && v <= 180) setTilt(v); else refreshEditor(true); };
document.querySelectorAll('[data-tilt]').forEach((btn) => { btn.onclick = () => setTilt(+btn.dataset.tilt); });
{
  const sl = $('tiltSl'); let held = false;
  sl.addEventListener('pointerdown', () => { if (!focus || held) return; held = true; pushUndo('zmiana nachylenia osi'); ensureSpin(focus); });
  sl.addEventListener('input', () => {
    if (!held) { setTilt(+sl.value); return; }
    const b = focus, s = b.spin, { N } = tiltRefNormal(b), sgn = Math.sign(s.per || 1), PM = b._PM || spinBasis(s.P).Q;
    s.P = scale(tiltAxis(N, scale(s.P, sgn), +sl.value), sgn);
    const B = spinBasis(s.P), pm = norm(sub(PM, scale(s.P, dot(PM, s.P))));
    s.ph0 = Math.atan2(dot(pm, B.R), dot(pm, B.Q)); s.t0 = simTime;
    $('tiltInput').value = fmtIn(+sl.value, 4);
  });
  sl.addEventListener('change', () => { held = false; refreshEditor(true); });
}
$('rotLock').onchange = (e) => {
  const b = focus; pushUndo(e.target.checked ? 'obrót synchroniczny' : 'swobodny obrót');
  if (e.target.checked) { b.lockRot = true; b.spin = null; }
  else { b.lockRot = false; const el = b.orbitEl; ensureSpin(b); b.spin.per = el && el.e < 1 ? el.period : 86400; }
  refreshEditor(true);
};
$('rotReset').onclick = () => { const b = focus; pushUndo('prawdziwy obrót: ' + b.name); b.spin = null; b.lockRot = null; refreshEditor(true); };

// ---- structure: composition, temperature, atmosphere, rings
const GH_DEFAULT = { earth: 33, venus: 505, mars: 5, titan: 12 };
const ATMOS = [
  { k: 'none', name: 'Brak' },
  { k: 'earth', name: 'Ziemska', p: 1.013, gh: 33 },
  { k: 'mars', name: 'Marsa', p: 0.0064, gh: 5 },
  { k: 'venus', name: 'Wenus', p: 92, gh: 505 },
  { k: 'titan', name: 'Tytana', p: 1.47, gh: 12 },
].filter((a) => a.k === 'none' || BODIES.find((d) => d.id === a.k)?.atmosphere);
const atmoOf = (b) => b.atmK || (b.def.atmosphere ? (ATMOS.find((a) => a.k === b.def.id) ? b.def.id : 'earth') : 'none');
function atmoScaled(k, f) {
  const a = BODIES.find((d) => d.id === k).atmosphere;
  return { ...a, rayleigh: a.rayleigh.map((x) => x * f), mie: a.mie * f, sun: a.sun };
}
function compOf(b) { return b.comp || defaultComp(b, rhoOf(sim.gm[b.index], sim.rad[b.index])); }
function tempOf(b) {
  const i = b.index;
  const F = stellarFluxAt(i), A = b.albedo ?? b.def.albedo ?? 0.3;
  const Teq = Math.pow(F * (1 - A) / (4 * 5.670374e-8), 0.25);
  const gh = b.gh ?? GH_DEFAULT[b.def.id] ?? 0, extra = b.tAdd || 0;
  const flash = Math.max(0, (b.heat || 0) - (b.heatHold || 0)) * 1500; // impacts, tides, accretion
  return { Teq, gh, extra, flash, A, T: Math.max(2.7, Teq + gh + extra + flash) };
}
function setTemp(target) {
  const b = focus; pushUndo('zmiana temperatury');
  if (target === null) { b.tAdd = 0; b.heatHold = 0; }
  else {
    const t = tempOf(b);
    b.tAdd = Math.max(2.7, target) - t.Teq - t.gh - t.flash;
    b.heatHold = Math.max(0, Math.min(1.6, (target - 900) / 1500)); // above ~900 K rock glows; molten from ~1500 K
    b.heat = Math.max(b.heat || 0, b.heatHold); b.heat0 = null;
  }
  refreshEditor(true);
}
$('tempInput').onchange = (e) => { const v = num(e.target.value); if (v > 0) setTemp(v); else refreshEditor(true); };
document.querySelectorAll('[data-temp]').forEach((btn) => { btn.onclick = () => setTemp(btn.dataset.temp === 'reset' ? null : +btn.dataset.temp); });
// composition sliders change the density; the body keeps its radius unless the radius is locked (then the mass stays)
function compRows() {
  const box = $('compRows');
  box.innerHTML = COMP.map((c) => `<div class="el-row comp-row" data-comp="${c.k}"><label><i style="background:${c.c}"></i>${c.name}</label><input type="text" class="el-in"><span class="unit unit-box">%</span><input type="range" class="el-sl" min="0" max="100" step="0.5"></div>`).join('');
  box.querySelectorAll('.comp-row').forEach((row) => {
    const key = row.dataset.comp, sl = row.querySelector('.el-sl'), inp = row.querySelector('.el-in');
    let base = null;
    const begin = () => { if (base || !focus) return; pushUndo('zmiana składu'); untrack(focus); base = { b: focus, comp: compOf(focus), gm: sim.gm[focus.index], rad: sim.rad[focus.index] }; };
    const apply = (pct) => {
      const b = base.b; if (!aliveB(b)) return;
      const comp = setFraction(base.comp, key, pct / 100);
      const rho = rhoOf(base.gm, base.rad) * mixRho(comp) / mixRho(base.comp);
      const keepMass = ED.lock === 'mass';
      setGMR(b, keepMass ? base.gm : gmOf(base.rad, rho), keepMass ? radOf(base.gm, rho) : base.rad);
      b.comp = comp; predVersion++;
    };
    sl.addEventListener('pointerdown', begin);
    sl.addEventListener('input', () => { begin(); apply(+sl.value); refreshEditor(true); });
    sl.addEventListener('change', () => { base = null; sim.snapshot(); afterStructureChange(); });
    inp.onchange = () => { const v = num(inp.value); if (!(v >= 0 && v <= 100)) { refreshEditor(true); return; } begin(); apply(v); base = null; sim.snapshot(); afterStructureChange(); };
  });
}
compRows();
$('atmoSeg').innerHTML = ATMOS.map((a) => `<button data-atmo="${a.k}">${a.name}</button>`).join('');
function setAtmo(k, f) {
  const b = focus, preset = ATMOS.find((a) => a.k === k);
  editBody(k === 'none' ? 'usunięcie atmosfery' : 'atmosfera: ' + preset.name, (x) => {
    x.atmK = k; x.atmF = k === 'none' ? 1 : f;
    x.def = { ...x.def, atmosphere: k === 'none' ? undefined : atmoScaled(k, x.atmF) };
    x.gh = k === 'none' ? 0 : Math.round(preset.gh * Math.pow(x.atmF, 0.4)); // a thicker atmosphere traps more heat
  });
  void b;
}
document.querySelectorAll('#atmoSeg button').forEach((x) => { x.onclick = () => setAtmo(x.dataset.atmo, focus.atmK === x.dataset.atmo ? focus.atmF || 1 : 1); });
$('ringOn').onchange = (e) => {
  const on = e.target.checked;
  editBody(on ? 'dodanie pierścieni' : 'usunięcie pierścieni', (x) => {
    const sat = BODIES.find((d) => d.id === 'saturn').rings, R = x.def.radius || x.radius;
    x.def = { ...x.def, rings: on ? { ...sat, inner: R * 1.4, outer: R * 2.4 } : undefined };
  });
};
// the plain number rows of the structure page: albedo, greenhouse, air density, ring edges
const PP = {
  albedo: { get: (b) => tempOf(b).A, set: (b, v) => { b.albedo = Math.max(0, Math.min(1, v)); }, label: 'zmiana albedo', live: true },
  gh: { get: (b) => tempOf(b).gh, set: (b, v) => { b.gh = Math.max(0, v); }, label: 'zmiana efektu cieplarnianego', live: true },
  atmo: { get: (b) => Math.log10(b.atmF || 1), shown: (b) => (ATMOS.find((a) => a.k === atmoOf(b))?.p || 0) * (b.atmF || 1), parse: (b, v) => Math.log10(v / (ATMOS.find((a) => a.k === atmoOf(b))?.p || 1)),
    commit: (b, v) => setAtmo(atmoOf(b), Math.pow(10, Math.max(-2, Math.min(2, v)))) },
  ringIn: { get: (b) => b.def.rings ? b.def.rings.inner / b.def.radius : 0, commit: (b, v) => editBody('zmiana pierścieni', (x) => { const r = x.def.rings; x.def = { ...x.def, rings: { ...r, inner: Math.max(1.02, Math.min(v, r.outer / x.def.radius - 0.05)) * x.def.radius } }; }) },
  ringOut: { get: (b) => b.def.rings ? b.def.rings.outer / b.def.radius : 0, commit: (b, v) => editBody('zmiana pierścieni', (x) => { const r = x.def.rings; x.def = { ...x.def, rings: { ...r, outer: Math.max(v, r.inner / x.def.radius + 0.05) * x.def.radius } }; }) },
};
document.querySelectorAll('[data-pp]').forEach((row) => {
  const k = row.dataset.pp, d = PP[k], sl = row.querySelector('.el-sl'), inp = row.querySelector('.el-in');
  let held = false;
  sl.addEventListener('pointerdown', () => { if (d.live && !held) { held = true; pushUndo(d.label); } });
  sl.addEventListener('input', () => {
    const b = focus; if (!b) return;
    if (d.live) { if (!held) { held = true; pushUndo(d.label); } d.set(b, +sl.value); refreshEditor(true); }
    else inp.value = fmtIn(d.shown ? d.shown({ ...b, atmF: Math.pow(10, +sl.value) }) : +sl.value, 3);
  });
  sl.addEventListener('change', () => { if (d.live) held = false; else d.commit(focus, +sl.value); });
  inp.onchange = () => {
    const b = focus; let v = num(inp.value); if (!isFinite(v)) { refreshEditor(true); return; }
    if (d.parse) v = d.parse(b, v);
    if (d.live) { pushUndo(d.label); d.set(b, v); refreshEditor(true); } else d.commit(b, v);
  };
});

// ---- refresh: the visible page only, never a field that is being typed in or a slider that is held
function setVal(el, v) { if (el && document.activeElement !== el) el.value = v; }
function rowsHtml(rows) { return rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join(''); }
function refreshEditor(force) {
  const b = focus; if (!b || !b.vis) return;
  if (!force && activeTab !== 'obj') return;
  const subs = subsFor(b);
  document.querySelectorAll('#objSeg button').forEach((x) => { x.style.display = subs[x.dataset.sub] ? '' : 'none'; });
  if (!subs[ED.sub]) { showSub('gen'); return; }
  const i = b.index;
  if (ED.sub === 'gen') {
    const bh = b.blackHole, probe = b.def.type === 'probe';
    document.querySelector('[data-q=rad]').style.display = bh ? 'none' : '';
    document.querySelector('[data-q=rho]').style.display = bh || probe ? 'none' : '';
    document.querySelectorAll('[data-lock]').forEach((x) => { x.style.display = bh || probe ? 'none' : ''; });
    $('diamNote').textContent = bh ? '' : `śr. ${fmtDist(sim.rad[i] * 2)}`;
    setVal($('rhoInput'), fmtIn(rhoOf(sim.gm[i], sim.rad[i]), 4));
    $('burstBtn').disabled = b.star || bh || probe;
    $('moonsBtn').disabled = b.star || bh || probe || sim.rad[i] < 50;
    $('planetsBtn').disabled = !(b.star || bh);
    $('moonsBtn').style.display = b.star || bh ? 'none' : ''; $('planetsBtn').style.display = b.star || bh ? '' : 'none';
    $('ringsBtn').disabled = b.star || bh || probe;
    $('ringsBtn').querySelector('span').textContent = b.def.rings ? 'Usuń pierścienie' : 'Pierścienie';
  } else if (ED.sub === 'orb') {
    const c = curElements(b), p = c?.p;
    buildParentSelect();
    $('autoOrbitBtn').disabled = !p;
    const canEq = !!(p && poleOf(p));
    document.querySelectorAll('#orbRef button').forEach((x) => {
      x.classList.toggle('active', x.dataset.ref === (c ? c.F.kind : 'ecl'));
      if (x.dataset.ref === 'eq') { x.disabled = !canEq; x.textContent = p && canEq ? `Równik: ${p.name}` : 'Równik ciała'; }
    });
    $('orbEls').classList.toggle('off', !c);
    $('orbHint').textContent = !p ? 'To ciało niczego nie okrąża (jest najcięższe w swoim otoczeniu). Wybierz poniżej ciało, wokół którego ma krążyć.'
      : c.el.e >= 1 ? `Tor otwarty (hiperbola): ${b.name} ucieka od ${p.name}. Zmniejsz mimośród poniżej 1, aby go związać.`
        : 'Przeciągaj suwaki, aby zmieniać orbitę na żywo. Każda zmiana to jeden krok cofania (Ctrl+Z).';
    for (const row of document.querySelectorAll('#orbEls .el-row')) {
      const key = row.dataset.el, inp = row.querySelector('.el-in'), sl = row.querySelector('.el-sl'), unit = row.querySelector('.el-unit');
      if (!c) { setVal(inp, '—'); continue; }
      const held = elDrag && document.activeElement === sl;
      const d = elDisplay(key, c.el, p);
      if (unit && document.activeElement !== unit) unit.value = d.u;
      const hyper = c.el.e >= 1;
      row.classList.toggle('off', hyper && (key === 'P' || key === 'M'));
      if (!held) setVal(inp, hyper && key === 'P' ? '∞' : fmtIn(d.v, 6));
      if (sl && !held) sl.value = d.v;
      const lv = row.querySelector('.el-live'); if (lv && document.activeElement !== lv) lv.value = Math.log10(Math.abs(c.el.a));
    }
    if (c) {
      const el = c.el, { r, v } = relState(b, p);
      const rows = [['Odległość teraz', fmtDist(len(r))], ['Prędkość względem ' + p.name, fmtSpeed(len(v))], [el.e < 1 ? 'Perycentrum / apocentrum' : 'Perycentrum', el.e < 1 ? `${fmtDist(el.rp)} / ${fmtDist(el.ra)}` : fmtDist(el.rp)]];
      if (el.rp < sim.rad[p.index] + sim.rad[i]) rows.push(['Uwaga', `<b class="warn">orbita przecina ${p.name}: zderzenie</b>`]);
      const rh = aliveB(p.primary) ? hillRadius(p) : 0;
      if (rh > 0 && el.e < 1 && el.ra > rh * 0.5) rows.push(['Stabilność', `<b class="warn">apocentrum poza połową sfery Hilla ${p.name} (${fmtDist(rh)})</b>`]);
      $('orbRows').innerHTML = rowsHtml(rows);
    } else $('orbRows').innerHTML = '';
  } else if (ED.sub === 'rot') {
    const s = spinNow(b), { N, what } = tiltRefNormal(b);
    const S = scale(s.P, Math.sign(s.per || 1)), tilt = angleDeg(S, N);
    const per = Math.abs(s.per), u = $('dayUnit').value;
    setVal($('dayInput'), isFinite(per) ? fmtIn(per / { h: 3600, d: 86400, m: 60 }[u], 6) : '∞');
    if (isFinite(per) && per > 0) setVal($('dayLive'), Math.log10(per));
    setVal($('tiltInput'), fmtIn(tilt, 4)); if (document.activeElement !== $('tiltSl')) $('tiltSl').value = tilt;
    $('tiltRef').textContent = what;
    $('rotLock').checked = !!s.locked;
    const off = !!s.locked;
    $('dayInput').disabled = $('dayLive').disabled = $('tiltInput').disabled = $('tiltSl').disabled = off;
    document.querySelectorAll('[data-day],[data-tilt]').forEach((x) => { x.disabled = off; });
    $('rotHint').textContent = s.locked ? `Obrót synchroniczny: ${b.name} obraca się raz na obieg i zwraca zawsze tę samą stronę do ${orbParent(b)?.name || 'ciała centralnego'}.`
      : s.real && !b.spin ? 'Teraz: prawdziwy obrót według IAU. Zmiana doby lub osi zastąpi go Twoimi wartościami.' : 'Doba i nachylenie osi zmieniają obrót kuli na żywo.';
    const rows = [['Kierunek obrotu', !isFinite(per) ? 'brak obrotu' : tilt > 90 ? 'wsteczny' : 'prosty'], ['Prędkość na równiku', isFinite(per) ? fmtSpeed(2 * Math.PI * sim.rad[i] / per) : '0 m/s']];
    if (isFinite(per) && per > 0) { const g = sim.gm[i] / sim.rad[i] ** 2, w = 2 * Math.PI / per, cf = w * w * sim.rad[i]; rows.push(['Siła odśrodkowa / grawitacja', fmtNum(cf / g * 100) + ' %' + (cf > g ? ' <b class="warn">rozpada się</b>' : '')]); }
    $('rotRows').innerHTML = rowsHtml(rows);
    $('rotReset').style.display = b.spin || b.lockRot != null ? '' : 'none';
  } else if (ED.sub === 'phys') {
    const comp = compOf(b);
    $('compNote').textContent = comp.known && !b.comp ? 'szacunek z literatury' : b.comp ? 'Twoje wartości' : 'szacunek z gęstości';
    $('compBar').innerHTML = COMP.map((c) => `<i style="width:${(comp[c.k] * 100).toFixed(2)}%;background:${c.c}" title="${c.name}"></i>`).join('');
    for (const row of document.querySelectorAll('.comp-row')) {
      const k = row.dataset.comp, sl = row.querySelector('.el-sl');
      setVal(row.querySelector('.el-in'), fmtIn(comp[k] * 100, 3));
      if (document.activeElement !== sl) sl.value = comp[k] * 100;
    }
    const t = tempOf(b);
    $('tempRows').innerHTML = rowsHtml([['Od gwiazd (równowagowa)', `${Math.round(t.Teq)} K`], ['Efekt cieplarniany', `+${Math.round(t.gh)} K`],
      ...(t.extra ? [['Ciepło wewnętrzne (Twoje)', `${t.extra > 0 ? '+' : ''}${Math.round(t.extra)} K`]] : []), ...(t.flash > 1 ? [['Po zderzeniu / pływach', `+${Math.round(t.flash)} K`]] : []),
      ['Powierzchnia', `<b>${Math.round(t.T)} K (${Math.round(t.T - 273.15)} °C)</b>${t.T > 1500 ? ' · stopiona' : t.T > 273 && t.T < 373 && atmoOf(b) !== 'none' ? ' · ciekła woda możliwa' : ''}`]]);
    setVal($('tempInput'), String(Math.round(t.T)));
    const ak = atmoOf(b);
    document.querySelectorAll('#atmoSeg button').forEach((x) => x.classList.toggle('active', x.dataset.atmo === ak));
    for (const row of document.querySelectorAll('[data-pp]')) {
      const k = row.dataset.pp, d = PP[k], sl = row.querySelector('.el-sl');
      const off = (k === 'atmo' && ak === 'none') || ((k === 'ringIn' || k === 'ringOut') && !b.def.rings);
      row.classList.toggle('off', off);
      if (off) { setVal(row.querySelector('.el-in'), '—'); continue; }
      if (document.activeElement !== sl) sl.value = d.get(b);
      setVal(row.querySelector('.el-in'), fmtIn(d.shown ? d.shown(b) : d.get(b), k === 'gh' ? 4 : 3));
    }
    $('ringOn').checked = !!b.def.rings;
  }
}
// the general page keeps the old fill (mass, radius, speed) and adds units, density and locks
{ const orig = fillEditor; fillEditor = function () {
  orig();
  const i = focus.index;
  setVal($('massInput'), fmtIn(sim.gm[i] / G / M_UNIT[ED.mU], 6));
  setVal($('radiusInput'), fmtIn(sim.rad[i] / R_UNIT[ED.rU], 6));
  const p = aliveB(focus.primary) ? focus.primary : null;
  const vv = p ? len(sub(sim.vel(i), sim.vel(p.index))) : len(sim.vel(i));
  setVal($('velInput'), fmtIn(vv, 6));
  setVal($('massLive'), Math.log10(sim.gm[i] / G)); setVal($('radiusLive'), Math.log10(sim.rad[i]));
  setVal($('rhoLive'), Math.log10(rhoOf(sim.gm[i], sim.rad[i]))); setVal($('velLive'), Math.log10(Math.max(vv, 0.01)));
}; }
{ const orig = buildInfo; buildInfo = function () { orig(); syncLocks(); refreshEditor(true); }; }
{ const orig = updateInfo; updateInfo = function () { orig(); if (!elDrag) refreshEditor(false); }; }
syncLocks();
showSub(ED.sub === 'look' || !ED.sub ? 'gen' : ED.sub);

// ---- actions
// Break the body into fragments that fly apart faster than its escape speed, plus a cloud of fine debris.
function explodeBody(b) {
  if (!aliveB(b) || b.star || b.blackHole || b.def.type === 'probe') return;
  pushUndo('rozbicie: ' + b.name);
  untrack(b); sim.snapshot();
  const m = b.GM, R = b.radius, pos = [...b.pos], vel = [...b.vel], vEsc = Math.sqrt(2 * m / R);
  const K = Math.max(6, Math.min(14, 190 - sim.n)), w = [];
  for (let k = 1; k <= K; k++) w.push(Math.pow(k, -3 / 2.85) * (0.7 + 0.6 * Math.random()));
  const wsum = w.reduce((a, c) => a + c, 0), rho = m / R ** 3, nb = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let k = 0; k < K; k++) {
    const mk = m * 0.85 * w[k] / wsum, rk = Math.cbrt(mk / rho);
    const z = 1 - 2 * (k + 0.5) / K, rr = Math.sqrt(1 - z * z), ph = k * golden;
    const dir = norm(add([rr * Math.cos(ph), rr * Math.sin(ph), z], scale(randomUnit(), 0.15)));
    const off = scale(dir, R * 2 + rk);
    const def = { id: 'frag' + Date.now() + '_' + (++fragCounter), name: `${b.name}: odłamek ${k + 1}`, type: 'custom', GM: mk, radius: rk, color: b.color,
      texture: b.def.texture, procedural: b.def.texture ? undefined : (b.def.procedural || { base: '#7a6a5a', light: '#cdbca8', dark: '#3a2e24', craters: 0.5 }) };
    nb.push(makeBody(def, add(pos, off), add(vel, add(scale(dir, vEsc * (1.15 + 0.6 * Math.random())), scale(randomUnit(), vEsc * 0.08))), { gen: (b.gen || 0) + 1, heat: 0.7 }));
  }
  for (let k = 0; k < 4000; k++) { const d = randomUnit(); debris.add(add(pos, scale(d, R * (0.5 + 1.5 * Math.random()))), add(vel, scale(d, vEsc * (0.8 + 1.4 * Math.random()))), 0.06 + 0.1 * Math.random()); }
  addFlash(pos, R * 25, new THREE.Color(6, 4, 2.5));
  const wasFocus = focus === b;
  detachVisual(b); sim.removeBody(b);
  sim.addBodies(nb); nb.forEach(attachVisual);
  if (wasFocus) { focus = nb[0]; transition = null; cam.distT = Math.max(cam.distT, R * 12); }
  afterStructureChange();
  toast(`${b.name} rozbity na ${K} odłamków i chmurę pyłu (prędkość ucieczki ${fmtSpeed(vEsc)})`);
}
// A sphere of light leaving the body at c, fixed in space where it was sent from; the label shows light travel time.
const pulseMat = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  uniforms: { uC: { value: new THREE.Color(0.75, 0.88, 1) }, uA: { value: 1 } },
  vertexShader: `#include <common>
    #include <logdepthbuf_pars_vertex>
    varying vec3 vN; varying vec3 vV;
    void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
      #include <logdepthbuf_vertex>
    }`,
  fragmentShader: `#include <logdepthbuf_pars_fragment>
    uniform vec3 uC; uniform float uA; varying vec3 vN; varying vec3 vV;
    void main() {
      #include <logdepthbuf_fragment>
      float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
      gl_FragColor = vec4(uC * (0.035 + 0.9 * pow(f, 4.0)) * uA, 1.0);
    }`,
});
const PULSE_GEO = new THREE.SphereGeometry(1, 96, 48);
function lightPulse(b) {
  if (!aliveB(b)) return;
  if (pulses.length >= 4) removePulse(pulses[0]);
  const mesh = new THREE.Mesh(PULSE_GEO, pulseMat()); mesh.frustumCulled = false; mesh.renderOrder = 5;
  scene.add(mesh);
  const el = document.createElement('div'); el.className = 'pulse-label'; $('labels').appendChild(el);
  pulses.push({ p0: [...sim.pos(b.index)], t0: simTime, r0: sim.rad[b.index], mesh, el, name: b.name });
  toast(`Błysk światła z: ${b.name}. Sfera rośnie z prędkością światła w czasie symulacji (przyspiesz czas, aby ją zobaczyć).`);
}
function removePulse(p) { scene.remove(p.mesh); p.mesh.material.dispose(); p.el.remove(); pulses.splice(pulses.indexOf(p), 1); }
const _pv = new THREE.Vector3(), _pr = new THREE.Vector3();
function updatePulses() {
  for (const p of [...pulses]) {
    const dt = (simTime - p.t0) / 1000, R = p.r0 + dt * C_KMS;
    if (dt < 0 || R > 3e15) { removePulse(p); continue; } // went back before the flash, or past ~300 light years
    toThree(sub(p.p0, origin), p.mesh.position); p.mesh.scale.setScalar(Math.max(R, 1e-3));
    const camD = camera.position.distanceTo(p.mesh.position);
    p.mesh.material.uniforms.uA.value = Math.min(1, Math.max(0.15, 3 * R / Math.max(camD, 1)));
    _pr.setFromMatrixColumn(camera.matrixWorld, 1); // label at the top edge of the sphere as seen from the camera
    _pv.copy(p.mesh.position).addScaledVector(_pr, R).project(camera);
    const vis = _pv.z < 1 && Math.abs(_pv.x) < 1.2 && Math.abs(_pv.y) < 1.2;
    p.el.style.display = vis ? '' : 'none';
    if (vis) {
      p.el.style.transform = `translate(${((_pv.x + 1) / 2 * window.innerWidth).toFixed(1)}px, ${((1 - _pv.y) / 2 * window.innerHeight).toFixed(1)}px) translate(-50%, -150%)`;
      if (frame % 6 === 0) p.el.textContent = `światło z ${p.name}: ${fmtTime(Math.max(dt, 0))} · ${fmtDist(R)}`;
    }
  }
}
function clearPulses() { while (pulses.length) removePulse(pulses[0]); }
// a few moons on circular orbits in the equatorial plane, between the Roche limit and a third of the Hill sphere
function addMoons(b) {
  if (!aliveB(b) || b.star || b.blackHole) return;
  const i = b.index, R = sim.rad[i], rh = hillRadius(b);
  const aMin = Math.max(3 * R, rocheLimit(b) * 1.4), aMax = rh > 0 ? rh * 0.33 : 120 * R;
  if (aMax < aMin * 1.6) { toast(`${b.name} ma za małą sferę Hilla (${fmtDist(rh)}), aby utrzymać księżyce`); return; }
  pushUndo('księżyce dla: ' + b.name);
  const P = poleOf(b) || [0, 0, 1], { Q, R: Rb } = spinBasis(norm(P));
  const N = 3, have = sim.bodies.filter((x) => x.name.startsWith(b.name + ' ')).length;
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'];
  const PAL = [['#8c8580', '#cfc8c0', '#45403c'], ['#9a7d62', '#d8c0a0', '#4a3a2c'], ['#a9b4bf', '#e6eef5', '#56606a'], ['#7d6f60', '#bfb2a0', '#3a332c']];
  for (let k = 0; k < N; k++) {
    const a = aMin * Math.pow(aMax / aMin, (k + 0.3 + 0.4 * Math.random()) / N);
    const r = Math.max(5, Math.min(2600, R * (0.03 + 0.09 * Math.random()))), rho = 1.8 + Math.random() * 1.6;
    const gm = gmOf(r, rho), th = Math.random() * 2 * Math.PI, inc = (Math.random() - 0.5) * 0.06;
    const u = add(scale(Q, Math.cos(th)), scale(Rb, Math.sin(th))), up = norm(P);
    const rel = scale(norm(add(u, scale(up, inc))), a), vdir = norm(cross(up, u)), pal = PAL[(have + k) % PAL.length];
    const vrel = scale(vdir, Math.sqrt((sim.gm[i] + gm) / a));
    spawnPreset({ id: 'moonlet', name: 'Księżyc', GM: gm, radius: r, color: pal[1], procedural: { base: pal[0], light: pal[1], dark: pal[2], craters: 0.8 } }, rel, vrel, b, `${b.name} ${ROMAN[(have + k) % ROMAN.length]}`);
  }
  afterStructureChange();
  toast(`Dodano ${N} księżyce wokół: ${b.name}`);
}
// a planetary system: rocky planets inside the snow line, giants outside, roughly evenly spaced in log distance
function addPlanets(s) {
  if (!aliveB(s) || !(s.star || s.blackHole)) return;
  const i = s.index, m = sim.gm[i] / SUN_GM, L = s.blackHole ? 1 : Math.pow(m, m < 0.43 ? 2.3 : 4);
  const rh = hillRadius(s), snow = 2.7 * AU * Math.sqrt(L);
  let a = Math.max(0.35 * AU * Math.sqrt(L), sim.rad[i] * 8, s.blackHole ? sim.rad[i] * 1e4 : 0);
  pushUndo('planety dla: ' + s.name);
  const P = poleOf(s) || [0, 0, 1], { Q, R: Rb } = spinBasis(norm(P)), up = norm(P);
  const have = sim.bodies.filter((x) => x.name.startsWith(s.name + ' ') && x.primary === s).length, letters = 'bcdefghijklmnop';
  let n = 0;
  for (let k = 0; k < 6; k++) {
    if (rh > 0 && a > rh * 0.3) break;
    const rocky = a < snow, src = rocky ? ['mars', 'earth', 'venus'][Math.floor(Math.random() * 3)] : ['jupiter', 'saturn', 'neptune'][Math.floor(Math.random() * 3)];
    const pr = PRESETS.find((x) => x.id === src), f = rocky ? 0.4 + Math.random() * 1.8 : 0.3 + Math.random() * 1.4;
    const gm = pr.GM * f, th = Math.random() * 2 * Math.PI, inc = (Math.random() - 0.5) * 0.05;
    const u = add(scale(Q, Math.cos(th)), scale(Rb, Math.sin(th)));
    const rel = scale(norm(add(u, scale(up, inc))), a), vrel = scale(norm(cross(up, u)), Math.sqrt((sim.gm[i] + gm) / a));
    spawnPreset({ ...pr, GM: gm, radius: pr.radius * Math.cbrt(f) }, rel, vrel, s, `${s.name} ${letters[(have + k) % letters.length]}`);
    n++;
    a *= 1.6 + Math.random() * 0.6;
  }
  afterStructureChange();
  toast(n ? `Dodano ${n} planet wokół: ${s.name}` : `Wokół ${s.name} nie ma miejsca na stabilne orbity`);
}
$('burstBtn').onclick = () => explodeBody(focus);
$('ringsBtn').onclick = () => { $('ringOn').checked = !focus.def.rings; $('ringOn').onchange({ target: $('ringOn') }); };
$('pulseBtn').onclick = () => lightPulse(focus);
// ---- sound wave: sound needs a medium, so the front runs only through the atmosphere (or a star's outer layers)
// and stops at its edge, where the vacuum begins. Speeds are typical values near the surface.
const SOUND_ATM = { earth: 0.343, mars: 0.24, venus: 0.41, titan: 0.194 }; // km/s
const GIANTS = { jupiter: [1.1, 5000], saturn: [0.8, 5000], uranus: [0.65, 4000], neptune: [0.65, 4000] }; // km/s, atmosphere top (km)
function soundLayers(b) {
  const R = sim.rad[b.index];
  if (b.blackHole) return { why: 'Czarna dziura nie ma ośrodka, w którym mógłby biec dźwięk.' };
  if (b.star) return { layers: [[R + 2000, 8, 'fotosfera i chromosfera'], [R * 3, 150, 'korona']], what: 'zewnętrzne warstwy gwiazdy' };
  const g = GIANTS[b.def?.id];
  if (g) return { layers: [[R + g[1], g[0], 'atmosfera']], what: 'atmosferę' };
  const k = atmoOf(b);
  if (k === 'none') {
    const rock = 6; // km/s, P waves in rock
    return { why: `${b.name} nie ma atmosfery: dźwięk nie wychodzi w próżnię. W samej skale fala biegnie ok. ${rock} km/s i przechodzi przez całe ciało w ${fmtTime(2 * R / rock)}.` };
  }
  const f = b.atmF || 1, H = (BODIES.find((d) => d.id === k)?.atmosphere?.height || 100) * Math.max(0.3, 1 + 0.15 * Math.log10(f));
  return { layers: [[R + H, SOUND_ATM[k] || 0.3, 'atmosfera']], what: 'atmosferę' };
}
// radius of the front after t seconds, walking through the layers
function soundRadius(p, t) {
  let r = p.r0, left = t;
  for (const [to, c] of p.layers) {
    const need = (to - r) / c;
    if (left <= need) return { r: r + left * c, done: false, c };
    left -= need; r = to;
  }
  return { r, done: true, c: 0 };
}
function soundWave(b) {
  if (!aliveB(b)) return;
  const L = soundLayers(b);
  if (!L.layers) { toast(L.why); return; }
  if (sounds.length >= 4) removeSound(sounds[0]);
  const mat = pulseMat(); mat.uniforms.uC.value.setRGB(1, 0.72, 0.38);
  const mesh = new THREE.Mesh(PULSE_GEO, mat); mesh.frustumCulled = false; mesh.renderOrder = 5; scene.add(mesh);
  const edgeMat = pulseMat(); edgeMat.uniforms.uC.value.setRGB(0.55, 0.6, 0.7);
  const edge = new THREE.Mesh(PULSE_GEO, edgeMat); edge.frustumCulled = false; edge.renderOrder = 4; scene.add(edge);
  const el = document.createElement('div'); el.className = 'pulse-label sound'; $('labels').appendChild(el);
  sounds.push({ id: b.id, b, t0: simTime, r0: sim.rad[b.index], layers: L.layers, mesh, edge, el, name: b.name, endReal: 0 });
  const top = L.layers[L.layers.length - 1][0] - sim.rad[b.index];
  const tAll = L.layers.reduce((s, [to, c], i) => s + (to - (i ? L.layers[i - 1][0] : sim.rad[b.index])) / c, 0);
  toast(`Fala dźwięku z: ${b.name}. Biegnie przez ${L.what} (${fmtDist(top)}) w ${fmtTime(tAll)}, potem próżnia: tam dźwięk się zatrzymuje. Światło przebyłoby tę drogę w ${top / C_KMS < 1 ? (top / C_KMS * 1000).toFixed(2).replace('.', ',') + ' ms' : fmtTime(top / C_KMS)}.${!paused && tAll / Math.abs(warp) < 4 ? ' Przy obecnym tempie czasu potrwa to chwilę: zwolnij czas (np. 1 min / s), żeby to zobaczyć.' : ''}`);
}
function removeSound(p) { for (const m of [p.mesh, p.edge]) { scene.remove(m); m.material.dispose(); } p.el.remove(); sounds.splice(sounds.indexOf(p), 1); }
function updateSounds() {
  const now = performance.now();
  for (const p of [...sounds]) {
    const t = (simTime - p.t0) / 1000;
    p.b = sim.bodies.includes(p.b) ? p.b : bodyById(p.id);
    if (t < 0 || !p.b) { removeSound(p); continue; }
    const { r, done, c } = soundRadius(p, t), top = p.layers[p.layers.length - 1][0];
    if (done && !p.endReal) p.endReal = now;
    const fade = p.endReal ? Math.max(0, 1 - (now - p.endReal) / 5000) : 1;
    if (p.endReal && fade <= 0) { removeSound(p); continue; }
    toThree(sub(sim.pos(p.b.index), origin), p.mesh.position); p.edge.position.copy(p.mesh.position);
    p.mesh.scale.setScalar(r); p.edge.scale.setScalar(top);
    const camD = camera.position.distanceTo(p.mesh.position);
    // the wave weakens as it climbs into thinner air
    const thin = 1 - 0.75 * (r - p.r0) / Math.max(top - p.r0, 1e-9);
    p.mesh.material.uniforms.uA.value = Math.min(1, Math.max(0.2, 3 * r / Math.max(camD, 1))) * thin * fade;
    p.edge.material.uniforms.uA.value = 0.12 * fade;
    _pr.setFromMatrixColumn(camera.matrixWorld, 1);
    _pv.copy(p.mesh.position).addScaledVector(_pr, r).project(camera);
    const vis = _pv.z < 1 && Math.abs(_pv.x) < 1.2 && Math.abs(_pv.y) < 1.2;
    p.el.style.display = vis ? '' : 'none';
    if (vis) {
      p.el.style.transform = `translate(${((_pv.x + 1) / 2 * window.innerWidth).toFixed(1)}px, ${((1 - _pv.y) / 2 * window.innerHeight).toFixed(1)}px) translate(-50%, -150%)`;
      p.el.style.opacity = fade.toFixed(2);
      if (frame % 6 === 0) p.el.textContent = done ? `dźwięk z ${p.name}: koniec ośrodka na ${fmtDist(top - p.r0)}, dalej próżnia i cisza`
        : `dźwięk z ${p.name}: ${fmtTime(t)} · ${fmtDist(r - p.r0)} · ${(c * 1000).toFixed(0)} m/s`;
    }
  }
}
function clearSounds() { while (sounds.length) removeSound(sounds[0]); }
$('soundBtn').onclick = () => soundWave(focus);
$('moonsBtn').onclick = () => addMoons(focus);
$('planetsBtn').onclick = () => addPlanets(focus);

// ---- live camera of the ISS: NASA's "Space Station Views" stream in a floating window that can be dragged and resized
const ISS_PLAYLIST = 'PL2aBZuCeDwlQMf6xMgQAUAY_nbHAgW5jz'; // nasa.gov/live > Space Station Views
// Why the old window stayed blank: YouTube's player refuses to run inside a page whose own address is not a web
// address (our app is solar://app), whatever Referer header is sent (error 153, "player configuration"). In the
// app the stream now runs in a <webview>, a page of its own with an https referrer; in a browser it stays an iframe.
// One source: NASA's own 24/7 stream "Live Video from the International Space Station (Official NASA Stream)".
// Checked 2026-12: NASA has no live ISS video outside YouTube any more (the Ustream/IBM "Live_ISS_Stream" channel is
// off the air, HDEV ended in 2019, the NASA TV HLS channels were retired with NASA+). The stream's video id changes
// whenever NASA restarts it, so the app looks it up on NASA's channel each time (main.js iss:resolve) and falls
// back to the channel's live page.
const ISS_NASA_LIVE = 'https://www.youtube.com/@NASA/live';
const ISS_SOURCES = [['NASA: ISS na żywo', 'https://www.youtube.com/embed/live_stream?channel=UCLA_DiR1FfKNvjuUpBHmylQ&autoplay=1&mute=1&rel=0', ISS_NASA_LIVE]];
let issSrc = 0;
const camWin = document.createElement('div');
camWin.id = 'camWin'; camWin.className = 'panel';
camWin.innerHTML = `<div class="cw-head"><span class="cw-live">NA ŻYWO</span><b>Kamera ISS</b><span class="dim">NASA</span>
  <button class="icon-btn" data-c="ext" title="Otwórz w przeglądarce">${icon('ext')}</button><button class="icon-btn" data-c="close" title="Zamknij">${icon('close')}</button></div>
  <div class="cw-video"></div>
  <div class="cw-src chips"></div>
  <div class="cw-foot dim">Widok z kamer na zewnątrz stacji. Gdy ISS jest po nocnej stronie Ziemi, obraz jest ciemny; przy braku łączności NASA pokazuje planszę.</div>`;
document.body.appendChild(camWin);
camWin.addEventListener('pointerdown', (e) => e.stopPropagation());
async function loadIssStream() {
  const v = camWin.querySelector('.cw-video'), url = ISS_SOURCES[issSrc][1];
  v.innerHTML = '';
  if (IS_ELECTRON) {
    let page = ISS_SOURCES[issSrc][2];
    const tok = (loadIssStream.tok = (loadIssStream.tok || 0) + 1);
    v.innerHTML = '<div class="cw-err"><span>Szukam transmisji NASA…</span></div>';
    try { const id = await window.solar.issResolve?.(); if (id) page = 'https://www.youtube.com/watch?v=' + id; } catch { /* channel page then */ }
    if (tok !== loadIssStream.tok) return;
    v.innerHTML = '';
    ISS_SOURCES[issSrc][2] = page;
    // The desktop app opens the ordinary YouTube page (not the embedded player): embeds refuse to play inside an app
    // (errors 150/152/153: no web origin, embedding turned off by the channel), the full page always plays.
    // On a video page everything but the player is hidden, so the window shows just the picture.
    const w = document.createElement('webview');
    w.setAttribute('src', page); w.setAttribute('partition', 'persist:isscam'); w.setAttribute('allowpopups', '');
    w.setAttribute('useragent', navigator.userAgent.replace(/\s(Electron|solar[\w-]*|Solar Sandbox)\/\S+/gi, ''));
    const PLAYER_CSS = `html.ss-player, html.ss-player body { overflow: hidden !important; background: #000 !important; }
      html.ss-player #masthead-container, html.ss-player #secondary, html.ss-player #below, html.ss-player #guide, html.ss-player ytd-mini-guide-renderer,
      html.ss-player tp-yt-app-drawer, html.ss-player ytd-popup-container, html.ss-player #chat, html.ss-player #panels { display: none !important; }
      html.ss-player #movie_player { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; z-index: 2147483000 !important; }`;
    const fit = () => {
      w.executeJavaScript(`(() => { const on = location.hostname.endsWith('youtube.com') && location.pathname === '/watch';
        document.documentElement.classList.toggle('ss-player', on);
        if (on) { const v = document.querySelector('video'); if (v) { v.muted = true; v.play().catch(() => {}); } }
        if (!window.__ssAd) window.__ssAd = setInterval(() => { // an advert that slips through: skip it at once
          const p = document.getElementById('movie_player');
          if (!p || !p.classList.contains('ad-showing')) return;
          document.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button')?.click();
          const av = p.querySelector('video'); if (av && isFinite(av.duration) && av.duration > 0) av.currentTime = av.duration;
        }, 300);
        setTimeout(() => window.dispatchEvent(new Event('resize')), 60); return on; })()`).catch(() => {});
    };
    w.addEventListener('dom-ready', () => { w.insertCSS(PLAYER_CSS).catch(() => {}); fit(); setTimeout(fit, 1500); setTimeout(fit, 4000); });
    w.addEventListener('did-navigate-in-page', () => { fit(); setTimeout(fit, 1500); });
    w.addEventListener('did-fail-load', (e) => { if (e.isMainFrame && e.errorCode !== -3) issStreamError(`Nie udało się wczytać transmisji (${e.errorDescription || e.errorCode}).`); });
    v.appendChild(w);
  } else {
    v.innerHTML = `<iframe src="${url}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" title="ISS na żywo"></iframe>`;
  }
  camWin.querySelectorAll('.cw-src button').forEach((b, i) => b.classList.toggle('on', i === issSrc));
}
function issStreamError(msg) {
  const v = camWin.querySelector('.cw-video'), d = document.createElement('div'); d.className = 'cw-err';
  d.innerHTML = `<b></b><span>Otwórz transmisję w przeglądarce przyciskiem w nagłówku okna.</span>`; d.firstChild.textContent = msg; v.appendChild(d);
}
if (ISS_SOURCES.length > 1) ISS_SOURCES.forEach(([name], i) => { const b = document.createElement('button'); b.textContent = name; b.onclick = () => { issSrc = i; loadIssStream(); }; camWin.querySelector('.cw-src').appendChild(b); });
else camWin.querySelector('.cw-src').remove();
function openIssCam(fromXY) {
  if (!camWin.querySelector('.cw-video').firstChild) loadIssStream();
  camWin.classList.add('show');
  if (fromXY) { // grow out of the camera on the station
    const r = camWin.getBoundingClientRect();
    camWin.style.transformOrigin = `${fromXY[0] - r.left}px ${fromXY[1] - r.top}px`;
    camWin.classList.remove('pop'); void camWin.offsetWidth; camWin.classList.add('pop');
  }
}
// ---- the trip to the camera: fly to the ISS, show the HD camera on its truss, swing round to it, open the stream
let issSeq = null;
function issBody() { return sim.bodies.find((b) => b.def?.probe === 'iss'); }
function issCamModel(b) {
  const v = b.vis; if (!v?.mesh) return null;
  if (v.issCam) return v.issCam;
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xe4e6ea, roughness: 0.45, metalness: 0.25 }), dark = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.25, metalness: 0.7 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 0.62, 0.72), white); g.add(box);
  const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.42, 32), dark); hood.rotation.z = -Math.PI / 2; hood.position.x = 0.7; g.add(hood);
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.2, 32), new THREE.MeshStandardMaterial({ color: 0x1d3f66, roughness: 0.05, metalness: 0.9, emissive: 0x0a1a2c })); glass.rotation.y = Math.PI / 2; glass.position.x = 0.915; g.add(glass);
  const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.6, 16), dark); mount.position.y = -0.6; g.add(mount);
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.5), white); base.position.y = -0.92; g.add(base);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff2a2a })); led.position.set(0.25, 0.34, 0.24); g.add(led);
  g.userData.led = led;
  // on top of the station, a little off centre, lens toward the Earth
  v.mesh.updateWorldMatrix(true, true);
  const bb = new THREE.Box3().setFromObject(v.mesh), c = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
  const ws = v.mesh.getWorldScale(new THREE.Vector3()).x || 1;
  const top = new THREE.Vector3(c.x + sz.x * 0.08, bb.max.y + b.radius * 0.03, c.z + sz.z * 0.05);
  v.mesh.add(g); g.position.copy(v.mesh.worldToLocal(top)); g.scale.setScalar(b.radius * 0.08 / ws); // a little larger than the real one (~1 m) so it can be seen
  const earth = bodyById('earth');
  if (earth) { const d = sub(sim.pos(earth.index), sim.pos(b.index)); const wDir = new THREE.Vector3(d[0], d[2], -d[1]).normalize(); const q = v.mesh.getWorldQuaternion(new THREE.Quaternion()).invert(); g.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), wDir.applyQuaternion(q)); }
  v.issCam = g;
  return g;
}
function startIssCam() {
  const b = issBody(); if (!b) { toast('W symulacji nie ma ISS: przywróć prawdziwy Układ Słoneczny'); return; }
  if (walk) exitWalk(); if (drive) exitDrive(true); if (free) toggleFree();
  if (focus !== b) setFocus(b);
  cam.distT = b.radius * 6;
  issSeq = { b, phase: 'fly', t: performance.now() };
}
const _ic = new THREE.Vector3();
function updateIssCamSeq() {
  const b = issBody(), g = b?.vis?.issCam;
  if (g) g.userData.led.visible = performance.now() % 1000 < 520;
  if (!issSeq) return;
  const s = issSeq, now = performance.now();
  if (!sim.bodies.includes(s.b) || focus !== s.b) { issSeq = null; return; }
  if (s.phase === 'fly' && ((!transition && Math.abs(cam.dist - cam.distT) < cam.distT * 0.05) || now - s.t > 9000)) {
    const m = issCamModel(s.b); if (!m) { issSeq = null; openIssCam(); return; }
    // swing round so that the camera faces us, slightly from above, then close in
    m.getWorldPosition(_ic).sub(s.b.vis.group.position);
    const lens = new THREE.Vector3(1, 0, 0).applyQuaternion(m.getWorldQuaternion(new THREE.Quaternion()));
    const dir = _ic.clone().normalize().multiplyScalar(0.6).add(lens.multiplyScalar(0.8)).add(new THREE.Vector3(0, 0.25, 0)).normalize();
    const az = Math.atan2(dir.z, dir.x), wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
    cam.azT = cam.az + wrap(az - cam.az); cam.elT = Math.asin(THREE.MathUtils.clamp(dir.y, -0.95, 0.95));
    cam.distT = s.b.radius * 1.7;
    toast('Kamera HD na kratownicy ISS: łączę z transmisją NASA');
    s.phase = 'show'; s.t = now;
  } else if (s.phase === 'show' && now - s.t > 2600) {
    const m = s.b.vis?.issCam;
    let xy = null;
    if (m) { m.getWorldPosition(_ic).project(camera); xy = [(_ic.x + 1) / 2 * window.innerWidth, (1 - _ic.y) / 2 * window.innerHeight]; }
    openIssCam(xy);
    issSeq = null;
  }
}
function closeIssCam() { camWin.classList.remove('show'); camWin.querySelector('.cw-video').innerHTML = ''; } // stop the stream
camWin.querySelector('[data-c=close]').onclick = closeIssCam;
camWin.querySelector('[data-c=ext]').onclick = () => window.open(ISS_SOURCES[issSrc][2], '_blank');
{ // drag by the header
  const hd = camWin.querySelector('.cw-head');
  hd.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    hd.setPointerCapture(e.pointerId);
    const z = parseFloat(document.body.style.zoom) || 1, r = camWin.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
    hd.onpointermove = (ev) => { camWin.style.left = Math.max(0, (ev.clientX - ox) / z) + 'px'; camWin.style.top = Math.max(40, (ev.clientY - oy) / z) + 'px'; camWin.style.right = 'auto'; };
    hd.onpointerup = () => { hd.onpointermove = hd.onpointerup = null; };
  });
}
$('camBtn').onclick = startIssCam;
{ const orig = updateInfo; updateInfo = function () { orig(); $('camBtn').style.display = focus?.def?.probe === 'iss' ? '' : 'none'; }; }

// icon tabs: the name also goes into the tooltip (narrow panels show icons only)
document.querySelectorAll('.itabs button').forEach((b) => { if (!b.title) b.title = b.querySelector('span')?.textContent || ''; });
// ---- both side panels slide out to their screen edge and back (button on the inner edge, remembered between runs);
// Settings > Interfejs chooses whether they float with a gap or stick to the screen edges
function sideToggle(id, side, pref) {
  const btn = document.createElement('button');
  btn.id = id + 'Toggle'; btn.className = 'side-toggle ' + side; document.body.appendChild(btn);
  const st = { hidden: !!loadPref(pref, false) };
  const place = () => {
    const el = $(id), z = parseFloat(document.body.style.zoom) || 1;
    el.style.translate = ''; // measure where the panel stands when shown
    const r = el.getBoundingClientRect(), W = window.innerWidth / z, bw = btn.offsetWidth || 22;
    const top = (r.top + r.height / 2) / z - (btn.offsetHeight || 64) / 2;
    if (side === 'right') {
      if (st.hidden) { el.style.translate = `${Math.max(0, W - r.left / z + 12).toFixed(0)}px 0`; btn.style.left = (W - bw) + 'px'; }
      else btn.style.left = (r.left / z - bw) + 'px';
    } else {
      if (st.hidden) { el.style.translate = `${(-Math.max(0, r.right / z + 12)).toFixed(0)}px 0`; btn.style.left = '0px'; }
      else btn.style.left = (r.right / z) + 'px';
    }
    btn.style.top = Math.max(50, top).toFixed(0) + 'px';
  };
  // follow the panel every frame while it is shown (resizing or moving it used to leave the arrow behind and make it jump);
  // the slide animation is only on while the panel hides or comes back
  let last = '';
  const follow = () => {
    if (!st.hidden && !btn.classList.contains('anim')) {
      const r = $(id).getBoundingClientRect(), key = `${r.left}|${r.right}|${r.top}|${r.height}|${document.body.style.zoom}`;
      if (key !== last) { last = key; place(); }
    }
    requestAnimationFrame(follow);
  };
  requestAnimationFrame(follow);
  let animT = 0;
  const set = (h) => {
    btn.classList.add('anim'); clearTimeout(animT); animT = setTimeout(() => { btn.classList.remove('anim'); last = ''; }, 320);
    st.hidden = h; savePref(pref, h);
    $(id).classList.toggle('hid', h);
    btn.innerHTML = icon((side === 'right') === h ? 'left' : 'right');
    btn.title = h ? 'Pokaż panel' : 'Schowaj panel';
    place();
  };
  btn.onclick = () => set(!st.hidden);
  window.addEventListener('resize', place);
  set(st.hidden);
  return { get hidden() { return st.hidden; }, set, place };
}
const rightSide = sideToggle('right', 'right', 'solar.rightHidden');
const leftSide = sideToggle('left', 'left', 'solar.leftHidden');
const setRightHidden = (h) => rightSide.set(h), setLeftHidden = (h) => leftSide.set(h);
function applyPanelDock() {
  document.body.classList.toggle('dock-panels', SET.panelDock === 'dock');
  document.querySelectorAll('#setPanelDock button').forEach((b) => b.classList.toggle('active', b.dataset.v === (SET.panelDock || 'float')));
  requestAnimationFrame(() => { try { rightSide.place(); leftSide.place(); } catch { /* panels not built yet */ } });
}
document.querySelectorAll('#setPanelDock button').forEach((b) => { b.onclick = () => { SET.panelDock = b.dataset.v; commit(); }; });
applyPanelDock();

// scenarios
const api = {
  sim, PRESETS, get focus() { return focus; }, setFocus, view: (b, d, el) => { setFocus(b); if (transition) transition.d1 = d; cam.distT = d; if (el !== undefined) cam.elT = el; }, removeBody: (b) => { detachVisual(b); sim.removeBody(b); }, spawnPreset, afterStructureChange, rebuildVisual,
  find: (id) => sim.bodies.find((b) => b.id === id), setWarp, cam, makeStar, makeBH, toast, CATALOG,
  setPaused: (p) => { if (paused !== p) togglePause(); },
  setOpt: (k, v) => { S[k] = v; const id = Object.keys(OPT).find((x) => OPT[x] === k); if (id) $(id).checked = v; applyOpts(); },
};
for (const sc of SCENARIOS) {
  const b = document.createElement('button');
  b.innerHTML = `<b></b><span></span>`;
  b.querySelector('b').textContent = sc.name; b.querySelector('span').textContent = sc.desc;
  b.onclick = () => {
    pushUndo('scenariusz: ' + sc.name);
    resetToDate(new Date(), false);
    sim.snapshot();
    sc.run(api);
    sim.refresh();
    afterStructureChange();
    clearTrails();
    toast('Scenariusz: ' + sc.name);
  };
  $('scenList').appendChild(b);
}

// ---------------------------------------------------------------- user scenarios: save the current state, run it later, share as a file
const MY_SCEN_KEY = 'solarSandbox.myScenarios';
function loadMyScen() { const v = loadPref(MY_SCEN_KEY, []); return Array.isArray(v) ? v : []; }
function storeMyScen(list) { savePref(MY_SCEN_KEY, list); return true; }
function captureScenario(name, desc) {
  return { kind: 'solar-sandbox-scenario', v: 1, id: 'ms' + Date.now(), name, desc, created: Date.now(), state: serialize(), warp, direction,
    cam: { focusId: focus?.id, dist: cam.distT, az: cam.azT ?? cam.az, el: cam.elT ?? cam.el } };
}
function runMyScenario(sc) {
  pushUndo('scenariusz: ' + sc.name);
  restore(sc.state, false);
  direction = sc.direction || 1; $('reverseBtn').classList.toggle('active', direction < 0);
  setWarp(sc.warp || 3600);
  const f = sim.bodies.find((b) => b.id === sc.cam?.focusId);
  if (f) { focus = f; transition = null; cam.dist = cam.distT = sc.cam.dist; cam.az = cam.azT = sc.cam.az; cam.el = cam.elT = sc.cam.el; buildInfo(); }
  toast('Scenariusz: ' + sc.name);
}
function renderMyScen() {
  const list = loadMyScen(), box = $('myScenList');
  box.innerHTML = list.length ? '' : '<div class="empty">Nie masz jeszcze własnych scenariuszy.</div>';
  for (const sc of list) {
    const row = document.createElement('div'); row.className = 'ms';
    row.innerHTML = `<button class="run"><b></b><span></span></button><div class="acts"><button data-a="exp" title="Zapisz do pliku (możesz go komuś wysłać)">${icon('download')}</button><button data-a="del" title="Usuń">${icon('close')}</button></div>`;
    row.querySelector('b').textContent = sc.name;
    const n = sc.state?.bodies?.length || 0;
    row.querySelector('span').textContent = (sc.desc ? sc.desc + ' · ' : '') + `${n} obiektów · ${new Date(sc.state?.simTime || sc.created).toLocaleDateString('pl-PL')}`;
    row.querySelector('.run').onclick = () => runMyScenario(sc);
    row.querySelector('[data-a=exp]').onclick = () => download(new Blob([JSON.stringify(sc)], { type: 'application/json' }), `scenariusz-${sc.name.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.json`);
    const del = row.querySelector('[data-a=del]');
    del.onclick = () => {
      if (!del.classList.contains('warn')) { del.classList.add('warn'); del.title = 'Kliknij jeszcze raz, aby usunąć'; setTimeout(() => { del.classList.remove('warn'); del.title = 'Usuń'; }, 2500); return; }
      storeMyScen(loadMyScen().filter((x) => x.id !== sc.id)); renderMyScen(); toast('Usunięto scenariusz: ' + sc.name);
    };
    box.appendChild(row);
  }
}
$('myScenSave').onclick = () => {
  const name = $('myScenName').value.trim() || `Mój scenariusz ${loadMyScen().length + 1}`;
  const list = loadMyScen(); list.unshift(captureScenario(name, $('myScenDesc').value.trim()));
  if (storeMyScen(list)) { $('myScenName').value = ''; $('myScenDesc').value = ''; renderMyScen(); toast('Zapisano scenariusz: ' + name); }
};
for (const id of ['myScenName', 'myScenDesc']) $(id).addEventListener('keydown', (e) => e.stopPropagation());
$('myScenImport').onclick = () => $('myScenFile').click();
$('myScenFile').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const sc = JSON.parse(await f.text());
    const ok = sc.kind === 'solar-sandbox-scenario' ? sc : sc.bodies ? { kind: 'solar-sandbox-scenario', v: 1, name: f.name.replace(/\.json$/i, ''), desc: '', created: Date.now(), state: sc, warp: 3600 } : null;
    if (!ok) throw new Error('format');
    ok.id = 'ms' + Date.now();
    const list = loadMyScen(); list.unshift(ok);
    if (storeMyScen(list)) { renderMyScen(); toast('Dodano scenariusz: ' + ok.name); }
  } catch (err) { toast('To nie jest plik scenariusza Solar Sandbox'); }
  e.target.value = '';
};
renderMyScen();

// view options
const OPT = { optTiles: 'tiles', optBelt: 'belt', optKuiper: 'kuiper', optOort: 'oort', optSmallOrbits: 'smallOrbits', optProbePaths: 'probePaths', optOrbits: 'orbits', optTrails: 'trails', optLabels: 'labels', optGrid: 'grid', optColl: 'collisions', optTidal: 'tidal', optBloom: 'bloom', optFlare: 'flare', optAtmo: 'atmo', optShadows: 'shadows', optPredict: 'predict', optHZ: 'hz', optHill: 'hill', optVectors: 'vectors', optRuler: 'ruler' };
for (const [id, key] of Object.entries(OPT)) $(id).onchange = (e) => { S[key] = e.target.checked; applyOpts(); };
function applyOpts() {
  saveView();
  sim.collisions = S.collisions;
  bloomPass.enabled = S.bloom;
  $('labels').style.display = S.labels ? '' : 'none';
  if (!S.trails) for (const b of sim.bodies) if (b.trail) b.trail.visible = false;
}
$('precision').onchange = (e) => { sim.maxDt = +e.target.value; };
$('starBright').oninput = (e) => { if (stars) stars.material.uniforms.uBright.value = +e.target.value; sky.material.color.setScalar(0.34 * +e.target.value); };
$('exposure').oninput = (e) => { renderer.toneMappingExposure = +e.target.value; };
$('relief').oninput = (e) => { S.relief = +e.target.value; $('reliefVal').textContent = String(S.relief).replace('.', ',') + '×'; };
$('pixelRatio').onchange = (e) => { pixelRatio = Math.min(+e.target.value * window.devicePixelRatio, 3); resize(); };
// everything on the view tab, the open tab and the time speed are remembered between runs
const VIEW_KEY = 'solar.view', VIEW_CTL = ['precision', 'relief', 'starBright', 'exposure', 'pixelRatio', 'tileProvider'];
let viewReady = false, viewLast = '';
function saveView() {
  if (!viewReady) return;
  const v = { opts: { ...S }, ctl: {}, tab: activeTab, warp, direction };
  for (const id of VIEW_CTL) v.ctl[id] = $(id).value;
  const j = JSON.stringify(v); if (j === viewLast) return; viewLast = j;
  savePref(VIEW_KEY, v);
}
for (const id of VIEW_CTL) $(id).addEventListener('change', saveView);
function restoreView() {
  const v = loadPref(VIEW_KEY, null);
  if (v && typeof v === 'object') {
    for (const [id, key] of Object.entries(OPT)) if (typeof v.opts?.[key] === 'boolean' && v.opts[key] !== S[key]) { S[key] = v.opts[key]; $(id).checked = S[key]; }
    for (const id of VIEW_CTL) {
      const x = v.ctl?.[id], el = $(id); if (x == null || x === el.value) continue;
      if (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === x)) continue;
      el.value = x; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change'));
    }
    if (typeof v.opts?.relief === 'number') { S.relief = v.opts.relief; }
    if (v.warp > 0) { if (v.direction === -1) direction = -1; setWarp(v.warp); }
    if (v.tab && document.querySelector(`.tabs button[data-tab="${v.tab}"]`)) selectTab(v.tab);
    applyOpts();
  }
  viewReady = true;
  saveView();
  setInterval(saveView, 5000); // the time speed and tab change in many places: catch them every few seconds (written only if changed)
}

// time bar
// speed buttons: the user's own list from Settings, labelled in the largest unit that fits ("1 h", "2,5 dni", "1000 lat")
const WARP_UNITS = [[31557600000, 'tys. lat'], [31557600, 'lat'], [2629800, 'mies.'], [604800, 'tydz.'], [86400, 'd'], [3600, 'h'], [60, 'min'], [1, 's']];
function fmtPreset(w) {
  if (Math.abs(w - 1) < 1e-9) return '1×';
  let [u, name] = WARP_UNITS.find(([x]) => w >= x * 0.999) || [1, 's'];
  let v = +(w / u).toPrecision(3);
  if (u === 31557600000 && v < 10) { u = 31557600; v = +(w / u).toPrecision(3); } // "1000 lat" reads better than "1 tys. lat"
  if (u === 31557600) name = v === 1 ? 'rok' : Number.isInteger(v) && v % 10 >= 2 && v % 10 <= 4 && (v % 100 < 12 || v % 100 > 14) ? 'lata' : 'lat';
  if (u === 86400 && v !== 1) name = 'dni';
  return `${String(v).replace('.', ',')} ${name}`;
}
function warpPresets() { const a = Array.isArray(SET.warpPresets) ? SET.warpPresets.filter((w) => w >= WARP_MIN && w <= WARP_MAX) : []; return [...new Set(a)].sort((x, y) => x - y); }
function buildWarpChips() {
  const box = $('warpChips'); box.innerHTML = '';
  for (const w of warpPresets()) { const b = document.createElement('button'); b.textContent = fmtPreset(w); b.dataset.w = w; b.title = fmtRate(w); b.onclick = () => setWarp(w); box.appendChild(b); }
  setWarp(warp);
  fitWarpChips();
}
// only as many speed buttons as fit in one row: drop the one whose neighbours are closest (on a log scale) until the
// row fits, so the shown ones stay evenly spread from the slowest to the fastest; the rest stay on the slider
function fitWarpChips() {
  const box = $('warpChips'), bs = [...box.querySelectorAll('button[data-w]')];
  if (!box.clientWidth) return;
  box.classList.add('measure'); bs.forEach((b) => { b.hidden = false; });
  let shown = bs.slice();
  while (shown.length > 3 && box.scrollWidth > box.clientWidth + 1) {
    let best = 1, bestGap = Infinity;
    for (let i = 1; i < shown.length - 1; i++) {
      const g = Math.log(+shown[i + 1].dataset.w / +shown[i - 1].dataset.w);
      if (g < bestGap) { bestGap = g; best = i; }
    }
    shown[best].hidden = true; shown.splice(best, 1);
  }
  box.classList.remove('measure');
}
new ResizeObserver(() => fitWarpChips()).observe($('warpChips'));
buildWarpChips();
$('warpChips').addEventListener('wheel', (e) => { if (e.currentTarget.scrollWidth > e.currentTarget.clientWidth) { e.preventDefault(); e.currentTarget.scrollLeft += e.deltaY || e.deltaX; } }, { passive: false });
$('warpSlider').oninput = (e) => setWarp(WARP_MIN * Math.pow(WARP_MAX / WARP_MIN, e.target.value / 1000));
// fine control: buttons and the mouse wheel over the slider change the speed in small steps
$('warpDown').onclick = () => setWarp(warp / 1.25);
$('warpUp').onclick = () => setWarp(warp * 1.25);
$('warpSlider').addEventListener('wheel', (e) => { e.preventDefault(); setWarp(warp * Math.pow(1.08, -Math.sign(e.deltaY))); }, { passive: false });
// exact value: click the speed label and type it
$('warpLabel').onclick = () => {
  const ed = $('warpEdit'), units = [31557600000, 31557600, 2629800, 604800, 86400, 3600, 60, 1];
  const u = units.find((x) => warp >= x) || 1;
  $('warpUnit').value = String(u); $('warpNum').value = +(warp / u).toPrecision(4);
  ed.classList.toggle('show'); if (ed.classList.contains('show')) { $('warpNum').focus(); $('warpNum').select(); }
};
const applyWarpEdit = () => { const v = +$('warpNum').value * +$('warpUnit').value; if (v > 0) setWarp(v); $('warpEdit').classList.remove('show'); };
$('warpSet').onclick = applyWarpEdit;
$('warpNum').addEventListener('keydown', (e) => { if (e.key === 'Enter') applyWarpEdit(); if (e.key === 'Escape') $('warpEdit').classList.remove('show'); e.stopPropagation(); });
// jumps by a chosen amount
const jumpAmount = () => Math.max(1, +$('jumpNum').value || 1) * +$('jumpUnit').value;
$('jumpB2').onclick = () => jump(-jumpAmount());
$('jumpF2').onclick = () => jump(jumpAmount());
$('jumpNum').addEventListener('keydown', (e) => { if (e.key === 'Enter') jump(jumpAmount()); e.stopPropagation(); });
$('clockBtn').onclick = () => $('dateBtn').click();
const histStep = (d) => { const sl = $('histSlider'); sl.value = Math.max(0, Math.min(+sl.max, +sl.value + d)); sl.dispatchEvent(new Event('input')); };
$('histPrev').onclick = () => histStep(-1);
$('histNext').onclick = () => histStep(1);
$('pauseBtn').onclick = togglePause;
$('reverseBtn').onclick = toggleReverse;
$('jumpBack').onclick = (e) => jump(-(e.shiftKey ? 31557600 : jumpAmount()));
$('jumpFwd').onclick = (e) => jump(e.shiftKey ? 31557600 : jumpAmount());
$('nowBtn').onclick = nowReset;
// ---------------------------------------------------------------- custom calendar
{
  const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
  const DOW = ['pon', 'wto', 'śro', 'czw', 'pią', 'sob', 'nie'];
  let view = new Date(), pick = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  function draw() {
    $('calMonth').textContent = MONTHS[view.getMonth()];
    $('calYear').value = view.getFullYear();
    const g = $('calGrid'); g.innerHTML = '';
    for (const d of DOW) { const h = document.createElement('div'); h.className = 'dow'; h.textContent = d; g.appendChild(h); }
    const first = new Date(view.getFullYear(), view.getMonth(), 1);
    const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    const today = new Date(), sim = new Date(simTime);
    for (let k = 0; k < 42; k++) {
      const d = new Date(start); d.setDate(start.getDate() + k);
      const b = document.createElement('button'); b.textContent = d.getDate();
      if (d.getMonth() !== view.getMonth()) b.classList.add('out');
      const same = (x) => x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth() && x.getDate() === d.getDate();
      if (same(today)) b.classList.add('today');
      if (same(sim)) b.classList.add('sim');
      if (same(pick)) b.classList.add('pick');
      b.onclick = () => { pick.setFullYear(d.getFullYear(), d.getMonth(), d.getDate()); if (d.getMonth() !== view.getMonth()) view = new Date(d.getFullYear(), d.getMonth(), 1); draw(); };
      g.appendChild(b);
    }
    $('calH').value = pad(pick.getHours()); $('calM').value = pad(pick.getMinutes());
  }
  function open() {
    pick = new Date(DATE_OK(simTime) ? simTime : Date.now()); view = new Date(pick.getFullYear(), pick.getMonth(), 1);
    const r = $('dateBtn').getBoundingClientRect(), pop = $('calPop');
    pop.classList.add('show'); draw();
    pop.style.left = Math.min(innerWidth - pop.offsetWidth - 8, r.right - pop.offsetWidth) + 'px';
    pop.style.top = (r.top - pop.offsetHeight - 8) + 'px';
  }
  const close = () => $('calPop').classList.remove('show');
  $('dateBtn').onclick = (e) => { e.stopPropagation(); $('calPop').classList.contains('show') ? close() : open(); };
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#calPop, #dateBtn')) close(); });
  const shift = (m) => { view = new Date(view.getFullYear(), view.getMonth() + m, 1); draw(); };
  $('calPrev').onclick = () => shift(-1); $('calNext').onclick = () => shift(1);
  $('calPrevY').onclick = () => shift(-12); $('calNextY').onclick = () => shift(12);
  $('calYear').onchange = (e) => { const y = Math.max(1, Math.min(9999, +e.target.value || view.getFullYear())); view = new Date(y, view.getMonth(), 1); pick.setFullYear(y); draw(); };
  const clampSet = () => { pick.setHours(Math.max(0, Math.min(23, +$('calH').value || 0)), Math.max(0, Math.min(59, +$('calM').value || 0))); draw(); };
  $('calH').onchange = clampSet; $('calM').onchange = clampSet;
  document.querySelectorAll('[data-sp]').forEach((b) => { b.onclick = () => {
    const k = b.dataset.sp; if (k[0] === 'h') pick.setHours(pick.getHours() + (k[1] === '+' ? 1 : -1)); else pick.setMinutes(pick.getMinutes() + (k[1] === '+' ? 5 : -5));
    view = new Date(pick.getFullYear(), pick.getMonth(), 1); draw(); }; });
  $('calToday').onclick = () => { pick = new Date(); view = new Date(pick.getFullYear(), pick.getMonth(), 1); draw(); };
  $('calGo').onclick = () => { close(); pushUndo('zmiana daty'); resetToDate(new Date(pick), true); toast('Układ ustawiony na ' + pick.toLocaleString('pl-PL', { dateStyle: 'long', timeStyle: 'short' })); };
  $('calRange').textContent = 'pozycje z efemeryd';
}
$('histSlider').oninput = (e) => {
  const i = +e.target.value;
  if (!history[i]) return;
  if (!paused) togglePause();
  scrubbing = true;
  restore(history[i]);
  const back = (history[history.length - 1].simTime - history[i].simTime) / 1000;
  $('histLabel').textContent = back ? `${new Date(history[i].simTime).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })} (−${fmtTime(Math.abs(back))})` : '';
};

// title bar actions
let wantShot = false;
document.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => {
  const a = b.dataset.act;
  if (a === 'undo') undo(); else if (a === 'redo') redo(); else if (a === 'save') saveFile();
  else if (a === 'open') $('fileInput').click(); else if (a === 'shot') wantShot = true;
  else if (a === 'ui') document.body.classList.toggle('hide-ui');
  else if (a === 'help') $('helpOverlay').classList.toggle('show');
  else if (a === 'settings') openSettings();
  else if (a === 'fly') { if (walk) exitWalk(); if (drive) exitDrive(true); toggleFree(); }
  else if (a === 'lock') { const l = layout.toggleLock(); syncLockBtn(); toast(l ? 'Układ paneli zablokowany' : 'Panele można przesuwać (uchwyt u góry) i zmieniać ich rozmiar (krawędzie)'); }
  else if (a === 'layout') toggleLayoutEdit();
  else if (a === 'real') realReset();
  else if (a === 'const') { SET.constLines = !SET.constLines; commit(); syncSkySettings(); toast(`Gwiazdozbiory: ${SET.constLines ? 'włączone' : 'wyłączone'}`); }
  else if (a === 'walk') { if (walk) exitWalk(); if (drive) exitDrive(true); else enterWalkPicker(); }
  else if (a === 'full') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); }
}; });
$('helpOverlay').onclick = (e) => { if (e.target.id === 'helpOverlay') e.currentTarget.classList.remove('show'); };

function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function saveFile() {
  const d = DATE_OK(simTime) ? new Date(simTime).toISOString().slice(0, 10) : 'daleka-przyszlosc';
  download(new Blob([JSON.stringify(serialize())], { type: 'application/json' }), `solar-sandbox-${d}.json`);
  toast('Zapisano symulację');
}
$('fileInput').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { const st = JSON.parse(await f.text()); pushUndo('wczytanie pliku'); restore(st, false); toast('Wczytano: ' + f.name); }
  catch (err) { toast('Nie udało się wczytać pliku'); }
  e.target.value = '';
};

// context menu
function openCtx(b, x, y) {
  const m = $('ctx');
  m.innerHTML = '<div class="ctx-title"></div>';
  m.querySelector('.ctx-title').textContent = b.name;
  const item = (label, fn) => { const it = document.createElement('button'); it.textContent = label; it.onclick = () => { closeCtx(); fn(); }; m.appendChild(it); };
  item('Skup kamerę', () => setFocus(b));
  item('Zatrzymaj na orbicie', () => { focus = b; relVelEdit(() => [0, 0, 0]); });
  item('Duplikuj', () => { focus = b; duplicateFocus(); });
  if (!b.star) item('Zapal jako gwiazdę', () => { focus = b; editBody('zapalenie gwiazdy', makeStar); });
  if (!b.blackHole) item('Zmień w czarną dziurę', () => { focus = b; collapseFx(b); editBody('zmiana w czarną dziurę', makeBH); });
  if (b.id === 'earth') { const ll = latLonAt(x, y); item(ll ? 'Stań na powierzchni tutaj' : 'Stań na powierzchni', () => enterWalk(ll ? ll[0] : 52.2297, ll ? ll[1] : 21.0122, ll ? null : 'Warszawa')); }
  item('Usuń', () => { focus = b; deleteFocus(); });
  m.style.display = 'block';
  m.style.left = Math.min(x, window.innerWidth - 210) + 'px';
  m.style.top = Math.min(y, window.innerHeight - m.offsetHeight - 10) + 'px';
}
function closeCtx() { $('ctx').style.display = 'none'; }
window.addEventListener('pointerdown', (e) => { if (!e.target.closest('#ctx')) closeCtx(); });

let toastTimer = null;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3800);
}

// HD textures (desktop app only)
async function initHD() {
  if (!IS_ELECTRON) { $('hdBox').innerHTML = '<p class="hint">Tekstury 8K pobierzesz w wersji desktopowej.</p>'; return; }
  const have = await window.solar.hd.status();
  have.forEach((f) => HD.available.add(f));
  const missing = HD_FILES.filter((f) => !HD.available.has(f));
  $('hdStatus').textContent = missing.length ? `Pobrane tekstury 8K: ${HD.available.size} z ${HD_FILES.length}.` : 'Tekstury 8K są pobrane i włączone.';
  $('hdBtn').style.display = missing.length ? '' : 'none';
  if (HD.available.size) { clearTexCache(); rebuildAll(); }
}
$('hdBtn').onclick = async () => {
  $('hdBtn').disabled = true; $('hdBar').style.display = 'block';
  window.solar.hd.onProgress((p) => {
    $('hdBar').firstElementChild.style.width = (p.done / Math.max(p.total, 1) * 100).toFixed(1) + '%';
    $('hdStatus').textContent = `Pobieram ${p.file} (${p.index + 1}/${p.count})…`;
  });
  const res = await window.solar.hd.download(HD_FILES.filter((f) => !HD.available.has(f)));
  $('hdBtn').disabled = false; $('hdBar').style.display = 'none';
  await initHD();
  toast(res.failed.length ? `Pobrano ${res.ok.length} tekstur, nie udało się: ${res.failed.length}` : 'Tekstury 8K gotowe');
};

// ================================================================ per-frame visuals
const _m = new THREE.Matrix4();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _q = new THREE.Quaternion();
const scr = {};
let mainStar = null;

// ---------------------------------------------------------------- light sources
// Luminosity in solar units. Stars: Stefan-Boltzmann from radius and temperature (a pulsar or a white dwarf
// is faint, a giant is bright; the old mass^3.5 guess ranked them wrongly). Black holes shine through their
// accretion disk: L = (Eddington ratio) x L_Edd, with L_Edd = 3.28e4 L_sun per solar mass, plus the flare of
// whatever they are swallowing right now (a tidal disruption runs above the Eddington limit).
const L_EDD = 3.28e4, M_SUN_GM = SUN_GM;
function srcLum(b) {
  const i = b.index;
  if (b.star) return (sim.rad[i] / 695700) ** 2 * ((b.def.teff || 5772) / 5772) ** 4;
  if (b.blackHole) {
    const m = sim.gm[i] / M_SUN_GM;
    return L_EDD * m * ((b.def.agn ?? (b.def.fx === 'quasar' ? 0.3 : 1e-9)) + Math.min(4, b._flare || 0) * 0.5);
  }
  return 0;
}
// radius of the glowing region: a star's photosphere, the inner accretion disk of a hole (~6 Schwarzschild radii)
const srcRadius = (b) => b.blackHole ? sim.rad[b.index] * 6 : sim.rad[b.index];
const isSource = (s) => s.star || (s.blackHole && !!s.vis?.disk);
function brightestStarFor(i) {
  let best = null, bf = -1;
  for (const s of sim.bodies) {
    if (!isSource(s) || s.index === i) continue;
    const d2 = (sim.px[s.index] - sim.px[i]) ** 2 + (sim.py[s.index] - sim.py[i]) ** 2 + (sim.pz[s.index] - sim.pz[i]) ** 2;
    const f = srcLum(s) / d2;
    if (f > bf) { bf = f; best = s; }
  }
  return best;
}

// ---------------------------------------------------------------- shadow casters
// Every occluder is an ellipsoid: a world-space offset from its centre times M lands in the unit sphere.
// Round bodies: M = I / r. A tidally stretched body (the Moon falling onto the Earth, a star being shredded)
// and an irregular asteroid get their real shape, so their shadows stretch and turn with them.
let visFrame = 0;
const _om = new THREE.Matrix4(), _om2 = new THREE.Matrix4(), _o0 = new THREE.Vector3();
function shapeAxes(v) { // semi-axes of an irregular mesh (unit mean radius): for points on a sphere <x^2> = a^2 / 3
  const g = v.mesh.geometry;
  if (v.shapeAxGeo === g) return v.shapeAx;
  const pa = g.attributes.position; let x = 0, y = 0, z = 0;
  for (let k = 0; k < pa.count; k++) { x += pa.getX(k) ** 2; y += pa.getY(k) ** 2; z += pa.getZ(k) ** 2; }
  v.shapeAxGeo = g; v.shapeAx = new THREE.Vector3(Math.sqrt(3 * x / pa.count), Math.sqrt(3 * y / pa.count), Math.sqrt(3 * z / pa.count));
  return v.shapeAx;
}
function occShape(c) {
  const o = c._occ || (c._occ = { f: -1, r: 1, rMax: 1, round: true, M: new THREE.Matrix3() });
  if (o.f === visFrame) return o;
  o.f = visFrame;
  const v = c.vis, r = v ? v.mesh.scale.x : sim.rad[c.index];
  o.r = r;
  const ax = v && v.irregular ? shapeAxes(v) : null;
  if (!v || (!v.tidal && !ax)) { o.round = true; o.rMax = r; o.M.identity().multiplyScalar(1 / r); return o; }
  o.round = false;
  _om.compose(_o0, v.group.quaternion, v.group.scale).multiply(_om2.compose(_o0, v.mesh.quaternion, v.mesh.scale));
  if (ax) _om.multiply(_om2.makeScale(ax.x, ax.y, ax.z));
  o.M.setFromMatrix4(_om).invert();
  const gs = v.group.scale;
  o.rMax = r * Math.max(gs.x, gs.y, gs.z) * (ax ? Math.max(ax.x, ax.y, ax.z) : 1);
  return o;
}
// fraction of a source disc hidden by occluder c, seen from scene point 'from' (same maths as occCover in the shaders)
const _ocq = new THREE.Vector3(), _ocd = new THREE.Vector3(), _oce = new THREE.Vector3();
function occCoverCPU(from, sd, dS, aS, c) {
  const o = occShape(c);
  _oce.copy(c.vis.group.position).sub(from);
  const t = _oce.dot(sd);
  if (t <= 0 || t > dS) return 0;
  const dO = _oce.length(), perp = Math.sqrt(Math.max(dO * dO - t * t, 0));
  let rEff = o.r;
  if (!o.round && perp > o.r * 1e-3) {
    _ocq.copy(_oce).negate().applyMatrix3(o.M); _ocd.copy(sd).applyMatrix3(o.M);
    const qd = _ocq.dot(_ocd), m = Math.sqrt(Math.max(_ocq.lengthSq() - qd * qd / _ocd.lengthSq(), 0));
    if (m > 1e-6) rEff = perp / m;
  }
  const aO = Math.asin(Math.min(1, rEff / dO)), sep = Math.atan2(perp, t);
  if (sep >= aS + aO) return 0;
  const full = aO >= aS ? 1 : (aO * aO) / (aS * aS), lo = Math.abs(aS - aO);
  return sep <= lo ? full : full * (1 - THREE.MathUtils.smoothstep(sep, lo, aS + aO));
}
function occludersFor(b, star) {
  const i = b.index, si = star.index;
  const P = sim.pos(i), toS = sub(sim.pos(si), P), dS = len(toS), sd = scale(toS, 1 / dS);
  const rS = srcRadius(star), rB = b.vis && b.vis.group.scale ? sim.rad[i] * Math.max(b.vis.group.scale.x, 1) : sim.rad[i];
  const out = [];
  for (const c of sim.bodies) {
    if (c === b || c === star || !c.vis || c.vis.probe || c.hidden) continue; // spacecraft are far too small to shade a planet (and too small for the shader's angular test)
    const rc = sub(sim.pos(c.index), P);
    const t = dot(rc, sd);
    if (t <= 0 || t >= dS) continue;
    const perp = len(sub(rc, scale(sd, t))), rcMax = occShape(c).rMax;
    if (perp < rcMax + rB + rS * t / (dS - t)) out.push({ c, size: rcMax / t });
  }
  out.sort((x, y) => y.size - x.size);
  return out.slice(0, MAX_OCC).map((o) => o.c);
}
function fillOcc(uOcc, uOccM, list, k0 = 0) {
  let k = k0;
  for (const c of list) {
    if (k >= MAX_OCC) break;
    const o = occShape(c);
    uOcc[k].set(c.vis.group.position.x, c.vis.group.position.y, c.vis.group.position.z, o.r);
    uOccM[k].copy(o.M); k++;
  }
  return k;
}
function setShadowUniforms(u, star, occ, extraOcc) {
  u.uShadowsOn.value = S.shadows ? 1 : 0;
  u.uSunPos.value.copy(star.vis.group.position);
  u.uSunR.value = srcRadius(star);
  u.uOccN.value = fillOcc(u.uOcc.value, u.uOccM.value, extraOcc ? [extraOcc, ...occ] : occ);
}
// lighting of one planet / moon / asteroid, done after every body has been moved and shaped this frame
function lightBody(b) {
  const i = b.index, v = b.vis, R = b.rShow != null ? b.rShow : sim.rad[i];
  const star = brightestStarFor(i);
  if (!star || !star.vis) { if (v.atm) v.atm.visible = false; return; }
  const occ = S.shadows ? occludersFor(b, star) : [];
  setShadowUniforms(v.u, star, occ);
  if (v.cu) setShadowUniforms(v.cu, star, occ);
  if (v.ru) setShadowUniforms(v.ru, star, occ, b);
  const sdir = norm(sub(sim.pos(star.index), sim.pos(i)));
  toThree(sdir, v.u.uSunDirView.value).transformDirection(camera.matrixWorldInverse);
  if (v.ring && S.shadows) {
    v.u.uRingOn.value = 1;
    v.u.uRingN.value.set(0, 1, 0).applyQuaternion(v.mesh.quaternion).applyQuaternion(v.group.quaternion).normalize();
    v.u.uRingC.value.copy(v.group.position);
    v.u.uRingR.value.set(b.def.rings.inner, b.def.rings.outer);
  } else v.u.uRingOn.value = 0;
  if (v.atm) {
    const au = v.atm.material.uniforms;
    v.atm.visible = S.atmo;
    au.uCam.value.copy(camera.position).sub(v.group.position).divideScalar(R);
    toThree(sdir, au.uSun.value);
    const inside = au.uCam.value.length() < au.uAtm.value * 1.0005;
    v.atm.material.side = inside ? THREE.BackSide : THREE.FrontSide;
    v.atm.scale.setScalar(R * au.uAtm.value);
    au.uVis.value = inside && S.shadows ? 0.02 + 0.98 * sunOcclusion(star, b) : 1;
    // a moon's shadow also darkens the air above the ground it falls on
    let k = 0;
    if (S.shadows) for (const c of occ) {
      const o = occShape(c);
      au.uAOcc.value[k].copy(c.vis.group.position).sub(v.group.position).divideScalar(R).setW(o.r / R);
      au.uAOccM.value[k].copy(o.M).multiplyScalar(R); k++;
    }
    au.uAOccN.value = k;
    au.uSunA.value = Math.asin(Math.min(1, srcRadius(star) / star.vis.group.position.distanceTo(v.group.position)));
  }
}

function updateVisuals(frame, dtReal, tSec) {
  const days = daysSinceJ2000(simTime);
  const W = window.innerWidth, H = window.innerHeight;
  const focal = H / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  const labelBoxes = [];
  if (frame % 20 === 0) computePrimaries();
  visFrame++;
  mainStar = brightestStarFor(focus.index) || sim.bodies.find((b) => b.star);
  const bhs = [], lit = [], hot = [], lightJobs = [];

  for (const b of sim.bodies) {
    const i = b.index, v = b.vis;
    if (!v) continue;
    toThree(sub(sim.pos(i), origin), v.group.position);
    const R = b.rShow != null ? b.rShow : sim.rad[i];
    v.mesh.scale.setScalar(R);
    if (v.disk) v.disk.scale.setScalar(R);
    // heat cools on simulation time: a crater melt pool crusts over in hours, a global magma ocean glows for
    // decades to centuries. The displayed value eases in, so nothing pops on or off in a single frame.
    if (b.heat0 != null) b.heat = b.heat0 * Math.exp(-Math.abs(simTime - b.heatT0) / 1000 / (b.heatTau || 3e4));
    else b.heat = (b.heat || 0) * Math.exp(-dtReal / 25);
    if (b.heatHold) b.heat = Math.max(b.heat, b.heatHold); // temperature set in the editor: stays hot
    b.heatShow = (b.heatShow || 0) + (b.heat - (b.heatShow || 0)) * (1 - Math.exp(-dtReal / (b.heat > (b.heatShow || 0) ? 0.5 : 0.2)));
    if (b.rShow == null) b.rShow = sim.rad[i];
    b.rShow += (sim.rad[i] - b.rShow) * (1 - Math.exp(-dtReal / 0.8)); // radius grows smoothly after a merger

    let P, PM;
    const lockNow = b.lockRot || (b.def.locked && !b.spin && b.lockRot !== false);
    if (b.spin && !b.lockRot) ({ P, PM } = spinOrient(b, simTime)); // edited in the rotation editor
    else if (b.def.W0 !== undefined && frames[b.def.id] && !b.lockRot) ({ P, PM } = rotationAt(b.def, frames[b.def.id], days));
    else if (lockNow && b.primary && sim.bodies.includes(b.primary)) {
      const j = b.primary.index;
      const rr = sub(sim.pos(j), sim.pos(i)), vv = sub(sim.vel(i), sim.vel(j));
      P = norm(cross(scale(rr, -1), vv));
      PM = norm(sub(rr, scale(P, dot(rr, P))));
    } else {
      const ang = (days * 2 * Math.PI) % (2 * Math.PI);
      P = [0, 0, 1]; PM = [Math.cos(ang), Math.sin(ang), 0];
    }
    b._P = P; b._PM = PM;
    toThree(PM, _a); toThree(P, _b); _c.crossVectors(_a, _b);
    _m.makeBasis(_a, _b, _c); v.mesh.quaternion.setFromRotationMatrix(_m);
    if (b.def.spinH) { // interstellar objects: ʻOumuamua tumbles end over end (8.67 h) while its spin axis precesses (54.5 h)
      const ts = simTime / 3.6e6;
      v.mesh.quaternion.setFromAxisAngle(_b.set(0.3, 0.9, 0.3).normalize(), b.def.spinH2 ? (ts / b.def.spinH2 % 1) * 2 * Math.PI : 0);
      v.mesh.quaternion.multiply(_q.setFromAxisAngle(_b.set(0, 0, 1), (ts / b.def.spinH % 1) * 2 * Math.PI));
    }
    if (v.clouds) v.clouds.rotation.y = days * 0.6;
    // tidal deformation: a body near a much heavier one is pulled into a prolate shape along the line to it
    // (equilibrium tide ~ (M/m)(R/d)^3, fluid Love number ~1); as the break-up "dose" builds the stretching
    // runs away: spaghettification. Volume is preserved.
    if (!b.blackHole && !v.probe && R > 5) {
      let best = 0, bj = -1;
      if ((frame + i) % 4 === 0 || b._tidJ == null) for (let j = 0; j < sim.n; j++) {
        if (j === i || sim.gm[j] <= sim.gm[i]) continue;
        const dx = sim.px[j] - sim.px[i], dy = sim.py[j] - sim.py[i], dz = sim.pz[j] - sim.pz[i];
        const q = sim.gm[j] / (dx * dx + dy * dy + dz * dz) ** 1.5;
        if (q > best) { best = q; bj = j; }
      }
      if ((frame + i) % 4 === 0 || b._tidJ == null) { b._tidJ = bj; b._tidQ = best; } else { bj = b._tidJ < sim.n ? b._tidJ : -1; best = b._tidQ; }
      // a star being shredded keeps stretching as it loses its envelope
      const eps = bj < 0 ? 0 : Math.min(b.tde ? 7 : 6, 1.2 * best * R ** 3 / sim.gm[i] + 3 * (b.tidalDose || 0) ** 2 + (b.tde ? 6 * b.tde.lost / b.tde.m0 * Math.exp(-Math.max(0, simTime - b.tde.tPeri) / 1000 / (3 * b.tde.tdyn)) : 0)); // the remnant settles back once past the hole
      b._eps = eps;
      if (eps > 0.003) {
        toThree(norm(sub(sim.pos(bj), sim.pos(i))), _a);
        v.group.quaternion.setFromUnitVectors(_X, _a);
        const sq = 1 / Math.sqrt(1 + eps);
        v.group.scale.set(1 + eps, sq, sq);
        v.mesh.quaternion.premultiply(_q.copy(v.group.quaternion).invert());
        v.tidal = true;
      } else if (v.tidal) { v.group.quaternion.identity(); v.group.scale.set(1, 1, 1); v.tidal = false; }
    }
    if (b._occ) b._occ.f = -1; // shape changed this frame: shadows must not use a cached one
    if (b.def.type === 'comet' || b.def.comet) updateCometFx(b, v);

    const camDistB = camera.position.distanceTo(v.group.position);
    // beyond ~1000 light years a body is far below a pixel; its shaders would also overflow 32-bit floats
    const tooFar = camDistB > 1e16;
    if (!v.probe) v.group.visible = !tooFar;
    if (b.orbit && tooFar) b.orbit.visible = false;
    const screenR = R / camDistB * focal;
    b.screenR = screenR;
    if (v.surfWait) upgradeSurface(v); else if (v.surfUp && screenR > 24 && surfUpFrame !== frame) { surfUpFrame = frame; upgradeSurface(v); } // one full-size surface per frame

    if (v.probe) {
      v.group.visible = !b.hidden && !tooFar;
      const tgt = sim.bodies.find((x) => x.id === (PROBE_AIM[b.def.probe] === 'sun' ? 'sun' : 'earth'));
      if (b.def.surface) { if (b.surfQ && b.track) v.mesh.quaternion.copy(b.surfQ); const gp = v.mesh.userData.ground; if (gp) { gp.visible = !!b.track && !terrainOf(bodyById(b.def.surface)); gp.children[0].material.depthFunc = camDistB > 3 ? THREE.LessEqualDepth : THREE.AlwaysDepth; if (gp.userData.haze) gp.userData.haze.visible = camDistB < 1.2; } }
      else if (PROBE_AIM[b.def.probe] === 'tumble') { // the Roadster and its stage tumble slowly (period about 4.8 min)
        const per = probeById(b.def.probe)?.spin || 285.4;
        v.mesh.quaternion.setFromAxisAngle(_b.set(0.35, 0.9, 0.25).normalize(), ((simTime / 1000) % per) / per * 2 * Math.PI);
      } else if (tgt && tgt !== b) {
        toThree(norm(sub(sim.pos(tgt.index), sim.pos(i))), _a);
        if (b.def.probe === 'iss' || b.def.probe === 'hubble') { // flies LVLH-style: +y nadir, +z along the orbital velocity
          toThree(norm(sub(sim.vel(i), sim.vel(tgt.index))), _b); _b.addScaledVector(_a, -_b.dot(_a)).normalize();
          _c.crossVectors(_a, _b); _m.makeBasis(_c, _a, _b); v.mesh.quaternion.setFromRotationMatrix(_m);
        } else v.mesh.quaternion.setFromUnitVectors(_b.set(0, 1, 0), _a);
        const sunB = sim.bodies.find((x) => x.star);
        if (sunB && v.mesh.userData.joints) { toThree(norm(sub(sim.pos(sunB.index), sim.pos(i))), _a).applyQuaternion(_q.copy(v.mesh.quaternion).invert()); trackSun(v.mesh, _a); }
      }
    } else if (b.star) {
      v.mesh.material.uniforms.uTime.value = tSec;
      const Lsun = (R / 695700) ** 2 * ((b.def.teff || (b.def.id === 'sun' ? 5772 : 5772)) / 5772) ** 4;
      const lg = Math.log10(Math.max(1e-40, Lsun / (camDistB / AU) ** 2)); // flux relative to the Sun seen from Earth
      const gf = lg >= -3 ? 1 : Math.max(0.03, 1 + (lg + 3) * 0.1);
      const s = Math.max(R * 5, camDistB * 0.03 * gf);
      v.glow.scale.set(s, s, 1);
      v.glowFar = THREE.MathUtils.smoothstep(lg, -18, -13);
      if (v.light) lit.push([v.light, lg, v, b]);
      if (v.beams) { const L = Math.max(R * 4000, camDistB * 0.35); v.beams.scale.setScalar(L); v.beams.rotation.y = tSec * (v.beamKind === 'magnetar' ? 1.2 : 4.0); }
      const sv = sunOcclusion(b);
      v.sunVis = sv;
      v.glow.material.opacity = (0.04 + 0.96 * sv * sv) * v.glowFar;
    } else if (b.blackHole) {
      if (v.disk) { // the disk glows only while matter falls in: a quiet, isolated hole is black (only lensing shows)
        const ed = (b.def.agn ?? (b.def.fx === 'quasar' ? 0.3 : 0)) + Math.min(4, b._flare || 0) * 0.5;
        const act = ed > 0 ? THREE.MathUtils.clamp((Math.log10(ed) + 5) / 3, 0, 1) : 0;
        v.disk.material.uniforms.uTime.value = tSec; v.disk.material.uniforms.uAct.value = act; v.disk.visible = act > 0.003;
      }
      if (b._flare || v.flare) { // accretion flare of a tidal disruption event: hot inner flow, super-Eddington
        if (!v.flare) { v.flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(3.2, 2.6, 2.2), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); v.group.add(v.flare); }
        const fl = b._flare || 0, s = Math.max((b.capR || R * 50) * (1.2 + 0.6 * Math.min(1, fl)), camDistB * 0.015 * Math.min(1, fl * 3));
        v.flare.scale.set(s, s, 1); v.flare.material.opacity = Math.min(1, fl * 0.8); v.flare.visible = fl > 0;
      }
      if (v.beams) { const L = Math.max(R * 3e5, camDistB * 0.6); v.beams.scale.setScalar(L); }
      // the accretion disk is a light source: a quasar outshines its whole galaxy and lights planets near it
      const Lbh = v.disk ? srcLum(b) : 0;
      if (Lbh > 0) {
        if (!v.light) v.light = { color: new THREE.Color(), intensity: 3.4 };
        const act = THREE.MathUtils.smoothstep(Math.log10(Lbh / (L_EDD * sim.gm[i] / M_SUN_GM)), -5, -0.5); // dim, cool flow -> hot, blue-white quasar
        v.light.color.setRGB(1.0, 0.7 + 0.25 * act, 0.42 + 0.53 * act);
        lit.push([v.light, Math.log10(Math.max(1e-40, Lbh / (camDistB / AU) ** 2)), v, b]);
      }
      bhs.push(b);
    } else {
      lightJobs.push(b);
      if (v.terrain) {
        v.u.uHeight.value.z = S.relief / R;
        const want = camDistB < R * 3.5 ? ultraSphere() : SPHERE_HI; // dense mesh only near the surface
        if (v.mesh.geometry !== want) v.mesh.geometry = want;
      }
      v.u.uHeat.value.setRGB(Math.min(2, b.heatShow || 0), 0, 0);
      v.u.uHeatP.value.copy(v.group.position);
      v.u.uR.value = R;
      const iw = v.map && v.map.image && v.map.image.width;
      if (iw) v.u.uTexelKm.value = 2 * Math.PI * R / iw;
      const hs = b.heatSpot;
      // the molten area spreads from the crater as ejecta rain back down (minutes to hours of sim time)
      const grow = hs ? THREE.MathUtils.smoothstep(Math.abs(simTime - hs.t) / 1000, 0, hs.spread || 1) : 1;
      const ang = hs ? hs.ang0 + (hs.ang - hs.ang0) * grow : Math.PI;
      if (hs && (ang < Math.PI - 1e-3) && b.heat > 0.004) {
        if (!hs.local) { toThree(hs.dir, _a); hs.local = _a.clone().applyQuaternion(_q.copy(v.mesh.quaternion).invert()); }
        _a.copy(hs.local).applyQuaternion(v.mesh.quaternion);
        v.u.uHeatD.value.set(_a.x, _a.y, _a.z, Math.cos(ang));
      } else v.u.uHeatD.value.set(0, 1, 0, -2);
      v.u.uTime.value = tSec;
      // a molten world glows (blackbody, ~600-2300 K like the shader's lava) and lights its moons and debris
      const hl = Math.min(2, b.heatShow || 0);
      if (hl > 0.03 && !tooFar && !b.hidden) {
        const T = 600 + 850 * hl, tt = Math.min(1, hl / 2);
        const frac = hs && ang < Math.PI - 1e-3 && b.heat > 0.004 ? (1 - Math.cos(ang)) / 2 : 1; // share of the surface that is molten
        hot.push({ v, b, L: (R / 695700) ** 2 * (T / 5772) ** 4 * frac * 0.6, d: camDistB, color: new THREE.Color(1, 0.18 + 0.62 * tt * tt, 0.03 + 0.4 * tt ** 3) });
      }
    }

    const showOrbit = S.orbits && daySky < 0.4 && styleOf(b).orbit !== false && (!(b.def.sbKind || b.gen > 0) || S.smallOrbits || b === focus || selection.has(b)) && b.primary && sim.bodies.includes(b.primary) && (b !== focus || cam.dist > R * 60) && !(b.star && !b.primary.star && false);
    if (showOrbit) {
      if (frame % 6 === (i % 6) || b === focus || !b.orbitEl) updateOrbit(b);
      toThree(sub(add(sim.pos(b.primary.index), b.orbitShift || [0, 0, 0]), origin), b.orbit.position);
      const ps = (b.orbitSize || 0) / Math.max(camera.position.distanceTo(b.orbit.position), 1) * focal;
      b.orbit.visible = ps > 6 && !!b.orbitEl;
      b.orbit.material.opacity = b === focus ? Math.min(1, SET.orbitOpacity * 1.9) : SET.orbitOpacity;
      b.orbit.material.color.set(orbitColorOf(b));
    } else b.orbit.visible = false;
    drawTrail(b);

    if (S.labels) {
      screenOf(i, scr);
      let vis = !b.hidden && styleOf(b).label !== false && (!(b.def.sbKind || b.gen > 0) || S.smallOrbits || b === focus || selection.has(b) || (b.def.type === 'comet' && b.cometAct > 0.25) || screenR > (b.gen > 0 ? 60 : 3)) && scr.z < 1 && scr.x > -50 && scr.x < W + 50 && scr.y > -50 && scr.y < H + 50;
      if (vis && b.primary && b !== focus && (b.def.type === 'moon' || b.gen > 0)) {
        const ps = screenOf(b.primary.index, {});
        if (Math.hypot(ps.x - scr.x, ps.y - scr.y) < 34) vis = false;
      }
      if (vis && camDistB > 4e13 * (b.star ? 30 : 1) && b !== focus) vis = false; // other systems: only nearby ones are labelled
      if (vis && b.def.surface && b !== focus && !selection.has(b)) { // craft on a planet: named only from close by, on the near side
        const up = b.surf?.up; const cv = sub([origin[0] + camera.position.x, origin[1] - camera.position.z, origin[2] + camera.position.y], sim.pos(i));
        if (camDistB > 2500 || !up || dot(cv, up) < 0) vis = false;
      }
      if (vis && occluded(b)) vis = false;
      if (vis && b !== focus) for (const lb of labelBoxes) if (Math.abs(lb.x - scr.x) < 40 && Math.abs(lb.y - scr.y) < 12) { vis = false; break; }
      if (vis) labelBoxes.push({ x: scr.x, y: scr.y });
      b.label.style.display = vis ? '' : 'none';
      if (vis) {
        b.label.style.transform = `translate(${scr.x.toFixed(1)}px, ${scr.y.toFixed(1)}px)`;
        b.label.classList.toggle('big', screenR > 5);
        b.label.classList.toggle('focus', b === focus);
      }
    }
  }

  for (const b of lightJobs) lightBody(b);

  // gravitational lensing (thin point lens, background at infinity)
  const lu = lensPass.uniforms;
  let n = 0;
  for (const b of bhs) {
    if (n >= 4) break;
    screenOf(b.index, scr);
    if (scr.z > 1) continue;
    const d = camera.position.distanceTo(b.vis.group.position);
    const rs = schwarzschild(sim.gm[b.index]);
    const toUv = focal / H;
    lu.uBH.value[n].set(scr.x / W, 1 - scr.y / H, Math.min(Math.sqrt(2 * rs / d) * toUv, 0.6), Math.min(2.6 * rs / d * toUv, 0.5));
    n++;
  }
  lu.uN.value = n; lu.uAspect.value = W / H;
  // bodies nearer to the camera than every lensing hole are drawn unlensed on top
  const fg = [];
  if (n > 0) {
    let dMin = Infinity;
    for (const b of bhs) dMin = Math.min(dMin, camera.position.distanceTo(b.vis.group.position));
    for (const b of sim.bodies) {
      if (!b.vis || b.blackHole || !b.vis.group.visible) continue;
      if (camera.position.distanceTo(b.vis.group.position) + sim.rad[b.index] < dMin) fg.push(b.vis.group);
    }
  }
  setForeground(fg);

  // starlight: the star that dominates where the camera is lights the scene at full strength, others by how much
  // of their light arrives there, so a planet of Proxima is lit by Proxima and not by the Sun 4 light years away.
  // Light sources are stars and shining black holes (quasars, accretion flares); molten bodies add their own
  // glow with a real inverse-square falloff, measured against the dominant source.
  let lmax = -Infinity; for (const [, lg] of lit) lmax = Math.max(lmax, lg);
  if (!isFinite(lmax)) lmax = 0;
  const srcs = [], glows = [];
  for (const [L, lg, lv, lb] of lit) {
    L.intensity = 3.4 * Math.sqrt(Math.min(1, 10 ** (lg - lmax)));
    if (lv.group.visible) srcs.push({ v: lv, color: L.color, I: L.intensity, w: L.intensity, decay: 0, r: srcRadius(lb) });
  }
  const Fmain = 10 ** lmax; // flux of the dominant source at the camera, L_sun / AU^2
  for (const h of hot) {
    const w = 3.4 * h.L / (h.d / AU) ** 2 / Fmain;
    if (w > 2e-3) glows.push({ v: h.v, color: h.color, I: 3.4 * h.L * AU * AU / Fmain, w, decay: 2, r: sim.rad[h.b.index] });
  }
  srcs.sort((a, b) => b.w - a.w); glows.sort((a, b) => b.w - a.w);
  // the dominant source always keeps a slot; glowing bodies get at most two of the four
  const slots = srcs.slice(0, 1), rest = [...srcs.slice(1), ...glows.slice(0, 2)].sort((a, b) => b.w - a.w);
  slots.push(...rest.slice(0, STAR_LIGHTS.length - slots.length));
  for (let i = 0; i < STAR_LIGHTS.length; i++) {
    const P = STAR_LIGHTS[i], e = slots[i];
    if (e) { P.position.copy(e.v.group.position); P.color.copy(e.color); P.intensity = e.I; P.decay = e.decay; LIGHT_U.value[i].set(P.position.x, P.position.y, P.position.z, e.r); }
    else { P.intensity = 0; LIGHT_U.value[i].set(0, 0, 0, 0); }
  }
  // spacecraft, landers and rovers: shadowed by the big bodies closest to the camera (the Earth for the ISS,
  // Mars for a rover after sunset)
  if (mainStar && mainStar.vis) {
    CRAFT_U.uShadowsOn.value = S.shadows ? 1 : 0;
    CRAFT_U.uSunPos.value.copy(mainStar.vis.group.position); CRAFT_U.uSunR.value = srcRadius(mainStar);
    const near = [];
    for (const c of sim.bodies) if (c.vis && !c.vis.probe && !c.hidden && c.vis.group.visible) near.push([c, sim.rad[c.index] / Math.max(1e-9, camera.position.distanceTo(c.vis.group.position))]);
    near.sort((x, y) => y[1] - x[1]);
    CRAFT_U.uOccN.value = fillOcc(CRAFT_U.uOcc.value, CRAFT_U.uOccM.value, near.slice(0, MAX_OCC).map((x) => x[0]));
  }
  updateCosmos();
  // daylight sky: stars fade when the camera is inside a sunlit atmosphere
  let day = 0;
  const fv = focus.vis;
  if (fv && fv.atm && S.atmo && mainStar) {
    const au = fv.atm.material.uniforms;
    const h = au.uCam.value.length();
    if (h < au.uAtm.value) {
      const up = _a.copy(au.uCam.value).normalize();
      day = THREE.MathUtils.smoothstep(up.dot(au.uSun.value), -0.12, 0.08) * (1 - (h - 1) / (au.uAtm.value - 1));
    }
  }
  const sbody = walk?.body || drive?.body, sT = sbody && terrains.get(sbody.id);
  if (sT && sT.sunElev != null && !(sbody.vis?.atm)) day = Math.max(day, 0.75 * THREE.MathUtils.smoothstep(sT.sunElev, -1, 4)); // airless day: the glare of the ground hides faint stars
  daySky = (walk || drive) ? day : 0;
  const sb = +$('starBright').value * (1 - 0.97 * day) * (1 - 0.6 * glare) * cosmosSky;
  if (stars) stars.material.uniforms.uBright.value = sb;
  sky.material.color.setScalar(0.34 * sb);
  updateSky(sb, (1 - 0.97 * day) * (1 - 0.6 * glare) * cosmosSky, W, H);
  lensPass.enabled = n > 0 || frame < 3; // first frames compile the lensing shader up front
  updateFlare(dtReal);
}

// ---------------------------------------------------------------- night sky: constellations and planets as points
// constellation vertices are field stars: give each the velocity of its star so the figures change over the ages
function starVelToConstellations() {
  if (!stars || !constel?.lines) return;
  const P = stars.geometry.attributes.position.array, V = stars.geometry.attributes.vel.array, key = (x, y, z) => `${Math.round(x * 2000)},${Math.round(y * 2000)},${Math.round(z * 2000)}`;
  const map = new Map();
  for (let i = 0; i < P.length; i += 3) map.set(key(P[i], P[i + 1], P[i + 2]), i);
  const g = constel.lines.geometry, CP = g.attributes.position.array, out = new Float32Array(CP.length);
  let hit = 0;
  for (let i = 0; i < CP.length; i += 3) {
    let j = map.get(key(CP[i], CP[i + 1], CP[i + 2]));
    if (j === undefined) { // nearest field star by direction (the figures were matched to HYG stars, rounding may differ)
      let bd = 2e-6;
      for (let k = 0; k < P.length; k += 3) { const d = 1 - (P[k] * CP[i] + P[k + 1] * CP[i + 1] + P[k + 2] * CP[i + 2]); if (d < bd) { bd = d; j = k; } }
    }
    if (j !== undefined) { out[i] = V[j]; out[i + 1] = V[j + 1]; out[i + 2] = V[j + 2]; hit++; }
  }
  g.setAttribute('vel', new THREE.BufferAttribute(out, 3));
  constel.velHits = hit;
}
const _sk = new THREE.Vector3(), _sk2 = new THREE.Vector3(), _sk3 = new THREE.Vector3(), _zeroV = new THREE.Vector3();
function updateSky(sb, skyFade, W, H) {
  const obs = stars ? stars.material.uniforms.uObs.value : _zeroV;
  // constellations
  const on = !!SET.constLines;
  constel.lines.visible = on;
  const cu = constel.lines.material.uniforms;
  cu.uObs.value.copy(obs);
  if (stars) cu.uYr.value = stars.material.uniforms.uYr.value;
  cu.uOpacity.value = (SET.constOpacity ?? 0.55) * skyFade;
  // names: hidden behind the ground you stand on and behind any planet that fills a good part of the view
  const blockers = [];
  for (const b of sim.bodies) if (b.vis && !b.vis.probe && !b.hidden && b.vis.group.visible && (b.screenR || 0) > 20) blockers.push([_sk3.copy(b.vis.group.position).sub(camera.position).clone(), (b.rShow ?? sim.rad[b.index]) * 1.002]);
  const hidden = blockers.length ? (dir) => blockers.some(([c, R]) => { const t = c.dot(dir); return t > 0 && c.lengthSq() - t * t < R * R; }) || false : null;
  placeConstellationLabels(constel, skyCam, obs, W, H, on && SET.constNames ? Math.min(1, skyFade * 1.2) : 0, hidden);
  // planets, moons and small bodies as points of light at their apparent magnitude
  const A = skyPts.geometry.attributes, max = skyPts.userData.max;
  let n = 0;
  if (SET.skyPlanets) for (const b of sim.bodies) {
    const v = b.vis;
    if (!v || b.star || b.blackHole || v.probe || b.hidden || !v.group.visible || n >= max) continue;
    const sR = b.screenR || 0;
    if (sR > 3) continue; // a real disc: the mesh draws it
    const i = b.index, R = sim.rad[i];
    if ((visFrame + i) % 120 === 0 || !b._skyStar || !b._skyStar.vis || !sim.bodies.includes(b._skyStar)) b._skyStar = brightestStarFor(i);
    const st = b._skyStar;
    if (!st || !st.vis) continue;
    _sk.copy(v.group.position).sub(camera.position);
    const d = _sk.length();
    if (!(d > R * 1.01)) continue;
    _sk.divideScalar(d);
    _sk2.copy(st.vis.group.position).sub(v.group.position);
    const r = _sk2.length();
    const alpha = Math.acos(THREE.MathUtils.clamp(-_sk2.dot(_sk) / r, -1, 1)); // star - body - observer
    const p = b.def.albedo ?? ALBEDO[b.def.id] ?? (b.def.type === 'comet' ? 0.04 : 0.3);
    const F = p * (R / d) ** 2 * srcLum(st) / (r / AU) ** 2 * lambert(alpha);
    if (!(F > 0)) continue;
    // blend into the mesh as the disc grows past a pixel or two
    const m = -26.74 - 2.5 * Math.log10(F) - 2.5 * Math.log10(Math.max(1e-4, 1 - THREE.MathUtils.smoothstep(sR, 1.2, 3)));
    if (!(m < 12)) continue;
    A.position.setXYZ(n, _sk.x, _sk.y, _sk.z);
    _skc.set(b.color || '#ffffff').lerp(_skw, 0.45);
    A.color.setXYZ(n, _skc.r, _skc.g, _skc.b);
    A.mag.setX(n, m);
    skyIds[n] = b.id;
    n++;
  }
  skyPts.geometry.setDrawRange(0, n);
  if (n) { A.position.needsUpdate = A.color.needsUpdate = A.mag.needsUpdate = true; }
  skyPts.material.uniforms.uBright.value = sb;
}
const _skc = new THREE.Color(), _skw = new THREE.Color(1, 1, 1), skyIds = [];
// test hook: the sky points drawn last frame with their magnitude and screen position
function skyDebug() {
  const A = skyPts.geometry.attributes, out = [];
  for (let k = 0; k < skyPts.geometry.drawRange.count; k++) {
    const q = new THREE.Vector3(A.position.getX(k), A.position.getY(k), A.position.getZ(k)).multiplyScalar(50).project(skyCam);
    out.push({ id: skyIds[k], m: +A.mag.getX(k).toFixed(2), x: Math.round((q.x + 1) / 2 * innerWidth), y: Math.round((1 - q.y) / 2 * innerHeight), front: q.z < 1 });
  }
  return out;
}

const _d = new THREE.Vector3(), _e = new THREE.Vector3();
function occluded(b) {
  _d.copy(b.vis.group.position).sub(camera.position);
  const distB = _d.length(); _d.divideScalar(distB);
  for (const c of sim.bodies) {
    if (c === b || !c.vis || (c.screenR || 0) < 2 || c.vis.probe) continue; // a spacecraft in front never hides a planet's name
    if (b.def.surface && c.id === b.def.surface) continue; // its own planet: the horizon test in the label code decides
    _e.copy(c.vis.group.position).sub(camera.position);
    const t = _e.dot(_d);
    if (t <= 0 || t >= distB) continue;
    const R = sim.rad[c.index];
    if (_e.lengthSq() - t * t < R * R) return true;
  }
  return false;
}
function sunOcclusion(star, exclude = null, from = camera.position) {
  const sp = star.vis.group.position;
  _d.copy(sp).sub(from);
  const dist = _d.length(); _d.divideScalar(dist);
  const aS = Math.asin(Math.min(1, srcRadius(star) / dist));
  let vis = 1;
  for (const c of sim.bodies) {
    if (c === star || c === exclude || !c.vis || c.hidden || c.vis.probe) continue;
    vis *= 1 - occCoverCPU(from, _d, dist, aS, c);
    if (vis <= 0) return 0;
  }
  return vis;
}
let flareI = 0, glare = 0;
function updateFlare(dtReal) {
  const star = mainStar;
  let target = 0, x = 0, y = 0;
  if (S.flare && star && star.vis) {
    screenOf(star.index, scr);
    const W = window.innerWidth, H = window.innerHeight;
    if (scr.z < 1) {
      x = (scr.x / W * 2 - 1) * (W / H); y = -(scr.y / H * 2 - 1);
      // fade out smoothly as the Sun approaches the screen edge instead of popping
      const ex = 1 - THREE.MathUtils.smoothstep(Math.abs(scr.x / W * 2 - 1), 0.85, 1.05);
      const ey = 1 - THREE.MathUtils.smoothstep(Math.abs(scr.y / H * 2 - 1), 0.85, 1.05);
      const d = camera.position.distanceTo(star.vis.group.position);
      const big = 1 - THREE.MathUtils.smoothstep(star.screenR || 0, 25, 90); // no lens flare over a large close-up Sun
      target = Math.min(1, Math.pow(1.5e8 / d, 0.5)) * ex * ey * big * (star.vis.sunVis ?? sunOcclusion(star));
    }
  }
  // short exponential smoothing removes single-frame flicker
  const k = 1 - Math.exp(-(dtReal || 0.016) * 18);
  flareI += (target - flareI) * k;
  glare = flareI;
  flare.visible = flareI > 0.005;
  if (!flare.visible) return;
  for (const s of flare.children) {
    const { t, sx, sy, base } = s.userData;
    s.position.set(x * (1 - t), y * (1 - t), 0);
    s.scale.set(sx, sy, 1);
    s.material.color.copy(base).multiplyScalar(flareI * (t === 0 ? 1.0 : 0.16));
  }
}

// ================================================================ analysis tools (Universe Sandbox style)
// Trajectory prediction: a copy of the system (stars, planets, the focus and what matters around it) is
// integrated ahead in small slices every frame, so the predicted path and any upcoming collision show
// up live while you edit or throw bodies. Plus habitable zones, Hill spheres / Roche limits, velocity
// and gravity vectors, and a ruler between two selected bodies.
const PRED_N = 1200;
const predGeo = new THREE.BufferGeometry();
predGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PRED_N * 3), 3));
predGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(PRED_N * 4), 4));
const predLine = new THREE.Line(predGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
predLine.frustumCulled = false; predLine.visible = false; scene.add(predLine);
const predMark = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(3, 0.6, 0.3), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
predMark.visible = false; scene.add(predMark);
let pred = null, predShown = null, predVersion = 0, predIdle = 0;
function predRelevant(b, f, ref) {
  if (b === f || b === ref || b.star || b.blackHole) return true;
  if (b.track) return false; // kinematic bodies (probes, catalogued small bodies) do not steer anything
  const p = b.primary;
  if (p && (p.star || p.blackHole) && sim.gm[b.index] > 5e3) return true; // planets
  if (p === f && sim.gm[b.index] > sim.gm[f.index] * 0.005) return true; // the focus's big moons
  if (ref && p === ref && sim.gm[b.index] > sim.gm[f.index] * 0.05) return true; // siblings that can perturb it
  return false;
}
function startPrediction() {
  const f = focus;
  pred = null;
  if (!f || f.track || f.star && !f.primary) return;
  let ref = f.primary && sim.bodies.includes(f.primary) ? f.primary : null;
  if (!ref) { let best = null; for (const b of sim.bodies) if (b !== f && (!best || sim.gm[b.index] > sim.gm[best.index])) best = b; ref = best; }
  if (!ref) return;
  const list = sim.bodies.filter((b) => predRelevant(b, f, ref));
  const clones = list.map((b) => ({ id: b.id, pos: sim.pos(b.index), vel: sim.vel(b.index), GM: sim.gm[b.index], radius: sim.rad[b.index], star: b.star, blackHole: b.blackHole, tde: b.tde, name: b.name }));
  const ps = new Simulation(); ps.setBodies(clones); ps.collisions = S.collisions;
  const ti = list.indexOf(f), ri = list.indexOf(ref);
  const r = sub(sim.pos(f.index), sim.pos(ref.index)), v = sub(sim.vel(f.index), sim.vel(ref.index));
  const el = orbitalElements(r, v, sim.gm[f.index] + sim.gm[ref.index]);
  let horizon = el && el.e < 1 ? el.period * 1.02 : 3 * len(r) / Math.max(len(v), 1e-3);
  horizon = Math.min(Math.max(horizon, 3600), 400 * 31557600);
  ps.maxDt = Math.max(sim.maxDt, horizon / 6000);
  const P = { ps, f, ref, tgt: clones[ti], rf: clones[ri], horizon, t: 0, n: 0, pts: new Float64Array(PRED_N * 3), hit: null, ver: predVersion, t0: simTime };
  ps.onCollision = (big, small, info) => { if (!P.hit && (big === P.tgt || small === P.tgt)) P.hit = { t: P.t, other: big === P.tgt ? small : big, rel: sub(info.point, P.rf === big || P.rf === small ? info.point : ps.pos(P.rf.index)) }; };
  pred = P;
}
function stepPrediction(budgetMs) {
  const P = pred; if (!P) return;
  const t0 = performance.now(), dtS = P.horizon / (PRED_N - 1);
  while (P.n < PRED_N && !P.hit && performance.now() - t0 < budgetMs) {
    const target = P.n * dtS;
    if (P.t < target - 1e-6) { P.t += P.ps.advance(target - P.t, Math.max(0.5, budgetMs - (performance.now() - t0))); if (P.t < target - 1e-6) continue; }
    if (!P.ps.bodies.includes(P.tgt) || !P.ps.bodies.includes(P.rf)) { P.hit = P.hit || { t: P.t, other: null }; break; }
    const a = P.ps.pos(P.tgt.index), c = P.ps.pos(P.rf.index);
    P.pts[P.n * 3] = a[0] - c[0]; P.pts[P.n * 3 + 1] = a[1] - c[1]; P.pts[P.n * 3 + 2] = a[2] - c[2];
    P.n++;
  }
  if (P.n >= PRED_N || P.hit) P.done = true;
}
function updatePrediction(dtReal) {
  if (!S.predict || !focus || free) { predLine.visible = predMark.visible = false; pred = predShown = null; return; }
  if (!pred || pred.f !== focus || pred.ver !== predVersion) startPrediction();
  if (!pred) { predLine.visible = predMark.visible = false; return; }
  stepPrediction(paused ? 6 : 3);
  if (pred.done) {
    predShown = pred; predIdle += dtReal;
    // refresh: a little sim time has gone by, or the scene changed
    if ((objDrag && predIdle > 0.15) || (predIdle > 0.6 && (Math.abs(simTime - pred.t0) / 1000 > pred.horizon * 0.01 || predIdle > 3))) { predIdle = 0; startPrediction(); }
  }
  const P = pred.done || !predShown || predShown.f !== focus ? pred : predShown;
  if (!sim.bodies.includes(P.ref) || P.n < 2) { predLine.visible = false; return; }
  const pa = predGeo.attributes.position.array, ca = predGeo.attributes.color.array, col = new THREE.Color(focus.color || '#9cf');
  // vertices relative to the path's first point (the body itself): GPU floats are exact near the body even when the
  // reference body is billions of light years away (a path drawn relative to the far reference drifted off the body)
  const b0 = [P.pts[0], P.pts[1], P.pts[2]];
  for (let k = 0; k < P.n; k++) {
    pa[k * 3] = P.pts[k * 3] - b0[0]; pa[k * 3 + 1] = P.pts[k * 3 + 2] - b0[2]; pa[k * 3 + 2] = -(P.pts[k * 3 + 1] - b0[1]);
    const a = (1 - k / PRED_N) * 0.85, dash = (k >> 3) & 1 ? 0.35 : 1; // dashed, fading into the future
    ca[k * 4] = col.r; ca[k * 4 + 1] = col.g; ca[k * 4 + 2] = col.b; ca[k * 4 + 3] = a * dash;
  }
  predGeo.setDrawRange(0, P.n); predGeo.attributes.position.needsUpdate = predGeo.attributes.color.needsUpdate = true;
  toThree(sub(add(sim.pos(P.ref.index), b0), origin), predLine.position); predLine.visible = true;
  if (P.hit && P.n) {
    const k = P.n - 1; toThree(sub(add(sim.pos(P.ref.index), [P.pts[k * 3], P.pts[k * 3 + 1], P.pts[k * 3 + 2]]), origin), predMark.position);
    const s = predMark.position.distanceTo(camera.position) * 0.03; predMark.scale.set(s, s, 1); predMark.visible = true;
  } else predMark.visible = false;
}
const predictionRow = () => {
  const P = predShown && predShown.f === focus ? predShown : null;
  if (!S.predict || !P) return null;
  if (P.hit) return ['Przewidywanie', `<b class="warn">zderzenie${P.hit.other ? ' z: ' + P.hit.other.name : ''} za ${fmtTime(P.hit.t)}</b>`];
  return ['Przewidywanie', `brak zderzeń przez ${fmtTime(P.horizon)}`];
};

// ---- habitable zones: conservative limits of Kopparapu et al. 2013 (0.95-1.67 AU for the Sun, S_eff 1.11-0.36)
const hzRings = new Map();
// a glowing disk in the star's orbital plane: orange-red where it is too hot, green in the habitable zone,
// blue where water freezes; the colours fade out softly, the zone edges are drawn as fine lines
const HZ_EXT = 3; // disk radius in units of the outer edge of the zone
const HZ_GEO = new THREE.CircleGeometry(1, 256).rotateX(-Math.PI / 2);
function hzMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uIn: { value: 0.57 / HZ_EXT }, uOut: { value: 1 / HZ_EXT }, uA: { value: 1 } },
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec2 vP;
      void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <logdepthbuf_pars_fragment>
      uniform float uIn, uOut, uA; varying vec2 vP;
      void main() {
        #include <logdepthbuf_fragment>
        float r = length(vP);
        float w = fwidth(r);
        vec3 hot = mix(vec3(1.0, 0.85, 0.4), vec3(1.0, 0.28, 0.08), smoothstep(0.0, uIn, r));
        vec3 cold = vec3(0.25, 0.5, 1.0);
        vec3 life = vec3(0.25, 0.95, 0.45);
        float inHot = 1.0 - smoothstep(uIn - w, uIn + w, r), inCold = smoothstep(uOut - w, uOut + w, r);
        vec3 c = mix(mix(life, hot, inHot), cold, inCold);
        float a = inHot * (0.03 + 0.09 * smoothstep(uIn * 0.3, uIn, r))        // hot: brighter toward the zone edge, star glare covers the middle
                + (1.0 - inHot) * (1.0 - inCold) * 0.1                          // habitable band
                + inCold * 0.07 * pow(1.0 - smoothstep(uOut, 1.0, r), 1.5);               // cold: fades away outward
        float edge = (1.0 - smoothstep(0.0, 1.6 * w, abs(r - uIn))) + (1.0 - smoothstep(0.0, 1.6 * w, abs(r - uOut)));
        a += edge * 0.3;
        gl_FragColor = vec4(c * a * uA * 0.4, 1.0); // the scene is tone-mapped and bloomed: keep the glow faint
      }`,
  });
}
function starLum(s) {
  const d = s.def || {};
  if (d.teff && sim.rad[s.index]) return (sim.rad[s.index] / 695700) ** 2 * (d.teff / 5772) ** 4; // Stefan-Boltzmann from radius and temperature
  const m = sim.gm[s.index] / SUN_GM; return Math.pow(m, m < 0.43 ? 2.3 : 4);
}
function updateHZ() {
  for (const [s, m] of hzRings) if (!S.hz || !sim.bodies.includes(s)) { scene.remove(m); m.material.dispose(); hzRings.delete(s); }
  if (!S.hz) return;
  for (const s of sim.bodies) {
    if (!s.star || s.def?.id === 'cat_sgra') continue;
    let m = hzRings.get(s);
    if (!m) { m = new THREE.Mesh(HZ_GEO, hzMaterial()); m.frustumCulled = false; m.renderOrder = -1; scene.add(m); hzRings.set(s, m); }
    // conservative limits of Kopparapu et al. 2013: S_eff 1.11 (inner) to 0.36 (outer) of Earth's flux
    const L = Math.max(starLum(s), 1e-8), rIn = Math.sqrt(L / 1.11) * AU, rOut = Math.sqrt(L / 0.36) * AU;
    m.scale.setScalar(rOut * HZ_EXT);
    m.material.uniforms.uIn.value = rIn / (rOut * HZ_EXT); m.material.uniforms.uOut.value = 1 / HZ_EXT;
    toThree(sub(sim.pos(s.index), origin), m.position);
    // seen from inside the zone the disk would tint the whole sky: fade it in from far enough out, and out again when the star is a speck
    const d = m.position.distanceTo(camera.position) / rOut;
    m.material.uniforms.uA.value = Math.min(1, Math.max(0, (d - 0.4) / 1.2)) * Math.min(1, Math.max(0, (4000 - d) / 3000));
    m.visible = m.material.uniforms.uA.value > 0.005;
  }
}
function hzRow(i) {
  const Seff = stellarFluxAt(i) / 1361;
  if (!(Seff > 0)) return null;
  return ['Strefa życia', Seff > 1.11 ? `za gorąco (${Seff.toFixed(2).replace('.', ',')} × strumień Ziemi)` : Seff < 0.36 ? `za zimno (${Seff.toPrecision(2).replace('.', ',')} × strumień Ziemi)` : '<b style="color:#5fe08f">w strefie życia</b>'];
}

// ---- Hill sphere (where the body's own gravity wins over its primary's tide) and Roche limit
const hillMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 36, 18), new THREE.MeshBasicMaterial({ color: 0x5aa8ff, wireframe: true, transparent: true, opacity: 0.12, depthWrite: false }));
const rocheMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 36, 18), new THREE.MeshBasicMaterial({ color: 0xff6a4a, wireframe: true, transparent: true, opacity: 0.2, depthWrite: false }));
hillMesh.visible = rocheMesh.visible = false; hillMesh.frustumCulled = rocheMesh.frustumCulled = false; scene.add(hillMesh, rocheMesh);
function hillRadius(b) {
  const p = b.primary; if (!p || !sim.bodies.includes(p)) return 0;
  const r = sub(sim.pos(b.index), sim.pos(p.index)), v = sub(sim.vel(b.index), sim.vel(p.index));
  const el = orbitalElements(r, v, sim.gm[b.index] + sim.gm[p.index]);
  const a = el && el.e < 1 ? el.a * (1 - el.e) : len(r);
  return a * Math.cbrt(sim.gm[b.index] / (3 * sim.gm[p.index]));
}
// fluid Roche limit for a satellite of rocky-icy density (2 g/cm³) around the body
const rocheLimit = (b) => 2.44 * sim.rad[b.index] * Math.cbrt(((sim.gm[b.index] / G_KM) / (4.18879 * sim.rad[b.index] ** 3)) / 2e12);
function updateSpheres() {
  if (!S.hill || !focus || focus.track) { hillMesh.visible = rocheMesh.visible = false; return; }
  const c = sub(sim.pos(focus.index), origin), rh = hillRadius(focus), rr = focus.blackHole ? 0 : rocheLimit(focus);
  toThree(c, hillMesh.position); hillMesh.scale.setScalar(rh); hillMesh.visible = rh > sim.rad[focus.index];
  rocheMesh.position.copy(hillMesh.position); rocheMesh.scale.setScalar(rr); rocheMesh.visible = rr > sim.rad[focus.index];
}

// ---- velocity (relative to the primary) and gravitational acceleration arrows
const vecPool = [];
function arrowFor(k) {
  if (!vecPool[k]) {
    const v = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 1, 0x7fe0ff, 0.22, 0.1);
    const g = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 1, 0xffa64a, 0.22, 0.1);
    for (const a of [v, g]) { a.line.material.depthTest = a.cone.material.depthTest = false; a.renderOrder = 5; a.frustumCulled = false; scene.add(a); }
    const lab = document.createElement('div'); lab.className = 'veclabel'; $('labels').appendChild(lab);
    vecPool[k] = { v, g, lab };
  }
  return vecPool[k];
}
function updateVectors() {
  const list = S.vectors && focus ? [focus, ...[...selection].filter((b) => b !== focus && alive(b))].slice(0, 8) : [];
  let k = 0;
  for (const b of list) {
    const i = b.index, p = b.primary && sim.bodies.includes(b.primary) ? b.primary : null;
    const vel = p ? sub(sim.vel(i), sim.vel(p.index)) : sim.vel(i), sp = len(vel);
    const A = arrowFor(k++), at3 = toThree(sub(sim.pos(i), origin), new THREE.Vector3());
    const L = Math.max(at3.distanceTo(camera.position) * 0.12, (b.rShow || sim.rad[i]) * 2.2);
    A.v.position.copy(at3); A.v.setDirection(toThree(norm(vel), _a)); A.v.setLength(L, L * 0.16, L * 0.07); A.v.visible = sp > 0;
    const acc = [sim.ax[i], sim.ay[i], sim.az[i]], ga = len(acc);
    A.g.position.copy(at3); A.g.setDirection(toThree(scale(acc, 1 / (ga || 1)), _a)); A.g.setLength(L * 0.7, L * 0.12, L * 0.06); A.g.visible = ga > 0;
    const tip = toThree(norm(vel), new THREE.Vector3()).multiplyScalar(L).add(at3).project(camera);
    if (tip.z < 1) { A.lab.style.display = ''; A.lab.style.transform = `translate(${(tip.x * 0.5 + 0.5) * window.innerWidth + 6}px, ${(-tip.y * 0.5 + 0.5) * window.innerHeight - 8}px)`; A.lab.textContent = fmtSpeed(sp) + (p ? ` wzgl. ${p.name}` : ''); }
    else A.lab.style.display = 'none';
  }
  for (; k < vecPool.length; k++) { vecPool[k].v.visible = vecPool[k].g.visible = false; vecPool[k].lab.style.display = 'none'; }
}

// ---- ruler: distance and light time between two selected bodies
const rulerGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
const rulerLine = new THREE.Line(rulerGeo, new THREE.LineDashedMaterial({ color: 0xffe27a, dashSize: 1, gapSize: 0.6, transparent: true, opacity: 0.9, depthTest: false }));
rulerLine.frustumCulled = false; rulerLine.visible = false; rulerLine.renderOrder = 6; scene.add(rulerLine);
const rulerLab = document.createElement('div'); rulerLab.className = 'veclabel ruler'; $('labels').appendChild(rulerLab); rulerLab.style.display = 'none';
function updateRuler() {
  const two = [...selection].filter(alive);
  if (!S.ruler || two.length !== 2) { rulerLine.visible = false; rulerLab.style.display = 'none'; return; }
  const [a, b] = two, A = toThree(sub(sim.pos(a.index), origin), new THREE.Vector3()), B = toThree(sub(sim.pos(b.index), origin), new THREE.Vector3());
  const arr = rulerGeo.attributes.position.array; arr.set([A.x, A.y, A.z, B.x, B.y, B.z]); rulerGeo.attributes.position.needsUpdate = true;
  const D = A.distanceTo(B); rulerLine.material.dashSize = D / 40; rulerLine.material.gapSize = D / 80; rulerLine.computeLineDistances(); rulerLine.visible = true;
  const d = len(sub(sim.pos(a.index), sim.pos(b.index))) - sim.rad[a.index] - sim.rad[b.index];
  const vr = dot(sub(sim.vel(b.index), sim.vel(a.index)), norm(sub(sim.pos(b.index), sim.pos(a.index))));
  const m = A.clone().add(B).multiplyScalar(0.5).project(camera);
  if (m.z < 1) {
    rulerLab.style.display = ''; rulerLab.style.transform = `translate(${(m.x * 0.5 + 0.5) * window.innerWidth + 8}px, ${(-m.y * 0.5 + 0.5) * window.innerHeight}px)`;
    rulerLab.innerHTML = `${fmtDist(Math.max(0, d))} <span class="dim">(powierzchnie) · światło ${fmtLight(d)} · ${vr < 0 ? 'zbliżają się' : 'oddalają się'} ${fmtSpeed(Math.abs(vr))}</span>`;
  } else rulerLab.style.display = 'none';
}
function updateTools(dtReal) { updatePrediction(dtReal); updateHZ(); updateSpheres(); updateVectors(); updateRuler(); }

// ================================================================ fast mode for high time warp
// Above about 5 days per second the integrator can't follow the moons (Phobos circles Mars in 7.6 h), so moons and
// planets of other stars, asteroids and comets switch to exact Kepler orbits around their primary; the planets and anything
// on an unbound or grazing path stay fully N-body. Above 20 years per second (Mercury would go round 80 times a second)
// the planets of the Sun ride on Kepler orbits too, unless something other than the Sun pulls on them noticeably
// (a visiting star or black hole): then the cost per frame no longer grows with the speed, up to thousands of years per
// second. The integrator keeps the barycentre of each star with its planets, so the Sun still wobbles. Both modes switch
// back off below their thresholds.
const FAST_WARP = 4e5, ULTRA_WARP = 20 * 31557600;
let fastOn = false, fastUltra = false, fastFrame = -99, fastN = -1;
function syncFastMode() {
  const span = jumpGoal ? jumpGoal.total : Math.abs(warp);
  const want = jumpGoal ? span > 20 * 86400 : span >= FAST_WARP;
  const ultra = want && (jumpGoal ? span > 50 * 31557600 : span >= ULTRA_WARP);
  if (!want) { if (fastOn) { sim.setKepler([]); fastOn = false; fastUltra = false; } return; }
  if (fastOn && ultra === fastUltra && frame - fastFrame < 30 && sim.n === fastN) return;
  computePrimaries();
  const pairs = [], n = sim.n, gm = sim.gm, intr = fastIntruders();
  for (const b of sim.bodies) {
    const p = b.primary;
    if (!p || b.track || p.track || b.star || !sim.bodies.includes(p)) continue;
    if (intr.length && perturbedBy(b, p, intr)) continue; // a black hole or star passing by: integrate it for real
    const i = b.index, j = p.index, mu = gm[i] + gm[j];
    // around the central star only small bodies (asteroids, comets, dwarf planets: they barely pull on anything) ride on
    // Kepler orbits; the planets stay N-body, except in the fastest mode when nothing but their star pulls on them much
    if (!p.primary && !p.def?.sysId && gm[i] > 1000) {
      if (!ultra) continue;
      const pi = sim.pos(i), own = mu / dot(sub(pi, sim.pos(j)), sub(pi, sim.pos(j)));
      let worst = 0;
      for (let k = 0; k < n; k++) {
        if (k === i || k === j || sim.ghost[k] || gm[k] < 1) continue;
        const o = sim.bodies[k]; if (o.primary === b) continue; // its own moons travel with it
        const d = sub(sim.pos(k), pi), a = gm[k] / dot(d, d);
        if (a > worst) worst = a;
      }
      if (worst > 0.02 * own) continue;
    }
    const r = sub(sim.pos(i), sim.pos(j)), v = sub(sim.vel(i), sim.vel(j)), R = len(r);
    const E = dot(v, v) / 2 - mu / R; if (E >= 0) continue; // unbound: leave it to the integrator
    const a = -mu / (2 * E), h = len(cross(r, v)), e = Math.sqrt(Math.max(0, 1 - h * h / (mu * a)));
    if (a * (1 - e) < (sim.rad[i] + sim.rad[j]) * 1.5) continue; // grazing or colliding: keep it exact
    pairs.push([i, j]);
  }
  sim.setKepler(pairs); fastOn = true; fastUltra = ultra; fastFrame = frame; fastN = sim.n;
}

// Intruders that can upset Kepler orbits in fast mode: black holes, stars that are not part of a catalog system, and heavy or
// unbound bodies that came from outside (a rogue planet). Each comes with how far it can move before the next re-check.
function fastIntruders() {
  const root = sim.bodies.find((b) => !b.primary && !b.track);
  if (!root) return [];
  const R = root.index, GR = sim.gm[R], out = [];
  const horizon = (jumpGoal ? Math.min(jumpGoal.remaining, 86400 * 30) : Math.abs(warp) * 0.6); // sim seconds until the next re-check
  for (const k of sim.bodies) {
    const i = k.index;
    if (k === root || k.track || sim.ghost[i] || k.def?.sysId) continue;
    const gm = sim.gm[i], r = sub(sim.pos(i), sim.pos(R)), v = sub(sim.vel(i), sim.vel(R));
    const unbound = dot(v, v) / 2 - (GR + gm) / len(r) >= 0;
    if (k.blackHole || k.star || gm > 0.01 * GR || (unbound && gm > 1e-7 * GR)) out.push({ k, i, gm, reach: len(v) * horizon });
  }
  return out;
}
// tide of the intruders on b's orbit around p, relative to p's own pull, with each intruder moved as close as it can get
function perturbedBy(b, p, intr) {
  const i = b.index, j = p.index, r = sub(sim.pos(i), sim.pos(j)), R = len(r), own = sim.gm[j] / (R * R);
  for (const q of intr) {
    if (q.i === i || q.i === j) continue;
    const d = Math.max(len(sub(sim.pos(q.i), sim.pos(j))) - q.reach, R * 1.5);
    if (q.gm * ((1 / (d - R) ** 2) - 1 / (d * d)) > 1e-4 * own) return true;
  }
  return false;
}

// ================================================================ main loop
let last = performance.now(), frame = 0, rateAvg = 0, surfUpFrame = -1;
// CPU time per frame given to physics; shrinks when frames get slow so the view stays smooth at high time warp
let physBudget = 12, last0 = performance.now();
function loop(now) {
  const dtRaw = Math.max(0, (now - last) / 1000), dtReal = Math.min(dtRaw, 0.1);
  last = now; frame++;
  const fms = (now - last0) ; last0 = now;
  if (fms > 21) physBudget = Math.max(3, physBudget * 0.85); else if (fms < 18) physBudget = Math.min(12, physBudget + 0.25);
  let advanced = 0;
  try {
    const swPre = swarmPre();
    if (jumpGoal) {
      syncFastMode();
      const did = sim.advance(jumpGoal.sign * Math.min(jumpGoal.remaining, timeRoom(jumpGoal.sign)), 45);
      debris.advance(sim, did);
      simTime += did * 1000; jumpGoal.remaining -= Math.abs(did);
      if (jumpGoal.remaining <= 1e-6) { jumpGoal = null; toast('Gotowe'); }
      else if (timeRoom(jumpGoal.sign) <= 0) { jumpGoal = null; calendarEnd(); }
      else $('rate').textContent = `przewijanie ${Math.round((1 - jumpGoal.remaining / jumpGoal.total) * 100)}%`;
    } else if (!paused) {
      syncFastMode();
      const room = timeRoom(direction);
      if (room > 0) advanced = sim.advance(Math.min(warp * dtReal, room) * direction, physBudget); else calendarEnd();
      debris.advance(sim, advanced);
      simTime += advanced * 1000;
    }
    swarmPost(swPre);
    feedCaptured(advanced);
    updateProbes();
    applyObjDrag();
    processEvents();
    checkTidal(jumpGoal ? 0 : advanced);
    bhPassThrough(jumpGoal ? 0 : advanced);
    // measured speed of simulated time, smoothed over about half a second of real time
    // (against the real frame time: below 10 frames per second the clock is held back and that shows here)
    if (dtRaw > 0) { const k = 1 - Math.exp(-dtRaw / 0.5); rateAvg += (Math.abs(advanced) / dtRaw - rateAvg) * k; }
    if (!sim.bodies.includes(focus)) focus = sim.bodies[0];
    if (focus) {
      updateCamera(dtReal);
      recordTrails(now);
      updateVisuals(frame, dtReal, now / 1000);
      updateLock(); autoMaterialize(); pumpExo(3);
      updateGroundLayer(dtReal);
      updateTerrains(dtReal);
      updateBelts();
      updateGrid();
      drawDebris();
      updateFlashes(dtReal); updateFx(dtReal); updatePulses(); updateSounds(); updateIssCamSeq();
      updateSelectionUI();
      updateTools(dtReal);
    }
    composer.render(dtReal);
    renderShip();
    if (wantShot) {
      wantShot = false;
      canvas.toBlob((blob) => { download(blob, `solar-sandbox-${new Date().toISOString().replace(/[:.]/g, '-')}.png`); toast('Zapisano zrzut ekranu'); });
    }
    recordHistory(now);
    if (frame % 5 === 0 && focus) {
      const d = new Date(simTime);
      if (!DATE_OK(simTime)) {
        $('date').textContent = fmtYearFar(simTime); $('dateBtnText').textContent = fmtYearFar(simTime);
        const age = cosmicTime.age; $('time').textContent = age > 0 ? `Wszechświat ma ${(age / 1e9).toLocaleString('pl-PL', { maximumFractionDigits: 3 })} mld lat` : 'przed Wielkim Wybuchem';
      } else {
        $('date').textContent = isNaN(d) ? '—' : fmtDay(d);
        if (!isNaN(d)) $('dateBtnText').textContent = fmtDayShort(d);
        $('time').textContent = isNaN(d) ? '' : d.toLocaleTimeString('pl-PL') + ' czasu lokalnego';
      }
      if (!jumpGoal) showRate();
      updateInfo();
    }
  } catch (err) { console.error(err); }
  requestAnimationFrame(loop);
}

// ================================================================ start
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); toast('Utracono kontekst grafiki, odświeżam…'); setTimeout(() => location.reload(), 1500); });
resetToDate(new Date());
setWarp(warp);
applyOpts();
updateUndoButtons();
initHD();
$('driveBtn').onclick = () => { if (focus?.def?.probe) enterDrive(focus.def.probe); };
window.__solar = { get sounds() { return sounds; }, get pulses() { return pulses; }, skyDebug: () => skyDebug(), get SET() { return SET; }, commitSettings: () => { commit(); }, get simTime() { return simTime; }, get rateAvg() { return rateAvg; }, get fastOn() { return fastOn; }, renderer, get belts() { return belts; }, advanceRaw: (sec, chunk = 86400) => { let left = sec; while (left > 0) { const pre = swarmPre(); const d = sim.advance(Math.min(chunk, left), 1e9); debris.advance(sim, d); simTime += d * 1000; left -= d; processEvents(); swarmPost(pre); } }, spawnPresetAt: (id, rel, vel, refId) => { const b = spawnPreset(PRESETS.find((p) => p.id === id), rel, vel, bodyById(refId || 'sun')); afterStructureChange(); return b.id; }, get drive() { return drive; }, enterDrive: (...a) => enterDrive(...a), exitDrive: () => exitDrive(false), enterWalk: (la, lo, id) => enterWalk(la, lo, '', bodyById(id)), latLonAt: (x, y, id) => latLonAt(x, y, bodyById(id)), get terrQ() { return terrQ; }, camPos: () => camera.position.toArray(), get terrains() { return terrains; }, focusNow: (id, d) => { const b = sim.bodies.find((x) => x.id === id); focus = b; transition = null; cam.dist = cam.distT = d || b.radius * 4; buildInfo(); }, sim, scene, get focus() { return focus; }, setFocus, cam, setWarp, togglePause, resetToDate, S, api, undo, redo, debris, composer, jump, get selection() { return selection; }, get pred() { return predShown; }, trip: { start: (id) => startTrip(id), get state() { return trip; }, lock: (id) => lockOn(id), scale: (i) => zoomToScale(i), get cosmos() { return cosmos; }, materialize: (id) => materialize(tripFind(id)), view: (id, k = 3, dir = [0.5, 0.3, 0.81]) => { const t = tripFind(id); if (!free) enterFree(); const p = tripPos(t), d = norm(dir); free.rel = sub(add(p, scale(d, t.size * k)), sim.pos(focus.index)); lockOn(id); } }, spawnCatalog: (id, rel) => { const b = spawnPreset(CATALOG.find((c) => c.id === id), rel || [0, 0, 0], [0, 0, 0]); afterStructureChange(); return b.id; }, get free() { return free; }, get walk() { return walk; }, walkSet: (o) => { if (walk) Object.assign(walk, o); }, get ground() { return ground; }, shipView: (x, y, z, rx, ry, rz) => { shipGroup.position.set(x, y, z); if (free?.ship) { free.ship.fixView = x == null ? null : [x, y, z, rx, ry, rz]; } }, get ship() { return free?.ship; }, get shipModel() { return shipModel; } };
// pre-compile the shaders used by collision fragments and flashes so the first impact does not hitch
try {
  const warm = buildVisual({ id: 'frag_warm', gen: 1, radius: 1, color: '#c98a5a', GM: 1, def: { type: 'custom', procedural: { base: '#6b4a34', light: '#d8a070', dark: '#2a1a12', craters: 0.4 } } }, quality);
  const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  warm.group.add(fl); scene.add(warm.group);
  // the fading copy used while an impactor sinks in is a transparent variant: compile it up front too
  const warm2 = buildVisual({ id: 'frag_warm2', gen: 1, radius: 1, color: '#c98a5a', GM: 1, def: { type: 'custom', procedural: { base: '#6b4a34', light: '#d8a070', dark: '#2a1a12', craters: 0.4 } } }, quality);
  fadeable(warm2); scene.add(warm2.group);
  renderer.compile(scene, camera);
  scene.remove(warm.group); disposeVisual(warm); fl.material.dispose(); scene.remove(warm2.group); disposeVisual(warm2);
} catch (e) { console.warn('warm-up', e); }
requestAnimationFrame(loop);

// ---------------------------------------------------------------- tooltips (styled, replace native titles)
{
  const tip = document.createElement('div'); tip.id = 'tip'; document.body.appendChild(tip);
  let timer = 0;
  const conv = (el) => { if (el.title) { el.dataset.tip = el.title; el.removeAttribute('title'); } };
  document.querySelectorAll('[title]').forEach(conv);
  new MutationObserver(() => document.querySelectorAll('[title]').forEach(conv)).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] });
  document.addEventListener('pointerover', (e) => {
    const el = e.target.closest?.('[data-tip]');
    clearTimeout(timer); tip.classList.remove('show');
    if (!el) return;
    timer = setTimeout(() => {
      tip.textContent = el.dataset.tip;
      const r = el.getBoundingClientRect();
      tip.classList.add('show');
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      let x = r.left + r.width / 2 - tw / 2, y = r.bottom + 8;
      if (y + th > innerHeight - 4) y = r.top - th - 8;
      tip.style.left = Math.max(6, Math.min(innerWidth - tw - 6, x)) + 'px'; tip.style.top = y + 'px';
    }, 380);
  });
  document.addEventListener('pointerdown', () => { clearTimeout(timer); tip.classList.remove('show'); });
}

// ---------------------------------------------------------------- catalogue: stars, exoplanets, black holes
function orbitState(mu, a, e, plane = 0) {
  // periapsis position and velocity of an orbit with a random orientation in (or near) the ecliptic
  const th = Math.random() * Math.PI * 2, inc = (Math.random() - 0.5) * 0.04 + plane;
  const rp = a * (1 - e), vp = Math.sqrt(mu * (1 + e) / rp);
  const ux = [Math.cos(th), Math.sin(th) * Math.cos(inc), Math.sin(th) * Math.sin(inc)];
  const uy = [-Math.sin(th), Math.cos(th) * Math.cos(inc), Math.cos(th) * Math.sin(inc)];
  return { pos: scale(ux, rp), vel: scale(uy, vp) };
}
function spawnSystem(star, item) {
  const n = [];
  for (const p of planetsOf(item.key)) {
    const st = orbitState(sim.gm[star.index] + p.GM, p.a, p.e);
    n.push(spawnPreset(p, st.pos, st.vel, star));
  }
  if (n.length) toast(`${item.name}: dodano gwiazdę i ${n.length} ${n.length === 1 ? 'planetę' : n.length < 5 ? 'planety' : 'planet'}`);
}
function addToOrbit(item) {
  const host = focus;
  const a = host.star ? item.a : Math.max(host.radius * 6, item.radius * 8, item.a * (sim.gm[host.index] / SUN_GM) ** (1 / 3));
  const st = orbitState(sim.gm[host.index] + item.GM, a, host.star ? item.e : 0);
  pushUndo('dodanie z katalogu');
  const b = spawnPreset(item, st.pos, st.vel, host);
  afterStructureChange();
  toast(`${b.name} krąży wokół ${host.name} w odległości ${fmtDist(a)}`);
}
function placeFromCatalog(item, system) {
  presetId = item.id; withSystem = !!system;
  $('massMult').value = 1;
  setThrowMode(true);
  toast('Kliknij w widoku, aby postawić obiekt. Przeciągnij, aby nadać mu prędkość.');
}
{
  let filter = 'all', sel = null;
  const list = $('catList'), det = $('catDetail');
  const kindOf = (c) => c.cat === 'bh' ? 'bh' : c.cat === 'star' ? 'star' : c.cat === 'probe' ? 'probe' : c.sbKind === 'comet' ? 'comet' : 'rock';
  function row(c) {
    const b = document.createElement('button'); b.className = 'cat-row' + (sel === c ? ' active' : '');
    b.innerHTML = `<span class="orb ${kindOf(c)}" style="--c:${c.color}"></span><span class="cat-txt"><b></b><small></small></span>`;
    b.querySelector('b').textContent = c.name; b.querySelector('small').textContent = c.sub;
    b.onclick = () => { sel = c; render(); };
    return b;
  }
  function render() {
    const q = $('catSearch').value.trim().toLowerCase();
    const items = CATALOG.filter((c) => (filter === 'all' ? c.cat !== 'near' : c.cat === filter) && (!q || c.name.toLowerCase().includes(q) || (c.host || '').includes(q)));
    list.innerHTML = '';
    items.slice(0, 400).forEach((c) => list.appendChild(row(c)));
    if (!items.length) list.innerHTML = '<p class="hint">Brak wyników.</p>';
    det.innerHTML = '';
    if (!sel) { det.style.display = 'none'; return; }
    det.style.display = '';
    const h = document.createElement('div'); h.className = 'cat-det';
    const host = sel.cat === 'planet' ? hostOf(sel) : null, pl = sel.cat === 'star' ? planetsOf(sel.key) : [];
    h.innerHTML = `<div class="cat-det-head"><span class="orb ${kindOf(sel)}" style="--c:${sel.color}"></span><div><b></b><small></small></div></div><p class="hint note"></p><div class="cat-actions"></div>`;
    h.querySelector('b').textContent = sel.name; h.querySelector('small').textContent = sel.sub;
    h.querySelector('.note').textContent = [sel.note, host ? `Gwiazda: ${host.name}` : '', pl.length ? `Znane planety: ${pl.length}` : ''].filter(Boolean).join(' · ');
    const acts = h.querySelector('.cat-actions');
    const btn = (label, ic, fn, cls = '') => { const b = document.createElement('button'); b.className = cls; b.innerHTML = icon(ic) + '<span></span>'; b.querySelector('span').textContent = label; b.onclick = fn; acts.appendChild(b); };
    if (sel.cat === 'small') {
      const real = sim.bodies.find((x) => x.track === 'sb:' + sel.sb);
      if (real) btn('Pokaż na prawdziwej orbicie', 'target', () => setFocus(real), 'primary');
      else btn('Przywróć na prawdziwą orbitę', 'orbit', () => restoreSmall(sel.sb), 'primary');
      btn('Postaw kopię w widoku', 'throw', () => placeFromCatalog(sel, false));
      det.appendChild(h); return;
    }
    if (sel.cat === 'probe') {
      const real = sim.bodies.find((x) => x.track === sel.probe);
      const live = document.createElement('table'); live.className = 'probe-live'; h.insertBefore(live, acts);
      const upd = () => { if (!live.isConnected) return; const rb = sim.bodies.find((x) => x.track === sel.probe); live.innerHTML = rb ? probeRows(rb, true).map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('') : '<tr><td colspan=2 class="dim">Prawdziwej sondy nie ma teraz w symulacji.</td></tr>'; setTimeout(upd, 500); };
      setTimeout(upd, 0);
      if (real) btn('Pokaż prawdziwą sondę', 'target', () => setFocus(real), 'primary');
      else btn('Przywróć na prawdziwej trajektorii', 'orbit', () => restoreProbe(sel.probe), 'primary');
      btn('Postaw kopię w widoku', 'throw', () => placeFromCatalog(sel, false));
      det.appendChild(h); return;
    }
    btn('Postaw w widoku', 'throw', () => placeFromCatalog(sel, false), 'primary');
    if (pl.length) btn(`Postaw z planetami (${pl.length})`, 'orbit', () => placeFromCatalog(sel, true));
    if (sel.cat === 'planet') btn(`Na orbitę wokół: ${focus.name}`, 'orbit', () => addToOrbit(sel));
    det.appendChild(h);
  }
  $('catSearch').oninput = render;
  document.querySelectorAll('#catFilter button').forEach((b) => { b.onclick = () => {
    filter = b.dataset.f; document.querySelectorAll('#catFilter button').forEach((x) => x.classList.toggle('active', x === b)); render(); }; });
  render();
  window.__catRender = render;
}

// ---------------------------------------------------------------- per-object appearance
function buildStyleUI() {
  if (!focus) return;
  const st = styleOf(focus);
  if (!$('styleSwatches').contains(document.querySelector('.color-btn.open')))
    colorButton($('styleSwatches'), st.orbitColor, (c) => { const s2 = styleOf(focus); s2.orbitColor = c || undefined; s2.trailColor = undefined; }, { allowAuto: true, autoValue: orbitColorOf(focus) });
  $('stOrbit').checked = st.orbit !== false; $('stTrail').checked = st.trail !== false; $('stLabel').checked = st.label !== false;
}
$('stOrbit').onchange = (e) => { styleOf(focus).orbit = e.target.checked; };
$('stTrail').onchange = (e) => { styleOf(focus).trail = e.target.checked; };
$('stLabel').onchange = (e) => { styleOf(focus).label = e.target.checked; };
{ const orig = buildInfo; buildInfo = function () { orig(); buildStyleUI(); }; }

// ---------------------------------------------------------------- global settings
function applySettings() {
  camera.fov = SET.fov; camera.updateProjectionMatrix();
  document.documentElement.style.setProperty('--label-size', SET.labelSize + 'px');
  applyTheme();
  document.body.style.zoom = SET.uiScale;
  if (typeof applyPanelDock === 'function' && $('setPanelDock')) applyPanelDock();
  try { markThemePresets(); } catch { /* not built yet */ }
  const t = (id, v) => { $(id).textContent = v; };
  t('setTrailVal', SET.trailLen); t('setOrbitVal', Math.round(SET.orbitOpacity * 100) + '%'); t('setLabelVal', SET.labelSize + ' px');
  t('setUiVal', Math.round(SET.uiScale * 100) + '%'); t('setFovVal', SET.fov + '°'); t('setSensVal', SET.mouseSens.toFixed(1).replace('.', ',') + '×'); t('setZoomVal', (SET.zoomSens ?? 1).toFixed(1).replace('.', ',') + '×');
  t('setConstOpVal', Math.round((SET.constOpacity ?? 0.55) * 100) + '%');
  document.querySelectorAll('#setLineMode button').forEach((b) => b.classList.toggle('active', b.dataset.v === SET.lineMode));
  if (!document.querySelector('#settingsOverlay .color-btn.open')) {
    colorButton($('setLineColor'), SET.lineColor, (c) => { SET.lineColor = c; SET.lineMode = 'single'; commit(); });
  }
  for (const [, k, , kind] of THEME_ROWS) if (kind !== 'c') { const el = $('thv_' + k); if (el) el.textContent = kind === 'px' ? SET.theme[k] + ' px' : Math.round(SET.theme[k] * 100) + '%'; }
}
function commit() { saveSettings(); applySettings(); }
const rgba = (hex, a) => { const h = (hex || '#000000').replace('#', ''); const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h.slice(0, 6), 16); return `rgba(${n >> 16 & 255}, ${n >> 8 & 255}, ${n & 255}, ${+a.toFixed(3)})`; };
function applyTheme() {
  const T = SET.theme, st = document.documentElement.style, set = (k, v) => st.setProperty(k, v);
  set('--bg', rgba(T.bg, T.bgA)); set('--bg-solid', T.bg); set('--panel-blur', T.blur + 'px');
  set('--line', rgba(T.line, T.lineA)); set('--line-2', rgba(T.line, Math.min(1, T.lineA * 1.85)));
  set('--text', T.text); set('--dim', T.dim);
  set('--bg-2', rgba(T.btn, T.btnA)); set('--bg-3', rgba(T.btn, Math.min(1, T.btnA * 1.9)));
  set('--field', rgba(T.field, T.fieldA));
  set('--radius', T.rad + 'px'); set('--r-md', Math.round(T.rad * 0.67) + 'px'); set('--r-sm', Math.round(T.rad * 0.5) + 'px');
  const rgb = (hex) => rgba(hex, 1).slice(5, -4); // "r, g, b"
  set('--accent', T.hl); set('--accent-2', rgba(T.btnHover, 0.16)); set('--accent-rgb', rgb(T.rangeFill));
  set('--shadow-a', T.shadowA); set('--title-bg', rgba(T.titleBg, T.titleA)); set('--head', T.head);
  set('--btn-line', rgba(T.btnLine, T.btnLineA)); set('--btn-text', T.btnText); set('--btn-hover', rgba(T.btnHover, 0.16));
  set('--btn-on', rgba(T.btnOn, 0.2)); set('--btn-on-line', rgba(T.btnOn, 0.75)); set('--btn-on-text', T.btnOnText);
  set('--primary-rgb', rgb(T.primary)); set('--danger', T.danger); set('--danger-rgb', rgb(T.danger));
  set('--field-line', rgba(T.fieldLine, T.fieldLineA)); set('--field-text', T.fieldText); set('--focus', T.focus);
  set('--range-rgb', rgb(T.rangeFill)); set('--range-thumb', T.rangeThumb); set('--switch-rgb', rgb(T.switchOn));
  set('--tab-on', T.tabOn); set('--tab-on-2', rgba(T.tabOn, 0.16)); set('--tab-text', T.tabText); set('--sel', rgba(T.sel, 0.18)); set('--sel-line', rgba(T.sel, 0.7));
  set('--play-rgb', rgb(T.play)); set('--lbl', T.lbl); set('--lbl-focus', T.lblFocus); set('--tip-bg', rgba(T.tipBg, 0.96)); set('--tip-text', T.tipText);
}
// rows of the colour page, built once from THEME_ROWS
function buildThemeRows() {
  const box = $('themeRows'); box.innerHTML = '';
  let g = null;
  for (const [grp, k, label, kind, min, max, step] of THEME_ROWS) {
    if (grp !== g) { g = grp; const h = document.createElement('h4'); h.textContent = grp; box.appendChild(h); }
    const row = document.createElement('div'); row.className = 'srow';
    if (kind === 'c') {
      row.innerHTML = `<span></span><div></div>`; row.firstChild.textContent = label;
      colorButton(row.lastChild, SET.theme[k], (c) => { SET.theme[k] = c || THEME_DEFAULT[k]; commit(); });
    } else {
      row.innerHTML = `<span></span><input type="range" min="${min}" max="${max}" step="${step}">`;
      row.firstChild.textContent = label + ' '; const b = document.createElement('b'); b.id = 'thv_' + k; row.firstChild.appendChild(b);
      const inp = row.lastChild; inp.id = 'thr_' + k; inp.value = SET.theme[k];
      inp.oninput = () => { SET.theme[k] = +inp.value; commit(); };
    }
    box.appendChild(row);
  }
}
// settings tabs
function setTab(name) {
  document.querySelectorAll('#setTabs button').forEach((b) => b.classList.toggle('active', b.dataset.st === name));
  document.querySelectorAll('.settings-body section[data-st]').forEach((x) => { x.style.display = x.dataset.st === name ? '' : 'none'; });
  $('setReset').textContent = 'Przywróć domyślne: ' + document.querySelector(`#setTabs [data-st=${name}]`).textContent.toLowerCase();
  $('setReset').dataset.st = name;
}
document.querySelectorAll('#setTabs button').forEach((b) => { b.onclick = () => setTab(b.dataset.st); });
setTab('view');
function syncThemeSliders() { buildThemeRows(); applySettings(); }
// built-in themes, then the viewer's own (saved in SET.myThemes); the theme in use is highlighted
const sameTheme = (a) => Object.keys(THEME_DEFAULT).every((k) => String(a[k] ?? THEME_DEFAULT[k]) === String(SET.theme?.[k] ?? THEME_DEFAULT[k]));
function markThemePresets() {
  document.querySelectorAll('#setThemePresets button').forEach((b, i) => b.classList.toggle('active', !!THEMES[i] && sameTheme({ ...THEME_DEFAULT, ...THEMES[i][1] })));
  document.querySelectorAll('#setMyThemes .theme-tag').forEach((b, i) => b.classList.toggle('active', !!SET.myThemes?.[i] && sameTheme(SET.myThemes[i].theme)));
}
function buildThemePresets() {
  const box = $('setThemePresets'); box.innerHTML = '';
  for (const [name, th] of THEMES) {
    const b = document.createElement('button'); b.textContent = name;
    b.classList.toggle('active', sameTheme({ ...THEME_DEFAULT, ...th }));
    b.onclick = () => { SET.theme = { ...THEME_DEFAULT, ...th }; commit(); syncThemeSliders(); buildThemePresets(); };
    box.appendChild(b);
  }
  const mine = $('setMyThemes'); mine.innerHTML = '';
  const list = SET.myThemes || [];
  $('myThemesEmpty').style.display = list.length ? 'none' : '';
  for (const t of list) {
    const tag = document.createElement('span'); tag.className = 'preset-tag theme-tag';
    tag.classList.toggle('active', sameTheme(t.theme));
    tag.innerHTML = `<span></span><button title="Usuń motyw">${icon('close')}</button>`;
    tag.firstChild.textContent = t.name; tag.title = 'Użyj motywu „' + t.name + '”';
    tag.firstChild.onclick = () => { SET.theme = { ...THEME_DEFAULT, ...t.theme }; commit(); syncThemeSliders(); buildThemePresets(); };
    tag.querySelector('button').onclick = () => { SET.myThemes = list.filter((x) => x !== t); saveSettings(); buildThemePresets(); };
    mine.appendChild(tag);
  }
}
function saveMyTheme() {
  const inp = $('myThemeName'), name = inp.value.trim();
  if (!name) { inp.focus(); toast('Wpisz nazwę motywu'); return; }
  const list = (SET.myThemes || []).filter((x) => x.name.toLowerCase() !== name.toLowerCase());
  const replaced = list.length !== (SET.myThemes || []).length;
  list.push({ name, theme: { ...THEME_DEFAULT, ...SET.theme } });
  SET.myThemes = list; saveSettings(); inp.value = ''; buildThemePresets();
  toast(replaced ? `Motyw „${name}” nadpisany` : `Zapisano motyw „${name}”`);
}
$('myThemeSave').onclick = saveMyTheme;
$('myThemeName').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveMyTheme(); } e.stopPropagation(); });
buildThemePresets();
$('thReset').onclick = () => { SET.theme = { ...THEME_DEFAULT }; commit(); syncThemeSliders(); buildThemePresets(); };
function openSettings() {
  $('setTrail').value = SET.trailLen; $('setOrbit').value = SET.orbitOpacity; $('setLabel').value = SET.labelSize;
  $('setUi').value = SET.uiScale; $('setFov').value = SET.fov; $('setSens').value = SET.mouseSens; $('setZoom').value = SET.zoomSens ?? 1; $('setInvert').checked = SET.invertZoom;
  syncSkySettings(); syncThemeSliders(); applySettings(); buildWarpPresetEditor(); $('settingsOverlay').classList.add('show');
}
// Settings > time speed buttons: remove with the cross, add a value with its unit, or go back to the default list
function buildWarpPresetEditor() {
  const box = $('setWarpList'); box.innerHTML = '';
  for (const w of warpPresets()) {
    const t = document.createElement('span'); t.className = 'preset-tag';
    t.innerHTML = `<span>${fmtPreset(w)}</span><button title="Usuń ten przycisk">${icon('close')}</button>`;
    t.querySelector('button').onclick = () => { SET.warpPresets = warpPresets().filter((x) => x !== w); saveSettings(); buildWarpPresetEditor(); buildWarpChips(); };
    box.appendChild(t);
  }
  if (!box.children.length) box.innerHTML = '<span class="dim">Brak przycisków. Dodaj pierwszy poniżej.</span>';
}
function addWarpPreset() {
  const w = +$('setWarpNum').value * +$('setWarpUnit').value;
  if (!(w > 0)) { $('setWarpNum').focus(); return; }
  const c = Math.max(WARP_MIN, Math.min(WARP_MAX, w));
  if (c !== w) toast(`Prędkość musi być od 1 s / s do ${fmtRate(WARP_MAX)}: ustawiono ${fmtRate(c)}`);
  const list = warpPresets();
  if (list.length >= 16) { toast('Najwyżej 16 przycisków: usuń któryś, żeby dodać nowy'); return; }
  SET.warpPresets = [...list, c]; saveSettings(); buildWarpPresetEditor(); buildWarpChips();
  $('setWarpNum').value = ''; $('setWarpNum').focus();
}
$('setWarpAdd').onclick = addWarpPreset;
$('setWarpNum').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') addWarpPreset(); });
$('setWarpDefault').onclick = () => { SET.warpPresets = [...SET_DEFAULT.warpPresets]; saveSettings(); buildWarpPresetEditor(); buildWarpChips(); };
const bindRange = (id, key) => { $(id).oninput = (e) => { SET[key] = +e.target.value; commit(); }; };
bindRange('setTrail', 'trailLen'); bindRange('setOrbit', 'orbitOpacity'); bindRange('setLabel', 'labelSize');
bindRange('setFov', 'fov'); bindRange('setSens', 'mouseSens'); bindRange('setZoom', 'zoomSens');
// the same zoom speed on the view tab, on a log scale from 0.1x to 10x
const syncViewZoom = () => { const z = SET.zoomSens ?? 1; $('viewZoom').value = Math.log10(z); $('viewZoomVal').textContent = (z < 1 ? z.toFixed(2) : z.toFixed(1)).replace('.', ',').replace(/,0+$/, '') + '×'; };
$('viewZoom').oninput = (e) => { SET.zoomSens = +Math.pow(10, +e.target.value).toPrecision(2); commit(); syncViewZoom(); };
$('setZoom').addEventListener('input', syncViewZoom);
syncViewZoom();
$('setUi').onchange = (e) => { SET.uiScale = +e.target.value; commit(); };
$('setUi').oninput = (e) => { $('setUiVal').textContent = Math.round(+e.target.value * 100) + '%'; };
$('setInvert').onchange = (e) => { SET.invertZoom = e.target.checked; commit(); };
// Settings > Sky: constellation lines and names, planets as points of light
function syncSkySettings() {
  $('setConstLines').checked = $('viewConst').checked = !!SET.constLines; $('constBtn').classList.toggle('on', !!SET.constLines); $('setConstNames').checked = SET.constNames !== false; $('setSkyPlanets').checked = SET.skyPlanets !== false;
  $('setConstOp').value = SET.constOpacity ?? 0.55;
  $('setConstNames').disabled = $('setConstOp').disabled = !SET.constLines;
  $('setConstNames').closest('.switch').classList.toggle('off', !SET.constLines); $('setConstOp').closest('.srow').classList.toggle('off', !SET.constLines);
}
syncSkySettings();
$('viewConst').onchange = (e) => { SET.constLines = e.target.checked; commit(); syncSkySettings(); };
$('setConstLines').onchange = (e) => { SET.constLines = e.target.checked; commit(); syncSkySettings(); };
$('setConstNames').onchange = (e) => { SET.constNames = e.target.checked; commit(); };
$('setSkyPlanets').onchange = (e) => { SET.skyPlanets = e.target.checked; commit(); };
bindRange('setConstOp', 'constOpacity');
document.querySelectorAll('#setLineMode button').forEach((b) => { b.onclick = () => { SET.lineMode = b.dataset.v; commit(); }; });
// resets only the open tab
const RESET_KEYS = { view: ['trailLen', 'orbitOpacity', 'lineMode', 'lineColor', 'constLines', 'constNames', 'constOpacity', 'skyPlanets'], ui: ['labelSize', 'uiScale', 'panelDock'], theme: [], time: ['warpPresets'], cam: ['fov', 'mouseSens', 'zoomSens', 'invertZoom'], keys: ['binds'] };
$('setReset').onclick = () => {
  const tab = $('setReset').dataset.st || 'view';
  for (const k of RESET_KEYS[tab]) SET[k] = Array.isArray(SET_DEFAULT[k]) ? [...SET_DEFAULT[k]] : SET_DEFAULT[k];
  if (tab === 'theme') SET.theme = { ...THEME_DEFAULT };
  if (tab === 'keys') { delete SET.binds; loadBinds(); }
  openSettings(); saveSettings(); syncViewZoom(); buildWarpChips();
};
// Settings > Klawisze: two keys per action; a key taken by another action of the same kind moves over to this one
function saveBinds() {
  const own = {};
  for (const a of ACTIONS) if (BINDS[a.id].join('|') !== a.def.slice(0, 2).join('|')) own[a.id] = BINDS[a.id].filter(Boolean);
  SET.binds = own; saveSettings(); loadBinds();
}
function setBind(id, slot, combo) {
  const a = ACTION[id];
  if (combo) for (const b of ACTIONS) {
    if (b.id === id || !clash(a, b)) continue;
    const i = BINDS[b.id].indexOf(combo);
    if (i >= 0) { BINDS[b.id].splice(i, 1); toast(`${keyName(combo)}: zabrano z akcji „${b.label}”`); }
  }
  const list = BINDS[id].slice(); list[slot] = combo || '';
  BINDS[id] = list.filter(Boolean);
  saveBinds(); buildKeyList();
}
function buildKeyList() {
  const box = $('keyList'), q = ($('keySearch').value || '').trim().toLowerCase();
  box.innerHTML = '';
  let g = null;
  for (const a of ACTIONS) {
    const names = BINDS[a.id].map(keyName);
    if (q && !(a.label + ' ' + a.g + ' ' + names.join(' ')).toLowerCase().includes(q)) continue;
    if (a.g !== g) { g = a.g; const h = document.createElement('h4'); h.textContent = g; box.appendChild(h); }
    const row = document.createElement('div'); row.className = 'key-row';
    const lb = document.createElement('span'); lb.textContent = a.label; row.appendChild(lb);
    for (const slot of [0, 1]) {
      const b = document.createElement('button'); b.className = 'key-cap' + (BINDS[a.id][slot] ? '' : ' empty');
      b.textContent = BINDS[a.id][slot] ? names[slot] : '—';
      b.title = 'Kliknij i naciśnij klawisz';
      b.onclick = () => startKeyListen(b, a.id, slot);
      row.appendChild(b);
    }
    const def = a.def.slice(0, 2).join('|'), changed = BINDS[a.id].join('|') !== def;
    const r = document.createElement('button'); r.className = 'key-reset icon-btn'; r.innerHTML = icon('restore'); r.title = 'Przywróć domyślne: ' + (a.def.map(keyName).join(', ') || 'brak');
    r.style.visibility = changed ? '' : 'hidden';
    r.onclick = () => { for (const c of a.def) setBind(a.id, 9, ''); BINDS[a.id] = []; a.def.slice(0, 2).forEach((c, i) => setBind(a.id, i, c)); };
    row.appendChild(r);
    box.appendChild(row);
  }
  if (!box.children.length) box.innerHTML = '<p class="dim">Nic nie pasuje do wyszukiwania.</p>';
}
function startKeyListen(btn, id, slot) {
  stopKeyListen();
  btn.classList.add('listen'); btn.textContent = 'Naciśnij klawisz…';
  const a = ACTION[id], allowMod = a.ctx === 'move' || a.ctx === 'ship';
  const onKey = (e) => {
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.code === 'Escape') { stopKeyListen(); buildKeyList(); return; }
    if (e.code === 'Backspace' && !e.ctrlKey && !e.shiftKey && !e.altKey) { stopKeyListen(); setBind(id, slot, ''); return; }
    if (isModifier(e.code) && !allowMod) return; // wait for the full combination
    let c = comboOf(e);
    if (allowMod) c = e.code; // held keys are single physical keys
    stopKeyListen(); setBind(id, slot, c);
  };
  keyListen = { btn, onKey };
  window.addEventListener('keydown', onKey, true);
}
function stopKeyListen() {
  if (!keyListen) return;
  window.removeEventListener('keydown', keyListen.onKey, true);
  keyListen.btn.classList.remove('listen'); keyListen = null;
}
$('keySearch').addEventListener('input', buildKeyList);
$('keySearch').addEventListener('keydown', (e) => e.stopPropagation());
{ const o = openSettings; openSettings = function () { o(); stopKeyListen(); $('keySearch').value = ''; buildKeyList(); }; }
// the help window lists the current keys
function buildHelpKeys() {
  const dls = document.querySelectorAll('#helpOverlay .cols dl');
  if (!dls.length) return;
  const show = ['pause', 'faster', 'slower', 'reverse', 'jumpF', 'jumpB', 'now', 'undo', 'redo', 'save', 'open', 'delete', 'dup', 'focus', 'throw', 'freeFly', 'ship', 'walk',
    'orbits', 'trails', 'labels', 'grid', 'constLines', 'predict', 'hz', 'hill', 'vectors', 'hideUi', 'leftPanel', 'rightPanel', 'lightPulse', 'soundWave', 'settings', 'shot', 'full'];
  const rows = show.filter((id) => BINDS[id].length).map((id) => `<dt>${BINDS[id].map(keyName).join(' / ')}</dt><dd>${ACTION[id].label.toLowerCase()}</dd>`);
  const half = Math.ceil(rows.length / 2);
  dls[0].innerHTML = rows.slice(0, half).join('');
  dls[1].innerHTML = rows.slice(half).join('') + `<dt>${['mvFwd', 'mvLeft', 'mvBack', 'mvRight'].map(keyOf).join('/')}</dt><dd>ruch w locie, na powierzchni i łazikiem</dd><dt>Mysz</dt><dd>LPM obrót · PPM rozglądanie · kółko zoom · 2× klik skup</dd><dt>Ctrl + mysz</dt><dd>widok 360° wokół obiektu lub statku</dd><dt>Wszystkie</dt><dd>Ustawienia › Klawisze</dd>`;
}
$('settingsClose').onclick = $('settingsDone').onclick = () => $('settingsOverlay').classList.remove('show');
$('settingsOverlay').onclick = (e) => { if (e.target.id === 'settingsOverlay') e.currentTarget.classList.remove('show'); };
hydrateIcons();
applySettings();
buildStyleUI();

// ---------------------------------------------------------------- movable panels
const layout = initLayout([
  { id: 'left', el: $('left'), name: 'Lista obiektów', minW: 190, minH: 220 },
  { id: 'right', el: $('right'), name: 'Panel obiektu', minW: 300, minH: 260 },
  { id: 'timebar', el: $('timebar'), name: 'Pasek czasu', minW: 760, minH: 108, fixedH: true },
  { id: 'flyhud', el: $('flyHud'), name: 'Panel lotu', minW: 460, minH: 120, fixedH: true },
]);
{ // time bar: hide history, then jump, when the bar is too narrow for all five groups
  const tb = $('timebar');
  const fit = () => { const w = tb.getBoundingClientRect().width / (parseFloat(document.body.style.zoom) || 1);
    tb.classList.toggle('tb-n1', w < 1160); tb.classList.toggle('tb-n2', w < 870); };
  new ResizeObserver(fit).observe(tb); fit();
}
function toggleLayoutEdit() {
  const fh = $('flyHud'); if (!fh.dataset.built) buildFreeHud(fh);
  const on = layout.toggleEdit();
  document.querySelector('[data-act=layout]')?.classList.toggle('active', on);
  syncLockBtn();
  if (!on) toast('Układ okien zapisany');
}
document.querySelector('#layoutBar .lb-done').onclick = () => toggleLayoutEdit();
document.querySelector('#layoutBar .lb-reset').onclick = () => { layout.reset(); toast('Przywrócono domyślny układ paneli'); };
function syncLockBtn() { const b = document.querySelector('[data-act=lock]'); if (!b) return; b.innerHTML = icon(layout.locked ? 'lock' : 'unlock'); b.classList.toggle('active', layout.locked); b.title = layout.locked ? 'Układ zablokowany: kliknij, aby przesuwać panele' : 'Zablokuj przesuwanie paneli'; }
syncLockBtn();

// ---------------------------------------------------------------- standing on a surface
// Earth: streamed imagery + terrain tiles (ground.js). The Moon, Mercury, Venus and Mars: real elevation and colour
// maps from NASA/USGS refined with procedural detail and materials (render/terrain.js), with an optional rover on Mars.
const ground = new Ground({ renderer, maxAniso: renderer.capabilities.getMaxAnisotropy() });
scene.add(ground.group);
let walk = null; // { body, lat, lon (rad), alt (km above terrain), heading, pitch, name, ground }
const PLACES = {
  earth: [
    ['Warszawa – Pałac Kultury', 52.2318, 21.0060], ['Kraków – Wawel', 50.0540, 19.9354], ['Tatry – Morskie Oko', 49.1975, 20.0700], ['Gdańsk – Długi Targ', 54.3485, 18.6532],
    ['Mount Everest', 27.9881, 86.9250], ['Wielki Kanion', 36.0570, -112.1430], ['Nowy Jork – Manhattan', 40.7484, -73.9857], ['Paryż – wieża Eiffla', 48.8584, 2.2945],
    ['Piramidy w Gizie', 29.9792, 31.1342], ['Rio de Janeiro', -22.9519, -43.2105], ['Matterhorn', 45.9763, 7.6586], ['Sahara – Erg Chebbi', 31.1450, -3.9690],
    ['Islandia – Vík', 63.4186, -19.0060], ['Fudżi', 35.3606, 138.7274], ['Yosemite – El Capitan', 37.7340, -119.6377], ['Dubaj – Burdż Chalifa', 25.1972, 55.2744],
    ['Wielka Rafa Koralowa', -18.2871, 147.6992], ['Wodospad Niagara', 43.0799, -79.0747], ['Himalaje – K2', 35.8800, 76.5151], ['Antarktyda – Góry Transantarktyczne', -85.0, -165.0],
  ],
  moon: [
    ['Apollo 11 – Morze Spokoju', 0.6741, 23.4730], ['Apollo 15 – Rowa Hadleya', 26.1322, 3.6339], ['Apollo 17 – dolina Taurus-Littrow', 20.1908, 30.7717],
    ['Krater Tycho – centralny szczyt', -43.31, -11.36], ['Krater Kopernik', 9.62, -20.08], ['Krater Arystarch', 23.7, -47.4], ['Dolina Schrötera', 26.2, -50.8],
    ['Biegun południowy – krater Shackleton', -89.66, 129.2], ['Chang’e 4 – krater von Kármán', -45.457, 177.588], ['Krater Ciołkowski (niewidoczna strona)', -20.4, 129.1],
    ['Mons Pico – Morze Deszczów', 45.7, -8.9], ['Krater Klawiusz', -58.4, -14.4],
  ],
  mercury: [
    ['Basen Caloris', 31.0, 164.0], ['Krater Hokusai (promienie)', 57.8, 16.8], ['Krater Raditladi', 27.2, 119.1], ['Basen Rachmaninow', 27.6, 57.6],
    ['Krater Kuiper', -11.3, -31.5], ['Krater Prokofjew (lód w cieniu)', 85.8, -62.7], ['Krater Sander (wyżłobienia)', 42.4, -154.8], ['Krater Degas', 37.1, -127.3],
  ],
  venus: [
    ['Maat Mons (wulkan)', 0.5, -165.4], ['Maxwell Montes (najwyższe góry)', 65.2, 3.3], ['Lądowisko Wenery 13', -7.5502, -56.31], ['Lądowisko Wenery 14', -13.2502, -49.81], // ~20 m south of the lander, looking at it
    ['Krater Mead', 12.5, 57.4], ['Sapas Mons', 8.5, -171.7], ['Lakshmi Planum', 68.6, -20.7], ['Alpha Regio (tessera)', -25.5, 4.0], ['Korona Artemis', -35.0, 135.0],
  ],
  mars: [
    ['Krater Gale – Curiosity', -4.5895, 137.4417], ['Krater Jezero – Perseverance', 18.4447, 77.4508], ['Olympus Mons – kaldera', 18.65, -133.8],
    ['Valles Marineris – Candor Chasma', -6.5, -71.0], ['Valles Marineris – Coprates Chasma', -13.4, -61.4], ['Basen Hellas – dno', -42.4, 70.5], ['Arsia Mons', -8.26, -120.09],
    ['Krater Gusev – Spirit', -14.5684, 175.4726], ['Meridiani Planum – Opportunity', -1.9462, -5.5266], ['Krater Victoria', -2.05, -5.5], ['Noctis Labyrinthus', -7.0, -102.0],
    ['Czapa polarna północna', 86.0, 0.0],
  ],
};
const SURF_NAMES = { earth: 'Ziemi', moon: 'Księżycu', mercury: 'Merkurym', venus: 'Wenus', mars: 'Marsie' };
const SURF_ATTR = {
  moon: 'Rzeźba: NASA LRO LOLA · kolor: Clementine UVVIS 750 nm (NASA/USGS, domena publiczna) · szczegóły poniżej ~1 km generowane',
  mercury: 'Rzeźba: NASA MESSENGER (USGS DEM 665 m) · obraz: MESSENGER MDIS (NASA/USGS, domena publiczna) · szczegóły poniżej ~1 km generowane',
  venus: 'Rzeźba: NASA Magellan (altimetr) · jasność radarowa: Magellan C3-MDIR (NASA/USGS, domena publiczna) · szczegóły poniżej ~5 km generowane',
  mars: 'Rzeźba: NASA MGS MOLA · kolor: Viking (NASA/USGS, domena publiczna) · albedo TES · szczegóły poniżej ~2 km generowane',
};
const earthBody = () => sim.bodies.find((b) => b.id === 'earth' && b.vis);
const surfBody = (id) => sim.bodies.find((b) => b.id === id && b.vis);
const _gq = new THREE.Quaternion(), _gqi = new THREE.Quaternion(), _gv = new THREE.Vector3(), _gw = new THREE.Vector3(), _gu = new THREE.Vector3(), _gn = new THREE.Vector3(), _ge = new THREE.Vector3(), _gf = new THREE.Vector3();
function updateGroundLayer(dt) {
  const e = earthBody();
  const on = e && S.tiles && !e.hidden;
  let camLocal = null;
  if (on) {
    e.vis.mesh.getWorldQuaternion(_gq); _gqi.copy(_gq).invert();
    if (walk && walk.body === e) placeWalkCamera(e, _gq, dt);
    _gv.copy(camera.position).sub(e.vis.group.position);
    const alt = _gv.length() - sim.rad[e.index];
    if (alt < 9000 && Math.abs(sim.rad[e.index] - R_EARTH) < 30) camLocal = _gv.clone().applyQuaternion(_gqi);
  }
  if (!camLocal) { ground.group.visible = false; if (e && e._globeShrunk) { e._globeShrunk = false; } return; }
  ground.group.visible = true;
  ground.group.position.copy(e.vis.group.position); ground.group.quaternion.copy(_gq);
  const n = ground.update(camLocal);
  // the globe stays underneath (poles, gaps while tiles load), lowered a little so the tiles always win
  if (n > 0) e.vis.mesh.scale.setScalar(sim.rad[e.index] * 0.996);
  const sun = sim.bodies.find((b) => b.star);
  if (sun) { toThree(sub(sim.pos(sun.index), sim.pos(e.index)), _gw).normalize(); ground.uniforms.uSunDir.value.copy(_gw); }
  const alt = camLocal.length() - R_EARTH;
  ground.uniforms.uHazeK.value = alt < 80 ? 1 / 140 * Math.exp(-Math.max(0, alt) / 9) : 0;
  const nm = e.vis.u?.uNight?.value; ground.uniforms.uNightTex.value = nm || null; ground.uniforms.uNightOn.value = nm ? 1 : 0;
  if (walk && walk.body === e && frame % 6 === 0) updateWalkHud();
}

// ---------------------------------------------------------------- terrain engine for the Moon, Mercury, Venus and Mars
const TERRAIN_IDS = ['moon', 'mercury', 'venus', 'mars'];
// light at the ground: direct sunlight (Venus: none through the clouds), diffuse sky light, haze (per km), regolith photometry
const SURF_LIGHT = {
  moon: { direct: 1, sky: [0, 0, 0], haze: [0, 0, 0], hazeK: 0, ls: 0.6, night: 0 },
  mercury: { direct: 1, sky: [0, 0, 0], haze: [0, 0, 0], hazeK: 0, ls: 0.55, night: 0 },
  mars: { direct: 1, sky: [0.3, 0.2, 0.13], haze: [0.42, 0.28, 0.17], hazeK: 1 / 30, ls: 0.15, night: 0 },
  venus: { direct: 0, sky: [0.66, 0.5, 0.32], haze: [0.36, 0.24, 0.12], hazeK: 1 / 3, ls: 0, night: 1 }, // the map itself is already the orange Venera-calibrated colour
};
// terrain quality adapts to the GPU: drops a step when frames get slow, climbs back when there is headroom
const TERRAIN_Q = [{ shadow: 0, px: 2.5, split: 1.6 }, { shadow: 10, px: 1.6, split: 1.9 }, { shadow: 16, px: 1, split: 2.2 }];
const terrQ = { lvl: 2, ft: 16, t: 0 };
function adaptTerrainQuality(dt) {
  if (!(dt > 0) || dt > 0.5) return;
  terrQ.ft += (dt * 1000 - terrQ.ft) * 0.05; terrQ.t += dt;
  if (terrQ.t < 3) return; // let it settle after each change
  if (terrQ.ft > 26 && terrQ.lvl > 0) { terrQ.lvl--; terrQ.t = 0; }
  else if (terrQ.ft < 11 && terrQ.lvl < 2) { terrQ.lvl++; terrQ.t = 0; }
}
const _srq = new THREE.Quaternion(), _srqi = new THREE.Quaternion(), _srv = new THREE.Vector3(), _srs = new THREE.Vector3();
const SUN_GROUND = new THREE.Color(1.0, 0.96, 0.9); // sunlight as a camera on the ground sees it
const surfSun = new THREE.DirectionalLight(0xffffff, 0); // shadows of rovers and rocks right around the camera
surfSun.castShadow = true; surfSun.shadow.autoUpdate = false; surfSun.shadow.mapSize.set(2048, 2048);
surfSun.shadow.bias = -0.0004; surfSun.shadow.normalBias = 0.00001;
scene.add(surfSun, surfSun.target);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
function terrainOf(b) { const T = b && terrains.get(b.id); return T && T.state === 'ready' && T.group.visible ? T : null; }
function updateTerrains(dt) {
  let shadowAt = null, placed = false;
  for (const id of TERRAIN_IDS) {
    const b = surfBody(id); let T = terrains.get(id);
    const ok = b && !b.hidden && b.def.terrainSrc && S.terrain !== false && Math.abs(sim.rad[b.index] - b.def.radius) < 1 && quality.terrain !== false;
    if (!ok) { if (T) { T.group.visible = false; } if (b?.vis?.mesh) b.vis.mesh.visible = true; continue; }
    b.vis.mesh.getWorldQuaternion(_srq); _srqi.copy(_srq).invert();
    _srv.copy(camera.position).sub(b.vis.group.position);
    const R = sim.rad[b.index], alt = _srv.length() - R;
    const near = alt < R * 0.9 || walk?.body === b || drive?.body === b;
    if (near && !T) {
      const gm = b.vis.mesh.material?.map; // the globe already holds the same 8K colour map: share it (no second decode, half the video memory)
      const share = gm && gm.image && (gm.image.currentSrc || gm.image.src || '').endsWith(b.def.terrainSrc.color.split('/').pop()) ? gm : null;
      T = new PlanetTerrain(id, { ...b.def.terrainSrc, R: b.def.radius, colorTex: share }, { maxAniso: renderer.capabilities.getMaxAnisotropy() });
      terrains.set(id, T); scene.add(T.group);
    }
    if (!T) continue;
    if (!near || T.state !== 'ready') {
      T.group.visible = false; b.vis.mesh.visible = true;
      if (!near && alt > R * 4 && ++T.idle > 900) { T.dispose(); terrains.delete(id); } // free the memory once far away for a while
      if (walk?.body === b) { placeWalkCamera(b, _srq, dt); placed = true; }
      continue;
    }
    T.idle = 0;
    T.setExaggeration(walk?.body === b || drive?.body === b ? 1 : S.relief);
    T.group.position.copy(b.vis.group.position); T.group.quaternion.copy(_srq);
    if (walk?.body === b) { placeWalkCamera(b, _srq, dt); placed = true; }
    if (drive?.body === b) updateDrive(b, T, _srq, dt);
    const camLocal = _srv.copy(camera.position).sub(b.vis.group.position).applyQuaternion(_srqi);
    const sun = sim.bodies.find((x) => x.star);
    if (sun) toThree(sub(sim.pos(sun.index), sim.pos(b.index)), _srs).normalize().applyQuaternion(_srqi);
    const U = T.uniforms, L = SURF_LIGHT[id];
    // Venus: under the clouds all light is diffuse; seen from above the clouds the map is lit like the globe (no jump in colour)
    const up = id === 'venus' ? THREE.MathUtils.smoothstep(alt, 15, 70) : 0;
    U.uSunB.value.copy(_srs); U.uDirect.value = L.direct + (1 - L.direct) * up; U.uSky.value.setRGB(...L.sky).multiplyScalar(1 - 0.85 * up); U.uHaze.value.setRGB(...L.haze);
    U.uHazeK.value = L.hazeK * Math.exp(-Math.max(0, alt) / (id === 'venus' ? 15 : 11)); U.uLS.value = L.ls; U.uNight.value = L.night; U.uSkyDir.value = id === 'venus' ? 0.85 : 0.45; // Venus: all light comes down through the clouds, so slopes facing up are much brighter
    const QL = TERRAIN_Q[terrQ.lvl];
    U.uShadowQ.value = SET.terrainShadows === false ? 0 : QL.shadow; U.uPxBias.value = QL.px; T.splitK = QL.split;
    // sunlight on the ground is nearly white (the Sun's light in this app is tinted for the look from space): neutralise it near the surface
    { const P = STAR_LIGHTS.find((x) => x.intensity > 0) || surfSun, w = 1 - THREE.MathUtils.smoothstep(alt, 30, R * 0.4);
      U.uLightFix.value.setRGB(1 + (SUN_GROUND.r / Math.max(0.05, P.color.r) - 1) * w, 1 + (SUN_GROUND.g / Math.max(0.05, P.color.g) - 1) * w, 1 + (SUN_GROUND.b / Math.max(0.05, P.color.b) - 1) * w); }
    T.sunElev = Math.asin(Math.max(-1, Math.min(1, _srs.dot(camLocal) / camLocal.length()))) * 180 / Math.PI;
    if (walk?.body === b || drive?.body === b || alt < R * 0.2) adaptTerrainQuality(dt);
    const n = T.update(camLocal, _srq, camera);
    T.group.visible = n > 0;
    b.vis.mesh.visible = !(n > 0 && T.complete);
    if (walk?.body === b && frame % 6 === 0) updateWalkHud();
    if (drive?.body === b) shadowAt = { b, p: drive.world, r: 0.014, sun: _srs.clone().applyQuaternion(_srq) };
    else if (walk?.body === b && walk.alt < 0.05) shadowAt = { b, p: camera.position.clone(), r: 0.03, sun: _srs.clone().applyQuaternion(_srq) };
  }
  if (walk && walk.body.id !== 'earth' && !placed && walk.body.vis) { walk.body.vis.mesh.getWorldQuaternion(_srq); placeWalkCamera(walk.body, _srq, dt); }
  // eye/camera adaptation on the ground: a low Sun is exposed up a little, as rover cameras do (never darker than the slider)
  {
    const sb = walk?.body || drive?.body, T = sb && terrains.get(sb.id);
    let f = 1;
    if (T && T.state === 'ready' && T.sunElev != null && SURF_LIGHT[sb.id].direct > 0) f = Math.min(1.7, Math.max(1, 0.75 / Math.sqrt(Math.max(0.12, Math.sin(Math.max(0, T.sunElev) * DEG_)))));
    surfExpo += (f - surfExpo) * Math.min(1, dt * 2);
    renderer.toneMappingExposure = +$('exposure').value * surfExpo;
  }
  // the Sun as a shadow-casting light around the rover or the walker (the point light of the Sun is switched off meanwhile)
  if (shadowAt && SURF_LIGHT[shadowAt.b.id].direct > 0) {
    const P = STAR_LIGHTS.find((x) => x.intensity > 0);
    surfSun.color.copy(SUN_GROUND); surfSun.intensity = P ? P.intensity : 3.4;
    terrains.get(shadowAt.b.id)?.uniforms.uLightFix.value.setRGB(1, 1, 1); // already neutral
    if (P) P.intensity = 0;
    surfSun.position.copy(shadowAt.p).addScaledVector(shadowAt.sun, 0.05); surfSun.target.position.copy(shadowAt.p);
    surfSun.target.updateMatrixWorld();
    const c = surfSun.shadow.camera; c.left = c.bottom = -shadowAt.r; c.right = c.top = shadowAt.r; c.near = 0.001; c.far = 0.1; c.updateProjectionMatrix();
    surfSun.shadow.autoUpdate = true;
  } else { surfSun.intensity = 0; surfSun.shadow.autoUpdate = false; }
}
// a point on the terrain (mesh frame, km) and its ground normal, for craft standing on a planet with a terrain engine
function terrainSurfaceLocal(T, latD, lonD) {
  const la = latD * DEG_, lo = lonD * DEG_, R = T.R;
  const d = [Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)];
  const h = T.heightAt(d[0], d[1], d[2]);
  const e = [-Math.sin(lo), 0, -Math.cos(lo)], nn = [-Math.sin(la) * Math.cos(lo), Math.cos(la), Math.sin(la) * Math.sin(lo)];
  const st = 0.0008 / R; // 0.8 m
  const hp = (a, b) => { const q = norm(add(d, add(scale(e, a * st), scale(nn, b * st)))); return T.heightAt(q[0], q[1], q[2]); };
  const dhe = (hp(1, 0) - hp(-1, 0)) / 0.0016, dhn = (hp(0, 1) - hp(0, -1)) / 0.0016;
  const n = norm(sub(d, add(scale(e, dhe), scale(nn, dhn))));
  return { p: scale(d, R + h), n, h };
}

// ---------------------------------------------------------------- walking
function latLonAt(x, y, b = earthBody()) {
  if (!b) return null;
  const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(x / window.innerWidth * 2 - 1, -(y / window.innerHeight) * 2 + 1), camera);
  const c = b.vis.group.position, R = sim.rad[b.index];
  const oc = ray.ray.origin.clone().sub(c), bb = oc.dot(ray.ray.direction), cc = oc.lengthSq() - R * R, h = bb * bb - cc;
  if (h < 0) return null;
  const p = ray.ray.origin.clone().addScaledVector(ray.ray.direction, -bb - Math.sqrt(h)).sub(c);
  b.vis.mesh.getWorldQuaternion(_gq); p.applyQuaternion(_gq.invert()).normalize();
  return [Math.asin(p.y) * 180 / Math.PI, Math.atan2(-p.z, p.x) * 180 / Math.PI];
}
function enterWalkPicker() {
  // the body in view if it has a surface to stand on, otherwise the Earth; under the screen centre if it is visible
  const b = focus && (focus.id === 'earth' || TERRAIN_IDS.includes(focus.id)) && focus.vis ? focus : earthBody();
  if (!b) { toast('Ziemi nie ma w symulacji'); return; }
  const ll = focus === b ? latLonAt(window.innerWidth / 2, window.innerHeight / 2, b) : null;
  const P0 = PLACES[b.id][0];
  enterWalk(ll ? ll[0] : P0[1], ll ? ll[1] : P0[2], ll ? null : P0[0], b);
}
function enterWalk(latDeg, lonDeg, name, b = earthBody()) {
  if (!b) return;
  const walk0 = walk;
  if (free) exitFree(true);
  if (drive) exitDrive(true);
  if (b.id === 'earth' && !S.tiles) { S.tiles = true; $('optTiles').checked = true; }
  focus = b; transition = null; buildInfo();
  const same = walk0 && walk0.body === b;
  walk = { body: b, lat: latDeg * Math.PI / 180, lon: lonDeg * Math.PI / 180, alt: same ? walk0.alt : 0.0017, heading: 0, pitch: -0.05, name: name || '', ground: null };
  if (!walk0) setWarp(1);
  document.body.classList.add('walking');
  document.querySelector('[data-act=walk]')?.classList.add('active');
  fillWalkHud(b);
  toast(b.id === 'earth' ? `Stoisz na Ziemi${name ? ': ' + name : ''}. Zdjęcia i teren wczytują się z internetu, ostrość rośnie z każdą sekundą.`
    : `Stoisz na ${SURF_NAMES[b.id]}${name ? ': ' + name : ''}. Prawdziwa rzeźba terenu z danych misji, szczegóły dobudowują się wokół ciebie.`);
}
function fillWalkHud(b) {
  $('whTitle').textContent = { earth: 'Na powierzchni Ziemi', moon: 'Na powierzchni Księżyca', mercury: 'Na powierzchni Merkurego', venus: 'Na powierzchni Wenus', mars: 'Na powierzchni Marsa' }[b.id];
  $('whAttr').textContent = b.id === 'earth' ? PROVIDERS[ground.provider].attribution + ' · wysokości: AWS Terrain Tiles (Mapzen, USGS, NASA SRTM i inne)' : SURF_ATTR[b.id];
  const sel = $('whPlaces'); sel.innerHTML = '<option value="" selected>Przenieś się w znane miejsce…</option>';
  for (const [n, la, lo] of PLACES[b.id]) { const o = document.createElement('option'); o.value = la + ',' + lo; o.textContent = n; sel.appendChild(o); }
  $('whDrive').style.display = b.id === 'mars' ? '' : 'none';
}
function exitWalk() {
  if (!walk) return;
  const e = walk.body;
  walk = null; keys.clear();
  document.body.classList.remove('walking');
  document.querySelector('[data-act=walk]')?.classList.remove('active');
  if (e && e.vis) leaveSurfaceCamera(e);
}
function leaveSurfaceCamera(e) {
  _gv.copy(camera.position).sub(e.vis.group.position);
  const d = Math.max(_gv.length(), sim.rad[e.index] + 300);
  focus = e; transition = null;
  cam.dist = cam.distT = d; cam.az = cam.azT = Math.atan2(_gv.z, _gv.x); cam.el = cam.elT = Math.asin(Math.max(-1, Math.min(1, _gv.y / _gv.length())));
  cam.tilt = cam.yaw = 0; cam.distT = Math.max(d, sim.rad[e.index] * 1.6);
}
function walkLook(dx, dy) {
  const s = 0.0025 * SET.mouseSens;
  walk.heading += dx * s; walk.pitch = Math.max(-1.55, Math.min(1.55, walk.pitch - dy * s));
}
// ground height (km above the reference sphere) under a latitude/longitude (radians), or null while it loads
function groundUnder(b, lat, lon) {
  if (b.id === 'earth') return ground.heightAt(lat, lon);
  const T = terrains.get(b.id);
  if (T && T.state === 'ready') { const c = Math.cos(lat); return T.heightAt(c * Math.cos(lon), Math.sin(lat), -c * Math.sin(lon)); }
  if (b.vis?.terrain) { const _d = dirOf(lat, lon, _gn); return terrainHeightAt(b.vis, _d.x, _d.y, _d.z) * S.relief; }
  return null;
}
function placeWalkCamera(e, q, dt) {
  const w = walk;
  // movement on the surface
  const f = (held('mvFwd') ? 1 : 0) - (held('mvBack') ? 1 : 0);
  const r = (held('mvRight') ? 1 : 0) - (held('mvLeft') ? 1 : 0);
  const u = (held('mvUp') ? 1 : 0) - (held('mvDown') ? 1 : 0);
  const run = held('mvRun') ? 6 : 1;
  const R0 = sim.rad[e.index];
  const sp = Math.max(0.0014, w.alt * 0.9) * run; // km/s: walking pace on the ground, faster higher up
  if (f || r) {
    const ds = sp * dt, ch = Math.cos(w.heading), sh = Math.sin(w.heading);
    const dn = (f * ch - r * sh) * ds, de = (f * sh + r * ch) * ds;
    w.lat = Math.max(-1.5707, Math.min(1.5707, w.lat + dn / R0));
    w.lon += de / (R0 * Math.max(0.02, Math.cos(w.lat)));
    if (w.lon > Math.PI) w.lon -= 2 * Math.PI; if (w.lon < -Math.PI) w.lon += 2 * Math.PI;
  }
  if (u) w.alt = Math.min(400, Math.max(0.0017, w.alt * Math.exp(u * dt * 1.2)));
  const hg = groundUnder(e, w.lat, w.lon);
  if (hg != null) w.ground = w.ground == null ? hg : w.ground + (hg - w.ground) * (1 - Math.exp(-dt * 8));
  const R = R0 + (w.ground || 0) + w.alt;
  dirOf(w.lat, w.lon, _gu);
  _gn.set(-Math.sin(w.lat) * Math.cos(w.lon), Math.cos(w.lat), Math.sin(w.lat) * Math.sin(w.lon));
  _ge.set(-Math.sin(w.lon), 0, -Math.cos(w.lon));
  const p = _gu.clone().multiplyScalar(R).applyQuaternion(q).add(e.vis.group.position);
  const up = _gu.clone().applyQuaternion(q), north = _gn.clone().applyQuaternion(q), east = _ge.clone().applyQuaternion(q);
  _gf.copy(north).multiplyScalar(Math.cos(w.heading)).addScaledVector(east, Math.sin(w.heading)).multiplyScalar(Math.cos(w.pitch)).addScaledVector(up, Math.sin(w.pitch));
  camera.position.copy(p); camera.up.copy(up); camera.lookAt(p.clone().add(_gf));
  camera.near = Math.min(Math.max(w.alt * 0.25, 0.0003), 50);
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  skyCam.quaternion.copy(camera.quaternion);
}
function fmtAlt(km) { return km < 1 ? Math.round(km * 1000) + ' m' : km < 100 ? km.toFixed(km < 10 ? 2 : 1).replace('.', ',') + ' km' : Math.round(km) + ' km'; }
function updateWalkHud() {
  const w = walk; if (!w) return;
  const la = w.lat * 180 / Math.PI, lo = w.lon * 180 / Math.PI, earth = w.body.id === 'earth';
  $('whPlace').textContent = (w.name ? w.name + ' · ' : '') + `${Math.abs(la).toFixed(4)}° ${la >= 0 ? 'N' : 'S'}, ${Math.abs(lo).toFixed(4)}° ${lo >= 0 ? 'E' : 'W'}`;
  const T = terrains.get(w.body.id);
  const parts = earth ? `kafelki ${ground.visible}${ground.loading ? ` (wczytuję ${ground.loading + ground.queue.length})` : ''}${ground.failed && !ground.ok ? ' · brak połączenia z serwerem zdjęć' : ''}`
    : T ? (T.state === 'ready' ? `${T.sunElev == null ? '' : T.sunElev > -0.5 ? `Słońce ${Math.round(T.sunElev)}° nad horyzontem · ` : 'noc · '}fragmenty terenu ${T.visible}${T.loading ? ` (buduję ${T.loading})` : ''}` : T.state === 'error' ? 'błąd terenu: ' + T.error : 'wczytuję mapy wysokości…') : 'wczytuję…';
  $('whInfo').textContent = `teren ${w.ground != null ? Math.round(w.ground * 1000) + (earth ? ' m n.p.m.' : ' m wzgl. poziomu odniesienia') : 'wczytuję…'} · kierunek ${Math.round(((w.heading * 180 / Math.PI) % 360 + 360) % 360)}° · ${parts}`;
  $('whAltVal').textContent = 'wysokość ' + fmtAlt(w.alt);
  if (document.activeElement !== $('whAlt')) $('whAlt').value = Math.round(Math.log(w.alt / 0.0017) / Math.log(400 / 0.0017) * 1000);
}
$('whPlaces').onchange = (e) => { if (!e.target.value || !walk) return; const [la, lo] = e.target.value.split(',').map(Number); enterWalk(la, lo, e.target.selectedOptions[0].textContent, walk.body); e.target.value = ''; };
$('whCoords').addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key !== 'Enter') return;
  const m = e.target.value.replace(/,(?=\d)/g, '.').match(/(-?\d+(?:\.\d+)?)\s*°?\s*([NS])?[\s;,]+(-?\d+(?:\.\d+)?)\s*°?\s*([EW])?/i);
  if (!m) { toast('Wpisz współrzędne jako: szerokość, długość (np. 49.2, 20.07)'); return; }
  let la = +m[1], lo = +m[3]; if (/s/i.test(m[2] || '')) la = -la; if (/w/i.test(m[4] || '')) lo = -lo;
  if (Math.abs(la) > 90 || Math.abs(lo) > 180) { toast('Współrzędne poza zakresem'); return; }
  enterWalk(la, lo, '', walk ? walk.body : earthBody()); e.target.blur();
});
$('whAlt').oninput = (e) => { if (walk) walk.alt = 0.0017 * Math.pow(400 / 0.0017, +e.target.value / 1000); };
$('whExit').onclick = () => exitWalk();
$('whDrive').onclick = () => { if (walk?.body.id === 'mars') enterDrive('perseverance', walk.lat * 180 / Math.PI, walk.lon * 180 / Math.PI, walk.heading * 180 / Math.PI); };
$('tileProvider').onchange = (e) => { ground.setProvider(e.target.value); if (walk?.body.id === 'earth') $('whAttr').textContent = PROVIDERS[ground.provider].attribution; };

// ---------------------------------------------------------------- driving a rover on Mars
// Real terrain under the wheels: the six wheels sit on the ground of the terrain engine (the same surface you see),
// the body pitches and rolls with it, slopes slow it down (Mars gravity 3.71 m/s²) and the wheels leave tracks.
const DRIVE_SPEEDS = [['4 cm/s (prawdziwa prędkość)', 0.04], ['0,5 m/s', 0.5], ['2 m/s', 2], ['5 m/s', 5], ['20 m/s (bez ograniczeń)', 20]];
const DRIVE_MODELS = { msl: { wheels: [[1.07, 1.18], [0.12, 1.18], [-0.98, 1.18]], r: 0.25 }, m2020: { wheels: [[1.07, 1.18], [0.12, 1.18], [-0.98, 1.18]], r: 0.26 },
  mer: { wheels: [[0.65, 0.63], [0.0, 0.63], [-0.55, 0.63]], r: 0.13 }, sojourner: { wheels: [[0.25, 0.22], [0.0, 0.22], [-0.25, 0.22]], r: 0.065 }, zhurong: { wheels: [[0.9, 0.75], [0.0, 0.75], [-0.9, 0.75]], r: 0.15 } };
const DRIVABLE = new Set(Object.keys(DRIVE_MODELS));
const _dq = new THREE.Quaternion(), _dm = new THREE.Matrix4(), _da = new THREE.Vector3(), _db = new THREE.Vector3(), _dc = new THREE.Vector3();
function enterDrive(roverId, latD, lonD, headingD) {
  const b = surfBody('mars'); if (!b) { toast('Marsa nie ma w symulacji'); return; }
  const p = ROVERS.find((r) => r.id === roverId && DRIVABLE.has(r.model)) || ROVERS.find((r) => r.id === 'perseverance');
  if (latD == null) { const st = probeRel(p, simTime)?.surface; const s0 = p.sites[p.sites.length - 1]; latD = st ? st.lat : s0.lat ?? s0[1]; lonD = st ? st.lon : s0.lon ?? s0[2]; headingD = st?.yaw || 0; }
  if (walk) { walk = null; document.body.classList.remove('walking'); document.querySelector('[data-act=walk]')?.classList.remove('active'); }
  if (free) exitFree(true);
  if (drive) exitDrive(true);
  const model = buildProbeModel(p.model, 0.001); // metres
  model.scale.setScalar(0.001); // -> km
  model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
  const holder = new THREE.Group(); holder.add(model); scene.add(holder);
  const wheels = []; model.traverse((o) => { if (o.userData.wheel) wheels.push(o); });
  const tracks = new THREE.Group(); tracks.name = 'tracks';
  drive = { body: b, p, model: holder, lat: latD * DEG_, lon: lonD * DEG_, heading: (headingD || 0) * DEG_, speed: 0, pitch: 0, roll: 0, hc: null,
    camYaw: 0, camPitch: 0.22, camDist: 0.009, max: +($('drSpeed').value || 2), odo: 0, world: new THREE.Vector3(), up: new THREE.Vector3(),
    tracks, trk: [[], []], trkMesh: [null, null], lastTrk: null, spec: DRIVE_MODELS[p.model], wheels };
  setWarp(1);
  focus = b; transition = null; buildInfo();
  document.body.classList.add('driving');
  $('drName').textContent = p.name + ' na Marsie';
  toast(`Sterujesz łazikiem ${p.name}. W/S jazda, A/D skręt, X hamulec, mysz obraca kamerę, kółko przybliża.`);
}
function exitDrive(silent) {
  if (!drive) return;
  const d = drive; drive = null; keys.clear();
  d.model.removeFromParent(); d.tracks.removeFromParent();
  d.model.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); });
  for (const m of d.trkMesh) if (m) m.geometry.dispose();
  document.body.classList.remove('driving');
  const real = bodyById('probe_' + d.p.id); if (real?.vis) real.vis.group.visible = true;
  if (!silent) leaveSurfaceCamera(d.body);
}
function driveLook(dx, dy) {
  const s = 0.004 * SET.mouseSens;
  drive.camYaw -= dx * s; drive.camPitch = Math.max(-0.05, Math.min(1.45, drive.camPitch + dy * s));
}
function updateDrive(b, T, q, dt) {
  const d = drive, R = T.R, Rm = R * 1000;
  dt = Math.min(dt, 0.1);
  // controls
  const f = (held('mvFwd') ? 1 : 0) - (held('mvBack') ? 1 : 0);
  const r = (held('mvRight') ? 1 : 0) - (held('mvLeft') ? 1 : 0);
  const brake = held('mvStop');
  const target = brake ? 0 : f * d.max * (f < 0 ? 0.5 : 1);
  const acc = Math.max(0.02, d.max * 0.5) * (brake ? 3 : 1);
  d.speed += Math.max(-acc * dt, Math.min(acc * dt, target - d.speed));
  if (f) d.speed -= 3.71 * Math.sin(d.pitch) * dt * (d.max > 1 ? 0.6 : 0.05); // gravity along the slope while driving
  else if (Math.abs(d.pitch) > 0.6) d.speed -= 3.71 * Math.sin(d.pitch) * dt * 0.3; // only a very steep slope makes it slide on locked wheels
  if (!f && !brake) d.speed *= Math.exp(-dt * 3); // the wheel motors hold the rover once the throttle is released
  if (Math.abs(d.pitch) > 0.52 && Math.sign(d.speed) === Math.sign(d.pitch)) d.speed *= Math.exp(-dt * 4); // too steep to climb
  const turn = r * (d.max <= 0.05 ? 0.12 : 0.55 / (1 + Math.abs(d.speed) / 6));
  d.heading += turn * dt * (d.speed < -0.01 ? -1 : 1);
  const ds = d.speed * dt;
  for (const w of d.wheels) w.rotation.z -= ds / w.userData.wheel; // rolling without slip (+x forward, axle along z)
  d.lat = Math.max(-1.5707, Math.min(1.5707, d.lat + Math.cos(d.heading) * ds / Rm));
  d.lon += Math.sin(d.heading) * ds / (Rm * Math.max(0.02, Math.cos(d.lat)));
  if (d.lon > Math.PI) d.lon -= 2 * Math.PI; if (d.lon < -Math.PI) d.lon += 2 * Math.PI;
  d.odo += Math.abs(ds);
  // local frame on the sphere
  const cl = Math.cos(d.lat), up = [cl * Math.cos(d.lon), Math.sin(d.lat), -cl * Math.sin(d.lon)];
  const north = [-Math.sin(d.lat) * Math.cos(d.lon), Math.cos(d.lat), Math.sin(d.lat) * Math.sin(d.lon)], east = [-Math.sin(d.lon), 0, -Math.cos(d.lon)];
  const ch = Math.cos(d.heading), sh = Math.sin(d.heading);
  const fwd = add(scale(north, ch), scale(east, sh)), right = add(scale(north, -sh), scale(east, ch));
  // the six wheels on the ground
  const W = d.spec.wheels, hw = [];
  for (const s of [-1, 1]) for (const [x, z] of W) {
    const o = add(scale(fwd, x / Rm), scale(right, s * z / Rm)), q2 = norm(add(up, o));
    hw.push({ x, z: s * z, h: T.heightAt(q2[0], q2[1], q2[2]) });
  }
  const avg = (fl) => { const a = hw.filter(fl); return a.reduce((s2, w) => s2 + w.h, 0) / a.length; };
  const xF = W[0][0], xR = W[2][0], zw = W[0][1];
  const pitchT = Math.atan2((avg((w) => w.x === xF) - avg((w) => w.x === xR)) * 1000, xF - xR);
  const rollT = Math.atan2((avg((w) => w.z > 0) - avg((w) => w.z < 0)) * 1000, 2 * zw);
  const hT = hw.reduce((s2, w) => s2 + w.h, 0) / hw.length;
  const k = 1 - Math.exp(-dt * 14);
  d.hc = d.hc == null ? hT : d.hc + (hT - d.hc) * k;
  d.pitch += (pitchT - d.pitch) * k; d.roll += (rollT - d.roll) * k;
  // orientation: heading, then pitch about the right axis, roll about the forward axis
  const cp = Math.cos(d.pitch), sp = Math.sin(d.pitch), cr = Math.cos(d.roll), sr = Math.sin(d.roll);
  let F = add(scale(fwd, cp), scale(up, sp)), U = sub(scale(up, cp), scale(fwd, sp));
  const Rt = add(scale(right, cr), scale(U, -sr)); U = add(scale(U, cr), scale(right, sr)); F = norm(F);
  const pos = scale(up, R + d.hc);
  _da.set(F[0], F[1], F[2]); _db.set(U[0], U[1], U[2]); _dc.set(Rt[0], Rt[1], Rt[2]);
  _dm.makeBasis(_da, _db, _dc);
  d.model.quaternion.setFromRotationMatrix(_dm).premultiply(q);
  d.model.position.set(pos[0], pos[1], pos[2]).applyQuaternion(q).add(b.vis.group.position);
  d.world.copy(d.model.position); d.up.set(up[0], up[1], up[2]).applyQuaternion(q);
  const real = bodyById('probe_' + d.p.id); if (real?.vis) real.vis.group.visible = false; // the real one is the one you drive
  // wheel tracks: two ribbons in the body frame, darker compacted soil
  if (d.tracks.parent !== T.group) T.group.add(d.tracks);
  const here = pos;
  if (!d.lastTrk || len(sub(here, d.lastTrk)) * 1000 > 0.2) {
    d.lastTrk = here;
    for (const [side, s] of [[0, -1], [1, 1]]) {
      const o = add(scale(fwd, W[2][0] / Rm), scale(right, s * zw / Rm)), qd = norm(add(up, o));
      const h = T.heightAt(qd[0], qd[1], qd[2]);
      d.trk[side].push({ p: scale(qd, R + h + 0.00002), r: right });
      if (d.trk[side].length > 3000) d.trk[side].shift();
    }
    if (d.trk[0].length > 1) buildTracks(d);
  }
  // chase camera behind the rover, above the ground
  const cy = Math.cos(d.camYaw), sy = Math.sin(d.camYaw);
  const back = add(scale(fwd, -cy), scale(right, -sy));
  const tgt = add(pos, scale(up, 0.0012));
  const cdist = d.camDist;
  let cp2 = add(tgt, add(scale(back, cdist * Math.cos(d.camPitch)), scale(up, cdist * Math.sin(d.camPitch))));
  const cd = norm(cp2), ch2 = T.heightAt(cd[0], cd[1], cd[2]);
  if (len(cp2) < R + ch2 + 0.0006) cp2 = scale(cd, R + ch2 + 0.0006);
  _da.set(cp2[0], cp2[1], cp2[2]).applyQuaternion(q).add(b.vis.group.position);
  _db.set(tgt[0], tgt[1], tgt[2]).applyQuaternion(q).add(b.vis.group.position);
  camera.position.copy(_da); camera.up.copy(d.up); camera.lookAt(_db);
  camera.near = Math.max(0.00015, Math.min(0.002, cdist * 0.05));
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  skyCam.quaternion.copy(camera.quaternion);
  if (frame % 6 === 0) {
    const la = d.lat / DEG_, lo = d.lon / DEG_;
    $('drInfo').textContent = `${(Math.abs(d.speed) < 1 ? (d.speed * 100).toFixed(0) + ' cm/s' : d.speed.toFixed(1).replace('.', ',') + ' m/s')} · nachylenie ${Math.round(Math.abs(d.pitch) / DEG_)}° / przechył ${Math.round(Math.abs(d.roll) / DEG_)}° · przejechane ${d.odo < 1000 ? Math.round(d.odo) + ' m' : (d.odo / 1000).toFixed(2).replace('.', ',') + ' km'} · teren ${Math.round(d.hc * 1000)} m${T.sunElev != null ? ' · Słońce ' + (T.sunElev > -0.5 ? Math.round(T.sunElev) + '°' : 'pod horyzontem') : ''}`;
    $('drPlace').textContent = `${Math.abs(la).toFixed(4)}° ${la >= 0 ? 'N' : 'S'}, ${Math.abs(lo).toFixed(4)}° ${lo >= 0 ? 'E' : 'W'}`;
  }
}
const trackMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
function buildTracks(d) {
  const anchor = d.trk[0][d.trk[0].length - 1].p;
  const wid = (d.spec.r * 1.5) / 1000;
  for (let side = 0; side < 2; side++) {
    const pts = d.trk[side], n = pts.length;
    if (n < 2) continue;
    const pos = new Float32Array(n * 2 * 3), idx = [];
    for (let i = 0; i < n; i++) {
      const P = pts[i].p, Rr = pts[i].r;
      for (let s = 0; s < 2; s++) { const o = (s ? 0.5 : -0.5) * wid; for (let c = 0; c < 3; c++) pos[(i * 2 + s) * 3 + c] = P[c] + Rr[c] * o - anchor[c]; }
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    let m = d.trkMesh[side];
    if (!m) { m = d.trkMesh[side] = new THREE.Mesh(new THREE.BufferGeometry(), trackMat); m.frustumCulled = false; m.renderOrder = 2; d.tracks.add(m); }
    m.geometry.dispose(); m.geometry = new THREE.BufferGeometry();
    m.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3)); m.geometry.setIndex(idx);
    m.position.set(anchor[0], anchor[1], anchor[2]);
  }
}
for (const [n, v] of DRIVE_SPEEDS) { const o = document.createElement('option'); o.value = v; o.textContent = n; $('drSpeed').appendChild(o); }
$('drSpeed').value = '2';
$('drSpeed').onchange = (e) => { if (drive) drive.max = +e.target.value; e.target.blur(); };
$('drExit').onclick = () => exitDrive(false);
$('drWalk').onclick = () => { if (!drive) return; const d = drive; exitDrive(true); enterWalk(d.lat / DEG_, d.lon / DEG_, d.p.name, d.body); walk.heading = d.heading; walk.lat += Math.cos(d.heading + Math.PI / 2) * 3e-3 / d.body.def.radius; };

// ---------------------------------------------------------------- free flight (WASD / arrows + mouse)

const C_KMS = 299792.458, LY_KM = 9.4607e12, AU_KM = 1.495978707e8;
const FLY_PRESETS = [['1 km/s', 1], ['100 km/s', 100], ['c', C_KMS], ['1000 c', 1000 * C_KMS], ['1 AU/s', AU_KM], ['1 rok św./s', LY_KM], ['100 lat św./s', 100 * LY_KM], ['10 tys. lat św./s', 1e4 * LY_KM], ['1 mln lat św./s', 1e6 * LY_KM]];
const free0 = { fixed: null }; // remembered between flights
function setFreeSpeed(v) {
  if (!free) return;
  free.fixed = v == null ? null : Math.min(1e26, Math.max(1e-3, v)); free0.fixed = free.fixed;
  showFreeHud();
}
function fmtFlySpeed(v) {
  if (v < 0.5 * C_KMS) return fmtSpeed(v);
  const f = (x) => (x < 10 ? x.toFixed(x < 1 ? 2 : 1) : Math.round(x).toLocaleString('pl-PL')).replace('.', ',');
  if (v < 1000 * C_KMS) return f(v / C_KMS) + ' c';
  if (v < 0.01 * LY_KM) return f(v / AU_KM) + ' AU/s';
  if (v < 1e6 * LY_KM) return f(v / LY_KM) + ' lat św./s';
  if (v < 1e9 * LY_KM) return f(v / LY_KM / 1e6) + ' mln lat św./s';
  return f(v / LY_KM / 1e9) + ' mld lat św./s';
}
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());
const _fq = new THREE.Quaternion(), _fv = new THREE.Vector3(), _fy = new THREE.Vector3(0, 1, 0);
function toggleFree() { if (free) exitFree(false); else enterFree(); }
function enterFree() {
  if (transition) return;
  const p = camera.position; // three coords relative to focus
  free = { rel: [p.x, -p.z, p.y], quat: camera.quaternion.clone(), mult: 1, speed: 0, fixed: free0.fixed };
  document.body.classList.add('flying');
  document.querySelector('[data-act=fly]')?.classList.add('active');
  showFreeHud();
  toast('Lot swobodny: W/S przód i tył, A/D na boki, Q/E w dół i w górę, Shift przyspiesza. Kółko, suwak lub klawisze 1–9 ustawiają prędkość, 0 wraca do automatycznej. V lub F wraca do obiektu. Ctrl + przeciągnięcie obraca widok wokół obiektu przed tobą, Ctrl + kółko przybliża i oddala.');
}
function exitFree(silent) {
  if (!free) return;
  const r = free.rel, d = len(r);
  cam.dist = cam.distT = Math.max(d, sim.rad[focus.index] * 1.01);
  cam.az = cam.azT = Math.atan2(-r[1], r[0]); cam.el = cam.elT = Math.asin(Math.max(-1, Math.min(1, r[2] / d)));
  cam.tilt = cam.yaw = 0; cam.oq.identity();
  if (trip) endTrip(null);
  free = null; keys.clear(); shipGroup.visible = false; $('shipMarks')?.classList.remove('show'); tripPath.l.visible = tripPath.dot.visible = false;
  document.body.classList.remove('flying');
  document.querySelector('[data-act=fly]')?.classList.remove('active');
  $('flyHud').classList.remove('show');
  if (!silent) toast('Kamera wraca do: ' + focus.name);
}
function freeLook(dx, dy) {
  const s = 0.0022 * SET.mouseSens;
  if (trip?.cd > 0) { // orbit around the craft; the autopilot keeps steering
    const co = trip.co;
    _fq.setFromAxisAngle(_fy, -dx * s * 1.4); co.applyQuaternion(_fq);
    _fv.crossVectors(_fy, co).normalize(); _fq.setFromAxisAngle(_fv, dy * s * 1.4);
    const c2 = co.clone().applyQuaternion(_fq); if (Math.abs(c2.y) < 0.995) co.copy(c2);
    co.normalize(); return;
  }
  if (free.ship) { shipMouse(dx, dy, s); return; } // the ship turns about its own axes, the camera follows it
  if (!free.pivotArr) free.pivot = null; // looked elsewhere: the next Ctrl + drag picks what is in view then
  _fq.setFromAxisAngle(_fy, -dx * s); free.quat.premultiply(_fq);
  _fv.set(1, 0, 0).applyQuaternion(free.quat); _fq.setFromAxisAngle(_fv, -dy * s); free.quat.premultiply(_fq);
  free.quat.normalize();
  if (trip) trip.lookT = performance.now();
}
// Ctrl + drag in free flight: orbit around the object in view (a galaxy, nebula, cluster...) from any side, over its
// poles too; Ctrl + wheel: closer or farther. The pivot is the place you arrived at, else the object nearest the
// centre of the view, else a point straight ahead.
function freePivot() {
  if (free.pivot) return free.pivot;
  const abs = add(sim.pos(focus.index), free.rel);
  const fw = new THREE.Vector3(0, 0, -1).applyQuaternion(free.quat), f = [fw.x, -fw.z, fw.y];
  let best = null, bs = Infinity;
  const cands = [...(lockT ? [lockT] : []), ...COSMIC_T];
  for (const t of cands) {
    if (t.id === 'c:obs') continue;
    const p = tripPos(t), v = sub(p, abs), d = len(v); if (!(d > 0)) continue;
    const cos = (v[0] * f[0] + v[1] * f[1] + v[2] * f[2]) / d; if (cos < 0.94) continue; // within ~20 degrees of the centre
    const sz = t.cosmic ? t.size : tripStop(t);
    if (d > sz * 4000) continue;
    const score = Math.acos(Math.min(1, cos)) + 0.05 * Math.log10(d / sz);
    if (score < bs) { bs = score; best = p; }
  }
  free.pivot = best || add(abs, scale(f, Math.max(len(free.rel), 1e4)));
  return free.pivot;
}
const _oq = new THREE.Quaternion(), _ov = new THREE.Vector3(), _ou = new THREE.Vector3(), _ox = new THREE.Vector3();
function freeOrbitApply(v3) { // v3: camera offset from the pivot in three.js axes; keeps the camera looking at the pivot
  const pv = freePivot();
  free.rel = sub(add(pv, [v3.x, -v3.z, v3.y]), sim.pos(focus.index));
  _ou.set(0, 1, 0).applyQuaternion(free.quat);
  _tm.lookAt(_t0, _ox.copy(v3).negate().normalize(), _ou); free.quat.setFromRotationMatrix(_tm);
  free.speed = 0; free.dir = null;
}
function freeOrbit(dx, dy) {
  const pv = freePivot(), abs = add(sim.pos(focus.index), free.rel), v = sub(abs, pv), s = 0.005 * SET.mouseSens;
  toThree(v, _ov);
  _ou.set(0, 1, 0).applyQuaternion(free.quat); _oq.setFromAxisAngle(_ou, -dx * s); _ov.applyQuaternion(_oq); free.quat.premultiply(_oq);
  _ox.set(1, 0, 0).applyQuaternion(free.quat); _oq.setFromAxisAngle(_ox, -dy * s); _ov.applyQuaternion(_oq); free.quat.premultiply(_oq); // no limit: over the poles as well
  free.quat.normalize();
  freeOrbitApply(_ov);
}
function freeOrbitZoom(deltaY) {
  const pv = freePivot(), abs = add(sim.pos(focus.index), free.rel), v = sub(abs, pv), d = len(v) || 1;
  const k = Math.exp((SET.invertZoom ? -1 : 1) * Math.sign(deltaY) * Math.min(Math.abs(deltaY), 200) * 0.0022 * (SET.zoomSens ?? 1));
  const d2 = Math.min(Math.max(d * k, 50), MAX_CAM_DIST);
  toThree(scale(v, d2 / d), _ov);
  freeOrbitApply(_ov);
  showFreeHud();
}
// Ctrl + drag around a focused body (planet, star, galaxy...): a full 360 degree overlook, over the poles as well,
// about the camera's own axes (the normal drag keeps a fixed north up and stops at the poles)
const _lq = new THREE.Quaternion(), _lv = new THREE.Vector3();
function overlook(dx, dy) {
  if (focus.def?.surface && focus.surfQ) return;
  const s = 0.005 * SET.mouseSens;
  _lv.set(0, 1, 0).applyQuaternion(camera.quaternion); _lq.setFromAxisAngle(_lv, -dx * s); cam.oq.premultiply(_lq);
  _lv.set(1, 0, 0).applyQuaternion(camera.quaternion); _lq.setFromAxisAngle(_lv, -dy * s); cam.oq.premultiply(_lq);
  cam.oq.normalize();
}
function nearestSurface(abs) {
  let best = Infinity, who = null;
  for (const b of sim.bodies) {
    const i = b.index, d = Math.hypot(sim.px[i] - abs[0], sim.py[i] - abs[1], sim.pz[i] - abs[2]) - sim.rad[i];
    if (d < best) { best = d; who = b; }
  }
  return { d: best, b: who };
}
function updateFreeCamera(dt) {
  if (!trip) stepLookBack(dt);
  const fp = sim.pos(focus.index);
  let abs = add(fp, free.rel);
  const near = nearestSurface(abs);
  const alt = Math.max(near.d, 0.001);
  const boost = (held('mvRun') ? 8 : 1);
  // auto: km/s scaled by distance to the nearest surface; fixed: the speed the user picked
  const target = (free.fixed || Math.max(0.02, alt * 0.7) * free.mult) * boost;
  const sh0 = !!free.ship;
  const f = (heldBut('mvFwd', sh0) ? 1 : 0) - (heldBut('mvBack', sh0) ? 1 : 0);
  const r = (held('mvRight') ? 1 : 0) - (held('mvLeft') ? 1 : 0);
  const u = (held('mvUp') ? 1 : 0) - (held('mvDown') ? 1 : 0);
  const moving = f || r || u;
  if (trip && moving) endTrip('Autopilot wyłączony, sterujesz ręcznie');
  if (moving || trip) free.pivot = free.pivotArr = null;
  if (trip) { tripStep(dt); abs = add(sim.pos(focus.index), free.rel); if (free.ship) { free.ship.q.copy(free.quat); free.ship.camF.copy(free.quat); free.ship.orb.identity(); free.ship.w.set(0, 0, 0); } }
  else if (free.ship) shipStep(dt, target / boost, boost, f, r, u);
  else free.speed += ((moving ? target : 0) - free.speed) * (1 - Math.exp(-dt * 6));
  if (trip) { /* moved by the autopilot */ }
  else if (free.ship) {
    const v = free.ship.vel, step = dt;
    free.rel = add(free.rel, [v.x * step, -v.z * step, v.y * step]);
    abs = add(fp, free.rel);
  } else if (moving || free.speed > 1e-6) {
    const fw = new THREE.Vector3(0, 0, -1).applyQuaternion(free.quat), rt = new THREE.Vector3(1, 0, 0).applyQuaternion(free.quat), up = new THREE.Vector3(0, 1, 0).applyQuaternion(free.quat);
    const dir = fw.multiplyScalar(f).add(rt.multiplyScalar(r)).add(up.multiplyScalar(u));
    if (dir.lengthSq() > 0) { dir.normalize(); free.dir = dir.clone(); }
    const d3 = free.dir || dir;
    const step = free.speed * dt;
    free.rel = add(free.rel, [d3.x * step, -d3.z * step, d3.y * step]);
    abs = add(fp, free.rel);
  }
  // never fly into a body
  const n2 = nearestSurface(abs);
  if (n2.b && n2.d < 0.02) {
    const c = sim.pos(n2.b.index), v = sub(abs, c), L = len(v) || 1;
    abs = add(c, scale(v, (sim.rad[n2.b.index] + 0.02) / L)); free.rel = sub(abs, fp);
    if (free.ship) { // touching a surface: stop like a landing, throttle to zero
      if (free.ship.thr > 0 || free.ship.vel.length() > 0.05) toast('Statek osiadł na powierzchni: ' + n2.b.name);
      free.ship.vel.set(0, 0, 0); free.ship.thr = 0; free.speed = 0;
    }
  }
  if (trip?.cd > 0) { // autopilot with the camera pulled back: orbit the craft like a focused body
    const off = chaseOffset();
    origin = add(abs, off);
    camera.position.set(0, 0, 0);
    _tm.lookAt(_t0, toThree(scale(off, -1), _tv).normalize(), _fy); camera.quaternion.setFromRotationMatrix(_tm);
    camera.near = Math.min(trip.cd * 1e-3, 1e12);
  } else {
    origin = abs;
    camera.position.set(0, 0, 0);
    camera.quaternion.copy(free.quat);
    camera.near = Math.min(Math.max(Math.max(n2.d, 0.001) * 0.05, 0.0002), 1000);
  }
  updateTripPath(abs);
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  skyCam.quaternion.copy(camera.quaternion);
  if (free.ship) updateShipModel(dt);
  if (frame % 10 === 0) showFreeHud(n2);
}

// ---------------------------------------------------------------- spaceship mode (inside free flight): 6 degrees of freedom
// In space there is no up or down: the ship turns about its OWN axes (pitch, yaw, roll), nothing ever levels it
// to a horizon, and a full loop or flying upside down is the same as any other attitude. The camera hangs behind
// the ship and follows its attitude with a short lag, so turns and rolls are visible on the model.
// Flight assist (Z, on by default): the reaction-control thrusters stop rotations when you let go and the ship
// flies where its nose points. Without it the ship is Newtonian: it keeps spinning and drifting until you
// counter-thrust (X kills rotation and throttle). W/S throttle, Q/E vertical thrusters, Shift afterburner.
const SHIP_RATE = { pitch: 1.1, yaw: 0.9, roll: 1.8 }; // rad/s commanded by the keys
const SHIP_ACC = 2.6;                                  // rad/s^2 angular acceleration of the thrusters (assist off)
const SHIP_TAU = 0.22;                                 // s, rate damping time constant with flight assist
const _sq0 = new THREE.Quaternion(), _sw0 = new THREE.Vector3(), _sw1 = new THREE.Vector3();
function toggleShip() {
  if (!free) enterFree();
  if (!free) return;
  if (free.ship) {
    free.quat.copy(free.ship.q);
    free.speed = free.ship.vel.length(); free.dir = free.speed > 0 ? free.ship.vel.clone().normalize() : null; free.ship = null; shipGroup.visible = false;
    $('shipMarks')?.classList.remove('show');
    toast('Statek wyłączony, zwykły lot swobodny');
  } else {
    free.ship = { thr: 0, vel: new THREE.Vector3(), q: free.quat.clone(), camF: free.quat.clone(), orb: new THREE.Quaternion(), camK: 1, w: new THREE.Vector3(), cmdW: new THREE.Vector3(), tq: new THREE.Vector3(), force: new THREE.Vector3(), assist: SET.shipAssist !== false, burn: 0 };
    buildShip(); shipGroup.visible = true;
    toast('Statek: lot bez góry i dołu. W/S ciąg, mysz albo strzałki obracają statek wokół jego osi, A/D przechył, Q/E silniczki góra/dół, Z asystent lotu, X stop, Shift dopalacz. Ctrl + przeciąganie obraca kamerę wokół statku, Ctrl + kółko przybliża. C wyłącza statek.');
  }
  showFreeHud();
}
function toggleShipAssist() {
  if (!free?.ship) return;
  const sh = free.ship; sh.assist = !sh.assist; SET.shipAssist = sh.assist; commit();
  toast(sh.assist ? 'Asystent lotu włączony: statek leci tam, gdzie nos, obroty same się wygaszają' : 'Asystent lotu wyłączony: pełna bezwładność, statek dryfuje i obraca się, dopóki nie skontrujesz');
  showFreeHud();
}
// mouse drag = a short push on the thrusters about the ship's own axes (same total turn as dragging the view)
function shipMouse(dx, dy, s) {
  const sh = free.ship, k = 1 / SHIP_TAU;
  sh.w.x -= dy * s * k; sh.w.y -= dx * s * k;
  sh.w.x = Math.max(-3, Math.min(3, sh.w.x)); sh.w.y = Math.max(-3, Math.min(3, sh.w.y));
}
function shipStep(dt, vmax, boost, f, r, u) {
  const sh = free.ship;
  if (f) sh.thr = Math.max(-0.25, Math.min(1, sh.thr + f * dt * 1.6));
  const stop = held('mvStop');
  if (stop) sh.thr = 0;
  // body rates commanded by the keys: x = pitch, y = yaw, z = roll (three.js camera axes: x right, y up, -z nose)
  const pitch = (held('shUp') ? 1 : 0) - (held('shDown') ? 1 : 0), yaw = (held('shYawL') ? 1 : 0) - (held('shYawR') ? 1 : 0);
  const roll = (held('shRollR') ? 1 : 0) - (held('shRollL') ? 1 : 0);
  sh.cmdW.set(pitch * SHIP_RATE.pitch, yaw * SHIP_RATE.yaw, -roll * SHIP_RATE.roll); // D = right wing down
  _sw0.copy(sh.w);
  if (sh.assist || stop) { // thrusters drive the rates to what the keys ask for (zero = hold attitude)
    sh.w.lerp(sh.cmdW, 1 - Math.exp(-dt / (stop && !sh.assist ? 0.6 : SHIP_TAU)));
  } else { // Newtonian: keys give angular acceleration, rotation continues after release
    sh.w.x += pitch * SHIP_ACC * dt; sh.w.y += yaw * SHIP_ACC * dt; sh.w.z -= roll * SHIP_ACC * 1.4 * dt;
    sh.w.clampLength(0, 2.5);
  }
  if (sh.w.lengthSq() < 1e-8 && !pitch && !yaw && !roll) sh.w.set(0, 0, 0);
  // thruster torque this frame (for the RCS jets on the model)
  sh.tq.subVectors(sh.w, _sw0).divideScalar(Math.max(dt, 1e-3) * SHIP_ACC); sh.tq.clampLength(0, 1);
  // integrate attitude in the body frame: q = q * exp(w dt)
  const wl = sh.w.length();
  if (wl > 0) { _sw1.copy(sh.w).divideScalar(wl); _sq0.setFromAxisAngle(_sw1, wl * dt); sh.q.multiply(_sq0).normalize(); }
  // translation
  const fw = _sw1.set(0, 0, -1).applyQuaternion(sh.q), up = new THREE.Vector3(0, 1, 0).applyQuaternion(sh.q);
  const vcap = vmax * boost;
  if (sh.assist) {
    const tgt = fw.clone().multiplyScalar(sh.thr * vcap).add(up.clone().multiplyScalar(u * vmax * 0.35));
    _sw0.copy(sh.vel);
    sh.vel.lerp(tgt, 1 - Math.exp(-dt / 0.18));
    if (sh.vel.length() < vmax * 1e-4 && sh.thr === 0 && !u) sh.vel.set(0, 0, 0);
    // what the thrusters push (body frame): the main engines only forward, the RCS for the rest
    _sw0.subVectors(sh.vel, _sw0).applyQuaternion(_sq0.copy(sh.q).invert()).divideScalar(Math.max(dt, 1e-3) * Math.max(vmax, 1e-9) * 2);
    sh.force.copy(_sw0).clampLength(0, 1);
  } else {
    const acc = vcap / 4; // full throttle reaches the speed setting in about 4 s
    sh.vel.addScaledVector(fw, sh.thr * acc * dt).addScaledVector(up, u * acc * 0.35 * dt);
    const L = sh.vel.length(); if (L > vcap * 2) sh.vel.multiplyScalar(Math.max(vcap * 2 / L, Math.exp(-dt))); // never faster than twice the setting
    sh.force.set(0, u * 0.35, -sh.thr);
  }
  sh.burn += ((Math.max(0, sh.thr) * (boost > 1 ? 1.8 : 1)) - sh.burn) * (1 - Math.exp(-dt * 10));
  free.speed = sh.vel.length();
  // the camera follows the ship's attitude with a lag (no fixed up: it takes the ship's roll as well)
  sh.camF.slerp(sh.q, 1 - Math.exp(-dt / 0.28)).normalize();
  if (!ctrlDown) sh.orb.slerp(_qI, 1 - Math.exp(-dt / 0.45)); // Ctrl released: the camera swings back behind the ship
  free.quat.copy(sh.camF).multiply(sh.orb).normalize();
}
// Ctrl + drag in the ship: orbit the camera 360 degrees around it (Ctrl + wheel: closer / farther)
const _qI = new THREE.Quaternion();
let ctrlDown = false;
for (const t of ['keydown', 'keyup']) window.addEventListener(t, (e) => { ctrlDown = e.ctrlKey || e.metaKey; });
window.addEventListener('blur', () => { ctrlDown = false; });
function shipOrbit(dx, dy) {
  const sh = free.ship, s = 0.005 * SET.mouseSens;
  ctrlDown = true;
  _sq0.setFromAxisAngle(_sw1.set(0, 1, 0), -dx * s); sh.orb.multiply(_sq0);
  _sq0.setFromAxisAngle(_sw1.set(1, 0, 0), -dy * s); sh.orb.multiply(_sq0);
  sh.orb.normalize();
}
// velocity and nose markers: where the ship drifts (prograde / retrograde) and where its nose points
function updateShipMarks() {
  const el = $('shipMarks'), sh = free?.ship;
  if (!el) return;
  if (!sh || trip) { el.classList.remove('show'); return; }
  el.classList.add('show');
  const W = window.innerWidth, H = window.innerHeight, ty = Math.tan(camera.fov * Math.PI / 360), tx = ty * camera.aspect;
  _sq0.copy(camera.quaternion).invert();
  const place = (node, v) => {
    if (!v) { node.style.display = 'none'; return; }
    _sw1.copy(v).applyQuaternion(_sq0);
    if (_sw1.z > -1e-6) { node.style.display = 'none'; return; }
    const x = (_sw1.x / -_sw1.z) / tx, y = (_sw1.y / -_sw1.z) / ty;
    if (Math.abs(x) > 1.05 || Math.abs(y) > 1.05) { node.style.display = 'none'; return; }
    node.style.display = ''; node.style.transform = `translate(${((x + 1) / 2 * W).toFixed(1)}px, ${((1 - y) / 2 * H).toFixed(1)}px)`;
  };
  const vl = sh.vel.length(), vd = vl > 1e-9 ? sh.vel.clone().divideScalar(vl) : null;
  place(el.querySelector('.sm-pro'), vd);
  place(el.querySelector('.sm-retro'), vd && vd.clone().negate());
  place(el.querySelector('.sm-nose'), new THREE.Vector3(0, 0, -1).applyQuaternion(sh.q));
}
// the ship is drawn in its own small scene on top of the sky, just in front of the camera (third person)
const shipScene = new THREE.Scene(), shipCam = new THREE.PerspectiveCamera(50, 1, 0.05, 400);
const shipGroup = new THREE.Group(); shipGroup.visible = false; shipScene.add(shipGroup);
const shipSun = new THREE.DirectionalLight(0xfff6ec, 3.4); shipScene.add(shipSun, shipSun.target, new THREE.AmbientLight(0x8090b0, 0.06), new THREE.HemisphereLight(0x5a6c90, 0x0a0806, 0.18));
let shipModel = null;
function buildShip() {
  if (shipModel) return;
  shipScene.environment = shipEnvironment(renderer);
  shipModel = buildSpaceship();
  shipModel.group.scale.setScalar(3.1 / shipModel.length);
  shipGroup.add(shipModel.group);
}
const _sv = new THREE.Vector3(), _sq = new THREE.Quaternion();
function updateShipModel(dt) {
  const sh = free.ship;
  shipCam.aspect = camera.aspect; shipCam.fov = camera.fov; shipCam.updateProjectionMatrix();
  // the ship hangs in front of the camera; its attitude relative to the (lagging) camera is what you see turn and roll
  const oa = Math.min(1, 2 * Math.acos(Math.min(1, Math.abs(sh.orb.w))) / 0.6); // orbiting: the ship moves to the centre of the view
  shipGroup.position.set(0, -1.05 * (1 - oa), -6.6).multiplyScalar(sh.camK);
  _sq.copy(camera.quaternion).invert().multiply(sh.q); shipGroup.quaternion.copy(_sq);
  if (sh.fixView) { shipGroup.position.set(sh.fixView[0], sh.fixView[1], sh.fixView[2]); shipGroup.rotation.set(sh.fixView[3], sh.fixView[4], sh.fixView[5] || 0); } // test hook: inspect the model
  shipModel.update({ burn: sh.burn, tq: sh.tq, force: sh.force, w: sh.w }, performance.now() / 1000, dt);
  updateShipMarks();

  // sunlight in camera space: direction to the brightest star
  let best = null, bl = -1;
  for (const b of sim.bodies) if (isSource(b)) { const d2 = (sim.px[b.index] - origin[0]) ** 2 + (sim.py[b.index] - origin[1]) ** 2 + (sim.pz[b.index] - origin[2]) ** 2; const l = srcLum(b) / d2; if (l > bl) { bl = l; best = b; } }
  if (best) {
    toThree(sub(sim.pos(best.index), origin), _sv).normalize();
    _sq.copy(camera.quaternion).invert(); _sv.applyQuaternion(_sq);
    shipSun.position.copy(_sv).multiplyScalar(20).add(shipGroup.position); shipSun.target.position.copy(shipGroup.position);
    shipSun.intensity = 3.4 * (best.vis && S.shadows ? sunOcclusion(best) : 1); // flying through a planet's shadow goes dark
  } else shipSun.intensity = 0.4;
}
function renderShip() {
  if (!free || !free.ship || !shipGroup.visible) return;
  renderer.autoClear = false; renderer.clearDepth(); renderer.render(shipScene, shipCam); renderer.autoClear = true;
}
function buildFreeHud(el) {
  el.insertAdjacentHTML('afterbegin', `<b>Lot swobodny</b><span class="fh-speed"></span><span class="fh-near"></span>
    <div class="fh-ctl"><input type="range" class="fh-range" min="-1" max="26" step="0.01" title="Prędkość lotu (skala logarytmiczna)"><span class="fh-set"></span></div>
    <div class="fh-pre"><button data-v="auto" title="Klawisz 0">auto</button>${FLY_PRESETS.map(([n], i) => `<button data-i="${i}" title="Klawisz ${i + 1}">${n}</button>`).join('')}</div>
    <div class="fh-ship"><span class="fh-thr-l">ciąg</span><div class="fh-thr"><i></i><em></em></div><span class="fh-thr-v"></span></div>
    <div class="fh-pre"><button data-ship="1" title="Klawisz C">Statek</button><button data-assist="1" class="fh-assist" title="Klawisz Z">Asystent lotu</button></div>
    <span class="fh-att"></span>
    <div class="fh-trip"><span class="fh-trip-t"></span><div class="fh-prog"><i></i></div><button data-trip-stop="1">Przerwij lot</button></div>
    <span class="dim fh-help"></span>`);
  el.querySelector('[data-ship]').addEventListener('click', () => toggleShip());
  el.querySelector('[data-assist]').addEventListener('click', () => toggleShipAssist());
  el.querySelector('[data-trip-stop]').addEventListener('click', () => endTrip('Lot przerwany'));
  el.querySelector('.fh-range').addEventListener('input', (e) => setFreeSpeed(Math.pow(10, +e.target.value)));
  el.querySelector('.fh-pre').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; setFreeSpeed(b.dataset.v === 'auto' ? null : FLY_PRESETS[+b.dataset.i][1]); });
  for (const t of ['pointerdown', 'wheel', 'dblclick']) el.addEventListener(t, (e) => e.stopPropagation());
  el.dataset.built = '1';
}
function showFreeHud(n) {
  const el = $('flyHud'); el.classList.add('show');
  if (!el.dataset.built) buildFreeHud(el);
  n = n || nearestSurface(add(sim.pos(focus.index), free.rel));
  el.querySelector('.fh-speed').textContent = `prędkość ${fmtFlySpeed(free.speed || 0)}`;
  el.querySelector('.fh-near').textContent = `najbliżej: ${n.b ? n.b.name : '—'}, ${fmtDist(Math.max(0, n.d))}`;
  el.querySelector('.fh-set').textContent = free.fixed ? 'ustawiona: ' + fmtFlySpeed(free.fixed) : `automatyczna (zależy od odległości) · mnożnik ${free.mult < 1 ? free.mult.toFixed(2) : Math.round(free.mult)}×`;
  const r = el.querySelector('.fh-range'); if (document.activeElement !== r) r.value = Math.log10(free.fixed || Math.max(0.1, free.speed || 1));
  const sh = free.ship;
  el.classList.toggle('ship', !!sh);
  el.querySelector('b').textContent = trip ? 'Autopilot' : sh ? 'Statek kosmiczny' : 'Lot swobodny';
  el.classList.toggle('trip', !!trip);
  if (trip) {
    const rem = Math.max(0, tripDistFrom(trip.t) - trip.stop);
    el.querySelector('.fh-trip-t').textContent = `cel: ${trip.t.name} · zostało ${fmtDist(rem)} · przylot za ${fmtEta(trip)}${trip.phase === 'aim' ? ' · namierzanie' : ''}`;
    el.querySelector('.fh-prog i').style.width = (100 * Math.min(1, Math.max(0, 1 - Math.log10(1 + rem / trip.stop) / Math.log10(1 + trip.d0 / trip.stop)))).toFixed(1) + '%';
  }
  el.querySelector('[data-ship]').classList.toggle('on', !!sh);
  if (sh) {
    const t = sh.thr; const bar = el.querySelector('.fh-thr i');
    // bar: 0-20% of the track is reverse thrust, 20-100% forward
    if (t < 0) { bar.style.left = (20 + t / 0.25 * 20) + '%'; bar.style.width = (-t / 0.25 * 20) + '%'; bar.className = 'rev'; }
    else { bar.style.left = '20%'; bar.style.width = t * 80 + '%'; bar.className = ''; }
    el.querySelector('.fh-thr-v').textContent = (t < 0 ? 'wstecz ' : '') + Math.round(Math.abs(t) * 100) + '%';
    el.querySelector('[data-assist]').classList.toggle('on', sh.assist);
    const dg = (v) => (v * 180 / Math.PI).toFixed(0).padStart(4, '\u2007');
    el.querySelector('.fh-att').textContent = `obrót °/s · pochylenie ${dg(sh.w.x)} · odchylenie ${dg(sh.w.y)} · przechył ${dg(-sh.w.z)}${sh.assist ? '' : ' · bezwładność'}`;
  }
  el.querySelector('.fh-help').textContent = sh
    ? `W/S ciąg · X stop · mysz lub strzałki: pochylenie i odchylenie · A/D przechył · Q/E silniczki góra/dół · ${keyOf('shAssist')} asystent lotu · Shift dopalacz · Ctrl + mysz: kamera wokół statku · C wyłącza statek · V powrót`
    : trip ? 'suwak lub 1–9 = prędkość · kółko = oddal kamerę · mysz = rozglądanie · WASD = sterowanie ręczne · V = powrót' : 'WASD / strzałki · Q/E · Shift ×8 · kółko, suwak lub 1–9 = prędkość · C = statek · V = powrót';
  el.querySelectorAll('.fh-pre button[data-v], .fh-pre button[data-i]').forEach((b) => b.classList.toggle('on', b.dataset.v === 'auto' ? !free.fixed : FLY_PRESETS[+b.dataset.i][1] === free.fixed));
}

// ================================================================ the universe beyond: cosmic layers and the scale chip
let cosmos = null, cosmosSky = 1, camAbsKm = [0, 0, 0], zoomAnim = null;
setTimeout(() => { try { cosmos = buildCosmos($('labels'), (id) => { selectTab('trip'); tripSelect('c:' + id); }); cosmos.setRenderer(renderer); scene.add(cosmos.root); } catch (e) { console.error(e); } }, 900);
function updateCosmos() {
  const cp = camera.position;
  camAbsKm = [origin[0] + cp.x, origin[1] - cp.z, origin[2] + cp.y];
  const D = len(camAbsKm) / TLY;
  if (stars) {
    stars.material.uniforms.uObs.value.set(camAbsKm[0] / PC_KM, camAbsKm[2] / PC_KM, -camAbsKm[1] / PC_KM);
    // the stars' own motions (HYG space velocities), straight lines for up to 10 million years: past that the
    // neighbourhood is a different set of stars anyway
    const yr = (simTime - Date.UTC(2000, 0, 1, 12)) / 3.15576e10;
    stars.material.uniforms.uYr.value = Math.max(-1e7, Math.min(1e7, yr));
  }
  if (cosmos) {
    const W = window.innerWidth, H = window.innerHeight, focal = H * pixelRatio / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    setCosmicTime(window.__cosmicT ?? (simTime - Date.UTC(2000, 0, 1, 12)) / 3.15576e10); // __cosmicT: test hook
    cosmosSky = cosmos.update(camera, origin, camAbsKm, focal, pixelRatio, W, H).sky;
  }
  if (frame % 10 === 0) {
    const nm = scaleName(D), chip = $('scaleChip');
    chip.classList.toggle('show', !!nm && !walk);
    if (nm) chip.textContent = `${nm} · ${fmtDist(len(camAbsKm))} od Słońca`;
  }
}
// scale presets: the orbit camera glides out around the Sun (logarithmic zoom)
const SCALES = [['Układ Słoneczny', 60 * AU, null], ['Sąsiedztwo Słońca', 35 * TLY, null], ['Droga Mleczna', 1.9e5 * TLY, 'gal'], ['Grupa Lokalna', 9e6 * TLY, null], ['Laniakea', 1.6e9 * TLY, null], ['Obserwowalny Wszechświat', 1.7e11 * TLY, null]];
function zoomToScale(i) {
  const [name, d, view] = SCALES[i];
  if (walk) exitWalk(); if (drive) exitDrive(true);
  if (free) exitFree(true);
  const sun = sim.bodies.find((b) => b.id === 'sun') || sim.bodies.find((b) => b.star);
  transition = null; // a running focus fly-in would override the zoom
  if (sun && focus !== sun) { focus = sun; buildInfo(); highlightList(); }
  if (view === 'gal') { // look down on the disk from above the galactic north pole, centre in view
    const t = new THREE.Vector3(0.0, 1, 0);
    const ngp = [-0.8676661490, -0.1980763734, 0.4559837762], gc = [-0.0548755604, -0.8734370902, -0.4838350155];
    const ecl = (e) => [e[0], Math.cos(EPS_) * e[1] + Math.sin(EPS_) * e[2], -Math.sin(EPS_) * e[1] + Math.cos(EPS_) * e[2]];
    const n = ecl(ngp), g = ecl(gc), v = norm([n[0] - 0.55 * g[0], n[1] - 0.55 * g[1], n[2] - 0.55 * g[2]]);
    toThree(v, t);
    cam.azT = Math.atan2(t.z, t.x); cam.elT = Math.asin(t.y);
  }
  zoomAnim = { a: Math.log(Math.max(cam.dist, 1)), b: Math.log(d), t: 0, dur: Math.min(4, 1.2 + Math.abs(Math.log(d / Math.max(cam.dist, 1))) * 0.06) };
  toast('Skala: ' + name);
}
const EPS_ = 23.4392911 * Math.PI / 180;
function stepZoomAnim(dt) {
  if (!zoomAnim || free || walk) { zoomAnim = null; return; }
  zoomAnim.t += Math.max(dt, Math.min(0.25, (performance.now() - (zoomAnim.wall || performance.now())) / 1000)); zoomAnim.wall = performance.now(); // wall clock, so slow frames don't stretch it
  const s = Math.min(1, zoomAnim.t / zoomAnim.dur), e = ease(s);
  cam.dist = cam.distT = Math.exp(zoomAnim.a + (zoomAnim.b - zoomAnim.a) * e);
  if (s >= 1) zoomAnim = null;
}

// ================================================================ travel: star systems, galaxies, lock-on and autopilot
// A target is a nearby star system (its stars and planets are created when you set off), a galaxy or cluster
// of the cosmic catalogue, or the way home. The autopilot turns the camera toward it, accelerates (the speed is
// yours to change at any time), brakes smoothly on approach and stops at a distance that frames the target.
const COSMIC_T = COSMIC.filter((c) => c[5] !== 'label' && c[5] !== 'here').map((c) => ({ id: 'c:' + c[0], key: c[0], name: c[1], note: c[7], kind: c[5], cosmic: true, size: c[6] * TLY, get pos0() { return cosmicPosAt(c); }, bh: c[9] || (c[0] === 'sgra' ? 'sgra' : null) }));
const TRIP_SYS = [HOME, ...SYSTEMS];
const tripAll = () => [...TRIP_SYS, ...COSMIC_T];
const tripFind = (id) => tripAll().find((t) => t.id === id);
let trip = null, lockT = null, tripSel = 'proxima', tripAutoSpeed = true, tripSpeedV = LY_KM;
const sysBodies = (sys) => sim.bodies.filter((b) => b.def?.sysId === sys.id);
function tripBody(t) {
  if (t.home) return sim.bodies.find((b) => b.id === 'sun') || null;
  const bs = sysBodies(t); if (!bs.length) return null;
  return bs.filter((b) => b.star || b.blackHole).sort((a, b) => b.GM - a.GM)[0] || bs[0];
}
function tripPos(t) {
  if (t.home) { const s = tripBody(t); return s ? sim.pos(s.index) : [0, 0, 0]; }
  if (t.id === 'c:obs') return [0, 0, 0];
  const bs = sysBodies(t).filter((b) => b.star || b.blackHole);
  if (bs.length) { let m = 0; const c = [0, 0, 0]; for (const b of bs) { const p = sim.pos(b.index); for (let k = 0; k < 3; k++) c[k] += p[k] * b.GM; m += b.GM; } return c.map((x) => x / m); }
  return t.cosmic ? t.pos0 : t.pos;
}
// how far from the target the autopilot stops: the whole system (or galaxy) in view
function tripStop(t) {
  if (t.home) return 9 * AU;
  if (t.id === 'c:obs') return 1.35 * 4.65e10 * TLY;
  if (t.id === 'c:sgra') return 14 * AU;
  if (t.cosmic) return t.size * (t.kind === 'super' ? 1.5 : 2.6);
  let d = 0;
  for (const b of sysBodies(t)) {
    if (b.star) d = Math.max(d, sim.rad[b.index] * 14);
    const host = b.primary && sim.bodies.includes(b.primary) ? b.primary : null;
    if (host && b.def?.sysId === host.def?.sysId) d = Math.max(d, len(sub(sim.pos(b.index), sim.pos(host.index))) * 2.6);
  }
  return Math.max(d, 0.02 * AU);
}
// create the stars and planets of a system at its real place (and its companions in the same group, e.g. Alpha Centauri)
function materialize(t) {
  if (t.home || (t.cosmic && !t.bh)) return false;
  if (sysBodies(t).length) return false;
  const made = [];
  const tag = (b) => { b.def.sysId = t.id; made.push(b); return b; };
  if (t.cosmic) { const pre = CATALOG.find((c) => c.id === 'cat_' + t.bh); if (!pre) return false; tag(spawnPreset(pre, t.pos0, [0, 0, 0], null, pre.name)); }
  else {
    const P = t.pos, pre = t.stars.map((k) => CATALOG.find((c) => c.key === k && (c.star || c.cat === 'star' || c.blackHole))).filter(Boolean);
    for (const [k, id] of (t.solo || []).entries()) { const c = CATALOG.find((x) => x.id === id); if (c) tag(spawnPreset(c, add(P, [k * 0.05 * AU, 0, 0]), [0, 0, 0], null, c.name)); } // lone planets (no host star in the catalogue)
    const starBodies = [];
    if (pre.length === 2 && t.bin) {
      const [A, B] = pre, M = A.GM + B.GM, st = orbitState(M, t.bin.a * AU, t.bin.e, 0.4);
      starBodies.push(tag(spawnPreset(A, add(P, scale(st.pos, -B.GM / M)), scale(st.vel, -B.GM / M), null, A.name)));
      starBodies.push(tag(spawnPreset(B, add(P, scale(st.pos, A.GM / M)), scale(st.vel, A.GM / M), null, B.name)));
    } else pre.forEach((c, k) => starBodies.push(tag(spawnPreset(c, add(P, t.starPos ? t.starPos[k] : [k * 0.3 * TLY, k * 0.1 * TLY, 0]), [0, 0, 0], null, c.name)))); // e.g. R136a1 and Melnick 34, about a light year apart
    for (let i = 0; i < starBodies.length; i++) {
      const sb = starBodies[i];
      for (const p of planetsOf(pre[i].key)) {
        const st = orbitState(sim.gm[sb.index] + p.GM, p.a, p.e);
        tag(spawnPreset(p, st.pos, st.vel, sb, p.name));
      }
    }
  }
  for (const s of TRIP_SYS) if (s !== t && !s.home && s.group === t.group && !sysBodies(s).length) materialize(s);
  afterStructureChange();
  return made.length > 0;
}
const tripDistFrom = (t) => len(sub(tripPos(t), trip && free ? add(sim.pos(focus.index), free.rel) : camAbsKm)); // from the craft while flying
function autoCruise(d) { // about 14 s of flight, rounded to 1, 2 or 5 times a power of ten
  const v = Math.max(d / 14, 1), e = Math.floor(Math.log10(v)), m = v / 10 ** e;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * 10 ** e;
}
function startTrip(id) {
  const t = tripFind(id); if (!t) return;
  if (walk) exitWalk(); if (drive) exitDrive(true);
  if (!free) enterFree();
  if (!free) return;
  materialize(t);
  const body = tripBody(t);
  // follow the target from now on: the camera position is kept relative to it
  if (body && body !== focus) { const abs = add(sim.pos(focus.index), free.rel); focus = body; free.rel = sub(abs, sim.pos(body.index)); buildInfo(); highlightList(); }
  const d = len(sub(tripPos(t), add(sim.pos(focus.index), free.rel)));
  trip = { t, phase: 'aim', v: 0, d0: Math.max(d - tripStop(t), 1), stop: tripStop(t), aimT: 0, lookT: 0, p0: add(sim.pos(focus.index), free.rel), cd: 0, co: null };
  lockT = t;
  setFreeSpeed(tripAutoSpeed ? autoCruise(d) : tripSpeedV);
  toast(`Autopilot: ${t.name}, ${fmtDist(d)}. Prędkość zmieniasz suwakiem albo klawiszami 1–9. Kółko oddala kamerę od statku, myszą się rozglądasz. W/S/A/D przejmuje stery.`);
  renderTripDetail();
}
// camera pulled back from the craft during an autopilot flight (wheel): distance trip.cd, direction trip.co (three frame)
const chaseMin = () => 2e5;
function chaseOffset() {
  if (!trip.co) { trip.co = new THREE.Vector3(0, 0, 1).applyQuaternion(free.quat); trip.co.y += 0.35; trip.co.normalize(); }
  const c = trip.co; return [c.x * trip.cd, -c.z * trip.cd, c.y * trip.cd];
}
// leaving the chase view keeps the camera where it is: the free-flight position moves there
function keepChaseView() {
  if (!trip?.cd || !free) return;
  free.rel = add(free.rel, chaseOffset());
  free.quat.copy(camera.quaternion);
}
// the flight path: from where the trip started, through the craft, to the target
const tripPath = (() => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array([0.35, 0.55, 0.7, 0.35, 0.55, 0.7, 0.42, 1, 0.62]), 3));
  const l = new THREE.Line(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false }));
  l.frustumCulled = false; l.visible = false; l.renderOrder = 5; scene.add(l);
  const dot = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3)),
    new THREE.PointsMaterial({ size: 11, sizeAttenuation: false, color: 0x8fffb0, depthWrite: false, transparent: true, map: (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.beginPath(); g.arc(16, 16, 9, 0, 7); g.fill(); g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 2; g.beginPath(); g.arc(16, 16, 14, 0, 7); g.stroke(); return new THREE.CanvasTexture(c); })() }));
  dot.frustumCulled = false; dot.visible = false; dot.renderOrder = 6; scene.add(dot);
  return { l, dot };
})();
function updateTripPath(craft) {
  const on = !!trip && !walk;
  tripPath.l.visible = on; tripPath.dot.visible = on && trip.cd > 0;
  if (!on) return;
  const P = tripPath.l.geometry.attributes.position, pts = [trip.p0 || craft, craft, tripPos(trip.t)];
  pts.forEach((p, i) => { toThree(sub(p, origin), _tv); P.setXYZ(i, _tv.x, _tv.y, _tv.z); });
  P.needsUpdate = true;
  const D = tripPath.dot.geometry.attributes.position; toThree(sub(craft, origin), _tv); D.setXYZ(0, _tv.x, _tv.y, _tv.z); D.needsUpdate = true;
}
function endTrip(msg) {
  if (!trip) return;
  keepChaseView();
  trip = null;
  if (free) { free.speed = 0; free.dir = null; if (free.ship) { free.ship.vel.set(0, 0, 0); free.ship.thr = 0; } }
  if (msg) toast(msg);
  renderTripDetail();
}
const _tq = new THREE.Quaternion(), _tm = new THREE.Matrix4(), _tv = new THREE.Vector3(), _tu = new THREE.Vector3(), _t0 = new THREE.Vector3();
function aimAt(dirThree, dt, rate) {
  const q = free.ship && !trip ? free.ship.q : free.quat; // in the ship the ship itself turns to the target (keeping its roll)
  _tu.set(0, 1, 0).applyQuaternion(q);
  _tm.lookAt(_t0, dirThree, _tu); _tq.setFromRotationMatrix(_tm);
  q.slerp(_tq, 1 - Math.exp(-dt * rate)).normalize();
  _tu.set(0, 0, -1).applyQuaternion(q);
  return _tu.angleTo(dirThree);
}
function tripStep(dt) {
  const T = trip, t = T.t;
  const abs = add(sim.pos(focus.index), free.rel), goal = tripPos(t);
  const to = sub(goal, abs), D = len(to) || 1, dir = scale(to, 1 / D);
  const remain = D - T.stop;
  T.aimT += dt;
  if (performance.now() - T.lookT > 2500) { // the camera locks on unless you are looking around with the mouse
    const ang = aimAt(toThree(dir, _tv).normalize(), dt, T.phase === 'aim' ? 3.2 : 2);
    if (T.phase === 'aim' && (ang < 0.03 || T.aimT > 3)) T.phase = 'go';
  } else if (T.phase === 'aim' && T.aimT > 3) T.phase = 'go';
  const cruise = free.fixed || autoCruise(D);
  let vd = T.phase === 'aim' ? 0 : Math.min(cruise, Math.max(remain, 0) * 2.6);
  if (vd > T.v) T.v = Math.min(vd, Math.max(T.v, cruise * 2e-5) * Math.exp(dt * 4));
  else T.v += (vd - T.v) * (1 - Math.exp(-dt * 4));
  T.v = Math.min(T.v, Math.max(remain, 0) * 3.2); // braking always wins near the target
  const step = Math.min(T.v * dt, Math.max(remain, 0));
  free.rel = add(free.rel, scale(dir, step));
  free.speed = T.v;
  if (free.ship) {
    const sh = free.ship; toThree(dir, _tv).normalize().multiplyScalar(T.v); sh.vel.copy(_tv);
    sh.thr = T.phase === 'aim' ? 0 : Math.min(1, T.v / cruise); sh.burn += ((T.v < vd * 0.98 ? 1.2 : sh.thr * 0.6) - sh.burn) * (1 - Math.exp(-dt * 6));
  }
  if (T.phase !== 'aim' && remain < T.stop * 0.12 + 0.01) arrive();
}
function arrive() {
  const t = trip.t;
  keepChaseView();
  trip = null; free.speed = 0; free.dir = null;
  if (free.ship) { free.ship.vel.set(0, 0, 0); free.ship.thr = 0; }
  lockT = null;
  const body = tripBody(t);
  const what = t.cosmic ? (t.id === 'c:obs' ? 'Patrzysz na cały obserwowalny Wszechświat. Na jego skraju świeci mikrofalowe promieniowanie tła.' : t.note || '') : `${t.note || ''} V przełącza na orbitę wokół ${body ? body.name : 'celu'}.`;
  free.pivot = free.pivotArr = t.id === 'c:obs' ? null : tripPos(t);
  toast(`Na miejscu: ${t.name}. ${what}${t.cosmic && t.id !== 'c:obs' ? ' Ctrl + przeciągnięcie myszą obraca widok wokół obiektu z każdej strony, Ctrl + kółko przybliża i oddala.' : ''}`);
  if (t.id === 'c:obs') { trip = null; lockT = null; lookBackAt = [0, 0, 0]; }
  renderTripDetail();
}
let lookBackAt = null;
function stepLookBack(dt) { // after reaching the edge of the universe, turn around to face it
  if (!lookBackAt || !free) { lookBackAt = null; return; }
  const abs = add(sim.pos(focus.index), free.rel), dir = norm(sub(lookBackAt, abs));
  if (aimAt(toThree(dir, _tv).normalize(), dt, 1.6) < 0.01) lookBackAt = null;
}
function lockOn(id) {
  const t = tripFind(id); if (!t) return;
  lockT = t;
  if (walk) exitWalk(); if (drive) exitDrive(true);
  if (!free) enterFree();
  if (free) lookBackAt = tripPos(t);
  toast(`Namierzono: ${t.name}, ${fmtDist(tripDistFrom(t))}`);
}
// the lock-on reticle: brackets around the target, or an arrow at the screen edge pointing to it
let lockHid = null; // the target's own label, hidden while the reticle names it
function hideLockLabel(b) {
  if (lockHid === b) return;
  if (lockHid?.label) lockHid.label.style.visibility = '';
  lockHid = b; if (b?.label) b.label.style.visibility = 'hidden';
}
function updateLock() {
  const el = $('lockOn');
  const t = trip ? trip.t : lockT;
  if (!t || walk) { el.classList.remove('show'); hideLockLabel(null); return; }
  const W = window.innerWidth, H = window.innerHeight;
  toThree(sub(tripPos(t), origin), _tv);
  const vz = _tv.clone().applyMatrix4(camera.matrixWorldInverse).z; // view-space depth: projected z is too coarse far away
  const p = _tv.clone().project(camera);
  const behind = vz > 0;
  let x = (p.x * 0.5 + 0.5) * W, y = (-p.y * 0.5 + 0.5) * H;
  const off = behind || x < 30 || x > W - 30 || y < 70 || y > H - 140;
  if (off) { // clamp to the screen edge along the direction to the target
    let dx = p.x * (behind ? -1 : 1), dy = -p.y * (behind ? -1 : 1);
    const k = 1 / Math.max(Math.abs(dx) / 0.9, Math.abs(dy) / 0.8, 1e-6);
    x = (dx * k * 0.5 + 0.5) * W; y = (dy * k * 0.5 + 0.5) * H;
    el.style.setProperty('--ang', Math.atan2(dy, dx) + 'rad');
  }
  el.classList.add('show'); el.classList.toggle('off', off);
  hideLockLabel(off || t.cosmic ? null : tripBody(t));
  el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  if (frame % 6 === 0) {
    const d = tripDistFrom(t);
    el.querySelector('.lk-n').textContent = t.name;
    el.querySelector('.lk-d').textContent = fmtDist(d) + (trip ? ' · przylot za ' + fmtEta(trip) : '');
  }
}
function fmtEta(T) {
  const rem = Math.max(0, tripDistFrom(T.t) - T.stop), v = free?.fixed || 1;
  const s = rem / v + 2.2;
  return s < 60 ? Math.round(s) + ' s' : s < 3600 ? Math.round(s / 60) + ' min' : s < 86400 * 2 ? (s / 3600).toFixed(1).replace('.', ',') + ' godz.' : s < 3.15e7 * 2 ? Math.round(s / 86400) + ' dni' : fmtYears(s / 3.15576e7);
}
function fmtYears(y) {
  if (y < 1e3) return y.toFixed(y < 10 ? 1 : 0).replace('.', ',') + ' lat';
  if (y < 1e6) return Math.round(y).toLocaleString('pl-PL') + ' lat';
  if (y < 1e9) return (y / 1e6).toFixed(y < 1e7 ? 1 : 0).replace('.', ',') + ' mln lat';
  return (y / 1e9).toFixed(1).replace('.', ',') + ' mld lat';
}

// ---------------------------------------------------------------- the Travel tab
let tripFilter = 'stars';
function tripMeta(t) {
  if (t.cosmic) return { col: t.kind === 'center' ? '#ffcf8a' : t.kind === 'universe' ? '#ff7a50' : t.kind === 'super' ? '#7fa2ff' : t.kind === 'nebula' ? '#ff9ac8' : t.kind === 'starcluster' ? '#ffe6a8' : t.kind === 'void' ? '#6a6f80' : t.kind === 'quasar' ? '#b9a6ff' : t.kind === 'bcg' ? '#ffd9a0' : '#c9d6ff', sub: { center: 'centrum Galaktyki', galaxy: 'galaktyka', dwarf: 'galaktyka karłowata', group: 'grupa galaktyk', cluster: 'gromada galaktyk', super: 'supergromada', universe: 'cały Wszechświat', bcg: 'galaktyka w centrum gromady', quasar: 'kwazar', nebula: 'mgławica', starcluster: 'gromada gwiazd', void: 'pustka kosmiczna' }[t.kind], planets: 0 };
  const st = t.stars.map((k) => CATALOG.find((c) => c.key === k && (c.cat === 'star' || c.cat === 'near' || c.cat === 'exotic' || c.cat === 'bh'))).filter(Boolean);
  const pl = t.home ? 8 : t.stars.reduce((n, k) => n + planetsOf(k).length, 0) + (t.solo?.length || 0);
  const solo = (t.solo || []).map((id) => CATALOG.find((c) => c.id === id)).filter(Boolean);
  return { col: t.home ? '#ffcc66' : st[0]?.color || solo[0]?.color || '#fff', sub: t.home ? 'nasz dom' : solo.length ? 'planeta bez gwiazdy w katalogu' : st.map((s) => s.kind || (s.blackHole ? 'czarna dziura' : '')).filter((v, i, a) => v && a.indexOf(v) === i).join(', '), planets: pl, st };
}
function renderTripList() {
  const q = $('tripSearch').value.trim().toLowerCase();
  const PC16 = 16 * PC_KM / TLY;
  let list = tripAll().filter((t) => (tripFilter === 'cosmic' ? t.cosmic : tripFilter === 'near16' ? !t.cosmic && !t.home && t.ly <= PC16 : !t.cosmic && !t.near16 && (tripFilter === 'stars' || tripMeta(t).planets > 0 && !t.home)) && (!q || t.name.toLowerCase().includes(q)));
  if (tripFilter === 'near16') list = list.sort((a, b) => a.ly - b.ly);
  $('tripList').innerHTML = list.map((t) => {
    const m = tripMeta(t);
    return `<button class="cat-row trip-row${t.id === tripSel ? ' active' : ''}" data-id="${t.id}"><span class="orb" style="background:${m.col}"></span><span class="cr-t"><b>${t.name}</b><small>${m.sub}${m.planets ? ` · ${m.planets} ${m.planets === 1 ? 'planeta' : m.planets < 5 ? 'planety' : 'planet'}` : ''}</small></span><span class="trip-d" data-d="${t.id}"></span></button>`;
  }).join('') || '<p class="hint">Nic nie pasuje do wyszukiwania.</p>';
  updateTripDistances();
}
function updateTripDistances() {
  for (const el of $('tripList').querySelectorAll('[data-d]')) { const t = tripFind(el.dataset.d); el.textContent = t.home && len(camAbsKm) < 200 * AU ? 'tutaj' : fmtDist(tripDistFrom(t)); }
}
function renderTripDetail() {
  const t = tripFind(tripSel), el = $('tripDetail');
  if (!t) { el.innerHTML = ''; return; }
  const m = tripMeta(t), d = tripDistFrom(t), v = tripAutoSpeed ? autoCruise(d) : tripSpeedV;
  const lightY = len(tripPos(t)) / TLY, voyager = d / 17 / 3.15576e7;
  const active = trip && trip.t === t;
  const members = t.cosmic ? '' : t.home ? '' : `<p class="trip-mem">${(t.solo || []).map((id) => `<b>${CATALOG.find((c) => c.id === id)?.name || ''}</b>`).join('<br>')}${t.stars.map((k) => { const s = CATALOG.find((c) => c.key === k && (c.cat === 'star' || c.cat === 'near' || c.cat === 'exotic' || c.cat === 'bh')); const pl = planetsOf(k); return s ? `<b>${s.name}</b>${s.cat === 'near' ? ` <span class="dim">${s.kind}${s.spect ? ' ' + s.spect : ''}</span>` : ''}${pl.length ? ': ' + pl.map((p) => p.name.replace(s.name.split(' (')[0] + ' ', '')).join(', ') : ''}` : ''; }).join('<br>')}</p>`;
  el.innerHTML = `<h4>${t.name}</h4><p class="hint">${t.note || ''}</p>${members}
    <table class="trip-facts">
      <tr><td>Odległość od Ciebie</td><td>${t.home && d < 200 * AU ? 'jesteś na miejscu' : fmtDist(d)}</td></tr>
      ${t.home || t.id === 'c:obs' ? '' : `<tr><td>Światło od Słońca leci</td><td>${fmtYears(lightY)}</td></tr><tr><td>Voyager 1 (17 km/s) leciałby</td><td>${fmtYears(voyager)}</td></tr>`}
      <tr><td>Przy prędkości ${fmtFlySpeed(v)}</td><td>${fmtEtaD(Math.max(0, d - tripStop(t)) / v + 2.5)}</td></tr>
    </table>
    <div class="trip-act">${active ? '<button id="tripStop" class="danger">Przerwij lot</button>' : `<button id="tripLock" class="ghost" title="Obróć kamerę w stronę celu i pokaż celownik">Namierz</button><button id="tripGo" class="primary">Leć</button>`}</div>`;
  el.querySelector('#tripGo')?.addEventListener('click', () => startTrip(t.id));
  el.querySelector('#tripLock')?.addEventListener('click', () => lockOn(t.id));
  el.querySelector('#tripStop')?.addEventListener('click', () => endTrip('Lot przerwany'));
}
function fmtEtaD(s) { return s < 60 ? Math.round(s) + ' s' : s < 3600 ? Math.round(s / 60) + ' min' : s < 172800 ? (s / 3600).toFixed(1).replace('.', ',') + ' godz.' : s < 6.3e7 ? Math.round(s / 86400) + ' dni' : fmtYears(s / 3.15576e7); }
function tripSelect(id) {
  const t = tripFind(id); if (!t) return;
  tripSel = id;
  tripFilter = t.cosmic ? 'cosmic' : t.near16 ? 'near16' : tripFilter === 'cosmic' ? 'stars' : tripFilter;
  document.querySelectorAll('#tripFilter button').forEach((b) => b.classList.toggle('active', b.dataset.f === tripFilter));
  renderTripList(); renderTripDetail();
  $('tripList').querySelector('.active')?.scrollIntoView({ block: 'nearest' });
}
$('tripList').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) tripSelect(b.dataset.id); });
$('tripList').addEventListener('dblclick', (e) => { const b = e.target.closest('[data-id]'); if (b) startTrip(b.dataset.id); });
$('tripSearch').addEventListener('input', renderTripList);
$('tripSearch').addEventListener('keydown', (e) => e.stopPropagation());
$('tripFilter').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; tripFilter = b.dataset.f; document.querySelectorAll('#tripFilter button').forEach((x) => x.classList.toggle('active', x === b)); renderTripList(); });
const TRIP_PRESETS = [['auto', null], ['c', C_KMS], ['1000 c', 1000 * C_KMS], ['1 rok św./s', LY_KM], ['100 lat św./s', 100 * LY_KM], ['1 mln lat św./s', 1e6 * LY_KM], ['1 mld lat św./s', 1e9 * LY_KM]];
$('tripPresets').innerHTML = TRIP_PRESETS.map(([n], i) => `<button data-i="${i}">${n}</button>`).join('');
function setTripSpeed(v) {
  tripAutoSpeed = v == null; if (v != null) tripSpeedV = Math.min(1e26, Math.max(1, v));
  if (free && trip) setFreeSpeed(tripAutoSpeed ? autoCruise(tripDistFrom(trip.t)) : tripSpeedV);
  syncTripSpeed(); renderTripDetail();
}
function syncTripSpeed() {
  const v = trip && free?.fixed ? free.fixed : tripAutoSpeed ? null : tripSpeedV;
  if (document.activeElement !== $('tripSpeed')) $('tripSpeed').value = Math.log10(v || autoCruise(tripDistFrom(tripFind(tripSel) || HOME)));
  $('tripSpeedVal').textContent = v ? fmtFlySpeed(v) : 'automatyczna: lot trwa kilkanaście sekund';
  $('tripPresets').querySelectorAll('button').forEach((b) => { const pv = TRIP_PRESETS[+b.dataset.i][1]; b.classList.toggle('on', pv == null ? tripAutoSpeed && !trip : pv === v); });
}
$('tripSpeed').addEventListener('input', (e) => setTripSpeed(10 ** +e.target.value));
$('tripPresets').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setTripSpeed(TRIP_PRESETS[+b.dataset.i][1]); });
$('scaleBtns').innerHTML = SCALES.map(([n], i) => `<button data-i="${i}">${n}</button>`).join('');
$('scaleBtns').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) zoomToScale(+b.dataset.i); });
setInterval(() => { if (activeTab === 'trip') { updateTripDistances(); syncTripSpeed(); if (trip || frame % 2 === 0) renderTripDetailLight(); } }, 500);
function renderTripDetailLight() { // refresh the numbers without rebuilding the buttons under the pointer
  const t = tripFind(tripSel); if (!t) return;
  const rows = $('tripDetail').querySelectorAll('.trip-facts td:last-child'); if (!rows.length) return;
  const d = tripDistFrom(t); rows[0].textContent = t.home && d < 200 * AU ? 'jesteś na miejscu' : fmtDist(d);
  const v = trip && trip.t === t && free?.fixed ? free.fixed : tripAutoSpeed ? autoCruise(d) : tripSpeedV;
  const last = rows[rows.length - 1]; last.textContent = fmtEtaD(Math.max(0, d - tripStop(t)) / v + (trip ? 1 : 2.5));
  last.previousElementSibling.textContent = 'Przy prędkości ' + fmtFlySpeed(v);
  if (!!(trip && trip.t === t) !== !!$('tripStop')) renderTripDetail();
}
// free flight: materialize a nearby system you fly into on your own
function autoMaterialize() {
  if (!free || frame % 30) return;
  for (const s of SYSTEMS) if (!sysBodies(s).length && len(sub(s.pos, camAbsKm)) < 0.35 * TLY) { materialize(s); toast(`Wlatujesz do układu: ${s.name}`); }
}

// ---------------------------------------------------------------- animations: swallowing, spaghettification, collapse
const fxList = [];
let ringTex = null;
function ringTexture() {
  if (ringTex) return ringTex;
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d'), r = g.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S / 2);
  r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(0.75, 'rgba(255,255,255,0.9)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, S, S);
  ringTex = new THREE.CanvasTexture(cv); return ringTex;
}
function addRing(pos, size, color, dur = 3) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTexture(), color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  scene.add(s); fxList.push({ type: 'ring', s, pos, size, t: 0, dur });
}
function stealVisual(b) { const v = b.vis; if (!v) return null; b.vis = null; return v; }
function fadeable(v) { v.group.traverse((o) => { if (o.material && !o.material.userData.fx) { const m0 = o.material; o.material = m0.clone(); o.material.onBeforeCompile = m0.onBeforeCompile; o.material.customProgramCacheKey = m0.customProgramCacheKey; o.material.transparent = true; o.material.userData.fx = true; } }); }
// small body spirals into a black hole / plunges into a star, stretched along the fall line
function consumeFx(small, big, info) {
  const v = stealVisual(small); if (!v) return;
  fadeable(v);
  const rel = sub(info.smallPos, info.bigPos), r = info.r2;
  const dur = big.blackHole ? 2.4 : 1.6;
  fxList.push({ type: 'consume', v, big, rel, r, t: 0, dur, bh: big.blackHole, color: small.color });
  const now = performance.now();
  if (big.blackHole && !(big._ringT > now - 1500)) { big._ringT = now; addRing(info.bigPos, Math.max(r * 6, sim.rad[big.index] * 30), new THREE.Color(1.6, 0.9, 0.45), 2.2); }
}
// a planet-scale impactor does not vanish: it plunges into the target, flattens, melts and fades
function impactFx(small, big, info) {
  const v = stealVisual(small); if (!v) return;
  fadeable(v);
  const dur = Math.max(0.6, Math.min(2.2, 2 * info.r2 / Math.max(info.vrel, 0.1) / Math.max(1, Math.abs(warp))));
  fxList.push({ type: 'impact', v, big, rel: sub(info.smallPos, info.bigPos), r: info.r2, t: 0, dur });
}
// tidal disruption: the original body is stretched toward the attractor while its fragments fly apart
function stretchFx(b, p) {
  const v = stealVisual(b); if (!v) return;
  fadeable(v);
  fxList.push({ type: 'stretch', v, big: p, rel: sub(sim.pos(b.index), sim.pos(p.index)), r: sim.rad[b.index], t: 0, dur: p.blackHole ? 2.6 : 1.8 });
}
// star collapses: core shrinks, flares, then a shock shell expands
function collapseFx(b) {
  if (!b || !b.vis || b.blackHole) return;
  const v = stealVisual(b);
  fadeable(v);
  const R = sim.rad[b.index];
  fxList.push({ type: 'collapse', v, body: b, R, t: 0, dur: 2.6, boomed: false });
}
const _X = new THREE.Vector3(1, 0, 0);
function updateFx(dt) {
  for (let i = fxList.length - 1; i >= 0; i--) {
    const f = fxList[i]; f.t += dt;
    const k = Math.min(1, f.t / f.dur);
    if (f.type === 'ring') {
      toThree(sub(f.pos, origin), f.s.position);
      const sc = f.size * (0.2 + 2.8 * Math.sqrt(k)); f.s.scale.set(sc, sc, 1);
      f.s.material.opacity = Math.pow(1 - k, 1.3);
    } else if (f.type === 'consume' || f.type === 'stretch') {
      const alive = sim.bodies.includes(f.big);
      const c = alive ? sim.pos(f.big.index) : add(origin, [0, 0, 0]);
      const e = f.type === 'consume' ? k * k : 0;
      const relNow = scale(f.rel, 1 - e * 0.98);
      toThree(sub(add(c, relNow), origin), f.v.group.position);
      const dir = toThree(scale(f.rel, -1), new THREE.Vector3()).normalize();
      f.v.group.quaternion.setFromUnitVectors(_X, dir);
      const st = f.type === 'stretch' ? 1 + (f.big.blackHole ? 14 : 6) * k * k + 3 * k : 1 + (f.bh ? 14 : 2) * e;
      const sq = f.type === 'stretch' ? 1 / Math.sqrt(1 + (f.big.blackHole ? 14 : 6) * k * k + 3 * k) : Math.pow(1 - e, 1.2) + 0.02;
      f.v.group.scale.set(st, sq, sq);
      f.v.mesh.scale.setScalar(f.r);
      f.v.group.traverse((o) => { if (o.material && o.material.userData.fx) o.material.opacity = Math.pow(1 - k, f.type === 'stretch' ? 1.5 : 0.6); });
      // a stream of glowing matter falls in and spirals around the hole
      if (f.type === 'consume' && alive && debris.n < debris.max - 50) {
        const gm = sim.gm[f.big.index], here = add(c, relNow), d = len(relNow) || 1;
        const t1 = norm(cross(relNow, [0, 0, 1])), vt = Math.sqrt(gm / d) * 0.85;
        for (let q = 0; q < 14; q++) {
          const p = add(here, scale(randomUnit(), f.r * 0.6));
          debris.add(p, add(sim.vel(f.big.index), add(scale(t1, vt * rnd(0.7, 1.1)), scale(norm(relNow), -vt * 0.25))), f.bh ? 1.4 : 1.0);
        }
      }
    } else if (f.type === 'impact') {
      const alive = sim.bodies.includes(f.big);
      const c = alive ? sim.pos(f.big.index) : origin;
      const e = k;
      toThree(sub(add(c, scale(f.rel, 1 - 0.55 * e)), origin), f.v.group.position);
      const dir = toThree(scale(f.rel, -1), new THREE.Vector3()).normalize();
      f.v.group.quaternion.setFromUnitVectors(_X, dir);
      f.v.group.scale.set(1 - 0.65 * e, 1 + 0.45 * e, 1 + 0.45 * e); // pancakes against the target
      f.v.mesh.scale.setScalar(f.r);
      if (f.v.u) { f.v.u.uHeat.value.set(Math.min(2, 0.4 + 2.2 * e), 0, 0); f.v.u.uHeatD.value.set(0, 1, 0, -2); f.v.u.uHeatP.value.copy(f.v.group.position); }
      f.v.group.traverse((o) => { if (o.material && o.material.userData.fx) o.material.opacity = Math.pow(1 - e, 1.4); });
    } else if (f.type === 'collapse') {
      const alive = sim.bodies.includes(f.body);
      if (alive) toThree(sub(sim.pos(f.body.index), origin), f.v.group.position);
      const shrink = k < 0.7 ? 1 - 0.25 * (k / 0.7) : Math.max(0.001, 0.75 * (1 - (k - 0.7) / 0.3) ** 3);
      f.v.mesh.scale.setScalar(f.R * shrink);
      if (f.v.glow) { const g = f.R * 5 * (k < 0.7 ? 1 + k : 1.7 * shrink / 0.75 + 0.2); f.v.glow.scale.set(g, g, 1); }
      f.v.group.traverse((o) => { if (o.material && o.material.userData.fx && o.material.uniforms === undefined) o.material.opacity = 1 - Math.max(0, (k - 0.85) / 0.15); });
      if (f.v.light) f.v.light.intensity *= 0.97;
      if (!f.boomed && k > 0.92 && alive) {
        f.boomed = true;
        const p = sim.pos(f.body.index);
        addFlash(p, f.R * 20, new THREE.Color(6, 5, 4));
        addRing(p, f.R * 25, new THREE.Color(1.6, 2.2, 3.2), 4);
        for (let q = 0; q < 3000; q++) { const d = randomUnit(); debris.add(add(p, scale(d, f.R * rnd(0.9, 1.2))), add(sim.vel(f.body.index), scale(d, rnd(800, 3000))), 1.5); }
      }
    }
    if (k >= 1) {
      if (f.s) { scene.remove(f.s); f.s.material.dispose(); }
      if (f.v) { scene.remove(f.v.group); disposeVisual(f.v); }
      fxList.splice(i, 1);
    }
  }
}
function addFxVisual(v) { scene.add(v.group); }

// ================================================================ selection, inspector window, dragging objects
const ORIGINAL_IDS = new Set(BODIES.map((d) => d.id));
const isPlaced = (b) => !ORIGINAL_IDS.has(b.id) && !/^(probe_|sb_)/.test(b.id);
const selection = new Set();
let inspTarget = null, inspOpen = false, inspHover = false, inspPinned = null, objDrag = null;
const alive = (b) => b && sim.bodies.includes(b);
const canDrag = (b) => b !== focus && (isPlaced(b) || selection.has(b));
const kindOf2 = (b) => b.blackHole ? 'bh' : b.star ? 'star' : 'rock';
const typeName = (b) => b.blackHole ? 'Czarna dziura' : b.star ? (b.def?.brownDwarf ? 'Brązowy karzeł' : b.def?.whiteDwarf ? 'Biały karzeł' : 'Gwiazda') : (TYPES[b.def.type] || 'Obiekt');
const selList = () => [...selection].filter(alive);

function clickSelect(b, additive) {
  if (!b) { if (!additive) clearSelection(); return; }
  if (additive) { if (selection.has(b)) selection.delete(b); else selection.add(b); }
  else { selection.clear(); selection.add(b); }
  if (selection.size) openInspector(); else closeInspector();
}
function clearSelection() { selection.clear(); closeInspector(); }
function selectPlaced() {
  const placed = sim.bodies.filter(isPlaced);
  if (!placed.length) { toast('Nie ma jeszcze postawionych obiektów'); return; }
  selection.clear(); placed.forEach((b) => selection.add(b));
  openInspector();
  toast(`Zaznaczono postawione obiekty: ${placed.length}. Przeciągnij, aby przesunąć, Del usuwa.`);
}
function deleteBodies(list) {
  list = list.filter(alive);
  if (!list.length || list.length >= sim.bodies.length) return;
  pushUndo(list.length > 1 ? `usunięcie ${list.length} obiektów` : 'usunięcie: ' + list[0].name);
  for (const b of list) { detachVisual(b); sim.removeBody(b); selection.delete(b); }
  if (!alive(focus)) { focus = sim.bodies.find((x) => x.star) || sim.bodies[0]; transition = null; }
  afterStructureChange(); closeInspector();
  toast(list.length > 1 ? `Usunięto obiekty: ${list.length}` : `Usunięto: ${list[0].name}`);
}
function editMany(label, list, fn) {
  list = list.filter(alive); if (!list.length) return;
  pushUndo(label); list.forEach(untrack); sim.snapshot();
  for (const b of list) fn(b);
  sim.refresh();
  for (const b of list) rebuildVisual(b);
  afterStructureChange(); refreshInspector(true);
}
function velOp(a) {
  return (b) => {
    const p = alive(b.primary) ? b.primary : null;
    const pv = p ? p.vel : [0, 0, 0], rv = sub(b.vel, pv);
    let nv = rv;
    if (a === 'stop') nv = [0, 0, 0];
    else if (a === 'rev') nv = scale(rv, -1);
    else if (a === 'circ' && p) {
      const r = sub(b.pos, p.pos); let h = cross(r, rv);
      if (len(h) < 1e-9) h = [0, 0, 1];
      nv = scale(norm(cross(norm(h), r)), Math.sqrt((p.GM + b.GM) / len(r)));
    }
    b.vel = add(pv, nv);
  };
}
// remap after undo/redo (bodies are recreated)
{ const orig = restore; restore = function (...a) {
  const ids = new Set([...selection].map((b) => b.id)); orig(...a);
  selection.clear(); for (const b of sim.bodies) if (ids.has(b.id)) selection.add(b);
  if (selection.size) openInspector(); else closeInspector();
}; }

// ---- the floating window
const insp = document.createElement('div');
insp.id = 'insp'; insp.className = 'panel';
document.body.appendChild(insp);
insp.addEventListener('pointerenter', () => { inspHover = true; });
insp.addEventListener('pointerleave', () => { inspHover = false; });
insp.addEventListener('pointerdown', (e) => e.stopPropagation());

function openInspector() {
  const list = selList();
  if (!list.length) { closeInspector(); return; }
  inspTarget = list.length === 1 ? list[0] : null;
  inspOpen = true; inspPinned = null;
  buildInspector(list);
  insp.classList.add('show');
  placeInspector(true);
}
function closeInspector() { inspOpen = false; inspTarget = null; insp.classList.remove('show'); document.querySelector('#colorPop.show') && document.querySelector('#colorPop .cp-ok')?.click(); }

function sliderRow(label, key, lo, hi) {
  return `<div class="ins-f"><div class="ins-l"><span>${label}</span><em data-v="${key}"></em></div>
    <div class="live abs"><input type="range" data-live="${key}" min="${lo}" max="${hi}" step="0.001" value="${(lo + hi) / 2}"><b></b></div></div>`;
}
function buildInspector(list) {
  const one = list.length === 1 ? list[0] : null;
  const head = one
    ? `<span class="orb ${kindOf2(one)}" style="--c:${one.color}"></span><div class="ins-t"><div class="kicker">${typeName(one)}${isPlaced(one) ? ' · postawiony' : ''}</div><input class="ins-name" spellcheck="false"></div>`
    : `<span class="orb multi"></span><div class="ins-t"><div class="kicker">Zaznaczenie</div><div class="ins-count">${list.length} obiekty</div></div>`;
  insp.innerHTML = `
    <div class="ins-head" title="Przeciągnij, aby przypiąć okno w innym miejscu">${head}
      ${one ? `<button class="icon-btn" data-a="focus" title="Skup kamerę (dwuklik)">${icon('target')}</button>` : ''}
      <button class="icon-btn" data-a="close" title="Zamknij (Esc)">${icon('close')}</button></div>
    ${one ? '<div class="ins-stats"></div>' : ''}
    ${sliderRow('Masa', 'mass', 10, 33)}
    ${one && !one.blackHole ? sliderRow('Promień', 'rad', -2, 7) : ''}
    ${sliderRow('Prędkość', 'vel', -2, 3.5)}
    <div class="chips"><button data-a="stop">Zatrzymaj</button><button data-a="rev">Odwróć</button><button data-a="circ">Orbita kołowa</button></div>
    ${one ? '<div class="ins-f"><div class="ins-l"><span>Kolor linii</span></div><div class="ins-color"></div></div>' : ''}
    <div class="ins-acts">
      ${one ? `<button class="icon-btn" data-a="dup" title="Duplikuj (Ctrl+D)">${icon('copy')}</button>` : ''}
      ${one && !one.star ? `<button class="icon-btn" data-a="star" title="Zapal jako gwiazdę">${icon('star')}</button>` : ''}
      ${!one || !one.blackHole ? `<button class="icon-btn" data-a="bh" title="Zapadnij w czarną dziurę">${icon('hole')}</button>` : ''}
      ${one ? `<button class="icon-btn" data-a="more" title="Wszystkie właściwości: orbita, obrót, skład, temperatura, atmosfera">${icon('edit')}</button>` : ''}
      <span class="ins-hint">${one && canDrag(one) ? 'Przeciągnij obiekt, aby go przesunąć' : one && one === focus ? 'Obiekt w centrum kamery' : 'Przeciągnij, aby przesunąć'}</span>
      <button class="icon-btn danger" data-a="del" title="Usuń (Del)">${icon('trash')}</button>
    </div>`;
  const targets = () => selList();
  liveSlider(insp.querySelector('[data-live=mass]'), list.length > 1 ? 'zmiana masy obiektów' : 'zmiana masy', LIVE_MASS, targets, ABS_MASS);
  if (insp.querySelector('[data-live=rad]')) liveSlider(insp.querySelector('[data-live=rad]'), 'zmiana promienia', LIVE_RAD, targets, ABS_RAD);
  liveSlider(insp.querySelector('[data-live=vel]'), 'zmiana prędkości', LIVE_VEL, targets, ABS_VEL);
  if (one) {
    const nm = insp.querySelector('.ins-name'); nm.value = one.name;
    nm.onchange = () => { const v = nm.value.trim(); if (v) { pushUndo('zmiana nazwy'); one.name = v; one.label.querySelector('span').textContent = v; buildList(); buildInfo(); } };
    nm.onkeydown = (e) => { if (e.key === 'Enter') nm.blur(); e.stopPropagation(); };
    colorButton(insp.querySelector('.ins-color'), styleOf(one).orbitColor, (c) => { const st = styleOf(one); st.orbitColor = c || undefined; st.trailColor = undefined; if (one === focus) buildStyleUI(); }, { allowAuto: true, autoValue: one.color });
  }
  insp.querySelectorAll('[data-a]').forEach((btn) => { btn.onclick = () => {
    const a = btn.dataset.a, L = selList();
    if (a === 'close') clearSelection();
    else if (a === 'focus') setFocus(one);
    else if (a === 'more') { setFocus(one); selectTab('obj'); clearSelection(); }
    else if (a === 'stop' || a === 'rev' || a === 'circ') editMany({ stop: 'zatrzymanie', rev: 'odwrócenie ruchu', circ: 'orbita kołowa' }[a], L, velOp(a));
    else if (a === 'del') deleteBodies(L);
    else if (a === 'dup') { const f = focus; focus = one; duplicateFocus(); const nb = focus; focus = alive(f) ? f : nb; buildInfo(); selection.clear(); selection.add(nb); openInspector(); }
    else if (a === 'star') { editMany('zapalenie gwiazdy', L, makeStar); openInspector(); }
    else if (a === 'bh') { L.forEach((b) => collapseFx(b)); editMany('zmiana w czarną dziurę', L, makeBH); openInspector(); }
  }; });
  // drag the header to park the window
  const hd = insp.querySelector('.ins-head');
  hd.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button,input')) return;
    hd.setPointerCapture(e.pointerId);
    const r = insp.getBoundingClientRect(), z = parseFloat(document.body.style.zoom) || 1, ox = e.clientX - r.left, oy = e.clientY - r.top;
    hd.onpointermove = (ev) => { inspPinned = { x: (ev.clientX - ox) / z, y: (ev.clientY - oy) / z }; placeInspector(true); };
    hd.onpointerup = () => { hd.onpointermove = hd.onpointerup = null; };
  });
  refreshInspector(true);
}
function refreshInspector(force) {
  if (!inspOpen) return;
  if (!force && frame % 6) return;
  const list = selList();
  if (!list.length) { closeInspector(); return; }
  const one = inspTarget;
  const set = (k, v) => { const el = insp.querySelector(`[data-v=${k}]`); if (el) el.textContent = v; };
  const tot = list.reduce((s, b) => s + sim.gm[b.index], 0);
  set('mass', fmtNum(tot / G) + ' kg' + (list.length > 1 ? ' łącznie' : ''));
  { // slider positions follow the value (first selected body)
    const b0 = one || list[0], i0 = b0.index, p0 = alive(b0.primary) ? b0.primary : null, act = document.activeElement;
    const pos = (k, v) => { const e = insp.querySelector(`[data-live=${k}]`); if (e && e !== act && isFinite(v)) e.value = v; };
    pos('mass', Math.log10(sim.gm[i0] / G)); pos('rad', Math.log10(sim.rad[i0]));
    pos('vel', Math.log10(Math.max(len(p0 ? sub(sim.vel(i0), sim.vel(p0.index)) : sim.vel(i0)), 0.01)));
  }
  if (one) {
    const i = one.index, p = alive(one.primary) ? one.primary : null;
    set('rad', fmtDist(sim.rad[i]));
    const v = p ? len(sub(sim.vel(i), sim.vel(p.index))) : len(sim.vel(i));
    set('vel', fmtSpeed(v) + (p ? ` wzgl. ${p.name}` : ''));
    const st = insp.querySelector('.ins-stats');
    const R = sim.rad[i], M = sim.gm[i] / G;
    const rows = [['Masa', (M / 5.9722e24 >= 0.01 && M / 5.9722e24 < 1e5) ? fmtNum(M / 5.9722e24) + ' M⊕' : fmtNum(M / 1.98847e30) + ' M☉'],
      ['Grawitacja', fmtNum(sim.gm[i] / (R * R) * 1000) + ' m/s²']];
    if (p) rows.push(['Odległość od ' + p.name, fmtDist(len(sub(sim.pos(i), sim.pos(p.index))))]);
    st.innerHTML = rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  } else {
    set('vel', 'każdy względem swojego ciała');
  }
}
function placeInspector(force) {
  if (!inspOpen) return;
  const z = parseFloat(document.body.style.zoom) || 1;
  const W = window.innerWidth / z, H = window.innerHeight / z, w = insp.offsetWidth, h = insp.offsetHeight;
  let x, y;
  if (inspPinned) ({ x, y } = inspPinned);
  else {
    if (inspHover && !force) return;
    const list = selList(); if (!list.length) return;
    const b = inspTarget || list[0];
    const s = screenOf(b.index, {});
    if (s.z > 1) return;
    x = s.x / z + Math.max(b.screenR || 0, 6) / z + 28; y = s.y / z - 40;
    if (x + w > W - 350) x = s.x / z - (b.screenR || 6) / z - 28 - w; // keep clear of the right panel
  }
  x = Math.max(240, Math.min(W - w - 8, x)); y = Math.max(46, Math.min(H - h - 120, y));
  insp.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px)`;
}

// selection rings + window follow, every frame
const ringPool = [];
function updateSelectionUI() {
  for (const b of [...selection]) if (!alive(b)) selection.delete(b);
  if (inspOpen && !selection.size) closeInspector();
  let k = 0;
  const z = parseFloat(document.body.style.zoom) || 1;
  for (const b of selection) {
    const s = screenOf(b.index, {});
    if (s.z > 1 || !b.vis) continue;
    let r = ringPool[k];
    if (!r) { r = document.createElement('div'); r.className = 'selring'; $('labels').appendChild(r); ringPool.push(r); }
    const d = Math.max((b.screenR || 0) * 2 + 12, 20);
    r.style.display = ''; r.style.width = r.style.height = d + 'px';
    r.style.transform = `translate(${(s.x - d / 2).toFixed(1)}px, ${(s.y - d / 2).toFixed(1)}px)`;
    r.classList.toggle('drag', !!objDrag);
    k++;
  }
  for (; k < ringPool.length; k++) ringPool[k].style.display = 'none';
  for (const b of sim.bodies) if (b.label) b.label.classList.toggle('sel', selection.has(b));
  placeInspector(false);
  refreshInspector(false);
  canvas.style.cursor = objDrag ? 'grabbing' : '';
}

// ---- dragging bodies with the mouse
function simRay(x, y) {
  camera.updateMatrixWorld();
  const p = new THREE.Vector3((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1, 0.5).unproject(camera);
  const d = p.sub(camera.position).normalize(), o = camera.position;
  return { o: add(origin, [o.x, -o.z, o.y]), d: [d.x, -d.z, d.y] };
}
function camDirSim() { const v = new THREE.Vector3(); camera.getWorldDirection(v); return [v.x, -v.z, v.y]; }
function planeHit(ray, P, n) {
  const den = dot(ray.d, n); if (Math.abs(den) < 1e-9) return null;
  const t = dot(sub(P, ray.o), n) / den;
  return t > 0 ? add(ray.o, scale(ray.d, t)) : null;
}
function startObjDrag(b, x, y) {
  if (!alive(b) || b === focus) return;
  if (!selection.has(b)) { selection.clear(); selection.add(b); }
  const list = selList().filter((x) => x !== focus && !x.hidden);
  const P = sim.pos(b.index), hit = planeHit(simRay(x, y), P, camDirSim());
  if (!hit) return;
  pushUndo(list.length > 1 ? `przesunięcie ${list.length} obiektów` : 'przesunięcie: ' + b.name);
  list.forEach(untrack);
  const fp = sim.pos(focus.index), fv = sim.vel(focus.index);
  objDrag = { main: b, grab: sub(P, hit), target: sub(P, fp),
    items: list.map((o) => ({ b: o, d: sub(sim.pos(o.index), P), rv: sub(sim.vel(o.index), fv), p0: sim.pos(o.index), v0: sim.vel(o.index) })) };
  openInspector();
}
function moveObjDrag(x, y) {
  if (!objDrag) return;
  const fp = sim.pos(focus.index), cur = add(fp, objDrag.target);
  const hit = planeHit(simRay(x, y), cur, camDirSim());
  if (!hit) return;
  objDrag.target = sub(add(hit, objDrag.grab), fp);
}
function applyObjDrag() {
  if (!objDrag) return;
  if (!alive(focus)) { objDrag = null; return; }
  const fp = sim.pos(focus.index), fv = sim.vel(focus.index), P = add(fp, objDrag.target);
  for (const it of objDrag.items) {
    if (!alive(it.b)) continue;
    const i = it.b.index, q = add(P, it.d);
    sim.px[i] = q[0]; sim.py[i] = q[1]; sim.pz[i] = q[2];
    sim.vx[i] = fv[0]; sim.vy[i] = fv[1]; sim.vz[i] = fv[2]; // ride along with the camera while held
    it.b.trailN = 0;
  }
}
function endObjDrag() {
  if (!objDrag) return;
  applyObjDrag();
  const fv = sim.vel(focus.index);
  for (const it of objDrag.items) {
    if (!alive(it.b)) continue;
    const i = it.b.index, v = add(fv, it.rv);
    sim.vx[i] = v[0]; sim.vy[i] = v[1]; sim.vz[i] = v[2]; it.b.trailN = 0;
  }
  const n = objDrag.items.length, nm = objDrag.main.name;
  objDrag = null;
  sim.snapshot(); afterStructureChange(); refreshInspector(true);
  toast(n > 1 ? `Przesunięto obiekty: ${n}` : `Przesunięto: ${nm}. „Orbita kołowa” w okienku ustawi go na stabilnej orbicie.`);
}
function cancelObjDrag() {
  if (!objDrag) return;
  for (const it of objDrag.items) if (alive(it.b)) { const i = it.b.index; [sim.px[i], sim.py[i], sim.pz[i]] = it.p0; [sim.vx[i], sim.vy[i], sim.vz[i]] = it.v0; }
  objDrag = null; undoStack.pop(); updateUndoButtons(); drag = null;
}


// ================================================================ real spacecraft on their (approximate) real trajectories
function probeBodies() {
  return PROBES.map((p) => makeBody({ id: 'probe_' + p.id, name: p.name, type: 'probe', GM: p.GM, radius: p.natural?.radius || p.size, color: p.color, model: p.model, probe: p.id, surface: p.kind === 'surface' ? p.host : undefined, groundColor: p.groundColor,
    ...(p.natural ? { natural: true, shape: p.natural.shape, procedural: { ...p.natural.surface, recipe: p.natural.surface }, mapSize: 4096, comet: p.natural.comet, spinH: p.spin / 3600, spinH2: p.natural.precessH } : {}) },
    [0, 0, 0], [0, 0, 0], { track: p.id }));
}
function probeState(p, t, refs) {
  const sunHelio = refs.earth && refs.sun ? sub(sim.pos(refs.earth.index), sim.pos(refs.sun.index)) : null;
  const r = probeRel(p, t, sunHelio);
  if (!r) return null;
  const ref = refs[r.ref];
  if (!ref) return null;
  return { pos: add(sim.pos(ref.index), r.pos), refVel: sim.vel(ref.index), rel: r.pos };
}
function updateProbes() {
  let refs = null;
  for (const b of sim.bodies) {
    if (!b.track) continue;
    refs ||= { sun: bodyById('sun') || sim.bodies.find((x) => x.star), earth: bodyById('earth'), jupiter: bodyById('jupiter') };
    if (b.track.startsWith('sb:')) {
      const sb = smallById(b.track.slice(3)), i = b.index, sun = refs.sun;
      if (!sb || !sun) continue;
      const p0 = smallPos(sb, simTime), p1 = smallPos(sb, simTime + 60000), sp = sim.pos(sun.index), sv = sim.vel(sun.index);
      [sim.px[i], sim.py[i], sim.pz[i]] = add(sp, p0); [sim.vx[i], sim.vy[i], sim.vz[i]] = add(sv, scale(sub(p1, p0), 1 / 60));
      b.hidden = false; continue;
    }
    const p = probeById(b.track); if (!p) continue;
    if (p.kind === 'surface') { placeOnSurface(b, p); continue; }
    const st = probeState(p, simTime, refs);
    const i = b.index;
    if (!st) { // not launched yet (or its reference body is gone): park it, hidden, at Earth
      b.hidden = true;
      const e = refs.earth || refs.sun || sim.bodies[0];
      const q = sim.pos(e.index), w = sim.vel(e.index);
      [sim.px[i], sim.py[i], sim.pz[i]] = q; [sim.vx[i], sim.vy[i], sim.vz[i]] = w;
      continue;
    }
    b.hidden = false;
    const st2 = probeRel(p, simTime + 60000, refs.earth && refs.sun ? sub(sim.pos(refs.earth.index), sim.pos(refs.sun.index)) : null);
    const v = st2 ? add(st.refVel, scale(sub(st2.pos, st.rel), 1 / 60)) : st.refVel;
    [sim.px[i], sim.py[i], sim.pz[i]] = st.pos; [sim.vx[i], sim.vy[i], sim.vz[i]] = v;
  }
  if (focus?.hidden && focus.track) { focus = bodyById('earth') || sim.bodies[0]; transition = null; buildInfo(); }
  updateProbePaths();
  updateRoverTracks();
}
// ---------------------------------------------------------------- craft on the surface of Mars
// The rendered globe is a displaced sphere mesh: each grid vertex is pushed out by the elevation map (times the
// relief exaggeration), so between vertices the ground is a flat triangle. A rover stands exactly on that
// triangle (where the ray from the centre meets it), tilted with its slope, so its wheels touch the ground you see.
function heightKmAt(v, u, w) { // the same bilinear sampling as the vertex shader (u east from -180°, w from the north pole)
  const c = v.heightTex && v.heightTex.userData.cpu, tr = v.terrain;
  if (!c || !tr) return 0;
  const fx = u * c.w - 0.5, fy = w * c.h - 0.5, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
  const at = (x, y) => c.data[Math.max(0, Math.min(c.h - 1, y)) * c.w + ((x % c.w) + c.w) % c.w];
  const a = at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx, b = at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx;
  return tr.lo + (a * (1 - ty) + b * ty) / 65535 * (tr.hi - tr.lo);
}
// surface point (km, mesh frame) and ground normal under latitude/longitude (degrees, east positive)
function surfaceLocal(host, latD, lonD) {
  const v = host.vis, R = host.rShow != null ? host.rShow : sim.rad[host.index];
  const la = latD * DEG_, lo = lonD * DEG_, d = [Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)];
  const prm = v?.mesh?.geometry?.parameters;
  if (!v || !prm || !prm.widthSegments) return { p: d.map((x) => x * R), n: d, h: 0 }; // without a height map the facets still sag below the sphere
  const Wn = prm.widthSegments, Hn = prm.heightSegments, rel = S.relief;
  let u = Math.atan2(d[2], -d[0]) / (2 * Math.PI); if (u < 0) u += 1;
  const w = Math.acos(Math.max(-1, Math.min(1, d[1]))) / Math.PI;
  const fx = u * Wn, fy = Math.min(Hn - 1e-6, w * Hn), ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
  const vert = (i, j) => { const uu = i / Wn, ww = j / Hn, ph = uu * 2 * Math.PI, th = ww * Math.PI, r = R + heightKmAt(v, uu, ww) * rel; return [-Math.cos(ph) * Math.sin(th) * r, Math.cos(th) * r, Math.sin(ph) * Math.sin(th) * r]; };
  const A = vert(ix + 1, iy), B = vert(ix, iy), C = vert(ix, iy + 1), Dd = vert(ix + 1, iy + 1);
  const [p0, p1, p2] = tx >= ty ? [A, B, Dd] : [B, C, Dd];
  let n = cross(sub(p1, p0), sub(p2, p0)); const ln = len(n);
  if (!(ln > 0)) return { p: d.map((x) => x * R), n: d, h: 0 };
  n = scale(n, 1 / ln); if (dot(n, d) < 0) n = scale(n, -1);
  const t = dot(n, p0) / dot(n, d);
  return { p: scale(d, t), n, h: t - R };
}
// mesh frame -> simulation frame of a rotating body at time t
function hostAxes(host, t) {
  if (host.spin && !host.lockRot) { const { P, PM } = spinOrient(host, t); return { X: PM, Y: P, Z: cross(PM, P) }; }
  const f = frames[host.def.id];
  if (host.def.W0 === undefined || !f) return { X: [1, 0, 0], Y: [0, 0, 1], Z: [0, -1, 0] };
  const { P, PM } = rotationAt(host.def, f, daysSinceJ2000(t));
  return { X: PM, Y: P, Z: cross(PM, P) };
}
function mapAxes(A, q) { return add(add(scale(A.X, q[0]), scale(A.Y, q[1])), scale(A.Z, q[2])); }
function placeOnSurface(b, p) {
  const host = bodyById(p.kind === 'surface' ? p.host : ''), i = b.index;
  const r = host ? probeRel(p, simTime) : null, at = r?.surface;
  if (!host || !at) {
    b.hidden = true; const e = host || bodyById('earth') || sim.bodies[0];
    [sim.px[i], sim.py[i], sim.pz[i]] = sim.pos(e.index); [sim.vx[i], sim.vy[i], sim.vz[i]] = sim.vel(e.index); b.surf = null; return;
  }
  b.hidden = false;
  const TT = terrainOf(host); // close to the planet the craft stand on the detailed terrain instead of the globe mesh
  const gp = b.vis?.mesh?.userData?.ground; if (gp) gp.visible = !TT;
  const L = TT ? terrainSurfaceLocal(TT, at.lat, at.lon) : surfaceLocal(host, at.lat, at.lon), A = hostAxes(host, simTime), A2 = hostAxes(host, simTime + 60000);
  const rel = mapAxes(A, L.p), rel2 = mapAxes(A2, L.p);
  [sim.px[i], sim.py[i], sim.pz[i]] = add(sim.pos(host.index), rel);
  [sim.vx[i], sim.vy[i], sim.vz[i]] = add(sim.vel(host.index), scale(sub(rel2, rel), 1 / 60));
  // local frame: up = the ground normal, north toward the pole, heading clockwise from north
  const up = norm(mapAxes(A, L.n)), pole = A.Y;
  let north = sub(pole, scale(up, dot(pole, up))); north = len(north) > 1e-9 ? norm(north) : norm(cross(up, A.X));
  const east = cross(north, up), yaw = (at.yaw || 0) * DEG_;
  const fwd = add(scale(north, Math.cos(yaw)), scale(east, Math.sin(yaw))), right = cross(fwd, up);
  toThree(fwd, _sa); toThree(up, _sb); toThree(right, _sc);
  b.surfQ ||= new THREE.Quaternion();
  b.surfQ.setFromRotationMatrix(_sm.makeBasis(_sa, _sb, _sc));
  b.surf = { at, h: L.h, up };
}
// the traverse driven so far, drawn on the ground (live NASA data only), as a line attached to the host's globe
function updateRoverTracks() {
  for (const p of ROVERS) {
    const b = bodyById('probe_' + p.id), host = bodyById(p.host);
    let T = roverTracks.get(p.id);
    const want = !!(p.traverse && b && !b.hidden && host?.vis && S.probePaths && b.track);
    if (!want) { if (T) { T.line.visible = false; if (T.tl) T.tl.visible = false; } continue; }
    if (!T) {
      const n = p.traverse.length, geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      T = { line: new THREE.Line(geo, new THREE.LineBasicMaterial({ color: new THREE.Color(p.color), transparent: true, opacity: 0.9 })), key: '', n };
      T.line.frustumCulled = false; T.line.renderOrder = 3; roverTracks.set(p.id, T);
    }
    if (T.n !== p.traverse.length) { T.line.geometry.dispose(); T.n = p.traverse.length; T.line.geometry = new THREE.BufferGeometry(); T.line.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(T.n * 3), 3)); T.key = ''; }
    if (T.line.parent !== host.vis.mesh) { host.vis.mesh.add(T.line); T.key = ''; }
    const R = host.rShow != null ? host.rShow : sim.rad[host.index], prm = host.vis.mesh.geometry.parameters;
    const key = `${S.relief}|${R}|${prm?.widthSegments}|${!!host.vis.heightTex?.userData.cpu}`;
    if (key !== T.key) { // ground points lifted 0,6 m, in the mesh's units (1 = radius)
      const a = T.line.geometry.attributes.position.array;
      p.traverse.forEach((q, k) => { const L = surfaceLocal(host, q.lat, q.lon); const s2 = (len(L.p) + 0.0006) / len(L.p) / R; a[k * 3] = L.p[0] * s2; a[k * 3 + 1] = L.p[1] * s2; a[k * 3 + 2] = L.p[2] * s2; });
      T.line.geometry.attributes.position.needsUpdate = true; T.key = key;
    }
    const sol = solOf(p, simTime); let k = 0; while (k < p.traverse.length && p.traverse[k].sol <= sol) k++;
    T.line.geometry.setDrawRange(0, Math.max(0, k));
    const near = len(sub(camAbsKm, sim.pos(host.index))) < R * 1.6;
    T.line.visible = near && k > 1;
    // close to the ground the globe is replaced by the terrain: draw the same traverse on the terrain's real relief
    const TR = terrainOf(host);
    if (TR && T.line.visible) {
      if (!T.tl || T.tlFor !== TR || T.tlN !== p.traverse.length) buildTerrainTraverse(T, p, TR);
      if (T.tl.parent !== TR.group) TR.group.add(T.tl);
      let m = 0; while (m < T.tlSol.length && T.tlSol[m] <= sol) m++;
      T.tl.geometry.setDrawRange(0, m); T.tl.visible = m > 1;
    } else if (T.tl) T.tl.visible = false;
  }
}
// traverse points densified to ~4 m and set 0,25 m above the generated terrain (km, body-fixed, relative to a local origin for float precision)
function buildTerrainTraverse(T, p, TR) {
  if (T.tl) { T.tl.removeFromParent(); T.tl.geometry.dispose(); }
  const R = TR.R, pts = [], sols = [];
  const dirOfLL = (la, lo) => { const c = Math.cos(la * DEG_); return [c * Math.cos(lo * DEG_), Math.sin(la * DEG_), -c * Math.sin(lo * DEG_)]; };
  const tr = p.traverse;
  for (let k = 0; k < tr.length; k++) {
    const a = dirOfLL(tr[k].lat, tr[k].lon), b = k + 1 < tr.length ? dirOfLL(tr[k + 1].lat, tr[k + 1].lon) : a;
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * R * 1000, n = Math.max(1, Math.min(400, Math.ceil(seg / 4)));
    for (let i = 0; i < (k + 1 < tr.length ? n : 1); i++) {
      const t = i / n, d = norm([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
      const r = R + TR.heightAt(d[0], d[1], d[2], 0) + 0.00025;
      pts.push(d[0] * r, d[1] * r, d[2] * r); sols.push(tr[k].sol);
    }
  }
  const o = [pts[0], pts[1], pts[2]], a = new Float32Array(pts.length);
  for (let i = 0; i < pts.length; i += 3) { a[i] = pts[i] - o[0]; a[i + 1] = pts[i + 1] - o[1]; a[i + 2] = pts[i + 2] - o[2]; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(a, 3));
  T.tl = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: new THREE.Color(p.color), transparent: true, opacity: 0.85 }));
  T.tl.position.set(o[0], o[1], o[2]); T.tl.frustumCulled = false; T.tl.renderOrder = 3;
  T.tlFor = TR; T.tlN = tr.length; T.tlSol = sols;
}
// live positions: NASA MMGIS rover traverses, JPL Horizons for the Roadster (through the app's main process)
async function fetchLive() {
  const api = window.solar?.live; if (!api) return;
  for (const p of ROVERS) {
    if (!p.live) continue;
    for (const url of p.live) {
      try {
        const res = await api(url, { maxAgeMs: 30 * 60000, timeoutMs: 25000 });
        if (!res?.ok) continue;
        const pts = parseTraverse(res.text);
        const L0 = p.sites[0];
        if (!pts || !pts.length) continue;
        const ok = pts.filter((q) => Math.abs(q.lat - L0.lat) < 2.5 && Math.abs(q.lon - L0.lon) < 2.5 && q.sol >= -2 && q.sol < solOf(p, Date.now()) + 3);
        if (!ok.length) continue;
        if (ok.length === 1 && p.traverse && p.traverse.length > 1) { // a single "current" point: append to the full traverse
          if (ok[0].sol > p.traverse[p.traverse.length - 1].sol) p.traverse.push(ok[0]);
        } else if (!p.traverse || ok.length >= p.traverse.length) p.traverse = ok;
        p.liveInfo = { time: res.time, cached: !!res.cached, err: res.error || null };
      } catch (e) { console.warn('live', p.id, e); }
    }
  }
  const rd = probeById('roadster');
  if (rd?.horizons) {
    const d0 = new Date(), d1 = new Date(Date.now() + 86400000), f = (d) => d.toISOString().slice(0, 10);
    const q = { format: 'text', COMMAND: `'${rd.horizons}'`, OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'", EPHEM_TYPE: "'VECTORS'", CENTER: "'500@10'", START_TIME: `'${f(d0)}'`, STOP_TIME: `'${f(d1)}'`,
      STEP_SIZE: "'1 d'", REF_PLANE: "'ECLIPTIC'", REF_SYSTEM: "'J2000'", OUT_UNITS: "'KM-S'", VEC_TABLE: "'2'", CSV_FORMAT: "'YES'" };
    const url = 'https://ssd.jpl.nasa.gov/api/horizons.api?' + Object.entries(q).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
    try {
      const res = await api(url, { maxAgeMs: 6 * 3600000, timeoutMs: 25000 });
      const m = res?.ok && res.text.match(/\$\$SOE\s*([\s\S]*?)\$\$EOE/);
      if (m) {
        const f2 = m[1].trim().split('\n')[0].split(',').map((x) => x.trim());
        const jd = +f2[0], st = f2.slice(2, 8).map(Number);
        if (isFinite(jd) && st.every(isFinite) && len(st.slice(0, 3)) > 1e7) {
          setLiveState(rd, (jd - 2440587.5) * 86400000 - 69184, st.slice(0, 3), st.slice(3, 6));
          rd.liveInfo = { time: res.time, cached: !!res.cached, err: res.error || null };
          probePathT = -Infinity;
        }
      }
    } catch (e) { console.warn('live roadster', e); }
  }
  if (focus?.def?.probe) buildInfo();
}
setTimeout(fetchLive, 4000); setInterval(fetchLive, 30 * 60000);
// the colour of the ground around each lander, from the global map, so its close-up patch blends in
(() => {
  const img = new Image();
  img.onload = () => {
    const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
    const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    for (const p of ROVERS) {
      if (p.host !== 'mars') continue;
      const s0 = p.sites[p.sites.length - 1], x = Math.round((s0.lon + 180) / 360 * cv.width), y = Math.round((90 - s0.lat) / 180 * cv.height);
      const d = g.getImageData(Math.max(0, x - 2), Math.max(0, y - 2), 5, 5).data; let r = 0, gg = 0, bb = 0;
      for (let k = 0; k < d.length; k += 4) { r += d[k]; gg += d[k + 1]; bb += d[k + 2]; }
      const n = d.length / 4, c = new THREE.Color(`rgb(${Math.round(r / n)},${Math.round(gg / n)},${Math.round(bb / n)})`).multiplyScalar(1.6);
      p.groundColor = '#' + c.clone().multiplyScalar(1 / 1.6).getHexString();
      const b = bodyById('probe_' + p.id), gp = b?.vis?.mesh?.userData.ground;
      if (b) b.def.groundColor = p.groundColor;
      if (gp) { gp.children[0].material.color.copy(c); gp.children[0].material.emissive.copy(c).multiplyScalar(0.04); gp.children[1].material.color.copy(c).multiplyScalar(0.5); }
    }
  };
  img.src = 'textures/2k_mars.jpg';
})();
function untrack(b) {
  if (!b || !b.track) return;
  if (b.hidden) return;
  b.track = null; sim.ghost[b.index] = 0; sim._lN = -1;
  const L = probeLines.get(b.id); if (L) L.visible = false;
  toast(`${b.name} leci teraz według fizyki symulacji (nie trzyma się już prawdziwej trajektorii). Ctrl+Z przywraca.`);
}
function restoreProbe(pid) {
  const p = probeById(pid); if (!p || sim.bodies.some((b) => b.track === pid)) return;
  pushUndo('przywrócenie: ' + p.name);
  const old = bodyById('probe_' + pid);
  if (old) { detachVisual(old); sim.removeBody(old); }
  const nb = probeBodies().find((b) => b.track === pid);
  sim.addBody(nb); updateProbes(); attachVisual(nb); afterStructureChange();
  if (!nb.hidden) setFocus(nb);
  toast(`${p.name} wraca na swoją prawdziwą trajektorię`);
}
function fmtLight(km) {
  const s = km / 299792.458;
  if (s < 60) return s.toFixed(1).replace('.', ',') + ' s';
  if (s < 3600) return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
  if (s < 86400 * 2) return `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`;
  return (s / 86400).toFixed(2).replace('.', ',') + ' dnia';
}
function surfaceRows(b, p, short) {
  const rows = [['Status', p.status]];
  if (b.hidden || !b.surf) { rows.push(['Lądowanie', new Date(p.t0).toLocaleDateString('pl-PL') + ' (jeszcze nie wylądował)']); return rows; }
  const a = b.surf.at, f = (x, P, N) => `${Math.abs(x).toFixed(4).replace('.', ',')}° ${x >= 0 ? P : N}`;
  rows.push(['Pozycja', `${f(a.lat, 'N', 'S')}, ${f(a.lon, 'E', 'W')}`]);
  if (p.host === 'mars') rows.push(['Sol (dzień marsjański)', Math.floor(a.sol).toLocaleString('pl-PL')]);
  else { rows.push(['Na powierzchni', `od ${(a.sol / 365.25).toFixed(1).replace('.', ',')} lat${p.worked ? `, nadawał ${p.worked >= 1 ? Math.round(p.worked) + ' min' : 'kilka sekund'}` : ''}`]); rows.push(['Warunki', '465 °C, 92 bar, ok. 1–2% światła Słońca']); }
  if (isFinite(a.dist)) rows.push(['Przejechane', (a.dist / 1000).toFixed(2).replace('.', ',') + ' km']);
  if (isFinite(a.elev)) rows.push(['Wysokość (wzgl. areoidy)', Math.round(a.elev).toLocaleString('pl-PL') + ' m']);
  const li = p.liveInfo;
  rows.push(['Dane', a.live ? `<b class="ok">na żywo z NASA</b> (MMGIS, ostatni punkt: sol ${Math.floor(a.last.sol)}${li ? ', pobrane ' + new Date(li.time).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) + (li.cached && li.err ? ', bez sieci: zapis z dysku' : '') : ''})`
    : `<span class="dim">zapisane w programie${p.approx ? ': ' + p.approx : ''}${p.live ? '. Dane na żywo pobiorą się przy połączeniu z internetem' : ''}</span>`]);
  const earth = bodyById('earth');
  if (earth) { const d = len(sub(sim.pos(b.index), sim.pos(earth.index))); rows.push(['Od Ziemi', fmtDist(d)]); rows.push(['Sygnał do Ziemi', fmtLight(d)]); }
  if (!short) { rows.push(['Lądowanie', new Date(p.t0).toLocaleDateString('pl-PL')]); rows.push(['Masa', p.mass.toLocaleString('pl-PL') + ' kg']); rows.push(['Agencja', p.agency]); rows.push(['Uwagi', `<span class="dim">${p.note}</span>`]); }
  if (!b.track && !short) rows.push(['Tryb', '<b class="warn">swobodny lot (fizyka)</b>']);
  return rows;
}
function probeRows(b, short) {
  const i = b.index, p = probeById(b.def.probe);
  if (p?.kind === 'surface') return surfaceRows(b, p, short);
  const rows = [];
  if (p) rows.push(['Status', p.status]);
  if (b.hidden) { rows.push(['Start', p ? new Date(p.t0).toLocaleDateString('pl-PL') + ' (jeszcze nie wystartowała)' : '—']); return rows; }
  const sun = bodyById('sun'), earth = bodyById('earth');
  if (sun) { const d = len(sub(sim.pos(i), sim.pos(sun.index))); rows.push(['Od Słońca', fmtDist(d) + (d > 1e9 ? ` · ${(d / 1e9).toFixed(1).replace('.', ',')} mld km` : '')]); }
  if (earth && b.def.probe !== 'iss' && b.def.probe !== 'hubble') {
    const d = len(sub(sim.pos(i), sim.pos(earth.index)));
    rows.push(['Od Ziemi', fmtDist(d)]);
    rows.push(['Sygnał do Ziemi', fmtLight(d)]);
  }
  if (earth && (b.def.probe === 'iss' || b.def.probe === 'hubble')) rows.push(['Wysokość', fmtDist(len(sub(sim.pos(i), sim.pos(earth.index))) - 6371)]);
  if (p?.kind === 'kepler-elements') {
    const mars = bodyById('mars'); if (mars) rows.push(['Od Marsa', fmtDist(len(sub(sim.pos(i), sim.pos(mars.index))))]);
    rows.push(['Dane', p.live ? `<b class="ok">na żywo z JPL Horizons</b>${p.liveInfo ? ' (pobrane ' + new Date(p.liveInfo.time).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) + ')' : ''}` : '<span class="dim">elementy orbity z JPL zapisane w programie (dokładność ok. 1°). Dane na żywo pobiorą się przy połączeniu z internetem</span>']);
  }
  const pr = alive(b.primary) ? b.primary : sun;
  if (pr) rows.push([`Prędkość wzgl. ${pr.name}`, fmtSpeed(len(sub(sim.vel(i), sim.vel(pr.index))))]);
  if (p?.kind === 'hyperbolic' && !short) {
    rows.push(['Odkryta', new Date(p.found).toLocaleDateString('pl-PL') + ', ' + p.agency]);
    rows.push(['Peryhelium', new Date(p.hyp.tp).toLocaleDateString('pl-PL') + ` · ${p.el.q.toFixed(2).replace('.', ',')} AU od Słońca`]);
    rows.push(['Prędkość w nieskończoności', p.vinf.toFixed(1).replace('.', ',') + ' km/s (orbita hiperboliczna, e = ' + p.el.e.toFixed(2).replace('.', ',') + ')']);
    rows.push(['Uwagi', `<span class="dim">${p.note}</span>`]);
  } else if (p && !short) {
    rows.push(['Start', new Date(p.t0).toLocaleDateString('pl-PL')]);
    const yrs = (simTime - p.t0) / 31557600000;
    rows.push(['W kosmosie', yrs >= 1 ? `${yrs.toFixed(1).replace('.', ',')} lat` : `${Math.round(yrs * 365.25)} dni`]);
    rows.push(['Masa', p.mass.toLocaleString('pl-PL') + ' kg']);
    rows.push(['Agencja', p.agency]);
    rows.push(['Uwagi', `<span class="dim">${p.note}</span>`]);
  }
  if (!b.track && !short) rows.push(['Tryb', '<b class="warn">swobodny lot (fizyka)</b>']);
  return rows;
}
function updateProbePaths() {
  const rebuild = Math.abs(simTime - probePathT) > 5 * 86400000;
  if (rebuild) probePathT = simTime;
  const sun = bodyById('sun');
  for (const b of sim.bodies) {
    if (!b.def.probe) continue;
    const p = probeById(b.def.probe);
    let L = probeLines.get(b.id);
    if (!L && (p.legs || p.kind === 'kepler-elements' || p.kind === 'hyperbolic')) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(720 * 3), 3));
      L = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: new THREE.Color(p.color), transparent: true, opacity: 0.55, depthWrite: false }));
      L.frustumCulled = false; scene.add(L); probeLines.set(b.id, L); L.userData.t = -Infinity;
    }
    if (!L) continue;
    const show = S.probePaths && daySky < 0.4 && b.track && !b.hidden && sun && styleOf(b).orbit !== false;
    L.visible = !!show;
    if (!show) continue;
    if (rebuild || L.userData.t === -Infinity) {
      const arr = probePath(p, simTime);
      if (arr) { L.geometry.attributes.position.array.set(arr); L.geometry.attributes.position.needsUpdate = true; L.geometry.setDrawRange(0, arr.length / 3); }
      else L.visible = false;
      L.userData.t = simTime;
    }
    toThree(sub(sim.pos(sun.index), origin), L.position);
    L.material.color.set(orbitColorOf(b));
  }
  for (const [id, L] of probeLines) if (!bodyById(id)) { scene.remove(L); L.geometry.dispose(); L.material.dispose(); probeLines.delete(id); }
}


// ================================================================ asteroids, comets, Kuiper belt
function smallBodies() {
  return SMALL.map((sb) => makeBody({ id: 'sb_' + sb.id, name: sb.name, type: SB_TYPE[sb.kind], GM: sb.GM, radius: sb.radius, color: sb.color, sb: sb.id, sbKind: sb.kind,
    listGroup: SB_GROUP(sb), texture: sb.texture ? 'textures/' + sb.texture : undefined, bump: !!sb.texture,
    procedural: sbSurface(sb) },
  [0, 0, 0], [0, 0, 0], { track: 'sb:' + sb.id }));
}
function restoreSmall(id) {
  const sb = smallById(id); if (!sb || sim.bodies.some((b) => b.track === 'sb:' + id)) return;
  pushUndo('przywrócenie: ' + sb.name);
  const old = bodyById('sb_' + id); if (old) { detachVisual(old); sim.removeBody(old); }
  const nb = smallBodies().find((b) => b.def.sb === id);
  sim.addBody(nb); updateProbes(); attachVisual(nb); afterStructureChange(); setFocus(nb);
}
function nextPerihelion(sb) {
  const P = sb.period * 31557600000, J = Date.UTC(2000, 0, 1, 12);
  const tPeri0 = J - (sb.M0 * Math.PI / 180) / sb.n * 1000; // a perihelion passage
  let t = tPeri0 + Math.ceil((simTime - tPeri0) / P) * P;
  const d = new Date(t);
  return sb.period > 5000 ? `za ok. ${Math.round((t - simTime) / 31557600000).toLocaleString('pl-PL')} lat` : d.toLocaleDateString('pl-PL', { year: 'numeric', month: 'long' });
}
function updateCometFx(b, v) {
  const sun = mainStar || bodyById('sun');
  if (!sun || sun === b) return;
  if (!v.comet) { v.comet = buildCometFx(glowTexture()); v.group.add(v.comet); }
  const d = sub(sim.pos(b.index), sim.pos(sun.index)), r = len(d) / AU;
  const act = Math.min(1, Math.max(0, (4.5 - r) / 3.5)) ** 1.5;
  b.cometAct = act;
  v.comet.visible = act > 0.003;
  if (!v.comet.visible) return;
  toThree(norm(d), _a);
  v.comet.quaternion.setFromUnitVectors(_b.set(0, 1, 0), _a);
  const L = 6e7 * act * Math.min(2, Math.sqrt(b.radius / 5)), { ion, dust, coma } = v.comet.userData;
  ion.scale.set(L, L, L); dust.scale.set(L * 0.6, L * 0.6, L * 0.6);
  const cs = Math.max(2e5 * act, b.radius * 30);
  coma.scale.set(cs, cs, 1);
  for (const o of [ion, dust]) o.children.forEach((m) => { m.material.opacity = 0.9 * act; });
  // the coma is a thin gas cloud: seen from inside (close to the nucleus) it barely shows
  const cd = camera.position.distanceTo(v.group.position);
  coma.material.opacity = Math.min(1, 0.15 + act) * THREE.MathUtils.smoothstep(cd, cs * 0.04, cs * 0.5);
}
// ================================================================ belts and clouds of small particles
// With WebGL2 float render targets every belt is a GPU swarm (swarm.js): Kepler orbits while nothing disturbs them,
// direct integration under black holes, stars and passing planets when something does. Without them: fixed Kepler orbits.
const BELTS = { main: [9000, 0.75, 0.45, 4.6], trojan: [2600, 0.75, 0.45, 5.6], kuiper: [14000, 2.0, 0.45, 210], oort: [36000, 0.85, 0.22, 2.0e5] }; // count, alpha, dim, outer edge (AU)
swarmsOn = swarmSupported(renderer);
for (const [k, [n, alpha, dim, rMax]] of Object.entries(BELTS)) {
  belts[k] = swarmsOn ? new Swarm(renderer, { ...beltData(k, n), alpha, dim, rMax }) : { points: buildBelt(k, n) };
  scene.add(belts[k].points);
}
const simDay = () => (simTime - Date.UTC(2000, 0, 1, 12)) / 86400000;
function resetSwarms() {
  if (!swarmsOn) return;
  for (const w of Object.values(belts)) w.reset();
  swState.host = null; swState.day = null; swState.last = null;
}
// The attractors for this frame, positions taken before the physics step: every massive body bound to the host with less
// than 1% of its mass (planets) pulls only within a few Hill radii (the undisturbed belts already are their equilibrium
// orbits); everything else (stars, black holes, unbound or heavy bodies) pulls everywhere, ranked by its tide on the host.
function swarmPre() {
  if (!swarmsOn) return null;
  let host = swState.host;
  if (!host || !sim.bodies.includes(host)) {
    const sun = bodyById('sun');
    if (sun && !swState.last) host = sun;
    else if (swState.last) { // the host is gone (swallowed, merged): hand the swarms to whatever pulls hardest where it was
      let best = null, bs = 0;
      for (const b of sim.bodies) { if (b.track) continue; const s = sim.gm[b.index] / Math.max(1, len(sub(sim.pos(b.index), swState.last.pos))) ** 2; if (s > bs) { bs = s; best = b; } }
      host = best;
    } else host = null;
    if (!host) return null;
    if (swState.last && swState.day !== null && host !== swState.host) {
      const L = swState.last, k = 86400 / AU;
      const shift = scale(sub(L.pos, sim.pos(host.index)), 1 / AU), shiftV = scale(sub(L.vel, sim.vel(host.index)), k);
      const at = swarmAttractors(host), d = swState.day;
      for (const w of Object.values(belts)) w.step(d, d, sim.gm[host.index] / SW_GM, at.map((a) => ({ ...a, p0: a.p1 })), { force: true, shift, shiftV, gmHost0: L.gm / SW_GM });
    }
    swState.host = host;
  }
  const h = host.index, HP = sim.pos(h);
  return { host, list: swarmPick(host).map((b) => ({ b, p0: scale(sub(sim.pos(b.index), HP), 1 / AU) })) };
}
function swarmPick(host) {
  const h = host.index, GMH = sim.gm[h], HP = sim.pos(h), HV = sim.vel(h), loc = [], glob = [];
  for (const b of sim.bodies) {
    const i = b.index;
    if (i === h || b.track || sim.ghost[i]) continue;
    const gm = sim.gm[i];
    if (!(gm > GMH * 1e-9)) continue;
    const r = sub(sim.pos(i), HP), D = len(r), v = sub(sim.vel(i), HV);
    if (gm < 0.01 * GMH && !b.star && !b.blackHole && dot(v, v) / 2 - (GMH + gm) / D < 0) loc.push([b, gm, D]);
    else glob.push([b, gm / (D * D * D), D]);
  }
  loc.sort((a, b) => b[1] - a[1]);
  const L = loc.slice(0, 8);
  // a moon inside a planet's Hill sphere moves with the planet: it is not an intruder even when it is unbound from the host
  const moon = ([b, , D]) => !b.star && !b.blackHole && sim.gm[b.index] < 0.01 * GMH && L.some(([p, gm, Dp]) => gm > sim.gm[b.index] && len(sub(sim.pos(b.index), sim.pos(p.index))) < Dp * Math.cbrt(gm / (3 * GMH)) && D > 0);
  const G = glob.filter((x) => !moon(x)).sort((a, b) => b[1] - a[1]);
  return [...G.slice(0, SW_MAXA - L.length), ...L].map((x) => x[0]);
}
function swarmAttractors(host, pre) {
  const h = host.index, GMH = sim.gm[h], HP = sim.pos(h), out = [];
  for (const { b, p0 } of pre?.list || swarmPick(host).map((b) => ({ b, p0: null }))) {
    if (!sim.bodies.includes(b)) continue;
    const i = b.index, gm = sim.gm[i], p1 = scale(sub(sim.pos(i), HP), 1 / AU);
    const D = len(p1);
    const local = gm < 0.01 * GMH && !b.star && !b.blackHole && !swGlobal(b, host);
    const cap = (b.blackHole ? Math.max(sim.rad[i] * 2, b.capR || 0) : sim.rad[i]) / AU;
    out.push({ p0: p0 || p1, p1, gm: gm / SW_GM, cap, hill: local ? D * Math.cbrt(gm / (3 * GMH)) : 0 });
  }
  return out;
}
function swGlobal(b, host) {
  const i = b.index, h = host.index, D = len(sub(sim.pos(i), sim.pos(h))), v = sub(sim.vel(i), sim.vel(h));
  return dot(v, v) / 2 - (sim.gm[h] + sim.gm[i]) / D >= 0;
}
function swarmPost(pre) {
  if (!pre || !sim.bodies.includes(pre.host)) return;
  const host = pre.host, h = host.index, day = simDay();
  const at = swarmAttractors(host, pre);
  if (swState.day === null) swState.day = day;
  const fresh = Object.values(belts).some((w) => w.fresh);
  if (day !== swState.day || fresh) {
    const gmH = sim.gm[h] / SW_GM, maxSub = physBudget < 6 ? 32 : 64;
    for (const [k, w] of Object.entries(belts)) {
      // a belt is "disturbed" (and stays visible from farther away) once a global attractor's tide reaches its edge
      if (!w.disturbed) for (const a of at) if (!a.hill) { const D = len(a.p1), R = w.rMax; if (D <= R * 1.05 || a.gm * (1 / (D - R) ** 2 - 1 / (D * D)) > 1e-3 * gmH / (R * R)) { w.disturbed = true; break; } }
      void k;
      w.step(swState.day, day, gmH, at, { maxSub });
    }
    swState.day = day;
  }
  swState.last = { pos: sim.pos(h), vel: sim.vel(h), gm: sim.gm[h] };
}
function updateBelts() {
  const host = swarmsOn ? swState.host : bodyById('sun');
  for (const [k, w] of Object.entries(belts)) {
    const p = w.points, on = k === 'kuiper' ? S.kuiper : k === 'oort' ? S.oort : S.belt;
    const reach = k === 'oort' ? 4e14 : w.disturbed ? 3e13 : 3e12; // unresolved beyond a few light-months (the Oort cloud: a few light-years)
    p.visible = !!host && sim.bodies.includes(host) && on && daySky < 0.4 && len(sub(camAbsKm, sim.pos(host.index))) < reach;
    if (!p.visible) continue;
    toThree(sub(sim.pos(host.index), origin), p.position);
    const u = p.material.uniforms;
    // seen from inside, the Oort cloud would only sprinkle false stars over the sky: it fades in once the camera is out among it
    if (k === 'oort') { const c = len(sub(camAbsKm, sim.pos(host.index))) / AU; u.uAlpha.value = BELTS.oort[1] * THREE.MathUtils.smoothstep(c, 600, 4000); p.visible = u.uAlpha.value > 0.01; }
    if (u.uDays) u.uDays.value = simDay();
    u.uPx.value = renderer.getPixelRatio();
  }
}
restoreView();
