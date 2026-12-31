const test = require("node:test");
const assert = require("node:assert/strict");
const apiMod = require("../js/api.js");
const demoMod = require("../js/demo.js");
const lib = require("../js/lib.js");

test("friendlyError maps server codes, passes Chinese through, falls back", () => {
  assert.equal(apiMod.friendlyError(new Error("invalid_title: bad"), "兜底"), apiMod.ERROR_TEXT.invalid_title);
  assert.equal(apiMod.friendlyError(new Error("照片损坏"), "兜底"), "照片损坏");
  assert.equal(apiMod.friendlyError(new Error("Failed to fetch"), "兜底"), "兜底");
});

test("isUnauthorized detects unauthorized errors", () => {
  assert.equal(apiMod.isUnauthorized(new Error("unauthorized token")), true);
  assert.equal(apiMod.isUnauthorized(new Error("boom")), false);
});

test("session helpers validate token shape and tolerate null storage", () => {
  const store = new Map();
  const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const api = apiMod.create({ config: {}, cloud: null, storage, search: "", demo: null });
  assert.equal(api.readSession(), null);
  api.writeSession({ token: "a".repeat(64), user: { username: "u" } });
  assert.equal(api.readSession().user.username, "u");
  storage.setItem("footprints.session.v1", JSON.stringify({ token: "short" }));
  assert.equal(api.readSession(), null);
  api.clearSession();
  assert.equal(api.readSession(), null);
  const noStore = apiMod.create({ config: {}, cloud: null, storage: null, search: "", demo: null });
  assert.equal(noStore.readSession(), null);
  noStore.writeSession({ token: "b".repeat(64) });
  noStore.clearSession();
});

test("demo mode seeds records, empty mode has none", async () => {
  const full = apiMod.create({ config: {}, cloud: null, storage: null, search: "?demo=1", demo: demoMod });
  assert.equal(full.isDemo, true);
  assert.equal((await full.validateSession("demo")).ok, true);
  const records = await full.listRecords("demo");
  assert.ok(records.some((r) => r.kind === "milestone"));
  assert.ok(records.some((r) => r.kind === "diary"));
  const photoRecs = records.filter((r) => r.kind === "photo");
  assert.equal(photoRecs.reduce((s, r) => s + r.media_paths.length, 0), 16);
  const profile = await full.getProfile("demo");
  assert.equal(profile[0].baby_name, "团团");
  const empty = apiMod.create({ config: {}, cloud: null, storage: null, search: "?demo=1&empty=1", demo: demoMod });
  assert.deepEqual(await empty.listRecords("demo"), []);
  assert.deepEqual(await empty.getProfile("demo"), []);
});

test("ERROR_TEXT keeps the 15 legacy mappings and helpers mirror old behavior", () => {
  assert.equal(apiMod.SESSION_KEY, "footprints.session.v1");
  assert.deepEqual(apiMod.ERROR_TEXT, {
    invalid_kind: "记录类型不正确，请刷新页面后重试。",
    invalid_title: "标题不能为空，且不超过 120 个字。",
    content_too_long: "内容过长，请精简到 5000 字以内。",
    invalid_date: "日期无效，请重新选择。",
    photo_required: "请选择至少一张照片。",
    invalid_media_id: "照片标识无效，请重新选择照片。",
    invalid_media_type: "仅支持 JPG、PNG、WebP 或 GIF 图片。",
    media_too_large: "照片过大，请换一张或压缩后重试。",
    invalid_media_data: "照片数据损坏，请重新选择。",
    invalid_baby_name: "宝宝小名不能超过 40 个字。",
    weak_password: "新密码至少需要 6 位。",
    wrong_old_password: "当前密码不正确。",
    same_password: "新密码不能与当前密码相同。",
    invalid_input: "请完整填写密码信息。",
    not_found: "照片不存在或已被删除。",
  });
  assert.equal(apiMod.friendlyError(new Error("requestId: invalid_title requestId=abc"), "兜底"), apiMod.ERROR_TEXT.invalid_title);
  assert.equal(apiMod.friendlyError(new Error("DATABASE_ 照片损坏"), "兜底"), "兜底");
  assert.equal(apiMod.friendlyError(new Error("boom"), "兜底"), "兜底");
  assert.equal(apiMod.friendlyError(new Error("boom"), ""), "操作失败，请稍后重试。");
  assert.equal(apiMod.friendlyError(null, "兜底"), "兜底");
  assert.equal(apiMod.isUnauthorized(new Error("UNAUTHORIZED")), true);
  assert.equal(apiMod.isUnauthorized(null), false);
});

