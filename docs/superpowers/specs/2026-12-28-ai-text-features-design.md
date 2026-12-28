# footprints AI 文本功能设计：「日记润色 + 生成睡前故事」

- 日期：2026-12-28
- 分支：`app`
- 状态：待确认（用户已选定交互方案：润色「预览后采用」+ 睡前故事「独立浮层、存为日记进编辑器」；默认模型 `deepseek-v4.1-flash`）
- 相关文件：`js/ai.js`（新增）、`js/api.js`、`js/demo.js`、`js/ui.js`、`js/views.js`、`js/app.js`、`index.html`、`css/shell.css`、`css/views.css`、`css/home.css`、`tests/`、`README.md`

## 1. 意图与原因

家长在「记一笔」里写日记时，草稿往往零碎平淡；首页/日记页的「睡前故事」也缺少一个把最近成长记录讲给宝宝听的方式。本次加入两个纯文本 AI 功能：

1. **日记润色**：编辑器内容框旁「AI 润色」，流式生成更流畅温暖的改写，满意「采用」才替换正文，不满意「放弃」，原稿在采用前不受影响。
2. **生成睡前故事**：日记页与首页「睡前故事」章节各加一个入口，弹层里根据宝宝小名、月龄和最近几条日记/里程碑流式生成一则约 300 字的故事，可「重新生成」；「存为日记」把标题与正文预填进现有「记一笔」编辑器确认后保存。

可行性已实测：项目已在加载的 `@tencent-ai/workbuddy-cloud-sdk` 自带 LLM 模块（`client.llm.chat.completions.create`，用现有 publishableKey 鉴权、SSE 流式返回，仅支持 `stream: true`），同一云服务 endpoint 下模型列表含 `deepseek-v4.1-flash`（约 0.11 倍率）与免费模型等，付费调用扣应用所属 WorkBuddy 账号积分（用户已确认 key 公开、费用可接受）。

## 2. 目标 / 非目标

### 目标

- 两个功能共用同一个 AI 调用模块 `js/ai.js`：prompt 构造、流式增量提取、故事标题解析、错误兜底都在纯函数里，Node 可测。
- 默认模型固定为 `deepseek-v4.1-flash`（常量，无模型选择 UI）；鉴权复用 `api.js` 里现有 cloud client 与 publishableKey，不新增密钥配置、不改数据表/RPC。
- 流式输出只展示 `delta.content`，忽略 `reasoning_content`（该模型为推理模型）。
- `?demo=1` 演示模式不发任何云端请求，改由本地假流式文本驱动两个功能，便于预览界面。
- 遵守现有降级与安全约定：AI 输出一律用 `textContent` / `textarea.value` 写入，不用 `innerHTML`；不改动 editor 保存链路；关闭浮层/切换/重新生成时中止进行中的请求，迟到响应不得写入已关闭或已重置的界面。

### 非目标

- 不做 AI 看图 / 识照片、不做对话式多轮聊天、不做历史记录或模型选择设置。
- 不新增服务端代理；不把 publishableKey 改为私有。
- 不自动保存生成的故事（必须经编辑器确认保存）；不编辑已保存的旧记录。
- 不改动现有观片器、上传、时间轴、相册等功能。

### 反目标（失败条件）

- 演示模式出现任何 LLM 网络请求。
- 润色流式过程中改动了 textarea 原文，或采用前丢失原稿；生成失败时清空用户已写内容。
- 关闭弹层 / 快速连点后，旧请求的 delta 仍写入面板或故事文本（请求令牌失效）。
- 使用 `innerHTML` 渲染 AI 返回文本。
- SDK 缺少 `llm` 模块或网络失败时导致页面脚本报错/启动失败，而不是仅在操作处提示。

## 3. 设计决定

### 3.1 调用通路与模型

