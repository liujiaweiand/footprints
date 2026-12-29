# footprints 观片器 StPageFlip 翻书原型设计

- 日期：2026-12-28
- 分支：`app`（工作区原型，尚未提交）
- 状态：桌面 / iOS StPageFlip 软页 + Android Canvas 2D 软页（见第 7 节）
- 相关文件：`index.html`、`css/shell.css`、`js/ui.js`、`tests/lightbox-stage.test.cjs`

## 1. 意图

上一版手写「绕书脊折页」观感仍不够自然，用户要求接入现成第三方翻页库。选择 **StPageFlip（npm `page-flip@2.0.7`，MIT，零依赖，浏览器 UMD 约 44KB）**，用其 HTML 软页模式实现真实卷页。

## 2. 接入方案

- **加载**：`index.html` 在 Lenis 之后、本地脚本之前通过 jsDelivr 加载 `page-flip@2.0.7/dist/js/page-flip.browser.js`（全局 `St.PageFlip`）；样式由库自动注入 `<style>`。
- **启用条件**（`lbUseBookMode`）：`window.St.PageFlip` 可用 + 非 `prefers-reduced-motion: reduce` + 照片 ≥ 2 张。否则走简化观片器（立即切换 + 背景交叉淡入 / 展片呼吸），保证 CDN 缺失与降级可用；原手写 GSAP 折页代码已清理移除。
- **DOM / 样式**：
  - `#lightbox .lb-stage` 在 `#lbFrame` 与 `.lb-caption` 之间新增 `#lbBookWrap.lb-book-wrap.hidden`；书本模式隐藏 `#lbFrame`、显示 `#lbBookWrap`（`pointer-events: auto`，占同一舞台网格位）。
  - 书页：`div.lb-book-page[data-density="soft"] > div.lb-book-mount > img.lb-book-img`；奶白纸页 + 细粉边 + 圆角阴影，照片居中 `object-fit: contain`，加载中骨架微光。
  - StPageFlip 配置：`width:800, height:1000`（4:5 竖版）、`size:"stretch"`、`minWidth:320, maxWidth:700`、`usePortrait:true`（容器宽度始终 < 2×minWidth，强制单页）、`showCover:false`、`drawShadow:true`、`flippingTime:800`、`maxShadowOpacity:.58`、`mobileScrollSupport:false`、`swipeDistance:26`、`showPageCorners:true`、`disableFlipByClick:true`、`startPage`。
  - 桌面 `.lb-book-wrap` 宽 `min(60vw, 520px, (100vh - 170px) * 0.8)`；移动端 `min(90vw, 420px, (100svh - 280px) * 0.8)`。
- **数据与交互同步**：
  - 抽出 `lbRenderMeta(index)` 供旧观片器与书本模式共用（标题 / 日期 / 正文 / 标签 / 计数 / 上下页按钮 / 模糊背景）。
  - 打开书本模式时创建书页并 `book.on('flip', ...)` → `lbOnBookFlip` 更新 `lb.index`、元信息与背景；`lbStep(delta)` 在书本模式改调 `book.flipNext()` / `flipPrev()`，因此 ←/→ 键、两侧按钮继续可用；触摸拖动与快速滑动由 StPageFlip 自身处理。
  - 图片预热：每页初始为占位纸页；`lbWarmBookImages` 预热当前 ±1 页的缩略图与原图，缩略图先铺页、原图离屏解码后静默替换 `img.src`；翻页后按新索引继续预热。
  - 删除流程通过 `currentLightboxMediaId` 读取 `lb.index`，删除后关闭观片器并销毁书本。
- **生命周期与性能**：
  - 关闭时 `lbDestroyBook()` 标记 `alive=false`、调用 `book.destroy()`、移除宿主并恢复 `#lbFrame`。
  - StPageFlip 的 `render.start()` 启动的 rAF 循环不会被 `destroy()` 停止；`lbLoadBookWithRafGuard` 仅在 `loadFromHTML` 同步窗口临时拦截 `requestAnimationFrame`，将其自循环包装为受 `alive` 守卫的版本，关闭后循环自然结束（不影响 GSAP / Lenis）。
- **开合飞行（已补齐）**：`lightboxFlyIn(trigger, targetEl)` / `lightboxFlyOut(overlay, targetEl)` 支持显式目标元素（书本模式为书页里的 `.lb-book-img`）。打开时从网格缩略图飞向当前书页照片（若图片尚未解码，沿用 rAF 轮询等待，最长 1400ms）；关闭时 UI 传入**当前展示页**（翻过页后逐页不同）的照片元素作为起飞源；飞行期间同时内联停掉 `#lbFrame` 与 `#lbBookWrap` 的入场动画（`suppressLbFrameAnimation` 扩展 + `body.lb-flying .lb-book-wrap` CSS 兜底），结束后恢复目标 `visibility`，关闭后再解除抑制避免重播；删除流程 `killAll` 会先清空 trigger 从而跳过飞出克隆。

## 4. 上一张镜像翻页修正（实测发现 StPageFlip 2.0.7 portrait flipPrev 缺陷）

