const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  const svg = require('fs').readFileSync('build/icon.svg', 'utf8');
  for (const s of [16, 24, 32, 48, 64, 128, 256, 512]) {
    await p.setViewportSize({ width: s, height: s });
    await p.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('width="1024" height="1024"', `width="${s}" height="${s}"`)}</body></html>`);
    await p.screenshot({ path: `build/icon-${s}.png`, omitBackground: true });
  }
  await b.close();
})();
