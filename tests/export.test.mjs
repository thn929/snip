import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultExportName, pngName } from '../web/platform/export-name.mjs';
import { browserPlatform } from '../web/platform/browser.mjs';
test('Save PNG names use local timestamps and preserve user names with a PNG extension', () => {
  assert.equal(defaultExportName(new Date(2026,10,29,9,4,5)), 'snip-2026-11-29-090405.png');
  assert.equal(pngName(' My edit.PNG '), 'My edit.png');
  assert.equal(pngName('../test'), '.._test.png');
});
test('Save As passes name and PNG type; writes and closes the chosen destination', async () => {
  let options, written, closed = false;
  const handle = {createWritable:async () => ({write:async (blob) => {written=blob},close:async () => {closed=true}})};
  globalThis.window = {showSaveFilePicker:(value) => {options=value;return Promise.resolve(handle)}};
  try {
    const platform=browserPlatform(), blob=new Blob(['PNG']);
    const pending=platform.prepareSave('snip-test.png');
    assert.equal(options.suggestedName,'snip-test.png');
    assert.deepEqual(options.types[0].accept,{'image/png':['.png']});
    assert.deepEqual(await platform.exportPng(blob,'save','snip-test.png',await pending),{saved:true});
    assert.equal(written,blob);assert(closed);
    window.showSaveFilePicker=() => Promise.reject(new DOMException('Canceled','AbortError'));
    await assert.rejects(platform.prepareSave('test.png'),{name:'AbortError'});
    delete window.showSaveFilePicker;
    assert.equal(platform.prepareSave('test.png'),null);
  } finally { delete globalThis.window; }
});

test('project destination survives PNG export; denied permission never creates a numbered copy', async () => {
  let pickers = 0, writes = 0, allowed = true;
  const handle = {
    requestPermission: async () => allowed ? 'granted' : 'denied',
    createWritable: async () => ({ write: async () => writes++, close: async () => {} }),
  };
  globalThis.window = { showSaveFilePicker: async () => { pickers++; return handle; } };
  try {
    const platform = browserPlatform(), blob = new Blob(['project']);
    const first = await platform.prepareProjectSave('project.snip');
    await platform.saveProject(blob, 'project.snip', first);
    await platform.exportPng(new Blob(['png']), 'save', 'image.png', { createWritable: handle.createWritable });
    assert.equal(await platform.prepareProjectSave('project.snip'), handle);
    assert.equal(pickers, 1);
    allowed = false;
    await assert.rejects(platform.prepareProjectSave('project.snip'), { name: 'NotAllowedError' });
    assert.equal(pickers, 1);
    assert.equal(writes, 2);
    await platform.adopt({ name: 'new.png' }, blob);
    await platform.prepareProjectSave('new.snip');
    assert.equal(pickers, 2);
  } finally { delete globalThis.window; }
});