- 模型常量 `AI_MODEL = "deepseek-v4.1-flash"`，定义在 `js/ai.js`。
- 调用经 `api.streamChat(messages, { model, signal, kind })` 薄封装：
  - 真实模式：`client.llm.chat.completions.create({ model, messages, stream: true, signal })`，逐块 `yield` SDK 原始 chunk（async iterable，用 `for await` 透传）。`kind`（`"polish" | "story"`）只给 demo 用，不传给 SDK。缺少 `client.llm` 时抛出中文错误「云端组件未能加载，请检查网络后刷新页面。」。
  - 演示模式：`yield* transport.streamChat(messages, opts)` 走本地假流式（见 3.4），不创建真实 client（与现有 demo 分支一致，`api.js` 的 `client` 为 null）。
- 浏览器需 `AbortController` + `async generator`（SDK 自身即用 async generator，现网基线已满足）；信号传给 SDK 以中止 fetch。

### 3.2 `js/ai.js`（`window.FootprintsAi`，UMD 风格同其他模块）

纯函数（全部导出，Node 可 require）：

- `AI_MODEL = "deepseek-v4.1-flash"`
- `DEFAULT_STORY_TITLE = "今晚的睡前故事"`
- `extractDelta(chunk) -> string`：取 `chunk.choices[0].delta.content`；`content` 不是字符串或结构缺失返回 `""`；**忽略** `reasoning_content`。
- `polishMessages(text, { babyName }?) -> messages[]`：
  - system：温柔耐心的儿童成长绘本编辑，把家长草稿润色得通顺、温暖、有画面感；保留全部事实、人名、时间与细节，不编造新事件；保持原文人称与语气；长度接近原文（最多略长）；不要标题、不要解释、不要加引号，只输出润色后的正文。有 `babyName` 时在 system 末尾补充「宝宝小名：X」以保持称呼一致。
  - user：原文（由调用方 trim 后传入）。
- `buildStoryMaterial(records, profile, today, lib) -> { babyName, ageText, items }`：
  - `babyName`：`profile.baby_name` trim 后非空用之，否则 `"宝宝"`。
  - `ageText`：有 `profile.birth_date` 且 `lib.monthAge` 可用时取 `lib.monthAge(birth_date, today)`，否则 `""`。
  - `items`：取 `kind === "diary" || kind === "milestone"` 且 trim 后 title 或 excerpt 至少一项非空的记录，按 `happened_on` 字符串倒序（同日期保持原顺序），最多 5 条；每条 `{ date, title, excerpt }`：`title` 为标题 trim，`excerpt` 取 `content` 空白折叠成单空格后截断至 160 字（超出加 `…`），`content` 为空时 `excerpt` 为 `""`。
- `storyMessages(material, { previousTitle }?) -> messages[]`：
  - system：给宝宝讲睡前故事的童话作家；为小名 `babyName` 的宝宝写一则约 300–500 字的原创睡前故事，温柔、有画面感、有安全感，避免惊吓、说教与复杂长句；可自然融入成长记录里的小事（不逐条罗列、不出现真实日期）；有 `ageText` 时说明月龄以贴合理解力；**第一行只写故事标题（不超过 12 个字，不加书名号/序号/引号），空一行后写正文**；只输出故事本身。`previousTitle` 非空时追加「上一个故事标题是《XXX》，请换一个全新的场景与情节，不要重复」。
  - user：`宝宝小名：X`、可选 `月龄：…`、`最近的成长记录：` + 每条 `- date 标题：摘录`（title 为空时省略「标题：」，excerpt 为空时只写 title，两者都非空才带中文冒号连接）；`items` 为空时改为「最近还没有记录，请围绕宝宝的小名写一个温柔的原创睡前故事。」。
- `parseStory(raw) -> { title, body }`：
  - 统一换行 `\r\n -> \n`，去首尾空白后按第一个换行拆成首行与其余。
  - 首行经清洗（去前导 `#` 与空白、去包裹的 `《》`/`“”`/`""`）后非空、长度 ≤ 24、且其余部分非空时：`title` = 清洗后首行，`body` = 其余部分 trim。
  - 否则（还没有换行 / 首行过长 / 首行清洗后为空）：`title = ""`，`body` = 全文 trim。流式过程中首行未换行前正文区先显示原文，出现换行后标题自动分离。
