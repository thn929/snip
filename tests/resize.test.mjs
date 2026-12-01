import test from "node:test";
import assert from "node:assert/strict";
import { Project, flatten } from "../web/editor/project.mjs";
import { resizeFrame } from "../web/editor/resize.mjs";

test("bilinear resize uses pixel centers and premultiplied alpha", () => {
  const input = {
    width: 2,
    height: 2,
    data: new Uint8ClampedArray([
      255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255,
    ]),
  };
  assert.deepEqual([...resizeFrame(input, 1, 1).data], [128, 128, 128, 255]);
  const transparent = {
    width: 2,
    height: 1,
    data: new Uint8ClampedArray([255, 0, 0, 0, 0, 0, 255, 255]),
  };
  assert.deepEqual([...resizeFrame(transparent, 1, 1).data], [0, 0, 255, 128]);
  assert.deepEqual(
    [...resizeFrame(input, 4, 4).data.slice(0, 4)],
    [255, 0, 0, 255],
  );
});
test("resized redactions cover every contributing hidden source pixel", () => {
  const source = {
    width: 9,
    height: 8,
    data: new Uint8ClampedArray(9 * 8 * 4),
  };
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 9; x++) {
      const i = (y * 9 + x) * 4;
      source.data[i + 3] = 255;
      if (x >= 3 && x < 6 && y >= 2 && y < 5) source.data[i] = 255;
    }
  const p = new Project(source);
  p.addBox({ x: 3, y: 2, w: 3, h: 3, color: "#0000ff" });
  for (const [w, h] of [
    [3, 3],
    [5, 4],
    [12, 11],
    [18, 16],
    [31, 28],
  ]) {
    const frame = resizeFrame(p.frame, w, h),
      out = flatten(frame);
    assert.equal(frame.boxes[0].id, 1);
    for (let i = 0; i < out.data.length; i += 4)
      assert.equal(
        out.data[i],
        0,
        "Hidden red source pixels must never bleed around the resized mask",
      );
    for (const box of frame.boxes)
      for (let y = box.y; y < box.y + box.h; y++)
        for (let x = box.x; x < box.x + box.w; x++) {
          const i = (y * w + x) * 4;
          assert.deepEqual([...out.data.slice(i, i + 4)], [0, 0, 255, 255]);
        }
  }
});
test("mixed resize/cut/crop/box edits undo exactly and restore after serialization", () => {
  const source = {
    width: 8,
    height: 8,
    data: new Uint8ClampedArray(8 * 8 * 4),
  };
  for (let i = 0; i < 64; i++) source.data.set([i, 255 - i, 32, 255], i * 4);
  const original = source.data.slice(),
    p = new Project(source);
  p.cut({ start: 2, end: 4, direction: "horizontal" });
  p.addBox({ x: 2, y: 1, w: 3, h: 3, color: "#dc2626" });
  const before = flatten(p.frame);
  p.resize({ width: 12, height: 9 });
  p.crop({ left: 1, right: 11, top: 1, bottom: 8 });
  p.cut({ start: 1, end: 3, direction: "vertical" });
  p.resize({ width: 4, height: 4 });
  const final = flatten(p.frame);
  for (let i = 0; i < 4; i++) assert.equal(p.undo(), true);
  assert.deepEqual(flatten(p.frame), before);
  const saved = p.serialize(),
    restored = new Project(source, saved.edits, saved.redo);
  for (let i = 0; i < 4; i++) assert.equal(restored.redo(), true);
  assert.deepEqual(flatten(restored.frame), final);
  assert.deepEqual(source.data, original);
  restored.updateBox({ ...restored.frame.boxes[0], color: "#facc15" });
  assert.equal(restored.frame.boxes[0].color, "#facc15");
});
test("unsafe resize dimensions fail atomically without losing redo", () => {
  const p = new Project({
    width: 2,
    height: 2,
    data: new Uint8ClampedArray(16),
  });
  p.resize({ width: 4, height: 4 });
  p.undo();
  const before = p.serialize();
  for (const [width, height] of [[0, 1], [40000, 1], [10000, 10000]])
    assert.throws(() => p.resize({ width, height }));
  assert.throws(() => new Project(p.copyFrame(), [[1, 1, 6, 4]]));
  assert.deepEqual(p.serialize(), before);
});
