# footprints 梦境 WebGL 层 + 电影级动效 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在现有「云上童话绘本」静态站上叠加全屏程序化 WebGL 梦境天空（时段流动、噪声云、星屑粒子、指针联动），并用 GSAP 全插件与 Lenis 把标题、滚动叙事、照片交互、页面转场升级到电影级质感，同时保持全链路降级与零功能回退。

**Architecture:** 新增 UMD 模块 `js/dream.js`（原生 WebGL2 + GLSL，无第三方 3D 库）与 `css/motion.css`；`js/motion.js` 扩展为插件/滚动/文字/舞台/FLIP/交互动效中心；`app.js` / `ui.js` / `views.js` 只加薄挂载点；天空只在登录页与整个首页透出，其它视图保持纸底，WebGL 不可用或 reduced-motion 时退回现有静态渐变。

**Tech Stack:** 原生 HTML/CSS/JS（经典脚本 IIFE，ES5 风格）、WebGL2/GLSL、GSAP 3.13（gsap / ScrollTrigger / SplitText / DrawSVGPlugin / Flip / CustomEase，jsDelivr）、Lenis 1.3.32（jsDelivr）、Node 内置 `node --test`。

**Spec:** `docs/superpowers/specs/2026-12-23-dream-webgl-motion-design.md`（执行前通读；本计划每个决定都出自该文档 §6，偏离前先确认）

## Global Constraints

- 不用构建工具、不用 ES Modules（本地 `.js` 一律经典脚本，IIFE 挂 `window.Footprints*`；纯逻辑模块用 UMD 供 Node `require`）；`CNAME`、`cloud-config.js`、analytics、`workbuddy-cloud-sdk` 不动。
- 新增外部资源仅限（jsDelivr，版本写死、经典脚本）：`gsap@3.13.0/dist/SplitText.min.js`、`DrawSVGPlugin.min.js`、`Flip.min.js`、`CustomEase.min.js`、`lenis@1.3.32/dist/lenis.min.js`、`js/dream.js`（本地）。**本计划明确放弃 MorphSVG 点缀**（设计 §6.3/§7 允许放弃），不引入 `MorphSVGPlugin.min.js`。
- 不引入 Three.js、不引入外部图片/字体/Lottie；WebGL 画面全程序化生成，无网络请求、无存储、无用户数据。
- 禁止 emoji；用户/记录文本一律 `textContent`；现有 DOM id、设计令牌、字体、内联 SVG 插画体系不动。
- 动效降级契约：元素默认完全可见；`!ready()`（`prefers-reduced-motion: reduce` 或 GSAP/ScrollTrigger 缺失）时全部新动效静默跳过；单个插件缺失时仅对应动效跳过；WebGL 失败/context lost 时移除 `body.dream-webgl` 并保持现有静态渐变。`killAll()` 必须清理所有 SplitText/FLIP 克隆/pointer 监听/matchMedia，但**不停 Dream 层与 Lenis**。
- GSAP 只写 `transform`/`opacity`（外加 DrawSVG 的 dash 属性、countUp 文本、速度倾斜的 `skewY/scaleY`）；CSS 独立属性（`translate/rotate/scale/var(--tilt)`）不得与 GSAP inline transform 争抢同一元素，除非按 6.3 明确交接（`body.has-tilt`）。
- `css/motion.css` 在 `index.html` 中排在 `views.css` 之后、加载新规则；背景透明/纸幕等对现有样式的覆盖一律用 `body.dream-webgl` / `body.has-tilt` / `body.has-dock-pill` / `.is-pinned-stage` 限定，不破坏降级态。
- 调色板（`MOOD_STOPS`，与设计 §6.1 一致）：`0.00 晨曦 #FFE9D6/#FFE3F0/#FFF6E0/#FFF3C4`；`0.20 晴昼 #BFE9FF/#FFE3F0/#FFF3D6/#FFF6D8`；`0.50 蜜暮 #B8B4F2/#FFC9D6/#FFE0B8/#FFD3A1`；`0.76 星夜 #3A3470/#6A57A8/#A98BC8/#FFE9B0`；`1.00 深星夜 #2E2A5E/#5B4B9A/#8A6FB8/#FFE9B0`（每行依次 top/mid/bottom/glow）。
- 测试命令：`node --test`（`C:/footprints` 下，零 npm 依赖）。本地预览：`python -m http.server 4173 --directory C:/footprints`；演示 `http://localhost:4173/?demo=1`，空态 `http://localhost:4173/?demo=1&empty=1`。
- 每个任务结束提交一次（只 add 本任务文件），提交信息用任务给定文案。

## Review Focus

1. **WebGL 不可用 / 上下文丢失 / reduced-motion**：任何环境下面板都必须是现有静态绘本——不出现空白、半透明黑底或控制台报错；`body.dream-webgl` 只在上下文与 shader 就绪后添加，`webglcontextlost` 时移除并停循环。（Task 1 `init()` Node 测试；Task 2 浏览器验证含 reduced-motion 与禁用 WebGL）
2. **动效被打断 / 快速连续操作**：连点月份筛选、开了观片器马上 Esc、飞行中切视图——不得留下 `.lb-flight-clone` 克隆、被隐藏未恢复的 `#lbImg`、未 revert 的 SplitText 分片、未释放的 pin 或错位的 dock pill。（Task 4/5/7 验证步骤含快速操作检查；Task 8 总验收）
3. **零数据（`?demo=1&empty=1`）**：0 张照片、0 条里程碑、无生日——不创建 pin、不触发 FLIP、不报错；空状态插画/文案正常，天空照常流动。（Task 2/5/7 验证步骤均跑 `empty=1`）
4. **移动端 / 触摸 / 低配设备**：`width ≤ 720` 时粒子 70、渲染缩放 0.6；tilt / 磁吸 / pin / 速度倾斜全部关闭；`Lenis syncTouch: false` 不劫持触摸滚动；页面隐藏时 rAF 停止。（Task 1 纯函数测试；Task 2/5/6 浏览器窄屏验证）
5. **键盘 / 读屏 / 对比度**：Tab/Enter/Esc/方向键与 `:focus-visible` 不受影响；SplitText 保留可读标题（`aria: "auto"`）；`#chapter-diaries`、`.ending-main` 等压在星夜天空上的文字加纸幕后正文对比度 ≥ 4.5:1、大标题 ≥ 3:1；canvas/克隆/pill 均 `aria-hidden` + `pointer-events: none`。（Task 2/4/6/7 验证步骤；Task 8 对比度与键盘总验收）

---

### Task 1: `js/dream.js` 纯函数骨架（TDD）

**Files:**
- Create: `js/dream.js`
- Create: `tests/dream.test.cjs`

