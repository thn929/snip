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
  assert.equal(await page.locator('#mainMenu > button:visible').count(), 6);
  assert.equal(await page.locator('#appUpdateOpen').isVisible(), false);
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
  await page.locator('#file').setInputFiles('web/assets/sample-feed.71105ee7f1ef.png');
  await page.waitForFunction(() => Snip.state()?.name === 'sample-feed.71105ee7f1ef.png' && !document.querySelector('#open').disabled);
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
  await page.locator('#projectFile').setInputFiles('web/assets/sample-feed.71105ee7f1ef.png');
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
  await (await second).setFiles('web/assets/sample-feed.71105ee7f1ef.png');
  await page.waitForFunction(() => Snip.state()?.name === 'sample-feed.71105ee7f1ef.png' && !document.querySelector('#open').disabled);
  assert.equal(await page.evaluate(() => projectOpens), 0);
  await page.locator('#menuOpen').tap();
  await page.locator('#projectsOpen').tap();
  await page.locator('#openProject').tap();
  await page.locator('#replaceContinue').tap();
  await page.waitForFunction(() => projectOpens === 1 && !document.querySelector('#open').disabled);
  assert.equal(await page.evaluate(() => Snip.state().name), 'sample-feed.71105ee7f1ef.png');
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

test('Android loads and restores original PNG without encoding; project saving and PNG export still work', async t => {
  const page = await editor(t, 390);
  const png = (await readFile('web/assets/sample-feed.71105ee7f1ef.png')).toString('base64');
  await page.route('**/platform/index.mjs', route => route.fulfill({ contentType: 'text/javascript', body: `
    import { browserPlatform } from './browser.mjs';
    const storage = browserPlatform();
    export const platform = { ...storage, native: true,
      sample: async () => ({url: new URL('../assets/sample-feed.71105ee7f1ef.png', import.meta.url).href, name: 'Sample feed'}),
      sourceBlob: async descriptor => {
        window.nativeSourceReads++;
        if (descriptor.blob) return descriptor.blob;
        return new Blob([Uint8Array.from(atob("${png}"), char => char.charCodeAt(0))], {type: "image/png"});
      },
      prepareProjectSave: () => ({}),
      saveProject: async blob => { window.savedNativeProject = JSON.parse(await blob.text()); return {saved: true}; },
      exportPng: async blob => {
        const image = await createImageBitmap(blob);
        window.exportedNativePng = {width: image.width, height: image.height, type: blob.type}; image.close();
        return {saved: true};
      },
    };
  ` }));
  await page.addInitScript(() => {
    window.nativeSourceReads = 0; window.canvasEncodingAttempts = 0;
    const encode = HTMLCanvasElement.prototype.toBlob;
    window.allowExportEncoding = () => { HTMLCanvasElement.prototype.toBlob = encode; };
    HTMLCanvasElement.prototype.toBlob = () => { window.canvasEncodingAttempts++; throw new Error('Import must not encode a native PNG'); };
  });
  await page.reload(); await page.waitForFunction(() => window.Snip); await page.evaluate(() => Snip.ready);
  await sample(page); await page.evaluate(() => Snip.flush());
  assert.equal(await page.evaluate(() => window.canvasEncodingAttempts), 0);
  assert.equal(await page.evaluate(() => window.nativeSourceReads), 1);
  await page.locator('#apply').tap();
  await page.waitForFunction(() => Snip.state().edits.length === 1 && !document.querySelector('#open').disabled);
  await page.locator('#menuOpen').tap(); await page.locator('#projectsOpen').tap(); await page.locator('#saveProject').tap();
  await page.waitForFunction(() => window.savedNativeProject && !document.querySelector('#open').disabled);
  const saved = await page.evaluate(() => window.savedNativeProject);
  assert.deepEqual(Buffer.from(saved.image.slice(22), 'base64'), await readFile('web/assets/sample-feed.71105ee7f1ef.png'));
  assert.equal(saved.state.edits.length, 1);
  await page.evaluate(() => Snip.flush());
  await page.reload(); await page.waitForFunction(() => window.Snip); await page.evaluate(() => Snip.ready);
  assert.equal(await page.evaluate(() => Snip.state().edits.length), 1);
  assert.equal(await page.evaluate(() => window.canvasEncodingAttempts), 0);
  assert.equal(await page.evaluate(() => window.nativeSourceReads), 1);
  await page.evaluate(() => window.allowExportEncoding());
  await page.locator('#menuOpen').tap(); await page.locator('#export').tap(); await page.locator('#save').tap();
  await page.waitForFunction(() => window.exportedNativePng);
  const exported = await page.evaluate(() => window.exportedNativePng);
  assert.equal(exported.type, 'image/png'); assert.equal(exported.width, 724); assert.ok(exported.height < 2172);
});

