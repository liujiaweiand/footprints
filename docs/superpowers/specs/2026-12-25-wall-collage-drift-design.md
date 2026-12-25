# footprints 照片墙升级设计：「错落拼贴版式 + 相框内滚动视差」

- 日期：2026-12-25
- 分支：`app`
- 状态：已确认（用户选择「先做版式错落 + 照片内部动效」）
- 相关文件：`js/lib.js`、`js/views.js`、`js/motion.js`、`js/app.js`、`css/home.css`、`tests/`

## 1. 意图与原因

现有照片墙（首页 `#chapter-wall` 与相册 `.gallery-wall`）已经具备列视差、滚动速度倾斜、拍立得 3D 悬停、光泽扫光与观片器翻转，但：

- 每张拍立得都是 1:1 正方形、同一宽度，墙面节奏过于整齐；
- 照片只在整卡层面运动，照片本身是静态的，缺少纵深。

本次在**不改数据层、不引入新依赖**的前提下，做两个增量升级：

1. **错落拼贴版式**：按固定的 7 张循环给照片分配 `square(1:1)` / `portrait(4:5)` / `landscape(5:4)` 比例，每 7 张有 1 张「大图」横向放大 112% 压到列间隙上；列分配由轮转改为按预估卡片高度贪心均衡（masonry），让错落比例下各列仍大致等高。
2. **相框内滚动视差**：照片包进 `.pola-photo` 裁切框；滚动穿过视口时，照片在框内从 `scale 1.12 / yPercent -4` 回落到居中 `scale 1.04 / yPercent 0`，离开时再缓缓放大漂移，形成纵深（Ken Burns 式）。

## 2. 目标 / 非目标

### 目标

- 首页照片墙与相册墙共用同一套版式规则与照片内部视差，观感明显更有层次。
- 不产生布局跳动：比例由 `aspect-ratio` 在渲染时确定，不等待图片加载后测量。
- 全部动效遵守现有降级契约：`prefers-reduced-motion: reduce` / GSAP 缺失时照片保持静态（`.pola-photo` 正常裁切显示），元素默认可见。
- 保留所有既有功能：观片器飞入/飞回、相册月份 FLIP、3D tilt、拖拽上传、`?demo=1` / `?demo=1&empty=1`。

### 非目标

- 不按图片真实宽高比动态排版（会引入加载后重排与 CLS）。
- 不做拖拽散落 / 物理推开 / 3D 曲面等更重交互。
- 不改 `wallColumns` 现有行为（旧测试与语义保留）。
- 不改数据层、RPC、媒体管线、上传逻辑。

### 反目标（失败条件）

- 照片缩放/位移时露出相框白边或溢出圆角（`.pola-photo` 必须 `overflow: hidden` 且 transform 余量始终覆盖位移）。
- 相册月份筛选 FLIP 或观片器飞入回归（`trigger.querySelector("img")`、`.pola-btn[data-flip-id]` 仍可用）。
- 大图按钮在窄屏与相邻列严重重叠或撑破容器。
- 视差在 reduced-motion 下仍在运行。

## 3. 设计决定

### 3.1 版式元数据（`js/lib.js` 纯函数）

- `wallCardMeta(index) -> { shape, feature, weight }`
  - 循环表（长度 7，与 2/3/4 列均互质，避免同列总是同一种比例）：
    `[square, portrait, square*, landscape, square, portrait, landscape]`，`*` 表示 `feature: true`（`pos === 2`）。
  - `shape`：`"square" | "portrait" | "landscape"`。
  - `feature`：每 7 张第 3 张（index % 7 === 2）为大图。
  - `weight`（整数高度单位）：`square=100 / portrait=125 / landscape=80`，feature 时乘 1.12 并四舍五入，再加图注区 16。即普通方图 116、竖图 141、横图 96、大图 128。
  - 非法 index（NaN / 负数 / 非数字）按 0 处理，小数向下取整。
