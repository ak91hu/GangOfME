// End-to-end smoke test in headless Chrome with real keyboard input:
// menu → campaign → lesson 1 briefing → loop 1 → Cutting Room → Keep → loop 2 → Lock → results.
// Requires `npx vite preview --port 4173`.
import puppeteer from 'puppeteer-core';
const URL_BASE = process.env.URL ?? 'http://localhost:4173/';
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.setViewport({ width: 960, height: 540 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('dialog', (d) => d.accept());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clickText = async (txt) => {
  const ok = await page.evaluate((t) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes(t) && !x.disabled);
    if (b) b.click();
    return !!b;
  }, txt);
  if (!ok) throw new Error('button not found: ' + txt);
};
const screen = () => page.evaluate(() => window.__app.screen);
async function waitScreen(s, ms = 300000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if ((await screen()) === s) return; await sleep(200); }
  throw new Error('timeout waiting for ' + s + ', at ' + (await screen()));
}
await page.goto(URL_BASE, { waitUntil: 'networkidle0' });
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('gangofme.profile.v1', JSON.stringify({ v: 1, settings: { lang: 'en' } })); });
await page.reload({ waitUntil: 'networkidle0' });
await clickText('Campaign');
await page.evaluate(() => document.querySelector('.job').click());
await clickText('START');
await waitScreen('play');
// the first frames compile shaders (slow on software WebGL): wait until the sim runs
const pos = () => page.evaluate(() => { const w = window.__app.session.world; return { x: w.present.x / 65536, y: w.present.y / 65536, tick: w.tick }; });
// software WebGL renders ~1 fps, so a 20 s loop would take minutes of wall time: once the
// interactive part of a loop is verified, step the rest of it in the sim without rendering
// (with a neutral input frame: the steps are recorded into the take like live input)
const fastForward = () => page.evaluate(() => { const s = window.__app.session; for (let i = 0; i < 100000 && !s.world.over; i++) s.step({ mx: 0, my: 0, aim: 0, b: 0 }); });
const until = async (cond, ms = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (cond(await pos())) return; await sleep(30); } };
await until((p) => p.tick > 20);
// loop 1: walk down onto the pressure plate (6,10) from the spawn (3.5,6.5) and stay there
await page.keyboard.down('KeyD'); await until((p) => p.x >= 6.1); await page.keyboard.up('KeyD');
await page.keyboard.down('KeyS'); await until((p) => p.y >= 10.3); await page.keyboard.up('KeyS');
const p1 = await page.evaluate(() => { const w = window.__app.session.world; return { x: w.present.x / 65536, y: w.present.y / 65536, laser: w.laserOpen }; });
console.log('loop 1 present', p1);
await fastForward();
await waitScreen('cut');
console.log('cut room ok:', await page.evaluate(() => document.querySelectorAll('.lane').length), 'lanes');
await clickText('KEEP');
await waitScreen('play');
// loop 2: run east through the open laser gate toward the chip
const n = await page.evaluate(() => window.__app.session.world.units.length);
console.log('loop 2 units', n);
await until((p) => p.tick > 20);
await page.keyboard.down('KeyD'); await until((p) => p.x >= 16); await page.keyboard.up('KeyD');
// pause / resume
await page.keyboard.press('Escape');
for (let i = 0; i < 100 && !(await page.evaluate(() => !!document.querySelector('.modal'))); i++) await sleep(100);
console.log('paused screen modal:', await page.evaluate(() => !!document.querySelector('.modal')));
await clickText('Resume');
// resume must hand control back to the frame loop: the sim keeps advancing on its own
const t1 = (await pos()).tick;
await until((p) => p.tick > t1 + 3);
console.log('resumed:', (await pos()).tick > t1 + 3);
await fastForward();
await waitScreen('cut');
await clickText('KEEP');
await waitScreen('results');
console.log('results:', await page.evaluate(() => document.querySelector('.stamp')?.textContent + ' ' + document.querySelector('.rating')?.textContent));
// other screens render without errors
for (const fn of ['showBase', 'showSettings', 'showReplay', 'showCredits', 'showDepthHub']) {
  await page.evaluate((f) => window.__app[f](), fn); await sleep(150);
}
await page.evaluate(() => window.__app.showMenu());
await clickText('Daily'); await sleep(300);
console.log('daily briefing:', await screen());
await browser.close();
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no errors');
process.exit(errors.length ? 1 : 0);