**Interfaces:**
- Produces `window.FootprintsDream` / `module.exports`（UMD 风格，`typeof module === "object" && module.exports` 时导出，否则挂 `root.FootprintsDream`；**Node 中 require 不得触碰 window/document/WebGL**）：
  - `MOOD_STOPS: Array<{ p: number, top: string, mid: string, bottom: string, glow: string }>`（上表 5 站，hex 字符串）
  - `scrollProgress(scrollTop, scrollHeight, viewportHeight) -> number`：`max = scrollHeight - viewportHeight`；非有限值或 `max <= 0` → `0`；结果 clamp 到 `0..1`
  - `paletteAt(p) -> { top: [number, number, number], mid: [...], bottom: [...], glow: [...] }`：入参先 clamp 0..1；落到两站之间按 sRGB 分量线性插值并 `Math.round`，返回 0..255 整数数组
  - `particleBudget({ width, height, mobile, lowPower } = {}) -> number`：`mobile` 未传时取 `width > 0 && width <= 720`；桌面 160 / 移动 70；`lowPower` 时取 `Math.max(1, Math.round(base / 2))`
  - `dprCap(dpr) -> number`：非有限或 ≤ 0 → 1；否则 `Math.min(dpr, 1.5)`
  - `renderScale(width, mobile) -> number`：`mobile` 未传时按 `width ≤ 720` 推断；移动 0.6 / 桌面 0.8

- [ ] **Step 1: Write the failing tests**

`tests/dream.test.cjs`:
```js
const test = require("node:test");
const assert = require("node:assert/strict");
const dream = require("../js/dream.js");

test("MOOD_STOPS exposes the five spec stops", () => {
  assert.deepEqual(dream.MOOD_STOPS.map((s) => s.p), [0, 0.2, 0.5, 0.76, 1]);
  assert.equal(dream.MOOD_STOPS[1].top, "#BFE9FF");
  assert.equal(dream.MOOD_STOPS[4].bottom, "#8A6FB8");
});

test("scrollProgress clamps and treats zero scroll range as 0", () => {
  assert.equal(dream.scrollProgress(0, 2000, 1000), 0);
  assert.equal(dream.scrollProgress(500, 2000, 1000), 0.5);
  assert.equal(dream.scrollProgress(1000, 2000, 1000), 1);
  assert.equal(dream.scrollProgress(2500, 2000, 1000), 1);
  assert.equal(dream.scrollProgress(-80, 2000, 1000), 0);
  assert.equal(dream.scrollProgress(100, 1000, 1000), 0);
  assert.equal(dream.scrollProgress(100, 500, 1000), 0);
});

test("paletteAt returns exact stop colors and clamps out-of-range progress", () => {
  assert.deepEqual(dream.paletteAt(0), {
    top: [255, 233, 214], mid: [255, 227, 240], bottom: [255, 246, 224], glow: [255, 243, 196],
  });
  assert.deepEqual(dream.paletteAt(0.2), {
    top: [191, 233, 255], mid: [255, 227, 240], bottom: [255, 243, 214], glow: [255, 246, 216],
  });
  assert.deepEqual(dream.paletteAt(0.5), {
    top: [184, 180, 242], mid: [255, 201, 214], bottom: [255, 224, 184], glow: [255, 211, 161],
  });
  assert.deepEqual(dream.paletteAt(0.76), {
    top: [58, 52, 112], mid: [106, 87, 168], bottom: [169, 139, 200], glow: [255, 233, 176],
  });
  assert.deepEqual(dream.paletteAt(1), {
    top: [46, 42, 94], mid: [91, 75, 154], bottom: [138, 111, 184], glow: [255, 233, 176],
  });
  assert.deepEqual(dream.paletteAt(-1), dream.paletteAt(0));
  assert.deepEqual(dream.paletteAt(2), dream.paletteAt(1));
});

test("paletteAt interpolates linearly between stops", () => {
  assert.deepEqual(dream.paletteAt(0.05).top, [239, 233, 224]);
  const mid = dream.paletteAt(0.33);
  ["top", "mid", "bottom", "glow"].forEach((key) => {
    mid[key].forEach((v) => assert.ok(Number.isInteger(v) && v >= 0 && v <= 255));
  });
});

test("particleBudget respects mobile, lowPower and defaults", () => {
  assert.equal(dream.particleBudget({ width: 1440, height: 900 }), 160);
  assert.equal(dream.particleBudget({ width: 390, height: 844 }), 70);
  assert.equal(dream.particleBudget({ width: 1440, height: 900, lowPower: true }), 80);
  assert.equal(dream.particleBudget({ width: 390, height: 844, lowPower: true }), 35);
  assert.equal(dream.particleBudget({ width: 1440, mobile: true }), 70);
  assert.equal(dream.particleBudget(), 160);
});

test("dprCap clamps devicePixelRatio to 1.5 with safe fallbacks", () => {
  assert.equal(dream.dprCap(2), 1.5);
  assert.equal(dream.dprCap(1), 1);
  assert.equal(dream.dprCap(1.25), 1.25);
  assert.equal(dream.dprCap(0), 1);
  assert.equal(dream.dprCap(NaN), 1);
  assert.equal(dream.dprCap(-2), 1);
});

test("renderScale picks mobile 0.6 / desktop 0.8", () => {
  assert.equal(dream.renderScale(1440, false), 0.8);
  assert.equal(dream.renderScale(390, true), 0.6);
  assert.equal(dream.renderScale(390), 0.6);
  assert.equal(dream.renderScale(1440), 0.8);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/dream.test.cjs`
Expected: FAIL（`Cannot find module '../js/dream.js'`）

- [ ] **Step 3: Implement pure helpers in `js/dream.js`**

UMD 包装 + 上述 6 个导出与 5 站 `MOOD_STOPS`；解析 `#RRGGBB` 用固定 hex 分段函数；`paletteAt` 找到相邻站后对 4 个色组各做 3 分量插值并取整。此任务不写任何 WebGL / DOM 代码。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/dream.test.cjs`
Expected: 全部 PASS；再跑 `node --test` 全量仍 PASS。

- [ ] **Step 5: Commit**

```bash
git add js/dream.js tests/dream.test.cjs
git commit -m "feat: add dream sky pure helpers"
```

---

### Task 2: 梦境 WebGL 天空层（渲染器 + 全首页/登录页接入）

**Files:**
- Modify: `js/dream.js`（加入运行 API 与渲染器）
- Create: `css/motion.css`
- Modify: `index.html`（`motion.css`、`#dreamCanvas`、`js/dream.js`、缓存参数）
- Modify: `js/motion.js`（新增导出 `bindDreamScroll`）
- Modify: `js/app.js`（boot 初始化、`switchView` / `showLogin` / `showApp` / `wireMotion` 接入）
- Test: `tests/dream.test.cjs`、`tests/assets.test.cjs`

