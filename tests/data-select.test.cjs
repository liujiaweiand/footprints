const test = require("node:test");
const assert = require("node:assert/strict");
const lib = require("../js/lib.js");
const rec = (id, date, kind = "photo", media = []) => ({ id, kind, title: id, content: "", happened_on: date, tags: [], media_paths: media });

test("sortByDateDesc sorts newest first, keeps ties stable, empty dates last", () => {
  const list = [rec("a", "2026-01-02"), rec("b", "2026-03-01"), rec("c", "2026-01-02"), rec("d", "")];
  assert.deepEqual(lib.sortByDateDesc(list).map((r) => r.id), ["b", "a", "c", "d"]);
});

test("sortByDateDesc returns a new array and puts missing dates last in original order", () => {
  const list = [
    rec("a", "2026-01-02"),
    { id: "b", kind: "photo", happened_on: null },
    { id: "c", kind: "photo" },
    rec("d", "2026-01-03"),
  ];
  const sorted = lib.sortByDateDesc(list);
  assert.notEqual(sorted, list);
  assert.deepEqual(sorted.map((r) => r.id), ["d", "a", "b", "c"]);
  assert.deepEqual(list.map((r) => r.id), ["a", "b", "c", "d"]);
  assert.deepEqual(lib.sortByDateDesc([]), []);
});

test("monthKey and monthLabel", () => {
  assert.equal(lib.monthKey("2026-12-22"), "2026-12");
  assert.equal(lib.monthKey(""), "");
  assert.equal(lib.monthLabel("2026-12"), "2026 年 12 月");
  assert.equal(lib.monthLabel(""), "未注明日期");
});

test("monthKey and monthLabel reject invalid input", () => {
  assert.equal(lib.monthKey("not-a-date"), "");
  assert.equal(lib.monthKey("2026-13-01"), "");
  assert.equal(lib.monthKey(null), "");
  assert.equal(lib.monthLabel("not-a-key"), "未注明日期");
  assert.equal(lib.monthLabel("2026-13"), "未注明日期");
  assert.equal(lib.monthLabel(null), "未注明日期");
  assert.equal(lib.monthLabel("2026-02"), "2026 年 02 月");
});

test("groupByMonth groups consecutive records in given order", () => {
  const groups = lib.groupByMonth([rec("a", "2026-12-02"), rec("b", "2026-12-01"), rec("c", "2026-11-30"), rec("d", "")]);
  assert.deepEqual(groups.map((g) => [g.key, g.records.map((r) => r.id)]), [["2026-12", ["a", "b"]], ["2026-11", ["c"]], ["", ["d"]]]);
});

test("groupByMonth labels groups and splits non-adjacent months", () => {
  const groups = lib.groupByMonth([rec("a", "2026-12-02"), rec("b", "2026-11-30"), rec("c", "2026-12-01"), rec("d", "")]);
  assert.deepEqual(groups.map((g) => g.key), ["2026-12", "2026-11", "2026-12", ""]);
  assert.deepEqual(groups.map((g) => g.label), ["2026 年 12 月", "2026 年 11 月", "2026 年 12 月", "未注明日期"]);
  assert.deepEqual(groups[0].records.map((r) => r.id), ["a"]);
  assert.deepEqual(lib.groupByMonth([]), []);
});

test("collectPhotos flattens media by record date desc, keeping in-record order", () => {
  const photos = lib.collectPhotos([rec("a", "2026-01-01", "photo", ["a1", "a2"]), rec("b", "2026-02-01", "diary", ["b1"])]);
  assert.deepEqual(photos.map((p) => p.mediaId), ["b1", "a1", "a2"]);
  assert.equal(photos[0].record.id, "b");
});

test("collectPhotos skips records without media and handles empty input", () => {
  const photos = lib.collectPhotos([
    rec("a", "", "photo", ["a1"]),
    { id: "b", kind: "diary", happened_on: "2026-01-01" },
    rec("c", "2026-01-01", "photo", ["c1", "c2"]),
  ]);
  assert.deepEqual(photos.map((p) => p.mediaId), ["c1", "c2", "a1"]);
  assert.equal(photos[0].record.id, "c");
  assert.deepEqual(lib.collectPhotos([]), []);
});

