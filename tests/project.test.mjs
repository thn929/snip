import test from "node:test";
import assert from "node:assert/strict";
import {
  Project,
  flatten,
  replay,
  opaqueColor,
} from "../web/editor/project.mjs";
let seed = 83721;
function random(n) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed % n;
}
const color = () =>
  ["#000000", "#ffffff", "#808080", "#dc2626", "#facc15", "#2563eb"][random(6)];
function fixture(w, h) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = random(256);
    data[i + 1] = random(256);
    data[i + 2] = random(256);
    data[i + 3] = 255;
  }
  return { width: w, height: h, data };
}
function grid(source) {
  return Array.from({ length: source.height }, (_, y) =>
    Array.from({ length: source.width }, (_, x) =>
      Array.from(
        source.data.slice(
          (y * source.width + x) * 4,
          (y * source.width + x + 1) * 4,
        ),
      ),
    ),
  );
}
function mask(w, h, box) {
  return Array.from({ length: h }, (_, y) =>
    Array.from(
      { length: w },
      (_, x) =>
        x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h,
    ),
  );
}
function composed(base, boxes) {
  const output = base.map((row) => row.map((pixel) => pixel.slice()));
  for (const box of boxes) {
    const c = opaqueColor(box.color);
    for (let y = 0; y < output.length; y++)
      for (let x = 0; x < output[0].length; x++)
        if (box.mask[y][x])
          output[y][x] = [(c >>> 16) & 255, (c >>> 8) & 255, c & 255, 255];
  }
  return new Uint8ClampedArray(output.flat(2));
}
const geometry = (g, op) => {
  const type = op[2] || 0,
    keep = op[3] === 1;
  if (type === 2)
    return g.slice(op[3], op[4]).map((row) => row.slice(op[0], op[1]));
  if (type === 1)
    return g.map((row) =>
      keep
        ? row.slice(op[0], op[1])
        : [...row.slice(0, op[0]), ...row.slice(op[1])],
    );
  return keep
    ? g.slice(op[0], op[1])
    : [...g.slice(0, op[0]), ...g.slice(op[1])];
};
let comparedPixels = 0;
test("randomized editing agrees with an independent pixel-and-mask grid", () => {
  for (let trial = 0; trial < 160; trial++) {
    const source = fixture(23, 31),
      project = new Project(source),
      original = source.data.slice();
    let base = grid(source),
      boxes = [];
    for (let step = 0; step < 35; step++) {
      const w = base[0].length,
        h = base.length,
        choice = random(8);
      if (choice < 2 || (!boxes.length && choice < 5)) {
        const x = random(w),
          y = random(h),
          box = {
            x,
            y,
            w: 1 + random(w - x),
            h: 1 + random(h - y),
            color: color(),
            id: project.editCount + 1,
          };
        project.addBox(box);
        boxes.push({ ...box, mask: mask(w, h, box) });
      } else if (choice === 2 || choice === 3) {
        const i = random(boxes.length),
          old = boxes[i];
        const x = random(w),
          y = random(h),
          box = {
            ...old,
            x,
            y,
            w: 1 + random(w - x),
            h: 1 + random(h - y),
            color: color(),
          };
        project.updateBox(box);
        boxes[i] = { ...box, mask: mask(w, h, box) };
      } else if (choice === 4) {
        const i = random(boxes.length);
        project.deleteBox(boxes[i].id);
        boxes.splice(i, 1);
      } else {
        let op;
        if (choice === 5) {
          const x = random(w),
            y = random(h);
          op = [x, x + 1 + random(w - x), 2, y, y + 1 + random(h - y)];
        } else {
          const vertical = choice === 6,
            extent = vertical ? w : h,
            keep = random(2) === 0;
          if (extent === 1 && !keep) continue;
          const start = random(extent);
          let end = start + 1 + random(extent - start);
          if (!keep && end - start === extent) end--;
          op = keep
            ? [start, end, vertical ? 1 : 0, 1]
            : [start, end, vertical ? 1 : 0];
        }
        if (op[2] === 2) {
          project.crop({ left: op[0], right: op[1], top: op[3], bottom: op[4] });
        } else if (op[3] === 1) {
          // Legacy strip-crop geometry is expressed as a rectangle by new commands.
          project.crop(op[2] === 1
            ? { left: op[0], right: op[1], top: 0, bottom: h }
            : { left: 0, right: w, top: op[0], bottom: op[1] });
        } else {
          project.cut({ start: op[0], end: op[1], direction: op[2] === 1 ? "vertical" : "horizontal" });
        }
        base = geometry(base, op);
        boxes = boxes
          .map((box) => ({ ...box, mask: geometry(box.mask, op) }))
          .filter((box) => box.mask.some((row) => row.some(Boolean)));
      }
      const actual = flatten(project.frame),
        expected = composed(base, boxes);
      assert.equal(actual.width, base[0].length);
      assert.equal(actual.height, base.length);
      assert.deepEqual(actual.data, expected, `trial ${trial}, step ${step}`);
      comparedPixels += actual.width * actual.height;
      assert.deepEqual(source.data, original, "Source never modified");
      const before = project.serialize();
      project.undo();
      assert(project.redo());
      assert.deepEqual(project.serialize(), before);
      assert.deepEqual(flatten(project.frame).data, expected);
    }
  }
  console.log(
    `Verified ${comparedPixels.toLocaleString()} pixels across randomized edit/undo/redo operations.`,
  );
});
test("legacy Android records migrate including both crop types and black masks", () => {
  const source = fixture(16, 20),
    ops = [
      [2, 5],
      [3, 9, 1, 1],
      [1, 5, 3, 2, 7],
      [1, 5, 2, 1, 12],
    ];
  const result = replay(source, ops);
  assert.equal(result.width, 4);
  assert.equal(result.height, 11);
  assert.equal(result.boxes[0].color, "#000000");
  const roundtrip = new Project(source, ops).serialize();
  assert.deepEqual(roundtrip.edits, ops);
  assert.deepEqual(
    flatten(new Project(source, roundtrip.edits).frame),
    flatten(result),
  );
});
test("redo survives serialization; new edits clear redo, selection has no model action", () => {
  const source = fixture(8, 8),
    p = new Project(source);
  p.cut({ start: 1, end: 3, direction: "horizontal" });
  p.undo();
  const state = p.serialize();
  const restored = new Project(source, state.edits, state.redo);
  assert(restored.redo());
  assert.equal(restored.frame.height, 6);
  restored.undo();
  restored.addBox({ x: 0, y: 0, w: 2, h: 3, color: "#dc2626" });
  assert.equal(restored.redo(), false);
  assert.equal(restored.canRedo, false);
});
test("opaque export replaces every selected pixel and leaves uncovered pixels intact", () => {
  const source = fixture(40, 60),
    p = new Project(source);
  p.addBox({ x: 5, y: 10, w: 25, h: 30, color: 0x00123456 });
  const result = flatten(p.frame);
  for (let y = 0; y < 60; y++)
    for (let x = 0; x < 40; x++) {
      const i = (y * 40 + x) * 4;
      assert.deepEqual(
        Array.from(result.data.slice(i, i + 4)),
        x >= 5 && x < 30 && y >= 10 && y < 40
          ? [18, 52, 86, 255]
          : Array.from(source.data.slice(i, i + 4)),
      );
    }
});
test("invalid edits are rejected atomically without clearing redo or mutating source", () => {
  const source = fixture(8, 8),
    p = new Project(source);
  p.cut({ start: 1, end: 3, direction: "horizontal" });
  p.undo();
  const before = p.serialize();
  for (const invalid of [
    () => p.cut({ start: 0, end: 8, direction: "horizontal" }),
    () => p.cut({ start: -1, end: 4, direction: "horizontal" }),
    () => p.crop({ left: 0, right: 8, top: 0, bottom: 0 }),
    () => p.addBox({ x: 0, y: 0, w: 9, h: 4, color: "#000000" }),
    () => p.deleteBox(99),
  ]) assert.throws(invalid);
  assert.deepEqual(p.serialize(), before);
  assert(p.redo());
});