**Interfaces:**
- Consumes Task 1 的纯函数全部。
- Produces `FootprintsDream` 运行 API：
  - `init(canvas?) -> boolean`：无 DOM / reduced-motion / 取不到 `webgl2`（回退 `webgl`）/ shader 编译失败 → `false` 且不抛错；成功则 `body.classList.add("dream-webgl")`、绑定 `pointermove`（window）、`visibilitychange`、`webglcontextlost`、启动 rAF 并返回 `true`
  - `start()`、`stop()`、`destroy()`、`isActive() -> boolean`、`quality() -> { scale, dpr, particles, clouds, fpsCap } | null`
  - `setProgress(p)`：存储并平滑（内部 lerp）`p`，越界 clamp；未 active 时也保存目标值；登录页/非首页由调用方传固定值
- Produces `FootprintsMotion.bindDreamScroll(rootEl)`：仅 `rootEl.id === "view-home"`、`ready()` 且 `FootprintsDream.setProgress` 存在时，`ScrollTrigger.create({ trigger: rootEl, start: "top top", end: "bottom bottom", onUpdate: s => FootprintsDream.setProgress(s.progress), onRefresh: s => FootprintsDream.setProgress(s.progress) })`，并首次同步 `setProgress(0)`。
- `index.html`：`<head>` 在 `views.css` 后加 `<link rel="stylesheet" href="css/motion.css?v=20261223f" />`；`body` 内 `#sprite` 之后、`#loginView` 之前加 `<canvas id="dreamCanvas" class="dream-canvas" aria-hidden="true"></canvas>`；在 `ScrollTrigger.min.js` 之后加 `<script src="js/dream.js?v=20261223f"></script>`；把本文件所有本地 css/js 引用的 `?v=20261223e` 统一改为 `?v=20261223f`。
- CSS（`css/motion.css`）：`.dream-canvas` 固定全屏 `z-index: 0; pointer-events: none; opacity: 0; transition: opacity .6s ease;`；`body.dream-webgl:not(.dream-away) .dream-canvas { opacity: 1; }`；`body.dream-webgl .login-view, body.dream-webgl .chapter-hero, body.dream-webgl .home-ending { background: transparent; }`；`body.dream-webgl .home-section .section-head-copy` 与 `body.dream-webgl .home-ending .ending-main` 加半透明奶白纸幕（`rgba(255,251,245,.78~.86)` + 圆角/羽化/可选 `backdrop-filter: blur(6px)`），确保星夜下正文 ≥ 4.5:1、大标题 ≥ 3:1；`.home-ending` 与 `.site-footer` 若出现接缝再补过渡渐变。

- [ ] **Step 1: Add failing tests**

`tests/dream.test.cjs` 追加：
```js
test("runtime API is safe in Node without DOM", () => {
  assert.equal(dream.init(), false);
  assert.equal(dream.isActive(), false);
  assert.equal(dream.quality(), null);
});
```

`tests/assets.test.cjs`（新建）：
```js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("index.html wires motion.css, dream canvas and dream.js before app.js", () => {
  const html = read("index.html");
  assert.match(html, /<link[^>]+href="css\/motion\.css\?v=[^"]+"[^>]*>/);
  assert.match(html, /<canvas[^>]+id="dreamCanvas"[^>]+aria-hidden="true"[^>]*>/);
  assert.ok(html.indexOf("js/dream.js") > 0);
  assert.ok(html.indexOf("js/dream.js") < html.indexOf("js/app.js"));
});

test("motion.css defines dream layer and dream-webgl overrides", () => {
  const css = read("css/motion.css");
  assert.match(css, /\.dream-canvas\s*\{[^}]*position:\s*fixed/);
  assert.match(css, /body\.dream-webgl[^{]*\.chapter-hero[^{]*\{[^}]*background:\s*transparent/);
  assert.match(css, /body\.dream-webgl[^{]*\.home-ending[^{]*\{[^}]*background:\s*transparent/);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/dream.test.cjs tests/assets.test.cjs`
Expected: FAIL（`init is not a function` / `ENOENT css/motion.css`）

- [ ] **Step 3: Implement renderer in `js/dream.js`**

按设计 §6.1 实现（GLSL 与具体参数由实现者调优）：
- 上下文：`webgl2` 失败回退 `webgl`；`alpha:false, antialias:false, depth:false, stencil:false`；成功才加 `body.dream-webgl`。
- 两套程序：全屏三角形背景 shader（天空渐变 + fbm 水彩流动 + 3 层噪声云 + 光斑 + 暗角/轻微颗粒，uniforms 含时间/进度四色/指针/分辨率）+ `gl.POINTS` 星屑 shader（圆点 + 十字星芒，additive，尺寸/相位/速度/颜色属性；指针 120px 内柔和推开后回位；随进度在星夜更亮）。
- 尺寸：`dpr = dprCap(devicePixelRatio)`、`scale = renderScale(innerWidth, innerWidth <= 720)`，`canvas.width = round(innerWidth * dpr * scale)`；`particleBudget` 取粒子数；`resize` 去抖 150ms。
- 循环：rAF；`document.hidden` 暂停/恢复；帧耗时均值 > 22ms → 分辨率 ×0.7 并少一层云；仍 > 30ms → 上限 30fps；`webglcontextlost` → `preventDefault`、移除 `body.dream-webgl`、停止循环。
- 指针：window `pointermove` 归一化 (-1..1) 存目标值，循环内 lerp；触摸不参与。`destroy()` 解绑监听、取消 rAF、移除类。
- 默认 `progress = 0.10`（登录/初始）。

- [ ] **Step 4: Wire page, CSS and lifecycle**

