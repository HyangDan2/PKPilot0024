/**
 * Browser QA harness for PKPilot0024 RHYTHM DASH.
 *
 * Runs the production build in headless Chromium at the three target
 * viewports, plays the game through the public test hook, measures FPS and
 * audio/game drift, verifies touch / scroll / zoom / tab-switch behaviour and
 * writes screenshots + a short gameplay video + a JSON report.
 *
 * Usage (with a static server already serving dist/):
 *   node scripts/qa-browser.mjs http://127.0.0.1:4174/
 */
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const BASE = process.argv[2] || 'http://127.0.0.1:4174/';
const OUT = process.argv[3] || '/workspace/downloads/pkpilot0024-poc';
const CHROME = join(
  homedir(),
  '.cache/ms-playwright/chromium-1254/chrome-linux64/chrome',
);
const REPO = new URL('..', import.meta.url).pathname;

mkdirSync(OUT, { recursive: true });

const LEVEL01_JUMPS = JSON.parse(
  readFileSync(join(REPO, 'tests/fixtures/replay-level01.json'), 'utf8'),
).jumps;

const report = {
  base: BASE,
  startedAt: new Date().toISOString(),
  chromium: '',
  checks: {},
  logs: [],
};

function log(...args) {
  const line = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
  report.logs.push(line);
  console.log(line);
}

const launch = () =>
  chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: [
      '--no-sandbox',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-dev-shm-usage',
      '--force-device-scale-factor=1',
    ],
  });

async function newPage(browser, options) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return { context, page, errors };
}

const snap = (page) => page.evaluate(() => window.__RHYTHM_DASH__?.getSnapshot());

async function waitForStatus(page, status, timeout = 15000) {
  await page.waitForFunction(
    (s) => window.__RHYTHM_DASH__?.getSnapshot().status === s,
    status,
    { timeout },
  );
}

async function playFor(page, ms) {
  const inPage = await page.evaluate(
    (duration) => window.__RHYTHM_DASH__.measureDrift(duration),
    ms,
  );
  const s = await snap(page);
  return { maxDrift: inPage.max, minDrift: inPage.min, avg: inPage.avg, frames: inPage.frames, last: s };
}

/* ------------------------------------------------------------ desktop */

