# footprints 童话绘本改版 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 footprints 宝宝成长站从深色仪表盘改造成「云上童话绘本」：全屏视差封面、错落照片墙、滚动叙事首页、快捷上传、观片器、统一粉彩设计系统，功能零回退。

**Architecture:** 保持纯静态无构建；按职责拆成 8 个经典脚本（`js/`）+ 4 个样式文件（`css/`），共享 `window.Footprints*` 命名空间；纯逻辑集中在 UMD 风格的 `lib.js`/`api.js`/`media.js` 供 Node 测试；`?demo=1` 演示模式让所有界面在无云端凭据时可验证。

**Tech Stack:** 原生 HTML/CSS/JS（ES5 风格 IIFE，async/await 可用）、GSAP 3.13 + ScrollTrigger（jsDelivr）、LXGW WenKai + Baloo 2（jsDelivr）、Node 内置 `node --test`。

**Spec:** `docs/superpowers/specs/2026-12-22-dreamy-storybook-redesign-design.md`（执行前通读；本计划的每个决定都出自该文档 §6）

## Global Constraints

- 不用 Vue、不用构建工具、不用 ES Modules；脚本加载顺序固定：`js/lib.js → js/demo.js → js/api.js → js/media.js → js/motion.js → js/views.js → js/ui.js → js/app.js`；CSS 顺序固定：`css/base.css → css/shell.css → css/home.css → css/views.css`。
- 外部资源只允许：现有 analytics、`gsap@3.13.0/dist/gsap.min.js`、`gsap@3.13.0/dist/ScrollTrigger.min.js`、`@tencent-ai/workbuddy-cloud-sdk@dev/lib/index.global.js`、`cloud-config.js`；字体 `lxgw-wenkai-webfont@1.7.0/lxgwwenkai-regular.css`、`lxgwwenkai-bold.css`、`@fontsource/baloo-2@5.0.0/index.css`（均走 `https://cdn.jsdelivr.net/npm/`）。`CNAME`、`cloud-config.js` 不动。禁止 emoji、禁止外链图片/栅格素材，插画一律内联 SVG（`<symbol>` + `<use>`）。
- 设计令牌（`css/base.css` 的 `:root`，全部任务共用）：`--paper #FFFBF5`、`--cream #FFF4E6`、`--ink #43365C`、`--ink-soft #7A6E96`、`--ink-faint #B4ABC7`、`--sky #9AD8FF`、`--sky-soft #BDE6FF`、`--blush #FFE0EC`、`--rose #FF9DBE`、`--rose-deep #E06AA8`、`--coral #FF8E7A`、`--coral-deep #E66A55`、`--butter #FFD97A`、`--butter-deep #E6A02E`、`--mint #A9EFD6`、`--mint-deep #3BA98A`、`--lavender #C3B9FF`、`--lavender-deep #8F7EE8`、`--plum #6C5AA8`、`--radius-sm 12px`、`--radius-md 20px`、`--radius-lg 28px`、`--font-display: "LXGW WenKai","Kaiti SC","KaiTi","STKaiti",serif`、`--font-round: "Baloo 2","PingFang SC","Microsoft YaHei",sans-serif`、`--font-body: "PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif`、`--ease-spring: cubic-bezier(.34,1.56,.64,1)`、`--ease-out: cubic-bezier(.22,1,.36,1)`。
- 必须保留的 DOM id：`loginView`、`loginForm`、`username`、`password`、`loginBtn`、`loginNotice`、`appShell`、`whoami`、`signOutTop`、`nav`、`appNotice`、`view-home`、`view-timeline`、`view-gallery`、`view-diary`、`view-settings`、`editorBackdrop`、`editorForm`、`editorTitle`、`entryKind`、`entryDate`、`entryTitle`、`entryContent`、`entryTags`、`entryFiles`、`editorNotice`、`editorCancel`、`editorSave`、`babyName`、`birthDate`、`profileNotice`、`saveProfile`、`exportData`、`accountLabel`、`signOut`、`oldPassword`、`newPassword`、`confirmPassword`、`passwordNotice`、`changePasswordBtn`。新增 id 见各任务。
- 上传规则（与原 `app.js` 一致）：每记录 ≤30 张；源文件 ≤25MB；GIF ≤2MB 直传原始字节；其余 canvas 最长边 1600px JPEG，质量 0.86 起逐次 -0.08、降到 0.64 后改缩 0.8 倍，base64 ≤ 3,000,000；缩略图最长边 640px JPEG q 0.8（base64 > 300,000 时降质量到 0.6），GIF 缩略图取首帧；`thumbId` 见 Task 1。
- RPC 名称与参数名保持原样：`app_login{p_username,p_password}`、`app_session{p_token}`、`app_list_records{p_token}`、`app_get_profile{p_token}`、`app_save_profile{p_token,p_baby_name,p_birth_date}`、`app_create_record{p_token,p_kind,p_title,p_content,p_happened_on,p_tags,p_media_paths}`、`app_upload_media{p_token,p_id,p_mime,p_data}`、`app_get_media{p_token,p_id}`、`app_change_password{p_token,p_old_password,p_new_password}`、`app_logout{p_token}`；`SESSION_KEY = "footprints.session.v1"`。
- 媒体缓存为会话级：只在退出/过期（`resetSession`）时 `revokeAll()`，切视图/重渲染不得清空。
- 所有动效必须尊重 `prefers-reduced-motion: reduce`（无动效、元素直接可见）；GSAP/ScrollTrigger 缺失时静默降级。
- 旧实现参考（改版前代码，参数/校验/文案逐项对照）：`git show 9136720:app.js`、`git show 9136720:styles.css`。保留 `noindex, nofollow`；登录前页面不含任何用户数据。
- 测试命令：`node --test tests/`（在 `C:/footprints` 下，Node ≥ 22）。本地预览：`python -m http.server 4173 --directory C:/footprints`；演示：`http://localhost:4173/?demo=1`，空态：`http://localhost:4173/?demo=1&empty=1`。
- 所有 DOM 文本用 `textContent` 写入（防 XSS）；每任务结束提交一次，提交信息用给定文案。

## Review Focus

1. **旧照片没有缩略图**（改版前上传的照片、缩略图上传失败的图）：照片墙/相册/首页仍须正常出图——回退拉原图并后台补传缩略图，不得空白或报错。（测试在 Task 6 `media.test.cjs`；Task 10/13 验证）
2. **快捷上传留空说明**：标题必须自动填成 `formatDate(date) + " 的照片"`，否则 `app_create_record` 报 `invalid_title`。（测试在 Task 1 `defaultPhotoTitle`；Task 7 提交步骤使用）
3. **未授权/会话过期**：任何 RPC 抛 unauthorized 都要清会话、回登录页、提示「登录已过期，请重新登录。」，不得抛未捕获错误或卡在半登录态。（测试在 Task 3 `isUnauthorized`；Task 6 `onUnauthorized` 回调测试；Task 7/16 处理器复核）
4. **零数据（`?demo=1&empty=1`：无资料、无记录）**：首页各章、相册、时间轴、日记都显示优雅空状态，徽章为 0，Hero 用默认文案，不报错。（测试在 Task 2 `pickHomeData([])`；Task 9–15 每任务含 empty 模式验证）
5. **一次选了超过 30 张或混入非图片文件**：给出明确中文提示且不发任何上传请求。（测试在 Task 1 `validateUploadBatch`；Task 7 提交前调用并验证提示）

---

### Task 1: lib.js —— 日期、ID、标签、标题、上传校验、统计（TDD）

**Files:**
- Create: `js/lib.js`
- Test: `tests/dates.test.cjs`、`tests/thumbId.test.cjs`、`tests/basics.test.cjs`

**Interfaces:**
- Produces `window.FootprintsLib` / `module.exports`：
  - `formatDate(value) -> string`（`"2026-12-22"` → `"2026.12.22"`；空/非法 → `"—"`）
  - `monthAge(birthDateStr, dateStr) -> string`（`"第 12 个月"`；任一非法、晚于今天或早于出生 → `""`；逻辑同旧 `app.js`）
  - `daysTogether(birthDateStr, todayDateStr) -> number|null`（用 UTC 日期差，出生当天记第 1 天；空/非法/今天早于出生 → `null`）
  - `thumbId(id) -> string`（仅接受小写 UUID `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/`，否则 `""`；前 24 字符不变，末 12 个十六进制位逐位 `XOR 5`）
  - `parseTags(str) -> string[]`（按 `/[,，]/` 切分、trim、去空）
  - `defaultPhotoTitle(dateISO) -> string`（空 → `"照片"`；否则 `formatDate(dateISO) + " 的照片"`）
  - `validateUploadBatch(files, maxCount=30) -> {ok: boolean, message: string}`（先查数量：`"一次最多保存 30 张照片，请分批添加。"`；再按序查非图片文件：`"「<name>」不是图片文件。"`（`type` 不以 `image/` 开头））
  - `stats(records) -> {records, milestones, photos, diaries}`（`photos` 为所有记录 `media_paths` 总数；`media_paths` 缺失按 0）

- [ ] **Step 1: Write the failing tests**

`tests/dates.test.cjs`:
```js
const test = require("node:test");
const assert = require("node:assert/strict");
const lib = require("../js/lib.js");

test("formatDate formats ISO dates and blanks", () => {
  assert.equal(lib.formatDate("2026-12-22"), "2026.12.22");
  assert.equal(lib.formatDate(""), "—");
  assert.equal(lib.formatDate(null), "—");
});

test("monthAge handles month boundaries", () => {
  assert.equal(lib.monthAge("2025-12-01", "2026-12-22"), "第 12 个月");
  assert.equal(lib.monthAge("2025-12-20", "2026-12-01"), "第 11 个月");
  assert.equal(lib.monthAge("2025-12-01", "2025-11-30"), "");
  assert.equal(lib.monthAge("", "2026-12-22"), "");
});

test("daysTogether counts birth day as day one", () => {
  assert.equal(lib.daysTogether("2026-12-21", "2026-12-22"), 2);
  assert.equal(lib.daysTogether("2026-12-22", "2026-12-22"), 1);
  assert.equal(lib.daysTogether("2025-12-01", "2026-12-01"), 366);
  assert.equal(lib.daysTogether("2026-12-23", "2026-12-22"), null);
  assert.equal(lib.daysTogether("", "2026-12-22"), null);
});
```

`tests/thumbId.test.cjs`:
```js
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
```