- `index.html`：按 Interfaces 加 link/canvas/script 并统一 `?v=20261223f`。
- `css/motion.css`：按 Interfaces 写 canvas 层、透明覆盖与纸幕；纸幕先在 `#chapter-diaries`/里程碑标题/结尾实际截图校验，必要时微调色值与模糊。
- `js/motion.js`：实现并导出 `bindDreamScroll(rootEl)`（内部用 `scrollRef().create`）。
- `js/app.js`：
  - `boot()`：`if (window.FootprintsDream && typeof window.FootprintsDream.init === "function") window.FootprintsDream.init();`
  - `switchView(view)`：`state.view = view;` 后切换 `document.body.classList.toggle("dream-away", view !== "home")`；`view !== "home"` 时 `FootprintsDream.setProgress(0.20)`。
  - `showLogin()`：移除 `body.dream-away`，`FootprintsDream.setProgress(0.10)`；`showApp()`：若 `state.view !== "home"` 加 `dream-away` 否则移除。
  - `wireMotion(root)`：追加 `if (typeof M.bindDreamScroll === "function") M.bindDreamScroll(root);`（放在 `heroIntro` 之后、其它 reveal 之前或之后均可，但必须在 `renderHomeView` 的 `M.refresh()` 之前）。

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test`
Expected: 全部 PASS（现有 + 新增）。

- [ ] **Step 6: Browser verification**

启动 `python -m http.server 4173 --directory C:/footprints`：
- `?demo=1`：`body` 有 `dream-webgl`，hero/结尾背景透明，canvas 绘制出流动天空；滚动整页经历 晨曦→晴昼→蜜暮→星夜→深星夜，回顶恢复；结尾是夜空、页脚过渡自然；`#chapter-diaries` 与各 `.section-head` 在星夜间可读；其它视图切换后天空淡出（`dream-away`）；控制台无报错。
- DevTools 模拟 `prefers-reduced-motion: reduce` 刷新：无 `dream-webgl`、画面为现有静态渐变、无报错。
- 模拟窄屏 390×844：粒子/分辨率下降逻辑生效（可见仍流畅），无横向溢出；切后台标签页后 rAF 停止（Performance 录制确认无持续帧）。
- 临时禁用 WebGL（或 DevTools 覆盖）刷新：页面正常、静态渐变兜底、无报错。

- [ ] **Step 7: Commit**

```bash
git add js/dream.js js/motion.js js/app.js index.html css/motion.css tests/dream.test.cjs tests/assets.test.cjs
git commit -m "feat: add webgl dream sky layer across home and login"
```

---

### Task 3: GSAP 插件加载 + Lenis 平滑滚动与锁滚动

**Files:**
- Modify: `index.html`（插件与 Lenis 脚本）
- Modify: `js/motion.js`（`ensurePlugins` 扩展、能力查询、`initScroll` / `lockScroll` / `scrollToTop`）
- Modify: `js/app.js`（boot 调 `initScroll`；`switchView` 用 `scrollToTop`）
- Modify: `js/ui.js`（浮层开合锁滚动）
- Modify: `css/motion.css`（Lenis 辅助规则）
- Test: `tests/assets.test.cjs`（追加）

**Interfaces:**
- Consumes 现有 `ensurePlugin()` / `ready()` / `scrollRef()`。
- Produces `FootprintsMotion` 新导出：
  - `hasSplit() -> boolean`、`hasDrawSvg() -> boolean`、`hasFlip() -> boolean`（插件存在且 `ready()`）
  - `initScroll()`：`reduced()` 或 `!hasGsap()` 或 `!root.Lenis` 或已创建时直接 return；否则 `new root.Lenis({ autoRaf: false, lerp: 0.11, smoothWheel: true, syncTouch: false })`，`lenis.on("scroll", scrollRef().update)`，`gsap.ticker.add(t => lenis.raf(t * 1000))`，`gsap.ticker.lagSmoothing(0)`
  - `lockScroll(locked: boolean)`：有 Lenis 时 `stop()/start()`；无则 no-op
  - `scrollToTop()`：有 Lenis 时 `lenis.scrollTo(0, { immediate: true })`，随后始终 `root.scrollTo(0, 0)`（无 Lenis/降级时等同原 `window.scrollTo({ top: 0 })`）
- `index.html`：在 `ScrollTrigger.min.js` 之后、`js/dream.js` 之前按序追加：
  `SplitText.min.js`、`DrawSVGPlugin.min.js`、`Flip.min.js`、`CustomEase.min.js`、`lenis@1.3.32/dist/lenis.min.js`（均为 jsDelivr，`?v` 不适用于 CDN，与现有 gsap 写法一致）。
- `ensurePlugins()`：注册 ScrollTrigger 后再尝试注册存在的 `SplitText`、`DrawSVGPlugin`、`Flip`、`CustomEase`；`CustomEase` 可用时注册 `CustomEase.create("dream-jelly", "M0,0 C0.34,1.56 0.64,1 1,1")` 与 `CustomEase.create("dream-ink", "M0,0 C0.22,1 0.36,1 1,1")`（只注册一次）。
- `ui.js`：`openOverlay()` 加 `.overlay-open` 后调 `M.lockScroll(true)`；`closeOverlay()` 在 `!overlayStack.length` 分支移除 `.overlay-open` 后调 `M.lockScroll(false)`（`var M = root.FootprintsMotion` 需在 `ui.js` 内可取；`root` 为 window）。
- `css/motion.css` 追加：`html.lenis, html.lenis body { height: auto; }`、`.lenis.lenis-smooth { scroll-behavior: auto !important; }`、`.lenis.lenis-stopped { overflow: hidden; }`。

- [ ] **Step 1: Extend failing contract tests**（`tests/assets.test.cjs` 追加）：
```js
test("index.html loads the gsap plugins and lenis before app.js", () => {
  const html = read("index.html");
  [
    "gsap@3.13.0/dist/SplitText.min.js",
    "gsap@3.13.0/dist/DrawSVGPlugin.min.js",
    "gsap@3.13.0/dist/Flip.min.js",
    "gsap@3.13.0/dist/CustomEase.min.js",
    "lenis@1.3.32/dist/lenis.min.js",
  ].forEach((src) => assert.ok(html.includes(src), src + " missing"));
  assert.ok(html.indexOf("ScrollTrigger.min.js") < html.indexOf("lenis@1.3.32"));
  assert.ok(html.indexOf("lenis@1.3.32") < html.indexOf("js/app.js"));
});

test("motion.css carries lenis helper rules", () => {
  const css = read("css/motion.css");
  assert.match(css, /\.lenis\.lenis-smooth\s*\{[^}]*scroll-behavior:\s*auto\s*!important/);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/assets.test.cjs`
Expected: FAIL（缺少脚本/规则）

- [ ] **Step 3: Implement plugins, Lenis and hooks**

按 Interfaces 修改 `index.html`、`js/motion.js`、`js/app.js`（`boot()` 在 `bindEvents()` 后调 `M.initScroll()`；`switchView` 中 `window.scrollTo({top:0})` 改为优先 `M.scrollToTop()`，否则原逻辑）、`js/ui.js`、`css/motion.css`。插件加载失败或者 CDN 不可用时 `ensurePlugins` 不得抛错。

- [ ] **Step 4: Run tests and verify**

Run: `node --test`
Expected: 全部 PASS。浏览器（`?demo=1`）：滚轮顺滑且有惯性；打开上传面板/观片器时背景滚动被锁住，关闭后恢复；切换视图后页面回到顶部；DevTools 屏蔽 lenis CDN 刷新 → 原生滚动正常、无报错；reduced-motion 下不创建 Lenis。

