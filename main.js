const { app, BrowserWindow, protocol, net, Menu, ipcMain, nativeImage, screen, session, shell } = require('electron');
// Chrome's user agent without the Electron and app tokens (set before any window opens)
const CHROME_UA = app.userAgentFallback.replace(/\s(Electron|solar[\w-]*|Solar Sandbox)\/\S+/gi, '');
app.userAgentFallback = CHROME_UA;
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

protocol.registerSchemesAsPrivileged([
  { scheme: 'solar', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const APP_DIR = path.join(__dirname, 'app');
const HD_DIR = () => path.join(app.getPath('userData'), 'textures8k');
const HD_BASE = 'https://www.solarsystemscope.com/textures/download/';
let win;

// ---------------------------------------------------------------- settings file: panel layout, options, scenarios, window
// One JSON file in the user's data folder (%APPDATA%\Solar Sandbox\ustawienia.json), written shortly after every
// change and once more on exit; written to a temporary file first so a crash never leaves it half-written.
const PREFS_FILE = () => path.join(app.getPath('userData'), 'ustawienia.json');
let prefs = null, prefsTimer = null;
function loadPrefs() {
  if (prefs) return prefs;
  try { prefs = JSON.parse(fs.readFileSync(PREFS_FILE(), 'utf8')); } catch { prefs = {}; }
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) prefs = {};
  return prefs;
}
function writePrefsNow() {
  clearTimeout(prefsTimer); prefsTimer = null;
  try {
    fs.mkdirSync(path.dirname(PREFS_FILE()), { recursive: true });
    const tmp = PREFS_FILE() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(prefs || {}, null, 1));
    fs.renameSync(tmp, PREFS_FILE());
  } catch (err) { console.error('settings not saved:', err); }
}
const writePrefsSoon = () => { if (!prefsTimer) prefsTimer = setTimeout(writePrefsNow, 400); };
ipcMain.on('prefs:all', (e) => { e.returnValue = loadPrefs(); });
ipcMain.on('prefs:set', (_e, key, val) => {
  if (typeof key !== 'string' || key.length > 100) return;
  loadPrefs()[key] = val; writePrefsSoon();
});
function saveWindowState() {
  if (!win || win.isDestroyed()) return;
  loadPrefs().window = { bounds: win.getNormalBounds(), maximized: win.isMaximized(), fullScreen: win.isFullScreen() };
}
function savedBounds() { // the last window place, if it still fits on one of the screens
  const w = loadPrefs().window, b = w?.bounds;
  if (!b || !(b.width >= 1100 && b.height >= 700)) return null;
  const ok = screen.getAllDisplays().some((d) => { const a = d.workArea; return b.x + 100 > a.x && b.y + 50 > a.y && b.x + 100 < a.x + a.width && b.y + 50 < a.y + a.height; });
  return ok ? b : null;
}

function createWindow() {
  const sb = savedBounds(), ws = loadPrefs().window;
  win = new BrowserWindow({
    ...(sb ? { x: sb.x, y: sb.y, width: sb.width, height: sb.height } : { width: 1680, height: 1000 }), minWidth: 1100, minHeight: 700, backgroundColor: '#000000', title: 'Solar Sandbox',
    icon: nativeImage.createFromPath(path.join(APP_DIR, 'icon.png')),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0a0d15', symbolColor: '#c9d3e3', height: 36 },
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.js'), webviewTag: true },
  });
  win.once('ready-to-show', () => {
    if (!ws || ws.maximized || !sb) win.maximize();
    win.show();
    if (ws?.fullScreen) win.setFullScreen(true);
  });
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(ev, () => { saveWindowState(); writePrefsSoon(); });
  win.on('close', () => { saveWindowState(); writePrefsNow(); try { session.defaultSession.flushStorageData(); } catch { /* ignore */ } });
  // live video (ISS camera, YouTube): the player refuses to start without a web Referer (error 153), and the app page
  // has the solar:// origin, so YouTube requests get one; links that open a new window go to the system browser
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['*://*.youtube.com/*', '*://*.youtube-nocookie.com/*', '*://*.googlevideo.com/*', '*://*.ytimg.com/*'] }, (d, cb) => {
    const h = d.requestHeaders;
    if (!h.Referer || !/^https?:/.test(h.Referer)) h.Referer = 'https://solar-sandbox.app/';
    cb({ requestHeaders: h });
  });
  // the ISS camera's own session (webview partition): a plain Chrome user agent (YouTube serves a broken page to
  // "Electron/..." agents) and the same Referer rule
  const camSes = session.fromPartition('persist:isscam');
  camSes.setUserAgent(CHROME_UA);
  camSes.webRequest.onBeforeSendHeaders({ urls: ['*://*.youtube.com/*', '*://*.googlevideo.com/*', '*://*.ytimg.com/*'] }, (d, cb) => {
    const h = d.requestHeaders; h['User-Agent'] = CHROME_UA;
    if (!h.Referer || !/^https?:/.test(h.Referer)) h.Referer = 'https://www.youtube.com/';
    cb({ requestHeaders: h });
  });
  // no adverts in the camera window: ad servers and YouTube's ad endpoints are refused for this session only
  const AD = /(^|\.)(doubleclick\.net|googlesyndication\.com|googleadservices\.com|google-analytics\.com|imasdk\.googleapis\.com)$/;
  camSes.webRequest.onBeforeRequest((d, cb) => {
    let u; try { u = new URL(d.url); } catch { return cb({}); }
    const ad = AD.test(u.hostname) || (/youtube\.com$/.test(u.hostname) && /^\/(pagead|api\/stats\/ads|ptracking|get_midroll_info)/.test(u.pathname));
    cb({ cancel: ad });
  });
  camSes.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'fullscreen' || perm === 'media'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  // the only <webview> is the ISS live camera: no preload, no Node, sandboxed, and only YouTube pages
  win.webContents.on('will-attach-webview', (e, prefs, params) => {
    delete prefs.preload; prefs.nodeIntegration = false; prefs.contextIsolation = true; prefs.sandbox = true;
    if (!/^https:\/\/(www\.|m\.)?youtube(-nocookie)?\.com\//.test(params.src || '')) e.preventDefault();
  });
  win.loadURL('solar://app/index.html');
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F12') win.webContents.toggleDevTools();
  });
}