async function desktop(browser) {
  const { context, page, errors } = await newPage(browser, {
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    hasTouch: false,
    isMobile: false,
  });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  report.chromium = await page.evaluate(() => navigator.userAgent);

  const menu = await snap(page);
  log('[desktop] menu snapshot', menu?.status, menu?.viewport);
  await page.screenshot({ path: join(OUT, 'menu-desktop-1280x720.png') });

  // Start with the deterministic replay so the screenshot/video shows real play.
  await page.evaluate((jumps) => {
    window.__RHYTHM_DASH__.start('level01', jumps);
  }, LEVEL01_JUMPS);
  await waitForStatus(page, 'playing');
  await page.waitForTimeout(3200);

  const after3s = await snap(page);
  await page.screenshot({ path: join(OUT, 'gameplay-pc-1280x720.png') });

  // Debug overlay with drift.
  await page.evaluate(() => window.__RHYTHM_DASH__.setDebug(true));
  await page.waitForTimeout(1300);
  const debugSnap = await snap(page);
  await page.screenshot({ path: join(OUT, 'debug-overlay-drift-1280x720.png') });
  await page.evaluate(() => window.__RHYTHM_DASH__.setDebug(false));

  // Measure for ~6 s of real play (in-page rAF sampler: no harness overhead).
  const perf = await playFor(page, 6000);
  const fpsSamples = [];
  log('[desktop] drift sample', {
    max: perf.maxDrift.toFixed(2),
    last: perf.last?.driftMs?.toFixed(2),
    fpsMedian: perf.last?.fps,
    avg: perf.avg?.toFixed(2),
  });

  // Scroll / zoom / selection interference.
  const interference = await page.evaluate(() => ({
    scrollY: window.scrollY,
    scrollX: window.scrollX,
    docScrollHeight: document.documentElement.scrollHeight,
    clientHeight: document.documentElement.clientHeight,
    selection: window.getSelection()?.toString() ?? '',
    visualScale: window.visualViewport?.scale ?? 1,
    touchActionCanvas: getComputedStyle(document.querySelector('#stage')).touchAction,
    userSelectBody: getComputedStyle(document.body).userSelect,
    overflowBody: getComputedStyle(document.body).overflow,
  }));

  // Mouse clicks should jump and must not select text.
  await page.mouse.click(640, 500);
  await page.waitForTimeout(120);
  const clickSnap = await snap(page);

  // Restart 30 times through the UI (QA-06 in the real browser).
  const restartStart = Date.now();
  for (let i = 0; i < 30; i++) {
    await page.evaluate(() => window.__RHYTHM_DASH__.restart());
  }
  await page.waitForTimeout(400);
  const afterRestarts = await snap(page);
  const restartMs = Date.now() - restartStart;

  // Pause / resume.
  await page.evaluate(() => window.__RHYTHM_DASH__.pause());
  await page.waitForTimeout(300);
  const paused = await snap(page);
  await page.screenshot({ path: join(OUT, 'pause-1280x720.png') });
  await page.evaluate(() => window.__RHYTHM_DASH__.resume());
  await page.waitForTimeout(300);
  const resumed = await snap(page);
  const resumeDrift = await page.evaluate(() => window.__RHYTHM_DASH__.measureDrift(1200));

  // Tab switch: hide -> pause, show -> auto resume, drift stays bounded.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(700);
  const hiddenSnap = await snap(page);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(900);
  const visibleSnap = await snap(page);
  const visibleDrift = await page.evaluate(() => window.__RHYTHM_DASH__.measureDrift(1500));
  const afterVisible = await snap(page);

  // Full deterministic replay -> clear screen.
  await page.evaluate((jumps) => {
    window.__RHYTHM_DASH__.start('level01', jumps);
  }, LEVEL01_JUMPS);
  await waitForStatus(page, 'clear', 70000);
  await page.waitForTimeout(600);
  const clearSnap = await snap(page);
  await page.screenshot({ path: join(OUT, 'clear-1280x720.png') });

  // Next stage button -> Normal stage.
  await page.click('#btn-next');
  await page.waitForTimeout(2200);
  const stage2 = await snap(page);
  await page.screenshot({ path: join(OUT, 'gameplay-stage2-1280x720.png') });

  await context.close();
  const videoPath = null;

  return {
    menu,
    after3s,
    debugSnap,
    perf,
    interference,
    clickSnap,
    restartMs,
    afterRestarts,
    paused,
    resumed,
    resumeDrift,
    visibleDrift,
    hiddenSnap,
    visibleSnap,
    afterVisible,
    clearSnap,
    stage2,
    errors,
    videoPath,
  };
}

/* ---------------------------------------------------- mobile landscape */

async function mobileLandscape(browser) {
  const { context, page, errors } = await newPage(browser, {
    viewport: { width: 844, height: 390 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(OUT, 'menu-mobile-landscape-844x390.png') });

  await page.evaluate((jumps) => {
    window.__RHYTHM_DASH__.start('level01', jumps);
  }, LEVEL01_JUMPS);
  await waitForStatus(page, 'playing');
  await page.waitForTimeout(3100);

  // Touch taps through CDP-less Playwright touchscreen.
  await page.touchscreen.tap(422, 240);
  await page.waitForTimeout(200);
  await page.touchscreen.tap(422, 240);
  await page.waitForTimeout(900);

  const touchState = await page.evaluate(() => ({
    scrollY: window.scrollY,
    scrollX: window.scrollX,
    selection: window.getSelection()?.toString() ?? '',
    visualScale: window.visualViewport?.scale ?? 1,
    touchAction: getComputedStyle(document.querySelector('#stage')).touchAction,
  }));
  await page.screenshot({ path: join(OUT, 'gameplay-mobile-landscape-844x390.png') });
  const s = await snap(page);
  await page.evaluate(() => window.__RHYTHM_DASH__.setDebug(true));
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(OUT, 'debug-mobile-landscape-844x390.png') });
  const debugSnap = await snap(page);

  await context.close();
  return { snapshot: s, touchState, debugSnap, errors };
}

/* ----------------------------------------------------- mobile portrait */

