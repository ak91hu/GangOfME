// Dev helper: screenshot pages of the built game in headless Chrome and report console errors.
// usage: node scripts/shot.mjs <url> <out.png> [waitMs] [w] [h] [js-to-run]
import puppeteer from 'puppeteer-core';
const [url, out, wait = '1500', w = '1280', h = '720', js = ''] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.setViewport({ width: Number(w), height: Number(h) });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console.' + m.type() + ':', m.text()); });
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
await page.goto(url, { waitUntil: 'networkidle0' });
if (js) await page.evaluate(js);
await new Promise((r) => setTimeout(r, Number(wait)));
await page.screenshot({ path: out });
await browser.close();
console.log('saved', out);