// links clicked inside the ISS camera open in the system browser
app.on('web-contents-created', (_e, wc) => {
  if (wc.getType() === 'webview') wc.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
});

// the id of NASA's 24/7 ISS stream, read from NASA's channel (it changes whenever NASA restarts the stream)
let issId = null, issAt = 0;
ipcMain.handle('iss:resolve', async () => {
  if (issId && Date.now() - issAt < 3600e3) return issId;
  for (const url of ['https://www.youtube.com/@NASA/streams', 'https://www.youtube.com/@NASA/live']) {
    try {
      const r = await net.fetch(url, { headers: { 'User-Agent': CHROME_UA, 'Accept-Language': 'en-US,en;q=0.8', Cookie: 'SOCS=CAI; CONSENT=YES+' } });
      if (!r.ok) continue;
      const html = await r.text();
      // a video whose title names the space station and that is live now
      const re = /"videoId":"([\w-]{11})"/g; let m;
      while ((m = re.exec(html))) {
        const near = html.slice(m.index, m.index + 3000);
        if (/International Space Station/i.test(near) && /(BADGE_STYLE_TYPE_LIVE_NOW|"isLive":true|watching)/.test(near)) { issId = m[1]; issAt = Date.now(); return issId; }
      }
      const canon = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/);
      if (canon && /International Space Station/i.test(html.slice(0, 200000))) { issId = canon[1]; issAt = Date.now(); return issId; }
    } catch { /* offline: the channel page then */ }
  }
  return null;
});
ipcMain.handle('hd:status', () => {
  try { return fs.readdirSync(HD_DIR()).filter((f) => !f.endsWith('.part')); } catch { return []; }
});
ipcMain.handle('hd:download', async (event, files) => {
  fs.mkdirSync(HD_DIR(), { recursive: true });
  const ok = [], failed = [];
  for (let k = 0; k < files.length; k++) {
    const f = path.basename(files[k]);
    const dest = path.join(HD_DIR(), f);
    try {
      const res = await net.fetch(HD_BASE + f);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const type = res.headers.get('content-type') || '';
      if (!/image|octet/.test(type)) throw new Error('not an image: ' + type);
      const total = +res.headers.get('content-length') || 0;
      const reader = res.body.getReader();
      const chunks = []; let done = 0;
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        chunks.push(value); done += value.length;
        event.sender.send('hd:progress', { file: f, index: k, count: files.length, done, total });
      }
      fs.writeFileSync(dest + '.part', Buffer.concat(chunks.map((c) => Buffer.from(c))));
      fs.renameSync(dest + '.part', dest);
      ok.push(f);
    } catch (err) { failed.push({ file: f, error: String(err) }); }
  }
  return { ok, failed };
});

