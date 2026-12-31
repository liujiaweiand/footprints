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
  const result = await media.uploadFiles(files, (done, total) => progress.push(done + "/" + total));
  const ids = result.ids;
  assert.equal(maxActive, 4);
  assert.equal(maxPrepareActive, 1);
  assert.deepEqual(prepared, files.map((f) => f.name));
  assert.deepEqual(result.failed, []);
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
  const result = await pending;
  assert.equal(result.ids.length, 1);
  assert.deepEqual(result.failed, []);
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
  const result = await pending;
  assert.deepEqual(result.ids, [calls[0].id]);
  assert.deepEqual(result.failed, []);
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
  const result = await media.uploadFiles([fakeFile("a.jpg")]);
  assert.equal(result.ids.length, 1);
  assert.equal(result.failed.length, 0);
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
  const result = await media.uploadFiles([fakeFile("a.jpg")]);
  const ids = result.ids;
  const url = await media.mediaUrlFor(ids[0], { variant: "thumb" });
  assert.ok(url);
  assert.equal(getMediaCalls.length, 0);
  media.revokeMedia(ids[0]);
  assert.ok(urls.revoked.includes(url));
});

test("uploadFiles reports failure details when a single full photo upload fails", async () => {
  const api = baseApi({
    uploadMedia: async () => ({ ok: false }),
  });
  const media = uploadMediaOf({ api });
  const result = await media.uploadFiles([fakeFile("a.jpg")]);
  assert.deepEqual(result.ids, []);
  assert.deepEqual(result.failed, [{ name: "a.jpg", message: "照片上传失败，请重试。" }]);
});

test("uploadFiles continues after one photo fails and keeps successful ids in file order", async () => {
  const files = ["a.jpg", "b.jpg", "c.jpg"].map(fakeFile);
  const uploadedByB64 = new Map();
  const api = baseApi({
    uploadMedia: async (token, payload) => {
      await new Promise((resolve) => setTimeout(resolve, 8));
      if (payload.base64 === Buffer.from("b.jpg").toString("base64")) return { ok: false };
      uploadedByB64.set(payload.base64, payload.id);
      return { ok: true };
    },
  });
  const media = mediaMod.create({
    api,
    getToken: () => "tok",
    onUnauthorized: () => {},
    urls: fakeUrls(),
    preparePhoto: async (file) => ({ mime: "image/jpeg", base64: Buffer.from(file.name).toString("base64"), thumb: null }),
  });
  const progress = [];
  const result = await media.uploadFiles(files, (done, total) => progress.push(done + "/" + total));
  assert.equal(result.ids.length, 2);
  assert.deepEqual(result.failed, [{ name: "b.jpg", message: "照片上传失败，请重试。" }]);
  assert.deepEqual(result.ids, [
    uploadedByB64.get(Buffer.from("a.jpg").toString("base64")),
    uploadedByB64.get(Buffer.from("c.jpg").toString("base64")),
  ]);
  assert.deepEqual(progress, ["1/3", "2/3", "3/3"]);
});

test("uploadFiles rejects oversized or non-image files before uploading anything", async () => {
  let uploads = 0;
  const api = baseApi({ uploadMedia: async () => { uploads += 1; return { ok: true }; } });
  const media = uploadMediaOf({ api });
  await assert.rejects(
    media.uploadFiles([
      fakeFile("ok.jpg"),
      { name: "huge.jpg", type: "image/jpeg", size: 26 * 1024 * 1024 },
    ]),
    /huge\.jpg」超过 25 MB/
  );
  assert.equal(uploads, 0);
  await assert.rejects(
    media.uploadFiles([{ name: "loop.gif", type: "image/gif", size: 3 * 1024 * 1024 }]),
    /loop\.gif」GIF 超过 2 MB/
  );
  assert.equal(uploads, 0);
  await assert.rejects(
    media.uploadFiles([{ name: "note.txt", type: "text/plain", size: 10 }]),
    /note\.txt」不是图片文件/
  );
  assert.equal(uploads, 0);
});

test("unauthorized full photo upload aborts the batch and rethrows", async () => {
  let notified = 0;
  const api = baseApi({
    uploadMedia: async () => { throw new Error("unauthorized"); },
  });
  const media = uploadMediaOf({ api, onUnauthorized: () => { notified += 1; } });
  await assert.rejects(media.uploadFiles([fakeFile("a.jpg"), fakeFile("b.jpg")]), /unauthorized/);
  assert.ok(notified >= 1);
});