- 现象：单页竖屏模式下 `flipPrev()` 把上一页画在离屏左半页，只有左侧飞入后硬切，不是从左往右的卷页。
- 修正（`lbBookFlipPrevMirrored` + `lbSetupBookPrevMirror`）：
  - 向前翻改为复用 `flipNext` 的卷页引擎：临时把上一页放入 `pages[current + 1]` 槽位（最后一页时临时追加一个 spread），给 `.lb-book-wrap` 加 `is-prev-mirror`（`.lb-book` 做 `scaleX(-1)`，`.lb-book-mount` 再 `scaleX(-1)` 保持照片正向），屏幕上的卷页方向镜像为从左往右；`flip` 事件里复原槽位 / 页码并移除镜像类。
  - 覆写实例 `book.flipPrev`，按钮 / 键盘 / 快速右滑都走镜像正翻；`pages.getFlippingPage` 对 portrait BACK 抛错以禁用库内错误的慢速 BACK 折页。
  - `lbBindBookPrevDrag` 补充慢速右滑手势：松手位移 ≥36px 调 `lbStep(-1)` 触发镜像翻页（左滑仍由库原生跟手卷页）；再次翻页前有 1.6s 兜底恢复，避免库异常时卡在镜像态。

## 5. 翻页照片闪烁修正（移动端实测反馈）

- 现象：翻页时书页照片与背景照片出现闪烁 / 闪白。
- 原因与修正：
  - 原图到达后直接把可见 `img.src` 从缩略图换成原图，移动端解码期间会闪白、且在翻页中途发生时整页照片跳变；改为每页「底层缩略图 + 上层原图」双层叠放，图片先 `load` 再 `decode()` 完成后才加 `data-shown` 淡入；原图淡入完全覆盖后再在被遮住的底层换 `src` 并清掉上层，同时给书页图片加 `decoding="sync"`、书页加 `will-change: transform`。
  - 预热范围扩为 ±2：相邻两张预取原图，再远一张只预取缩略图，连续快翻时新页也有图可立即铺页。
  - 模糊背景双图层原为同时淡入淡出，两层半透明叠加会令背景亮暗闪一下；改为新层压在上层淡入、旧层保持不透明垫底，淡入完成后（600ms）再移除旧层 `is-on`，并清理挂起定时器。
- 回归：新增无 Image 桩 / 假 Image 测试覆盖双层交叉淡入、底层换图与背景旧层延迟移除，`node --test` 230 项全绿；headless Chrome 实测翻页、快翻、镜像上一张、开合飞行与关闭无报错、无空帧。
- 移动端补充修正（用户反馈电脑正常、手机翻页仍闪烁）：
  - 手机上触摸滑动会进入 StPageFlip 的 `user_fold` 跟手折叠路径（桌面按钮 / 键盘不会），右滑还会与 `lbBindBookPrevDrag` 的 pointer 镜像上一张争抢（库在 portrait 下的 BACK fold 几何错误已禁用，但 fold 前向折叠仍可能与镜像翻页叠加），表现为折叠画面冻结后硬切、照片闪跳。
  - 另：WeChat Android（XWeb）实测点按钮 / 滑动翻页均出现书页照片闪白 / 短暂消失，判断为 StPageFlip 正向翻页 cloneNode 临时副本的 `<img>` 在 XWeb 中需重新解码，且原 CDN 在大陆移动网络不稳定可能让手机落入简化观片器；现已将 page-flip 2.0.7 本地打包为 `js/page-flip.browser.js`（带版本参数），并让页对象保留隐藏的临时副本（`hideTemporaryCopy` 改为 display:none），当前页图片就绪后预建副本并 `decode()`，翻页时直接复用已解码副本，不再在翻页瞬间克隆/解码。
  - 真机视频逐帧分析（荣耀 Magic6 微信内置浏览器 XWeb）确认：软页翻页过程中整页（含纸页、金框与底页）会间歇整块消失 / 错位露出模糊背景，属 XWeb 对 StPageFlip 逐帧 `clip-path` 多边形软页的合成渲染问题，非图片解码。
  - 修正：`lbUseSimpleBook()` 对 Android UA（含微信 XWeb）不再实例化 StPageFlip，改走轻量书本引擎 `.lb-book-simple`——所有书页常驻同一容器，仅用 CSS 3D `rotateY` + `opacity` 围绕书页外缘 fold（下一张当前页绕左侧书脊向左折走露出下一页，上一张当前页绕右侧书脊向右折走露出上一页，方向镜像相反；动画后更新计数与说明），仅动画 transform / opacity，避免 clip-path 重绘；桌面与 iOS 保留 StPageFlip 软页卷页。（该轻量方案已被第 7 节 Canvas 2D 软页引擎替换。）
  - 现改为 `#lbBookWrap` 捕获阶段拦截 `touchstart/touchmove/touchend/touchcancel`（`stopPropagation` + `preventDefault`，仅 PointerEvent 可用时生效），触摸翻转全部由 pointer 手势触发：左滑 ≥36px `flipNext`、右滑 ≥36px 镜像 `flipPrev`、轻点放大；与桌面按钮 / 键盘走同一程序化卷页路径，`.lb-book-wrap` 加 `touch-action: none`。同时移除上一轮实验性的 `will-change: transform` / `backface-visibility: hidden`，降低移动端 WebKit 合成层裁剪闪烁风险。