test("pickHomeData limits and orders photos, milestones, diaries", () => {
  const photoRecs = Array.from({ length: 8 }, (_, i) => rec("p" + i, "2026-0" + (i + 1) + "-10", "photo", ["m" + i + "a", "m" + i + "b"]));
  const ms = Array.from({ length: 8 }, (_, i) => rec("s" + i, "2026-0" + (i + 1) + "-05", "milestone"));
  const ds = Array.from({ length: 4 }, (_, i) => rec("d" + i, "2026-0" + (i + 1) + "-01", "diary"));
  const data = lib.pickHomeData([...photoRecs, ...ms, ...ds]);
  assert.equal(data.photos.length, 16);
  assert.equal(data.photos[0].mediaId, "m7a");
  assert.deepEqual(data.milestones.map((r) => r.id), ["s7", "s6", "s5", "s4", "s3", "s2"]);
  assert.deepEqual(data.diaries.map((r) => r.id), ["d3", "d2"]);
  assert.equal(data.stats.photos, 16);

  /* 首页照片墙最多 60 张：超出部分截断，最旧的留在相册页 */
  const manyRecs = Array.from({ length: 40 }, (_, i) => rec("q" + i, "2026-" + String((i % 12) + 1).padStart(2, "0") + "-10", "photo", ["q" + i + "a", "q" + i + "b"]));
  const capped = lib.pickHomeData(manyRecs);
  assert.equal(capped.photos.length, 60);
  assert.equal(capped.stats.photos, 80);
  assert.equal(capped.photos[0].record.id, "q11");
});

test("pickHomeData on empty input returns zeroed shape", () => {
  const data = lib.pickHomeData([]);
  assert.deepEqual(data.photos, []);
  assert.deepEqual(data.milestones, []);
  assert.deepEqual(data.diaries, []);
  assert.deepEqual(data.stats, { records: 0, milestones: 0, photos: 0, diaries: 0 });
});

test("photoMonths and filterPhotosByMonth", () => {
  const photos = [
    { record: rec("a", "2026-12-02"), mediaId: "x" },
    { record: rec("b", "2026-10-01"), mediaId: "y" },
    { record: rec("c", "2026-12-20"), mediaId: "z" },
  ];
  assert.deepEqual(lib.photoMonths(photos), [
    { key: "2026-12", label: "2026 年 12 月", count: 2 },
    { key: "2026-10", label: "2026 年 10 月", count: 1 },
  ]);
  assert.deepEqual(lib.filterPhotosByMonth(photos, "2026-12").map((p) => p.mediaId), ["x", "z"]);
  assert.equal(lib.filterPhotosByMonth(photos, "all").length, 3);
  assert.equal(lib.filterPhotosByMonth(photos, "").length, 3);
});

test("photoMonths sorts by key desc and puts undated months last; filter handles misses", () => {
  const photos = [
    { record: rec("a", "2026-10-01"), mediaId: "x" },
    { record: rec("b", "2026-12-02"), mediaId: "y" },
    { record: rec("c", ""), mediaId: "z" },
    { record: rec("d", "2026-12-20"), mediaId: "w" },
    { record: rec("e", ""), mediaId: "v" },
  ];
  assert.deepEqual(lib.photoMonths(photos), [
    { key: "2026-12", label: "2026 年 12 月", count: 2 },
    { key: "2026-10", label: "2026 年 10 月", count: 1 },
    { key: "", label: "未注明日期", count: 2 },
  ]);
  assert.deepEqual(lib.photoMonths([]), []);
  assert.deepEqual(lib.filterPhotosByMonth(photos, "2026-11"), []);
  assert.deepEqual(lib.filterPhotosByMonth(photos, "").map((p) => p.mediaId), ["x", "y", "z", "w", "v"]);
  assert.deepEqual(lib.filterPhotosByMonth(photos, "all").map((p) => p.mediaId), ["x", "y", "z", "w", "v"]);
});

test("parseTags splits comma variants, trims and dedupes", () => {
  assert.deepEqual(lib.parseTags(" 日常, 户外，日常、旅行 "), ["日常", "户外", "旅行"]);
  assert.deepEqual(lib.parseTags("  "), []);
  assert.deepEqual(lib.parseTags(" , ， 、 "), []);
  assert.deepEqual(lib.parseTags(null), []);
  assert.deepEqual(lib.parseTags(undefined), []);
  assert.deepEqual(lib.parseTags("a,b,a"), ["a", "b"]);
});

test("recordTags trims stored arrays and ignores bad values without splitting punctuation", () => {
  assert.deepEqual(lib.recordTags({ tags: [" 户外 ", "", null, "户外", "旅行"] }), ["户外", "旅行"]);
  assert.deepEqual(lib.recordTags({ tags: ["a,b"] }), ["a,b"]);
  assert.deepEqual(lib.recordTags({ tags: null }), []);
  assert.deepEqual(lib.recordTags({}), []);
  assert.deepEqual(lib.recordTags(null), []);
});