// ---------------------------------------------------------------- live data (rover positions, JPL Horizons)
// Only these hosts can be asked; the last good answer is kept on disk so the app still knows it offline.
const LIVE_HOSTS = ['mars.nasa.gov', 'science.nasa.gov', 'ssd.jpl.nasa.gov', 'ssd-api.jpl.nasa.gov'];
const LIVE_DIR = () => path.join(app.getPath('userData'), 'live');
ipcMain.handle('live:fetch', async (_e, url, opts = {}) => {
  let u;
  try { u = new URL(url); } catch { return { ok: false, error: 'bad url' }; }
  if (u.protocol !== 'https:' || !LIVE_HOSTS.includes(u.hostname)) return { ok: false, error: 'host not allowed' };
  const key = require('crypto').createHash('sha1').update(url).digest('hex').slice(0, 20);
  const file = path.join(LIVE_DIR(), key + '.txt');
  const cached = async () => { try { const st = await fs.promises.stat(file); return { ok: true, text: await fs.promises.readFile(file, 'utf8'), cached: true, time: st.mtimeMs }; } catch { return null; } };
  if (opts.maxAgeMs) { const c = await cached(); if (c && Date.now() - c.time < opts.maxAgeMs) return c; }
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), opts.timeoutMs || 20000);
    const res = await net.fetch(url, { headers: { 'user-agent': 'SolarSandbox/0.18 (desktop planetarium)', accept: 'application/json,text/plain,*/*' }, signal: ctl.signal });
    clearTimeout(tm);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const text = await res.text();
    if (text.length > 60e6) throw new Error('too large');
    fs.promises.mkdir(LIVE_DIR(), { recursive: true }).then(() => fs.promises.writeFile(file, text)).catch(() => {});
    return { ok: true, text, cached: false, time: Date.now() };
  } catch (err) {
    const c = await cached();
    return c ? { ...c, error: String(err) } : { ok: false, error: String(err) };
  }
});

// ---------------------------------------------------------------- map tiles (Earth close-ups), cached on disk
const TILE_SRC = {
  esri: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
  eox: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/${z}/${y}/${x}.jpg`,
  terrain: (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`,
};
const TILE_DIR = () => path.join(app.getPath('userData'), 'tiles');
async function serveTile(rel) {
  const m = rel.match(/^\/tile\/(esri|eox|terrain)\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})$/);
  if (!m) return new Response('bad tile', { status: 400 });
  const [, src, z, x, y] = m;
  const type = src === 'terrain' ? 'image/png' : 'image/jpeg';
  const file = path.join(TILE_DIR(), src, z, x, y + (src === 'terrain' ? '.png' : '.jpg'));
  try { const buf = await fs.promises.readFile(file); return new Response(buf, { headers: { 'content-type': type, 'access-control-allow-origin': '*' } }); } catch { /* not cached yet */ }
  try {
    const res = await net.fetch(TILE_SRC[src](+z, +x, +y), { headers: { 'user-agent': 'SolarSandbox/0.18 (desktop planetarium)' } });
    if (!res.ok) return new Response('tile ' + res.status, { status: res.status });
    const buf = Buffer.from(await res.arrayBuffer());
    fs.promises.mkdir(path.dirname(file), { recursive: true }).then(() => fs.promises.writeFile(file, buf)).catch(() => {});
    return new Response(buf, { headers: { 'content-type': type, 'access-control-allow-origin': '*' } });
  } catch (err) { return new Response('offline', { status: 503 }); }
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle('solar', (req) => {
    const { pathname } = new URL(req.url);
    const rel = decodeURIComponent(pathname);
    let file;
    if (rel.startsWith('/tile/')) return serveTile(rel);
    if (rel.startsWith('/hd/')) {
      file = path.normalize(path.join(HD_DIR(), path.basename(rel)));
    } else {
      file = path.normalize(path.join(APP_DIR, rel));
      if (!file.startsWith(APP_DIR)) return new Response('forbidden', { status: 403 });
    }
    return net.fetch(pathToFileURL(file).toString());
  });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('will-quit', () => { if (prefsTimer) writePrefsNow(); });
