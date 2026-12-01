import test from 'node:test';
import assert from 'node:assert/strict';
import { browserPlatform } from '../web/platform/browser.mjs';

test('concurrent session saves share database initialization and preserve invocation order', async () => {
  const requests = [], writes = [];
  globalThis.indexedDB = { open() { const request = {}; requests.push(request); return request; } };
  try {
    const platform = browserPlatform();
    await platform.adopt({ name: 'first.png' }, new Blob(['first']));
    const first = platform.saveSession({ edits: [1] });
    await platform.adopt({ name: 'second.png' }, new Blob(['second']));
    const second = platform.saveSession({ edits: [2] });
    assert.equal(requests.length, 1);
    requests[0].result = {
      transaction() {
        const tx = { objectStore: () => ({ put(record) { writes.push(record); } }) };
        queueMicrotask(() => tx.oncomplete());
        return tx;
      },
    };
    requests[0].onsuccess();
    await Promise.all([first, second]);
    assert.deepEqual(writes.map(({ name, state }) => [name, state.edits]), [
      ['first.png', [1]], ['second.png', [2]],
    ]);
    assert.equal(await writes[0].blob.text(), 'first');
    assert.equal(await writes[1].blob.text(), 'second');
  } finally { delete globalThis.indexedDB; }
});

test('browser storage initialization can recover after an opening failure', async () => {
  const requests = [];
  globalThis.indexedDB = { open() { const request = {}; requests.push(request); return request; } };
  try {
    const platform = browserPlatform();
    await platform.adopt({}, new Blob(['image']));
    const first = platform.saveSession({});
    requests[0].onerror();
    await assert.rejects(first, /storage is unavailable/);
    const second = platform.saveSession({});
    assert.equal(requests.length, 2);
    requests[1].result = {
      transaction() {
        const tx = { objectStore: () => ({ put() {} }) };
        queueMicrotask(() => tx.oncomplete());
        return tx;
      },
    };
    requests[1].onsuccess();
    await second;
  } finally { delete globalThis.indexedDB; }
});
