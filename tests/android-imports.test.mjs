import test from 'node:test';
import assert from 'node:assert/strict';
import { androidPlatform } from '../web/platform/android.mjs';

test('native descriptors arriving before editor startup are buffered and delivered once in order', () => {
  const previous = globalThis.window;
  globalThis.window = new EventTarget();
  try {
    const platform = androidPlatform();
    const port = { start() {} };
    const handshake = new Event('message');
    Object.assign(handshake, { data: 'snip-native-v1', ports: [port] });
    window.dispatchEvent(handshake); // Clears the bridge initialization timeout.
    const incoming = name => port.onmessage({ data: JSON.stringify({ event: 'import', payload: { name } }) });
    incoming('first'); incoming('second');
    const received = [];
    window.addEventListener('snap-import', ({ detail }) => received.push(detail.name));
    assert.deepEqual(received, []);
    platform.startImports();
    assert.deepEqual(received, ['first', 'second']);
    incoming('third');
    platform.startImports();
    assert.deepEqual(received, ['first', 'second', 'third']);
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});

test('native adoption registers ownership before saves and failed adoption preserves the prior source', async () => {
  const previous = globalThis.window;
  globalThis.window = new EventTarget();
  try {
    const platform = androidPlatform(), sent = [];
    const port = {
      start() {},
      postMessage(message) {
        const request = JSON.parse(message); sent.push(request);
        queueMicrotask(() => port.onmessage({ data: JSON.stringify({
          id: request.id,
          ...(request.payload.sourceId === 'missing' ? { error: 'Image unavailable' } : { payload: {} }),
        }) }));
      },
    };
    const handshake = new Event('message');
    Object.assign(handshake, { data: 'snip-native-v1', ports: [port] });
    window.dispatchEvent(handshake);
    await platform.adopt({ sourceId: 'first' });
    await platform.saveSession({ version: 1 });
    await assert.rejects(platform.adopt({ sourceId: 'missing' }), /Image unavailable/);
    await platform.saveSession({ version: 1 });
    await platform.release({ sourceId: 'rejected' });
    assert.deepEqual(sent.map(({ op, payload }) => [op, payload.sourceId]), [
      ['adoptSource', 'first'], ['saveSession', 'first'], ['adoptSource', 'missing'],
      ['saveSession', 'first'], ['releaseSource', 'rejected'],
    ]);
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});

test('read update ID survives Android adapter restart without browser storage', async () => {
  const previous = globalThis.window;
  globalThis.window = new EventTarget();
  let saved = '';
  function connect() {
    const platform = androidPlatform();
    const port = {
      start() {},
      postMessage(message) {
        const { id, op, payload } = JSON.parse(message);
        if (op === 'setNotesSeen') saved = payload.id;
        queueMicrotask(() => port.onmessage({ data: JSON.stringify({ id, payload: { seen: saved } }) }));
      },
    };
    const handshake = new Event('message');
    Object.assign(handshake, { data: 'snip-native-v1', ports: [port] });
    window.dispatchEvent(handshake);
    return platform;
  }
  try {
    const first = connect();
    assert.equal(await first.getNotesSeen(), '');
    await first.setNotesSeen('2026-11-30-01');
    const restarted = connect();
    assert.equal(await restarted.getNotesSeen(), '2026-11-30-01');
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});

test('Android source blobs reuse native PNG chunks without network access or encoding', async () => {
  const previous = globalThis.window;
  globalThis.window = new EventTarget();
  try {
    const platform = androidPlatform(), requests = [];
    const source = Uint8Array.from({ length: 65536 + 23 }, (_, index) => index % 251);
    let mode = 'valid';
    const port = { start() {}, postMessage(text) {
      const request = JSON.parse(text); requests.push(request);
      const { offset } = request.payload;
      let payload = { size: source.length, data: Buffer.from(source.slice(offset, offset + 65536)).toString('base64') };
      if (mode === 'empty') payload = { size: 0, data: '' };
      if (mode === 'short') payload.data = '';
      if (mode === 'changed' && offset) payload.size++;
      queueMicrotask(() => port.onmessage({ data: JSON.stringify({ id: request.id, ...(mode === 'error' ? { error: 'Image unavailable' } : { payload }) }) }));
    } };
    const handshake = new Event('message'); Object.assign(handshake, { data: 'snip-native-v1', ports: [port] }); window.dispatchEvent(handshake);
    const blob = await platform.sourceBlob({ sourceId: 'test-source' });
    assert.equal(blob.type, 'image/png');
    assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), source);
    assert.deepEqual(requests.map(r => [r.op, r.payload.sourceId, r.payload.offset]), [
      ['readSourceChunk', 'test-source', 0], ['readSourceChunk', 'test-source', 65536],
    ]);
    for (const value of ['empty', 'short', 'changed', 'error']) {
      mode = value;
      await assert.rejects(platform.sourceBlob({ sourceId: 'test-source' }), /invalid PNG size|incomplete PNG|Image unavailable/);
    }
  } finally {
    if (previous === undefined) delete globalThis.window; else globalThis.window = previous;
  }
});
