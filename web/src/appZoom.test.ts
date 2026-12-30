import assert from "node:assert/strict";
import { test } from "node:test";
import { nextZoom, zoomKey } from "./appZoom";

test("zoom takes Command plus, equals, minus and zero without stealing modified shortcuts", () => {
  const command = { metaKey: true, ctrlKey: false, altKey: false, shiftKey: false };
  assert.equal(zoomKey({ ...command, key: "+", shiftKey: true }), "zoom-in");
  assert.equal(zoomKey({ ...command, key: "=" }), "zoom-in");
  assert.equal(zoomKey({ ...command, key: "-" }), "zoom-out");
  assert.equal(zoomKey({ ...command, key: "0" }), "zoom-reset");
  assert.equal(zoomKey({ ...command, key: "0", altKey: true }), null);
  assert.equal(zoomKey({ ...command, key: "+", ctrlKey: true }), null);
  assert.equal(zoomKey({ ...command, key: "=", metaKey: false }), null);
});

test("zoom steps are reversible through the upper stop and reset to 100%", () => {
  assert.equal(nextZoom(100, "zoom-in"), 110);
  assert.equal(nextZoom(70, "zoom-out"), 70);
  assert.equal(nextZoom(175, "zoom-in"), 175);
  assert.equal(nextZoom(nextZoom(170, "zoom-in"), "zoom-out"), 170);
  assert.equal(nextZoom(80, "zoom-reset"), 100);
});
