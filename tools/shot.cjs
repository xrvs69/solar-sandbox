const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1500, height: 880 } });
  page.on('console', m => console.log('console:', m.type(), m.text()));
  page.on('pageerror', e => console.log('pageerror:', e.message));
  await page.goto('http://localhost:8123/index.html');
  await page.waitForTimeout(6000);
  const steps = JSON.parse(process.argv[2] || '[]');
  let n = 0;
  for (const s of steps) {
    if (s.js) await page.evaluate(s.js);
    if (s.wait) await page.waitForTimeout(s.wait);
    if (s.shot) await page.screenshot({ path: '/tmp/claude-0/shots/' + s.shot + '.png' });
  }
  await browser.close();
})();