test("photoTagCounts counts photos per tag ordered by count then first appearance", () => {
  const photo = (id, date, tags) => {
    const record = rec(id, date, "photo", ["m-" + id]);
    record.tags = tags;
    return { record, mediaId: id };
  };
  const photos = [
    photo("a", "2026-12-02", ["户外", "日常"]),
    photo("b", "2026-12-01", ["户外"]),
    photo("c", "2026-11-01", ["户外", "日常", "旅行"]),
  ];
  assert.deepEqual(lib.photoTagCounts(photos), [
    { name: "户外", count: 3 },
    { name: "日常", count: 2 },
    { name: "旅行", count: 1 },
  ]);
  const tied = [
    photo("x", "2026-12-03", ["夏天"]),
    photo("y", "2026-12-02", ["冬天"]),
    photo("z", "2026-12-01", ["夏天", "冬天"]),
  ];
  assert.deepEqual(lib.photoTagCounts(tied), [
    { name: "夏天", count: 2 },
    { name: "冬天", count: 2 },
  ]);
  assert.deepEqual(lib.photoTagCounts([]), []);
  assert.deepEqual(lib.photoTagCounts(null), []);
});

test("filterPhotosByTag and filterPhotos combine tag and month with AND", () => {
  const photo = (id, date, tags) => {
    const record = rec(id, date, "photo", ["m-" + id]);
    record.tags = tags;
    return { record, mediaId: id };
  };
  const photos = [
    photo("a", "2026-12-02", ["户外", "日常"]),
    photo("b", "2026-12-01", ["户外"]),
    photo("c", "2026-11-01", ["户外", "日常", "旅行"]),
  ];
  assert.deepEqual(lib.filterPhotosByTag(photos, "户外").map((p) => p.mediaId), ["a", "b", "c"]);
  assert.deepEqual(lib.filterPhotosByTag(photos, "日常").map((p) => p.mediaId), ["a", "c"]);
  assert.deepEqual(lib.filterPhotosByTag(photos, "all").map((p) => p.mediaId), ["a", "b", "c"]);
  assert.deepEqual(lib.filterPhotosByTag(photos, "").map((p) => p.mediaId), ["a", "b", "c"]);
  assert.deepEqual(lib.filterPhotosByTag(photos, "旅行").map((p) => p.mediaId), ["c"]);
  assert.deepEqual(lib.filterPhotosByTag(photos, "不存在"), []);
  assert.deepEqual(lib.filterPhotos(photos, { tag: "日常", month: "2026-12" }).map((p) => p.mediaId), ["a"]);
  assert.deepEqual(lib.filterPhotos(photos, { tag: "all", month: "2026-11" }).map((p) => p.mediaId), ["c"]);
  assert.deepEqual(lib.filterPhotos(photos, { tag: "旅行", month: "2026-12" }), []);
  assert.deepEqual(lib.filterPhotos(photos, { tag: "all", month: "all" }).map((p) => p.mediaId), ["a", "b", "c"]);
  assert.deepEqual(lib.filterPhotos(photos, null).map((p) => p.mediaId), ["a", "b", "c"]);
});

test("photoTagGroups groups photos per tag and filterUntaggedPhotos finds unlabeled ones", () => {
  const photo = (id, date, tags) => {
    const record = rec(id, date, "photo", ["m-" + id]);
    record.tags = tags;
    return { record, mediaId: id };
  };
  const photos = [
    photo("a", "2026-12-02", ["户外", "日常"]),
    photo("b", "2026-12-01", ["户外"]),
    photo("c", "2026-11-01", ["户外", "日常", "旅行"]),
    photo("d", "2026-10-01", []),
    photo("e", "2026-09-01", ["  "]),
  ];
  const groups = lib.photoTagGroups(photos);
  assert.deepEqual(groups.map((g) => [g.name, g.count, g.photos.map((p) => p.mediaId)]), [
    ["户外", 3, ["a", "b", "c"]],
    ["日常", 2, ["a", "c"]],
    ["旅行", 1, ["c"]],
  ]);
  assert.deepEqual(lib.photoTagGroups([]), []);
  assert.deepEqual(lib.photoTagGroups(null), []);
  assert.deepEqual(lib.filterUntaggedPhotos(photos).map((p) => p.mediaId), ["d", "e"]);
  assert.deepEqual(lib.filterUntaggedPhotos([]), []);
});
