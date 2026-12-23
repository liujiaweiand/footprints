# footprints 动效升维设计：「梦境 WebGL 层 + 电影级动效编排」

- 日期：2026-12-23
- 分支：`app`
- 状态：待评审
- 相关文件：`index.html`、`css/{base,shell,home,views}.css`、`css/motion.css`（新增）、`js/dream.js`（新增）、`js/motion.js`、`js/views.js`、`js/ui.js`、`js/app.js`、`tests/`

## 1. 意图与原因

footprints 已完成「云上童话绘本」视觉重设计（登录、时间轴、相册、日记、设置全部验收通过），但动效仍停留在基础层：[js/motion.js](C:/footprints/js/motion.js) 只有 Hero 一次性时间线、滚动 reveal、简单视差、漂浮、数字滚动、dashoffset 描画、星光爆散与视图淡入；[css/home.css](C:/footprints/css/home.css) 的天空是静态渐变 + CSS 呼吸光晕。

用户明确表示：**不考虑改动大小，要的是效果提升，越高大上越好**，并选择了「方案 B · 梦境 WebGL 层 + 电影级编排」。

本设计要做的：在现有纯静态绘本之上，叠加一层全屏程序化 WebGL 梦境天空（水彩渐变随时段流动、噪声云、星屑粒子、指针/滚动联动），再用 GSAP 3.13 全套免费插件（SplitText / DrawSVG / Flip / CustomEase / MorphSVG）与 Lenis 平滑滚动把标题、滚动叙事、照片交互、页面转场全部升级到电影级质感——把站点从「精致的静态绘本」变成「会呼吸、有光影、有电影感的互动绘本」。

## 2. 目标 / 非目标 / 反目标

### 目标

1. **第一眼震撼**：登录页与整个首页长卷（首屏 → 结尾）都覆盖动态 WebGL 天空；滚动时天空从晨曦 → 晴昼 → 蜜暮 → 星夜 → 深星夜连续变化，云层缓缓流动，星屑随指针散开又归位；结尾章节透明融入夜空。
2. **电影级文字与滚动叙事**：Hero 宝宝名逐字弹入 + 手绘下划线描画；章节标题滚动逐字浮现；桌面端「成长的脚印」章节被 pin 住并配上全屏舞台衬底，小路随滚动描画、里程碑卡片依序入场，之后再翻入下一章。
3. **电影级转场与照片交互**：拍立得 3D 倾斜 + 光泽跟随；观片器从缩略图 FLIP 飞入/飞回；相册月份筛选 FLIP 平滑重排；Dock 激活指示块滑动；主按钮磁吸；视图切换带纸面纵深。
4. **顺滑滚动质感**：Lenis 平滑滚动并与 ScrollTrigger 联动；浮层打开时自动停滚、关闭恢复。
5. **全部效果可降级**：WebGL 不可用 / 插件缺失 / `prefers-reduced-motion: reduce` 时退化为现有静态绘本，不破坏任何功能与无障碍。

### 非目标

- 不改数据层、后端、云端 RPC、上传压缩、会话与权限逻辑。
- 不引入构建工具、前端框架；不把本地脚本改成 ES Modules。
- 不重做视觉设计令牌、字体与内联 SVG 插画体系（沿用现有粉彩童话绘本风格）。
- 不做全 WebGL 3D 照片墙（方案 C 不做），照片内容始终是 DOM。
- 不引入外部图片 / 栅格 / 视频 / Lottie 素材；WebGL 画面全部程序化生成。

### 反目标（失败条件）

- 动效妨碍使用：不能卡顿、劫持滚动或拖慢表单 / 观片器 / 上传流程。
- 为炫技牺牲可读性：文字对比度、表单可用性、键盘焦点、读屏体验不得退化。
- 移动端帧率崩溃或发热：必须限制分辨率 / DPR / 粒子数并有自适应降级。
- 破坏既有约定：禁止 `innerHTML` 渲染用户内容、禁止 emoji；`?demo=1` / `?demo=1&empty=1` 演示模式必须保持可用；现有 `node --test` 与既有验收走查项涉及的交互不得回归。

## 3. 约束（来自现有项目）

- **纯静态、无构建**：`index.html` 直接引 CDN 经典脚本；本地模块用 IIFE 挂 `window.Footprints*`；`js/lib.js` 等 UMD 风格模块可被 Node `require`（`tests/*.test.cjs`，`node --test`，零 npm 依赖）。
- **本地模块不走 ES Modules**：Windows 下 `python -m http.server` 可能以 `text/plain` 返回 `.js` 导致模块加载失败（见既有设计文档 §3）。外部 CDN 资源必须能以经典脚本方式加载。
- **现有动效约定**（`js/motion.js` 文件头）：
  - 元素默认完全可见；`!ready()`（`prefers-reduced-motion` 或 GSAP / ScrollTrigger 缺失）时所有方法静默降级，绝不先把元素隐藏；
  - 只动画 `transform` / `opacity`（外加路径描画的 dashoffset 与 countUp 文本）；
  - 首页 Hero 由 `heroIntro` 独立编排，其余由声明式 `data-reveal` / `data-reveal-group` / `data-parallax` / `data-float` / `data-countup` / `data-draw-path` 驱动；
  - `killAll()` 结束全部 ScrollTrigger 与全局 tween；`refresh()` 刷新 ScrollTrigger。
- **挂载点**（`js/app.js`）：
  - `switchView(view)`：`window.scrollTo({ top: 0 })` → 切换 `.view.hidden` → 更新 Dock `active` / `aria-current` → `M.killAll()` → 重渲染或 `M.viewEnter(root)`；
  - `renderHomeView / renderGalleryView / renderTimelineView / renderDiaryView`：`killAll()` → 渲染 → `media.mountLazy` → `wireMotion(root)` → `M.refresh()`；
  - `wireMotion(root)`：当前接入 `heroIntro`、`[data-reveal-group]`、`[data-reveal]`、`[data-float]`、`[data-parallax]`、`[data-countup]`、`[data-draw-path]`；
  - `showLogin()` / `showApp()` 切换 `#loginView` 与 `#appShell` 的 `.hidden`；`boot()` 在 `DOMContentLoaded` 调 `bindEvents()` + `restoreAuth()`。
