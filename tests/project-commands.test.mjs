import test from 'node:test';
import assert from 'node:assert/strict';
import { Project, PROJECT_VERSION, flatten, replay } from '../web/editor/project.mjs';

function source(width = 16, height = 20) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([i % 251, i % 127, 31, 255], i);
  return { width, height, data };
}

test('named geometry and redaction commands preserve the version-1 wire format and pixels', () => {
  const input = source(10, 12), p = new Project(input);
  p.cut({ start: 1, end: 3, direction: 'horizontal' });
  p.cut({ start: 2, end: 4, direction: 'vertical' });
  p.crop({ left: 1, right: 7, top: 1, bottom: 9 });
  p.resize({ width: 3, height: 4 });
  const id = p.addBox({ x: 0, y: 0, w: 2, h: 2, color: '#123456' });
  assert.equal(id, 5);
  p.updateBox({ id, x: 1, y: 1, w: 1, h: 2, color: '#abcdef', texture: 4 });
  p.deleteBox(id);
  const records = [
    [1, 3, 0], [2, 4, 1], [1, 7, 2, 1, 9], [3, 4, 6],
    [0, 2, 3, 0, 2, 0xff123456 | 0, 5],
    [1, 2, 4, 1, 3, 0xffabcdef | 0, 5, 4], [5, 0, 5],
  ];
  assert.deepEqual(p.serialize(), { version: PROJECT_VERSION, edits: records, redo: [] });
  assert.deepEqual(flatten(p.frame), flatten(replay(input, records)));
});

test('named seam styles preserve default and custom colors for both cut directions', () => {
  for (const [direction, axis] of [['horizontal', 0], ['vertical', 1]]) {
    for (const [style, code] of [['paper-tear', 1], ['zigzag', 2], ['stitch', 3]]) {
      for (const color of [undefined, '#00ff7a']) {
        const input = source(24, 24), p = new Project(input);
        p.cut({ start: 8, end: 12, direction, style, color });
        const record = [8, 12, 7, axis, code, ...(color ? [0x00ff7a] : [])];
        assert.deepEqual(p.serialize().edits, [record]);
        assert.deepEqual(flatten(p.frame), flatten(replay(input, [record])));
      }
    }
  }
});

test('legacy cut, strip crop, black mask and rectangle records round-trip without rewriting', () => {
  const input = source(), edits = [[2, 5], [3, 9, 1, 1], [1, 5, 3, 2, 7], [1, 5, 2, 1, 12]];
  const redo = [[4, 8, 6], [0, 1, 0]];
  const p = new Project(input, edits, redo);
  assert.deepEqual(p.serialize(), { version: 1, edits, redo });
  assert(p.redo()); assert(p.redo());
  assert.deepEqual(flatten(p.frame), flatten(replay(input, [...edits, redo[1], redo[0]])));
  assert(p.undo()); assert(p.undo());
  assert.deepEqual(p.serialize(), { version: 1, edits, redo });
});

test('caller-owned source pixels, history records and serialized snapshots cannot change the project', () => {
  const input = source(), original = source();
  const edits = [[1, 3, 0]], redo = [[0, 1, 1]];
  const p = new Project(input, edits, redo), before = p.serialize();
  const expected = flatten(p.frame);
  input.width = 999; input.data.fill(0);
  edits[0].fill(0); edits.push([0, 10, 0]); redo[0].fill(0);
  assert.deepEqual(p.serialize(), before);
  assert.deepEqual(flatten(p.frame), expected);
  const snapshot = p.serialize();
  snapshot.edits[0].fill(-1); snapshot.redo[0].fill(-1); snapshot.edits.length = 0;
  assert.deepEqual(p.serialize(), before);
  assert(p.redo()); assert(p.undo()); assert(p.undo());
  assert.deepEqual(p.frame.data, original.data);
  assert.equal(p.source, undefined); assert.equal(p.edits, undefined);
  assert.equal(p.redoEdits, undefined); assert.equal(p.commit, undefined);
});

