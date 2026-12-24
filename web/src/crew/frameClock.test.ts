import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { frameAt } from "./frameClock";

test("work frames turn every 170 ms, drones every 250 ms", () => {
  assert.deepEqual(frameAt("work", 0), { index: 0, next: 170 });
  assert.deepEqual(frameAt("work", 520), { index: 3, next: 680 });
  assert.deepEqual(frameAt("work", 690), { index: 0, next: 850 });
  assert.deepEqual(frameAt("drone", 260), { index: 1, next: 500 });
});

test("an idle robot blinks near the end of each 3.4 s cycle", () => {
  assert.deepEqual(frameAt("blink", 100), { index: 0, next: 3060 });
  assert.deepEqual(frameAt("blink", 3100), { index: 1, next: 3230 });
  assert.deepEqual(frameAt("blink", 3300), { index: 0, next: 3400 + 3060 });
});

test("Crew's CSS keeps its animations cheap in WebKit", () => {
  const css = readFileSync(new URL("./crew.css", import.meta.url), "utf8");
  // steps() keeps WebKit restyling every display frame; a clipped moving gradient repaints its text every frame.
  assert.doesNotMatch(css, /steps\(/);
  assert.doesNotMatch(css, /background-clip:\s*text/);
  assert.doesNotMatch(css, /infinite reverse/);
});