- **浮层**（`js/ui.js`）：`openOverlay()` / `closeOverlay()` 维护 `html.overlay-open` / `body.overlay-open`（锁滚动）；灯箱 `initLightbox / openLightbox / onLightboxClosed`，`openLightbox(items, startIndex, opener)` 已拿到触发按钮 `opener`；`#lightbox` 层级 52。
- **现有 CDN 依赖（不动）**：`gsap@3.13.0/dist/gsap.min.js`、`ScrollTrigger.min.js`、`lxgw-wenkai-webfont`、`@fontsource/baloo-2`、`@tencent-ai/workbuddy-analytics`、`@tencent-ai/workbuddy-cloud-sdk`、`cloud-config.js`、`CNAME`。
- **已验证可用的新 CDN 资源（jsDelivr，全部 200）**：
  - `gsap@3.13.0/dist/SplitText.min.js`
  - `gsap@3.13.0/dist/DrawSVGPlugin.min.js`
  - `gsap@3.13.0/dist/Flip.min.js`
  - `gsap@3.13.0/dist/CustomEase.min.js`
  - `gsap@3.13.0/dist/MorphSVGPlugin.min.js`
  - `lenis@1.3.32/dist/lenis.min.js`
- **当前样式与层级**：`body::before` 固定纸纹 `z-index: 0`；`body` 为纸底不透明背景；`.login-view` `z-index: 1`，不透明天空渐变 `linear-gradient(180deg,#BFE9FF 0%,#FFE3F0 56%,#FFF3D6 100%)`；`.chapter-hero` 同样不透明渐变，内部 `.hero-sky` 放 DOM 云 / 太阳 / 纸飞机 / 热气球 / 星点（部分带 `data-parallax`）；`.home-section` 均为透明背景（仅 `::before` 粉彩柔光，靠 body 纸底透出）；`#chapter-ending`（`.home-ending`）与 `.site-footer` 为不透明渐变；`#chapter-diaries` 等章节标题直接压在背景上（需按 6.1 增加纸幕托底）；`.pola-btn` 已有 CSS `:hover` 的 3D 抬起 `perspective(700px) translateY(-8px) scale(1.05) rotate(calc(var(--tilt) * -1)) rotateX(4deg)`，`.pola` 本体 `transform: rotate(var(--tilt))`，`::after` 为 hover 扫光；`.wall-col` 有 `data-parallax` 与 `data-reveal-group="sticker"`；Hero 拍立得 slot 有 `data-parallax`，内层 `.pola` 有 `data-float`。
- **测试环境**：`node --test`（在 `C:/footprints`）；手工验证 `python -m http.server 4173 --directory C:/footprints` + `http://localhost:4173/?demo=1` 与 `?demo=1&empty=1`。

## 4. 方案对比与选择（已在对话中完成）

三案均以「大幅提升观感」为目标：

- **方案 A · DOM 动效天花板**：仅用 GSAP 全插件 + Lenis 升级文字、滚动叙事、FLIP 转场，无 WebGL。稳、快，但缺少真正的光影与 3D 纵深。
- **方案 B · 梦境 WebGL 层 + 电影级编排（已选）**：A + 全屏 WebGL 天空 / 云 / 星屑粒子 + 指针与滚动联动 + FLIP / 3D 照片交互。第一眼震撼最大，内容层仍留在 DOM（可访问、可测试），WebGL 只做氛围层并带降级。
- **方案 C · 全 WebGL 3D 绘本**：照片墙直接做 Three.js 3D 曲面画廊、整页翻书过渡。视觉上限最高，但照片纹理管理、移动端性能、可访问性与测试难度都上一个量级，接近重写所有视图。未选。

**用户选择方案 B**，并明确“不用考虑改动大小，越高大上越好”。

## 5. 用户已定方向

- 视觉基调沿用现有「云上童话绘本」：象牙纸底、粉彩糖果色、深梅紫墨色、圆润插画、弹性回弹动效。
- 效果优先，不限制改动大小；方案要高大上、有电影感。
- 开发流程沿用 Superpowers：设计文档评审 → 实施计划 → 测试驱动分步开发 → 独立审查。
- 评审追问后确认：① 动态天空**铺满整个首页长卷**（结尾透明融入夜空，页脚保持纸底衔接）；② 「成长的脚印」**做 pin + 全屏舞台衬底**（授权为该章节新增舞台样式）。

## 6. 设计决定（实现者按此执行；发现阻塞再提出）

### 6.0 新增依赖与加载方式（已定）

- **GSAP 插件**（与现有 GSAP 同版本 `gsap@3.13.0`，经典脚本，jsDelivr）：
  - `SplitText.min.js`、`DrawSVGPlugin.min.js`、`Flip.min.js`、`CustomEase.min.js`、`MorphSVGPlugin.min.js`。
- **平滑滚动**：`lenis@1.3.32/dist/lenis.min.js`（全局 `window.Lenis`）。Lenis 的推荐样式规则直接写进 `css/base.css`，不额外引 CSS 文件。
- **WebGL 层**：**不引入 Three.js**。新增 `js/dream.js`，手写原生 WebGL2（回退 WebGL1）+ GLSL，约 300–400 行、零额外包体、经典脚本加载、无 ESM/UMD 兼容问题。理由：这里只需要全屏程序化 shader 与点精灵粒子，不需要场景图/材质系统；Three.js 压缩后仍有 150KB+ gzip，且新版只发 ESM，与项目约束冲突。若未来做方案 C 再评估。`js/dream.js` 采用 UMD 风格（Node `require` 不触碰 DOM/WebGL），挂 `window.FootprintsDream`。
- **index.html 改动**：
  - `<body>` 内（`#sprite` 之后、`#loginView` 之前）加 `<canvas id="dreamCanvas" class="dream-canvas" aria-hidden="true"></canvas>`；
  - `<link>` 增加 `css/motion.css`（带缓存参数 `?v=...`）；
  - 在 `gsap.min.js`、`ScrollTrigger.min.js` 之后按序追加 5 个 GSAP 插件、`lenis.min.js`、`js/dream.js`，再是云 SDK 与现有业务模块；
  - 以上资源缺失时页面必须仍能正常工作（所有动效静默跳过）。

