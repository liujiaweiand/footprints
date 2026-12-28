const test = require("node:test");
const assert = require("node:assert/strict");
const lib = require("../js/lib.js");
const mediaMod = require("../js/media.js");

function fakeUrls() {
  let n = 0;
  const revoked = [];
  return {
    revoked,
    createObjectURL: () => "blob:fake-" + (++n),
    revokeObjectURL: (u) => revoked.push(u),
  };
}
const b64 = Buffer.from("img").toString("base64");
const baseApi = (over = {}) => Object.assign({
  isUnauthorized: (e) => /unauthorized/i.test(String(e && e.message)),
  uploadMedia: async () => ({ ok: true }),
  getMedia: async () => ({ ok: false }),
}, over);

test("old photo without thumb falls back to full and backfills thumb in background", async () => {
  const id = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
  const thumb = lib.thumbId(id);
  const calls = [];
  const uploads = [];
  let hasThumb = false;
  const api = baseApi({
    getMedia: async (token, mid) => {
      calls.push(mid);
      if (mid === thumb) return hasThumb ? { ok: true, mime: "image/jpeg", data: b64 } : { ok: false };
      if (mid === id) return { ok: true, mime: "image/png", data: b64 };
      return { ok: false };
    },
    uploadMedia: async (token, payload) => { uploads.push(payload); if (payload.id === thumb) hasThumb = true; return { ok: true }; },
  });
  const media = mediaMod.create({
    api, getToken: () => "tok", onUnauthorized: () => {}, urls: fakeUrls(),
    makeThumb: async () => ({ mime: "image/jpeg", base64: b64 }),
  });
  const first = await media.mediaUrlFor(id, { variant: "thumb" });
  assert.ok(first);
  assert.deepEqual(calls, [thumb, id]); // thumb tried first, then full fallback
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].id, thumb);
  const second = await media.mediaUrlFor(id, { variant: "thumb" });
  assert.ok(second);
  assert.equal(uploads.length, 1); // backfill ran once only
});

test("unauthorized media fetch notifies handler and resolves null", async () => {
  let notified = 0;
  const api = baseApi({ getMedia: async () => { throw new Error("unauthorized"); } });
  const media = mediaMod.create({ api, getToken: () => "tok", onUnauthorized: () => { notified += 1; }, urls: fakeUrls() });
  assert.equal(await media.mediaUrlFor("3f2504e0-4f89-41d3-9a0c-0305e82c3301", { variant: "full" }), null);
  assert.equal(notified, 1);
});

test("thumb hit skips full fetch and caches blob url", async () => {
  const id = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
  const thumb = lib.thumbId(id);
  const calls = [];
  const api = baseApi({ getMedia: async (t, mid) => { calls.push(mid); return { ok: mid === thumb, mime: "image/jpeg", data: b64 }; } });
  const media = mediaMod.create({ api, getToken: () => "tok", onUnauthorized: () => {}, urls: fakeUrls() });
  const a = await media.mediaUrlFor(id);
  const b = await media.mediaUrlFor(id);
  assert.equal(a, b);
  assert.deepEqual(calls, [thumb]);
});

test("revokeAll clears cache and revokes blob urls", async () => {
  const urls = fakeUrls();
  const api = baseApi({ getMedia: async () => ({ ok: true, mime: "image/jpeg", data: b64 }) });
  const media = mediaMod.create({ api, getToken: () => "tok", onUnauthorized: () => {}, urls });
  await media.mediaUrlFor("3f2504e0-4f89-41d3-9a0c-0305e82c3301");
  await media.mediaUrlFor("3f2504e0-4f89-41d3-9a0c-0305e82c3302");
  media.revokeAll();
  assert.equal(urls.revoked.length, 2);
});

function uploadMediaOf(over = {}) {
  return mediaMod.create(Object.assign({
    api: baseApi(over.api),
    getToken: () => "tok",
    onUnauthorized: over.onUnauthorized || (() => {}),
    urls: over.urls || fakeUrls(),
    preparePhoto: over.preparePhoto || (async (file) => ({
      mime: "image/jpeg",
      base64: Buffer.from(file.name).toString("base64"),
      thumb: null,
    })),
  }, over.extra || {}));
}
const fakeFile = (name) => ({ name, type: "image/jpeg" });

test("uploadFiles uploads photos with max 4 concurrent while preparing one at a time and keeps file order", async () => {
  const files = ["p0.jpg", "p1.jpg", "p2.jpg", "p3.jpg", "p4.jpg", "p5.jpg"].map(fakeFile);
  const uploaded = new Map();
  const prepared = [];
  let prepareActive = 0;
  let maxPrepareActive = 0;
  let active = 0;
  let maxActive = 0;
  const api = baseApi({
    uploadMedia: async (token, payload) => {
      active += 1;
      if (active > maxActive) maxActive = active;
      await new Promise((resolve) => setTimeout(resolve, 25));
      active -= 1;
      uploaded.set(payload.base64, payload.id);
      return { ok: true };
    },
  });
  const media = mediaMod.create({
    api,
    getToken: () => "tok",
    onUnauthorized: () => {},
    urls: fakeUrls(),
    preparePhoto: async (file) => {
      prepared.push(file.name);
      prepareActive += 1;
      if (prepareActive > maxPrepareActive) maxPrepareActive = prepareActive;
      await Promise.resolve();
      prepareActive -= 1;
      return { mime: "image/jpeg", base64: Buffer.from(file.name).toString("base64"), thumb: null };
    },
  });
  const progress = [];
  const ids = await media.uploadFiles(files, (done, total) => progress.push(done + "/" + total));
  assert.equal(maxActive, 4);
  assert.equal(maxPrepareActive, 1);
  assert.deepEqual(prepared, files.map((f) => f.name));
  assert.equal(ids.length, 6);
  assert.equal(new Set(ids).size, 6);
  assert.deepEqual(ids, files.map((f) => uploaded.get(Buffer.from(f.name).toString("base64"))));
  assert.deepEqual(progress, ["1/6", "2/6", "3/6", "4/6", "5/6", "6/6"]);
});