- `create({ api, lib }?) -> { model, streamPolish, streamStory }`：
  - `lib` 缺省取 `root.FootprintsLib`。
  - 内部 `consume(messages, { kind, signal, onDelta })`：调用 `api.streamChat(messages, { model: AI_MODEL, kind, signal })`，用 `Symbol.asyncIterator` + `next()` 循环；`signal.aborted` 时立即停止并返回 `{ text, aborted: true }`；否则 `extractDelta` 累加非空增量，每次增量调 `onDelta(delta, fullText)`（调用异常吞掉不影响流）；结束返回 `{ text, aborted: false }`。
  - `streamPolish(text, { babyName, signal, onDelta }?) -> Promise<{ text, aborted }>`：`polishMessages` → `consume`（kind `"polish"`）；完整结束但结果为空字符串时抛 `Error("AI 暂时没有回应，请稍后再试。")`。
  - `streamStory({ records, profile, today, previousTitle }, { signal, onDelta }?) -> Promise<{ raw, title, body, aborted }>`：`buildStoryMaterial` → `storyMessages` → `consume`（kind `"story"`，`onDelta(delta, raw)`）；完整结束后 `parseStory(raw)`，`title = parsed.title || DEFAULT_STORY_TITLE`，`body = parsed.body`；结果为空同样抛上面的错误。

### 3.3 `js/api.js`

- 新增并导出 `streamChat(messages, options)`（async generator）：
  - `isDemo` → `yield* transport.streamChat(messages, options || {})`。
  - 真实模式 → 校验 `client.llm.chat.completions.create` 存在，`for await` 透传其返回的 chunk 流；把 `options.model / messages / stream: true / options.signal` 传入，不透传 `kind`。
- 其余 RPC 与导出保持不变。

### 3.4 `js/demo.js` 假流式

`create()` 返回的 transport 增加 `async function* streamChat(messages, options)`：

- `options.kind === "story"`：从 user 消息里解析 `宝宝小名：X`（缺省「宝宝」），并从 system 内容解析上一个标题 `上一个故事标题是《X》`；内置 2–3 则不同标题与场景的固定演示故事（首行短标题 + 空行 + 两三段约 200 字正文，如「月亮船上的小脚印」「云朵邮差的小铃铛」），按上一标题轮换到下一则（无上一标题用第一则），保证「重新生成」得到不同故事。
- 其他（`"polish"`）：取最后一条 user 内容，生成演示润色文本：去掉末尾标点后追加一句温柔的收束句；输入为空时用固定演示句。
- 先 yield 一个只有 `reasoning_content` 的 chunk（验证前端忽略思考内容），再把正文按约 8 字切片逐块 yield `{ choices: [{ delta: { content: piece } }] }`；每块间隔约 20ms（`options.delayMs` 可覆盖，测试传 0），期间检查 `options.signal.aborted` 立即返回；最后 yield 一个 `finish_reason: "stop"` 的收尾 chunk。
- 不读写网络、不依赖真实模型。

### 3.5 日记润色交互（`index.html` 编辑器 + `js/app.js` + `css/shell.css`）

编辑器「内容」字段内、textarea 下方新增：

```html
<div class="ai-polish-row">
  <button type="button" class="btn ghost ai-polish-btn" id="entryPolish" data-action="ai-polish">AI 润色</button>
</div>
<div id="polishPanel" class="ai-result hidden">
  <p class="ai-result-label">AI 润色结果</p>
  <p id="polishText" class="ai-result-text"></p>
  <div class="ai-result-actions">
    <button type="button" class="btn ghost" id="polishReject" data-action="polish-reject">放弃</button>
    <button type="button" class="btn primary" id="polishAccept" data-action="polish-accept" disabled>采用</button>
  </div>
</div>
```

状态机（`app.js` 模块内 `polish = { controller, requestId, text, done, streaming }`）：

