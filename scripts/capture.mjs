// Teaser capture: drives the built game (vite preview) in headless Chrome frame by
// frame and records README media into docs/:
//   node scripts/capture.mjs shots [en|hu] → docs/shot-*.png (menu, briefing, final loop, cutting room, results)
//   node scripts/capture.mjs gif [en|hu]   → docs/teaser.gif (end of loop III, rewind, the whole final loop, results)
// Requires `npm run build` and `npx vite preview --port 4173` running.
import fs from 'node:fs';
import gifenc from 'gifenc';
import pngjs from 'pngjs';
const { GIFEncoder, applyPalette, quantize } = gifenc;
const { PNG } = pngjs;
import puppeteer from 'puppeteer-core';

const MODE = process.argv[2] ?? 'gif';
const URL_BASE = process.env.URL ?? 'http://localhost:4173/';
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
fs.mkdirSync('docs', { recursive: true });

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));

const state = () =>
  page.evaluate(() => {
    const a = window.__app;
    const s = a.session;
    return { screen: a.screen, loop: s ? s.loopIndex : -1, tick: s ? s.world.tick : -1, phase: s ? s.phase : '', rewind: a.rewindT, over: s ? s.world.over : false };
  });
const frame = (dt) => page.evaluate((d) => window.__frame(d), dt);

/** Fast-forward the demo (without capturing) until a condition holds. */
async function skipUntil(cond, dt = 0.25) {
  for (let i = 0; i < 20000; i++) {
    const s = await state();
    if (cond(s)) return s;
    await frame(dt);
  }
  throw new Error('skipUntil timed out');
}

/**
 * Fast-forward in the page without rendering: step the simulation directly until
 * loop L reaches tick T (rewinds are completed instantly).
 */
async function fastTo(L, T) {
  await page.evaluate((L, T) => {
    const a = window.__app;
    const idle = { mx: 0, my: 0, aim: 0, b: 0 };
    for (let i = 0; i < 500000; i++) {
      const s = a.session;
      if (!s || a.screen !== 'play') break;
      if (s.loopIndex === L && s.world.tick >= T) break;
      if (a.rewindT >= 0) { a.rewindT = 1.25; window.__frame(0.016); continue; }
      if (!s.world.over) { s.step(idle); s.world.vfx.length = 0; s.evIndex = s.world.events.length; } else window.__frame(0.016);
    }
    // skipped time: drop stale toasts and effects that would otherwise freeze on screen
    a.hud.toasts = [];
    a.hud.bannerLife = 0;
    for (const o of a.r.fx) o.obj.removeFromParent();
    a.r.fx = [];
    a.r.texts = [];
  }, L, T);
}

async function open(w, h, dsf, lang = 'en') {
  await page.setViewport({ width: w, height: h, deviceScaleFactor: dsf });
  await page.goto(URL_BASE, { waitUntil: 'networkidle0' });
  await page.evaluate((l) => {
    localStorage.clear();
    localStorage.setItem('gangofme.profile.v1', JSON.stringify({ v: 1, credits: 18400, parts: 14, xp: 5200, settings: { lang: l } }));
  }, lang);
  await page.goto(URL_BASE + '?capture', { waitUntil: 'networkidle0' });
  await page.evaluate(() => document.fonts.ready);
}

