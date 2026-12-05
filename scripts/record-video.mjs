/**
 * Records a short 1280x720 gameplay clip of the deterministic replay.
 * The clip is silent (headless Chromium captures video only); the music is
 * verified separately through the audio clock checks.
 *
 *   node scripts/record-video.mjs http://127.0.0.1:4174/ <outDir>
 */
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const BASE = process.argv[2] || 'http://127.0.0.1:4174/';
const OUT = process.argv[3] || '/workspace/downloads/pkpilot0024-poc';
const CHROME = join(homedir(), '.cache/ms-playwright/chromium-1254/chrome-linux64/chrome');
const REPO = new URL('..', import.meta.url).pathname;
const jumps = JSON.parse(
  readFileSync(join(REPO, 'tests/fixtures/replay-level01.json'), 'utf8'),
).jumps;

mkdirSync(join(OUT, 'video-raw'), { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--disable-dev-shm-usage'],
});
const context = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  recordVideo: { dir: join(OUT, 'video-raw'), size: { width: 1280, height: 720 } },
});
const page = await context.newPage();
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
await page.evaluate((j) => window.__RHYTHM_DASH__.start('level01', j), jumps);
await page.waitForTimeout(14000);
const snap = await page.evaluate(() => window.__RHYTHM_DASH__.getSnapshot());
await context.close();
await browser.close();
console.log(JSON.stringify({ status: snap.status, progress: snap.progress, sim: snap.simTimeSec }));
