// Decodes an elevation file (.dem, see dem.js) off the main thread and hands the 16-bit samples back.
import { loadDem } from './dem.js';
onmessage = async (e) => {
  try {
    const d = await loadDem(e.data.url);
    postMessage({ ok: true, w: d.w, h: d.h, lo: d.lo, step: d.step, data: d.data }, [d.data.buffer]);
  } catch (err) { postMessage({ ok: false, error: String(err) }); }
};