### 6.1 WebGL 梦境天空层 `js/dream.js`

#### 层级与显隐

- `.dream-canvas`：`position: fixed; inset: 0; width: 100%; height: 100%; z-index: 0; pointer-events: none; display: block;`。默认 `opacity: 0`。
- **渐进增强**：默认 `body` 无任何标记，`.login-view` / `.chapter-hero` 保留现有不透明天空渐变——即**现有视觉就是降级态**，reduced-motion / WebGL 不可用 / JS 缺失时观感与今天完全一致。
- `FootprintsDream.init()` 成功（WebGL 上下文创建 + 编译通过）后给 `body` 加 `.dream-webgl`：
  - `body.dream-webgl .login-view, body.dream-webgl .chapter-hero, body.dream-webgl .home-ending { background: transparent; }`，露出固定 canvas 天空；首页中间各章节本就透明，天空自然贯穿整条首页长卷（用户已确认「全首页铺满」）；
  - `.login-view` 需保持 `z-index: 1` 及以上内容在 canvas 之上；确保 `.topbar`、`.dock`、`#uploadFab`、浮层、`#toastHost` 都在 canvas 之上（检查现有 z-index；如有不足在 `motion.css` 修正）。
  - `.hero-sky` / `.login-sky` 的 DOM 插画（太阳、云、纸飞机、热气球、星点、流星）保留在 canvas 之上作为前景层；`.chapter-hero::before` 的极淡光晕保留但可把不透明度略降，避免与 shader 光斑过曝（实现者调优）。
  - **结尾与页脚（用户已确认全首页铺满）**：`#chapter-ending`（`.home-ending`）的背景在 `body.dream-webgl` 下改为透明，让夜空铺满结尾；彩虹 / 山丘景带等 DOM 装饰保留在天空之上；`.site-footer` 保持现有薄荷 → 暖纸底的不透明渐变（页脚可读性优先），在 `.home-ending` 底部加一层向页脚首色过渡的渐变（如向 `#A9EFD6` 衔接的过渡层），保证从夜空到页脚的交接自然。降级态（无 `.dream-webgl`）保留现有暮色渐变背景。
  - **章节文字可读性**：直接压在天空上的文字（尤其是 `#chapter-diaries` 的标题/副句与各章节 `section-head`）必须加奶白纸幕或柔光托底——在 `body.dream-webgl` 下为 `.section-head` 增加半透明纸底（`rgba(255,251,245,.72~.86)` 的胶囊/羽化光斑或径向渐变），确保在晴昼/蜜暮/星夜任意时段下正文对比度 ≥ 4.5:1、大标题 ≥ 3:1；卡片（`.pola`、`.mile-card`、`.badge`、日记卡等）本身是奶白不透明纸底，保持不动。实现时用截图与对比度校验最暗星夜时段。
- **显示范围**：WebGL 天空在登录页与**整个首页滚动过程**透出；其他应用视图保留现有纸底（`body.dream-away` 时 `.dream-canvas` 淡出到 `opacity: 0`）。维护点：
  - `app.js switchView()`：`view === "home"` 时移除 `.dream-away`，否则添加；
  - `showLogin()`：移除 `.dream-away`；`showApp()`：若当前 view 非 home 则添加；
  - 初始状态由首次 `showLogin` / `showApp` / `switchView` 决定，`boot()` 时若尚未加类，默认无 `.dream-away`（登录页可见）。
- `prefers-reduced-motion: reduce` 或 WebGL 不可用：`init()` 返回 `false`，绝不添加 `.dream-webgl`，不创建 rAF 循环。发生 `webglcontextlost`：移除 `.dream-webgl`、停止循环、阻止默认行为。

#### 渲染内容（全部程序化，无贴图、无外部资源）

1. **水彩天空底色**（全屏三角形 fragment shader）：4 段 mood 调色板按首页滚动进度 `p ∈ [0,1]` 平滑插值，叠加 2D fbm 噪声（约 4 octave）做水彩晕染与极慢流动；右上角柔和光斑随时间缓慢呼吸。
2. **流动云层**：3 层 fbm 云带（不同 scale / 速度 / 方向 / 透明度），随指针做轻量视差平移；云色取当前 mood 的亮色，整体低对比、不遮 DOM 文字。
3. **星屑粒子**（`gl.POINTS` + additive blend，shader 内画柔边圆点 + 十字星芒）：
   - 数量由 `particleBudget()` 决定：桌面约 160，≤720px 宽约 70，低配减半；
   - 每粒独立随机相位 / 速度 / 尺寸 / 颜色（粉彩令牌 `--butter/--rose/--sky/--mint/--lavender` + 白色星点）；
   - 闪烁 + 缓慢上浮/漂移；指针半径约 120px 内被柔和推开，离开后缓慢回位；滚动速度可附加轻微风偏移；
   - 星夜 mood 下整体更亮，白天更淡（与天空对比度协调）。
4. **暗角与极轻微颗粒**（shader 内 hash），与现有 `body::before` 纸纹叠加但强度更低。

#### 时段调色板（数值即接口；实现者可在保持色系的前提下微调）

| p | 时段 | top | mid | bottom | glow |
|---|---|---|---|---|---|
| 0.00 | 晨曦 | `#FFE9D6` | `#FFE3F0` | `#FFF6E0` | `#FFF3C4` |
| 0.20 | 晴昼 | `#BFE9FF` | `#FFE3F0` | `#FFF3D6` | `#FFF6D8` |
| 0.50 | 蜜暮 | `#B8B4F2` | `#FFC9D6` | `#FFE0B8` | `#FFD3A1` |
| 0.76 | 星夜 | `#3A3470` | `#6A57A8` | `#A98BC8` | `#FFE9B0` |
| 1.00 | 深星夜 | `#2E2A5E` | `#5B4B9A` | `#8A6FB8` | `#FFE9B0` |

