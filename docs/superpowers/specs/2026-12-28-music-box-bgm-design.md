# footprints 背景音乐设计：「云上八音盒」（Web Audio 内置合成 + 移动端自动播放）

- 日期：2026-12-28
- 分支：`app`
- 状态：已确认（用户选择方案 A · 八音盒，2026-12-28 确认实施）
- 相关文件：新增 `js/music.js`、`tests/music.test.cjs`；修改 `index.html`、`css/shell.css`、`js/app.js`、`README.md`

## 1. 意图与原因

站点是私密宝宝成长绘本，视觉是「云上童话绘本 + 梦境天空」，主要使用端是手机。用户希望进入站点后有一首自动播放的背景音乐来托住氛围，并选定「八音盒」方向。移动端浏览器禁止无用户手势的声音播放，因此「自动播放」需要按平台规则做成**尽力自动起播 + 首次手势自动接续**，而不是绕过浏览器策略。

## 2. 目标 / 非目标 / 反目标

### 目标

- 进入站点（登录页与登录后的应用共用）自动出现轻柔的八音盒摇篮曲，循环播放不突兀。
- 移动端可自动起播时立即播；被浏览器拦截时，用户第一次点击 / 触摸（例如点「翻开绘本」登录按钮）即自动开始，无需额外操作。
- 常驻悬浮音符开关：点击可随时静音 / 恢复，记住选择（默认开启），切到后台自动暂停、回前台恢复。
- 零音频文件、零外部请求、无版权风险；音色柔和、音量克制，不抢照片与阅读。
- 兼容 iOS Safari / Android Chrome / 微信内置浏览器，不破坏现有降级、Demo 与测试契约。

### 非目标

- 不做播放列表 / 切歌 / 音量滑杆 / 定时关闭。
- 不引入外部 MP3 或第三方音乐 SDK。
- 不改动现有登录、相册、观片器、上传等业务逻辑。

### 反目标（失败条件）

- 手机首屏直接报错或抛出未捕获异常；无 Web Audio 时页面功能受影响。
- 用户点了静音，刷新后又自动响起；或切到后台仍持续耗电播放。
- 音频按钮遮挡登录按钮 / Dock / 上传 FAB，或触控区域小于 44px。
- 与 `prefers-reduced-motion` 冲突（减弱动效时图标不再摆动，但音乐本身仍可播放）。
- 音乐素材涉及未授权旋律或录音（仅使用公版旋律与自有合成编曲）。

## 3. 方案对比（已选 A）

- **A. 内置 Web Audio 八音盒（选用）**：用 Web Audio 实时合成八音盒音色与铺底，零音频文件、零版权风险、加载体积最小；iOS 通过 `GainNode` 控制音量（`audio.volume` 只读）；无缝循环易实现。代价是音色不如真实录音饱满，需要编排与调试。
- B. 免费授权轻钢琴录音 MP3：制作感最饱满，但需要选曲、核对授权，并增加约 1–2MB 资源与首次加载请求。
- C. 用户提供 MP3：可完全自定义，但依赖外部文件输入。

用户已选 A。播放器模块保持独立，未来若想换成授权录音，只需替换音源实现，不改 UI 与自动播放策略。

## 4. 设计决定

### 4.1 音乐内容

- 采用公版旋律《勃拉姆斯摇篮曲》（Wiegenlied, Op. 49 No. 4）的**自有八音盒编曲**（Brahms 逝世于 1897 年，旋律已进入公有领域；不使用任何现成录音）。
- 3/4 拍、约 66 BPM、16 小节约 43.6 秒无缝循环；主旋律用八音盒音色，配轻量琶音与柔和铺底和弦（三角波 / 正弦低通），高音区轻微左右声像铺开。
- 编曲与音符表作为纯数据放在 `js/music.js` 顶部，便于后续试听后调整。

### 4.2 Web Audio 引擎

- 首次需要时创建 `AudioContext`（`webkitAudioContext` 兜底），失败或不可用时静默隐藏按钮。
- 音色图：每音符 3 个正弦分音（基音 + 高次泛音，高次衰减更快）+ 短 attack + 指数衰减，模拟八音盒金属梳齿；经低通柔化后进入干声与短混响（`ConvolverNode` 程序生成约 1.4s 衰减脉冲；不可用时退回反馈延迟）。
- 总线：音符 / 铺底分轨 → 混响干湿混合 → 主 `GainNode`（淡入淡出、iOS 也有效）→ `DynamicsCompressor` 轻限幅 → 输出；整体音量偏低（背景音乐级）。
- 调度：`setInterval` 50ms 预读 + 0.25s lookahead，用 `AudioContext.currentTime` 精确排程；循环跨越首尾时音符自然延音叠加，无需在循环点做淡出。
- 生命周期：`visibilitychange` 隐藏时清除调度并 `suspend()`，回前台且偏好为开时 `resume()` 并重置排程游标；`resume()` 被拒则退回等待下一次手势。

