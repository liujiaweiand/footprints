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
