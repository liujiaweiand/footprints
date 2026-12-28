# footprints 观片器升级 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为观片器加入沉浸式动态模糊背景、照片展片/呼吸、暖纸说明卡，以及方向感知 3D 叠卡翻页与移动端跟手滑动，同时保持开合飞行契约与 reduced-motion 降级。

**Architecture:** `index.html` 增背景双图层；`css/shell.css` 负责背景模糊交叉淡入、照片动画与说明卡质感；`js/motion.js` 新增 `lightboxTurn` / `lightboxDrag` / `lightboxDragCancel` / `cancelLightboxTurn` 并在 `killAll` / 飞行前后清理；`js/ui.js` 把 `lbShowItem` 拆成「方向转场 + swap」、增加缩略图背景双图层交叉淡入与轴锁拖动。

**Tech Stack:** 原生 HTML/CSS/JS（IIFE、ES5 风格）、GSAP 3.13（仅用 `to` / `fromTo` / `set`）、Node `node --test`。

**Spec:** `docs/superpowers/specs/2026-12-25-lightbox-cinematic-design.md`

## Global Constraints

- 无构建、无 ES Modules、禁止 `innerHTML` / emoji；文本一律 `textContent`。
- 只动画 `transform` / `opacity`；背景模糊用**缩略图**且保持静态 `filter`，不逐帧动画 blur。
- `#lbImg` 新增动画只允许围绕中心的 `scale`（不得 translate/rotate），保证 `lbImgFlightTarget` 的布局盒测距不变。
- `#lbCount` 的 GSAP 动画必须带 `xPercent: -50`，结束 `clearProps: "transform,opacity"`，恢复 CSS 的 `translateX(-50%)`。
- reduced-motion / 缺 GSAP：`lightboxTurn` 返回 `false` 立即 swap，`lightboxDrag*` 静默 no-op；不创建新 tween。
- `cancelLbTurn()` 在没有活动 turn / 拖动状态时不得调用任何 GSAP 方法（既有飞行测试对调用次数有严格断言）。
- 现有 `lightboxFlyIn` / `lightboxFlyOut` / `capturePola` / `flipPola` 行为与测试不变。
- 测试命令：`node --test`（`C:/footprints`）。每个任务完成跑全量测试；按用户要求最后由用户确认提交。

## Review Focus

1. **快速连翻 / 关闭打断**：连续按 → 或快速滑动时，旧 turn 的 `swap` 不得在被打断后执行；关闭观片器时相框 / 说明卡 / 计数的 inline transform 必须已清掉，飞出克隆起点正确。（Task 2 取消与连翻测试；Task 4 浏览器快速操作走查）
2. **计数胶囊居中**：`#lbCount` 基础样式是 `left:50%; transform: translateX(-50%)`；GSAP 结束后若残留 inline transform 会偏位，必须 `xPercent:-50` + `clearProps`。（Task 2 断言；Task 4 截图检查）
3. **Reduced-motion / 无 GSAP**：切页立即替换、无 inline transform、背景静态切换、滑动仍可切图。（Task 2/3 测试；Task 4 浏览器验证）
4. **背景切换闪空 / 过期回调**：新缩略图未 `onload` 前旧层保持 `.is-on`；关闭后晚到的回调不得再写 DOM。（Task 3 异步测试）
5. **移动端手势冲突**：说明卡纵向滚动不被拦截；纵向拖动不触发跟手位移与切页；阈值以下松手回弹；无横向溢出。（Task 3 轴锁测试；Task 4 390px 触控验证）

---

### Task 1: 背景层标记与展示样式（静态契约）

**Files:**
- Modify: `index.html`、`css/shell.css`
- Test: `tests/lightbox-stage.test.cjs`（新建）

**Interfaces:**
- Produces：`#lbBackdropA` / `#lbBackdropB`（`.lb-backdrop-img`）、`.lb-backdrop-veil`；CSS 类 `.lb-backdrop-img.is-on`、关键帧 `lb-img-breathe`。

- [ ] **Step 1: 写失败测试 `tests/lightbox-stage.test.cjs`（静态部分）**