test('web sample and fresh transparent PNG skip encoding and preserve projects, pixels and exports', async t => {
  const page = await editor(t, 360);
  const fixture = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 32; canvas.height = 24;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(10,80,150,0.4)'; ctx.fillRect(0, 0, 32, 24);
    ctx.fillStyle = '#b03355'; ctx.fillRect(12, 6, 16, 12);
    return { base64: canvas.toDataURL('image/png').split(',')[1], pixel: [...ctx.getImageData(0, 0, 1, 1).data] };
  });
  const block = () => {
    window.importEncodes = 0;
    const encode = HTMLCanvasElement.prototype.toBlob;
    window.allowExportEncoding = () => { HTMLCanvasElement.prototype.toBlob = encode; };
    HTMLCanvasElement.prototype.toBlob = () => { window.importEncodes++; throw new Error('Static PNG load must not encode'); };
  };
  await page.addInitScript(block); await page.evaluate(block);
  await sample(page); await page.evaluate(() => Snip.flush());
  assert.equal(await page.evaluate(() => window.importEncodes), 0);
  const png = Buffer.from(fixture.base64, 'base64');
  await page.locator('#file').setInputFiles({ name: 'transparent.png', mimeType: 'image/png', buffer: png });
  await page.waitForFunction(() => Snip.state()?.name === 'transparent.png' && !document.querySelector('#open').disabled);
  assert.equal(await page.evaluate(() => window.importEncodes), 0);
  assert.deepEqual(await page.locator('#canvas').evaluate(el => [...el.getContext('2d').getImageData(0, 0, 1, 1).data]), fixture.pixel);
  await page.locator('#apply').tap();
  await page.waitForFunction(() => Snip.state().edits.length === 1 && !document.querySelector('#open').disabled);
  const downloading = page.waitForEvent('download');
  await page.locator('#menuOpen').tap(); await page.locator('#projectsOpen').tap(); await page.locator('#saveProject').tap();
  const project = JSON.parse(await readFile(await (await downloading).path(), 'utf8'));
  assert.deepEqual(Buffer.from(project.image.slice(22), 'base64'), png);
  assert.equal(project.state.edits.length, 1);
  await page.evaluate(() => Snip.flush());
  await page.reload(); await page.waitForFunction(() => window.Snip); await page.evaluate(() => Snip.ready);
  assert.equal(await page.evaluate(() => window.importEncodes), 0);
  assert.equal(await page.evaluate(() => Snip.state().edits.length), 1);
  assert.deepEqual(await page.locator('#canvas').evaluate(el => [...el.getContext('2d').getImageData(0, 0, 1, 1).data]), fixture.pixel);
  await page.evaluate(() => window.allowExportEncoding());
  const exporting = page.waitForEvent('download');
  await page.locator('#menuOpen').tap(); await page.locator('#export').tap(); await page.locator('#save').tap();
  const exported = await readFile(await (await exporting).path());
  assert.equal(exported.readUInt32BE(16), 32); assert.ok(exported.readUInt32BE(20) < 24);
});

for (const mimeType of ['image/jpeg', 'image/png']) test(`web JPEG bytes (${mimeType} label) convert once, then restore without encoding`, async t => {
  const page = await editor(t);
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 16; canvas.height = 12;
    canvas.getContext('2d').fillRect(0, 0, 16, 12);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  });
  const track = () => {
    window.importEncodes = 0;
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function(...args) { window.importEncodes++; return encode.apply(this, args); };
  };
  await page.addInitScript(track); await page.evaluate(track);
  const name = mimeType === 'image/jpeg' ? 'photo.jpg' : 'mislabeled.png';
  await page.locator('#file').setInputFiles({ name, mimeType, buffer: Buffer.from(jpeg, 'base64') });
  await page.waitForFunction(name => Snip.state()?.name === name && !document.querySelector('#open').disabled, name);
  await page.evaluate(() => Snip.flush());
  assert.equal(await page.evaluate(() => window.importEncodes), 1);
  const stored = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('snip-editor', 1); request.onsuccess = () => resolve(request.result); request.onerror = reject; });
    const record = await new Promise((resolve, reject) => { const request = db.transaction('sessions').objectStore('sessions').get('current'); request.onsuccess = () => resolve(request.result); request.onerror = reject; });
    db.close(); return { type: record.blob.type, signature: [...new Uint8Array(await record.blob.slice(0, 8).arrayBuffer())] };
  });
  assert.equal(stored.type, 'image/png'); assert.deepEqual(stored.signature, [137,80,78,71,13,10,26,10]);
  await page.reload(); await page.waitForFunction(() => window.Snip); await page.evaluate(() => Snip.ready);
  assert.equal(await page.evaluate(() => window.importEncodes), 0);
  assert.equal(await page.evaluate(() => Snip.state().name), name);
});

