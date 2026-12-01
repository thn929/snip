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
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; window.showOpenFilePicker = undefined; });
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
  assert.equal(await page.locator('#mainMenu > button').count(), 6);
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

test('editable projects save, close, reopen with history and cancel safely on mobile', async t => {
  const page = await editor(t);
  await sample(page);
  await page.locator('#apply').tap();
  await page.waitForFunction(() => Snip.state()?.edits.length === 1 && !document.querySelector('#open').disabled);
  const original = await page.evaluate(() => Snip.state());
  await page.locator('#menuOpen').tap();
  await page.locator('#projectsOpen').tap();
  await page.locator('#closeProject').tap();
  await page.locator('#replaceImage[open]').waitFor();
  await page.locator('#replaceCancel').tap();
  assert.ok(await page.evaluate(() => Snip.state()));
  await page.locator('#menuOpen').tap();
  await page.locator('#projectsOpen').tap();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#saveProject').tap();
  const download = await downloadPromise;
  assert.match(download.suggestedFilename(), /\.snip$/);
  const path = await download.path();
  await page.waitForFunction(() => !document.querySelector('#saveProject').disabled);
  await page.locator('#menuOpen').tap();
  await page.locator('#projectsOpen').tap();
  await page.locator('#closeProject').tap();
  await page.waitForFunction(() => Snip.state() === null);
  await page.reload();
  await page.waitForFunction(() => window.Snip);
  await page.evaluate(() => Snip.ready);
  assert.equal(await page.evaluate(() => Snip.state()), null);
  await page.locator('#projectFile').setInputFiles({ name: 'saved.snip', mimeType: 'application/x-snip', buffer: await readFile(path) });
  await page.waitForFunction(() => Snip.state()?.edits.length === 1 && !document.querySelector('#open').disabled);
  assert.deepEqual(await page.evaluate(() => Snip.state().edits), original.edits);
  await page.locator('#undo').tap();
  await page.waitForFunction(() => Snip.state().edits.length === 0);
  await page.locator('#menuOpen').tap();
  await page.locator('#projectsOpen').tap();
  await page.locator('#closeProject').tap();
  await page.locator('#replaceImage[open]').waitFor();
  // A canceled native save picker must leave both the document and prompt intact.
  await page.evaluate(() => { window.showSaveFilePicker = async () => { throw new DOMException('Canceled', 'AbortError'); }; });
  await page.locator('#replaceExport').tap();
  assert.ok(await page.evaluate(() => Snip.state()));
  assert.equal(await page.locator('#replaceImage').isVisible(), true);
  await page.locator('#replaceContinue').tap();
  await page.waitForFunction(() => Snip.state() === null);
});

test('project saves reuse one writable file after edits, reload and reopening', async t => {
  const page = await editor(t);
  await page.addInitScript(() => {
    window.projectPickerCount = 0;
    window.showSaveFilePicker = async () => {
      window.projectPickerCount++;
      return (await navigator.storage.getDirectory()).getFileHandle('project.snip', { create: true });
    };
    window.showOpenFilePicker = async () => [await (await navigator.storage.getDirectory()).getFileHandle('project.snip')];
  });
  await page.reload();
  await page.waitForFunction(() => window.Snip);
  await page.evaluate(() => Snip.ready);
  await sample(page);
  async function save() {
    await page.locator('#menuOpen').tap();
    await page.locator('#projectsOpen').tap();
    await page.locator('#saveProject').tap();
    await page.waitForFunction(() => !document.querySelector('#saveProject').disabled);
    await page.evaluate(() => Snip.flush());
  }
  async function contents() {
    return page.evaluate(async () => JSON.parse(await (await (await (await navigator.storage.getDirectory()).getFileHandle('project.snip')).getFile()).text()));
  }
  await save();
  assert.equal(await page.evaluate(() => projectPickerCount), 1);
  assert.equal((await contents()).state.edits.length, 0);
  await page.locator('#apply').tap();
  await page.waitForFunction(() => Snip.state().edits.length === 1 && !document.querySelector('#open').disabled);
  await save();
  assert.equal(await page.evaluate(() => projectPickerCount), 1);
  assert.equal((await contents()).state.edits.length, 1);
  await page.reload();
  await page.waitForFunction(() => window.Snip);
  await page.evaluate(() => Snip.ready);
  await page.locator('#undo').tap();
  await save();
  assert.equal(await page.evaluate(() => projectPickerCount), 0);
  assert.equal((await contents()).state.edits.length, 0);
  await page.locator('#menuOpen').tap();
  await page.locator('#projectsOpen').tap();
  await page.locator('#closeProject').tap();
  await page.waitForFunction(() => Snip.state() === null);
  await page.locator('#menuOpen').tap();
  await page.locator('#projectsOpen').tap();
  await page.locator('#openProject').tap();
  await page.waitForFunction(() => Snip.state() && !document.querySelector('#open').disabled);
  await page.locator('#apply').tap();
  await page.waitForFunction(() => Snip.state().edits.length === 1 && !document.querySelector('#open').disabled);
  await save();
  assert.equal(await page.evaluate(() => projectPickerCount), 0);
  assert.equal((await contents()).state.edits.length, 1);
  // Opening a different image must detach the previous project's destination.
  await page.locator('#file').setInputFiles('web/assets/sample-feed.25afb6cd3091.png');
  await page.waitForFunction(() => Snip.state()?.name === 'sample-feed.25afb6cd3091.png' && !document.querySelector('#open').disabled);
  await save();
  assert.equal(await page.evaluate(() => projectPickerCount), 1);
});