- 进度按**首页整页滚动高度**计；星夜（0.76）提前到来，保证滚到 `#chapter-ending` 时已是星夜/深星夜，夜空一直铺到页脚前。
- p=0.20 的晴昼等于当前 Hero 渐变，保证视觉延续。
- 插值在 sRGB 空间线性插值即可；`paletteAt(p)` 返回 `{ top, mid, bottom, glow }`，每色为 `[r,g,b]`（0..255 整数或 0..1 浮点，全模块统一一种即可，测试按实现约定）。越界 `p` 先 clamp。

#### 滚动进度来源

- 定义首页滚动进度 `p = clamp(scrollTop / (scrollHeight - viewportHeight), 0, 1)`。
- 仅 `view-home` 且无 `.dream-away` 时跟随滚动；其他视图锁定晴昼偏亮（p ≈ 0.20）；登录页固定 p = 0.10（晨曦偏晴）。
- 由 app.js 在首页挂一个 ScrollTrigger（或 rAF 读取滚动）调用 `FootprintsDream.setProgress(p)`；`dream.js` 内部对 progress 再做平滑（lerp）后进 shader，避免抖动。
- 滚动回顶部自然回到晨曦/晴昼；离开首页 `dream-away` 淡出，返回首页淡入并重新同步当前进度。

#### 性能与降级

- `dprCap(dpr) = min(dpr, 1.5)`；`renderScale`：桌面 0.8、移动（宽度 ≤ 720）0.6，CSS 拉伸铺满（水彩/云本身柔和，放大观感可接受）。
- **暂停**：`document.visibilityState !== "visible"` 时停止 rAF；恢复可见时继续。`stop()`/`destroy()` 可显式停止；页面无 `.dream-webgl` 时不渲染。
- **自适应降级**：连续帧耗时均值 > 22ms → 降一档质量（分辨率 ×0.7、关闭一层云）；仍 > 30ms → 上限 30fps。
- **粒子预算**：`particleBudget({ width, height, mobile, lowPower })`：桌面 160、移动 70；`lowPower`（如 `navigator.hardwareConcurrency <= 4` 或 `navigator.deviceMemory <= 2`）减半。
- resize 去抖 150ms 后重建尺寸/缓冲，不重新 init 上下文。
- 不读取任何用户数据、不发网络请求；无 cookie/存储。

#### 对外 API 与可测纯函数

- `window.FootprintsDream`（同时 `module.exports` 供 Node 测试）：
  - 运行：`init(canvas?) -> boolean`、`start()`、`stop()`、`destroy()`、`setProgress(p)`、`isActive()`、`quality()`；
  - 指针监听由 `dream.js` 自主在 `init` 时绑定 `pointermove`（归一化到 -1..1，内部平滑；触摸不绑定或忽略）；
  - 纯函数：`scrollProgress(scrollTop, scrollHeight, viewportHeight)`（`max <= 0` 返回 0，结果 clamp 0..1）、`paletteAt(p)`、`MOOD_STOPS`、`particleBudget(opts)`、`dprCap(dpr)`、`renderScale(width, mobile)`。
- 关键约定：`dream.js` 在 Node 中 `require` 时不得访问 `window/document/navigator/WebGL`（顶部守卫 + 仅函数内访问）；浏览器环境自动挂到 `window.FootprintsDream`。

### 6.2 Lenis 平滑滚动与锁滚动

- `FootprintsMotion.initScroll()` 在 `boot()` 内 `bindEvents()` 之后调用一次（未登录登录页也能滚动，故不依赖登录态）。
- reduced-motion 或 `window.Lenis` 缺失：不创建实例，原生滚动不受任何影响。
- 创建配置：`new Lenis({ autoRaf: false, lerp: 0.11, smoothWheel: true, syncTouch: false })`；`lenis.on("scroll", ScrollTrigger.update)`；`gsap.ticker.add(function (time) { lenis.raf(time * 1000); })`；`gsap.ticker.lagSmoothing(0)`。
- Lenis 基于原生滚动位置（非 transform 包裹容器），`position: fixed` 的 `.topbar/.dock/#uploadFab/浮层` 与 ScrollTrigger 全部兼容；不改变 `html/body` 结构。
- **锁滚动**：`ui.js openOverlay()` 在加 `.overlay-open` 后调用 `M.lockScroll(true)`；`closeOverlay()` 在移除 `.overlay-open` 且浮层栈为空时调用 `M.lockScroll(false)`。（无 Lenis 时仅靠现有 CSS `overflow: hidden`。）
- **回顶**：`app.js switchView()` 中的 `window.scrollTo({ top: 0 })` 改为优先调用 `M.scrollToTop()`：有 Lenis 时 `lenis.scrollTo(0, { immediate: true })` 并 `window.scrollTo(0, 0)` 兜底；无 Lenis 时执行原 `window.scrollTo({ top: 0 })`。
- `css/base.css` 增加 Lenis 推荐规则：`html.lenis, html.lenis body { height: auto; }`、`.lenis.lenis-smooth { scroll-behavior: auto !important; }`、`.lenis.lenis-stopped { overflow: hidden; }`。
- 不启用 Lenis 的 `anchors`；不接管键盘与触摸（`syncTouch: false` 保留系统惯性）。
- 新增 `FootprintsMotion` 方法：`initScroll()`、`lockScroll(locked)`、`scrollToTop()`。`killAll()` 不销毁 Lenis。

### 6.3 GSAP 插件与电影级编排

#### 插件注册与统一降级

