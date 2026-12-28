# footprints 八音盒背景音乐 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为全站加入一首内置 Web Audio 合成的八音盒《勃拉姆斯摇篮曲》（约 44 秒无缝循环），移动端按浏览器策略自动起播 / 首次手势接续，并提供可记忆选择的悬浮音符开关。

**Architecture:** 新增独立 `js/music.js`（`window.FootprintsMusic`，IIFE/ES5）：纯数据与纯函数（偏好解析、音符表、频率换算）+ Web Audio 合成与预读调度器 + 手势/可见性状态机 + 46px 悬浮开关 UI 绑定。`index.html` 提供按钮与 SVG 图标，`css/shell.css` 负责定位与播放态微动效，`js/app.js` 在 `boot()` 最前调用 `init()`；不改动任何业务逻辑。

**Tech Stack:** 原生 HTML / CSS / JavaScript（无构建、无 ES Modules）、Web Audio API、Node `node --test`、无头 Chrome CDP 验证。

**Spec:** `docs/superpowers/specs/2026-12-28-music-box-bgm-design.md`

## Global Constraints

- 移动端优先：触控目标 ≥ 44×44px（按钮 46px）、安全区 `env(safe-area-inset-*)`、hover 仅在 `@media (hover: hover)` 生效、背景不依赖实时 `backdrop-filter`。
- 无构建、无框架、无 ES Modules、无新依赖；DOM 文本一律 `textContent`，禁止 `innerHTML` 与 emoji；SVG 用内联 sprite。
- 音频仅用公版《勃拉姆斯摇篮曲》旋律的自有合成编曲；无音频文件、无外部请求、无版权素材；不设置 `audio.volume`（iOS 只读），音量走 `GainNode`。
- 音乐独立于登录态 / Demo / 云端接口；无 `AudioContext` 或初始化异常时隐藏按钮且不抛错。
- 每次改动 `js/music.js`、`index.html`、`css/shell.css`、`js/app.js` 后统一把 `index.html` 本地资源 `?v=` 从 `20261228g` 升到 `20261228h`，并同步 `tests/mobile-first.test.cjs` 的版本断言。
- 不自动执行 `git commit`（用户未要求提交，变更统一留在工作区待确认）。

## Review Focus

1. **pending 态点击开关的竞态**：手机首屏被拦截时第一次点 `#bgmToggle` 应该「立即开始播放并保持开启」，不能被按钮点击和全局手势监听各处理一次而立刻静音（Task 2 状态机测试）。
2. **记住静音偏好**：`localStorage` 为 `off` 时刷新后不得自动起播、按钮显示静音态；点击后恢复播放并写回 `on`（Task 1/2 测试）。
3. **无 Web Audio / 异常环境**：浏览器缺少 `AudioContext`、`resume()` 被拒或 `localStorage` 抛错时页面不报错、按钮隐藏或不记忆，其余功能不受影响（Task 2 测试）。
4. **切后台与重复调度**：`visibilitychange` 隐藏后必须清除调度定时器并挂起上下文，回来后只恢复一个定时器，不叠加、不重复排程（Task 2 测试）。
5. **循环边界与时间推进**：48 拍循环跨越首尾时音符事件按序无缝排程、无越界 beat；上下文非 `running` 时调度器不创建节点（Task 1/2 测试）。

---

### Task 1: 乐谱数据与纯函数

**Files:**
- Create: `js/music.js`
- Test: `tests/music.test.cjs`

**Interfaces:**
- Produces:
  - `window.FootprintsMusic.parsePreference(raw) -> boolean`（仅 `"off"` 为 false，其余含 null 默认 true）
  - `serializePreference(enabled) -> "on" | "off"`
  - `midiToFreq(midi) -> number`（A4=440）
  - `song`：`{ bpm: 66, beatsPerBar: 3, bars: 16, loopBeats: 48, events: [{ beat, midi, dur, vel, kind }] }`，`events` 按 beat 非降序，`kind ∈ {"melody","arp","pad"}`，所有 beat ∈ [0, 48)

- [ ] **Step 1: 写失败测试**