test("uploadFiles reports progress only after each photo finishes uploading", async () => {
  let finish = null;
  const api = baseApi({
    uploadMedia: () => new Promise((resolve) => { finish = resolve; }),
  });
  const media = uploadMediaOf({ api });
  const progress = [];
  const pending = media.uploadFiles([fakeFile("a.jpg")], (done, total) => progress.push(done + "/" + total));
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(progress, []);
  finish({ ok: true });
  assert.equal((await pending).length, 1);
  assert.deepEqual(progress, ["1/1"]);
});

test("uploadFiles uploads thumbnail in parallel with full image and ignores thumbnail failure", async () => {
  const calls = [];
  let releaseFull = null;
  const thumbB64 = Buffer.from("thumb").toString("base64");
  const api = baseApi({
    uploadMedia: (token, payload) => {
      calls.push(payload);
      if (calls.length === 1) return new Promise((resolve) => { releaseFull = resolve; });
      return Promise.reject(new Error("thumb failed"));
    },
  });
  const media = uploadMediaOf({
    api,
    preparePhoto: async () => ({ mime: "image/jpeg", base64: b64, thumb: { mime: "image/jpeg", base64: thumbB64 } }),
  });
  const pending = media.uploadFiles([fakeFile("a.jpg")]);
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.equal(calls.length, 2);
  assert.equal(calls[0].base64, b64);
  assert.equal(calls[1].base64, thumbB64);
  assert.equal(calls[1].id, lib.thumbId(calls[0].id));
  releaseFull({ ok: true });
  assert.deepEqual(await pending, [calls[0].id]);
});

test("unauthorized thumbnail upload notifies handler without failing the batch", async () => {
  let notified = 0;
  let calls = 0;
  const api = baseApi({
    uploadMedia: async () => {
      calls += 1;
      if (calls === 1) return { ok: true };
      throw new Error("unauthorized");
    },
  });
  const media = uploadMediaOf({
    api,
    onUnauthorized: () => { notified += 1; },
    preparePhoto: async () => ({ mime: "image/jpeg", base64: b64, thumb: { mime: "image/jpeg", base64: Buffer.from("thumb").toString("base64") } }),
  });
  const ids = await media.uploadFiles([fakeFile("a.jpg")]);
  assert.equal(ids.length, 1);
  assert.equal(notified, 1);
});

test("uploadFiles caches uploaded thumbnail so new photos render without getMedia fetch", async () => {
  const urls = fakeUrls();
  const getMediaCalls = [];
  const api = baseApi({
    getMedia: async (token, id) => {
      getMediaCalls.push(id);
      return { ok: false };
    },
  });
  const media = uploadMediaOf({
    api,
    urls,
    preparePhoto: async () => ({ mime: "image/jpeg", base64: b64, thumb: { mime: "image/jpeg", base64: Buffer.from("thumb").toString("base64") } }),
  });
  const ids = await media.uploadFiles([fakeFile("a.jpg")]);
  const url = await media.mediaUrlFor(ids[0], { variant: "thumb" });
  assert.ok(url);
  assert.equal(getMediaCalls.length, 0);
  media.revokeMedia(ids[0]);
  assert.ok(urls.revoked.includes(url));
});

test("uploadFiles rejects the batch when a full photo upload fails", async () => {
  const api = baseApi({
    uploadMedia: async () => ({ ok: false }),
  });
  const media = uploadMediaOf({ api });
  await assert.rejects(media.uploadFiles([fakeFile("a.jpg")]), /照片上传失败，请重试。/);
});

test("loadAll requests records and profile in parallel", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const app = fs.readFileSync(path.join(__dirname, "..", "js", "app.js"), "utf8");
  assert.match(app, /Promise\.all\(\[\s*api\.listRecords\(token\),\s*api\.getProfile\(token\)\s*\]\)/);
});

test("upload flows show explicit busy notice, progress and button state", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const app = fs.readFileSync(path.join(__dirname, "..", "js", "app.js"), "utf8");
  const base = fs.readFileSync(path.join(__dirname, "..", "css", "base.css"), "utf8");
  assert.match(app, /function busyNotice\(/);
  assert.match(app, /function setBusyButton\(/);
  assert.match(app, /function clearBusyButton\(/);
  assert.match(app, /正在上传 " \+ total \+ " 张照片，全部完成后会自动贴进绘本…/);
  assert.match(app, /正在上传 " \+ total \+ " 张照片，全部完成后会自动保存…/);
  assert.match(app, /已上传 " \+ done \+ " \/ " \+ total \+ " 张，继续上传中…/);
  assert.match(app, /照片已全部上传，正在贴进绘本…/);
  assert.match(app, /照片已全部上传，正在保存记录…/);
  assert.match(app, /上传中 " \+ done \+ " \/ " \+ total/);
  assert.match(base, /\.notice\.is-busy::before\s*\{/);
  assert.match(base, /\.notice\.is-busy::after\s*\{/);
  assert.match(base, /\.btn\.is-busy::before\s*\{/);
  assert.match(base, /@keyframes upload-spin/);
});
