const test = require("node:test");
const assert = require("node:assert/strict");
const lib = require("../js/lib.js");

test("wallColumns distributes round-robin and returns exactly colCount columns", () => {
  const items = Array.from({ length: 10 }, (_, i) => i);
  const cols = lib.wallColumns(items, 4);
  assert.equal(cols.length, 4);
  assert.deepEqual(cols.map((c) => c.length), [3, 3, 2, 2]);
  assert.deepEqual(cols[0], [0, 4, 8]);
  assert.deepEqual(cols[1], [1, 5, 9]);
  assert.deepEqual(lib.wallColumns([1, 2], 4).map((c) => c.length), [1, 1, 0, 0]);
  assert.equal(lib.wallColumns([1, 2], 0).length, 1);
});

test("wallColumns treats counts below one as one column and handles empty items", () => {
  assert.deepEqual(lib.wallColumns([1, 2], 0), [[1, 2]]);
  assert.deepEqual(lib.wallColumns([1, 2, 3], -3), [[1, 2, 3]]);
  assert.deepEqual(lib.wallColumns([], 3), [[], [], []]);
  assert.deepEqual(lib.wallColumns([1, 2], 3), [[1], [2], []]);
});

test("wallCardMeta cycles shapes with a feature card every seventh photo", () => {
  const shapes = Array.from({ length: 7 }, (_, i) => lib.wallCardMeta(i).shape);
  assert.deepEqual(shapes, ["square", "portrait", "square", "landscape", "square", "portrait", "landscape"]);
  assert.deepEqual(Array.from({ length: 7 }, (_, i) => lib.wallCardMeta(i).feature), [false, false, true, false, false, false, false]);
  assert.deepEqual(Array.from({ length: 7 }, (_, i) => lib.wallCardMeta(i).weight), [116, 141, 128, 96, 116, 141, 96]);
  assert.deepEqual(lib.wallCardMeta(9), { shape: "square", feature: true, weight: 128 });
  assert.deepEqual(lib.wallCardMeta(-3), lib.wallCardMeta(0));
  assert.deepEqual(lib.wallCardMeta(2.9), lib.wallCardMeta(2));
  assert.deepEqual(lib.wallCardMeta("x"), lib.wallCardMeta(0));
});

test("masonryColumns matches round-robin for equal weights and balances weighted heights", () => {
  const items = Array.from({ length: 10 }, (_, i) => i);
  assert.deepEqual(lib.masonryColumns(items, 4), lib.wallColumns(items, 4));
  const cols = lib.masonryColumns(["a", "b", "c", "d", "e"], 2, [125, 100, 80, 125, 100]);
  assert.deepEqual(cols, [["a", "d"], ["b", "c", "e"]]);
});

test("masonryColumns handles invalid counts, weights and empty items", () => {
  assert.deepEqual(lib.masonryColumns([], 3), [[], [], []]);
  assert.deepEqual(lib.masonryColumns([1, 2], 0), [[1, 2]]);
  assert.deepEqual(lib.masonryColumns([1, 2, 3], 2, [NaN, 0, -5]), [[1, 3], [2]]);
  assert.deepEqual(lib.masonryColumns([1, 2, 3], 2, [4, 1, 1]), [[1], [2, 3]]);
});
