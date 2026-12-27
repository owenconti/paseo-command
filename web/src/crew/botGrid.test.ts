import assert from "node:assert/strict";
import { test } from "node:test";
import { BOT_COLS, botColumns } from "./botGrid";

test("narrow crew lists show the bots one per row", () => {
  assert.equal(botColumns(240, 4), 1);
  assert.equal(botColumns(300, 4), 1);
  assert.equal(botColumns(318, 4), 1);
});

test("medium crew lists show two columns", () => {
  assert.equal(botColumns(319, 4), 2);
  assert.equal(botColumns(340, 4), 2);
  assert.equal(botColumns(420, 4), 2);
  assert.equal(botColumns(470, 4), 2);
});

test("wide crew lists show three columns, never more", () => {
  assert.equal(botColumns(471, 4), 3);
  assert.equal(botColumns(480, 4), 3);
  assert.equal(botColumns(600, 9), BOT_COLS);
  assert.equal(botColumns(2000, 9), BOT_COLS);
});

test("fewer bots than fit fill the width between them", () => {
  assert.equal(botColumns(480, 1), 1);
  assert.equal(botColumns(480, 2), 2);
  assert.equal(botColumns(340, 2), 2);
  assert.equal(botColumns(300, 2), 1);
});

test("a measured grid width wins over the list's width", () => {
  // A classic scrollbar takes 15 px from a 480 px list: two columns, not three cramped ones.
  assert.equal(botColumns(480, 4, 448), 2);
  assert.equal(botColumns(480, 4, 463), 3);
  assert.equal(botColumns(0, 3), 1);
  assert.equal(botColumns(400, 0), 1);
});
