# footprints 观片器升级设计：「沉浸式展示 + 方向感知叠卡翻页（移动端优先）」

- 日期：2026-12-25
- 分支：`app`
- 状态：已确认（用户选择推荐档 1+3，并明确后续主要在移动端使用）
- 相关文件：`index.html`、`css/shell.css`、`js/ui.js`、`js/motion.js`、`tests/`

## 1. 意图与原因

观片器开合已有缩略图 ⇄ 相框的 FLIP 飞行，但：
- 翻页只是清空 `#lbImg` → 骨架微光 → `scale(.985)→1` 淡入，没有方向感；
- 说明卡只在首次打开播一次 `lb-caption-in`，切页时文字瞬间替换；
- 背景固定为粉紫渐变 + 星点，不随当前照片变化；
- 滑动只在松手位移 > 40px 后直接切图，拖动过程没有跟手反馈。

用户要求把「照片展示」与「翻页」做得更酷炫，且**主要使用场景是移动端**，因此所有新增动效以触控顺滑、低性能开销、移动端布局为第一优先。

## 2. 目标 / 非目标

### 目标

1. **沉浸式展示**：
   - 用当前照片的**缩略图**放大模糊铺满观片器背景，切页时双图层交叉淡入；叠加暗角遮罩与既有星点；
   - 照片本身加载后轻微「展片」放大回落（`scale(1.06)→1`）+ 缓慢呼吸缩放（`1→1.035`，仅 transform，无位移，保证飞行测距准确）；
   - 说明卡改为更柔和的暖纸层与高光边，标题 / 日期 / 正文 / 标签在翻页时按方向错开入场；
   - 计数胶囊翻页时弹性轻弹。
2. **方向感知叠卡翻页**：
   - 下一张（→ / 右滑）：旧照片向左退场（`xPercent -52`、`rotateY +14°`、`scale .93`、淡出），新照片从右侧带反向 3D 倾斜滑入并弹性回正；上一张方向相反；
   - 翻页时序：旧内容退场（0.17s）→ 切换数据/图片 → 新内容入场（相框 0.46s + 说明卡分段 + 计数弹跳），总计约 0.6s；
   - 连续快速翻页：新翻页打断旧翻页，只落最终目标，不产生重复 swap 或残留 transform。
3. **移动端跟手滑动**：
   - `#lbFrame` 上水平拖动时相框跟手位移/轻微旋转/缩放（带阻尼与上限），松手过阈值（40px）沿拖动方向翻页，未过阈值弹性回弹；
   - 垂直手势不拦截（保留说明卡滚动与页面习惯）；快速连续左滑可连续翻页。
4. **全链路降级**：`prefers-reduced-motion: reduce` 或 GSAP 缺失时：无方向转场、无跟手位移、无呼吸/淡入动画、无计数弹跳；背景图静态切换，数据立即替换，滑动仍按原逻辑松手切图；开合飞行与所有既有交互不变。

### 非目标

- 不做双图层下一张预览（拖动时露出下一张实际画面）——需要重构 `#lbImg` 与飞行测量契约，回归风险高，本次不做。
- 不做缩略图胶片条 / 3D 环幕 / 缩放平移手势。
- 不改数据层、媒体管线、删除流程、上传逻辑。
- 不引入新依赖或构建步骤。

### 反目标（失败条件）

- 翻页动画/拖动残留 inline transform 导致观片器关闭飞行 `lightboxFlyOut` 量错矩形或克隆起点跳动；
- 快速连点 / 关闭打断时出现重复换图、错索引或 `#lbFrame` 停留在半透明/倾斜状态；
- `#lbCount` 动画覆盖 `translateX(-50%)` 导致计数胶囊偏位（必须用 `xPercent:-50` 并在结束时 `clearProps`）；
- 移动端模糊背景导致明显卡顿（只用缩略图 + 静态 blur，不逐帧动画 blur）；
- reduced-motion / 无 GSAP 下仍有新增 transform 动画。

## 3. 设计决定

### 3.1 背景层（index.html + css/shell.css + ui.js）