断言：
1. `index.html` 的 `#lbBackdrop` 内含 `id="lbBackdropA"`、`id="lbBackdropB"`（`class="lb-backdrop-img"`）与 `class="lb-backdrop-veil"`，且位于第一颗 `.lb-star` 之前。
2. `css/shell.css`：
   - `.lb-backdrop-img` 含 `filter: blur(` 与 `transition: opacity`；`.lb-backdrop-img.is-on` 含 `opacity: 1`；`.lb-backdrop-veil` 存在；
   - `@keyframes lb-img-breathe` 存在且 `to` 使用 `scale(1.035)`；`#lbImg.is-ready` 的 `animation` 同时包含 `lb-img-in` 与 `lb-img-breathe`；
   - `@media (max-width: 860px)` 内有 `.lb-backdrop-img` 的 blur 覆盖；
   - reduced-motion 块包含 `.lb-backdrop-img` 的 `transition: none !important`。

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/lightbox-stage.test.cjs`
Expected: FAIL（缺少 `lbBackdropA` / CSS 规则）

- [ ] **Step 3: 实现 `index.html` 标记与 `css/shell.css` 样式**

按 Spec §3.1 / §3.2：加入双背景 img 与 veil；背景模糊样式、veil、移动端 blur 22px；`#lbImg.is-ready` 改双动画、`lb-img-in` 改 `scale(1.06)→1`（无 translate）、新增 `lb-img-breathe`；`#lbFrame` 增内高光与暖色环境影；`.lb-caption` 暖纸渐变 + 白边 + 内描边；reduced-motion 关闭背景过渡。

- [ ] **Step 4: 运行本文件与全量测试**

Run: `node --test`
Expected: 全部 PASS

---

### Task 2: `motion.js` 翻页与拖动动效

**Files:**
- Modify: `js/motion.js`
- Test: `tests/lightbox-stage.test.cjs`（追加）

**Interfaces:**
- Consumes：DOM `#lbFrame`、`#lbCount`、`#lbTitle`、`#lbMeta`、`#lbBody`、`#lbTags`。
- Produces（`window.FootprintsMotion`）：
  - `lightboxTurn(direction, swap) -> boolean`
  - `lightboxDrag(dx) -> void`
  - `lightboxDragCancel() -> void`
  - `cancelLightboxTurn() -> void`

- [ ] **Step 1: 追加失败测试**

vm 加载 `js/motion.js`（假 document：`lbFrame`、`lbCount`、`lbTitle`、`lbMeta`、`lbBody`、`lbTags`，带 `classList.contains`），gsap 桩记录 `to` / `fromTo` / `set` / `kill`：
1. 守卫：reduced-motion 或缺少 `#lbFrame` 时 `lightboxTurn` 返回 `false` 且不调用 swap、不产生 tween。
2. `lightboxTurn(1, swap)`：返回 `true`；首次动画作用于 frame，`toVars` 含 `xPercent: -52`、`rotateY: 14`、`scale: .93`、`opacity: 0`、`ease: "power2.in"`；旧说明卡可见子项有退场 tween（隐藏的 `lbBody`/`lbTags` 不在目标内）；执行退场 `onComplete` 后 `swap` 恰好调用一次，随后创建 frame 入场（`xPercent: 52` → `0`、`rotateY: -14` → `0`、`clearProps` 含 `transform,opacity`）、说明卡新可见子项 stagger 入场、`#lbCount` 弹跳（`xPercent: -50` 且 `clearProps`）。
3. `lightboxTurn(-1, swap)` 的方向符号全部相反。
4. 连续翻页：第一次退场未完成时再次调用 `lightboxTurn(1, swap2)` → 旧 tween 被 kill、`swap1` 永不执行，完成第二次退场后只执行 `swap2`。
5. `cancelLightboxTurn()` / `lightboxFlyOut` / `killAll`：取消进行中 turn 后旧 `onComplete` 不再生效，且清理了 frame / 说明卡 / count 的 props（`clearProps` 调用）；无活动状态时不调用 `g.set`。
6. 拖动：`lightboxDrag(100)` 对 frame `set` `x:45`、`rotation:1.8`、`scale:0.985` 左右（带 3D 透视）；`lightboxDrag(1000)` 被钳制在 `x:117`、`scale:0.961`；`lightboxDragCancel()` 弹回 `x:0, rotation:0, scale:1, clearProps:"transform"`；拖动中调用 `lightboxTurn` 以当前拖动 x/rotation/scale 作为退场起始值。
7. 导出断言：`FootprintsMotion` 含 4 个新方法；`killAll` / `lightboxFlyIn` / `lightboxFlyOut` 源码包含 `cancelLbTurn()` 调用（或测试行为验证）。

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/lightbox-stage.test.cjs`
Expected: FAIL（`M.lightboxTurn is not a function`）

- [ ] **Step 3: 实现 `js/motion.js`**

按 Spec §3.3 实现 `lightboxTurn` / `lightboxDrag` / `lightboxDragCancel` / `cancelLbTurn` 及 `killAll`、`lightboxFlyIn`、`lightboxFlyOut` 接入；挂到 `FootprintsMotion`。

- [ ] **Step 4: 运行全量测试确认通过**

Run: `node --test`
Expected: 全部 PASS（含既有 122 项）

---

### Task 3: `ui.js` 背景交叉淡入、方向切页与滑动跟手

**Files:**
- Modify: `js/ui.js`
- Test: `tests/lightbox-stage.test.cjs`（追加）

**Interfaces:**
- Consumes：`FootprintsMotion.lightboxTurn / lightboxDrag / lightboxDragCancel`（Task 2，运行时通过 `lightboxMotion` 动态查找，缺失时静默降级）。
- Produces：`lbShowItem(index, { direction })` 内部行为；背景双图层状态；滑动轴锁。

- [ ] **Step 1: 追加失败测试（假 DOM + vm 加载 `js/ui.js`）**

搭建最小假 document（节点含 `classList`、`style`、`children`、`addEventListener` 记录器、`setAttribute/getAttribute/removeAttribute`、`appendChild`、`querySelector`、`querySelectorAll`、`focus`；`doc.body/html.classList`、`doc.getElementById`、`doc.addEventListener`、`doc.createElement`）。`FootprintsMotion` 替身记录 `lightboxTurn` / `lightboxDrag` / `lightboxDragCancel` / `lightboxFlyIn` / `lightboxFlyOut` / `lockScroll`。测试：
1. `openLightbox(items, 0)`：立即渲染第 1 张标题/计数/图片加载；`getThumbUrl` 解析后背景层 `src` 被设置，手动触发该层 `onload` 后获得 `.is-on`（旧层无 `.is-on`）。
2. 方向切页（`direction` 路径）：模拟 `ArrowRight`（调用 `doc` 的 keydown 监听）且 `lightboxTurn` 返回 `true` → 此时 DOM 标题仍是旧值、不立即换图；调用 `lightboxTurn` 收到的 `swap()` 后标题/计数/背景请求切换到下一张，且 `direction === 1`；`ArrowLeft` 传 `-1`。
3. 降级切页：`lightboxTurn` 返回 `false` → 立即完成 swap（无需等待），加载第 2 张；连续两次快速 → 若 motion `swap` 延迟，第二次仍基于最新 `lb.index` 计算目标。
4. 背景交叉淡入：连续切两张，第一张背景 A `.is-on`；第二张请求后新图未 load 前 A 仍 `.is-on`；触发 B 的 `onload` 后 B `.is-on` 且 A 移除；同一 URL 不重复切换；关闭观片器后两层移除 `.is-on` / src 且过期回调不再生效。
5. 滑动：`pointerdown` 于 frame，`pointermove` 水平 90px → 调用 `lightboxDrag`；`pointerup` 触发 `lightboxTurn` 且 direction=1（左滑）/ -1（右滑）；移动 20px 松手 → 调用 `lightboxDragCancel` 且不切页；纵向移动（dx=10, dy=60）→ 不调用 `lightboxDrag`、`pointerup` 不切页；`pointercancel` → 调用 `lightboxDragCancel`。

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/lightbox-stage.test.cjs`
Expected: FAIL（背景未设置 / 切页无 direction / 无拖动回调）