- `masonryColumns(items, colCount, weights) -> Array<Array>`
  - `colCount` 规范化与 `wallColumns` 相同（有限数字 ≥1 取整，否则 1）。
  - 依次把每个 item 放入当前累计权重最小的列（并列取列序号小者），加入后累加 `weights[i]`；权重非有限或 ≤0 时按 1 计。
  - 等权重时结果与 `wallColumns` 轮转完全一致。
- `wallColumns` 保持不变。

### 3.2 拍立得 DOM 与样式

`polaroid(photo, options)` 新增可选参数 `shape`、`feature`：

- `figure.pola` 设 `data-shape="square|portrait|landscape"`（非法值回落 `square`）；CSS 用 `--pola-ratio` 映射：默认 `1 / 1`、portrait `4 / 5`、landscape `5 / 4`。
- 照片包进 `span.pola-photo`（`display:block; position:relative; width:100%; aspect-ratio: var(--pola-ratio); overflow:hidden; border-radius:5px`），内部 `img` 绝对定位填满 `object-fit: cover`，骨架微光保留在 img 上。
- `.pola::after` 的光泽层 `aspect-ratio` 改用 `var(--pola-ratio, 1 / 1)`，与照片区域保持一致。
- `feature` 时在 `button.pola-btn` 上设 `data-feature="1"`：桌面 `width:112%; margin-left:-6%`，`position:relative; z-index:1`；`≤720px` 时 `width:106%; margin-left:-3%`（不超出 14px 列间距）。
- 其余调用方（Hero 拍立得、时间轴、日记缩略图）不传 `shape/feature`，默认方形、无大图，外观不变（多一层 `.pola-photo` 但比例与圆角一致）。

### 3.3 两处照片墙接入（`js/views.js`）

- `buildWallGrid(photos)` 与 `buildGalleryWall(photos, cols)`：
  - 先按原始顺序 `photos.map((photo, i) => ({ photo, meta: L.wallCardMeta(i) }))`；
  - 用 `L.masonryColumns(cards, cols, weights)` 分列；
  - 生成拍立得时传 `shape: card.meta.shape`、`feature: card.meta.feature`；倾斜角仍按列/行从 `WALL_TILTS` 取。
  - `data-col-count`、空列不渲染、`data-reveal-group` 语义保持不变。

### 3.4 相框内滚动视差（`js/motion.js` + `js/app.js`）

- 新增 `wallDrift(rootEl)`：
  - 守卫：`!ready()`、`rootEl` 无 `querySelectorAll`、GSAP 缺 `timeline`/`fromTo`、无匹配图片时直接返回。
  - 选择器：`.wall-grid .pola-photo img, .gallery-wall .pola-photo img`；每张 img 用 `img.closest(".pola-btn")` 作为触发卡片，缺失则跳过该张。
  - 每张一个 `gsap.timeline({ scrollTrigger: { trigger: card, start: "top bottom", end: "bottom top", scrub: 0.5 } })`：
    - `fromTo(img, { yPercent: -4, scale: 1.12 }, { yPercent: 0, scale: 1.04, ease: "none", duration: 0.5 })`
    - `.to(img, { yPercent: 4, scale: 1.12, ease: "none", duration: 0.5 })`
  - 余量校验：两端位移 4% 时 scale 1.12（单边余量 6%）≥ 4%；中段 y 0 时 scale 1.04 不留白边。
  - 单张 try/catch 不影响其余；`killAll()` 通过既有 `ScrollTrigger.getAll().kill()` / `globalTimeline` 回收，无需新增全局状态。
- `wireMotion(root)` 在 `wallSkew` 之后调用 `M.wallDrift(root)`。
- 导出 `FootprintsMotion.wallDrift`。

## 4. 验收

- `node --test` 全绿（新增 lib 纯函数、polaroid 标记、wallDrift 行为与静态契约测试）。
- 浏览器（`?demo=1`）首页照片墙与相册：可见方形/竖幅/横幅与大图错落、滚入时照片在相框内缓缓回落与漂移、无白边；观片器 / 月份筛选 FLIP / hover tilt 正常；`?demo=1&empty=1` 空状态正常；reduced-motion 下无 transform 动画。