test('Projects submenu isolates file types and Save As switches the active destination', async t => {
  const page = await editor(t, 360);
  await sample(page);
  await page.evaluate(() => {
    window.picks = 0;
    window.cancelSave = false;
    window.showSaveFilePicker = async () => {
      if (window.cancelSave) throw new DOMException('Canceled', 'AbortError');
      return (await navigator.storage.getDirectory()).getFileHandle(`copy-${++window.picks}.snip`, {create:true});
    };
  });
  async function action(id) {
    await page.locator('#menuOpen').tap();
    await page.locator('#projectsOpen').tap();
    await page.locator(`#${id}`).tap();
    await page.waitForFunction(() => !document.querySelector('#saveProject').disabled);
    await page.evaluate(() => Snip.flush());
  }
  await page.locator('#menuOpen').tap();
  assert.equal(await page.locator('#open').innerText(), 'Open Image');
  assert.equal(await page.locator('#saveProject').isVisible(), false);
  await page.locator('#projectsOpen').tap();
  assert.deepEqual(await page.locator('#projectMenu button').allTextContents(), ['Projects', 'Open', 'Save', 'Save As', 'Close']);
  await page.locator('#projectsBack').tap();
  assert.equal(await page.locator('#open').isVisible(), true);
  await page.locator('#projectsOpen').tap();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#open').isVisible(), true);
  await page.locator('#menuOpen').tap();
  await action('saveProject');
  await page.locator('#apply').tap();
  await page.waitForFunction(() => Snip.state().edits.length === 1 && !document.querySelector('#open').disabled);
  await action('saveProjectAs');
  await page.locator('#undo').tap();
  await action('saveProject');
  assert.equal(await page.evaluate(() => picks), 2);
  const saved = await page.evaluate(async () => {
    const dir = await navigator.storage.getDirectory();
    return Promise.all([1,2].map(async n => JSON.parse(await (await (await dir.getFileHandle(`copy-${n}.snip`)).getFile()).text()).state.edits.length));
  });
  assert.deepEqual(saved, [0, 0]);
  await page.evaluate(() => { window.cancelSave = true; });
  await action('saveProjectAs');
  await page.locator('#redo').tap();
  await action('saveProject');
  assert.equal(await page.evaluate(() => picks), 2);
  assert.equal(await page.evaluate(async () => JSON.parse(await (await (await (await navigator.storage.getDirectory()).getFileHandle('copy-2.snip')).getFile()).text()).state.edits.length), 1);
  const before = await page.evaluate(() => Snip.state().edits);
  await page.locator('#file').setInputFiles({name:'wrong.snip',mimeType:'application/x-snip',buffer:Buffer.from('{}')});
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('Use Projects'));
  assert.deepEqual(await page.evaluate(() => Snip.state().edits), before);
  await page.locator('#projectFile').setInputFiles('web/assets/sample-feed.25afb6cd3091.png');
  await page.waitForFunction(() => document.querySelector('#toast').textContent === 'Choose a .snip project file.');
  assert.deepEqual(await page.evaluate(() => Snip.state().edits), before);
});

test('Open Image uses the image input even when project file access is available', async t => {
  const page = await editor(t);
  await page.evaluate(() => {
    window.projectOpens = 0;
    window.showOpenFilePicker = async () => { window.projectOpens++; throw new DOMException('Canceled', 'AbortError'); };
  });
  await page.locator('#menuOpen').tap();
  const first = page.waitForEvent('filechooser');
  await page.locator('#open').tap();
  const imagePicker = await first;
  assert.equal(await imagePicker.element().getAttribute('accept'), 'image/*');
  await imagePicker.setFiles([]);
  assert.equal(await page.evaluate(() => Snip.state()), null);
  const second = page.waitForEvent('filechooser');
  await page.locator('#empty').tap();
  await (await second).setFiles('web/assets/sample-feed.25afb6cd3091.png');
  await page.waitForFunction(() => Snip.state()?.name === 'sample-feed.25afb6cd3091.png' && !document.querySelector('#open').disabled);
  assert.equal(await page.evaluate(() => projectOpens), 0);
  await page.locator('#menuOpen').tap();
  await page.locator('#projectsOpen').tap();
  await page.locator('#openProject').tap();
  await page.locator('#replaceContinue').tap();
  await page.waitForFunction(() => projectOpens === 1 && !document.querySelector('#open').disabled);
  assert.equal(await page.evaluate(() => Snip.state().name), 'sample-feed.25afb6cd3091.png');
});

test('redaction taps and touch jitter deselect without creating boxes; drags still draw', async t => {
  const page = await editor(t);
  await sample(page);
  await page.locator('[data-mode="redact"]').tap();
  const rect = await page.locator('#canvas').boundingBox();
  const x = rect.x + rect.width * .25, y = rect.y + rect.height * .2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 35, y + 30, { steps: 6 });
  await page.mouse.up();
  assert.equal(await page.evaluate(() => Snip.state().edits.length), 1);
  assert.equal(await page.locator('#deleteBox').isEnabled(), true);
  const outside = { x: rect.x + rect.width * .75, y: rect.y + rect.height * .7 };
  await page.touchscreen.tap(outside.x, outside.y);
  assert.equal(await page.locator('#deleteBox').isEnabled(), false);
  assert.equal(await page.evaluate(() => Snip.state().edits.length), 1);
  await page.mouse.move(outside.x, outside.y);
  await page.mouse.down();
  await page.mouse.move(outside.x + 2, outside.y + 2);
  await page.mouse.up();
  assert.equal(await page.evaluate(() => Snip.state().edits.length), 1);
  await page.mouse.move(outside.x, outside.y);
  await page.mouse.down();
  await page.mouse.move(outside.x + 20, outside.y + 20, { steps: 5 });
  await page.mouse.up();
  assert.equal(await page.evaluate(() => Snip.state().edits.length), 2);
});