- 点击 `ai-polish`：若正在流式直接忽略；读 `#entryContent` trim 后为空 → `#editorNotice` 提示「先写几句，再让 AI 润色。」并聚焦内容框；否则 `requestId++`、新建 `AbortController`、清空 `#polishText` 并显示面板、禁用「采用」、按钮置为禁用且文案「润色中…」并清空旧错误提示。
- 流式：`ai.streamPolish(content, { babyName, signal, onDelta })`，仅当前 `requestId` 的回调用 `#polishText.textContent = fullText` 更新；**不改动 `#entryContent`**。
- 完成：`polish.done = true`，启用「采用」，按钮恢复「AI 润色」可点；`polish.text` 为 trim 后的结果。
- 失败（非主动中止）：收起面板、清空部分结果、恢复按钮，在 `#editorNotice` 显示 `api.friendlyError(error, "AI 暂时没有回应，请稍后再试。")`；内容框原文不动。
- `polish-accept`（仅 `done && !streaming` 可点）：`#entryContent.value = polish.text`，隐藏面板并复位状态，聚焦内容框。
- `polish-reject`：中止进行中请求（若有）、`requestId++`、隐藏面板、恢复按钮与状态。
- 复位时机：`openEditor` 重置表单时、以及编辑器任意关闭路径（保存/取消/Esc/遮罩/关闭按钮）经浮层关闭回调（见 3.7）中止并复位、隐藏面板。保存时若正在润色：按当前 textarea 原内容保存，关闭回调负责中止。

### 3.6 睡前故事交互（`index.html` 浮层 + `js/views.js` + `js/app.js` + CSS）

入口（`views.js`）：

- 新增 `storyCta()` 辅助：`button.btn.ghost`，文案「今晚讲故事」，`type="button"`，`data-action="ai-story"`。
- 首页「睡前故事」章：有日记时 `.diary-actions` 内并排 `diaryCta()` + `storyCta()`；空态 `emptyState(..., [diaryCta(), storyCta()])`。
- 日记页：头部右侧改为 `.view-head-actions` 包裹 `diaryCta()` + `storyCta()`；空态同样传数组。CSS 让 `.view-head-actions` 横排换行、与既有 `.view-head > .btn.primary` 同样式（保留旧选择器并扩展并列选择器，含移动端规则）。

浮层（`index.html`，放在编辑器浮层之后；结构沿用现有浮层约定）：

```html
<div id="storyBackdrop" class="overlay" data-overlay aria-hidden="true">
  <div class="overlay-card paper-card ai-story-card" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="storyHeading">
    <header class="overlay-head">
      <h2 id="storyHeading" class="overlay-title">今晚的睡前故事</h2>
      <p class="ai-story-sub">根据宝宝的小名和最近的成长记录，现编一则今晚的故事</p>
    </header>
    <div class="ai-story-body">
      <h3 id="storyTitleText" class="ai-story-title hidden"></h3>
      <p id="storyText" class="ai-story-text"></p>
    </div>
    <div id="storyNotice" class="notice hidden" role="status" aria-live="polite"></div>
    <div class="overlay-actions">
      <button type="button" class="btn ghost" id="storyRegenerate" data-action="story-regenerate">重新生成</button>
      <button type="button" class="btn ghost" id="storyClose" data-overlay-close>关闭</button>
      <button type="button" class="btn primary" id="storySave" data-action="story-save" disabled>存为日记</button>
    </div>
    <button type="button" class="overlay-close" data-overlay-close aria-label="关闭">
      <svg viewBox="0 0 24 24" aria-hidden="true"><use href="#ico-close"></use></svg>
    </button>
  </div>
</div>
```

状态机（`app.js` 模块内 `story = { controller, requestId, raw, title, body, done, streaming, previousTitle, opener }`）：

- 点击 `ai-story`：记录 `opener` 为触发按钮，清空 `previousTitle` 与草稿，`UI.openOverlay("storyBackdrop", opener)`，启动 `startStory()`。
- `startStory()`：中止旧请求（若有）、`requestId++`、清空标题/正文/提示、禁用「重新生成」与「存为日记」、卡片加 `.is-streaming`；调用 `ai.streamStory({ records: state.records, profile: state.profile, today: todayLocal(), previousTitle }, { signal, onDelta })`。
  - `onDelta(delta, raw)`：仅当前 `requestId` 生效；`story.raw = raw`；`parseStory(raw)` 后把 `title` 写入 `#storyTitleText`（为空则加 `.hidden`），`body` 写入 `#storyText.textContent`；正文区滚动到底部跟随。
  - 完成：保存 `title/body`、`done = true`、`previousTitle = title`、`streaming = false`，移除 `.is-streaming`，启用两个按钮（「重新生成」恢复可点，「存为日记」启用）。
  - 失败（非主动中止）：`streaming = false`，移除 `.is-streaming`，启用「重新生成」，保持「存为日记」禁用，在 `#storyNotice` 显示 `api.friendlyError(error, "AI 暂时没有回应，请稍后再试。")`，已到达的部分文本保留展示。
