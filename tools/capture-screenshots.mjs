// Capture the Stratos Vanguard screenshots with a real headless Chromium.
// Serves the ENTRY root (so the game loads from the sub-path /game/, as the
// brief requires), opens each ?shot= URL from shots.json at 1280x480, waits
// for window.__shotReady, and saves a JPEG. Also loads the game once inside
// an iframe and reports fps on the live game. Run from the entry directory:
//   node tools/capture-screenshots.mjs [--port 8130]
import { createRequire } from 'node:module';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/makefun/shots-tool/node_modules/playwright');

const ENTRY = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.argv[process.argv.indexOf('--port') + 1] || 8130);
const shots = JSON.parse(readFileSync(join(ENTRY, 'shots.json'), 'utf8'));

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

const IFRAME_TEST = `<!DOCTYPE html><html><body style="margin:0">
<iframe id="f" src="/game/" style="width:1280px;height:480px;border:0"></iframe>
</body></html>`;

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  if (url.pathname === '/iframe-test.html') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(IFRAME_TEST);
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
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

const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const requests = [];
try {
  for (const shot of shots) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 480 } });
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`${shot.name}: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`${shot.name}: PAGEERROR ${err.message}`));
    page.on('requestfailed', (req) => errors.push(`${shot.name}: REQFAIL ${req.url()}`));
    page.on('request', (req) => requests.push(`${shot.name}: ${req.url()}`));
    await page.goto(`http://localhost:${PORT}/game/${shot.query}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__shotReady === true, null, { timeout: 60000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(ENTRY, 'screenshots', shot.name), type: 'jpeg', quality: 90 });
    console.log(`shot ${shot.name} saved`);
    await page.close();
  }

  // Iframe load: the game must work embedded, from the sub-path.
  const iframePage = await browser.newPage({ viewport: { width: 1280, height: 480 } });
  iframePage.on('console', (msg) => { if (msg.type() === 'error') errors.push(`iframe: ${msg.text()}`); });
  iframePage.on('pageerror', (err) => errors.push(`iframe: PAGEERROR ${err.message}`));
  iframePage.on('request', (req) => requests.push(`iframe: ${req.url()}`));
  await iframePage.goto(`http://localhost:${PORT}/iframe-test.html`, { waitUntil: 'load' });
  await iframePage.waitForTimeout(2500);
  const iframeState = await iframePage.evaluate(() => {
    const f = document.getElementById('f');
    const doc = f.contentDocument;
    const c = doc ? doc.getElementById('game') : null;
    return { frameLoaded: !!f, hasCanvas: !!c, canvasW: c?.width ?? 0, canvasH: c?.height ?? 0 };
  });
  console.log('iframe load:', JSON.stringify(iframeState));
  await iframePage.close();

  // Live game + fps: title screen, start, fly, measure requestAnimationFrame rate.
  const page = await browser.newPage({ viewport: { width: 1280, height: 480 } });
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`live: ${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`live: PAGEERROR ${err.message}`));
  page.on('requestfailed', (req) => errors.push(`live: REQFAIL ${req.url()}`));
  page.on('request', (req) => requests.push(`live: ${req.url()}`));
  await page.goto(`http://localhost:${PORT}/game/`, { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  await page.keyboard.down('Shift');
  await page.waitForTimeout(2500);
  await page.keyboard.up('Shift');
  await page.keyboard.down('KeyS');
  await page.waitForTimeout(1200);
  await page.keyboard.up('KeyS');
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
  console.log(`live fps (software WebGL, 3s): ${fps}`);
  await page.close();

  console.log('--- requests ---');
  const external = requests.filter((r) => !r.includes(`localhost:${PORT}`) && !r.includes('data:') && !r.includes('blob:'));
  console.log(`total requests: ${requests.length}, external: ${external.length}`);
  for (const r of external) console.log('  EXTERNAL:', r);
  console.log('--- errors ---');
  if (errors.length === 0) console.log('none');
  for (const e of errors) console.log('  ', e);
} finally {
  await browser.close();
  server.close();
}