- `#lbBackdrop` 内最前增加两张大图占位：
  ```html
  <img id="lbBackdropA" class="lb-backdrop-img" alt="" draggable="false" />
  <img id="lbBackdropB" class="lb-backdrop-img" alt="" draggable="false" />
  <div class="lb-backdrop-veil"></div>
  ```
- `.lb-backdrop-img`：`position:absolute; inset:-8%; width:116%; height:116%; object-fit:cover; opacity:0; filter: blur(30px) saturate(1.18) brightness(.64); transition: opacity .55s ease; pointer-events:none;`；`.is-on { opacity:1 }`。
- `.lb-backdrop-veil`：径向暗角 + 上下暗化渐变，保证星点与控件在亮图上仍有对比。
- `≤860px` 模糊降到 `22px`，减少移动端 GPU 负担。
- ui.js：`lbSetBackdrop(mediaId)` 通过 `getThumbUrl` 取缩略图（不拉原图），双图层交替：新图 `onload` 后才加 `.is-on`、旧层去 `.is-on`（旧图保持到新图就绪，避免闪空）；同一 URL 已在显示则跳过；关闭时清空两层 src / 状态并递增请求号丢弃过期回调。
- reduced-motion：CSS 关闭 `.lb-backdrop-img` 过渡（静态切换）。

### 3.2 照片展示（css/shell.css）

- `#lbImg.is-ready`：
  ```css
  animation:
    lb-img-in .46s var(--ease-out) both,
    lb-img-breathe 15s ease-in-out .65s infinite alternate;
  ```
  `lb-img-in` 仅 `opacity + scale(1.06→1)`（**不加 translate/rotate**，中心不变，`lbImgFlightTarget` 的布局盒测距保持准确）；`lb-img-breathe` 仅 `scale(1→1.035)`。
- `#lbFrame`：保留既有结构与入场动画，增加一层内高光与暖色环境光晕（静态 box-shadow）。
- `.lb-caption`：暖纸渐变 + 白边 + 内描边 + 更深柔影，文本与标签保持对比度。
- reduced-motion 块追加关闭 `.lb-backdrop-img` 过渡（`#lbImg.is-ready` 已有 `animation: none !important`）。

### 3.3 翻页编排（js/motion.js）

新增导出与方法（全部进 `FootprintsMotion`）：
- `lightboxTurn(direction, swap)` → boolean：
  - 守卫：`!ready()`、`swap` 非函数、GSAP 缺 `to`/`fromTo`、无 `#lbFrame` → 返回 `false`（由调用方立即执行 `swap`）。
  - 先 `cancelLbTurn()`（清理上一次翻页与拖动残留），捕获当前拖动状态 `{x, rotation, scale}` 作为退场起点。
  - 退场：`#lbFrame` 从当前/拖动状态 `fromTo` 到 `{ xPercent: -dir*52, x:0, rotation:0, rotateY: dir*14, scale:.93, opacity:0, transformPerspective:900, duration:.17, ease:"power2.in" }`；同时当前可见说明卡子项（`#lbTitle`、`#lbMeta`、`#lbBody`、`#lbTags` 中非 `.hidden` 者）`x: -dir*16, opacity:0` 快速退场。
  - 退场 `onComplete` 且仍是当前 turn 时：调用 `swap()`（ui.js 换文案/图片/背景/计数），随后：
    - `#lbFrame` 入场：`fromTo` 从 `{ xPercent: dir*52, rotateY: -dir*14, scale:.94, opacity:0 }` 到 `{ 0, 0, 1, 1, duration:.46, ease: easeName("dream-jelly","power3.out"), clearProps:"transform,opacity" }`；
    - 新可见说明卡子项：`fromTo` `x: dir*22, opacity:0` → `0/1`，`stagger:.045`，`clearProps`;
    - `#lbCount`：`fromTo` `{ xPercent:-50, y:-5, scale:.8, opacity:.3 }` → `{ xPercent:-50, y:0, scale:1, opacity:1, duration:.44, ease:"back.out(2.2)", clearProps:"transform,opacity" }`（保留水平居中）。
  - 单张 tween 创建失败抛错时返回 `false` 且不调用 swap；进入阶段异常时清理 props 交回 CSS 终态。
