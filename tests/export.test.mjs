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
