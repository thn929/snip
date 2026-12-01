import test from "node:test";
import assert from "node:assert/strict";
import { edgeSnapTarget, releaseVelocity } from "../web/editor/edge-snap.mjs";

test("quick outward flicks snap near the appropriate image edge", () => {
  assert.equal(edgeSnapTarget(0.12, 400, -0.8, 0), 0);
  assert.equal(edgeSnapTarget(0.88, 400, 0.8, 1), 1);
  assert.equal(edgeSnapTarget(0.9, 800, 1.2, 1), 1);
});
test("slow, inward, distant and already-finished movements stay precise", () => {
  assert.equal(edgeSnapTarget(0.02, 400, -0.3, 0), null);
  assert.equal(edgeSnapTarget(0.98, 400, 0.64, 1), null);
  assert.equal(edgeSnapTarget(0.95, 400, -1.2, 1), null);
  assert.equal(edgeSnapTarget(0.5, 400, 2, 1), null);
  assert.equal(edgeSnapTarget(1, 400, 1, 1), null);
  assert.equal(edgeSnapTarget(0.7, 100, 2, 1), null);
});
test("velocity uses recent screen movement; holding before release cancels a flick", () => {
  const fast = [
    { x: 0, y: 200, time: 0 },
    { x: 0, y: 160, time: 30 },
    { x: 0, y: 120, time: 60 },
    { x: 0, y: 120, time: 65 },
  ];
  assert.ok(releaseVelocity(fast, 65).y < -0.65);
  assert.deepEqual(
    releaseVelocity([...fast, { x: 0, y: 120, time: 220 }], 220),
    { x: 0, y: 0 },
  );
  assert.equal(
    edgeSnapTarget(
      0.1,
      400,
      releaseVelocity(
        [
          { x: 0, y: 100, time: 0 },
          { x: 0, y: 90, time: 70 },
        ],
        70,
      ).y,
      0,
    ),
    null,
  );
});
test("screen-space zones do not accidentally snap a far-away edge when zoomed", () => {
  assert.equal(edgeSnapTarget(0.95, 400, -1, 0), null);
  assert.equal(edgeSnapTarget(0.95, 4000, 1, 1), null);
});
