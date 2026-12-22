const test = require("node:test");
const assert = require("node:assert/strict");
const lib = require("../js/lib.js");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

test("thumbId keeps UUID shape and first 24 chars", () => {
  const id = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
  const thumb = lib.thumbId(id);
  assert.match(thumb, UUID_RE);
  assert.equal(thumb.slice(0, 24), id.slice(0, 24));
  assert.notEqual(thumb, id);
});

test("thumbId is an involution, so distinct ids map to distinct thumbs", () => {
  const ids = [
    "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
    "3f2504e0-4f89-41d3-9a0c-0305e82c3302",
    "00000000-0000-4000-8000-000000000000",
  ];
  const thumbs = ids.map(lib.thumbId);
  assert.equal(new Set(thumbs).size, ids.length);
  ids.forEach((id, i) => assert.equal(lib.thumbId(thumbs[i]), id));
});

test("thumbId rejects non-lowercase-UUID input", () => {
  assert.equal(lib.thumbId("not-a-uuid"), "");
  assert.equal(lib.thumbId(""), "");
  assert.equal(lib.thumbId("3F2504E0-4F89-41D3-9A0C-0305E82C3301"), "");
});