test("parseSession validates token shape and parses stored JSON", () => {
  const token = "0123456789abcdef".repeat(4);
  assert.equal(token.length, 64);
  assert.deepEqual(apiMod.parseSession(JSON.stringify({ token, user: { username: "u" } })), { token, user: { username: "u" } });
  assert.deepEqual(apiMod.parseSession({ token }), { token });
  assert.equal(apiMod.parseSession("{not json"), null);
  assert.equal(apiMod.parseSession(null), null);
  assert.equal(apiMod.parseSession(""), null);
  assert.equal(apiMod.parseSession({ token: "short" }), null);
  assert.equal(apiMod.parseSession({ token: token.toUpperCase() }), null);
  assert.equal(apiMod.parseSession({ token: "g".repeat(64) }), null);
  assert.equal(apiMod.parseSession({}), null);
});

test("session helpers swallow storage failures and writeSession(null) clears", () => {
  const broken = {
    getItem: () => { throw new Error("denied"); },
    setItem: () => { throw new Error("denied"); },
    removeItem: () => { throw new Error("denied"); },
  };
  const api = apiMod.create({ config: {}, cloud: null, storage: broken, search: "", demo: null });
  assert.equal(api.readSession(), null);
  api.writeSession({ token: "a".repeat(64) });
  api.writeSession(null);
  api.clearSession();

  const store = new Map();
  const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const api2 = apiMod.create({ config: {}, cloud: null, storage, search: "", demo: null });
  api2.writeSession({ token: "a".repeat(64) });
  assert.ok(store.has("footprints.session.v1"));
  api2.writeSession(null);
  assert.equal(store.has("footprints.session.v1"), false);
});

