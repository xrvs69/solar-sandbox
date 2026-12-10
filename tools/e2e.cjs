const { _electron } = require('playwright');
(async () => {
  const app = await _electron.launch({ executablePath: require('path').resolve('node_modules/electron/dist/electron'), args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '.'] });
  const win = await app.firstWindow();
  win.on('pageerror', e => console.log('pageerror', e.message));
  win.on('console', m => { if (m.type() === 'error') console.log('console', m.text()); });
  await win.waitForTimeout(7000);
  console.log(await win.evaluate(() => location.href + ' bodies=' + __solar.sim.bodies.length + ' hd=' + typeof window.solar?.hd?.status + ' title=' + document.title));
  await win.screenshot({ path: '/tmp/claude-0/shots/electron.png' });
  await app.close();
})();