test("uploadFiles removes an orphan thumbnail when the full photo upload fails", async () => {
  const deleted = [];
  const calls = [];
  const api = baseApi({
    deleteMedia: async (token, id) => { deleted.push(id); return { ok: true }; },
    uploadMedia: async (token, payload) => {
      calls.push(payload);
      if (payload.base64 === b64) return { ok: false };
      return { ok: true };
    },
  });
  const media = uploadMediaOf({
    api,
    preparePhoto: async () => ({
      mime: "image/jpeg",
      base64: b64,
      thumb: { mime: "image/jpeg", base64: Buffer.from("thumb").toString("base64") },
    }),
  });
  const result = await media.uploadFiles([fakeFile("a.jpg")]);
  assert.equal(result.ids.length, 0);
  assert.equal(result.failed.length, 1);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls.length, 2);
  assert.deepEqual(deleted, [lib.thumbId(calls[0].id)]);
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

/* ── IndexedDB 缩略图缓存与懒加载并发 ─────────────────────────────── */

function fakeIndexedDB() {
  const dbs = new Map();
  const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

  function makeDb(state) {
    return {
      objectStoreNames: { contains: (name) => state.stores.has(name) },
      createObjectStore(name, opts) {
        const store = { keyPath: opts && opts.keyPath, records: new Map(), indexes: new Map() };
        state.stores.set(name, store);
        return {
          createIndex(indexName, keyPath) { store.indexes.set(indexName, keyPath); },
        };
      },
      transaction(names) {
        const tx = { oncomplete: null, onerror: null, onabort: null };
        let pending = 0;
        let completed = false;
        const finishIfIdle = () => {
          if (pending !== 0 || completed) return;
          completed = true;
          queueMicrotask(() => { if (tx.oncomplete) tx.oncomplete({ target: tx }); });
        };
        const schedule = (fn) => {
          pending += 1;
          queueMicrotask(() => {
            try { fn(); } catch (err) { if (tx.onerror) tx.onerror({ target: tx, error: err }); }
            pending -= 1;
            finishIfIdle();
          });
        };
        const request = (run) => {
          const req = {};
          schedule(() => {
            try {
              req.result = run();
              if (req.onsuccess) req.onsuccess({ target: req });
            } catch (err) {
              req.error = err;
              if (req.onerror) req.onerror({ target: req });
            }
          });
          return req;
        };
        const cursorRequest = (buildEntries) => {
          const req = {};
          pending += 1;
          let entries = null;
          let index = 0;
          const settle = () => { pending -= 1; finishIfIdle(); };
          const emit = () => {
            if (!entries) entries = buildEntries();
            if (index >= entries.length) {
              req.result = null;
              if (req.onsuccess) req.onsuccess({ target: req });
              settle();
              return;
            }
            const [key, value] = entries[index];
            req.result = {
              key,
              primaryKey: key,
              value: clone(value),
              continue() { index += 1; queueMicrotask(emit); },
            };
            if (req.onsuccess) req.onsuccess({ target: req });
          };
          queueMicrotask(emit);
          return req;
        };
        const storeApi = (name) => {
          const store = state.stores.get(name);
          if (!store) throw new Error("missing object store: " + name);
          return {
            get: (key) => request(() => clone(store.records.get(key))),
            put: (value) => request(() => { store.records.set(value[store.keyPath], clone(value)); }),
            delete: (key) => request(() => { store.records.delete(key); }),
            clear: () => request(() => { store.records.clear(); }),
            openCursor: () => cursorRequest(() => Array.from(store.records.entries())),
            index: (indexName) => {
              const keyPath = store.indexes.get(indexName);
              return {
                openCursor: () => cursorRequest(() => Array.from(store.records.entries()).sort((a, b) => {
                  const av = a[1][keyPath];
                  const bv = b[1][keyPath];
                  if (av < bv) return -1;
                  if (av > bv) return 1;
                  return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
                })),
              };
            },
          };
        };
        tx.objectStore = storeApi;
        return tx;
      },
      close() {},
    };
  }

  return {
    open(name, version) {
      const req = {};
      queueMicrotask(() => {
        let state = dbs.get(name);
        const upgrade = !state || state.version < version;
        if (!state) { state = { stores: new Map(), version: 0 }; dbs.set(name, state); }
        req.result = makeDb(state);
        if (upgrade) {
          if (req.onupgradeneeded) req.onupgradeneeded({ target: req });
          state.version = version;
        }
        if (req.onsuccess) req.onsuccess({ target: req });
      });
      return req;
    },
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const cacheUuid = (n) => "aaaaaaaa-bbbb-4ccc-8ddd-" + String(100000000000 + n);
const makeCachedMedia = (api, idb, extra) => mediaMod.create(Object.assign({
  api,
  getToken: () => "tok",
  onUnauthorized: () => {},
  urls: fakeUrls(),
  indexedDB: idb,
}, extra || {}));

test("thumbnails persist in IndexedDB across reloads and skip RPC on cache hit", async () => {
  const idb = fakeIndexedDB();
  const id = cacheUuid(1);
  const thumb = lib.thumbId(id);
  const calls = [];
  const api = baseApi({
    getMedia: async (token, mid) => { calls.push(mid); return { ok: mid === thumb, mime: "image/png", data: b64 }; },
  });
  const first = makeCachedMedia(api, idb);
  assert.ok(await first.mediaUrlFor(id, { variant: "thumb" }));
  assert.deepEqual(calls, [thumb]);
  await flush();
  const calls2 = [];
  const api2 = baseApi({
    getMedia: async (token, mid) => { calls2.push(mid); return { ok: false }; },
  });
  const second = makeCachedMedia(api2, idb);
  assert.ok(await second.mediaUrlFor(id, { variant: "thumb" }));
  assert.deepEqual(calls2, []);
});

test("thumb cache evicts least recently used entries when over the byte budget", async () => {
  const idb = fakeIndexedDB();
  const ids = [cacheUuid(2), cacheUuid(3), cacheUuid(4)];
  const payload = (ch) => Buffer.from(ch.repeat(6)).toString("base64");
  const dataByThumb = {};
  ids.forEach((id, i) => { dataByThumb[lib.thumbId(id)] = payload(String(i + 1)); });
  const api = baseApi({
    getMedia: async (token, mid) => (dataByThumb[mid] ? { ok: true, mime: "image/jpeg", data: dataByThumb[mid] } : { ok: false }),
  });
  const budget = { thumbCacheMaxBytes: 40 }; // 每条 8(base64)+10(mime)=18 字节，最多存 2 条
  const first = makeCachedMedia(api, idb, budget);
  await first.mediaUrlFor(ids[0]);
  await flush();
  await first.mediaUrlFor(ids[1]);
  await flush();
  /* 新实例命中 ids[0] 会刷新它的 lastUsed，使其比 ids[1] 更新 */
  const second = makeCachedMedia(api, idb, budget);
  assert.ok(await second.mediaUrlFor(ids[0]));
  await flush();
  /* 写入第三张后超预算，最久未用的 ids[1] 被淘汰 */
  const third = makeCachedMedia(api, idb, budget);
  await third.mediaUrlFor(ids[2]);
  await flush();
  const seen = [];
  const checker = makeCachedMedia(baseApi({
    getMedia: async (token, mid) => { seen.push(mid); return { ok: true, mime: "image/jpeg", data: b64 }; },
  }), idb, budget);
  assert.ok(await checker.mediaUrlFor(ids[0]));
  assert.ok(await checker.mediaUrlFor(ids[2]));
  assert.deepEqual(seen, []);
  assert.ok(await checker.mediaUrlFor(ids[1]));
  assert.deepEqual(seen, [lib.thumbId(ids[1])]);
});

test("revokeMedia and revokeAll remove persistent thumb cache entries", async () => {
  const idb = fakeIndexedDB();
  const ids = [cacheUuid(5), cacheUuid(6)];
  const okApi = () => baseApi({ getMedia: async () => ({ ok: true, mime: "image/jpeg", data: b64 }) });
  const first = makeCachedMedia(okApi(), idb);
  await first.mediaUrlFor(ids[0]);
  await first.mediaUrlFor(ids[1]);
  await flush();
  first.revokeMedia(ids[0]);
  await flush();
  const seen = [];
  const second = makeCachedMedia(baseApi({
    getMedia: async (token, mid) => { seen.push(mid); return { ok: true, mime: "image/jpeg", data: b64 }; },
  }), idb);
  assert.ok(await second.mediaUrlFor(ids[1]));
  assert.deepEqual(seen, []);
  assert.ok(await second.mediaUrlFor(ids[0]));
  assert.deepEqual(seen, [lib.thumbId(ids[0])]);
  second.revokeAll();
  await flush();
  const seen2 = [];
  const third = makeCachedMedia(baseApi({
    getMedia: async (token, mid) => { seen2.push(mid); return { ok: true, mime: "image/jpeg", data: b64 }; },
  }), idb);
  assert.ok(await third.mediaUrlFor(ids[1]));
  assert.deepEqual(seen2, [lib.thumbId(ids[1])]);
});

test("demo mode skips the persistent thumb cache", async () => {
  const idb = fakeIndexedDB();
  const id = cacheUuid(7);
  const first = makeCachedMedia(baseApi({
    isDemo: true,
    getMedia: async () => ({ ok: true, mime: "image/jpeg", data: b64 }),
  }), idb);
  await first.mediaUrlFor(id);
  await flush();
  let calls = 0;
  const second = makeCachedMedia(baseApi({
    isDemo: true,
    getMedia: async () => { calls += 1; return { ok: true, mime: "image/jpeg", data: b64 }; },
  }), idb);
  await second.mediaUrlFor(id);
  assert.equal(calls, 1);
});

test("uploaded thumbnail is written to the persistent cache", async () => {
  const idb = fakeIndexedDB();
  const thumbB64 = Buffer.from("thumb-upload").toString("base64");
  const uploader = mediaMod.create({
    api: baseApi({
      uploadMedia: async () => ({ ok: true }),
      getMedia: async () => ({ ok: false }),
    }),
    getToken: () => "tok",
    onUnauthorized: () => {},
    urls: fakeUrls(),
    indexedDB: idb,
    preparePhoto: async () => ({ mime: "image/jpeg", base64: b64, thumb: { mime: "image/jpeg", base64: thumbB64 } }),
  });
  const result = await uploader.uploadFiles([fakeFile("a.jpg")]);
  const ids = result.ids;
  await flush();
  let getCalls = 0;
  const reloaded = makeCachedMedia(baseApi({
    getMedia: async () => { getCalls += 1; return { ok: false }; },
  }), idb);
  assert.ok(await reloaded.mediaUrlFor(ids[0], { variant: "thumb" }));
  assert.equal(getCalls, 0);
});

test("mountLazy bounds concurrent thumbnail fetches", async () => {
  const ids = Array.from({ length: 10 }, (_, i) => cacheUuid(20 + i));
  let active = 0;
  let maxActive = 0;
  const api = baseApi({
    getMedia: async () => {
      active += 1;
      if (active > maxActive) maxActive = active;
      await new Promise((resolve) => setTimeout(resolve, 12));
      active -= 1;
      return { ok: true, mime: "image/jpeg", data: b64 };
    },
  });
  const media = mediaMod.create({
    api,
    getToken: () => "tok",
    onUnauthorized: () => {},
    urls: fakeUrls(),
    indexedDB: null,
  });
  const nodes = ids.map((id) => ({
    src: "",
    _attrs: { "data-media-id": id, "data-variant": "thumb" },
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(this._attrs, name) ? this._attrs[name] : null; },
    classList: { add() {} },
  }));
  let callback = null;
  const observed = [];
  const prev = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver = class {
    constructor(cb) { callback = cb; }
    observe(node) { observed.push(node); }
    unobserve() {}
    disconnect() {}
  };
  try {
    media.mountLazy({ querySelectorAll: () => nodes });
    assert.equal(observed.length, ids.length);
    callback(nodes.map((target) => ({ target, isIntersecting: true })));
    await new Promise((resolve) => setTimeout(resolve, 200));
  } finally {
    if (prev === undefined) delete globalThis.IntersectionObserver;
    else globalThis.IntersectionObserver = prev;
  }
  assert.equal(maxActive, 4);
  assert.ok(nodes.every((node) => /^blob:/.test(node.src)));
});