### 4.3 自动播放与手势策略（移动端优先）

- 启动时读取偏好（`localStorage` 键 `footprints.bgm`，值 `on` / `off`，默认 `on`），若为 `on` 先尝试 `resume()`（桌面或已有互动记录的环境可能直接成功）。
- 被浏览器拦截（`state !== "running"`）时：在 `document` 捕获阶段一次性监听 `pointerdown` / `touchend` / `click` / `keydown`；首次手势调用 `resume()`，成功即开始播放并移除监听；若仍失败则保留监听等待下一次（覆盖旧版 iOS 的兼容差异）。
- 用户点击 `#bgmToggle` 时由按钮自身处理，全局手势监听跳过该按钮，避免「先解锁起播、又立刻被同一次点击关掉」的竞态。
- 状态机：`off`（偏好关） / `pending`（偏好开但被拦截，等待手势） / `playing`（正在播放）。`pending` 时点按钮视为「立即起播」而保持开启；`playing` 时点按钮淡出并暂停（偏好写 `off`）；`off` 时点按钮立即恢复并淡入（偏好写 `on`）。
- 登录 / 退出不重启音乐，保持全站连续；关闭页面无需额外处理。

### 4.4 开关与移动端 UI

- 新增一个全局按钮 `#bgmToggle`（放在 `#appShell` 外层，登录页与登录后都可见），46×46px 圆形纸卡风格，内联 SVG 音符 / 静音斜线图标（沿用 sprite 描边风格，不用 emoji）。
- 位置：登录页固定在右上角（`body:has(#loginView:not(.hidden))` 调整），应用内固定在左下角（`left: calc(18px + env(safe-area-inset-left))`、`bottom: calc(92px + env(safe-area-inset-bottom))`），与右下上传 FAB 左右对称，不遮挡 Dock；`z-index: 31` 位于浮层 / 观片器下方。
- 无障碍：`aria-label` 在「关闭背景音乐 / 开启背景音乐」间切换，`aria-pressed` 反映当前是否正在出声（`pending` 待解锁时显示静音图标，点击即起播）；播放中图标轻摆（`data-playing="true"` 时启用），`prefers-reduced-motion: reduce` 关闭摆动与过渡但不禁用音频。
- 触控目标 ≥ 44px；hover 仅在 `@media (hover: hover)` 生效；背景不依赖实时 `backdrop-filter`，控制在移动端开销。
- 不支持 Web Audio 的设备隐藏按钮，不报错。

### 4.5 模块边界与接口

- 新增 `window.FootprintsMusic`（IIFE，ES5 风格，无 ES Modules），导出 `init()` / `toggle()` / `setEnabled(bool)` / `state()`（返回 `{ enabled, playing, unlocked }` 便于测试）/ `destroy()`。
- `js/app.js` 的 `boot()` 最前面调用 `FootprintsMusic.init()`；音乐独立于登录态、Demo 数据与云端接口。
- 纯函数（偏好解析、音序展开、时间换算）可在 Node 中 `require` 测试。

### 4.6 文件改动

- 新增 `js/music.js`、`tests/music.test.cjs`
- `index.html`：新增音符 SVG symbol、`#bgmToggle` 按钮、`js/music.js` 脚本（在 `app.js` 之前），并递增本地资源 `?v=` 版本号
- `css/shell.css`：`.bgm-toggle` 样式、位置、播放态微动效、reduced-motion 与 hover 守卫
- `js/app.js`：`boot()` 初始化音乐
- `README.md`：补充背景音乐功能说明与测试计数

## 5. 验收

- `node --test` 全部通过；新增 `tests/music.test.cjs`（VM 假 `AudioContext` / 假 DOM / 假 localStorage）覆盖：
  - 偏好默认开启、读写与异常兜底；
  - 被拦截时注册手势监听、首次手势解锁起播、跳过开关按钮避免竞态；
  - 开关三态切换（pending → playing → off → on）、淡入淡出与持久化；
  - `visibilitychange` 隐藏暂停 / 恢复规则；
  - 循环排程推进与音符数据合法性（不越界、时长为正）；
  - 无 `AudioContext` 时隐藏按钮不抛错。
- 移动端 390×844 无头 Chrome（Demo 模式）人工验收：按钮 46×46、登录页右上 / 应用左下位置、安全区、播放态/静音态图标与 `aria` 状态正常、无控制台错误；桌面 1280×800 回归正常。
- 降级：`prefers-reduced-motion: reduce` 时图标不摆动、音乐仍可播放；静音后刷新不再自动响。

## 6. 备注

- iOS 静音拨片开启时 Web Audio 按系统策略不出声，属平台行为；用户调高媒体音量或关闭静音即可听到。
- 后续可在不改播放器的前提下替换曲目或接入授权录音（见 4.1 / 3）。