- `motion.js` 新增 `ensurePlugins()`：检查并 `registerPlugin`：ScrollTrigger、SplitText、DrawSVGPlugin、Flip、CustomEase、MorphSVGPlugin；各能力独立守卫 `hasSplit()` / `hasDrawSvg()` / `hasFlip()` / `hasCustomEase()` / `hasMorph()`；缺失时对应动效静默跳过，不影响其它能力与现有 `ready()` 语义（`ready()` 仍只要求 GSAP + ScrollTrigger）。
- CustomEase 注册（仅当可用）：`CustomEase.create("dream-jelly", "M0,0 C0.34,1.56 0.64,1 1,1")`、`CustomEase.create("dream-ink", "M0,0 C0.22,1 0.36,1 1,1")`；缺失时用 `back.out(1.56)` / `power3.out` 兜底。
- 新增内部追踪：`splitInstances`、`cleanups`（tilt / magnetic / flip 克隆清理函数）；`killAll()` 时全部执行并清空。**`killAll()` 不停止 Dream 层与 Lenis**。

#### SplitText 文字动效

- **Hero 宝宝名**：`views.js buildHero()` 把名字文本包一层 `<span class="hero-name-text">`（下划线 SVG 仍作为 `.hero-name` 的子元素）；`heroIntro` 用 SplitText 对 `.hero-name-text` `type: "chars"`（中文按字）、`aria: "auto"`：逐字 `opacity: 0, y: 34, rotation: ±5, scale: 0.82, transformOrigin: "50% 100%"` → `stagger: 0.055`、`ease: dream-jelly`（或 `back.out(1.56)`）；随后/并行用 DrawSVG 描画下划线，再接现有 eyebrow / tagline / meta / cta / hint 序列与拍立得弹入。缺失 SplitText 时退回现有整块标题入场（或直接按原逻辑 `from` 整个名字）。
- **章节标题 / 视图标题**：`views.js` 给需要逐字入场的标题加 `data-split`（`.section-title` 及各视图标题，如 `h1`/标题元素；不改语义标签）。`wireMotion(root)` 扫描 `[data-split]`：SplitText chars + ScrollTrigger once（`start: "top 82%"`）`opacity/y(26)` 逐字上浮（stagger 0.03、`dream-ink`/`power3.out`）；缺失 SplitText 或 reduced-motion 时不做任何事，文字直接可见。
- SplitText 实例统一记入 `splitInstances`，`killAll()` 逐个 `revert()`。`aria: "auto"` 保持读屏可读。

#### DrawSVG 手绘描画

- 替换 `motion.js` 现有 `drawPath` 的手写 dashoffset 逻辑：有 DrawSVGPlugin 时用 `drawSVG: "0%" -> "100%"`（ScrollTrigger scrub 0.6，保留现有触发器语义 `start "top 85%" / end "bottom 55%"`）；插件缺失时回退现有 dashoffset 实现（保留旧代码路径）。
- Hero 下划线 `[data-hero-draw]`：时间线内用 DrawSVG 从左到右描画，替换现有 `gsap.set(strokeDasharray/strokeDashoffset)` 手动逻辑（避免双重控制）；无 DrawSVG 时回退现有实现。
- 其他 `path[data-draw-path], line[data-draw-path]`（里程碑小路等）沿用现有选择器与行为，升级为 DrawSVG。
- 可在章节分隔/装饰线新增 1–2 处 `data-draw-svg` 的描画点缀（实现者决定，不强制）。
- 注意历史经验：此前曾因 motion.js 覆盖 `strokeDasharray` 与 CSS 冲突，DrawSVG 会写 inline style；移除旧手动 dash 逻辑时确认 CSS 中 `[data-hero-draw]` 等相关规则不冲突。

#### ScrollTrigger Pin 滚动叙事（仅桌面）

- **成长脚印章节 `#chapter-milestones`（用户已确认「做 pin + 全屏舞台」）**：在 `gsap.matchMedia()` 的 `(min-width: 900px) and (pointer: fine)` 且 `!reduced()` 且里程碑卡片数 ≥ 2 时创建 pin 时间线：
  - **全屏舞台衬底（已授权改造该章节）**：pin 生效时为该章节加状态类（如 ScrollTrigger `toggleClass: "is-pinned-stage"` 或 `onToggle` 维护）。`.is-pinned-stage` 下章节占满视口高度（`min-height: 100svh`，内容在舞台内垂直居中/排布），并铺一层**不透明绘本纸幕背景**（奶白/奶油纸底 + 现有 blush/lavender 粉彩柔光 + 极淡纸纹，如「翻开新的一页纸」），左右全幅铺满 `100vw`；同时给该章节设置 `z-index` 高于后续章节（如 `z-index: 5`）并形成独立层叠上下文，保证 pin 期间后面的 `#chapter-badges` 不会从卡片上穿插过去，而是等 pin 结束后再滚入。舞台外观需与现有「云上童话绘本」风格一致，具体底色/光晕可由实现者调优，但必须不透明（挡住舞台内的天空）且对比度达标。
  - **时间线**：`pin: section`，`start: "top top"`，`end: "+=120%"`（视舞台内容量可调），`scrub: 0.8`，`anticipatePin: 1`；章节内小路 path 用 DrawSVG 0% → 100% 随滚动描画；里程碑卡片按序 `opacity / y / rotation` 归位，末尾「下一次第一次」节点最后出现并星光小爆闪一次（复用 `sparkleBurst` 或轻量版）；舞台内卡片数量过多超出视口时，实现者可将卡片排布/入场改为两列紧凑布局或分阶段平移，避免裁切。
  - 卡片 ≤ 1 或移动端 / 减弱动效：完全走现有 reveal，不加 `.is-pinned-stage`，不 pin，不建 pin 时间线（天空照常透出，章节保持现有透明版式）。
  - 实现需确认 pin spacer、`.is-pinned-stage` 高度/背景与 `killAll()` 清理正常；退出 pin 后状态类移除、章节恢复正常高度与背景。