test('slow encoding shows persistent feedback and clears on success and failure', async t => {
  const page = await editor(t);
  assert.equal(await page.locator('#processingStatus').isVisible(), false);
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 16; canvas.height = 12;
    const data = canvas.toDataURL('image/jpeg').split(',')[1];
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function(callback, ...args) {
      window.finishEncoding = (fail = false) => fail ? callback(null) : encode.call(this, callback, ...args);
    };
    return data;
  });
  for (const fail of [false, true]) {
    await page.locator('#file').setInputFiles({ name: 'slow.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') });
    await page.waitForFunction(() => typeof window.finishEncoding === 'function');
    await page.waitForFunction(() => !document.querySelector('#processingStatus').hidden);
    assert.equal(await page.locator('#open').isDisabled(), true);
    const bounds = await page.locator('#processingStatus').boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390);
    await page.waitForTimeout(900);
    assert.equal(await page.locator('#processingStatus').isVisible(), true);
    await page.evaluate(fail => { window.finishEncoding(fail); delete window.finishEncoding; }, fail);
    await page.waitForFunction(() => !document.querySelector('#open').disabled);
    assert.equal(await page.locator('#processingStatus').isVisible(), false);
    if (fail) assert.match(await page.locator('#toast').textContent(), /could not be stored/);
  }
});

test('24 MP tape drawing keeps live and committed texture canvases bounded', async t => {
  const page=await editor(t);
  const fixture=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=6000;c.height=4000;
    c.getContext('2d').fillRect(0,0,c.width,c.height);
    return c.toDataURL().split(',')[1];
  });
  await page.locator('#file').setInputFiles({name:'large.png',mimeType:'image/png',buffer:Buffer.from(fixture,'base64')});
  await page.waitForFunction(()=>Snip.state()&&!document.querySelector('#open').disabled);
  await page.locator('[data-mode="redact"]').tap();
  await page.locator('[data-texture="8"]').tap();
  await page.evaluate(()=>{
    window.textureCanvasSizes=[];
    const original=HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL=function(...args){
      textureCanvasSizes.push([this.width,this.height]);
      return original.apply(this,args);
    };
  });
  const rect=await page.locator('#canvas').boundingBox();
  await page.mouse.move(rect.x+rect.width*.1,rect.y+rect.height*.1);
  await page.mouse.down();
  await page.mouse.move(rect.x+rect.width*.9,rect.y+rect.height*.9,{steps:6});
  await page.mouse.up();
  const result=await page.evaluate(()=>({sizes:textureCanvasSizes,edits:Snip.state().edits}));
  assert.equal(result.edits.length,1);
  assert.equal(result.edits[0][7],8);
  assert(result.edits[0][1]-result.edits[0][0]>4000);
  assert(result.sizes.length>=2);
  for(const [w,h] of result.sizes) {
    assert(w*h<=262144,'committed tape preview stays within one MiB of RGBA pixels');
    assert(Math.max(w,h)<=2048);
  }
  assert(result.sizes.slice(0,-1).every(([w,h])=>w*h<=65536),'live drawing uses the smaller preview budget');
});

