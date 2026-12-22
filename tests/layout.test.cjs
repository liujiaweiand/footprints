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