- **照片墙滚动速度微倾斜**（可调 polish）：桌面 fine pointer 下对 `.wall-col .pola`：ScrollTrigger `onUpdate` 用 `self.getVelocity()` 映射为 `skewY(±2.5deg)` 与 `scaleY(1 ± 0.02)`，`gsap.quickTo` 平滑归零；移动端 / 减弱动效关闭。若实测卡顿或观感突兀，实现者可移除并记录。
- 其余章节沿用现有 `data-reveal` / `data-reveal-group` / `data-parallax` / `data-float` / `data-countup`，不重复接管。

#### MorphSVG 点缀（可选，建议 1 处）

- 建议用于一个低风险装饰点：例如 FAB 云朵 hover 时云轮廓轻微形变（两个同点数云 path 间 morph，进入/离开 yoyo），或上传成功星形 `#spark` ↔ 小爱心的瞬时形变。若形状差异过大或观感不佳，允许放弃并记录，不阻塞其它功能。

#### 3D 倾斜拍立得与磁吸按钮（仅精细指针）

- 统一守卫：`(hover: hover) and (pointer: fine)` 且 `!reduced()`；移动端保持现有 CSS 抬起效果。
- **拍立得 3D 倾斜** `tilt(el)`：
  - 作用于 `.pola-btn`（已有 hover 抬起的元素）。**冲突处理决定**：在支持 tilt 的环境下，由 `body.has-tilt`（或 JS 就绪时加的类）禁用原 `.pola-btn:hover` 的 CSS transform 规则，改由 GSAP 在 `.pola-btn` 上驱动：`rotationX/rotationY`（按指针相对中心偏移，最大 ±9°，`gsap.quickTo`，duration 0.45，`power2.out`，`transformPerspective: 900`）+ 抬起 `y: -8`、`scale: 1.05`、基础 `rotation: -tilt`；`pointerleave` 全部归位；`:focus-visible` 仍保留 CSS 轮廓与抬起（键盘不受影响）。
  - 同时在元素上写 CSS 变量 `--glare-x / --glare-y`（百分比）供 `.pola::after` 径向光泽跟随指针（`opacity` 由类/变量控制），替换或补充现有扫光。
  - 注意与 reveal（`clearProps: "opacity,transform"`）、parallax（写 `y` on `.wall-col` / slot，不在 `.pola-btn` 上）、float（`.pola` 的独立 `translate` 属性）互不覆盖：tilt 只写 `.pola-btn`，reveal 结束后清 props 回到 CSS 终态；若 reveal 与 tilt 在同一元素上冲突，tilt 初始化/交互时应把基础状态设为 `data-tilt` 对应的旋转角。实现时需实测 hover 摆正效果。
- **磁吸主按钮**：`views.js` 给主 CTA 添加 `data-magnetic`（或 `motion.js` 选择 `.btn.primary, .login-submit`）。fine pointer 下 `pointermove` 时用 `gsap.quickTo` 把按钮朝指针偏移（最多 8px，x/y 分别），`pointerleave` 弹回（`elastic.out(1, 0.45)`）；只写 transform，不改变布局；键盘/触屏零影响；可同时加一点放大 `scale: 1.03`。
- 现有 `sparkleBurst` 保留，可微调配色/尺寸；不改函数签名。

#### Flip 电影级转场

1. **相册月份筛选重排**：`renderGalleryView()` / `changeGalleryMonth()` 重渲染前对 `.pola-btn[data-media-id]` 采样 `Flip.getState`；渲染后 `Flip.from(state, { duration: 0.55, ease: "power3.inOut", stagger: 0.012, absolute: true, prune: true })`。`views.js polaroid()` 给 `.pola-btn` 增加 `data-flip-id="pola-<mediaId>"`（同时保留现有 `data-media-id`）；新卡片直接按现有产生方式出现（可加轻微 scale/opacity 入场）。缺失 Flip / reduced-motion 时零影响。
2. **观片器 FLIP 开合**：`UI.openLightbox(items, idx, trigger)` 已有 `opener`。有 Flip / GSAP 且非 reduced-motion 时：
   - 记录 `opener` 内 `img` 的屏幕矩形与圆角；浮层打开后创建克隆 `<img>`（同 src，`position: fixed`，z-index 高于 `#lightbox`，`pointer-events: none`），用 GSAP 从缩略图矩形动画到 `#lbFrame` / `#lbImg` 的矩形（left/top/width/height + border-radius 过渡，约 0.48s `power3.inOut`），期间隐藏 `#lbImg` 直至动画结束；若大图尚未加载，克隆用缩略图 src。
   - 关闭时反向飞回触发缩略图矩形后移除；若触发按钮已不在可见 DOM（例如重渲染/切换了列表）则仅淡出移除。
   - 动画是纯装饰层：焦点圈闭、`Esc`、`aria-hidden`、计数、删除、滑动切换等现有逻辑完全不变；动画期间不阻挡点击（`pointer-events: none`）；`killAll()` 与 `closeOverlay` 需清理未完成的克隆。
   - 缺失 Flip / GSAP / 触发信息时走现有 CSS 开合动画。
3. **Dock 指示块滑动**：`index.html #nav` 内增加 `<span class="dock-pill" aria-hidden="true"></span>`（放按钮之前，绝对定位，`pointer-events: none`）。`.dock button.active` 的背景色块视觉迁移到 pill（文字/图标颜色与 `aria-current` 仍由 active 按钮承担；移动端/无 JS 时 pill 隐藏或用 CSS 保证 active 可见——若实现风险高，可保留按钮 active 样式并让 pill 作为柔和光晕叠加，但需保证清晰可见）。`switchView()` 后 `requestAnimationFrame` 量取激活按钮相对 dock 的 `offsetLeft/offsetWidth`，GSAP 0.45s `power3.out` 动画 pill 的 `x/width`；首次直接定位；`resize` 重新定位；`prefers-reduced-motion` 或无 GSAP 时直接定位。
   - 这是 `shell.css` 的小结构调整，实现时截图验证桌面与移动端 dock 两处。

### 6.4 视图切换过渡