test("real mode maps every api call to the legacy RPC name and params", async () => {
  const calls = [];
  let clientOptions = null;
  const client = {
    database: {
      rpc: async (name, params) => {
        calls.push({ name, params });
        return { data: { received: name } };
      },
    },
  };
  const cloud = {
    createWorkBuddyCloud: (options) => {
      clientOptions = options;
      return client;
    },
  };
  const config = { endpoint: "https://example.test", oauthRelayBaseUrl: "https://relay.test", publishableKey: "pk_test" };
  const api = apiMod.create({ config, cloud, storage: null, search: "", demo: null });
  assert.equal(api.isDemo, false);
  assert.equal(api.available, true);
  assert.deepEqual(clientOptions, config);

  assert.deepEqual(await api.login("alice", "secret"), { received: "app_login" });
  assert.deepEqual(await api.register("bob", "secret-pass"), { received: "app_register" });
  await api.validateSession("tok");
  await api.listRecords("tok");
  await api.getProfile("tok");
  await api.saveProfile("tok", "团团", "2026-01-02");
  await api.saveProfile("tok", "团团", "");
  await api.saveProfile("tok", "团团", null);
  await api.createRecord("tok", {
    kind: "photo",
    title: "公园的下午",
    content: "正文",
    happenedOn: "2026-04-19",
    tags: ["户外", "春天"],
    mediaPaths: ["id-1", "id-2"],
  });
  assert.deepEqual(await api.updateRecord("tok", "r-1", {
    title: "改过的标题",
    content: "改过的正文",
    happenedOn: "2026-04-20",
    tags: ["户外"],
    mediaPaths: ["id-1"],
  }), { received: "app_update_record" });
  assert.deepEqual(await api.deleteRecord("tok", "r-1"), { received: "app_delete_record" });
  assert.deepEqual(await api.uploadMedia("tok", { id: "id-1", mime: "image/jpeg", base64: "QUJD" }), { received: "app_upload_media" });
  assert.deepEqual(await api.getMedia("tok", "id-1"), { received: "app_get_media" });
  assert.deepEqual(await api.deleteMedia("tok", "id-1"), { received: "app_delete_media" });
  assert.deepEqual(await api.changePassword("tok", "old-pass", "new-pass"), { received: "app_change_password" });
  assert.deepEqual(await api.logout("tok"), { received: "app_logout" });

  assert.deepEqual(calls, [
    { name: "app_login", params: { p_username: "alice", p_password: "secret" } },
    { name: "app_register", params: { p_username: "bob", p_password: "secret-pass" } },
    { name: "app_session", params: { p_token: "tok" } },
    { name: "app_list_records", params: { p_token: "tok" } },
    { name: "app_get_profile", params: { p_token: "tok" } },
    { name: "app_save_profile", params: { p_token: "tok", p_baby_name: "团团", p_birth_date: "2026-01-02" } },
    { name: "app_save_profile", params: { p_token: "tok", p_baby_name: "团团", p_birth_date: null } },
    { name: "app_save_profile", params: { p_token: "tok", p_baby_name: "团团", p_birth_date: null } },
    {
      name: "app_create_record",
      params: {
        p_token: "tok",
        p_kind: "photo",
        p_title: "公园的下午",
        p_content: "正文",
        p_happened_on: "2026-04-19",
        p_tags: ["户外", "春天"],
        p_media_paths: ["id-1", "id-2"],
      },
    },
    {
      name: "app_update_record",
      params: {
        p_token: "tok",
        p_id: "r-1",
        p_title: "改过的标题",
        p_content: "改过的正文",
        p_happened_on: "2026-04-20",
        p_tags: ["户外"],
        p_media_paths: ["id-1"],
      },
    },
    { name: "app_delete_record", params: { p_token: "tok", p_id: "r-1" } },
    { name: "app_upload_media", params: { p_token: "tok", p_id: "id-1", p_mime: "image/jpeg", p_data: "QUJD" } },
    { name: "app_get_media", params: { p_token: "tok", p_id: "id-1" } },
    { name: "app_delete_media", params: { p_token: "tok", p_id: "id-1" } },
    { name: "app_change_password", params: { p_token: "tok", p_old_password: "old-pass", p_new_password: "new-pass" } },
    { name: "app_logout", params: { p_token: "tok" } },
  ]);
});

test("real mode throws RPC errors and reports unavailable without cloud config", async () => {
  const rpcError = new Error("invalid_title: 标题为空");
  const client = { database: { rpc: async () => ({ error: rpcError }) } };
  const api = apiMod.create({
    config: { endpoint: "https://e", publishableKey: "k" },
    cloud: { createWorkBuddyCloud: () => client },
    storage: null,
    search: "",
    demo: null,
  });
  await assert.rejects(() => api.createRecord("tok", { kind: "photo" }), (err) => {
    assert.equal(err, rpcError);
    return true;
  });

  const noConfig = apiMod.create({ config: {}, cloud: null, storage: null, search: "", demo: null });
  assert.equal(noConfig.available, false);
  assert.equal(noConfig.isDemo, false);
  await assert.rejects(() => noConfig.login("a", "b"));

  const demoIgnored = apiMod.create({
    config: { endpoint: "https://e", publishableKey: "k" },
    cloud: { createWorkBuddyCloud: () => client },
    storage: null,
    search: "?demo=1",
    demo: null,
  });
  assert.equal(demoIgnored.isDemo, false);
  assert.equal(demoIgnored.available, true);
});

test("demo transport answers auth calls with the demo user", async () => {
  const demo = demoMod.create({ search: "?demo=1" });
  assert.deepEqual(await demo.login("anyone", "anything"), {
    ok: true,
    token: "demo",
    user: { username: "demo", displayName: "演示家庭" },
  });
  assert.deepEqual(await demo.register("new-family", "password123"), {
    ok: true,
    token: "demo",
    user: { username: "demo", displayName: "演示家庭" },
  });
  assert.deepEqual(await demo.validateSession("demo"), {
    ok: true,
    user: { username: "demo", displayName: "演示家庭" },
  });
  assert.deepEqual(await demo.changePassword("demo", "old", "new"), { ok: true });
  assert.deepEqual(await demo.logout("demo"), { ok: true });
});

