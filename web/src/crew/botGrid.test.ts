import assert from "node:assert/strict";
import { test } from "node:test";
import { BOT_COLS, botColumns } from "./botGrid";

test("narrow crew lists show the bots one per row", () => {
  assert.equal(botColumns(240, 4), 1);
  assert.equal(botColumns(300, 4), 1);
  assert.equal(botColumns(318, 4), 1);
});

test("wider crew lists show two columns", () => {
  assert.equal(botColumns(319, 4), 2);
  assert.equal(botColumns(340, 4), 2);
  assert.equal(botColumns(420, 4), 2);
  assert.equal(botColumns(470, 4), 2);
});

test("the widest crew lists still show two columns, never more", () => {
  assert.equal(BOT_COLS, 2);
  assert.equal(botColumns(471, 4), 2);
  assert.equal(botColumns(480, 4), 2);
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
  // A classic scrollbar takes 15 px from a 325 px list: one column, not two cramped ones.
  assert.equal(botColumns(325, 4), 2);
  assert.equal(botColumns(325, 4, 293), 1);
  assert.equal(botColumns(0, 3), 1);
  assert.equal(botColumns(400, 0), 1);
});