- `viewEnter(root)` 升级：保留现有首层子元素 stagger 淡入上移，增加轻微整组纵深：`.view` 加 `perspective: 1200px`，进入时容器/子元素从 `rotateY(-2.5deg)` → 0（0.6s `power3.out`）或实现者验证更稳的等价方案；不得与内部 `[data-reveal]` 元素冲突（原有只对直接子元素做一次入场，保持该范围）。
- `switchView()` 同时配合：`M.scrollToTop()`、`.dream-away` 切换；回首页重新渲染并重建首页滚动进度绑定。
- 视图切换不引入全屏遮罩/转场页，避免增加交互阻塞。

### 6.5 CSS 组织与视觉细节

- **新增 `css/motion.css`** 承载：`.dream-canvas` 层级与显隐、`.dream-webgl` 下登录/首页透明背景、`body.dream-away` 淡出、FLIP 克隆样式、`.dock-pill`、拍立得 3D tilt 与光泽（`--glare-x/--glare-y`）、SplitText 分片通用样式、Lenis 辅助规则也可放这里或 base.css（二选一，全项目一致）、磁吸按钮无需专属样式。
- 修改现有样式要克制且带限定：`home.css`（`.chapter-hero` / `.home-ending` 的透明规则、页脚衔接渐变与章节标题纸幕只写在 `body.dream-webgl` 下；`.pola-btn:hover` 在 `body.has-tilt` 下让位给 GSAP；`#chapter-milestones.is-pinned-stage` 舞台背景与层级）、`shell.css`（`.login-view` 透明规则同 `body.dream-webgl`；dock pill 样式）、`views.css`（如需标题 split 换行修正）。不得全局改动影响现有降级态。
- 保持所有设计令牌、字体、插画不动；不新增外部字体/图片。
- 移动端（≤720px）：Dream 渲染缩放 0.6 + 粒子 70；tilt/磁吸/pin/速度倾斜全部禁用；Lenis `syncTouch: false`；FLIP 观片器可简化为缩放淡入（避免飞行遮挡小屏）。
- `@media (prefers-reduced-motion: reduce)`：不初始化 Dream、不创建 Lenis、所有新增 JS 动效跳过；现有 CSS 动效关闭规则沿用并补充新增动画名。

### 6.6 生命周期与 `killAll()` / 重渲染协作

- 重渲染流程不变：`killAll()` → 重建 DOM → `wireMotion(root)` → `refresh()`。
- `killAll()` 新增清理：
  - `splitInstances.forEach(inst => inst.revert())` 后清空；
  - 执行并清空 `cleanups`（tilt / magnetic / 速度倾斜 / 首页滚动进度绑定等 pointer 与 ScrollTrigger 监听清理；ScrollTrigger 实例本身已由 `ST.getAll().kill()` 覆盖，但需避免重复注册）；
  - 移除未完成的观片器 FLIP 克隆、恢复被隐藏的 `#lbImg`；
  - **不停 Dream、不停 Lenis**。
- `wireMotion(root)` 新增接入（均在内部按能力守卫）：
  - `[data-split]` 标题逐字入场；
  - `.pola-btn` 的 tilt 绑定（仅 `body.has-tilt` 环境）；
  - `[data-magnetic]`（或 `.btn.primary, .login-submit`）磁吸；
  - 首页专属：滚动进度 → `Dream.setProgress`（`ScrollTrigger.create` 或 rAF；`#view-home` 作为 trigger，`onUpdate: self => Dream.setProgress(self.progress)`），并保证回到首页时同步一次当前进度；
  - 相册页 FLIP 重排由 `renderGalleryView/changeGalleryMonth` 负责（见 6.3）。
- `switchView()`：维护 `.dream-away`；切回首页时触发 `FootprintsDream.setProgress` 同步；`showLogin()` / `showApp()` 同步 `.dream-away` 与 `Dream` 是否应显示（登录页显示）。
- 观片器/浮层打开期间：Dream 继续缓慢流动（不暂停），Lenis 停止。

### 6.7 可访问性

- canvas、克隆节点、pill 全部 `aria-hidden="true"`；不拦截事件（`pointer-events: none`）。
- SplitText 使用 `aria: "auto"`，保证读屏仍读出完整标题；Heading 语义标签不变。
- 键盘路径不受任何影响：Tab/Enter/Esc/方向键、`:focus-visible` 样式保留；tilt/磁吸仅 fine pointer 且只写 transform。
- reduced-motion：全部新增动效禁用且内容直接终态。
- 对比度：星夜/深星夜 mood 覆盖首页下半段与结尾；卡片与日记内容本身是奶白纸底，直接压在天空上的章节标题区必须加纸幕/柔光托底（见 6.1），正文对比度 ≥ 4.5:1、大标题 ≥ 3:1。实现时用截图验证首屏副标题、按钮以及 `#chapter-diaries` 等在蜜暮/星夜下的可读性。

### 6.8 测试计划

**回归基线**：仓库没有维护中的「138 项验收」清单（只有 `tests/*.test.cjs` 单元测试与上一轮实施计划 Task 17 的走查文字；该走查仍提到已在 `bfe2bfe` 移除的导出功能，需忽略该条）。回归门禁 = 现有 `node --test` 全绿 + 本设计 §6.8 浏览器验证清单 + 上一轮实施计划 Task 17 走查项（剔除已删除的导出）。

**Node 单元测试（新增 `tests/dream.test.cjs`，先写失败测试再实现）**
- `scrollProgress`：`scrollTop=0` → 0；`scrollTop=max` → 1；越界 clamp；`scrollHeight <= viewportHeight`（max<=0）→ 0。
- `paletteAt`：在 p=0 / 0.20 / 0.50 / 0.76 / 1 返回五个关键调色板（按实现约定比较 RGB）；中间值线性插值正确且分量不越界；输入 <0 / >1 clamp；返回结构含 `top/mid/bottom/glow`。
- `particleBudget`：桌面 160、移动 70、低配减半；极端/零尺寸不崩溃并返回合理下限。
- `dprCap`：`1 → 1`、`2 → 1.5`、`1.25 → 1.25`、非法值有兜底。
- `renderScale`：移动 0.6、桌面 0.8（按传入 width/mobile 规则）。
- `dream.js` 在 Node 中 `require` 不抛错（无 DOM 依赖）。
- 现有全部测试保持通过。

