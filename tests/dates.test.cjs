const test = require("node:test");
const assert = require("node:assert/strict");
const lib = require("../js/lib.js");

test("formatDate formats ISO dates and blanks", () => {
  assert.equal(lib.formatDate("2026-12-22"), "2026.12.22");
  assert.equal(lib.formatDate(""), "—");
  assert.equal(lib.formatDate(null), "—");
  assert.equal(lib.formatDate("not-a-date"), "—");
});

test("monthAge handles month boundaries", () => {
  assert.equal(lib.monthAge("2025-12-01", "2026-12-22"), "第 12 个月");
  assert.equal(lib.monthAge("2025-12-20", "2026-12-01"), "第 11 个月");
  assert.equal(lib.monthAge("2025-12-01", "2025-11-30"), "");
  assert.equal(lib.monthAge("", "2026-12-22"), "");
});

test("monthAge rejects invalid, future and unborn dates", () => {
  assert.equal(lib.monthAge("2025-01-01", "not-a-date"), "");
  assert.equal(lib.monthAge("2025-01-01", "2999-01-01"), "");
  assert.equal(lib.monthAge("2025-12-01", "2025-12-01"), "第 0 个月");
});

test("daysTogether counts birth day as day one", () => {
  assert.equal(lib.daysTogether("2026-12-21", "2026-12-22"), 2);
  assert.equal(lib.daysTogether("2026-12-22", "2026-12-22"), 1);
  assert.equal(lib.daysTogether("2025-12-01", "2026-12-01"), 366);
  assert.equal(lib.daysTogether("2026-12-23", "2026-12-22"), null);
  assert.equal(lib.daysTogether("", "2026-12-22"), null);
  assert.equal(lib.daysTogether("not-a-date", "2026-12-22"), null);
});