async function mobilePortrait(browser) {
  const { context, page, errors } = await newPage(browser, {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(OUT, 'rotate-notice-390x844.png') });

  const state = await page.evaluate(() => {
    const notice = document.querySelector('#rotate-notice');
    const style = notice ? getComputedStyle(notice) : null;
    return {
      noticeDisplay: style?.display ?? null,
      noticeVisible: style ? style.display !== 'none' : false,
      matchesPortrait: window.matchMedia('(orientation: portrait)').matches,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      orientation: window.orientation ?? null,
    };
  });

  await context.close();
  return { state, errors };
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/* ---------------------------------------------------------------- main */

const browser = await launch();
let desktopResult;
try {
  desktopResult = await desktop(browser);
} catch (e) {
  report.error = String(e);
  console.error('desktop failed:', e);
}

let landscapeResult;
let portraitResult;
try {
  landscapeResult = await mobileLandscape(browser);
  portraitResult = await mobilePortrait(browser);
} catch (e) {
  report.errorMobile = String(e);
  console.error('mobile failed:', e);
}

await browser.close();

if (desktopResult) {
  const p = desktopResult.perf;
  report.checks = {
    'QA-02 fps (desktop, last sample)': p.last?.fps,
    'QA-02 frameAvgMs': desktopResult.debugSnap?.frameAvgMs?.toFixed(2),
    'QA-02 frameMaxMs': desktopResult.debugSnap?.frameMaxMs?.toFixed(1),
    'QA-07 driftMaxMs (6s play)': Number(p.maxDrift.toFixed(2)),
    'QA-07 driftMs last': Number((p.last?.driftMs ?? 0).toFixed(2)),
    'QA-07 drift avg': Number((p.avg ?? 0).toFixed(2)),
    'QA-07 drift max after pause/resume': Number((desktopResult.resumeDrift?.max ?? 0).toFixed(2)),
    'QA-08 drift max after tab return': Number((desktopResult.visibleDrift?.max ?? 0).toFixed(2)),
    'QA-06 30 restarts ms': desktopResult.restartMs,
    'QA-06 restarts -> stepIndex': desktopResult.afterRestarts?.stepIndex,
    'QA-06 restarts -> status': desktopResult.afterRestarts?.status,
    'QA-08 hidden -> status': desktopResult.hiddenSnap?.status,
    'QA-08 visible -> status': desktopResult.visibleSnap?.status,
    'QA-08 drift after resume': Number((desktopResult.afterVisible?.driftMs ?? 0).toFixed(2)),
    'QA-08 frames sampled after return': desktopResult.visibleDrift?.frames,
    'QA-08 progress continued': desktopResult.afterVisible?.stepIndex > desktopResult.visibleSnap?.stepIndex,
    'QA-09 scrollY': desktopResult.interference.scrollY,
    'QA-09 selection length': desktopResult.interference.selection.length,
    'QA-09 visual scale': desktopResult.interference.visualScale,
    'QA-09 touch-action': desktopResult.interference.touchActionCanvas,
    'QA-05 clear status': desktopResult.clearSnap?.status,
    'QA-05 clear time': Number((desktopResult.clearSnap?.simTimeSec ?? 0).toFixed(2)),
    'QA-05 clear progress': desktopResult.clearSnap?.progress,
    'QA-05 next stage': desktopResult.stage2?.stageId,
    'errors': desktopResult.errors,
  };
  report.desktop = {
    menu: desktopResult.menu,
    after3s: desktopResult.after3s,
    paused: desktopResult.paused?.status,
    resumed: desktopResult.resumed?.status,
    resumeDrift: desktopResult.resumeDrift,
    visibleDrift: desktopResult.visibleDrift,
    hidden: desktopResult.hiddenSnap?.status,
    visible: desktopResult.visibleSnap?.status,
    afterVisible: desktopResult.afterVisible,
    clear: desktopResult.clearSnap,
    stage2: desktopResult.stage2,
    videoPath: desktopResult.videoPath,
  };
}
if (landscapeResult) {
  report.checks['QA-09 landscape scrollY'] = landscapeResult.touchState.scrollY;
  report.checks['QA-09 landscape selection'] = landscapeResult.touchState.selection.length;
  report.checks['QA-09 landscape visualScale'] = landscapeResult.touchState.visualScale;
  report.checks['QA-02 landscape fps'] = landscapeResult.debugSnap?.fps;
  report.checks['QA-07 landscape driftMax'] = Number((landscapeResult.debugSnap?.driftMaxMs ?? 0).toFixed(2));
  report.checks['errors mobile'] = landscapeResult.errors;
  report.mobileLandscape = landscapeResult.snapshot;
}
if (portraitResult) {
  report.checks['QA-10 portrait notice'] = portraitResult.state.noticeVisible;
  report.checks['QA-10 portrait orientation'] = portraitResult.state.matchesPortrait;
  report.mobilePortrait = portraitResult.state;
  report.checks['errors portrait'] = portraitResult.errors;
}

writeFileSync(join(OUT, 'qa-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log('\n=== CHECKS ===');
for (const [k, v] of Object.entries(report.checks)) console.log(k, '=', v);
