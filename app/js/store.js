// Settings that survive closing the app. The main process keeps them in a JSON file in the user's data folder
// (written right after each change and once more on exit); localStorage is a second copy and the source when the
// file does not exist yet (settings saved by versions before 0.17).
const bridge = typeof window !== 'undefined' ? window.solar?.prefs : null;
const file = (() => { try { return bridge?.all() || null; } catch { return null; } })();

export function load(key, def) {
  if (file && Object.prototype.hasOwnProperty.call(file, key)) return file[key];
  try { const s = localStorage.getItem(key); if (s != null) { const v = JSON.parse(s); if (file) save(key, v); return v; } } catch { /* corrupt or unavailable */ }
  return def;
}
export function save(key, val) {
  if (file) { file[key] = val; try { bridge.set(key, val); } catch { /* main process gone */ } }
  try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* storage unavailable */ }
}