## 6. 验收

- `node --test` 全绿（新增静态契约与书本模式挂载 / 翻页 / 销毁 / 降级测试）。
- Headless Chrome `?demo=1`：桌面键盘翻页可见真实卷页（clip-path 多边形 + 内外阴影），计数 / 说明卡 / 背景在翻页完成后同步；移动端 390×844 慢速拖过书页左缘完成翻页、快速左滑翻页、无横向溢出；`raf` 计数在关闭后回到基线；reduced-motion 回退旧观片器；控制台无报错。

## 7. Android Canvas 2D 软页翻页（替换轻量 transform 降级）

- 背景：轻量 `.lb-book-simple` 只用 CSS 3D `rotateY` 折走当前页，观感与桌面软页差距较大；用户希望 Android / 微信 XWeb 也有真实软页卷页，且不能在 XWeb 上重新引入逐帧 DOM `clip-path` 合成 bug。
- 启用条件：`lbUseCanvasBook()` 检测 Android UA（含微信 XWeb），非 reduced-motion 且照片 ≥ 2 张；桌面与 iOS 仍走本地 `St.PageFlip` HTML 软页路径，单张 / reduced-motion / 拿不到 Canvas 2D context 时回退旧观片器。
- DOM 与样式：`#lbBook.lb-book-canvas` 保持 4:5（`padding-bottom: 125%`）；所有书页 DOM（`.lb-book-page`）仅活动页 `display:block` 作为静态底与开合飞行 / 放大 / 删除目标，`canvas.lb-flip-canvas` 绝对定位覆盖其上（`pointer-events:none`，仅翻页时 `.is-on` 显示）。移除 `.lb-book-simple` 与 `lb-simple-turn-*` 关键帧。
- 页面快照：`lbCanvasEnsureSnapshot` 按需为每页合成离屏 canvas（纸页暖纸渐变与水彩晕染、烫金细框 + 白高光、四角星徽、奶白相纸卡纸 + 烫金相角 + 照片 contain、未就绪斜向骨架占位），DPR 上限 2；base 图 `data-shown`、上层原图淡入、缩略图 → 原图换底完成或出错时通过 `lbCanvasEntryChanged` 使版本失效并刷新当前页快照，翻页时按尺寸版本 / 条目版本复用旧画布避免每帧新建大画布；旧版照片未加载时仍绘制占位快照。仍沿用 ±2 缩略图、±1 原图预热与按需加载，打开书本不会拉取全部云端照片。
- Canvas 卷页几何（`lbCanvasCurlGeom` / `lbCanvasDrawFrame`）：以缓动进度推进折线（二次贝塞尔曲线，带倾斜与弯曲），下一张折线从右往左扫，目标页裁剪在折线右侧逐步露出；上一张将折线 x 镜像（从左往右扫）但页面快照不做镜像变换，照片始终正向。折线旁绘制奶白书页背面卷边带（渐变 + 白高光折痕 + 烫金外缘）、目标页上的折线投影与当前页上的折线投影（内外渐变阴影），全部在 Canvas 2D 完成；当前页 DOM 在翻页全程保持可见作底，避免整页 / 照片消失或空白闪烁。
- 动画与交互：`lbCanvasFlip` 仅动画期间用 rAF 绘制并在完成 / 销毁时停止并取消；动画中再次点击 / 滑动被忽略，首末张忽略且不循环；完成时才切换活动页并调用 `lbOnBookFlip` 同步 `lb.index`、计数、标题说明卡与模糊背景；`lbCurrentBookTarget()` 始终返回当前活动页 img，飞行 rect/src、放大层当前照片源、`currentLightboxMediaId` 均保持一致。`resize`（及可用时的 `ResizeObserver`）同步画布尺寸与 DPR 并重建快照，翻页中 resize 按当前进度重绘；关闭 / 销毁取消 rAF、移除 resize 监听、释放快照并恢复 `#lbFrame`。
- 验收：`node --test` 238 项全绿（新增 Android Canvas 路径、方向镜像 / 曲线裁剪、边界与动画中防重复、占位与快照刷新、DPR 上限与 resize、动画中关闭取消 rAF、放大 / 飞行 / 删除衔接、无 Canvas 2D / reduced-motion 降级，以及旧轻量方案移除的静态契约；桌面 / iOS StPageFlip 既有测试保持通过）；headless Chrome（390×844、DPR 2、Android 微信 XWeb UA）验证翻页 800ms 内约 43 帧、结束后 0 帧空闲 rAF、逐帧截图无空白且方向正确（下一张从右往左、上一张镜像从左往右）、关闭 / 放大 / resize 无报错；桌面 Chrome 与 iOS UA 仍挂载 StPageFlip；Android reduced-motion 回退旧观片器。
