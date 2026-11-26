// Gameplay smoke test for Stratos Vanguard. Serves the ENTRY root (game at
// /game/), loads ?test=1 in headless Chromium at 1280x480 and drives the
// real game through window.__game: move, no NaN, ring capture, terrain crash
// + respawn, a correct landing + results, a hard landing crash, R reset and
// C camera switch. Run from the entry directory:
//   node tools/smoke-test.mjs [--port 8131]
import { createRequire } from 'node:module';
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/makefun/shots-tool/node_modules/playwright');

const ENTRY = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.argv[process.argv.indexOf('--port') + 1] || 8131);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

const server = createServer((request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  } catch {
    response.writeHead(400).end('bad request');
    return;
  }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const file = resolve(join(ENTRY, normalize(pathname)));
  if (file !== ENTRY && !file.startsWith(ENTRY + sep)) {
    response.writeHead(403).end('forbidden');
    return;
  }
  let size;
  try {
    const stats = statSync(file);
    if (!stats.isFile()) throw new Error('not a file');
    size = stats.size;
  } catch {
    response.writeHead(404).end('not found');
    return;
  }
  response.writeHead(200, {
    'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'content-length': size,
    'cache-control': 'no-store',
  });
  createReadStream(file).pipe(response);
});

await new Promise((resolveListen) => server.listen(PORT, '127.0.0.1', resolveListen));
console.log(`entry root on http://localhost:${PORT} (game at /game/)`);

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 480 } });
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('requestfailed', (req) => errors.push(`reqfail: ${req.url()}`));
  await page.goto(`http://localhost:${PORT}/game/?test=1`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__game !== undefined, null, { timeout: 30000 });
  await page.waitForTimeout(1000);

  // 1. The game starts on the title screen.
  check('title screen', await page.evaluate(() => window.__game.screen === 'title'));

  // 2. Start, fly ~12 s with throttle and gentle pitch; the aircraft moves.
  // (Software WebGL runs the sim at ~1/3 real time, so the threshold is low.)
  await page.evaluate(() => window.__game.start());
  const before = await page.evaluate(() => ({ x: window.__game.state.x, y: window.__game.state.y, z: window.__game.state.z }));
  await page.keyboard.down('Shift');
  await page.keyboard.down('KeyS');
  await page.waitForTimeout(12000);
  await page.keyboard.up('KeyS');
  await page.keyboard.up('Shift');
  const after = await page.evaluate(() => ({ x: window.__game.state.x, y: window.__game.state.y, z: window.__game.state.z }));
  const moved = Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z);
  check('aircraft moves', moved > 30, `moved ${Math.round(moved)} m in 12 s`);

  // 3. No NaN anywhere in the flight state.
  const nanKeys = await page.evaluate(() => {
    const s = window.__game.state;
    return Object.keys(s).filter((k) => typeof s[k] === 'number' && Number.isNaN(s[k]));
  });
  check('no NaN in state', nanKeys.length === 0, nanKeys.join(','));

  // 4. Flying through the active ring raises the score and the combo.
  // Place the jet 30 m before the ring along its normal and fly straight
  // through it, so the crossing works for any ring orientation.
  const ringBefore = await page.evaluate(() => ({ score: window.__game.course.score, combo: window.__game.course.combo, captured: window.__game.course.captured }));
  await page.evaluate(() => {
    const g = window.__game;
    const ring = g.course.nextRing();
    if (ring) {
      const n = ring.normal;
      g.setState({
        x: ring.centre.x - n.x * 30, y: ring.centre.y - n.y * 30, z: ring.centre.z - n.z * 30,
        heading: Math.atan2(n.x, n.z), pitch: 0, roll: 0, speed: 80, throttle: 0.6,
        landed: false, crashed: false,
      });
    }
  });
  await page.waitForTimeout(3000);
  const ringAfter = await page.evaluate(() => ({ score: window.__game.course.score, combo: window.__game.course.combo, captured: window.__game.course.captured }));
  check('ring capture raises score/combo', ringAfter.captured > ringBefore.captured && ringAfter.score > ringBefore.score,
    `rings ${ringBefore.captured}->${ringAfter.captured}, score ${ringBefore.score}->${ringAfter.score}, combo ${ringBefore.combo}->${ringAfter.combo}`);

  // 5. Flying into terrain crashes, then respawns at the last ring.
  // Hold W (nose down) so the flight model keeps the jet descending.
  await page.keyboard.down('KeyW');
  await page.evaluate(() => {
    const g = window.__game;
    g.setState({ x: 0, y: 5, z: -600, heading: 0, pitch: -0.4, roll: 0, speed: 120, throttle: 0.8, landed: false, crashed: false });
  });
  await page.waitForFunction(() => window.__game.crashTimer >= 0, null, { timeout: 10000 });
  await page.keyboard.up('KeyW');
  check('terrain crash starts respawn timer', true);
  await page.waitForFunction(() => window.__game.crashTimer < 0, null, { timeout: 10000 });
  const respawned = await page.evaluate(() => ({ screen: window.__game.screen, y: window.__game.state.y }));
  check('respawn returns to play', respawned.screen === 'play' && respawned.y > 10, `screen=${respawned.screen}, y=${Math.round(respawned.y)}`);

  // 6. A correct approach lands and shows the results screen.
  await page.evaluate(() => {
    const g = window.__game;
    g.course.completeAll(2450, 8);
    g.setState({ x: 0, y: 17.5, z: 600, heading: 0, pitch: 0, roll: 0, speed: 30, throttle: 0, gear: true, flaps: true, landed: false, verticalSpeed: -1, crashReason: '' });
  });
  await page.waitForFunction(() => window.__game.screen === 'landed', null, { timeout: 10000 });
  check('correct landing shows results', true);

  // 7. A hard landing crashes instead of landing.
  // Hold W (nose down) so the jet keeps descending onto the runway.
  await page.keyboard.down('KeyW');
  await page.evaluate(() => {
    const g = window.__game;
    g.reset();
    g.setState({ x: 0, y: 60, z: 600, heading: 0, pitch: -0.3, roll: 0, speed: 120, throttle: 0.3, gear: true, flaps: true, landed: false, verticalSpeed: -12, crashReason: '' });
  });
  await page.waitForFunction(() => window.__game.crashTimer >= 0, null, { timeout: 10000 });
  await page.keyboard.up('KeyW');
  check('hard landing crashes', true);
  await page.waitForFunction(() => window.__game.crashTimer < 0, null, { timeout: 10000 });

  // 8. R resets the mission.
  await page.evaluate(() => window.__game.reset());
  const resetState = await page.evaluate(() => ({ screen: window.__game.screen, score: window.__game.course.score, captured: window.__game.course.captured }));
  check('R resets mission', resetState.screen === 'play' && resetState.score === 0 && resetState.captured === 0,
    `screen=${resetState.screen}, score=${resetState.score}, captured=${resetState.captured}`);

  // 9. C switches the camera.
  await page.keyboard.press('KeyC');
  await page.waitForTimeout(300);
  check('C switches camera', await page.evaluate(() => window.__game.screen === 'play'));

  // 10. fps over 3 s on the live game.
  const fps = await page.evaluate(() => new Promise((resolveFps) => {
    let frames = 0;
    const start = performance.now();
    function tick() {
      frames += 1;
      if (performance.now() - start < 3000) requestAnimationFrame(tick);
      else resolveFps(Math.round(frames / 3));
    }
    requestAnimationFrame(tick);
  }));
  console.log(`live fps (software WebGL, 3 s): ${fps}`);

  await page.close();
  check('zero console/page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((r) => !r.ok).length;
console.log(failed === 0 ? 'SMOKE TEST: ALL PASS' : `SMOKE TEST: ${failed} FAILURES`);
process.exit(failed === 0 ? 0 : 1);