- [ ] **Step 5: Commit**

```bash
git add index.html js/motion.js js/app.js js/ui.js css/motion.css tests/assets.test.cjs
git commit -m "feat: add gsap plugins and lenis smooth scrolling"
```

---

### Task 4: 文字与手绘描画升级（SplitText + DrawSVG + CustomEase）

**Files:**
- Modify: `js/views.js`（Hero 名字包 `.hero-name-text`；7 个标题加 `data-split`）
- Modify: `js/motion.js`（`heroIntro` 升级、`splitReveal`、`drawPath` 升级、`killAll` 清理 SplitText、缓动助手）
- Modify: `js/app.js`（`wireMotion` 扫描 `[data-split]`）

**Interfaces:**
- Consumes Task 3 的 `hasSplit()` / `hasDrawSvg()`；CustomEase 名称 `dream-jelly` / `dream-ink`。
- Produces `FootprintsMotion.splitReveal(el)`：`!ready() || !hasSplit()` 时直接 return（文字保持可见）；否则 `new root.SplitText(el, { type: "chars", aria: "auto" })`，实例记入 `splitInstances`，`gsap.from(chars, { opacity: 0, y: 26, duration: 0.6, stagger: 0.03, ease: customOr("dream-ink", "power3.out"), clearProps: "opacity,transform", scrollTrigger: { trigger: el, start: "top 82%", once: true } })`。
- `views.js`：
  - `buildHero()` 用 `var nameText = el("span", "hero-name-text", babyName || "我们的宝贝"); name.appendChild(nameText);` 替代原文本节点（下划线 SVG 仍为 `.hero-name` 子元素）。
  - 给 4 个 `h2.section-title`（`时光照片墙 / 成长的脚印 / 成长徽章 / 睡前故事`）与 3 个 `h2.view-title`（`照片墙 / 成长时间轴 / 成长日记`）设置 `data-split=""`。
- `js/motion.js`：
  - 内部 `easeName(customName, fallback)`：CustomEase 已注册该名称则返回名称，否则返回 fallback。
  - `heroIntro`：优先对 `.hero-name-text` 做 SplitText chars（`opacity:0, y:34, rotation: ±4, scale:0.82, transformOrigin:"50% 100%", stagger:0.055, ease: easeName("dream-jelly","back.out(1.56)")`）并保留原时间线位置；无 SplitText 时保留现有整块 `.hero-name` tween。`[data-hero-draw]` 用 `gsap.set(path,{drawSVG:"0%"})` + 时间线 `to drawSVG:"100%"`；无 DrawSVG 时回退现有 dashoffset 逻辑。
  - `drawPath(pathEl, options)`：有 DrawSVG 时 `gsap.fromTo(pathEl, { drawSVG: "0%" }, { drawSVG: "100%", ease: "none", scrollTrigger: { trigger, start: "top 85%", end: "bottom 55%", scrub: 0.6 } })`；否则保留现有 dashoffset 实现。
  - `killAll()`：在杀完全部 ScrollTrigger/tween 之后，遍历 `splitInstances` 调 `revert()` 并清空数组。
- `app.js` `wireMotion(root)`：追加 `if (typeof M.splitReveal === "function") { root.querySelectorAll("[data-split]").forEach(function (h) { M.splitReveal(h); }); }`。

- [ ] **Step 1: Implement views.js changes**（`.hero-name-text` 包裹 + 7 处 `data-split`）

- [ ] **Step 2: Implement motion.js + app.js changes**

注意：SplitText 分片节点由实例管理，`killAll` 先杀 trigger/tween 再 `revert()`；`splitInstances` 里的实例在元素已随重渲染移除时 `revert()` 仍需被 try/catch 保护。

- [ ] **Step 3: Run tests and browser verification**

Run: `node --test` → PASS。
`?demo=1`：Hero 宝宝名逐字弹入 + 手绘下划线描画；滚动到各章节标题逐字浮现；里程碑小路随滚动描画；切换视图再返回首页，标题完整、无残留分片/重复动画。`?demo=1&empty=1` 同样正常。DevTools 屏蔽 SplitText/DrawSVG CDN 刷新 → 标题整块正常显示、无报错。reduced-motion → 即时可见。

- [ ] **Step 4: Commit**

```bash
git add js/views.js js/motion.js js/app.js
git commit -m "feat: upgrade hero and titles with splittext and drawsvg"
```

---

### Task 5: 里程碑 pin 舞台 + 照片墙速度微倾斜

**Files:**
- Modify: `js/motion.js`（新增导出 `milestonesStory(rootEl) -> boolean`、`wallSkew(rootEl)`；清理接入）
- Modify: `js/app.js`（`wireMotion` 接入并跳过 pin 区内的通用 reveal）
- Modify: `css/motion.css`（`.is-pinned-stage` 舞台样式）

**Interfaces:**
- Consumes `ready()`、`hasDrawSvg()`、`scrollRef()`、现有 `cleanups` 机制（`killAll` 已会执行清空）。
- Produces `FootprintsMotion.milestonesStory(rootEl) -> boolean`：
  - 守卫：`!rootEl || !ready() || !hasDrawSvg()` → false；`root.matchMedia && !root.matchMedia("(min-width: 900px) and (pointer: fine)").matches` → false；找 `section = rootEl.querySelector("#chapter-milestones")`（或 `rootEl` 本身）；`.mile-card` 数 < 2 → false。
  - 使用 `var mm = gsapRef().matchMedia();` + `mm.add("(min-width: 900px) and (pointer: fine)", setup)`；把 `function(){ try { mm.revert(); } catch(e){} }` 推入 `cleanups`；匹配时 `mm.add` 会同步执行 `setup`，创建后返回 `true`（不匹配则返回 `false`，通用 reveal 照常接管）。
  - `setup()`：定义 `measureShift()` = `Math.max(0, wrap.offsetHeight - (window.innerHeight - head.offsetHeight - 24))`（`wrap = section.querySelector(".mile-path-wrap")`，`head = section.querySelector(".section-head")`）；以 `section` 为 trigger 创建 timeline：`pin: true`、`start: "top top"`、`end: function () { return "+=" + Math.max(window.innerHeight * 1.2, measureShift() * 1.1); }`、`invalidateOnRefresh: true`、`scrub: 0.8`、`anticipatePin: 1`、`toggleClass: "is-pinned-stage"`；时间线：`fromTo(wrap, { y: 0 }, { y: function () { return -measureShift(); }, ease: "none", duration: 0.7 }, 0.25)` + `fromTo(path, { drawSVG: "0%" }, { drawSVG: "100%", ease: "none", duration: 0.9 }, 0)`（`path = section.querySelector(".mile-path-line")`）+ `from(cards, { opacity: 0, y: 44, rotation: function (i) { return i % 2 ? 5 : -5; }, stagger: 0.12, duration: 0.45, ease: "back.out(1.45)" }, 0.08)` + `fromTo(next, { opacity: 0, y: 26, scale: 0.9 }, { opacity: 1, y: 0, scale: 1, duration: 0.25, ease: "back.out(1.45)" }, 0.75)`（`cards = section.querySelectorAll(".mile-card")`，`next = section.querySelector(".mile-next")`）。
  - 返回 `true`（表示当前环境已由 pin 接管）。
