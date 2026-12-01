import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentOperations } from '../web/editor/document-operations.mjs';
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const tick = () => new Promise(resolve => setImmediate(resolve));

test('incoming images wait for startup and load/adopt/persist in arrival order', async () => {
  const busy = [], events = [], startup = deferred(), firstDecode = deferred();
  const operations = createDocumentOperations(value => busy.push(value));
  let document = null, source = null, saved;
  const boot = operations.run(async () => { await startup.promise; document = 'restored'; });
  const first = operations.run(async () => {
    events.push('first decode');
    await firstDecode.promise;
    source = 'first source'; document = 'first'; saved = [document, source];
  });
  const second = operations.run(() => {
    events.push('second decode');
    assert.deepEqual(saved, ['first', 'first source']);
    source = 'second source'; document = 'second'; saved = [document, source];
  });
  assert.deepEqual(events, []);
  startup.resolve(); await boot; await tick();
  assert.deepEqual(events, ['first decode']);
  assert.equal(document, 'restored');
  firstDecode.resolve(); await Promise.all([first, second]); await tick();
  assert.deepEqual(saved, ['second', 'second source']);
  assert.deepEqual(busy, [true, false]);
});

test('incoming import waits through export completion and confirms against the resulting document', async () => {
  const operations = createDocumentOperations(() => {}), save = deferred();
  let document = 'edited', dirty = true, exported;
  const exporting = operations.run(async () => {
    exported = document; await save.promise;
    assert.equal(document, 'edited'); dirty = false;
  });
  const importing = operations.run(() => {
    assert.equal(dirty, false); // A completed save removes the replacement warning.
    document = 'incoming'; dirty = true;
  });
  assert.equal(document, 'edited');
  save.resolve(); await Promise.all([exporting, importing]);
  assert.equal(exported, 'edited');
  assert.equal(document, 'incoming');
  assert.equal(dirty, true); // Export must not clear the incoming document's flag.
});

test('picker starts inside the original call and owns the document until selection completes', async () => {
  const operations = createDocumentOperations(() => {}), picker = deferred();
  let opened = false, imported = false;
  const selecting = operations.run(() => { opened = true; return picker.promise; });
  assert(opened);
  const incoming = operations.run(() => { imported = true; });
  assert.equal(imported, false);
  picker.resolve(); await Promise.all([selecting, incoming]);
  assert(imported);
});

test('failed and canceled operations release ownership and do not poison later imports', async () => {
  const busy = [], operations = createDocumentOperations(value => busy.push(value));
  const broken = operations.run(() => { throw new Error('Invalid image'); });
  const failure = assert.rejects(broken, /Invalid image/);
  const canceled = operations.run(() => null);
  let loaded = false;
  const incoming = operations.run(() => { loaded = true; });
  await Promise.all([failure, canceled, incoming]); await tick();
  assert(loaded);
  assert.deepEqual(busy, [true, false]);
  await operations.run(() => {}); await tick();
  assert.deepEqual(busy, [true, false, true, false]);
});

test('failed export keeps unsaved state available to a queued replacement decision', async () => {
  const busy = [], operations = createDocumentOperations(value => busy.push(value));
  const destination = deferred();
  let document = 'unsaved', dirty = true, asked = false;
  const exporting = operations.run(async () => {
    await destination.promise;
    dirty = false;
  });
  const failure = assert.rejects(exporting, /Destination unavailable/);
  const incoming = operations.run(() => {
    assert(dirty);
    asked = true;
    // The user declines replacing the unsaved document.
    return;
  });
  destination.reject(new Error('Destination unavailable'));
  await Promise.all([failure, incoming]);
  assert(asked);
  assert.equal(document, 'unsaved');
  assert(dirty);
  assert.deepEqual(busy, [true, false]);
});