在 `tests/music.test.cjs` 写纯函数与乐谱测试：`parsePreference(null/"on"/"off"/" off ")`、`serializePreference`、`midiToFreq(69) === 440` 与 `midiToFreq(81)` 约 880；`song` 的 `bpm/beatsPerBar/bars/loopBeats` 精确值；事件按 beat 排序、beat 范围、midi 范围 36–84、dur > 0、melody 事件 51 个且首音为 `{ beat: 0, midi: 67 }`、arp/pad 事件存在且全部覆盖 16 小节。

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/music.test.cjs`
Expected: FAIL（`Cannot find module '../js/music.js'`）

- [ ] **Step 3: 创建 `js/music.js` 的纯数据部分**

UMD/IIFE 风格同 `js/dream.js`（Node `require` 可直接得到纯函数，不访问 DOM/Web Audio）。内置公版《勃拉姆斯摇篮曲》16 小节旋律（Eb 大调，MIDI：G4=67、Bb4=70、C5=72、D5=74、Eb5=75、F4=65、Ab4=68、Eb4=63）与按小节和弦（Eb/Fm7/Bb7/Ab）的 3 拍分解和弦、铺底和弦生成 `events`；导出 `parsePreference` / `serializePreference` / `midiToFreq` / `song` 及占位 `init/toggle/setEnabled/state/destroy`。

- [ ] **Step 4: 运行确认通过**

Run: `node --test tests/music.test.cjs`
Expected: PASS

---

### Task 2: Web Audio 引擎、自动播放与状态机

**Files:**
- Modify: `js/music.js`
- Test: `tests/music.test.cjs`

**Interfaces:**
- Consumes: Task 1 的 `song` / `parsePreference` / `serializePreference` / `midiToFreq`
- Produces:
  - `init() -> boolean`（幂等；绑定 `#bgmToggle`、读取 `localStorage` 键 `footprints.bgm`、创建/尝试恢复 `AudioContext`、被拦截时注册全局手势监听、监听 `visibilitychange`）
  - `toggle() -> void`、`setEnabled(bool) -> void`
  - `state() -> { enabled, playing, unlocked, supported }`
  - `destroy() -> void`

- [ ] **Step 1: 写失败测试（VM 假 `AudioContext` / 假 DOM / 假 localStorage / 假定时器）**

在 `tests/music.test.cjs` 追加：
1. 无 `AudioContext`：`init()` 返回 false、按钮 `hidden === true`、不抛错。
2. 默认开启且 `resume()` 被拦（state 保持 `suspended`）：`init()` 后 `enabled=true / playing=false / unlocked=false`；已绑定 `pointerdown/touchend/click/keydown` 全局手势监听；非按钮元素上的首次 `click` 解锁后 `playing=true` 且设置 `data-playing="true"`、`aria-pressed="true"`，随后移除手势监听。
3. pending 态直接点 `#bgmToggle`：只起播不关闭（`playing=true, enabled=true`，localStorage 仍为 `on`）；**不**因全局监听重复触发。
4. playing 态点按钮：`playing=false, enabled=false`，localStorage 写 `off`，`aria-pressed="false"`、`aria-label="开启背景音乐"`；再点：恢复 `playing=true, enabled=true`，写 `on`。
5. 存储为 `off` 时 `init()` 不请求 `resume()`、`playing=false`、按钮静音态；点击后起播并写回 `on`。
6. `visibilitychange`：播放中隐藏 → `playing=false`、清除 interval、`ctx.suspend()` 被调用；恢复可见 → 重新 `resume()` 并 `playing=true`，只存在 1 个 interval。
7. 调度：播放后手动触发 interval 回调和推进 `ctx.currentTime`，创建 oscillator 且在循环周期（48 拍 / 66 BPM）跨过后继续创建下一轮；`ctx.state !== "running"` 时不创建节点、不抛错。
8. `localStorage.getItem/setItem` 抛错时不抛错且默认开启。

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/music.test.cjs`
Expected: FAIL（上述新增断言失败）

- [ ] **Step 3: 实现引擎**

在 `js/music.js` 内实现：
- 音频图：`bus → dry/wet → master(GainNode) → DynamicsCompressor → destination`；短混响用程序生成的 `ConvolverNode` 脉冲（缺失时退回反馈延迟）；八音盒音色用 `createPeriodicWave`（不可用时回退 `triangle`）+ 指数衰减包络；高音略偏右、低音略偏左的轻量 `StereoPanner`（不可用时跳过）。
- 调度：50ms interval + 0.25s lookahead，按 `song.events` 绝对拍（`loop * loopBeats + beat`）排程，`loop` 自增实现无缝循环；每次起播重置游标与 `originTime`，切后台/关闭清理 interval。
- 状态机：`off / pending / playing`；`enabled` 持久化到 `localStorage["footprints.bgm"]`；`pending` 点开关尝试 `resume()` 并保持开启；播放中用 GainNode 淡出后挂起，恢复时淡入。
- 手势：捕获阶段一次性监听 `pointerdown / touchend / click / keydown`，忽略 `#bgmToggle` 及其子节点；`resume()` 成功或 `statechange` 变为 running 时起播并解绑；失败保留监听。
- UI：根据状态设置 `aria-pressed`、`aria-label`（`关闭背景音乐` / `开启背景音乐`）、`data-state`、`data-playing`；不支持时 `button.hidden = true`。