`tests/basics.test.cjs`:
```js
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
});

test("stats counts records, milestones, diaries and all photos", () => {
  const records = [
    { kind: "milestone", media_paths: [] },
    { kind: "diary", media_paths: ["a", "b"] },
    { kind: "photo", media_paths: ["c"] },
  ];
  assert.deepEqual(lib.stats(records), { records: 3, milestones: 1, photos: 3, diaries: 1 });
});

test("validateUploadBatch rejects too many files and non-image files", () => {
  const img = (n) => ({ name: "p" + n + ".jpg", type: "image/jpeg" });
  const res31 = lib.validateUploadBatch(Array.from({ length: 31 }, (_, i) => img(i)));
  assert.equal(res31.ok, false);
  assert.match(res31.message, /30/);
  const resBad = lib.validateUploadBatch([{ name: "note.txt", type: "text/plain" }]);
  assert.equal(resBad.ok, false);
  assert.match(resBad.message, /note\.txt/);
  assert.equal(lib.validateUploadBatch([img(1), img(2)]).ok, true);
  assert.equal(lib.validateUploadBatch([]).ok, true);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/`
Expected: FAIL（`Cannot find module '../js/lib.js'`）

- [ ] **Step 3: Implement `js/lib.js`**

UMD 样板：`(function (root, factory) { if (typeof module === "object" && module.exports) module.exports = factory(); else root.FootprintsLib = factory(); })(typeof window !== "undefined" ? window : globalThis, function () { ... return api; });`。`monthAge` 先用 `split("-")` 转 `Date.UTC(y, m-1, d)` 比较，规则与旧 `app.js` 相同（整月差，日期不足减 1，`months < 0` 返回 `""`）。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/`
Expected: PASS（全部用例）

- [ ] **Step 5: Commit**

```bash
git add js/lib.js tests/dates.test.cjs tests/thumbId.test.cjs tests/basics.test.cjs
git commit -m "feat: add pure helper library with tests"
```

---

### Task 2: lib.js —— 排序、分组、首页选数、月份筛选、分列（TDD）

**Files:**
- Modify: `js/lib.js`
- Test: `tests/data-select.test.cjs`、`tests/layout.test.cjs`

**Interfaces:**
- Consumes: Task 1 的 `stats`、`monthKey` 同文件内实现。
- Produces（追加到 `FootprintsLib`）：
  - `sortByDateDesc(records) -> record[]`（新数组；按 `happened_on` 字符串降序；空/缺日期排最后；相等保持原相对顺序）
  - `monthKey(dateStr) -> string`（`"YYYY-MM"`，空/非法 → `""`）
  - `monthLabel(key) -> string`（`"2026-12"` → `"2026 年 12 月"`；空/非法 → `"未注明日期"`）
  - `groupByMonth(records) -> [{key, label, records}]`（按给定顺序把相邻同月记录合组）
  - `collectPhotos(records) -> [{record, mediaId}]`（全部记录的所有 `media_paths`，按记录 `happened_on` 降序，记录内保持 `media_paths` 原序）
  - `pickHomeData(records) -> {stats, photos, milestones, diaries}`（`photos = collectPhotos(records).slice(0, 12)`；`milestones` = kind=里程碑按日期降序前 6；`diaries` = kind=diary 按日期降序前 2）
  - `photoMonths(photos) -> [{key, label, count}]`（按 `key` 降序）
  - `filterPhotosByMonth(photos, key) -> photo[]`（`key` 为空或 `"all"` 返回全部，否则按 `record.happened_on` 的 `monthKey` 过滤，保持顺序）
  - `wallColumns(items, colCount) -> Array<Array>`（`i % colCount` 轮转分配；始终返回 `colCount` 个数组，`colCount < 1` 按 1）

- [ ] **Step 1: Write the failing tests**

`tests/data-select.test.cjs`:
```js
const test = require("node:test");
const assert = require("node:assert/strict");
const lib = require("../js/lib.js");
const rec = (id, date, kind = "photo", media = []) => ({ id, kind, title: id, content: "", happened_on: date, tags: [], media_paths: media });

test("sortByDateDesc sorts newest first, keeps ties stable, empty dates last", () => {
  const list = [rec("a", "2026-01-02"), rec("b", "2026-03-01"), rec("c", "2026-01-02"), rec("d", "")];
  assert.deepEqual(lib.sortByDateDesc(list).map((r) => r.id), ["b", "a", "c", "d"]);
});

test("monthKey and monthLabel", () => {
  assert.equal(lib.monthKey("2026-12-22"), "2026-12");
  assert.equal(lib.monthKey(""), "");
  assert.equal(lib.monthLabel("2026-12"), "2026 年 12 月");
  assert.equal(lib.monthLabel(""), "未注明日期");
});

test("groupByMonth groups consecutive records in given order", () => {
  const groups = lib.groupByMonth([rec("a", "2026-12-02"), rec("b", "2026-12-01"), rec("c", "2026-11-30"), rec("d", "")]);
  assert.deepEqual(groups.map((g) => [g.key, g.records.map((r) => r.id)]), [["2026-12", ["a", "b"]], ["2026-11", ["c"]], ["", ["d"]]]);
});

test("collectPhotos flattens media by record date desc, keeping in-record order", () => {
  const photos = lib.collectPhotos([rec("a", "2026-01-01", "photo", ["a1", "a2"]), rec("b", "2026-02-01", "diary", ["b1"])]);
  assert.deepEqual(photos.map((p) => p.mediaId), ["b1", "a1", "a2"]);
  assert.equal(photos[0].record.id, "b");
});

