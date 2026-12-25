# footprints 照片墙升级 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给首页照片墙与相册墙加入「比例/大图错落拼贴版式」与「相框内随滚动推进漂移的照片视差」，保持现有降级契约与全部交互不回归。

**Architecture:** `lib.js` 新增纯函数 `wallCardMeta` / `masonryColumns`；`views.js` 的 `polaroid()` 包裹 `.pola-photo` 并写入 `data-shape` / `data-feature`，两处建墙改用 masonry 分列；`home.css` 负责比例/大图/裁切框样式；`motion.js` 新增 `wallDrift(root)` 由 `app.js` 的 `wireMotion` 调用。只动画图片的 `transform`，不改数据层。

**Tech Stack:** 原生 HTML/CSS/JS（IIFE、ES5 风格）、GSAP 3.13 ScrollTrigger、Node `node --test`。

**Spec:** `docs/superpowers/specs/2026-12-25-wall-collage-drift-design.md`

## Global Constraints

- 无构建、无 ES Modules、禁止 `innerHTML` 与 emoji；文本一律 `textContent`。
- 动效降级契约：`prefers-reduced-motion: reduce` 或 GSAP/ScrollTrigger 缺失时 `wallDrift` 直接 return，照片保持静态；元素默认可见。
- 只动画 `transform` / `opacity`；GSAP 写 `img` 的 `transform`，不得与 `.pola-btn` 上的 tilt / reveal / parallax 抢同一元素。
- 不改 `wallColumns` 现有行为、不改数据层/RPC/媒体管线；不引入新依赖。
- 测试命令：`node --test`（在 `C:/footprints`）。每个任务结束只 add 本任务文件提交一次。

## Review Focus

1. **缩放露白边**：任意滚动进度下 `scale` 必须 ≥ `1 + 2 * |yPercent| / 100`：两端 -4%/1.12 与 4%/1.12、中点 0/1.04 均满足，且 `.pola-photo` 必须 `overflow: hidden`。（Task 2 静态断言，Task 4 浏览器验证）
2. **Reduced-motion / GSAP 缺失**：不得创建 timeline/ScrollTrigger，不得留下 inline transform；静态裁切框比例与圆角正常。（Task 3 vm 测试）
3. **观片器 / FLIP 回归**：`button.pola-btn[data-flip-id]` 与嵌套 `img` 仍存在；`capturePola` / `lightboxFlyIn` / `flipPola` 行为不变。（Task 2 测试 + Task 4 现有测试全绿）
4. **窄屏大图重叠**：`≤720px` 大图仅 `width:106%; margin-left:-3%`，两列 14px 间隙两侧各溢出约 5px，不会盖住邻列主体。（Task 2 CSS 断言 + Task 4 窄屏走查）
5. **无照片 / 单张照片**：空状态、`?demo=1&empty=1`、`data-col-count` 收拢、单列/两列 masonry 不报错。（Task 1 纯函数边界 + Task 4 空态走查）

---

### Task 1: `lib.js` 版式纯函数（`wallCardMeta` / `masonryColumns`）

**Files:**
- Modify: `js/lib.js`
- Test: `tests/layout.test.cjs`

**Interfaces:**
- Produces:
  - `wallCardMeta(index) -> { shape: "square"|"portrait"|"landscape", feature: boolean, weight: number }`；循环表 `[square, portrait, square*, landscape, square, portrait, landscape]`，`feature` 当 `index % 7 === 2`；weight 整数：square 116 / portrait 141 / landscape 96 / feature square 128；非法 index 按 0，小数向下取整。
  - `masonryColumns(items, colCount, weights) -> Array<Array>`；每个 item 进累计权重最小的列（并列取小序号），权重非有限或 ≤0 按 1；空 items 返回 `colCount` 个空数组；`colCount` 规范化同 `wallColumns`。

- [ ] **Step 1: 在 `tests/layout.test.cjs` 追加失败测试**

