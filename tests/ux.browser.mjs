import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { chromium } from 'playwright';

let server, browser, origin;
const root = resolve('web');
before(async () => {
  server = createServer(async (req, res) => {
    const path = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
    if (!path.startsWith(root + '/')) { res.writeHead(403).end(); return; }
    try {
      const data = await readFile(path);
      res.writeHead(200, { 'Content-Type': ({ '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.woff2': 'font/woff2' })[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(data);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true, ...(process.env.SNIP_TEST_BROWSER === 'chromium' ? {} : { channel: process.env.SNIP_TEST_BROWSER || 'chrome' }) });
});
after(async () => { await browser?.close(); await new Promise(r => server?.close(r)); });

async function editor(t, width = 390, notes, firstVisit = false) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
  t.after(() => context.close());
  if (notes) await context.route('**/release-notes-data.mjs', route => route.fulfill({ contentType: 'text/javascript', body: 'export const releaseNotes = ' + JSON.stringify(notes) + ';' }));
  const page = await context.newPage(), errors = [];
  // Exercise the download path used on mobile; desktop Chrome's native Save As
  // picker requires manual interaction and doesn't emit a download event.
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  page.on('pageerror', e => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.goto(origin);
  await page.waitForFunction(() => window.Snip);
  await page.evaluate(() => Snip.ready);
  if (!firstVisit && await page.locator('#about').isVisible()) {
    await page.locator('#aboutClose').tap();
  }
  return page;
}
async function sample(page) {
  await page.locator('#emptySample').tap();
  await page.waitForFunction(() => Snip.state() && !document.querySelector('#open').disabled);
}

test('drawer reconciles content changes during settling and interrupted transitions', async t => {
  const page = await editor(t);
  const sizes = await page.evaluate(async () => {
    const { createToolDrawer } = await import('/tool-drawer.mjs');
    const drawer = document.createElement('div'), stack = document.createElement('div'), handle = document.createElement('button');
    drawer.style.cssText = 'height:0;overflow:hidden'; stack.className = 'drawer-stack'; stack.style.height = '100px';
    drawer.append(stack); document.body.append(drawer, handle);
    let moving;
    const controller = createToolDrawer({ drawer, handle, onChange() {}, onMotionChange(value) { moving = value; } });
    controller.sync('cut', true, true);
    await new Promise(r => setTimeout(r, 50));
    stack.style.height = '200px';
    await new Promise(r => setTimeout(r, 300));
    const changed = drawer.clientHeight;
    controller.sync('cut', false, true);
    controller.sync('resize', true, true);
    stack.style.height = '250px';
    await new Promise(r => setTimeout(r, 300));
    return { changed, interrupted: drawer.clientHeight, moving };
  });
  assert.deepEqual(sizes, { changed: 200, interrupted: 250, moving: false });
});

for (const width of [360, 390]) test(`mobile ${width}px: rapid switching, options, resizing and export remain usable`, async t => {
  const page = await editor(t, width);
  await sample(page);
  for (let i = 0; i < 8; i++) for (const mode of ['redact', 'resize', 'cut', 'crop'])
    await page.locator(`[data-mode="${mode}"]`).tap();
  await page.locator('[data-mode="cut"]').tap();
  await page.locator('[data-dir="vertical"]').tap();
  await page.locator('[data-cut-style="2"]').tap();
  assert.equal(await page.evaluate(() => Snip.state().direction), 'vertical');
  assert.equal(await page.evaluate(() => Snip.state().cutStyle), 2);
  await page.locator('[data-mode="redact"]').tap();
  await page.locator('[data-texture="5"]').tap();
  const color = page.locator('#redactOptions [data-color]').nth(2);
  await color.tap();
  assert.equal(await page.evaluate(() => Snip.state().redactTexture), 5);
  assert.equal(await page.evaluate(() => Snip.state().redactColor), await color.getAttribute('data-color'));
  await page.locator('[data-mode="resize"]').tap();
  await page.locator('[data-resize-percent="50"]').tap();
  await page.locator('[data-mode="crop"]').tap();
  await page.locator('[data-mode="resize"]').tap();
  await page.waitForFunction(() => !!document.querySelector('#resizePreview').dataset.bytes);
  assert.equal(await page.locator('#resizePercent').textContent(), '50%');
  assert.equal(await page.locator('#apply').isEnabled(), true);
  const original = await page.locator('#canvas').evaluate(e => ({ width: e.width, height: e.height }));
  await page.locator('#apply').tap();
  assert.deepEqual(await page.locator('#canvas').evaluate(e => ({ width: e.width, height: e.height })), { width: Math.round(original.width / 2), height: Math.round(original.height / 2) });
  await page.locator('#undo').tap();
  assert.equal(await page.locator('#canvas').evaluate(e => e.width), original.width);
  await page.locator('#redo').tap();
  await page.locator('#menuOpen').tap();
  await page.locator('#export').tap();
  const download = page.waitForEvent('download');
  await page.locator('#save').tap();
  assert.equal((await download).suggestedFilename().endsWith('.png'), true);
  await page.evaluate(() => Snip.flush());
  await page.reload(); await page.waitForFunction(() => window.Snip); await page.evaluate(() => Snip.ready);
  assert.equal(await page.locator('#canvas').evaluate(e => e.width), Math.round(original.width / 2));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
});

test('long screenshot: restore avoids PNG re-encoding and cut avoids synchronous PNG encoding', async t => {
  const page = await editor(t);
  await page.addInitScript(() => {
    window.audit = { syncPng: 0, asyncPng: 0, longTasks: [] };
    for (const [method, counter] of [['toDataURL', 'syncPng'], ['toBlob', 'asyncPng']]) {
      const original = HTMLCanvasElement.prototype[method];
      HTMLCanvasElement.prototype[method] = function (...args) { audit[counter]++; return original.apply(this, args); };
    }
    new PerformanceObserver(list => audit.longTasks.push(...list.getEntries().map(e => Math.round(e.duration)))).observe({ type: 'longtask', buffered: true });
  });
  const fixture = await page.evaluate(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 1440; canvas.height = 6400;
    const ctx = canvas.getContext('2d');
    for (let y = 0; y < canvas.height; y += 20) {
      ctx.fillStyle = `hsl(${y % 360} 50% 70%)`; ctx.fillRect(0, y, canvas.width, 20);
      ctx.fillStyle = '#222'; ctx.font = '24px sans-serif'; ctx.fillText('An example long mobile screenshot with text ' + y, 20, y + 20);
    }
    return [...new Uint8Array(await (await new Promise(r => canvas.toBlob(r))).arrayBuffer())];
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.locator('#file').setInputFiles({ name: 'audit.png', mimeType: 'image/png', buffer: Buffer.from(fixture) });
  await page.waitForFunction(() => Snip.state() && !document.querySelector('#open').disabled);
  await page.evaluate(() => Snip.flush());
  const start = Date.now();
  await page.reload(); await page.waitForFunction(() => window.Snip); await page.evaluate(() => Snip.ready);
  t.diagnostic(`Restored 9.2 MP screenshot in ${Date.now() - start} ms at 4x CPU slowdown.`);
  assert.equal(await page.evaluate(() => audit.asyncPng), 0);
  await page.evaluate(() => { audit.longTasks = []; });
  await page.locator('#apply').tap();
  await page.waitForFunction(() => !document.querySelector('.app').inert);
  assert.equal(await page.evaluate(() => audit.syncPng), 0);
  assert.equal(await page.locator('#canvas').evaluate(e => e.height), 5184);
  assert.equal(await page.locator('#undo').isEnabled(), true);
  assert.equal(await page.locator('.operation-overlay').count(), 0);
  t.diagnostic(`Cut long tasks (ms): ${JSON.stringify(await page.evaluate(() => audit.longTasks))}`);
});

test('first visit shows About before gesture guidance and remembers dismissal', async t => {
  const page = await editor(t, 390, undefined, true);
  assert.equal(await page.locator('#about').isVisible(), true);
  assert.equal(await page.locator('#gestureHint.is-visible').count(), 0);
  await page.locator('#aboutClose').tap();
  await sample(page);
  assert.equal(await page.locator('#gestureHint.is-visible').count(), 1);
  await page.reload();
  await page.waitForFunction(() => window.Snip);
  await page.evaluate(() => Snip.ready);
  assert.equal(await page.locator('#about').isVisible(), false);
});

test('first opening is remembered even if About was not dismissed', async t => {
  const page = await editor(t, 390, undefined, true);
  assert.equal(await page.locator('#about').isVisible(), true);
  await page.reload();
  await page.waitForFunction(() => window.Snip);
  await page.evaluate(() => Snip.ready);
  assert.equal(await page.locator('#about').isVisible(), false);
});

test('What’s new stays read after reload and newer bundled notes restore the dot', async t => {
  const notes = [{ id: '2026-11-30-01', date: 'November 30, 2026', changes: ['First update.'] }];
  const page = await editor(t, 390, notes);
  assert.equal(await page.locator('#menuOpen.has-release-notes').count(), 1);
  await page.locator('#menuOpen').tap();
  await page.locator('#releaseNotesOpen').tap();
  await page.waitForFunction(() => localStorage.getItem('snip.releaseNotes.seen') === '2026-11-30-01');
  await page.reload();
  await page.waitForFunction(() => window.Snip);
  await page.evaluate(() => Snip.ready);
  assert.equal(await page.locator('#menuOpen.has-release-notes').count(), 0);
  notes.unshift({ id: '2026-11-30-02', date: 'November 30, 2026', changes: ['New update.'] });
  await page.reload();
  await page.waitForFunction(() => window.Snip);
  await page.evaluate(() => Snip.ready);
  assert.equal(await page.locator('#menuOpen.has-release-notes').count(), 1);
});

test('About shows personal copy and credits on phones', async t => {
  const page = await editor(t);
  await page.locator('#menuOpen').tap();
  await page.locator('#aboutOpen').tap();
  await page.locator('#about[open]').waitFor();
  assert.match(await page.locator('#about').innerText(), /A toy tool I made for myself/);
  assert.equal(await page.locator('#about .settings-signature a').count(), 3);
  assert.equal(await page.locator('#settingsPanel a[href="https://tuan.fyi/"]').count(), 0);
  const bounds = await page.locator('#about').boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390);
  await page.locator('#aboutClose').tap();
  assert.equal(await page.locator('#about').isVisible(), false);
});

test('hamburger menu exposes sibling actions and closes for settings', async t => {
  const page = await editor(t);
  assert.equal(await page.locator('#open').isVisible(), false);
  await page.locator('#menuOpen').tap();
  assert.equal(await page.locator('#appMenu > button').count(), 5);
  assert.equal(await page.locator('#export').isDisabled(), true);
  assert.equal(await page.locator('#aboutOpen svg').count(), 1);
  await page.locator('#settingsOpen').tap();
  await page.locator('#settingsPanel[open]').waitFor();
  await page.locator('#appMenu').waitFor({ state: 'hidden' });
  await page.locator('#settingsClose').tap();
  await page.locator('#emptySample').tap();
  await page.waitForFunction(() => Snip.state() && !document.querySelector('#open').disabled);
  await page.locator('#menuOpen').tap();
  assert.equal(await page.locator('#export').isDisabled(), false);
  await page.locator('#export').tap();
  await page.locator('#exportSheet[open]').waitFor();
  await page.locator('#appMenu').waitFor({ state: 'hidden' });
});


test('crop presets lock pixel proportions through handle drags, swap, apply and undo on phones', async t => {
  const page = await editor(t, 390);
  await sample(page);
  await page.locator('[data-mode="crop"]').tap();
  await page.waitForTimeout(350);
  const ratio = () => page.locator('#selection').evaluate(el => el.offsetWidth / el.offsetHeight);
  for (const [preset, expected] of [['square', 1], ['4:3', 4/3], ['16:9', 16/9]]) {
    await page.locator(`[data-crop-ratio="${preset}"]`).tap();
    assert.ok(Math.abs(await ratio() - expected) < .02);
  }
  await page.locator('#cropSwap').tap();
  assert.ok(Math.abs(await ratio() - 9/16) < .02);
  for (const selector of ['.corner.br', '.edge.right', '.handle.last']) {
    const handle = page.locator('#selection ' + selector);
    if (!await handle.count()) continue;
    const box = await handle.boundingBox();
    await page.mouse.move(box.x + box.width/2, box.y + box.height/2);
    await page.mouse.down(); await page.mouse.move(box.x + 20, box.y - 30, { steps: 8 }); await page.mouse.up();
    assert.ok(Math.abs(await ratio() - 9/16) < .02);
  }
  await page.locator('#apply').tap();
  await page.waitForFunction(() => !document.querySelector('#undo').disabled);
  const size = await page.locator('#canvas').evaluate(el => [el.width, el.height]);
  assert.ok(Math.abs(size[0] - size[1] * 9/16) <= 1.1, JSON.stringify(size));
  await page.locator('#undo').tap();
  await page.locator('[data-crop-ratio="original"]').tap();
  const original = await page.locator('#canvas').evaluate(el => el.width / el.height);
  assert.ok(Math.abs(await ratio() - original) < .02);
  await page.locator('[data-crop-ratio="free"]').tap();
  assert.equal(await page.locator('#cropSwap').isDisabled(), true);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  assert.equal(overflow, false);
});

test('crop preset cycling and orientation swaps do not compound shrinkage', async t => {
  const page = await editor(t, 360);
  await sample(page);
  await page.locator('[data-mode="crop"]').tap();
  const bounds = () => page.locator('#selection').evaluate(el => [el.style.left, el.style.top, el.style.width, el.style.height].map(parseFloat));
  const initial = await bounds();
  await page.locator('[data-crop-ratio="4:3"]').tap();
  const landscape = await bounds();
  for (let i = 0; i < 4; i++) {
    await page.locator('#cropSwap').tap();
    await page.locator('#cropSwap').tap();
    assert.deepEqual(await bounds(), landscape);
    for (const preset of ['original', 'square', '16:9', '4:3'])
      await page.locator(`[data-crop-ratio="${preset}"]`).tap();
    assert.deepEqual(await bounds(), landscape);
  }
  await page.locator('[data-crop-ratio="free"]').tap();
  assert.deepEqual(await bounds(), initial);
});