- `lightboxDrag(dx)`：仅 `ready()` 且无进行中 turn 时生效；`x = clamp(dx * 0.45, ±180)`、`rotation = x * 0.04`（度）、`scale = 1 - min(0.04, |x|/3000)`，用 `g.set(frame, { x, rotation, scale, xPercent:0, rotateY:0, opacity:1, transformPerspective:900 })` 跟手；记录 `lbDragState`。
- `lightboxDragCancel()`：弹回 `{ x:0, rotation:0, scale:1, duration:.36, ease:"power3.out", clearProps:"transform" }`。
- `cancelLightboxTurn()`：终止 turn 内全部 tween、拖动回弹 tween，清除 `#lbFrame`、说明卡子项、`#lbCount` 的 `transform/opacity` inline 残留，重置拖动状态；**无任何活动状态时不调用 GSAP**（避免影响现有飞行测试的严格调用计数）。
- 清理接入：`killAll()`、`lightboxFlyIn()`、`lightboxFlyOut()` 开头调用 `cancelLbTurn()`；无活动 turn 时零副作用。

### 3.4 切页与触控（js/ui.js）

- 状态新增：`lb.backdropSlot = -1`、`lb.backdropRequest = 0`、`lb.swipe = null`。
- `lbShowItem(index, options)`：
  - 归一化 index 后立即更新 `lb.index`（保证连续快速翻页基于最新目标计算）；
  - 定义 `swap()`：校验 `lb.isOpen && lb.index === index` 后递增 `lb.token` 并调用 `lbApplyItem(index, token)`（原 `lbShowItem` 的 DOM/加载逻辑整体迁入，外加 `lbSetBackdrop(item.mediaId)`）；
  - 当 `options.direction` 为 ±1：调用 `lightboxMotion("lightboxTurn", { direction, swap })`，返回 `true` 则由动效在退场完成时调用 `swap()`；返回 falsy 时立即 `swap()`；
  - 无 direction（首次打开）：立即 `swap()`。
- `lbStep(delta)` 改为 `lbShowItem(lb.index + delta, { direction: delta })`。
- 滑动（`lbBindSwipe`）：
  - 仅当 `lb.items.length >= 2` 才跟踪拖动；
  - `pointerdown` 记录起点（存入 `lb.swipe`），`pointermove`（doc）判定轴锁：位移 ≥8px 后锁定 `x` 或 `y`；`x` 轴时持续调用 `lightboxMotion("lightboxDrag", dx)`；`y` 轴忽略（不拦截说明卡滚动）；
  - `pointerup`：释放捕获与状态；若未达 40px 或纵向 → `lightboxMotion("lightboxDragCancel")`；达阈值 → `lbArmSwipeGuard()` + `lbStep(dx < 0 ? 1 : -1)`（`lightboxTurn` 会从当前拖动位置接管退场）；
  - `pointercancel`：`lightboxMotion("lightboxDragCancel")`；
  - 关闭时 `onLightboxClosed` 重置 `lb.swipe` 与背景层（`lbClearBackdrop()`）。
- 与开合飞行的衔接：关闭 / 删除前 `lightboxFlyOut` / `killAll` 会先 `cancelLbTurn()` 清掉相框变换，飞行继续按原逻辑从 `#lbImg` / `#lbFrame` 测量。

## 4. 验收

- `node --test` 全绿（新增 `tests/lightbox-stage.test.cjs`：背景层静态契约、motion 翻页/拖动/取消、ui 切页方向与背景交叉淡入、滑动跟手与降级）。
- 浏览器：
  - 桌面 `?demo=1` 打开观片器，←/→ 切页可见方向性 3D 叠卡与说明卡分段入场、背景随照片交叉淡入、计数弹跳；
  - 移动端 390×844：左右滑动时相框跟手、松手翻页或回弹；说明卡可纵向滚动；无横向溢出；背景模糊效果与截图正常；
  - `reduced-motion`：无翻页/拖动/呼吸动画，切页立即替换，滑动仍可翻页；
  - 开合飞行、删除、月份筛选、空数据无回归；控制台无报错。
