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
