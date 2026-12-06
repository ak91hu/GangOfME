// Dev helper: open the game in headless Chrome, wait, evaluate an expression and print the result.
// usage: node scripts/probe.mjs <url> <waitMs> <js-expression>
import puppeteer from 'puppeteer-core';
const [url, wait = '3000', js = '1'] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console.' + m.type() + ':', m.text()); });
await page.goto(url, { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, Number(wait)));
console.log(await page.evaluate(js));
await browser.close();