**静态/契约检查（可选新增 `tests/motion.test.cjs`）**
- 若 motion.js 导出可测的纯配置/常量（如缓动名称、能力检查逻辑），覆盖之；`index.html` 解析验证新增 CDN 标签存在、版本固定（`gsap@3.13.0` 插件、`lenis@1.3.32`）、script 加载顺序在 `app.js` 之前；保持项目既有「不使用 innerHTML / emoji」约束。

**浏览器手工验证清单（`python -m http.server 4173 --directory C:/footprints`，headless Chrome CDP + 人工目检）**
1. `?demo=1` 首页：WebGL 天空渲染（canvas 有绘制内容、控制台无报错）；天空贯穿整条首页（Hero → 照片墙 → 里程碑舞台外 → 徽章 → 睡前故事 → 结尾），滚动经历 晨曦 → 晴昼（p≈0.20）→ 蜜暮（p≈0.50）→ 星夜（p≈0.76）→ 深星夜（p=1）；结尾章节透明融入夜空、页脚过渡自然；回顶恢复；云层/星屑运动；指针移动有视差与散开；`body.dream-webgl` 生效且 hero / 结尾背景透明；各章节标题在晴昼/蜜暮/星夜下对比度达标。
2. 无参数登录页：WebGL 天空可见（晨曦偏晴 p=0.10）、登录卡可读可操作；模拟 reduced-motion 时无 canvas、渐变兜底、无 rAF 循环。
3. 首页：Hero 名字逐字入场 + 下划线描画；章节标题逐字浮现；桌面宽屏里程碑 pin 舞台（不透明纸幕衬底挡住后续章节，路径随滚动描画、卡片依序、结束释放后 `#chapter-badges` 正常滚入）；390×844 移动视口不 pin、无舞台类、正常 reveal。
4. 拍立得：hover 3D 倾斜 + 光泽跟随、离开归位；键盘 Tab/Enter 仍能开观片器且焦点样式可见；磁吸主按钮 hover 偏移/回弹。
5. 观片器：缩略图 → 全屏飞入、关闭飞回（触发按钮不在时淡出）；左右切换 / Esc / 焦点恢复 / 删除 / 滑动正常；打开时背景锁定滚动，关闭恢复。
6. 相册月份筛选：卡片 FLIP 平滑重排、无残影/错位/滚动异常；Dock pill 随视图切换滑动且与激活按钮对齐；窗口 resize 后重新对齐。
7. 视图切换：天空淡出、纸底恢复、返回首页淡入并同步当前天空时段；`?demo=1&empty=1` 空状态全部正常（无 pin 卡死、无卡片时跳过 FLIP）。
8. 性能与清理：反复切视图 / 月份 / 开关观片器后 DOM 无残留克隆、监听无增长、内存稳定；页面隐藏（切后台）时 rAF 停止；移动视口帧率流畅。
9. 回归：按上方「回归基线」——`node --test` 全绿；上一轮 Task 17 走查项（登录/上传/压缩/观片器/时间轴/相册/日记/设置/改密/退出/演示模式/空状态/键盘/焦点/响应式，剔除已删除的导出）全部通过；本清单无失败项。

## 7. 留给实现者决定的部分

- GLSL 具体写法、噪声函数选型、粒子形状与各层参数（在 6.1 的视觉目标与调色板约束内调优，以实际截图观感为准）。
- 各动效时长 / 延迟 / 幅度微调（遵守只动画 transform/opacity 的约定；若需放宽到 skew/filter 等，须先验证性能与降级）。
- 里程碑 pin 的具体时长 / 起点 / 位移编排；若真实数据或移动端适配冲突，可在保留「桌面 pin + 移动 reveal」前提下调整；卡片 ≤ 1 时跳过 pin。
- MorphSVG 具体用在哪一处（6.3 建议处任选或放弃并记录）。
- 观片器 FLIP 克隆的具体实现（Flip API 或 GSAP fromTo 手写）与异常路径细节。
- `css/motion.css` 内部类名命名细节；Lenis 辅助规则放 `motion.css` 或 `base.css`。
- Dock pill 的视觉数值（沿用现有 active 背景的高度/圆角/颜色）。
- 照片墙速度倾斜是否保留（性能/观感自测后决定）。
- 测试文件拆分、断言写法、实现与提交拆分顺序（下一步由实施计划决定）。

## 8. 我的默认决定（评审时可推翻）

1. **不引 Three.js**，用原生 WebGL2 + GLSL 自写 `js/dream.js`（原因见 6.0）。
2. **平滑滚动用 Lenis 而非 ScrollSmoother**：不改变 DOM 包裹结构，fixed 元素与现有浮层零风险，且与 ScrollTrigger 原生兼容。
3. **WebGL 层铺满整个首页长卷**（已确认），其他应用视图保持现有纸底（保护可读性与导航切换节奏）；结尾透明融入夜空，页脚保持纸底衔接。
4. **桌面端里程碑章节做 pin + 不透明全屏舞台衬底**（已确认）；移动端与减弱动效不 pin，保持现有透明版式。
5. **SplitText 只用于标题**（Hero 宝宝名、章节/视图标题），不做段落逐行；中文按 char。
6. **tilt 统一由 GSAP 在 `.pola-btn` 上驱动**，`body.has-tilt` 时禁用原 CSS `:hover` transform，`:focus-visible` 仍走 CSS。
7. **观片器 FLIP / 相册 FLIP / pin / 速度倾斜 / 磁吸 / tilt 全部只在非 reduced-motion 且能力可用时生效**，失败自动回落现有体验。
8. **WebGL 降级态 = 现有静态渐变**（`body.dream-webgl` 只在成功初始化后添加），保证零风险渐进增强。