- `FootprintsMotion.wallSkew(rootEl)`：守卫 `ready()` + `rootEl` 内 `.wall-grid` 存在；用 `gsapRef().matchMedia()` 在 `(min-width: 900px) and (pointer: fine)` 内创建 `ScrollTrigger.create({ trigger: wallGrid, start: "top bottom", end: "bottom top", onUpdate })`；`onUpdate`：`v = clamp(self.getVelocity() / 2500, -1, 1)`，对所有 `.wall-col .pola` `gsap.to(els, { skewY: v * 2.5, scaleY: 1 + Math.abs(v) * 0.02, duration: 0.15, ease: "power2.out", overwrite: true })`，并用 90ms 防抖 timer 在停止后 `gsap.to(els, { skewY: 0, scaleY: 1, duration: 0.6, ease: "power3.out", overwrite: true })`；cleanup 清 timer、`mm.revert()`、`gsap.set(els, { clearProps: "transform" })`。
- `app.js wireMotion(root)` 顺序：先 `var pinned = !!(M && typeof M.milestonesStory === "function" && M.milestonesStory(root));`，再 `if (M && typeof M.wallSkew === "function") M.wallSkew(root);`；随后通用 reveal 循环里，`pinned` 且元素位于 `#chapter-milestones`（`el.closest && el.closest("#chapter-milestones")`）时跳过 `[data-reveal-group]`、`[data-reveal]`、`path[data-draw-path]`。
- CSS（`css/motion.css`）：`#chapter-milestones.is-pinned-stage { position: relative; z-index: 5; height: 100svh; min-height: 560px; overflow: hidden; background: linear-gradient(180deg, #FFFBF5 0%, #FFF4E6 46%, #FFE9F2 100%); box-shadow: 0 24px 60px rgba(90,70,140,.18); }` + 粉彩径向柔光（可用 `::before`），要求不透明、挡住舞台内天空；`.is-pinned-stage .section-head { position: relative; z-index: 2; }`，`.is-pinned-stage .mile-path-wrap { will-change: transform; }`；卡片/标题间距可按需收紧但**不改变 `.mile-card` 宽度与左右交替结构**（保持 `buildMilePath` 几何一致）。

- [ ] **Step 1: Implement `milestonesStory` and stage CSS**

- [ ] **Step 2: Implement `wallSkew`, wire into `wireMotion` with reveal skip**

- [ ] **Step 3: Run tests and browser verification**

Run: `node --test` → PASS。
`?demo=1`（1280×800 桌面）：滚到「成长的脚印」→ 章节钉住约 1.2 屏，不透明纸幕舞台盖住后方章节，小路随滚动描画、卡片依序归位、末尾节点出现；pin 结束后「成长徽章」正常滚入，舞台类移除、章节恢复正常高度。快速来回滚动无残留/错位。照片墙快速滚动时卡片轻微 skewY 后弹性回正。
390×844 移动视口与 reduced-motion：无 `is-pinned-stage`、不 pin，走现有 reveal；`?demo=1&empty=1`：无 pin、空状态正常；控制台无报错。

- [ ] **Step 4: Commit**

```bash
git add js/motion.js js/app.js css/motion.css
git commit -m "feat: add pinned milestone stage and photo wall motion"
```

---

### Task 6: 3D 倾斜拍立得 + 磁吸主按钮 + 视图切换纵深

**Files:**
- Modify: `js/motion.js`（新增导出 `tilt(el)`、`magnetic(el)`；`viewEnter` 升级）
- Modify: `js/app.js`（`wireMotion` 接入 tilt/magnetic；boot 接入登录页按钮磁吸）
- Modify: `css/motion.css`（`body.has-tilt` 交接规则与光泽）

**Interfaces:**
- Consumes `ready()`、`cleanups`。
- Produces `FootprintsMotion.tilt(el)`：
  - 守卫：`!el || !ready()` 或 `!window.matchMedia("(hover: hover) and (pointer: fine)").matches` → return；首次成功时 `document.body.classList.add("has-tilt")`。
  - 状态：`baseRotation = Number(el.style.getPropertyValue("--tilt")) || 0`（`--tilt` 形如 `"4deg"`，用 `parseFloat`）。`pointermove`：相对中心归一化 `nx, ny` ∈ [-1,1]，`gsap.quickTo(el, "rotationX", {duration:0.45, ease:"power2.out"})` 与 `rotationY` 目标 `ny * -9` / `nx * 9`（`transformPerspective: 900` 由 `gsap.set` 一次设置），同时 `gsap.quickTo` 抬起 `y: -8`、`scale: 1.05`，`rotation: -baseRotation`；写 `--glare-x/--glare-y` 百分比并加类 `is-tilting`。`pointerleave`/`blur`：rotationX/rotationY → 0、y → 0、scale → 1、rotation → 0（回到 CSS 终态），移除 `is-tilting`。若 `gsap.isTweening(el)` 正在 reveal，忽略该次移动。
  - 监听器用统一 cleanup 移除并推送 `cleanups`（重复调用对同一元素需防抖：`el.dataset.tiltBound` 标记）。
- Produces `FootprintsMotion.magnetic(el)`：守卫同上；`pointermove` 计算相对中心 `(dx, dy)`，目标 `x = clamp(dx * 0.25, -8, 8)`、`y = clamp(dy * 0.3, -8, 8)`，`quickTo` `x/y`（duration 0.3）；`pointerleave`/`blur` → `gsap.to(el, { x:0, y:0, duration:0.55, ease:"elastic.out(1, 0.45)", overwrite:true })`；cleanup 移除监听并 `clearProps:"x,y"`。
- `viewEnter(rootEl)`：保留现有子元素 stagger；追加 `gsap.fromTo(rootEl, { rotateY: -2.5 }, { rotateY: 0, duration: 0.6, ease: "power3.out", clearProps: "transform" })`；`css/motion.css` 加 `.view { perspective: 1200px; }`；reduced/缺 GSAP 时原逻辑静默跳过。
- CSS（`css/motion.css`）：
  - `body.has-tilt .pola-btn { transition: none; }` 与 `body.has-tilt .pola-btn:hover { transform: none; }`（`:focus-visible` 的既有 CSS 抬起保留）；
  - `body.has-tilt .pola::after` 改为跟随 `--glare-x/--glare-y` 的径向柔光（`radial-gradient(circle at var(--glare-x,50%) var(--glare-y,50%), rgba(255,255,255,.55), transparent 55%)`），`opacity` 由 `.is-tilting` 类控制（未 hover 为 0）。
