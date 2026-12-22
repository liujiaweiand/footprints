const test = require("node:test");
const assert = require("node:assert/strict");
const lib = require("../js/lib.js");

test("parseTags splits on ASCII and full-width commas", () => {
  assert.deepEqual(lib.parseTags("走路, 户外，第一次 ,"), ["走路", "户外", "第一次"]);
  assert.deepEqual(lib.parseTags(""), []);
});

test("defaultPhotoTitle never returns empty text", () => {
  assert.equal(lib.defaultPhotoTitle("2026-12-22"), "2026.12.22 的照片");
  assert.equal(lib.defaultPhotoTitle(""), "照片");
  assert.equal(lib.defaultPhotoTitle(null), "照片");
});

test("stats counts records, milestones, diaries and all photos", () => {
  const records = [
    { kind: "milestone", media_paths: [] },
    { kind: "diary", media_paths: ["a", "b"] },
    { kind: "photo", media_paths: ["c"] },
  ];
  assert.deepEqual(lib.stats(records), { records: 3, milestones: 1, photos: 3, diaries: 1 });
  assert.deepEqual(lib.stats([{ kind: "milestone" }]), { records: 1, milestones: 1, photos: 0, diaries: 0 });
  assert.deepEqual(lib.stats([]), { records: 0, milestones: 0, photos: 0, diaries: 0 });
});

test("validateUploadBatch rejects too many files and non-image files", () => {
  const img = (n) => ({ name: "p" + n + ".jpg", type: "image/jpeg" });
  const res31 = lib.validateUploadBatch(Array.from({ length: 31 }, (_, i) => img(i)));
  assert.equal(res31.ok, false);
  assert.match(res31.message, /30/);
  assert.equal(res31.message, "一次最多保存 30 张照片，请分批添加。");
  const resBad = lib.validateUploadBatch([{ name: "note.txt", type: "text/plain" }]);
  assert.equal(resBad.ok, false);
  assert.match(resBad.message, /note\.txt/);
  assert.equal(resBad.message, "「note.txt」不是图片文件。");
  const okRes = lib.validateUploadBatch([img(1), img(2)]);
  assert.equal(okRes.ok, true);
  assert.equal(typeof okRes.message, "string");
  assert.equal(lib.validateUploadBatch([]).ok, true);
});

test("validateUploadBatch checks count first and reports the first non-image in order", () => {
  const img = (n) => ({ name: "p" + n + ".jpg", type: "image/jpeg" });
  const tooManyWithBadType = [{ name: "note.txt", type: "text/plain" }].concat(
    Array.from({ length: 30 }, (_, i) => img(i))
  );
  const resCountFirst = lib.validateUploadBatch(tooManyWithBadType);
  assert.equal(resCountFirst.ok, false);
  assert.equal(resCountFirst.message, "一次最多保存 30 张照片，请分批添加。");
  const resOrder = lib.validateUploadBatch([
    img(1),
    { name: "b.txt", type: "text/plain" },
    { name: "c.pdf", type: "application/pdf" },
  ]);
  assert.equal(resOrder.ok, false);
  assert.equal(resOrder.message, "「b.txt」不是图片文件。");
  const resNoType = lib.validateUploadBatch([{ name: "d.jpg" }]);
  assert.equal(resNoType.ok, false);
  assert.equal(resNoType.message, "「d.jpg」不是图片文件。");
  assert.equal(lib.validateUploadBatch([img(1), img(2), img(3)], 2).ok, false);
});