test("demo seed records match the brief counts and UUID media invariants", async () => {
  const demo = demoMod.create({ search: "?demo=1" });
  const records = await demo.listRecords("demo");
  assert.equal(records.length, 14);
  const byKind = (kind) => records.filter((r) => r.kind === kind);
  assert.equal(byKind("milestone").length, 6);
  assert.equal(byKind("diary").length, 3);
  assert.equal(byKind("photo").length, 5);

  const required = ["id", "kind", "title", "content", "happened_on", "tags", "media_paths"];
  records.forEach((record) => {
    required.forEach((key) => assert.ok(Object.prototype.hasOwnProperty.call(record, key), record.id + " missing " + key));
    assert.match(record.happened_on, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(Array.isArray(record.tags));
    assert.ok(record.tags.every((tag) => typeof tag === "string" && tag.length > 0));
    assert.ok(Array.isArray(record.media_paths));
  });
  const photoTags = new Set(byKind("photo").flatMap((r) => r.tags));
  assert.ok(photoTags.has("户外"));
  assert.ok(photoTags.has("日常"));
  assert.equal(new Set(records.map((r) => r.id)).size, 14);

  const milestonePairs = byKind("milestone").map((r) => r.title + "@" + r.happened_on);
  for (const pair of [
    "第一次翻身@2026-02-14",
    "第一次笑出声@2026-03-08",
    "第一次叫妈妈@2026-05-20",
    "第一颗小牙@2026-06-18",
    "会坐啦@2026-08-02",
    "迈出第一步@2026-11-15",
  ]) {
    assert.ok(milestonePairs.includes(pair), "missing milestone " + pair);
  }
  assert.ok(byKind("photo").some((r) => r.title === "公园的下午"));
  byKind("diary").forEach((record) => {
    const sentences = record.content.split("。").filter((part) => part.trim().length > 0).length;
    assert.ok(sentences >= 2 && sentences <= 4, record.title + " has " + sentences + " sentences");
  });

  const ids = records.flatMap((r) => r.media_paths);
  assert.equal(ids.length, 16);
  assert.equal(new Set(ids).size, 16);
  const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const idSet = new Set(ids);
  ids.forEach((id) => {
    assert.match(id, UUID_V4_RE);
    const thumb = lib.thumbId(id);
    assert.match(thumb, UUID_V4_RE);
    assert.equal(idSet.has(thumb), false);
  });

  assert.deepEqual(await demo.getProfile("demo"), [{ baby_name: "团团", birth_date: "2025-12-01" }]);
});

test("demo transport stores uploads, creates records and saves profile in memory", async () => {
  const demo = demoMod.create({ search: "?demo=1" });
  const created = await demo.createRecord("demo", {
    kind: "photo",
    title: "新的下午",
    content: "",
    happenedOn: "2026-12-22",
    tags: ["日常"],
    mediaPaths: ["new-media"],
  });
  assert.equal(created.length, 1);
  assert.equal(created[0].id, "demo-r1");
  assert.equal(created[0].happened_on, "2026-12-22");
  assert.deepEqual(created[0].tags, ["日常"]);
  assert.deepEqual(created[0].media_paths, ["new-media"]);
  const second = await demo.createRecord("demo", {
    kind: "diary",
    title: "第二篇",
    content: "正文。",
    happenedOn: "2026-12-22",
    mediaPaths: [],
  });
  assert.equal(second[0].id, "demo-r2");
  const records = await demo.listRecords("demo");
  assert.equal(records.length, 16);
  assert.ok(records.some((r) => r.id === "demo-r1"));
  assert.ok(records.some((r) => r.id === "demo-r2"));

  assert.deepEqual(await demo.uploadMedia("demo", { id: "new-media", mime: "image/jpeg", base64: "QUJD" }), { ok: true });
  assert.deepEqual(await demo.getMedia("demo", "new-media"), { ok: true, mime: "image/jpeg", data: "QUJD" });
  assert.deepEqual(await demo.getMedia("demo", "missing-id"), { ok: false });
  assert.deepEqual(await demo.getMedia("demo", "11111111-1111-4111-8111-111111111101"), { ok: false });

  assert.deepEqual(await demo.saveProfile("demo", "小团", "2025-12-02"), [{ baby_name: "小团", birth_date: "2025-12-02" }]);
  assert.deepEqual(await demo.getProfile("demo"), [{ baby_name: "小团", birth_date: "2025-12-02" }]);
});

test("empty demo mode starts blank and accepts a saved profile and new records", async () => {
  const empty = demoMod.create({ search: "?demo=1&empty=1" });
  assert.deepEqual(await empty.listRecords("demo"), []);
  assert.deepEqual(await empty.getProfile("demo"), []);
  assert.deepEqual(await empty.saveProfile("demo", "", ""), [{ baby_name: "", birth_date: "" }]);
  assert.deepEqual(await empty.getProfile("demo"), [{ baby_name: "", birth_date: "" }]);
  const created = await empty.createRecord("demo", {
    kind: "milestone",
    title: "第一次",
    content: "内容。",
    happenedOn: "2026-12-22",
    mediaPaths: [],
  });
  assert.equal(created[0].id, "demo-r1");
  assert.equal((await empty.listRecords("demo")).length, 1);
});

test("api demo mode delegates mutations to the demo transport", async () => {
  const api = apiMod.create({ config: {}, cloud: null, storage: null, search: "?demo=1", demo: demoMod });
  assert.equal((await api.login("u", "p")).token, "demo");
  assert.equal((await api.register("new-user", "password123")).token, "demo");
  assert.deepEqual(await api.changePassword("demo", "old", "new"), { ok: true });
  assert.deepEqual(await api.logout("demo"), { ok: true });
  assert.deepEqual(await api.uploadMedia("demo", { id: "up-2", mime: "image/png", base64: "R09PRA==" }), { ok: true });
  assert.deepEqual(await api.getMedia("demo", "up-2"), { ok: true, mime: "image/png", data: "R09PRA==" });
  const saved = await api.saveProfile("demo", "团团", "");
  assert.deepEqual(saved, [{ baby_name: "团团", birth_date: "" }]);
  const created = await api.createRecord("demo", {
    kind: "photo",
    title: "演示",
    content: "",
    happenedOn: "2026-12-22",
    tags: ["日常"],
    mediaPaths: [],
  });
  assert.equal(created[0].id, "demo-r1");
  assert.deepEqual(created[0].tags, ["日常"]);
  assert.deepEqual(await api.updateRecord("demo", "demo-r1", {
    title: "演示改",
    content: "改后正文",
    happenedOn: "2026-12-23",
    tags: ["改后标签"],
    mediaPaths: [],
  }), { ok: true });
  const updatedList = await api.listRecords("demo");
  assert.equal(updatedList.find((r) => r.id === "demo-r1").title, "演示改");
  assert.deepEqual(await api.deleteRecord("demo", "demo-r1"), { ok: true });
  assert.equal((await api.listRecords("demo")).some((r) => r.id === "demo-r1"), false);
});

test("demo transport updates records in place and deletes their media on deleteRecord", async () => {
  const demo = demoMod.create({ search: "?demo=1" });
  const before = await demo.listRecords("demo");
  const target = before.find((r) => r.kind === "diary");
  assert.deepEqual(await demo.updateRecord("demo", target.id, {
    title: "改后的标题",
    content: "改后的正文",
    happenedOn: "2026-12-30",
    tags: ["新标签", "日常"],
    mediaPaths: [],
  }), { ok: true });
  let after = await demo.listRecords("demo");
  const found = after.find((r) => r.id === target.id);
  assert.equal(found.title, "改后的标题");
  assert.equal(found.content, "改后的正文");
  assert.equal(found.happened_on, "2026-12-30");
  assert.deepEqual(found.tags, ["新标签", "日常"]);
  assert.equal(found.kind, target.kind);
  assert.equal(after.length, before.length);

  assert.deepEqual(await demo.updateRecord("demo", "missing-record", { title: "x" }), { ok: false, reason: "not_found" });
  assert.deepEqual(await demo.deleteRecord("demo", "missing-record"), { ok: false, reason: "not_found" });

  const photoRec = after.find((r) => r.kind === "photo" && r.media_paths.length > 0);
  const mediaId = photoRec.media_paths[0];
  const thumbId = lib.thumbId(mediaId);
  assert.deepEqual(await demo.deleteRecord("demo", photoRec.id), { ok: true });
  after = await demo.listRecords("demo");
  assert.equal(after.some((r) => r.id === photoRec.id), false);
  assert.equal(after.length, before.length - 1);
  assert.deepEqual(await demo.getMedia("demo", mediaId), { ok: false });
  assert.deepEqual(await demo.getMedia("demo", thumbId), { ok: false });
  assert.equal(after.flatMap((r) => r.media_paths).includes(mediaId), false);
});

test("demo getMedia renders seeded media through canvas when document exists", async () => {
  const calls = [];
  const gradient = { addColorStop: (t, c) => calls.push(["stop", t, c]) };
  const ctx = {
    createLinearGradient: (...args) => {
      calls.push(["gradient", ...args]);
      return gradient;
    },
    fillRect: (...args) => calls.push(["fillRect", ...args]),
    beginPath: () => calls.push(["beginPath"]),
    closePath: () => calls.push(["closePath"]),
    moveTo: (...args) => calls.push(["moveTo", ...args]),
    lineTo: (...args) => calls.push(["lineTo", ...args]),
    quadraticCurveTo: (...args) => calls.push(["quadraticCurveTo", ...args]),
    arc: (...args) => calls.push(["arc", ...args]),
    fill: () => calls.push(["fill"]),
  };
  const toDataURLArgs = [];
  const fakeCanvas = {
    width: 0,
    height: 0,
    getContext: (type) => {
      assert.equal(type, "2d");
      return ctx;
    },
    toDataURL: (type) => {
      toDataURLArgs.push(type);
      return "data:image/png;base64,SEVMTE8=";
    },
  };
  const fakeDocument = {
    createElement: (tag) => {
      assert.equal(tag, "canvas");
      return fakeCanvas;
    },
  };
  const previous = global.document;
  global.document = fakeDocument;
  try {
    const demo = demoMod.create({ search: "?demo=1" });
    const records = await demo.listRecords("demo");
    const mediaId = records.find((r) => r.kind === "photo").media_paths[0];
    const result = await demo.getMedia("demo", mediaId);
    assert.deepEqual(result, { ok: true, mime: "image/png", data: "SEVMTE8=" });
    assert.equal(fakeCanvas.width, 640);
    assert.equal(fakeCanvas.height, 520);
    assert.deepEqual(toDataURLArgs, ["image/png"]);
    assert.ok(calls.some(([name]) => name === "fillRect"));
    assert.ok(calls.some(([name]) => name === "arc"));
    assert.ok(calls.some(([name]) => name === "quadraticCurveTo"));
    assert.deepEqual(await demo.getMedia("demo", lib.thumbId(mediaId)), { ok: false });
  } finally {
    if (previous === undefined) delete global.document;
    else global.document = previous;
  }
});

test("demo deleteMedia removes the photo, its thumbnail and empty photo records", async () => {
  const demo = demoMod.create({ search: "?demo=1" });
  const seedId = "11111111-1111-4111-8111-11111111110f";
  const seedThumb = lib.thumbId(seedId);
  assert.deepEqual(await demo.deleteMedia("demo", seedId), { ok: true });
  assert.deepEqual(await demo.getMedia("demo", seedId), { ok: false });
  assert.deepEqual(await demo.getMedia("demo", seedThumb), { ok: false });
  const records = await demo.listRecords("demo");
  assert.equal(records.length, 14);
  assert.equal(records.flatMap((r) => r.media_paths).includes(seedId), false);

  await demo.uploadMedia("demo", { id: "new-media", mime: "image/jpeg", base64: "QUJD" });
  await demo.createRecord("demo", {
    kind: "photo",
    title: "新照片",
    content: "",
    happenedOn: "2026-12-23",
    mediaPaths: ["new-media"],
  });
  assert.equal((await demo.listRecords("demo")).length, 15);
  assert.deepEqual(await demo.deleteMedia("demo", "new-media"), { ok: true });
  assert.deepEqual(await demo.getMedia("demo", "new-media"), { ok: false });
  assert.equal((await demo.listRecords("demo")).length, 14);
});

test("real mode streamChat forwards model/messages/stream/signal to client.llm", async () => {
  const seen = [];
  const chunks = [
    { choices: [{ delta: { content: "", reasoning_content: "想一想" } }] },
    { choices: [{ delta: { content: "你好" } }] },
    { choices: [{ delta: {}, finish_reason: "stop" }] },
  ];
  const client = {
    database: { rpc: async () => ({ data: null }) },
    llm: {
      chat: {
        completions: {
          create(params) {
            seen.push(params);
            return (async function* () { for (const c of chunks) yield c; })();
          },
        },
      },
    },
  };
  const api = apiMod.create({
    config: { endpoint: "https://e", publishableKey: "k" },
    cloud: { createWorkBuddyCloud: () => client },
    storage: null,
    search: "",
    demo: null,
  });
  const signal = { aborted: false };
  const messages = [{ role: "user", content: "写个故事" }];
  const got = [];
  for await (const chunk of api.streamChat(messages, { model: "deepseek-v4.1-flash", kind: "story", signal })) {
    got.push(chunk);
  }
  assert.deepEqual(got, chunks);
  assert.equal(seen.length, 1);
  assert.deepEqual(Object.keys(seen[0]).sort(), ["messages", "model", "signal", "stream"]);
  assert.equal(seen[0].model, "deepseek-v4.1-flash");
  assert.equal(seen[0].messages, messages);
  assert.equal(seen[0].stream, true);
  assert.equal(seen[0].signal, signal);
});

test("streamChat throws a Chinese error when llm module is missing", async () => {
  const client = { database: { rpc: async () => ({ data: null }) } };
  const api = apiMod.create({
    config: { endpoint: "https://e", publishableKey: "k" },
    cloud: { createWorkBuddyCloud: () => client },
    storage: null,
    search: "",
    demo: null,
  });
  await assert.rejects(async () => {
    for await (const chunk of api.streamChat([{ role: "user", content: "hi" }], { model: "m" })) {
      void chunk;
    }
  }, /云端组件未能加载，请检查网络后刷新页面。/);
});

test("demo streamChat streams local fake text without network and rotates stories", async () => {
  const api = apiMod.create({ config: {}, cloud: null, storage: null, search: "?demo=1", demo: demoMod });
  const textOf = (chunks) => chunks.map((c) => c.choices[0].delta.content || "").join("");
  const run = async (messages, options) => {
    const chunks = [];
    for await (const c of api.streamChat(messages, options)) chunks.push(c);
    return chunks;
  };
  const storyMessages = [
    { role: "system", content: "你是童话作家。第一行标题。" },
    { role: "user", content: "宝宝小名：团团\n最近的成长记录：\n- 2026-12-20 小帽子：红帽子" },
  ];
  const first = await run(storyMessages, { model: "deepseek-v4.1-flash", kind: "story", delayMs: 0 });
  assert.equal(first[0].choices[0].delta.content || "", "");
  assert.ok(first[0].choices[0].delta.reasoning_content);
  assert.equal(first[first.length - 1].choices[0].finish_reason, "stop");
  const firstText = textOf(first);
  assert.match(firstText, /^月亮船上的小脚印\n\n/);
  assert.match(firstText, /团团/);

  const second = await run(
    [
      { role: "system", content: "上一个故事标题是《月亮船上的小脚印》，请换一个全新的场景与情节，不要重复。" },
      storyMessages[1],
    ],
    { kind: "story", delayMs: 0 }
  );
  assert.match(textOf(second), /^云朵邮差的小铃铛\n\n/);

  const polished = await run(
    [{ role: "system", content: "润色" }, { role: "user", content: "今天团团会走路了！" }],
    { kind: "polish", delayMs: 0 }
  );
  assert.match(textOf(polished), /^今天团团会走路了。那一刻，时光好像也放轻了脚步/);

  const aborted = await run(storyMessages, { kind: "story", delayMs: 0, signal: { aborted: true } });
  assert.deepEqual(aborted, []);
});