test('frame structure is immutable, borrowed pixels are stable, and copyFrame owns detached data', () => {
  const p = new Project(source());
  p.addBox({ x: 1, y: 2, w: 3, h: 4, color: '#000000' });
  const frame = p.frame, copied = p.copyFrame(), expected = flatten(frame);
  assert.equal(p.frame, frame); assert.equal(p.frame.data, frame.data);
  assert.throws(() => { p.frame = copied; }, TypeError);
  assert.throws(() => { frame.width = 1; }, TypeError);
  assert.throws(() => { frame.boxes[0].x = 10; }, TypeError);
  assert.throws(() => { frame.boxes.length = 0; }, TypeError);
  copied.data.fill(0); copied.boxes[0].x = 10;
  structuredClone(copied, { transfer: [copied.data.buffer] });
  assert.equal(copied.data.byteLength, 0);
  assert(frame.data.byteLength > 0);
  assert.deepEqual(flatten(p.frame), expected);
});

test('the import shell can explicitly transfer a fresh buffer without allocating another image', () => {
  const input = source(), p = new Project(input, [], [], { sourceOwnership: 'transfer' });
  assert.equal(p.frame.data, input.data);
  assert.throws(() => new Project(input, [], [], { sourceOwnership: 'unknown' }), /ownership/);
  // Caller must relinquish the transferred data; detached snapshots remain available.
  assert.notEqual(p.copyFrame().data, input.data);
});

test('history capabilities and revision change only after successful document transitions', () => {
  const p = new Project(source(8, 8));
  assert.equal(p.revision, 0); assert.equal(p.editCount, 0);
  assert.equal(p.canUndo, false); assert.equal(p.canRedo, false);
  assert.equal(p.undo(), false); assert.equal(p.redo(), false);
  assert.equal(p.revision, 0);
  p.resize({ width: 4, height: 4 });
  assert.equal(p.revision, 1); assert.equal(p.editCount, 1); assert(p.canUndo);
  p.undo(); assert.equal(p.revision, 2); assert(p.canRedo);
  const frame = p.frame;
  for (const invalid of [
    () => p.cut({ start: 0, end: 8, direction: 'horizontal' }),
    () => p.cut({ start: 1, end: 2, direction: 'diagonal' }),
    () => p.cut({ start: 1, end: 2, direction: 'vertical', style: '__proto__' }),
    () => p.cut({ start: 1, end: 2, direction: 'horizontal', style: 'zigzag', color: 'bad' }),
    () => p.crop({ left: 0.5, right: 4, top: 0, bottom: 4 }),
    () => p.crop({ left: 0, right: 9, top: 0, bottom: 4 }),
    () => p.resize({ width: 32769, height: 1 }),
    () => p.resize({ width: NaN, height: 1 }),
    () => p.deleteBox(999),
  ]) {
    const before = p.serialize();
    assert.throws(invalid);
    assert.equal(p.frame, frame); assert.equal(p.revision, 2);
    assert.deepEqual(p.serialize(), before); assert(p.canRedo);
  }
  p.redo(); assert.equal(p.revision, 3);
  p.undo(); assert.equal(p.revision, 4);
  assert.equal(p.addBox({ x: 0, y: 0, w: 2, h: 2, color: '#000000' }), p.editCount);
  assert.equal(p.revision, 5); assert.equal(p.canRedo, false);
});

test('malformed persisted operations and invalid sources are rejected at the import boundary', () => {
  for (const record of [[1, 1, 6, 4], [0, 1, 7, 0, 99], [0, 1, 99], [0, 1, 7, 0, 1, -1]])
    assert.throws(() => new Project(source(), [record]));
  for (const input of [null, {}, { width: 1, height: 1, data: 1000000000 },
    { width: -1, height: 1, data: new Uint8ClampedArray(4) },
    { width: 2, height: 1, data: new Uint8ClampedArray(4) }])
    assert.throws(() => new Project(input), /Invalid source image/);
});