```js
test("wallCardMeta cycles shapes with a feature card every seventh photo", () => {
  const shapes = Array.from({ length: 7 }, (_, i) => lib.wallCardMeta(i).shape);
  assert.deepEqual(shapes, ["square", "portrait", "square", "landscape", "square", "portrait", "landscape"]);
  assert.deepEqual(Array.from({ length: 7 }, (_, i) => lib.wallCardMeta(i).feature), [false, false, true, false, false, false, false]);
  assert.deepEqual(Array.from({ length: 7 }, (_, i) => lib.wallCardMeta(i).weight), [116, 141, 128, 96, 116, 141, 96]);
  assert.deepEqual(lib.wallCardMeta(9), { shape: "square", feature: true, weight: 128 });
  assert.deepEqual(lib.wallCardMeta(-3), lib.wallCardMeta(0));
  assert.deepEqual(lib.wallCardMeta(2.9), lib.wallCardMeta(2));
  assert.deepEqual(lib.wallCardMeta("x"), lib.wallCardMeta(0));
});

test("masonryColumns matches round-robin for equal weights and balances weighted heights", () => {
  const items = Array.from({ length: 10 }, (_, i) => i);
  assert.deepEqual(lib.masonryColumns(items, 4), lib.wallColumns(items, 4));
  const cols = lib.masonryColumns(["a", "b", "c", "d", "e"], 2, [125, 100, 80, 125, 100]);
  assert.deepEqual(cols, [["a", "d"], ["b", "c", "e"]]);
});

test("masonryColumns handles invalid counts, weights and empty items", () => {
  assert.deepEqual(lib.masonryColumns([], 3), [[], [], []]);
  assert.deepEqual(lib.masonryColumns([1, 2], 0), [[1, 2]]);
  assert.deepEqual(lib.masonryColumns([1, 2], 2, [NaN, -5]), [[1], [2]]);
  assert.deepEqual(lib.masonryColumns([1, 2, 3], 2, [0, 0, 4]), [[1, 2], [3]]);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test tests/layout.test.cjs`
Expected: FAIL（`lib.wallCardMeta is not a function` / `lib.masonryColumns is not a function`）

- [ ] **Step 3: 在 `js/lib.js` 实现并导出两个函数**

`WALL_CARD_SHAPES = ["square","portrait","square","landscape","square","portrait","landscape"]`；`WALL_CARD_WEIGHTS = { square: 100, portrait: 125, landscape: 80 }`。`wallCardMeta` 归一化 index 后取 `i % 7`，`weight = Math.round(base * (feature ? 1.12 : 1)) + 16`。`masonryColumns` 复用 `wallColumns` 的 `colCount` 规范化逻辑，逐个 item 选 `totals` 最小（严格 `<` 比较保证并列取小序号）的列并累加权重。把两者加入 `api` 导出。

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test tests/layout.test.cjs`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add tests/layout.test.cjs js/lib.js
git commit -m "feat: add wall card meta and masonry column helpers"
```

---

### Task 2: 拍立得错落版式（DOM + CSS + 两处建墙接入）

**Files:**
- Modify: `js/views.js`、`css/home.css`
- Test: `tests/wall-collage.test.cjs`（新建）

**Interfaces:**
- Consumes: `lib.wallCardMeta(index)`、`lib.masonryColumns(items, colCount, weights)`（Task 1）。
- Produces: `polaroid(photo, { list, tilt, float, size, shape, feature })` → `button.pola-btn[data-feature?] > figure.pola[data-shape] > (span.pola-tape + span.pola-photo > img + figcaption.pola-cap)`。
- Produces CSS：`.pola-photo`（裁切框）、`.pola[data-shape="portrait"|"landscape"]` 的 `--pola-ratio`、`.pola-btn[data-feature]` 尺寸。

- [ ] **Step 1: 写失败测试 `tests/wall-collage.test.cjs`（先写 views / CSS 部分）**