- `story-regenerate`：流式中直接忽略（按钮本已禁用）；若上一次完整生成过故事，则沿用那次标题作为 `previousTitle`（失败残留的部分标题不算），重置后重新 `startStory()`。
- `story-save`（仅 `done && !streaming` 可点）：先取出 `{ title, body }`；`UI.closeOverlay("storyBackdrop")`（关闭回调复位故事状态并把焦点还给入口按钮），随即 `openEditor("diary", opener)` 打开现有编辑器，再填入 `#entryTitle.value = title`、`#entryContent.value = body`（日期为今天、类型为日记由 `openEditor` 负责），清空 `#editorNotice`；之后走现有 `submitEditor` 保存。
- 点击关闭按钮 / 关闭图标 / 遮罩 / Esc：由浮层栈关闭，关闭回调中止请求并复位状态。
- 渲染全部用 `textContent`；`#storyText` 不加 `aria-live`（避免逐字朗读），错误/状态走 `#storyNotice`（`role="status" aria-live="polite"`）；浮层 `aria-labelledby="storyHeading"`，焦点圈闭/Esc/焦点归还复用 `ui.js`。

### 3.7 `js/ui.js` 浮层关闭回调

- 新增 `onOverlayClose(id, handler)` 注册（`id` 字符串、`handler` 函数），同一 `id` 可注册多个，重复注册同一函数去重；仅回调、不改变现有显隐与焦点逻辑。
- `closeOverlay` 在完成 `.open`/`aria-hidden` 状态变更并调用 `onLightboxClosed` 之后，对 `entry.el.id` 的注册回调逐个 `try/catch` 调用（参数为浮层元素）。
- 导出 `FootprintsUI.onOverlayClose`。`app.js` 在 `bindEvents` 中注册 `editorBackdrop` 与 `storyBackdrop` 的关闭复位逻辑。程序化关闭（`story-save` 先关故事浮层、保存成功关编辑器）同样触发，回调为幂等复位。

### 3.8 样式与降级

- `css/shell.css`：
  - `.ai-polish-row` 右对齐、小间距；`.ai-polish-btn` 小号幽灵胶囊（`min-height: 36px`，字号 13px），禁用态降低不透明度。
  - `.ai-result` 奶油纸面子卡（`var(--cream)` 底、虚线描边、圆角），`.ai-result-label` 小标签，`.ai-result-text` `white-space: pre-wrap`、`overflow-wrap: anywhere`、`max-height: 180px; overflow-y: auto`，`.ai-result-actions` 右对齐换行、按钮小一号。
  - `.ai-story-card` 宽约 `min(620px, 100%)`；`.ai-story-sub` 柔和说明；`.ai-story-body` `max-height: 46vh; overflow-y: auto`；`.ai-story-title` 文楷标题（`var(--font-display)`、22px）；`.ai-story-text` `white-space: pre-wrap`、行高 1.9、`min-height: 6em`、`overflow-wrap: anywhere`。
  - 流式光标：`.ai-story-card.is-streaming .ai-story-text::after` 细竖线闪烁（`steps(1)` 动画）；在 `@media (prefers-reduced-motion: reduce)` 中关闭该动画（沿用现有收口块或本文件已有的减少动效规则）。
  - 窄屏（≤720px）沿用现有 `.overlay-actions` 移动端规则（按钮等宽或换行），三个按钮可换行排列。
