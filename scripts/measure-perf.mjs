/**
 * Controlled performance measurement: no screenshots, no debug overlay.
 * Runs a deterministic replay for `ms` and reports rAF frame statistics.
 *
 *   node scripts/measure-perf.mjs http://127.0.0.1:4174/ 10000
 */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const BASE = process.argv[2] || 'http://127.0.0.1:4174/';
const MS = Number(process.argv[3] || 10000);
const CHROME = join(homedir(), '.cache/ms-playwright/chromium-1254/chrome-linux64/chrome');
const jumps = JSON.parse(
  readFileSync(new URL('../tests/fixtures/replay-level01.json', import.meta.url), 'utf8'),
).jumps;

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--disable-dev-shm-usage'],
});

const results = {};
for (const [name, options] of Object.entries({
  desktop: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 },
  'mobile-landscape': {
    viewport: { width: 844, height: 390 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  },
})) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  await page.evaluate((j) => window.__RHYTHM_DASH__.start('level01', j), jumps);
  await page.waitForTimeout(1000);
  const perf = await page.evaluate((ms) => window.__RHYTHM_DASH__.measurePerformance(ms), MS);
  const drift = await page.evaluate((ms) => window.__RHYTHM_DASH__.measureDrift(ms), 2000);
  results[name] = { perf, drift, errors };
  await context.close();
}
await browser.close();
console.log(JSON.stringify(results, null, 2));