- `app.js`：`wireMotion(root)` 追加 `root.querySelectorAll(".pola-btn").forEach(el => M.tilt(el))` 与 `root.querySelectorAll(".btn.primary").forEach(el => M.magnetic(el))`；`boot()` 对 `#loginView .btn.primary`（登录/注册按钮）调 `M.magnetic`（若 `M.magnetic` 存在）。

- [ ] **Step 1: Implement tilt/magnetic/viewEnter in motion.js + app.js wiring**

- [ ] **Step 2: Add has-tilt CSS overrides and glare**

- [ ] **Step 3: Run tests and browser verification**

Run: `node --test` → PASS。
`?demo=1` 桌面：hover 拍立得出现 3D 倾斜、抬起与光泽跟随，离开平滑归位；reveal 动画期间不打架；Tab 焦点仍能打开观片器且 outline 可见；主按钮 hover 磁吸偏移、离开回弹，点击仍可靠。视图切换有轻微纵深。DevTools 触摸/窄屏模拟：`has-tilt` 不生效，行为同旧版；reduced-motion：全部跳过。控制台无报错。

- [ ] **Step 4: Commit**

```bash
git add js/motion.js js/app.js css/motion.css
git commit -m "feat: add 3d polaroid tilt magnetic buttons and view depth"
```

---

### Task 7: FLIP 转场（相册重排 + 观片器开合 + Dock 指示块）

**Files:**
- Modify: `js/views.js`（`.pola-btn` 加 `data-flip-id`）
- Modify: `js/motion.js`（导出 `capturePola` / `flipPola` / `lightboxFlyIn` / `lightboxFlyOut` / `moveDockPill`；`killAll` 清理飞行克隆）
- Modify: `js/app.js`（`renderGalleryView(options)` 支持 flip；`changeGalleryMonth` 传 `{flip:true}`；`switchView` 末尾调 `moveDockPill`）
- Modify: `js/ui.js`（`openLightbox` 触发飞入；`closeOverlay` 在移除 `.open` 前触发飞出；锁滚动已由 Task 3 接入）
- Modify: `index.html`（`#nav` 内加 `.dock-pill`）
- Modify: `css/motion.css`（延迟块样式、dock pill 样式）
- Test: `tests/assets.test.cjs`（追加 dock-pill 契约）

**Interfaces:**
- Consumes Task 3 `hasFlip()`；Task 6 无直接依赖。
- `views.js polaroid()`：mediaId 非空时 `btn.setAttribute("data-flip-id", "pola-" + mediaId)`。
- `FootprintsMotion.capturePola(rootEl) -> FlipState|null`：`!rootEl || !hasFlip()` → null；返回 `Flip.getState(rootEl.querySelectorAll(".pola-btn[data-flip-id]"))`。
- `FootprintsMotion.flipPola(rootEl, state)`：`!rootEl || !state || !hasFlip()` → return；`Flip.from(state, { duration: 0.55, ease: "power3.inOut", stagger: 0.012, absolute: true, prune: true })`。
- `app.js`：`renderGalleryView(options)` 在 `killAll()` 前 `var flipState = (options && options.flip) ? M.capturePola(galleryRoot) : null`；渲染与 `wireMotion` 后 `if (flipState) M.flipPola(galleryRoot, flipState)`；`changeGalleryMonth` 改为 `renderGalleryView({ flip: true })`。
- `FootprintsMotion.lightboxFlyIn(trigger)`：
  - 守卫 `ready()`、trigger 为元素且其内 `img` 有非空 `src`、矩形宽高 > 2、`#lightbox`/`#lbImg` 存在；记录 `lbFlight = { trigger, clone, ... }`。
  - 目标矩形取 `#lbImg` 当前矩形（宽高 ≤ 2 时退回 `#lbFrame`）；创建 `<img class="lb-flight-clone">`（src 用触发缩略图，`position: fixed`、z-index 60、pointer-events none、圆角 10px）追加到 `body`；暂时 `#lbImg.style.visibility = "hidden"`；用 `gsap.fromTo(clone, 起始矩形, 目标矩形 + borderRadius 14, duration 0.48, ease "power3.inOut")`，`onComplete` 移除 clone 并恢复 `#lbImg` 可见性。
  - 若已有未完成 flight，先清理旧 clone/恢复 `#lbImg` 再开始。
- `FootprintsMotion.lightboxFlyOut(overlay)`：在 `#lightbox` 仍可见时调用。若存在进行中的 clone 先终止并清理；若 `lbFlight.trigger` 已脱离 DOM 或矩形消失 → 仅清理并重置；否则从 `#lbImg`（无 src 时用缩略图/克隆）当前矩形创建 clone，`gsap.to` 飞回 trigger 内 `img`（无则 trigger）矩形（0.42s `power3.inOut`），完成移除；重置 `lbFlight`。在 `ui.js closeOverlay()` 里、`entry.el.classList.remove("open")` **之前**：`if (entry.el.id === "lightbox" && M && typeof M.lightboxFlyOut === "function") M.lightboxFlyOut(entry.el);`。`openLightbox` 在 `lbShowItem(idx)` 之后：`if (M && typeof M.lightboxFlyIn === "function") M.lightboxFlyIn(opener);`。
- `killAll()`：移除残留 `.lb-flight-clone`、恢复 `#lbImg` 的 `visibility`、清空 `lbFlight`。
- `FootprintsMotion.moveDockPill(immediate)`：
  - `!ready()` → return（不启用 pill，保留 CSS 默认 active 样式）；取 `#nav`、`.dock-pill`、`nav.querySelector("button.active") || nav.querySelector('button[aria-current="page"]')`；无 active 或 pill 缺失 → return。
  - 首次调用给 `document.body.classList.add("has-dock-pill")`；测量 `active.offsetLeft/offsetTop/offsetWidth/offsetHeight`；首次或 `immediate` → `gsap.set(pill, { x, y, width, height, opacity: 1 })`；否则 `gsap.to(pill, { x, y, width, height, duration: 0.45, ease: "power3.out", overwrite: true })`。
  - 首次调用绑定一次 `window.resize`（100ms 去抖）回调 `moveDockPill(true)`。