- [ ] **Step 4: 运行确认通过**

Run: `node --test tests/music.test.cjs`
Expected: PASS；再跑 `node --test` 确认无回归

---

### Task 3: UI 接入（HTML / CSS / app.js）

**Files:**
- Modify: `index.html`、`css/shell.css`、`js/app.js`、`tests/mobile-first.test.cjs`、`tests/music.test.cjs`

**Interfaces:**
- Consumes: `FootprintsMusic.init()`（`boot()` 调用）
- Produces: `#bgmToggle.bgm-toggle`、`#ico-music` / `#ico-music-off` sprite、`js/music.js` 脚本引入

- [ ] **Step 1: 写失败静态契约测试**

在 `tests/music.test.cjs`（或 `tests/mobile-first.test.cjs`）断言：`index.html` 含 `ico-music`/`ico-music-off` symbol、`<button id="bgmToggle" class="bgm-toggle" ... hidden>`、`js/music.js` 在 `js/app.js` 之前；`app.js` 的 `boot()` 调用 `FootprintsMusic.init()`；`shell.css` 中 `.bgm-toggle` 宽高 46px、`left/bottom` 含 `env(safe-area-inset-*)`、`z-index: 31`、hover 在 `@media (hover: hover)` 内、reduced-motion 关闭动画、登录页右上角选择器 `body:has(#loginView:not(.hidden)) .bgm-toggle`；`mobile-first.test.cjs` 的版本断言更新为 `20261228h`。

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/music.test.cjs tests/mobile-first.test.cjs`
Expected: FAIL（缺少按钮 / 样式 / 脚本 / 版本）

- [ ] **Step 3: 接入实现并升版**

- `index.html`：在图标 sprite 末尾加两个音符 symbol；在 `#appShell` 结束后、快捷上传面板前加 `#bgmToggle` 按钮（含 `hidden` 初始属性与两个 `<use>` 图标）；本地脚本中 `media.js` 后加 `js/music.js?v=20261228h`；全部本地 `?v=20261228g` 改为 `20261228h`。
- `css/shell.css` 末尾追加 `.bgm-toggle` 样式（纸卡圆形 46px、默认左下角 `left: calc(18px + env(safe-area-inset-left))` / `bottom: calc(92px + env(safe-area-inset-bottom))`、`z-index: 31`、`.bgm-toggle[hidden]{display:none}`、`aria-pressed="false"` 切换静音图标、`data-playing="true"` 图标轻摆、hover 仅在 `@media (hover: hover)`、`@media (prefers-reduced-motion: reduce)` 关闭过渡与摆动、登录页右上角定位覆盖）。
- `js/app.js`：`boot()` 第一行调用 `window.FootprintsMusic.init()`。

- [ ] **Step 4: 运行确认通过**

Run: `node --test`
Expected: 全部 PASS

---

### Task 4: 文档与浏览器验收

**Files:**
- Modify: `README.md`、`docs/superpowers/specs/2026-12-28-music-box-bgm-design.md`

- [ ] **Step 1: 更新文档**

设计稿状态改为「已确认」；README「功能」补背景音乐条目、目录补 `js/music.js` 与 `tests/music.test.cjs`、测试文件数与测试项总数更新为实际值（`node --test` 输出为准）。

- [ ] **Step 2: 全量测试**

Run: `node --test`
Expected: 全绿，记录实际文件数与项数并确认与 README 一致。

- [ ] **Step 3: 无头 Chrome 验收（本地预览服务 `http://localhost:4173`）**

- 移动端 390×844 `?demo=1`：`#bgmToggle` 46×46、位于 Dock 上方左下角且不遮挡 FAB、无横向溢出；首次触摸/点击后音频 `AudioContext.state === "running"`（或点击按钮起播）、按钮出现 `data-playing="true"`；再点按钮 `aria-pressed="false"` 且 `localStorage["footprints.bgm"] === "off"`，刷新后保持静音且不自动起播；控制台无报错。
- 移动端登录页 `/`：按钮位于右上角、不遮挡登录卡片。
- 桌面 1280×800 `?demo=1`：按钮左下角、播放/静音切换正常、无控制台错误；`prefers-reduced-motion` 下图标无摆动。