test('marker and tape resize as plain rectangles through orientation changes, then restore texture', async t => {
  for(const texture of [5,8]) {
    const page=await editor(t);
    await sample(page);
    await page.locator('[data-mode="redact"]').tap();
    await page.locator(`[data-texture="${texture}"]`).tap();
    const rect=await page.locator('#canvas').boundingBox();
    const x=rect.x+rect.width*.2,y=rect.y+rect.height*.12;
    await page.mouse.move(x,y);await page.mouse.down();
    await page.mouse.move(x+rect.width*.55,y+rect.height*.04,{steps:5});await page.mouse.up();
    const fill=page.locator('#boxFills .box-fill');
    assert.notEqual(await fill.evaluate(el=>el.style.backgroundImage),'none');
    let previousSeed;
    for(const [dx,dy] of [[.15,.2],[.6,.04]]) {
      previousSeed=await page.evaluate(()=>Snip.state().edits.at(-1)[8]);
      const handle=await page.locator('[data-box-corner="br"]').boundingBox();
      await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();
      await page.mouse.move(x+rect.width*dx,y+rect.height*dy,{steps:6});
      const live=await fill.evaluate(el=>({image:el.style.backgroundImage,color:el.style.backgroundColor,width:parseFloat(el.style.width),height:parseFloat(el.style.height)}));
      assert.equal(live.image,'none');assert.notEqual(live.color,'transparent');
      assert.equal(dx>dy,live.width>live.height);
      await page.mouse.up();
      const restored=await fill.evaluate(el=>({image:el.style.backgroundImage,width:parseFloat(el.style.width),height:parseFloat(el.style.height)}));
      assert.notEqual(restored.image,'none');
      assert(restored.width>live.width&&restored.height>live.height,'decorative overflow returns on release');
      if(texture===8) assert.notEqual(await page.evaluate(()=>Snip.state().edits.at(-1)[8]),previousSeed);
    }
    if(texture===8) {
      const resizedSeed=await page.evaluate(()=>Snip.state().edits.at(-1)[8]);
      const resizedImage=await fill.evaluate(el=>el.style.backgroundImage);
      await page.locator('#undo').tap();
      assert.equal(await page.evaluate(()=>Snip.state().edits.at(-1)[8]),previousSeed);
      await page.locator('#redo').tap();
      assert.equal(await page.evaluate(()=>Snip.state().edits.at(-1)[8]),resizedSeed);
      assert.equal(await fill.evaluate(el=>el.style.backgroundImage),resizedImage);
    }
    assert.equal(await page.evaluate(()=>Snip.state().edits.at(-1)[7]),texture);
  }
});

test('Android update opens the download directly from the badged menu or the notice', async t => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  t.after(() => context.close());
  await context.route('https://appassets.androidplatform.net/**', async route => {
    const { pathname } = new URL(route.request().url());
    const response = await route.fetch({ url: origin + pathname });
    await route.fulfill({ response });
  });
  const page = await context.newPage();
  await page.goto('https://appassets.androidplatform.net/');
  await page.waitForFunction(() => window.Snip);
  await page.evaluate(() => {
    const channel = new MessageChannel();
    window.updateBridge = channel.port1;
    window.updateRequests = [];
    channel.port1.onmessage = ({ data }) => {
      const { id, op } = JSON.parse(data);
      window.updateRequests.push(op);
      channel.port1.postMessage(JSON.stringify({ id, payload: { seen: op === 'getAboutSeen' } }));
    };
    window.postMessage('snip-native-v1', location.origin, [channel.port2]);
    return Snip.ready;
  });
  const menu = page.locator('#menuOpen');
  const update = page.getByRole('button', { name: 'Update available', includeHidden: true });
  const notice = page.getByRole('region', { name: 'App update' });
  assert.equal(await notice.isVisible(), false);
  const sendAvailability = available => page.evaluate(available => {
    window.updateBridge.postMessage(JSON.stringify({ event: 'appUpdate', payload: { available } }));
  }, available);
  await sendAvailability(true);
  await notice.waitFor();
  const bounds = await notice.boundingBox();
  assert.ok(Math.abs(bounds.x + bounds.width / 2 - 195) < 1);
  assert.match(await menu.getAttribute('class'), /has-app-update/);
  await notice.getByRole('button', { name: 'Later' }).tap();
  await notice.waitFor({ state: 'hidden' });
  assert.equal(await menu.evaluate(element => element === document.activeElement), true);
  await sendAvailability(true);
  await menu.tap();
  await update.waitFor();
  assert.equal(await notice.isVisible(), false);
  assert.equal(await update.locator('.release-dot').isVisible(), true);
  await update.tap();
  await page.waitForFunction(() => window.updateRequests.filter(op => op === 'openAppUpdate').length === 1);
  await notice.waitFor({ state: 'hidden' });
  assert.match(await menu.getAttribute('class'), /has-app-update/);
  await sendAvailability(false);
  await update.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => !document.querySelector('#menuOpen').classList.contains('has-app-update'));
  await sendAvailability(true);
  await notice.getByRole('button', { name: 'Update', exact: true }).tap();
  await page.waitForFunction(() => window.updateRequests.filter(op => op === 'openAppUpdate').length === 2);
  await notice.waitFor({ state: 'hidden' });
  await sendAvailability(false);
  await page.waitForFunction(() => !document.querySelector('#menuOpen').classList.contains('has-app-update'));
  assert.doesNotMatch(await menu.getAttribute('class') || '', /has-app-update/);
});