- `app.js`：`switchView()` 在 active/aria-current 循环更新之后调用 `if (M && typeof M.moveDockPill === "function") M.moveDockPill();`（需在提前 return 之前）。
- `index.html`：`<nav id="nav" ...>` 内第一个子元素加 `<span class="dock-pill" aria-hidden="true"></span>`。
- `css/motion.css`：
  - `.lb-flight-clone { position: fixed; object-fit: cover; pointer-events: none; z-index: 60; box-shadow: 0 18px 44px rgba(90,70,140,.32); will-change: left, top, width, height; }`
  - `body.has-dock-pill .dock { position: fixed; }`（已有）+ `body.has-dock-pill .dock button { position: relative; z-index: 1; }`；`.dock-pill { position: absolute; left: 0; top: 0; z-index: 0; border-radius: 999px; background: linear-gradient(135deg, var(--rose), var(--coral)); box-shadow: 0 3px 0 var(--rose-deep); opacity: 0; pointer-events: none; will-change: transform, width, height; }`；`body.has-dock-pill .dock button.active, body.has-dock-pill .dock button[aria-current="page"] { background: transparent; box-shadow: none; animation: none; color: #fff; }`（文字/图标变白仍由 active 提供；`has-dock-pill` 未加时旧样式完整保留）。

- [ ] **Step 1: Add failing assets contract assertions**

`tests/assets.test.cjs` 追加：
```js
test("index.html has dock pill and motion.js exposes flip helpers", () => {
  const html = read("index.html");
  assert.match(html, /<nav[^>]+id="nav"[^>]*>[\s\S]*?<span[^>]+class="dock-pill"[^>]+aria-hidden="true"/);
  const motion = read("js/motion.js");
  ["capturePola", "flipPola", "lightboxFlyIn", "lightboxFlyOut", "moveDockPill"].forEach((name) => {
    assert.ok(motion.includes(name), name + " missing");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/assets.test.cjs`
Expected: FAIL

- [ ] **Step 3: Implement views/app/ui/motion/index.html/css changes**

按 Interfaces 实现；`renderGalleryView` 的 `killAll` 会杀 tween，但 Flip 状态是矩形快照，必须在重渲染前采样；飞行克隆全部挂在 `body` 上不随视图重渲染丢失，故 `killAll` 必须清理。

- [ ] **Step 4: Run tests and browser verification**

Run: `node --test` → PASS。
`?demo=1` 相册：切换月份 → 仍存在的卡片平滑 FLIP 重排，新卡片正常入场，无重叠/残影；快速连点月份 chip 不残留 transform。
观片器：从照片墙缩略图打开 → 克隆从缩略图飞到相框，结束后显示原图；关闭 → 飞回触发缩略图后消失；打开后立刻 Esc、切换照片后关闭、从时间轴/日记缩略图打开、触发按钮已重渲染的情况都无克隆残留、`#lbImg` 可见性正常；焦点圈闭/方向键/Esc/删除/滑动不受影响。
Dock：切换 5 个视图时指示块滑动并与激活按钮重合，resize 后重新对齐；pill `pointer-events: none` 不挡点击；`?demo=1&empty=1` 空相册切月份不报错；reduced-motion 下走旧样式与无飞行。

- [ ] **Step 5: Commit**

```bash
git add js/views.js js/motion.js js/app.js js/ui.js index.html css/motion.css tests/assets.test.cjs
git commit -m "feat: add flip transitions and sliding dock indicator"
```

---

### Task 8: 降级收尾、README 与全链路验收

**Files:**
- Modify: `css/motion.css`（`prefers-reduced-motion` 收口）
- Modify: `README.md`（功能 / 技术栈 / 视觉设计 / 目录 / 测试说明）
- Verify: `node --test` 与设计 §6.8 浏览器清单

- [ ] **Step 1: Reduced-motion & fallback pass on `css/motion.css`**

追加 `@media (prefers-reduced-motion: reduce)` 块：关闭 `.dream-canvas` 过渡、`.lb-flight-clone`（隐藏）、`.dock-pill`（隐藏，走旧 active 样式）等新增 CSS 动效/过渡；确认 `.view { perspective }`、`body.has-tilt` 规则在 reduce/无 GSAP 时不生效。检查 `js/motion.js` 所有新导出在 `!ready()` 或插件缺失时均不抛错、元素保持可见。

- [ ] **Step 2: Full Node test run**

Run: `node --test`
Expected: 全部 PASS（原 46 项 + `tests/dream.test.cjs` + `tests/assets.test.cjs`），无跳过失败。

- [ ] **Step 3: Full browser acceptance（设计 §6.8 清单 1–9）**

启动 `python -m http.server 4173 --directory C:/footprints`，逐项验证：
1. `?demo=1` 首页：天空贯穿全页、五段时段变化、结尾透明融入夜空、页脚过渡、章节标题对比度（星夜下 DevTools 取色核对 ≥ 4.5:1 正文 / ≥ 3:1 大标题）。
2. 无参数登录页：晨曦偏晴天空、登录卡正常；reduced-motion 无 canvas 无循环。
3. Hero 逐字 + 下划线；章节标题逐字；桌面里程碑 pin 舞台（不透明衬底、路径描画、卡片依序、释放后徽章正常）vs 390×844 移动不 pin。
4. 拍立得 tilt/光泽、键盘开观片器、磁吸按钮。
5. 观片器飞入/飞回、快速 Esc 清理、切换/滑动/删除/焦点恢复、锁滚动。
6. 相册月份 FLIP、Dock pill 对齐与 resize。
7. 视图切换天空淡出/恢复；`?demo=1&empty=1` 全空状态无报错、无 pin、无 FLIP。
8. 反复切视图/月份/开关观片器无残留克隆/监听增长/内存稳定；页面隐藏 rAF 停止；移动视口流畅。
9. 回归：上一轮 Task 17 走查项（登录/注册/上传/压缩/观片器/时间轴/相册/日记/设置/改密/退出/演示模式/空状态/键盘/焦点/响应式，**剔除已删除的导出功能**）全部通过。

- [ ] **Step 4: Update `README.md`**

在功能、技术栈、视觉设计、目录、测试段落补充：WebGL 梦境天空（`js/dream.js`、`css/motion.css`）、GSAP 全插件 + Lenis、SplitText/DrawSVG/Flip/舞台 pin/3D 倾斜/磁吸/观片器 FLIP/Dock pill、降级策略与新的测试项数。

- [ ] **Step 5: Commit**

```bash
git add css/motion.css README.md
git commit -m "docs: update readme and reduced-motion polish for dream motion"
```
