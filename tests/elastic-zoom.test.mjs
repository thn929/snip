import test from "node:test";
import assert from "node:assert/strict";
import { elasticScale, fitSpringProgress } from "../web/editor/elastic-zoom.mjs";

test("zoom resistance stays continuous at fit and bounded at extreme undershoot", () => {
  for (const fit of [0.05, 0.5, 2]) {
    assert.equal(elasticScale(fit, fit, 8), fit);
    assert.equal(elasticScale(fit * 2, fit, 8), fit * 2);
    assert.equal(elasticScale(100, fit, 8), 8);
    assert.ok(Math.abs(elasticScale(fit - 1e-8, fit, 8) - fit) < 1.1e-8);
    let previous = 0;
    for (let fraction = 0; fraction <= 1; fraction += 0.01) {
      const scale = elasticScale(fit * fraction, fit, 8);
      assert.ok(scale >= fit * 0.78 && scale <= fit);
      assert.ok(scale >= previous);
      previous = scale;
    }
  }
});

test("return spring approaches fit without overshooting the padded bounds", () => {
  assert.equal(fitSpringProgress(0), 0);
  let previous = 0;
  for (let elapsed = 0; elapsed <= 600; elapsed += 5) {
    const progress = fitSpringProgress(elapsed);
    assert.ok(progress >= previous && progress <= 1);
    previous = progress;
  }
  assert.equal(fitSpringProgress(600), 1);
  assert.equal(fitSpringProgress(1000), 1);
});
