import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { reusablePng } from '../web/editor/png-source.mjs';

const png = await readFile('web/assets/sample-feed.25afb6cd3091.png');
test('static PNG bytes are reused regardless of MIME label', async () => {
  const original = new Blob([png], { type: 'image/png' });
  assert.equal(await reusablePng(original), original);
  const mislabeled = new Blob([png], { type: 'image/jpeg' });
  const normalized = await reusablePng(mislabeled);
  assert.equal(normalized.type, 'image/png');
  assert.deepEqual(Buffer.from(await normalized.arrayBuffer()), png);
});

test('PNG labels alone, truncated chunks, missing pixels and animation control require normalization', async () => {
  assert.equal(await reusablePng(null), null);
  assert.equal(await reusablePng(new Blob(['not a png'], { type: 'image/png' })), null);
  assert.equal(await reusablePng(new Blob([png.subarray(0, 40)])), null);
  const ihdr = png.subarray(0, 33);
  const end = Buffer.alloc(12); end.write('IEND', 4);
  assert.equal(await reusablePng(new Blob([ihdr, end])), null);
  const animation = Buffer.alloc(20); animation.writeUInt32BE(8, 0); animation.write('acTL', 4);
  assert.equal(await reusablePng(new Blob([ihdr, animation, png.subarray(33)])), null);
});