- `css/views.css`：`.view-head-actions { display:flex; flex-wrap:wrap; align-items:center; gap:10px; }`，并让其中的主按钮继承现有 `.view-head > .btn.primary` 视觉（含 hover/active 与移动端规则）；幽灵按钮高度与主按钮协调。
- `css/home.css`：`.diary-actions .btn.ghost` 在并排时与主按钮视觉协调（高度接近、圆角胶囊）。

### 3.9 加载顺序与版本

- `index.html` 在 `js/api.js` 之后、`js/app.js` 之前加入 `<script src="js/ai.js?v=20261228b"></script>`（与现有本地脚本同一套 `?v=` 规则；发布前按 README 流程统一递增版本号）。
- `js/app.js` 以 `window.FootprintsAi ? window.FootprintsAi.create({ api: api, lib: L }) : null` 创建实例；`ai` 缺失时：点「AI 润色」只在 `#editorNotice` 提示「AI 功能未能加载，请刷新页面重试。」；点「今晚讲故事」不打开浮层，改用 `UI.toast("AI 功能未能加载，请刷新页面重试。", "error")` 提示；不影响其余功能与启动。
- `README.md` 更新：功能说明、技术栈（SDK LLM / 默认模型 `deepseek-v4.1-flash`）、目录（`js/ai.js` 与测试数）、演示模式说明。

## 4. 验收

- `node --test` 全绿，新增覆盖：
  - `tests/ai.test.cjs`：`AI_MODEL`、`extractDelta`（忽略 `reasoning_content`、容错）、`polishMessages`、`buildStoryMaterial`（排序/条数上限/摘要截断/默认宝宝名/月龄）、`storyMessages`（含空记录与 `previousTitle`）、`parseStory`（标题+正文、书名号清洗、首行过长回落、CRLF、流式半截）、`create()` 的 `streamPolish` / `streamStory`（假 `api.streamChat` 验证累积、`onDelta`、空结果报错、`aborted` 标记、传入 `model/kind/signal`）。
  - `tests/api.test.cjs`：真实模式 `streamChat` 映射到 `client.llm.chat.completions.create({ model, messages, stream: true, signal })` 并透传 chunk；缺 `llm` 抛中文错误；演示模式走 `transport.streamChat` 且不创建/调用真实 client。
  - 静态契约测试（放 `tests/ai.test.cjs` 或 `tests/assets.test.cjs`）：`index.html` 含 `js/ai.js` 且位于 `api.js` 与 `app.js` 之间、含 `storyBackdrop` 浮层及全部约定 id、编辑器含润色按钮与面板；`views.js` 渲染入口带 `data-action="ai-story"`（首页睡前故事章与日记页头部/空态）；`css/shell.css` 含 `.ai-result` / `.ai-story-card` 及 reduced-motion 关闭光标；`ui.js` 导出 `onOverlayClose` 且 `closeOverlay` 调用回调。
- 浏览器验收（`?demo=1`，无云端请求）：
  - 编辑器：写内容 →「AI 润色」→ 面板流式出现（无思考内容）→「采用」替换正文 /「放弃」收起且原文不变；空内容点击给出提示；流式中关闭编辑器或保存不报错、无迟到文本写回；再次打开面板已复位。
  - 首页「睡前故事」章与日记页「今晚讲故事」→ 弹层流式出现标题与正文 →「重新生成」换故事 →「存为日记」打开编辑器且标题/正文/今天日期/类型「成长日记」已预填 → 保存后出现在日记列表；流式中关闭/Esc/遮罩中止请求，没有残留更新；`?demo=1&empty=1` 仍可生成（宝宝名「宝宝」）并保存。
  - 真实模式（本地登录）用 `deepseek-v4.1-flash` 实际跑通一次润色与一次故事生成；断网或请求失败时保留原稿/部分文本并显示中文错误，可重试。
  - 键盘可达：入口按钮、浮层内按钮、Tab 焦点圈闭、Esc 关闭、关闭后焦点回到触发按钮；窄屏布局不溢出；`prefers-reduced-motion: reduce` 下无光标闪烁动画。
  - 回归：既有编辑器保存、上传、观片器、演示模式与 `?demo=1&empty=1` 空态正常；既有 147 项测试保持通过。
