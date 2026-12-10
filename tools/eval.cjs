const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1500, height: 880 } });
  page.on('pageerror', e => console.log('pageerror:', e.message));
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning' && !/GL Driver|GPU stall/.test(m.text())) console.log('console:', m.text().slice(0, 300)); });
  await page.goto('http://localhost:8123/index.html');
  await page.waitForTimeout(5000);
  for (const s of JSON.parse(process.argv[2])) {
    if (s.js) console.log(JSON.stringify(await page.evaluate(s.js)));
    if (s.wait) await page.waitForTimeout(s.wait);
    if (s.shot) await page.screenshot({ path: '/tmp/claude-0/shots/' + s.shot + '.png' });
  }
  await browser.close();
})();