测试内容：
1. vm 加载 `js/views.js`（最小假 document），调用 `FootprintsViews.polaroid({ record: { happened_on: "2026-12-20", title: "小帽子", id: "r1" }, mediaId: "m1" }, { shape: "portrait", feature: true })`，断言：`btn` 有 `data-feature="1"`；`fig.getAttribute("data-shape") === "portrait"`；存在 `.pola-photo` 直接子元素且其唯一子元素为 `img`；`img[data-variant="thumb"]`、`data-flip-id` 仍在 btn 上；不传 shape 时 `data-shape === "square"` 且无 `data-feature`；非法 shape 回落 `square`。
2. 静态断言 `js/views.js` 的 `buildWallGrid` / `buildGalleryWall` 使用 `L.masonryColumns`、`L.wallCardMeta` 并向 `polaroid` 传入 `shape`、`feature`。
3. 静态断言 `css/home.css`：`.pola-photo` 含 `overflow:\s*hidden` 与 `aspect-ratio:\s*var\(--pola-ratio`；`.pola[data-shape="portrait"]` 设 `--pola-ratio:\s*4 / 5`；landscape `5 / 4`；`.pola::after` 使用 `aspect-ratio:\s*var\(--pola-ratio`；`.pola-btn[data-feature]` 含 `width:\s*112%` 与 `margin-left:\s*-6%`；`@media (max-width: 720px)` 内大图为 `106%` / `-3%`。

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/wall-collage.test.cjs`
Expected: FAIL（`data-shape` 缺失 / 正则不匹配）

- [ ] **Step 3: 实现 `views.js` 与 `css/home.css`**

- `polaroid()`：解析 `shape`/`feature`，设置 `fig[data-shape]`、`btn[data-feature]`；用 `el("span", "pola-photo")` 包裹 `img`。
- `buildWallGrid` / `buildGalleryWall`：卡片装饰 `{ photo, meta }` → `masonryColumns` 分列 → 传 `shape`/`feature`。
- `home.css`：按 Spec §3.2 写 `.pola-photo`、`img` 绝对填充、`--pola-ratio`、`.pola::after` 比例、`[data-feature]` 尺寸与窄屏覆盖；保留 `.pola img.is-loaded` / 骨架动画 / `.pola-ill` 现有行为。

- [ ] **Step 4: 运行本文件与全量测试确认通过**

Run: `node --test tests/wall-collage.test.cjs && node --test`
Expected: 全部 PASS

- [ ] **Step 5: 提交**

```bash
git add js/views.js css/home.css tests/wall-collage.test.cjs
git commit -m "feat: collage-style polaroid wall with varied shapes and feature cards"
```

---

### Task 3: 相框内滚动视差 `wallDrift`（motion.js + app.js）

**Files:**
- Modify: `js/motion.js`、`js/app.js`
- Test: `tests/wall-collage.test.cjs`（追加）

**Interfaces:**
- Consumes: DOM `.wall-grid .pola-photo img, .gallery-wall .pola-photo img`（Task 2）。
- Produces: `FootprintsMotion.wallDrift(rootEl)`；`wireMotion(root)` 在 `wallSkew` 之后调用。

- [ ] **Step 1: 追加失败测试到 `tests/wall-collage.test.cjs`**

用 vm 加载 `js/motion.js`（参考 `tests/split-draw.test.cjs` 的 loadMotion 桩），扩展 gsap 桩：
- `timeline(vars)` 记录 `{ vars, fromTo: [], to: [] }` 并返回链式对象；`ScrollTrigger.getAll()` 返回 `[]`。
- 断言：
  1. `M.wallDrift` 为函数。
  2. reduced-motion 时不创建 timeline：`M.wallDrift(root)` 后 `calls.timelines.length === 0`。
  3. 正常时：每张 `.pola-photo img` 创建一个 timeline，`vars.scrollTrigger.trigger === card`、`start === "top bottom"`、`end === "bottom top"`、`scrub === 0.5`；timeline 先 `fromTo(img, { yPercent: -4, scale: 1.12 }, { yPercent: 0, scale: 1.04, ... })`，再 `to(img, { yPercent: 4, scale: 1.12, ... })`。
  4. 没有 `closest` 卡片或 `closest` 返回 null 的 img 被跳过；某张 timeline 抛错时不抛出且继续处理下一张。
  5. 无图片 / root 非法时静默返回。
  6. 静态断言 `js/motion.js` 导出 `wallDrift`，`js/app.js` 的 `wireMotion` 调用 `M.wallDrift(root)`。

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/wall-collage.test.cjs`
Expected: FAIL（`M.wallDrift` undefined / app.js 正则不匹配）

- [ ] **Step 3: 实现 `wallDrift` 并接入 `wireMotion`**

按 Spec §3.4 实现；`try/catch` 包住单张 timeline 创建；导出到 `FootprintsMotion`；`app.js` 在 `M.wallSkew(root)` 之后加 `if (M && typeof M.wallDrift === "function") M.wallDrift(root);`。

- [ ] **Step 4: 运行全量测试确认通过**

Run: `node --test`
Expected: 全部 PASS（含既有 111 项）

- [ ] **Step 5: 提交**

```bash
git add js/motion.js js/app.js tests/wall-collage.test.cjs
git commit -m "feat: scroll-driven photo drift inside polaroid frames"
```

---

### Task 4: 浏览器验收、缓存版本与文档

**Files:**
- Modify: `index.html`（所有本地 `?v=20261224a` → `?v=20261225a`）、`README.md`

**Interfaces:** 无代码接口变化。

- [ ] **Step 1: 浏览器走查**

启动 `python -m http.server 4173 --directory C:/footprints`，用无头浏览器 / DevTools 检查 `http://localhost:4173/?demo=1`：
- 首页照片墙：比例混合、大图穿插、滚动时 `img` 的 inline transform 随滚动变化且无白边；
- 相册：月份筛选 FLIP、加载更多、观片器开合正常；`?demo=1&empty=1` 空态正常；
- 模拟 `prefers-reduced-motion: reduce`：无 timeline/ScrollTrigger（或至少无 img inline transform 动画），页面静态可见；
- 窄屏 390px：两列版式、大图 106% 不盖住邻列主体。

- [ ] **Step 2: 更新 `index.html` 缓存版本号与 `README.md`**

`index.html` 中本地 css/js 及 `cloud-config.js` 的 `?v=` 统一递增为 `20261225a`；README 功能/视觉设计/测试数量与测试文件列表同步更新。

- [ ] **Step 3: 最终全量测试并提交**

Run: `node --test`
Expected: 全部 PASS

```bash
git add index.html README.md docs/superpowers/specs/2026-12-25-wall-collage-drift-design.md docs/superpowers/plans/2026-12-25-wall-collage-drift.md
git commit -m "chore: bump asset cache version and document photo wall collage upgrade"
```
