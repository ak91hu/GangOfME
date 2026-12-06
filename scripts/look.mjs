// Dev helper: run the demo to a given loop and tick, then screenshot the 3D view.
// usage: node scripts/look.mjs <loop> <tick> <out.png> [en|hu] [w] [h]
import puppeteer from 'puppeteer-core';
const [loop = '0', tick = '120', out = 'look.png', lang = 'en', w = '1280', h = '720'] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('console.error:', m.text()); });
await page.setViewport({ width: Number(w), height: Number(h) });
page.setDefaultNavigationTimeout(180000);
page.setDefaultTimeout(600000);
await page.goto('http://localhost:4173/', { waitUntil: 'networkidle0' });
await page.evaluate((l) => { localStorage.clear(); localStorage.setItem('gangofme.profile.v1', JSON.stringify({ v: 1, settings: { lang: l } })); }, lang);
await page.goto('http://localhost:4173/?capture', { waitUntil: 'networkidle0' });
await page.evaluate(() => document.fonts.ready);
const L = Number(loop), T = Number(tick);
await page.evaluate(async (L, T) => {
  const a = window.__app;
  // skip quickly by stepping the session without rendering
  for (let i = 0; i < 400000; i++) {
    const s = a.session;
    if (s.loopIndex === L && s.world.tick >= T - 30) break;
    if (a.rewindT >= 0) { a.rewindT = 1.25; window.__frame(0.016); continue; }
    if (!s.world.over) s.step(null); else window.__frame(0.016);
  }
}, L, T);
for (let i = 0; i < 30; i++) await page.evaluate(() => window.__frame(1 / 60));
await page.screenshot({ path: out });
console.log(await page.evaluate(() => JSON.stringify({ loop: window.__app.session.loopIndex, tick: window.__app.session.world.tick, screen: window.__app.screen })));
await browser.close();