- [ ] **Step 3: 实现 `js/ui.js`**

按 Spec §3.4 重构 `lbShowItem` → `lbApplyItem` + `swap` 闭包；实现 `lbSetBackdrop` / `lbClearBackdrop`；改 `lbStep` 传 direction；重写 `lbBindSwipe` 加入 `lb.swipe`、`pointermove` 轴锁、拖动与回弹调用；`onLightboxClosed` 清理背景与拖动状态。

- [ ] **Step 4: 运行全量测试确认通过**

Run: `node --test`
Expected: 全部 PASS

---

### Task 4: 浏览器验收（桌面 + 移动端）、缓存版本与文档

**Files:**
- Modify: `index.html`（本地资源 `?v=20261225a` → `?v=20261225b`）、`README.md`

- [ ] **Step 1: 浏览器走查**

启动本地服务，headless Chrome 验证 `?demo=1`：
- 桌面打开观片器：截图确认模糊背景、纸卡、相框质感；用 → 键切页，确认 `lightboxTurn` 生效（frame 中途/结束 inline transform 清理、标题/计数更新、背景层切换）、无控制台报错；关闭后飞出正常。
- 移动端 390×844（触控模拟）：打开观片器，截图；模拟水平拖动 → 相框跟手 transform 变化；松手过 40px 触发切页；短拖松手回弹；说明卡纵向滚动不被拦截；检查横向溢出。
- reduced-motion：切页立即替换，无 inline transform 动画；背景静态切换；滑动仍切图。
- 快速连按 → ×3 与翻页途中关闭：无残留 transform / 错图 / 报错。
- 空数据模式不受影响。

- [ ] **Step 2: 更新 `index.html` 版本号与 `README.md`**

版本号全量升至 `20261225b`；README 功能/视觉设计/测试数量与测试文件列表同步（新增 `lightbox-stage`）。

- [ ] **Step 3: 最终全量测试**

Run: `node --test`
Expected: 全部 PASS