if (MODE === 'shots') {
  const lang = process.argv[3] ?? 'en';
  const sfx = '';
  await open(1280, 720, 1, lang);
  // briefing + menu (built from the demo session's level)
  await page.evaluate(() => {
    const a = window.__app;
    const lv = a.session.spec.level;
    a.session = null;
    a.showBrief(a.makeSpec('campaign', lv, { jobId: 'dokk7', seed: 7 }));
  });
  for (let i = 0; i < 10; i++) await frame(1 / 30);
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: `docs/shot-briefing${sfx}.png` });
  await page.evaluate(() => window.__app.showMenu());
  // drive the attract backdrop: warm up the earlier loops, then a few real-time frames
  for (let i = 0; i < 40; i++) await frame(1 / 30);
  await new Promise((r) => setTimeout(r, 1500));
  await page.screenshot({ path: `docs/shot-menu${sfx}.png` });
  // back to the demo, run to the end of loop III and open the Cutting Room for that take
  await page.evaluate(() => window.__app.startDemo());
  await fastTo(2, 3600 - 30);
  await skipUntil((s) => s.loop === 2 && s.rewind >= 0, 1 / 30);
  await page.evaluate(() => {
    const a = window.__app;
    a.rewindT = -1;
    a.showCut();
  });
  await new Promise((r) => setTimeout(r, 300));
  await page.evaluate(() => {
    const sc = document.querySelector('.scrub');
    sc.value = String(Math.round(Number(sc.max) * 0.42));
    sc.dispatchEvent(new Event('input'));
  });
  await new Promise((r) => setTimeout(r, 200));
  await page.screenshot({ path: `docs/shot-cutting-room${sfx}.png` });
  // keep it and play the final loop
  await page.evaluate(() => {
    const a = window.__app;
    a.session.keep();
    a.beginLoop(a.session.autoSetup());
  });
  for (const [t, name] of [[505, 'final-loop'], [748, 'selfsave'], [1578, 'breach']]) {
    await fastTo(3, t - 24);
    await skipUntil((s) => s.loop === 3 && s.tick >= t, 1 / 60);
    for (let i = 0; i < 3; i++) await frame(1 / 60);
    await page.screenshot({ path: `docs/shot-${name}${sfx}.png` });
  }
  await fastTo(3, 3600 - 10);
  await skipUntil((s) => s.screen === 'results');
  for (let i = 0; i < 30; i++) await frame(1 / 30);
  await new Promise((r) => setTimeout(r, 2500));
  await page.screenshot({ path: `docs/shot-results${sfx}.png` });
  console.log('shots done');
}

if (MODE === 'gif') {
  const W = 1280;
  const H = 720;
  const DSF = 0.5; // 640 × 360 output (the demo camera is zoomed in so soldiers read)
  const FPS = 10;
  await open(W, H, DSF, process.argv[3] ?? 'en');
  await page.evaluate(() => {
    window.__app.r.noRainNoise = true;
  });
  const frames = [];
  const grab = async () => {
    const buf = await page.screenshot({ type: 'png' });
    const png = PNG.sync.read(Buffer.from(buf));
    frames.push({ data: png.data, w: png.width, h: png.height });
  };
  // skip to the last 2 s of loop III
  await fastTo(2, 3600 - 200);
  // loop III tail + rewind, close to real time
  for (let i = 0; i < 300; i++) {
    const s = await state();
    if (s.loop === 3) break;
    await frame(1 / FPS);
    await grab();
  }
  // the final loop at 4× speed
  for (let i = 0; i < 2000; i++) {
    const s = await state();
    if (s.screen !== 'play') break;
    await frame(4 / FPS);
    await grab();
  }
  // results screen (DOM): stamp + count-up
  for (let i = 0; i < FPS * 3; i++) {
    await new Promise((r) => setTimeout(r, 1000 / FPS));
    await grab();
  }
  console.log('frames', frames.length);
  // one global palette (sampled across the clip) keeps the GIF small and flicker-free
  const fw = frames[0].w;
  const fh = frames[0].h;
  const step = Math.max(1, Math.floor(frames.length / 24));
  const sample = new Uint8Array(fw * fh * 4 * Math.ceil(frames.length / step));
  let o = 0;
  for (let i = 0; i < frames.length; i += step) {
    sample.set(frames[i].data, o);
    o += frames[i].data.length;
  }
  const palette = quantize(sample.subarray(0, o), 160);
  const gif = GIFEncoder();
  frames.forEach((fr, i) => {
    const index = applyPalette(fr.data, palette);
    const last = i === frames.length - 1;
    gif.writeFrame(index, fw, fh, { palette: i === 0 ? palette : undefined, delay: last ? 2500 : Math.round(1000 / FPS) });
  });
  gif.finish();
  fs.writeFileSync('docs/teaser.gif', gif.bytes());
  console.log('docs/teaser.gif', (gif.bytes().length / 1e6).toFixed(2), 'MB');
}

await browser.close();