test("pickHomeData limits and orders photos, milestones, diaries", () => {
  const photoRecs = Array.from({ length: 8 }, (_, i) => rec("p" + i, "2026-0" + (i + 1) + "-10", "photo", ["m" + i + "a", "m" + i + "b"]));
  const ms = Array.from({ length: 8 }, (_, i) => rec("s" + i, "2026-0" + (i + 1) + "-05", "milestone"));
  const ds = Array.from({ length: 4 }, (_, i) => rec("d" + i, "2026-0" + (i + 1) + "-01", "diary"));
  const data = lib.pickHomeData([...photoRecs, ...ms, ...ds]);
  assert.equal(data.photos.length, 12);
  assert.equal(data.photos[0].mediaId, "m7a");
  assert.deepEqual(data.milestones.map((r) => r.id), ["s7", "s6", "s5", "s4", "s3", "s2"]);
  assert.deepEqual(data.diaries.map((r) => r.id), ["d3", "d2"]);
  assert.equal(data.stats.photos, 16);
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
```

`tests/layout.test.cjs`:
```js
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/`
Expected: FAIL（`lib.sortByDateDesc is not a function` 等）

- [ ] **Step 3: Implement the functions in `js/lib.js`**

（`sortByDateDesc` 用带原始下标的比较器保证稳定；空日期比较键传 `"\uffff"` 使之外后。月份键排序用字符串比较，空 key 置末。）

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add js/lib.js tests/data-select.test.cjs tests/layout.test.cjs
git commit -m "feat: add data selection and layout helpers"
```

---

### Task 3: api.js + demo.js —— 云端接入层与演示模式（TDD）

**Files:**
- Create: `js/api.js`、`js/demo.js`
- Test: `tests/api.test.cjs`

**Interfaces:**
- `js/api.js` 导出 `window.FootprintsApi` / `module.exports = { create, friendlyError, isUnauthorized, parseSession, ERROR_TEXT, SESSION_KEY }`：
  - `create({ config, cloud, storage, search, demo }) -> api`
    - 解析 `search`（`URLSearchParams`）：含 `demo=1` 且 `demo` 工厂存在 → `isDemo=true`，内部 transport = `demo.create({ search })`；否则 `isDemo=false`，`available = Boolean(config && config.endpoint && config.publishableKey && cloud && cloud.createWorkBuddyCloud)`，内部用 `cloud.createWorkBuddyCloud({ endpoint, oauthRelayBaseUrl, publishableKey })` 建客户端。
    - 方法（除会话存取外均返回 Promise；demo 模式直连 transport，真实模式调 `client.database.rpc(name, params)`，`{error}` 时 `throw error`，返回 `result.data`）：
      `login(username, password)` → `app_login{p_username, p_password}`；`validateSession(token)` → `app_session{p_token}`；`listRecords(token)` → `app_list_records`；`getProfile(token)` → `app_get_profile`；`saveProfile(token, babyName, birthDate)` → `app_save_profile{p_token, p_baby_name, p_birth_date}`（birthDate 为空传 `null`）；`createRecord(token, {kind, title, content, happenedOn, tags, mediaPaths})` → `app_create_record{p_token, p_kind, p_title, p_content, p_happened_on, p_tags, p_media_paths}`；`uploadMedia(token, {id, mime, base64})` → `app_upload_media{p_token, p_id, p_mime, p_data}`；`getMedia(token, id)` → `app_get_media{p_token, p_id}`；`changePassword(token, oldPassword, newPassword)` → `app_change_password{p_token, p_old_password, p_new_password}`；`logout(token)` → `app_logout{p_token}`。
    - 会话：`readSession()`（读 `storage`，校验 `token` 为 64 位小写 hex，否则 `null`；`storage` 为空/异常返回 `null`）、`writeSession(session)`（安全写入）、`clearSession()`。`storage` 可为 `null`（全部安全空操作）。
    - 错误：`api.ERROR_TEXT`（照搬旧 `app.js` 的 15 条映射）、`api.friendlyError(error, fallback)`、`api.isUnauthorized(error)`（与旧实现同逻辑）。
- `js/demo.js` 导出 `window.FootprintsDemo` / `module.exports = { create }`：
  - `create({ search }) -> transport`，与上述 RPC 方法同名同签名（异步）；解析 `empty=1` 决定种子。
  - 种子（`demo=1`）：profile `{ baby_name: "团团", birth_date: "2025-12-01" }`；14 条记录：6 条 milestone（如「第一次翻身」2026-02-14、「第一次笑出声」2026-03-08、「第一次叫妈妈」2026-05-20、「第一颗小牙」2026-06-18、「会坐啦」2026-08-02、「迈出第一步」2026-11-15）、3 条 diary（含 2~4 句正文）、5 条 photo（如「公园的下午」，共 16 个媒体 id，**必须是合法小写 UUID v4 形态**，例如 `11111111-1111-4111-8111-111111111101` 到 `…1116`，任意媒体 id 不得等于另一种子 id 的 `thumbId`）。记录字段含 `id, kind, title, content, happened_on, tags, media_paths`。
  - `validateSession` 恒返回 `{ ok: true, user: { username: "demo", displayName: "演示家庭" } }`；`login` 恒成功返回 `{ ok: true, token: "demo", user }`；`changePassword`/`logout` 返回 `{ ok: true }`。
  - `getMedia(token, id)`：命中内存上传表 → `{ ok: true, mime, data }`；命中种子 id → 浏览器端用 canvas 生成 640×520 粉彩插画图（按 seed 选色画渐变+圆形+山丘+小星光），`toDataURL("image/png")` 取 base64 返回 `{ ok: true, mime: "image/png", data }`；其余（含未回填的缩略图 id，Node 环境无 canvas）→ `{ ok: false }`。
  - `uploadMedia(token, {id, mime, base64})` 存入内存 Map 返回 `{ ok: true }`；`createRecord(token, {kind, title, content, happenedOn, tags, mediaPaths})` 生成 `id: "demo-r" + n` 并插入列表，返回 `[record]`；`listRecords` 返回记录数组（`empty=1` 返回 `[]`，`getProfile` 返回 `[]`）；`saveProfile` 更新内存 profile 返回 `[profile]`。

- [ ] **Step 1: Write the failing tests** (`tests/api.test.cjs`)

```js
const test = require("node:test");
const assert = require("node:assert/strict");
const apiMod = require("../js/api.js");
const demoMod = require("../js/demo.js");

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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/`
Expected: FAIL（`Cannot find module '../js/api.js'`）

- [ ] **Step 3: Implement `js/demo.js` then `js/api.js`**

（`api.js` 的 `create` 内把 `friendlyError`/`isUnauthorized` 绑到返回对象上，实现于顶层纯函数。演示种子数据与 canvas 画图按 Interfaces。）

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add js/api.js js/demo.js tests/api.test.cjs
git commit -m "feat: add cloud api layer and demo mode transport"
```

---

### Task 4: 设计令牌 + 基础样式 + 登录页 + 应用启动

**Files:**
- Create: `css/base.css`、`css/shell.css`、`js/app.js`、桩文件 `js/media.js`、`js/motion.js`、`js/views.js`、`js/ui.js`
- Rewrite: `index.html`
- Delete: `styles.css`、`app.js`（根目录旧文件）

**Interfaces:**
- Consumes: `FootprintsApi.create`、`FootprintsLib`。
- Produces: `window.FootprintsLib`/`FootprintsApi`/`FootprintsDemo` 外的模块桩 `window.FootprintsMedia = {}`、`window.FootprintsMotion = {}`、`window.FootprintsViews = {}`、`window.FootprintsUI = {}`（后续任务替换）；`app.js` 的启动骨架：`state`、`showLogin(message)`、`showApp()`、`restoreAuth()`、`resetSession()`、`loadAll()`（本任务为空实现）。

- [ ] **Step 1: 写 `css/base.css`**

顶部 `@import` 三条字体（见 Global Constraints）。`:root` 放 Global Constraints 列出的全部令牌 + `--shadow-soft: 0 12px 30px rgba(90,70,140,.14)`、`--shadow-card: 0 6px 0 rgba(180,160,220,.28), 0 14px 34px rgba(90,70,140,.16)`。`html,body` 纸底（`--paper` 加两团极淡粉/天径向渐变）、`--font-body`、`--ink`；可选 `body::before` 噪点（`opacity ≤ .04`）。组件类：`.hidden{display:none!important}`、`.btn`/`.btn.primary`（rose→coral 渐变、白字、`box-shadow:0 4px 0 var(--rose-deep)`、按下 `translateY(2px)` 且阴影减为 `0 2px 0`）/`.btn.ghost`（白底粉边）/`.btn.danger`；`.paper-card`（奶白底、`2px solid var(--blush)`、`--radius-lg`、`--shadow-card`）；输入框/textarea/select（奶白底、聚焦 `box-shadow:0 0 0 4px rgba(108,90,168,.18)`、描边 `--plum`）；`.chip`、`.tag`；`.notice`/`.notice.error`；`.empty`（虚线粉边）；`:focus-visible` 统一 `outline: 3px solid var(--plum); outline-offset: 2px`；标题类 `h1,h2,h3,.font-display{font-family:var(--font-display)}`；全局 `@media (prefers-reduced-motion: reduce)` 关闭动画/过渡（沿用旧写法）。

- [ ] **Step 2: 重写 `index.html` 骨架**

`<head>`：保留 charset/viewport/`robots noindex,nofollow`/title `footprints · 宝宝成长绘本`/analytics 脚本；`<link>` 依序 `css/base.css`、`css/shell.css`、`css/home.css`（空文件占位可先不引，本任务只建 base/shell 两个文件并引入）、`css/views.css`（同上，后续任务创建后加入 link）。`<body>` 顶部一个隐藏的内联 SVG sprite 容器 `<svg id="sprite" width="0" height="0" aria-hidden="true"><defs>…</defs></svg>`（本任务放入：背景云 `#cloud`、星点 `#spark`、脚印 logo `#logo-foot`、纸飞机 `#plane`、热气球 `#balloon`、登录场景用的山丘 `#hills` 等 symbol；风格按 spec §6.1：圆润、渐变/平涂粉彩、1.5–2px 圆头线）。主体结构：
```html
<div id="loginView"> 登录场景 + 登录卡 </div>
<div id="appShell" class="hidden"> 顶栏占位 + <nav id="nav"> + 五个视图 section 占位 </div>
```
登录区保留 id `loginView`、`loginForm`、`username`、`password`、`loginBtn`、`loginNotice`，标题「欢迎回来」、副句「这里只属于你和家人」、按钮文案「翻开绘本」、底部提示沿用旧文案。`appShell` 内含 `#appNotice`、`#view-home`、`#view-timeline`、`#view-gallery`、`#view-diary`、`#view-settings`（后四个先放 `<div class="empty">…</div>` 占位）与 `#whoami`、`#signOutTop`、`#nav`。
脚本顺序（`</body>` 前）：analytics 在 head；`gsap@3.13.0/dist/gsap.min.js`、`gsap@3.13.0/dist/ScrollTrigger.min.js`、workbuddy-cloud-sdk、`cloud-config.js`、`js/lib.js`、`js/demo.js`、`js/api.js`、`js/media.js`、`js/motion.js`、`js/views.js`、`js/ui.js`、`js/app.js`。删掉旧 `<link href="styles.css">` 与旧 `<script src="app.js">`。

- [ ] **Step 3: 建四个模块桩**

`js/media.js` 等各写 `(function (root) { root.FootprintsMedia = {}; })(typeof window !== "undefined" ? window : globalThis);`（命名按模块）。

- [ ] **Step 4: 写 `css/shell.css` 登录部分 + `js/app.js` 启动/登录**

`css/shell.css`：`#loginView` 全屏 `min-height:100svh` 场景（渐变天空 `#BFE9FF → #FFE3F0 → #FFF3D6`、绝对定位云朵层带缓慢 CSS 漂浮 keyframes、日月光晕、山丘底部、纸飞机/热气球位置、星点闪烁 keyframes）；登录卡 `.login-card` 奶白、`max-width: 440px`、`--radius-lg`、厚底影、CSS 入场动画（`card-in` 弹性升起 keyframes，约 .7s `--ease-spring`）；`.brand-mark` 渐变圆角方块内嵌脚印 SVG；输入行、错误 `.notice.error` 样式复用 base。
`js/app.js` 启动（IIFE），顶部统一别名：`var L = window.FootprintsLib;`（`M = FootprintsMotion`、`V = FootprintsViews`、`UI = FootprintsUI` 在 Task 5/7 接入时补上）：
- `api = FootprintsApi.create({ config: window.FOOTPRINTS_CLOUD_CONFIG, cloud: window.WorkBuddyCloud, storage: safeStorage(), search: location.search, demo: window.FootprintsDemo })`（`safeStorage()` 返回 try/catch 包装的 `localStorage` 或 `null`）。
- `!api.available && !api.isDemo` → 渲染加载失败兜底页（沿用旧文案「云端组件未能加载，请检查网络后刷新页面。」，用新样式）。
- `$("loginForm")` 提交：校验非空（「请输入账号。」「请输入密码。」）→ `api.login` → `data.ok === false` 时按旧逻辑区分 `locked`（「尝试次数过多，账号已暂时锁定，请 N 分钟后再试。」）与「账号或密码不正确，请重试。」→ 成功写 `state.session = { token, user }`、`api.writeSession`、清空密码、`showApp()`、`await loadAll()`（本任务 `loadAll` 为空函数）；网络错误「登录失败，请检查网络后重试。」；按钮禁用/恢复。
- `restoreAuth()`：`api.isDemo` → `validateSession("demo")` 成功直接 `showApp()` + `loadAll()`；否则 `api.readSession()`：无 → `showLogin()`；有 → `api.validateSession(token)`，失败 `resetSession()` + `showLogin("登录已过期，请重新登录。")`，成功更新 `state.session`、`writeSession`、`showApp()`、`loadAll()`；异常 `showLogin("暂时无法连接服务，请检查网络后刷新重试。")`。
- `resetSession()`：清 `state.session/records/profile`、`api.clearSession()`（媒体 revoke 在 Task 6 接入）。
- `signOut()`：`resetSession()`、重置表单、`showLogin()`、`api.logout(token)` 尽力而为；绑定 `#signOutTop` 与（Task 16 的）`#signOut` 用事件委托 `document.addEventListener("click", … [data-action="sign-out"] …)`。
- `showApp()`：隐藏 `#loginView`、显示 `#appShell`；提供 `userLabel()` 辅助（返回 `state.session.user` 的 `displayName || username || "已登录"`），设置 `#whoami` 为 `userLabel()`（Task 16 的 `#accountLabel` 复用）。
- 工具：`notice(el, message, kind)`（同旧实现）。

- [ ] **Step 5: 删除旧文件并验证**

`git rm styles.css app.js`（`js/app.js` 是新文件，不冲突）。
验证：`node --test tests/` 全 PASS；`python -m http.server 4173 --directory C:/footprints` 后：
- 打开 `http://localhost:4173/`（清过 localStorage）→ 看到新登录页（插画场景 + 卡片），控制台无 404/报错；
- 打开 `http://localhost:4173/?demo=1` → 自动进入 `#appShell`（占位视图），无控制台错误。

- [ ] **Step 6: Commit**

```bash
git add index.html css/base.css css/shell.css js/app.js js/media.js js/motion.js js/views.js js/ui.js
git add -u styles.css app.js
git commit -m "feat: new design tokens, login page and app bootstrap"
```

---

### Task 5: 外壳 —— 悬浮顶栏、云朵 Dock、上传 FAB、视图切换、Toast 与 motion.js 基础

**Files:**
- Modify: `index.html`、`css/shell.css`、`js/motion.js`（替换桩）、`js/ui.js`（加 toast）、`js/app.js`

**Interfaces:**
- Produces `window.FootprintsMotion`（`hasGsap()` 时 `gsap.registerPlugin(ScrollTrigger)` 一次）：
  - `reduced() -> boolean`；`ready() -> boolean`（非 reduced 且 gsap+ScrollTrigger 可用）
  - `killAll()`（kill 全部 ScrollTrigger 与全局 tween）；`refresh()`（`ScrollTrigger.refresh()`）
  - `reveal(targets, {y=36, rotate=0, stagger=0.08, duration=0.7, start="top 85%"} = {})`：`targets` 为数组/NodeList；每组用一个 ScrollTrigger `once:true`，`gsap.from` 位移/旋转/透明度到终态（元素默认在 CSS 中完全可见；`!ready()` 直接 return）
  - `parallax(el, {distance=60, trigger=el.closest("[data-parallax-scope]") || el.parentElement} = {})`：`gsap.fromTo(el, {y: -distance/2}, {y: distance/2, ease:"none", scrollTrigger:{trigger, scrub:true, start:"top bottom", end:"bottom top"}})`；`!ready()` 直接 return
  - `float(el, {y=8, duration=3.4, delay=0} = {})`：无限 yoyo 上下漂浮
  - `countUp(el, target, {duration=1.4} = {})`：进入视口时从 0 数到 `target`（`snap:{innerText:1}`），结束写终值；`!ready()` 直接写终值
  - `drawPath(pathEl, {trigger} = {})`：取 `getTotalLength()` 设 dasharray/dashoffset，按滚动 scrub 画完；`!ready()` 不处理（整条可见）
  - `sparkleBurst(hostEl, {count=10} = {})`：在 host 内生成 count 个星形 SVG 小点向外爆开淡出后移除；`!ready()` 直接 return
  - `viewEnter(rootEl)`：视图切换入场（`rootEl` 子元素淡入上移 16px，stagger 0.05，`power3.out`）
- Produces `FootprintsUI.toast(message, kind="ok")`：在 `#toastHost` 顶部居中弹出胶囊（`kind === "error"` 玫红底白字，否则奶白底墨字+粉边），3.2s 自动滑出移除。
- DOM：`header.topbar`（左 `.brand-chip`：`#logo-foot` + `footprints`；右 `.user-chip`：`#whoami` + `#signOutTop[data-action="sign-out"]`）；`<nav id="nav" class="dock" aria-label="主导航">` 5 个 `button[data-view="home|timeline|gallery|diary|settings"]` 各含内联 SVG 图标 + 文字（首页/时间轴/相册/日记/设置）；`<button id="uploadFab" data-action="open-upload" aria-label="放一张新照片">` 云朵形 + 加号（rose→coral 渐变、bobbing 动画）；`<div id="toastHost">`；`#appNotice` 顶部提示条。

- [ ] **Step 1: 实现 `js/motion.js`**（按 Interfaces 全部 10 个方法；文件末尾挂 `window.FootprintsMotion`，无需 module.exports）
- [ ] **Step 2: 加 UI.toast 到 `js/ui.js`**（UMD 或 `window.FootprintsUI.toast = …`）；`js/app.js` 顶部补别名 `var M = window.FootprintsMotion;`
- [ ] **Step 3: `index.html` 写入顶栏、Dock、FAB、`#toastHost`、`#appNotice`**，各视图占位保留 `class="empty"` 占位；`#view-home` 占位文案「长卷加载中」。
- [ ] **Step 4: `css/shell.css` 追加**：`.topbar`（`position:fixed; top:0; left:0; right:0; z-index:30;` 透明、左右贴边 `padding: 14px 18px`、flex space-between、pointer-events 只给子元素）、`.brand-chip`/`.user-chip`（奶白半透明胶囊、blur）、`.dock`（`position:fixed; bottom:calc(14px + env(safe-area-inset-bottom)); left:50%; transform:translateX(-50%); z-index:30;` 奶白毛玻璃胶囊、`box-shadow: var(--shadow-card)`，按钮 64px 宽纵向图标+11px 文字、`aria-current="page"`/`.active` 时 rose→coral 渐变胶囊白字 + `animation: dock-bounce .35s var(--ease-spring)`）、`#uploadFab`（`position:fixed; right:18px; bottom:calc(92px + env(safe-area-inset-bottom)); z-index:31; width:58px; height:58px;` 圆形渐变、`0 4px 0 var(--rose-deep)` 厚底影、bobbing keyframes）、`.toast` 动画、`#appNotice` 定位、`.view` 基础块（`padding-top: 76px; padding-bottom: 120px`）、reduced-motion 下关闭 CSS 动画。
- [ ] **Step 5: `js/app.js` 接入**：`switchView(view)`（切换 `.hidden`、Dock 按钮 `.active` + `aria-current`、`M.killAll()`、`M.viewEnter($("view-"+view))`、`window.scrollTo({top:0})`）；委托点击 `[data-view]` → `switchView`；`showApp()` 后默认 `switchView("home")`；`signOut` 委托 `[data-action="sign-out"]` 同时覆盖 `#signOutTop`。
- [ ] **Step 6: 验证（浏览器）**

`http://localhost:4173/?demo=1`：顶栏品牌/用户名可见，底部 5 项 Dock 可切换 5 个占位视图且激活项高亮跳动，右下云朵 FAB 可见（点击暂无事），切换视图有入场动画；DevTools 模拟 `prefers-reduced-motion: reduce` 后一切静态可见。控制台无报错。`node --test tests/` 仍全 PASS。

- [ ] **Step 7: Commit**

```bash
git add index.html css/shell.css js/motion.js js/ui.js js/app.js
git commit -m "feat: floating shell with dock, upload fab and motion helpers"
```

---

### Task 6: media.js —— 压缩、缩略图、上传、会话缓存、懒加载与补传（TDD）

**Files:**
- Modify: `js/media.js`（替换桩）
- Test: `tests/media.test.cjs`

**Interfaces:**
- Produces `window.FootprintsMedia` / `module.exports = { create }`：
  `create({ api, getToken, onUnauthorized, urls, makeThumb }) -> media`
  - `api`：`getMedia/uploadMedia/isUnauthorized`（`FootprintsApi` 实例或 demo transport 包装）；`getToken() -> string|null`；`onUnauthorized(error)`；`urls` 默认 `window.URL`（需 `createObjectURL/revokeObjectURL`）；`makeThumb` 可选，默认浏览器实现：`async (blob, mime) => { mime:"image/jpeg", base64 }`（最长边 640px、q 0.8→0.6、base64 ≤ 300,000；GIF 取首帧）。
  - `preparePhoto(file) -> Promise<{mime, base64, thumb}>`（规则见 Global Constraints；`thumb` 为 `makeThumb` 结果或 `null`；失败抛出与旧实现相同的中文错误文案）
  - `uploadFiles(files, onProgress) -> Promise<string[]>`：逐张顺序执行；每张开始前 `onProgress(i, total)`（i 从 1 起）；先传原图（`api.uploadMedia(token, {id, mime, base64})`，`!saved || !saved.ok` 抛「照片上传失败，请重试。」），再尽力传缩略图（`thumbId(id)`；失败静默）；返回原图 id 列表。
  - `mediaUrlFor(id, {variant="thumb"} = {}) -> Promise<string|null>`：
    - 缓存键：缩略图 `"t:"+id`、原图 `"f:"+id`；`mediaUrls` 存已建 Blob URL，`mediaPending` 存进行中的 Promise。
    - `variant==="thumb"`：先取缩略图（`api.getMedia(token, thumbId(id))`，`thumbId` 为空则视为缺失）；`{ok:true, data, mime}` → 建 Blob URL 缓存于 `"t:"+id` 返回；缺失（`!ok` 或非 unauthorized 错误）→ 回退取原图（缓存 `"f:"+id`）并在后台入队补传（串行队列，并发 1：`makeThumb(blob)` → `api.uploadMedia(token, {id: thumbId(id), mime, base64})`，成功后用缩略图 Blob URL 写入 `"t:"+id` 供后续使用；任何失败静默，同一 id 只尝试一次）→ 返回原图 URL。
    - `variant==="full"`：直接取原图（同缺失时返回 `null`）。
    - 任何 RPC 抛出的错误若 `api.isUnauthorized(error)` 为真 → 调 `onUnauthorized(error)` 并返回 `null`；`getToken()` 为 null → 返回 `null`。
  - `fullUrlFor(id) -> Promise<string|null>`（= `mediaUrlFor(id, {variant:"full"})`）
  - `mountLazy(rootEl)`：对 `rootEl.querySelectorAll("img[data-media-id]")` 中未绑定的图片建 IntersectionObserver（`rootMargin:"320px"`），进入视口时按 `data-variant`（默认 `"thumb"`）取 URL 赋 `img.src`，成功后加 `is-loaded` 类、失败保留骨架；`revokeAll()` 时断开。
  - `revokeAll()`：revoke 全部已建 Blob URL、清空 `mediaUrls/mediaPending/补传队列/尝试记录`、断开观察器。

- [ ] **Step 1: Write the failing tests** (`tests/media.test.cjs`)

```js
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/`
Expected: FAIL（`mediaMod.create is not a function` 等）

- [ ] **Step 3: Implement `js/media.js`**（UMD；解 base64 用全局 `atob` + `Uint8Array` + `Blob`，Node ≥ 22 与浏览器都有；浏览器专用 API 仅在 `preparePhoto`/`mountLazy`/默认 `makeThumb` 内使用时才触碰 `document/FileReader/Image/canvas`）
- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add js/media.js tests/media.test.cjs
git commit -m "feat: media pipeline with thumbnails, session cache and backfill"
```

---

### Task 7: 数据加载 + 快捷上传面板 + 编辑器弹窗 + 全页拖拽

**Files:**
- Modify: `index.html`、`css/shell.css`、`js/ui.js`、`js/views.js`（临时首屏列表）、`js/app.js`

**Interfaces:**
- Consumes: `FootprintsMedia.create({ api, getToken, onUnauthorized, urls })`、`FootprintsLib.validateUploadBatch/defaultPhotoTitle/parseTags`、`FootprintsUI.toast`。
- Produces:
  - `FootprintsUI.openOverlay(id)` / `FootprintsUI.closeOverlay(id)`（给 `[data-overlay]` 容器加/remove `.open` 与 `aria-hidden`、锁 body 滚动、记录并恢复焦点、把焦点移入容器；容器内点 `[data-overlay-close]` 或点遮罩关闭）；`FootprintsUI.initOverlays()`（绑定 Esc 关闭最上层、遮罩点击）；`FootprintsUI.showDragOverlay(on)`。
  - `js/views.js` 导出 `el(tag, className, text)`、`polaroid(photo, opts)`、`emptyState(illustrationId, title, text, ctaHtml)`（本任务先建 `el` 与临时 `renderHome(root, model)`：标题「记录列表（临时）」+ 两个临时按钮 `<button data-action="open-editor" data-kind="milestone">记录里程碑</button>`、`<button data-action="open-editor" data-kind="diary">写一篇</button>` + 每条记录一行（标题、日期、首张照片缩略图 `<img data-media-id data-variant="thumb">`，缩略图包在 `<button data-action="open-lightbox" data-list="record" data-record-id="…">` 里，为 Task 8 做准备）。后续任务替换正式渲染。首次数据加载完成前 `#view-home` 显示 `.home-loading`（云朵图标 + 「正在翻开绘本…」），`loadAll()` 成功后由渲染替换。
  - `js/app.js`：`state = { session, records, profile, view, quickFiles: [], editorFiles? (取自 input) }`；`loadAll()`：`api.listRecords` + `api.getProfile` → 填 `state.records/profile` → `renderAll()`；`renderAll()`：`M.killAll()` → `Views.renderHome($("view-home"), { profile, home: L.pickHomeData(records) })` → `media.mountLazy($("view-home"))` → `M.refresh()`。任何 RPC 错误 `api.isUnauthorized` → `resetSession()` + `showLogin("登录已过期，请重新登录。")`，否则 `notice($("appNotice"), "读取记录失败：" + api.friendlyError(error, "请稍后重试。"), "error")`。
  - 快捷上传 DOM（overlay，`data-overlay`）：`#quickUpload` 内 `#quickDropzone`（可点触发隐藏 `input#quickFiles[type=file][accept="image/*"][multiple]`）、`#quickPreview`（已选缩略图网格 + 每张移除按钮）、`#quickCount`（「已选 N 张」）、`#quickDate`（默认今天）、`#quickCaption`（placeholder「例如：第一次去公园」，maxlength 120）、`#quickTags`（placeholder「走路, 户外, 第一次」）、`#quickNotice`、`#quickCancel`（`data-overlay-close`）、`#quickSubmit`（「贴进绘本」）。标题「贴一张新照片」+ 关闭按钮。文案：投放区「点这里选照片，或把照片拖进来」/「可多选，一次最多 30 张，自动压缩后保存到云端」；成功 toast「已贴进照片墙」。
  - 编辑器 DOM（保留全部旧 id，`data-overlay`）：`#editorBackdrop` 内 `#editorTitle`、`#editorForm`、`#entryKind`（仅 `milestone`「里程碑 · 第一次」、`diary`「成长日记」两项）、`#entryDate`、`#entryTitle`、`#entryContent`、`#entryTags`、`#entryFiles`、`#editorNotice`、`#editorCancel`、`#editorSave`（「保存记录」）。
  - 拖拽遮罩 `#dragOverlay`（全屏粉彩虚化 + 文案「松开手，把照片贴进绘本」）。
- 交互规则：
  - 选中/拖入文件统一走 `addQuickFiles(fileList)`：`L.validateUploadBatch(files)` 不通过 → `notice($("quickNotice") | toast, message, "error")` 且不加入；通过则并入 `state.quickFiles`（总数仍 ≤30），重绘预览（用 `URL.createObjectURL(file)`，移除时 revoke）。
  - 提交：取 `date = $("quickDate").value`（空 → 提示「请选择日期。」）、`title = $("quickCaption").value.trim() || L.defaultPhotoTitle(date)`、`tags = L.parseTags(...)`；按钮禁用、`notice($("quickNotice"), "正在贴…", "ok")`；`media.uploadFiles(state.quickFiles, (i, n) => notice($("quickNotice"), "正在贴第 " + i + " / " + n + " 张…", "ok"))` → `api.createRecord(token, { kind: "photo", title, content: "", happenedOn: date, tags, mediaPaths: ids })` → 成功：`closeOverlay("quickUpload")`、清空队列与预览并 revoke 临时 URL、`UI.toast("已贴进照片墙")`、`M.sparkleBurst($("uploadFab"))`、`await loadAll()`；失败：`api.isUnauthorized` → 回登录，否则 `notice($("quickNotice"), api.friendlyError(error, "保存失败，请稍后重试。"), "error")`；finally 恢复按钮。
  - 编辑器提交：类型/日期/标题（必填）/内容/标签/可选照片（同样 `validateUploadBatch`）；照片先 `media.uploadFiles` 再 `api.createRecord`（kind 取下拉值；`milestone`/`diary` 标题必填，空则提示 `ERROR_TEXT.invalid_title`）；成功 `closeOverlay("editorBackdrop")`、toast「记录已保存」、`loadAll()` 并 `switchView(kind === "milestone" ? "timeline" : "diary")`。
  - 全页拖拽：`window` 上 `dragenter/dragover`（`dataTransfer.types` 含 `Files` 且已登录、无 overlay 打开）→ `UI.showDragOverlay(true)`；`dragleave`（`relatedTarget === null`）或 `drop` → 隐藏；`drop` → 取 `e.dataTransfer.files` 打开 `#quickUpload` 并 `addQuickFiles`，`e.preventDefault()`。
  - 委托点击 `[data-action]`：`open-upload` → 重置面板并 `openOverlay("quickUpload")`；`open-editor`（`data-kind`）→ 重置表单、默认今天、`openOverlay("editorBackdrop")`。
  - `window` 尺寸变化超过断点（720px）时不做处理（后续任务按需）。

- [ ] **Step 1: `index.html` 加入 `#quickUpload`、`#editorBackdrop`、`#dragOverlay` 结构与内联 SVG 图标**（上传云朵图标、关闭叉、加号、小相机等 symbol）
- [ ] **Step 2: `css/shell.css` 追加浮层样式**：`[data-overlay]` 全屏遮罩（`position:fixed; inset:0; z-index:50; background:rgba(67,54,92,.45); backdrop-filter:blur(6px); display:none` / `.open{display:grid; place-items:center}`）、奶白 `.overlay-card`（`max-width:560px`；移动端 `max-height:92svh; overflow:auto; align-self:end; border-radius:28px 28px 0 0`）、投放区虚线、预览网格拍立得小卡、`#dragOverlay` 全屏 z-60 粉彩遮罩。
- [ ] **Step 3: 实现 `js/ui.js` 浮层工具 + `js/views.js` 的 `el` 与临时 `renderHome`**
- [ ] **Step 4: 实现 `js/app.js` 的 `loadAll`/`renderAll`/上传/编辑器/拖拽/委托**
- [ ] **Step 5: 验证（浏览器，demo 模式）**

`?demo=1`：首页出现临时记录列表与缩略图（首轮走「原图回退 + 后台补传」，控制台无错）；点 FAB → 面板打开，选 1~2 张本地图片 → 预览出现、可移除 → 贴进绘本 → 出现「正在贴第 i / n 张…」→ toast「已贴进照片墙」→ 列表新增记录（标题为 `YYYY.MM.DD 的照片` 或填写内容）；点临时「写一篇」/「记录里程碑」按钮 → 编辑器打开并预选对应类型 → 保存成功出现「记录已保存」toast 并切到对应视图占位页；拖文件到窗口出现遮罩、松手进面板；`?demo=1&empty=1` 列表显示空文案不报错；`node --test tests/` 全 PASS。

- [ ] **Step 6: Commit**

```bash
git add index.html css/shell.css js/ui.js js/views.js js/app.js
git commit -m "feat: quick photo upload sheet, editor modal, drag-and-drop and data loading"
```

---

### Task 8: 观片器 Lightbox

**Files:**
- Modify: `index.html`、`css/shell.css`、`js/ui.js`、`js/app.js`

**Interfaces:**
- DOM（`data-overlay`）：`#lightbox` 内 `#lbBackdrop`、`#lbFrame`（奶白卡纸相框，内 `#lbImg` + 加载骨架 `#lbSpinner`）、说明卡 `.lb-caption`（`#lbTitle`、`#lbMeta`、`#lbBody`、`#lbTags`）、`#lbCount`（「3 / 24」）、`#lbPrev`、`#lbNext`、`#lbClose`。
- `FootprintsUI.initLightbox({ getThumbUrl, getFullUrl })`：两个依赖均为 `(mediaId) -> Promise<string|null>`（app 传 `media.mediaUrlFor` 与 `media.fullUrlFor`）。
- `FootprintsUI.openLightbox(items, startIndex)`：`items = [{record, mediaId, title, meta}]`（由 app 组装：`title = record.title || "成长照片"`，`meta = formatDate(happened_on) + (月龄 ? " · " + 月龄 : "")`）；`record.content` 与 `record.tags` 直接读取。打开时复用 overlay 机制（锁滚动、焦点移入/恢复）：先用缩略图占位，再 `getFullUrl` 拉原图（加载中显示 `#lbSpinner` 骨架微光，原图到位替换 `#lbImg.src`）；预取相邻两张原图。
- 键盘：`ArrowLeft/ArrowRight` 上一张/下一张（循环）、`Escape` 关闭（由 `initOverlays` 统一处理最上层）。触摸：在 `#lbFrame` 上 `pointerdown/pointerup` 水平位移 > 40px 切图。点击遮罩或 `#lbClose` 关闭。切换后 `#lbCount` 更新为 `(index+1) + " / " + items.length`。
- `js/app.js`：`resolveLightboxItems(list, recordId)`：`"record"` → 该记录 `media_paths` 映射 `{record, mediaId}`；`"wall"` → `homeData.photos`；`"gallery"` → 当前相册过滤后的可见照片（Task 13 前返回 `lib.collectPhotos(state.records)`）；每项补 `title: record.title || "成长照片"`、`meta: L.formatDate(record.happened_on) + (monthAge ? " · " + monthAge : "")`。委托点击 `[data-action="open-lightbox"]`（读 `data-list`、`data-record-id`、`data-media-id`）→ 找到起始下标 → `UI.openLightbox(items, idx)`。

- [ ] **Step 1: `index.html` 写 `#lightbox` 结构**（含星星点缀 SVG）
- [ ] **Step 2: `css/shell.css` 追加观片器样式**：模糊奶白/梅紫背景、相框阴影、`#lbImg{max-width:92vw; max-height:78vh; object-fit:contain; border-radius:12px}`、说明卡、圆形翻页/关闭按钮（44px）、骨架微光 keyframes、移动端布局（说明卡下移、可滚动）。
- [ ] **Step 3: 实现 `js/ui.js` lightbox 控制器** 与 **`js/app.js` 解析与委托**
- [ ] **Step 4: 验证（demo）**

`?demo=1` → 点临时列表缩略图 → 观片器打开显示 demo 生成图；`←`/`→` 切换、计数变化、`Esc` 关闭并恢复焦点；在触摸模拟下左右滑动可切图；控制台无错。

- [ ] **Step 5: Commit**

```bash
git add index.html css/shell.css js/ui.js js/app.js
git commit -m "feat: dreamy lightbox viewer with keyboard and swipe"
```

---

### Task 9: 首页长卷 · 视差封面 Hero

**Files:**
- Create: `css/home.css`
- Modify: `index.html`（link 引入 `css/home.css`）、`js/views.js`（替换临时 `renderHome`）、`js/app.js`（`wireMotion(root)` 接入）

**Interfaces:**
- `FootprintsViews.renderHome(root, { profile, home })`：`home` 为 `L.pickHomeData(records)` 结果。本任务输出 `#chapter-hero`（后续任务往同一渲染函数追加 `#chapter-wall`、`#chapter-milestones`、`#chapter-badges`、`#chapter-diaries`、`#chapter-ending`）。
- `js/app.js` 的 `wireMotion(root)`（每次渲染后调用）：
  ```js
  function wireMotion(root) {
    if (!window.FootprintsMotion) return;
    root.querySelectorAll("[data-reveal-group]").forEach(function (g) { M.reveal(g.children); });
    root.querySelectorAll("[data-reveal]").forEach(function (el) { M.reveal([el]); });
    root.querySelectorAll("[data-float]").forEach(function (el) { M.float(el, { y: Number(el.dataset.float) || 8, delay: Math.random() * -3 }); });
    root.querySelectorAll("[data-parallax]").forEach(function (el) { M.parallax(el, { distance: Number(el.dataset.parallax) || 60 }); });
    root.querySelectorAll("[data-countup]").forEach(function (el) { M.countUp(el, Number(el.dataset.countup) || 0); });
    root.querySelectorAll("path[data-draw-path], line[data-draw-path]").forEach(function (p) { M.drawPath(p); });
  }
  ```
  视图渲染后按序调用：`media.mountLazy(root)` → `wireMotion(root)` → `M.refresh()`。
- Hero 内容（`#chapter-hero`，`min-height:100svh`，`position:relative; overflow:hidden`）：
  - 背景层（`aria-hidden="true"`）：天空渐变；`data-parallax` 云朵层（远云 30、中云 60、热气球/纸飞机 90、近景云 -40 等，用 sprite `<use href="#cloud">` 等）；右上太阳光晕 `.hero-sun`；散布星点 `.twinkle`（CSS 闪烁）。
  - 内容（`position:relative; z-index:2`，居中）：eyebrow `footprints · 宝宝成长绘本`（`--font-round`）；`h1.hero-name`（文楷，`clamp(56px, 10vw, 112px)`，`data-reveal`）：`profile && baby_name ? baby_name : "我们的宝贝"`；手绘下划线 SVG（`path[data-draw-path]`，粉彩色）；副句（`data-reveal`）：有 `baby_name` → `baby_name + "，一步一步长大"`，否则「一步一步，记下你的成长」；信息行 `.hero-meta`（`data-reveal`）：有 `birth_date` → `出生于 ` + `formatDate` +（`daysTogether` 非 null 时 ` · 已陪伴 N 天`），否则「那些细小的第一次，值得被好好保存。」；CTA 行：`<button class="btn primary" data-action="open-upload">放一张新照片</button>`、`<button class="btn ghost" data-action="switch-view" data-view="gallery">翻开相册</button>`。
  - 漂浮拍立得簇 `.hero-polaroids`：`home.photos.slice(0, 5)` → `polaroid(photo, { list: "wall", tilt: 交替 -7°~7°, float: true })`（`data-float` + `data-parallax` 小距离）；无照片 → 3 张插画样片拍立得（本任务在 sprite 新增正方形样片 symbol `#ill-sample-bear`、`#ill-sample-sun`、`#ill-sample-rainbow`，加 `opacity:.85`）+ 虚线标签「你的第一张照片会贴在这里」。
  - 底部 `.scroll-hint`（`data-reveal`）：「往下翻一页」+ 弹跳箭头（CSS）。
- `FootprintsViews.polaroid(photo, { list = "wall", tilt = 0, float = false, size } = {}) -> HTMLElement`（本任务实现，后续复用）：`<figure class="pola" data-tilt>` 内含 `.pola-tape`（纸胶带 CSS）、`<img data-media-id="${mediaId}" data-variant="thumb" loading="lazy" alt="${title}">`、`<figcaption><span class="pola-date">日期(formatDate)</span><span class="pola-title">标题</span></figcaption>`（标题为空则只渲染日期）；外层包 `<button class="pola-btn" data-action="open-lightbox" data-list="${list}" data-media-id record-id>`（button 样式重置）。`tilt` 写入 `style.setProperty("--tilt", tilt + "deg")`。

- [ ] **Step 1: 写 `css/home.css`**（hero 天空渐变、层定位、`.hero-name` 文楷+渐变文字/墨色、`.hero-meta` chip、`.hero-polaroids` 绝对布局与 `.pola` 拍立得样式（白框、`transform: rotate(var(--tilt))`、胶带 `::before` 斜贴粉彩条、悬停摆正抬起）、`.scroll-hint` 弹跳、`@media (max-width:720px)` 堆叠与缩小字号、reduced-motion 关闭 CSS 动画）
- [ ] **Step 2: `js/views.js`**：实现 `el`、`polaroid`、`emptyState(illustrationId, title, text)`、`renderHome` 的 hero 章节（其余章节先输出空 `<section>` 占位注释 `<!-- 后续任务填充 -->`）
- [ ] **Step 3: `js/app.js`**：`renderAll()` 组装 `{ profile: state.profile, home: L.pickHomeData(state.records) }` 调 `Views.renderHome` → `media.mountLazy` → `wireMotion` → `M.refresh()`；`switchView("home")` 时同样 mountLazy + refresh；`index.html` 加 `<link rel="stylesheet" href="css/home.css">`
- [ ] **Step 4: 验证（demo）**

`?demo=1`：Hero 全屏天空 + 云朵层视差（滚动时各层速度不同）、宝宝名「团团」+ 下划线描画、陪伴天数、5 张最新照片拍立得浮现并可点击开观片器（`data-list="wall"` 列表工作正常）、滚动到底再回顶无残留残影；`?demo=1&empty=1`：显示「我们的宝贝」、默认副句、3 张样片拍立得与虚线标签，不报错；移动窄屏（375px）布局正常。控制台无错。

- [ ] **Step 5: Commit**

```bash
git add css/home.css index.html js/views.js js/app.js
git commit -m "feat: storybook hero with parallax layers and floating polaroids"
```

---

### Task 10: 首页长卷 · 时光照片墙章节

**Files:**
- Modify: `css/home.css`、`js/views.js`

**Interfaces:**
- `renderHome` 追加 `<section id="chapter-wall" class="home-section">`：
  - 标题区：eyebrow `PHOTO WALL`（`--font-round`）、`h2`「时光照片墙」（文楷）、副句「把日子一张张贴起来」（`data-reveal`）；右侧 `<button class="btn ghost" data-action="switch-view" data-view="gallery">查看全部</button>`。
  - `home.photos.length > 0`：列数 `cols = window.matchMedia("(max-width: 720px)").matches ? 2 : 4`；`L.wallColumns(home.photos, cols)` 生成 `.wall-grid`（CSS grid `repeat(cols, 1fr)`，`align-items:start`），每列 `.wall-col` 加 `data-parallax`（值在 ±40~90 内交替：如桌面 `60,-70,80,-50`，移动 `50,-60`），列内拍立得 `polaroid(photo, { list: "wall", tilt: 交替 -4..4, float: false })`，整列 `data-reveal-group`。
  - 空状态：`emptyState`（插画 symbol 如空画板 `#ill-frame`，在 sprite 中补该插画）标题「第一张照片，等你来贴」+ `<button class="btn primary" data-action="open-upload">放一张新照片</button>`。
- 说明条：复用 Task 9 的 `polaroid` 默认图注（日期 + 标题，`.pola-date`/`.pola-title`）。

- [ ] **Step 1: `css/home.css` 追加** `.home-section`（最大宽 1180px、居中、上下 padding）、`.section-head`（左右 flex、标题+副句+按钮）、`.wall-grid`/`.wall-col`（grid 列、列间距 18px、拍立得错落 `margin-top` 交替）、空状态间距
- [ ] **Step 2: `js/views.js` 在 `renderHome` 中加 wall 章节 + sprite 补空画板插画 symbol（`index.html`）**
- [ ] **Step 3: 验证（demo）**

`?demo=1`：首页向下滚到「时光照片墙」：桌面 4 列 / 375px 2 列，各列以不同速度上下视差移动；拍立得带胶带与倾斜、悬停摆正抬起、点击开观片器（`data-list="wall"`，计数为 12）；「查看全部」切到相册占位页；`?demo=1&empty=1`：显示空状态插画 + CTA 可开上传面板；`prefers-reduced-motion` 下静态无错位。控制台无错。

- [ ] **Step 4: Commit**

```bash
git add css/home.css js/views.js index.html
git commit -m "feat: home photo wall chapter with multi-speed column parallax"
```

---

### Task 11: 首页长卷 · 成长的脚印（里程碑）章节

**Files:**
- Modify: `css/home.css`、`js/views.js`、`index.html`（sprite 补插画）

**Interfaces:**
- `renderHome` 追加 `<section id="chapter-milestones" class="home-section">`：
  - 标题区：eyebrow `MILESTONES`、`h2`「成长的脚印」、副句「第一次翻身、第一声妈妈，都值得被记住」。
  - `home.milestones.length > 0`：容器 `.mile-path-wrap[data-reveal-group]` 内含 `<svg class="mile-path" aria-hidden="true">` 蜿蜒虚线路径 `path[data-draw-path]`（桌面 S 形贯穿、`stroke-dasharray` 由 JS 处理；颜色 `--rose` 或 `--plum`）；卡片 `.mile-card` 交替 `.left`/`.right`（移动端全部靠左），每张：`.mile-head`（星形徽章 + 月龄 chip，`L.monthAge(profile.birth_date, record.happened_on)`，为空则不渲染 chip）、日期（`formatDate`）、`h3` 标题（文楷）、正文节选（`white-space: pre-wrap`，CSS `-webkit-line-clamp: 3`）、标签；卡片为 `data-reveal`（自带轻微倾斜终态 `rotate(±1.2deg)` 由 CSS 设置）。
  - 末尾节点 `.mile-next`：「下一次第一次，正在路上…」 + `<button class="btn primary" data-action="open-editor" data-kind="milestone">记录里程碑</button>`（两种状态都有）。
  - 空状态：`emptyState`（脚印插画 `#ill-footsteps`）标题「还没有里程碑」+ 文案「记录下第一个第一次吧」+ CTA「记录里程碑」（同上 button）。
- 月龄/日期规则直接调 `L.monthAge`、`L.formatDate`；`profile` 可能为 `null`。

- [ ] **Step 1: `index.html` sprite 补 `#ill-footsteps`、星形徽章 `#badge-star` 插画 symbol**
- [ ] **Step 2: `css/home.css` 追加** `.mile-path-wrap`（相对定位、左右两列 grid）、`.mile-path`（绝对居中、宽度 100%、高 100%、`pointer-events:none`）、`.mile-card`（`paper-card` 变体、`width: calc(50% - 40px)` 左右分列、移动端 `width: 100%` 单列）、`.mile-head`、`.mile-next`、空状态
- [ ] **Step 3: `js/views.js` 在 `renderHome` 中加 milestones 章节**
- [ ] **Step 4: 验证（demo）**

`?demo=1`：滚动到「成长的脚印」，虚线小路随滚动逐段描画，6 张里程碑卡片左右交替弹入并带星标/月龄；末尾「下一次第一次…」按钮打开编辑器（kind 预选里程碑）且保存后新里程碑出现在列表；`?demo=1&empty=1` 显示空状态；375px 单列正常。控制台无错。

- [ ] **Step 5: Commit**

```bash
git add css/home.css js/views.js index.html
git commit -m "feat: milestone footprint path chapter on home"
```

---

### Task 12: 首页长卷 · 成长徽章 + 睡前故事 + 结尾

**Files:**
- Modify: `css/home.css`、`css/base.css`、`js/views.js`、`index.html`（sprite 补山丘/彩虹插画）

**Interfaces:**
- `renderHome` 追加三章：
  - `<section id="chapter-badges" class="home-section">`：`.badge-row[data-reveal-group]`，4 枚（无 `daysTogether` 时 3 枚）`.stat-badge`：图标（sprite：`#badge-book`、`#badge-star`、`#badge-camera`、`#badge-heart`）+ `<span class="stat-num" data-countup="${值}">${值}</span>` + 标签「成长记录」「第一次」「照片」「陪伴天数」（第 4 枚值 = `L.daysTogether(profile.birth_date, todayLocal())`，为 `null` 时整枚不渲染；`todayLocal()` 在 app 用 `L`? 写进 views 内部本地函数生成 `YYYY-MM-DD`）。
  - `<section id="chapter-diaries" class="home-section">`：标题 eyebrow `BEDTIME STORIES`、`h2`「睡前故事」、副句「那些今天的碎碎念」；`home.diaries.length > 0`：`.diary-preview-grid`（1~2 张 `.diary-page`，`paper-card` + 角落纸胶带 + 淡横线纸纹 + 日期印章 `formatDate` + 文楷标题 + 正文节选 3 行）；按钮「写一篇」（`data-action="open-editor" data-kind="diary"`）与「全部日记」（`data-action="switch-view" data-view="diary"`）；空状态：`emptyState`（`#ill-book` 书本插画）「还没有日记」+ 文案「今天发生了什么值得记住的小事？」+「写一篇」。
  - `<section id="chapter-ending" class="home-ending">`：底部山丘 + 彩虹插画带（`#hills-footer`、`#rainbow` symbol，`data-parallax` 小距离）；大字「把今天，贴进绘本里」（文楷）+ `<button class="btn primary" data-action="open-upload">放一张新照片</button>`；页脚文案「footprints · 一步一步，记下你的成长。仅登录用户可见，搜索引擎不收录。」。

- [ ] **Step 1: `index.html` sprite 补 `#badge-book`、`#badge-star`、`#badge-camera`、`#badge-heart`、`#ill-book`、`#ill-frame`、`#hills-footer`、`#rainbow` 等插画 symbol（若前序任务未建齐）**
- [ ] **Step 2: `css/home.css` 追加** `.badge-row`/`.stat-badge`（厚底贴纸感、hover 摇摆）、`.diary-preview-grid`/`.diary-page`（胶带、印章）、`.home-ending`（相对定位、渐隐过渡、山丘底部贴边）、`.site-footer`；`css/base.css` 追加通用纸纹类 `.paper-lines`（淡横线纸背景，供睡前故事与 Task 15 日记页复用）
- [ ] **Step 3: `js/views.js` 在 `renderHome` 中补齐三章（至此首页六章完整）**
- [ ] **Step 4: 验证（demo）**

`?demo=1`：首页从顶滚到底六章连贯——徽章数字滚动到 14/6/16/「陪伴 N 天」（今日 2026-12-22 时 387 天）、睡前故事 2 篇日记页、结尾山丘彩虹 + CTA 可上传；`?demo=1&empty=1`：徽章 0/0/0 且无陪伴天数徽章、睡前故事空状态、结尾正常；整体滚动流畅无横向滚动条；`node --test tests/` 全 PASS。控制台无错。

- [ ] **Step 5: Commit**

```bash
git add css/home.css js/views.js index.html
git commit -m "feat: home stat badges, bedtime stories and ending chapters"
```

---

### Task 13: 相册页 —— 照片墙 + 月份筛选 + 分批加载

**Files:**
- Create: `css/views.css`（并在 `index.html` 引入 `<link rel="stylesheet" href="css/views.css">`）
- Modify: `js/views.js`、`js/app.js`

**Interfaces:**
- `FootprintsViews.renderGallery(root, { photos, months, activeMonth, shown })`：
  - `photos` 为已按 `activeMonth` 过滤后的完整列表（`lib.filterPhotosByMonth(allPhotos, activeMonth)`）；`months` 为 `lib.photoMonths(allPhotos)`；`shown` 为当前已显示数量（默认 60）。
  - 头部：`h2`「照片墙」+ 数量 chip「共 N 张」（N = 过滤后总数）+ `<button class="btn primary" data-action="open-upload">添加照片</button>`。
  - 月份筛选条 `.month-chips`：`<button class="chip ${activeMonth === "all" ? "active" : ""}" data-action="gallery-month" data-month="all">全部</button>` + 每月一个（`data-month="${key}"`，文案 `label` + 计数）。无照片时不渲染筛选条。
  - 照片墙：`cols = width <= 720 ? 2 : width <= 1080 ? 3 : 4`；对 `visible = photos.slice(0, shown)` 调 `lib.wallColumns(visible, cols)` 生成 `.gallery-wall` 的 `.wall-col` 列，每张 `polaroid(photo, { list: "gallery", tilt: 交替 -4..4 })`；`data-reveal-group` 应用于卡片容器（或分批 reveal）。
  - 分批：`photos.length > shown` 时底部 `<button class="btn ghost" data-action="gallery-more">加载更多照片</button>`。
  - 空状态：`emptyState("#ill-frame", "相册还是空的", "贴一张照片吧")` + `<button class="btn primary" data-action="open-upload">放一张新照片</button>`。
- `js/app.js`：`var GALLERY_BATCH = 60;` `state.gallery = { month: "all", shown: GALLERY_BATCH }`；`renderGalleryView()` 计算 `allPhotos = L.collectPhotos(state.records)`、`filtered = L.filterPhotosByMonth(allPhotos, state.gallery.month)`、`months = L.photoMonths(allPhotos)` → `Views.renderGallery($("view-gallery"), {...})` → `media.mountLazy` → `wireMotion` → `M.refresh()`。委托点击：`gallery-month` → 设 `month = dataset.month`、`shown = GALLERY_BATCH`、重渲染相册；`gallery-more` → `shown += GALLERY_BATCH`、重渲染；`renderAll()` 同时刷新相册缓存数据；`resolveLightboxItems("gallery", …)` 改为使用当前过滤后的完整列表（`filtered`）以保证观片器能翻到最后一张。`switchView("gallery")` 时重渲染（保证数据最新）并懒加载。

- [ ] **Step 1: 写 `css/views.css`**（通用视图头部 `.view-head`、`.month-chips`、`.gallery-wall` 列网格、卡片间距、加载更多按钮居中；`index.html` 加 link）
- [ ] **Step 2: `js/views.js` 实现 `renderGallery`**
- [ ] **Step 3: `js/app.js` 接线 gallery 状态、委托动作、观片器列表、`renderAll` 与 `switchView` 联动**
- [ ] **Step 4: 验证（demo）**

`?demo=1` → Dock 点「相册」：标题/数量「共 16 张」、月份 chips（多个月份）可切换过滤、拍立得墙（桌面 4 / 中屏 3 / 375px 2 列）懒加载出图、点击开观片器并能翻页到过滤后的最后一张；16 张 ≤ 60 时不应出现「加载更多照片」按钮——把 `GALLERY_BATCH` 临时改成 8 重载，确认出现按钮、点击后追加到 16 张且按钮消失（验完改回 60）；`?demo=1&empty=1` 显示空状态 + CTA；`prefers-reduced-motion` 正常。控制台无错。

- [ ] **Step 5: Commit**

```bash
git add css/views.css index.html js/views.js js/app.js
git commit -m "feat: gallery photo wall with month filter and batching"
```

---

### Task 14: 时间轴页 —— 成长小路

**Files:**
- Modify: `css/views.css`、`js/views.js`、`js/app.js`

**Interfaces:**
- `FootprintsViews.renderTimeline(root, { groups, profile })`：`groups = L.groupByMonth(L.sortByDateDesc(state.records))`。
  - 头部：`h2`「成长时间轴」+ `<button class="btn primary" data-action="open-editor" data-kind="milestone">记录里程碑</button>`。
  - 空状态：`emptyState("#ill-footsteps", "时间轴还是空的", "记录一次翻身、一声妈妈，都是珍贵的开始。")` + 「记录里程碑」按钮。
  - 列表：每月 `.tl-month` 缎带标题 `group.label`；`<ol class="tl-path">` 内每条记录 `.tl-item`（桌面左右交替 `.left`/`.right`，移动端单侧靠左）：
    - `.tl-node`（类型色圆点，`data-kind` 着色：milestone 玫红、diary 薰衣草、photo 天蓝）；
    - `.tl-card`（`paper-card`）：头部 `.tl-meta`（类型徽章图标+文案「里程碑/日记/照片」、`formatDate(happened_on)`、月龄 chip `L.monthAge(profile && profile.birth_date, happened_on)`）；`h3` 标题（文楷）；正文 `p`（`white-space: pre-wrap`）；标签；`media_paths` 前 4 张缩略图 `.tl-thumbs`（`<button data-action="open-lightbox" data-list="record" data-record-id="…" data-media-id="…">` 包 `<img data-media-id data-variant="thumb">`）。
  - 列表容器 `data-reveal-group`。
- `js/app.js`：`renderTimelineView()` 调用；`renderAll()`、`switchView("timeline")` 联动（重渲染 + mountLazy + wireMotion + refresh）。

- [ ] **Step 1: `css/views.css` 追加** `.tl-path`（相对定位、居中伪元素竖线或虚线）、`.tl-item` 左右交替 grid、`.tl-node` 类型色、`.tl-card`、`.tl-meta`、`.tl-thumbs`、月份缎带、移动端单列
- [ ] **Step 2: `js/views.js` 实现 `renderTimeline`**
- [ ] **Step 3: `js/app.js` 接线**
- [ ] **Step 4: 验证（demo）**

`?demo=1` → Dock「时间轴」：月份缎带分组、14 条记录左右交替弹入、类型节点颜色正确、缩略图懒加载并可点击开观片器（`record` 列表）、点「记录里程碑」新建后回到时间轴能看到新条目；`?demo=1&empty=1` 空状态正常。375px 单列正常。控制台无错。

- [ ] **Step 5: Commit**

```bash
git add css/views.css js/views.js js/app.js
git commit -m "feat: timeline view with winding path layout"
```

---

### Task 15: 日记页 —— 绘本手账

**Files:**
- Modify: `css/views.css`、`js/views.js`、`js/app.js`

**Interfaces:**
- `FootprintsViews.renderDiary(root, { diaries, profile })`：`diaries = L.sortByDateDesc(state.records.filter(r => r.kind === "diary"))`。
  - 头部：`h2`「成长日记」+ `<button class="btn primary" data-action="open-editor" data-kind="diary">写一篇</button>`。
  - 空状态：`emptyState("#ill-book", "还没有日记", "今天发生了什么值得记住的小事？")` + 「写一篇」按钮。
  - 列表 `.diary-list`（最大宽 760px 居中）：每篇 `.diary-page`（复用 `paper-card` 纸感：角落纸胶带、日期印章 `formatDate`、月龄 chip、文楷标题、正文、标签、照片缩略图 `.tl-thumbs` 可开观片器 `record` 列表），`data-reveal-group`。
- `js/app.js`：`renderDiaryView()` + `renderAll()`/`switchView("diary")` 联动。

- [ ] **Step 1: `css/views.css` 追加** `.diary-list`、`.diary-page`（复用 `css/base.css` 的 `.paper-lines` 纸纹、胶带、日期印章）
- [ ] **Step 2: `js/views.js` 实现 `renderDiary`**；`js/app.js` 接线
- [ ] **Step 3: 验证（demo）**

`?demo=1` → Dock「日记」：3 篇日记绘本页卡依次弹入、缩略图与观片器工作、点「写一篇」保存后出现在最上方；`?demo=1&empty=1` 空状态正常。控制台无错。

- [ ] **Step 4: Commit**

```bash
git add css/views.css css/base.css js/views.js js/app.js
git commit -m "feat: diary storybook pages view"
```

---

### Task 16: 设置页换装 + 资料/导出/改密/退出逻辑

**Files:**
- Modify: `index.html`（`#view-settings` 结构）、`css/views.css`、`js/app.js`

**Interfaces:**
- `#view-settings` 静态结构（保留全部既有 id 与分区顺序）：`h2`「站点设置」；卡片一（小名 `#babyName`、出生日期 `#birthDate`、`#profileNotice`、`#saveProfile`「保存资料」）；卡片二「数据备份」（沿用旧说明文案：「所有文字记录都可以随时导出为本地 JSON。照片需在相册中逐张打开保存；导出文件只含记录与照片索引，不含照片文件本身。」+ `#exportData`「导出记录 JSON」）；卡片三「账号」（`#accountLabel` + `#signOut`「退出登录」，`#signOut` 加 `data-action="sign-out"` 走 Task 4 的同一委托）；卡片四「修改密码」（`#oldPassword`「当前密码」、`#newPassword`「新密码」、`#confirmPassword`「确认新密码」、`#passwordNotice`、`#changePasswordBtn`「更新密码」）。
- `js/app.js` 逻辑（对照 `git show 9136720:app.js` 逐条核对文案与分支）：
  - `loadAll()`/`showApp()` 填 `#babyName`、`#birthDate`（`state.profile` 为空则清空）、`#accountLabel` = 「当前账号：」 + `userLabel()`。
  - `saveProfile()`：禁用按钮、`notice(profileNotice, "正在保存…", "ok")` → `api.saveProfile(token, babyName.trim(), birthDate || null)` → 更新 `state.profile`（`saved[0]`）、`notice(…, "资料已保存。", "ok")`、`renderAll()`（首页 Hero 即时更新）；失败处理同旧（unauthorized → 回登录，否则「保存失败：」+ friendlyError + 「请稍后重试。」）；`finally` 恢复按钮。
  - `exportData()`：与原逻辑一致（导出 `{ exportedAt, profile, records }`，文件名 `footprints-backup-YYYY-MM-DD.json`）。
  - `changePassword()`：原校验与文案完全保留（空旧密码「请输入当前密码。」、新密码 <8「新密码至少需要 8 位。」、两次不一致「两次输入的新密码不一致。」、与旧相同「新密码不能与当前密码相同。」、提交中「正在更新密码…」、成功清空三框 +「密码已更新，其他设备上的登录已失效。」、失败 `reasonText` 映射与「密码更新失败，请稍后重试。」）。
  - `signOut()` 保持 Task 4 实现，确认 `#signOut` 与 `#signOutTop` 都生效；demo 退出后回登录页（demo 下再点登录可重新进入）。
- `css/views.css` 追加设置页样式：`.settings-card`（复用 `.paper-card`）、分区标题、表单行/网格、危险按钮。

- [ ] **Step 1: `index.html` 写入 `#view-settings` 结构（替换占位）**
- [ ] **Step 2: `css/views.css` 追加设置样式**
- [ ] **Step 3: `js/app.js` 接线四个处理器与 `loadAll` 回填**
- [ ] **Step 4: 验证（demo）**

`?demo=1` → Dock「设置」：改小名与生日保存 → 首页 Hero 名字/陪伴天数同步变化；点「导出记录 JSON」下载文件内容为 demo 记录；修改密码走校验与成功提示；退出登录回登录页；`?demo=1&empty=1` 表单为空保存后首页 Hero 更新。控制台无错；`node --test tests/` 全 PASS。

- [ ] **Step 5: Commit**

```bash
git add index.html css/views.css js/app.js
git commit -m "feat: settings view restyle with profile, export and password flows"
```

---

### Task 17: 收尾 —— 响应式、可访问性、减少动效、README 与全链路验收

**Files:**
- Modify: `README.md`（及验收中发现的问题文件）

**Steps:**
- [ ] **Step 1: 全链路浏览器验收（demo 模式）**

`?demo=1` 依次走通：登录自动进入 → 首页六章滚动（视差、路径描画、徽章计数）→ 点击拍立得开观片器（`←/→/Esc`、滑动）→ FAB 上传（选图/拖拽、进度、toast、星光）→ 观片器看新照片 → 时间轴（新建里程碑后刷新可见）→ 日记（写一篇）→ 相册（月份筛选、加载更多按钮逻辑、点击观片器）→ 设置（资料/导出/改密/退出）。`?demo=1&empty=1` 每个视图空状态与 0 数据。无参数地址：登录页正常、错误提示正常（输错/空）。全程控制台零报错、零 404。
- [ ] **Step 2: 响应式与可访问性核查**

375px / 768px / 1280px 三个宽度：无横向滚动、Dock 不遮挡内容（main 底部留白足够）、Hero 不溢出、弹窗/观片器可用；纯键盘走通：Tab 顺序可见焦点环、Enter/Space 触发、Esc 关闭浮层与观片器、焦点归还触发元素；DevTools 模拟 `prefers-reduced-motion: reduce`：所有元素直接可见、无动画卡顿或残影。
- [ ] **Step 3: 更新 `README.md`**

视觉设计段改为「云上童话绘本」说明与新令牌/字体/插画体系；目录段改为新文件结构（`css/`、`js/` 各模块职责、`tests/`、`docs/`）；技术栈补 ScrollTrigger、字体 CDN；新增「本地开发与演示模式」（`?demo=1`、`?demo=1&empty=1`、`node --test tests/`）；其余（账号、数据表、发布流程、安全）保持并核对仍准确。
- [ ] **Step 4: 最终测试与提交**

Run: `node --test tests/` → 全 PASS。检查 `git status` 无遗留临时文件。
```bash
git add README.md
git commit -m "docs: update readme for storybook redesign"
```
（若发现并修复问题，按涉及文件一并 `git add` 并单独 `fix:` 提交。）
