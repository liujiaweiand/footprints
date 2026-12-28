# AI 文本功能（日记润色 + 生成睡前故事）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为宝宝成长网站加入两个共用同一 AI 调用模块的纯文本功能：编辑器里的「日记润色」（预览后采用/放弃）和「今晚讲故事」（依据宝宝小名、月龄与最近记录流式生成睡前故事，可存为日记）。

**Architecture:** 新增 `js/ai.js`（UMD，`window.FootprintsAi`）承载模型常量、prompt 构造、流式增量提取与故事标题解析；`js/api.js` 加 `streamChat` 薄封装复用现有 WorkBuddy cloud client 的 `llm.chat.completions`（`?demo=1` 走 `js/demo.js` 本地假流式）；`js/ui.js` 加浮层关闭回调；`js/app.js` 负责编辑器润色面板与独立故事浮层的状态机；`js/views.js` 加「今晚讲故事」入口。

**Tech Stack:** 原生 HTML/CSS/JavaScript（无构建、无框架、无 ES Modules）、WorkBuddy Cloud SDK LLM 流式接口（默认模型 `deepseek-v4.1-flash`）、Node 内置 `node --test` 测试。

**Spec:** `docs/superpowers/specs/2026-12-28-ai-text-features-design.md`

## Global Constraints

- 默认模型固定 `deepseek-v4.1-flash`（`AI_MODEL` 常量，无模型选择 UI）；请求必须 `stream: true`；只展示 `delta.content`，忽略 `reasoning_content`。
- 零 npm 依赖、无构建步骤、无 ES Modules；新模块沿用 UMD 挂 `window.Footprints*`；`js/ai.js` 位于 `js/api.js` 之后、`js/app.js` 之前，脚本后缀沿用现有 `?v=20261228b`（发布前才统一递增版本号，不在本计划内）。
- 所有 AI 返回文本一律用 `textContent` / `textarea.value` 写入，禁止 `innerHTML`；界面不用 emoji。
- 演示模式（`?demo=1`、`?demo=1&empty=1`）不发任何云端请求；空数据也能生成故事（宝宝名默认「宝宝」）。
- 不改数据库表、现有 RPC、`cloud-config.js`；不新增密钥配置。
- 测试用 `node --test`（Node ≥ 22），测试不得访问真实网络或真实云服务。
- 固定界面文案：
  - 空内容点润色：「先写几句，再让 AI 润色。」
  - AI 失败兜底：「AI 暂时没有回应，请稍后再试。」
  - AI 模块缺失：「AI 功能未能加载，请刷新页面重试。」
  - 云组件缺失：「云端组件未能加载，请检查网络后刷新页面。」
  - 故事默认标题 / 浮层标题：「今晚的睡前故事」；入口按钮：「今晚讲故事」；浮层说明：「根据宝宝的小名和最近的成长记录，现编一则今晚的故事」。
- 浏览器基线需支持 `AbortController` 与 `async generator` / `for await`（SDK 自身已依赖）。

## Review Focus

- 模型输出或历史记录里出现 HTML/脚本片段（如 `<script>`、`<img onerror=...>`）：必须原样当纯文本展示与保存，不解析、不执行、不破坏 DOM。测试：Task 1 `parseStory` 原样保留标签文本；Task 5 断言 `js/*.js` 不含 `innerHTML`，Task 5/6 静态断言 AI 文本写入用 `textContent` / `.value`。
- 润色流式或结果预览期间用户继续修改正文后再点「采用」：不能覆盖新输入。行为：`#entryContent` 触发 `input` 即中止并收起润色面板；Task 5 静态契约测试钉住。
- 流式进行中关闭浮层、保存或重新生成后旧请求的迟到 chunk：不得写入界面或当成新结果。测试：Task 4 验证 `closeOverlay` 必调关闭回调（含异常隔离与重复注册去重）；Task 5/6 静态断言 `onOverlayClose` 注册与 `requestId` 守卫。
- 记录素材字段异常或极端量（`content` 非字符串、`happened_on` 缺失、title/excerpt 全空、超过 5 条、超长且含换行）：`buildStoryMaterial` / `storyMessages` 不抛错且过滤、排序、截断正确。测试：Task 1。
- 流只有 `reasoning_content` / 空输出，或 SDK 缺 `llm` / 网络失败 / signal 中止：不把思考内容当正文；空结果与缺模块抛中文错误；`aborted` 不抛错不提示失败。测试：Task 2、Task 3。

---

### Task 1: `js/ai.js` 纯函数（模型常量、增量提取、prompt 构造、故事解析）

**Files:**
- Create: `js/ai.js`
- Test: `tests/ai.test.cjs`

**Interfaces:**
- Consumes: 无（`buildStoryMaterial` 由调用方传入 `lib` 参数）。
- Produces（UMD 导出对象 = `window.FootprintsAi`）：
  - `AI_MODEL = "deepseek-v4.1-flash"`
  - `DEFAULT_STORY_TITLE = "今晚的睡前故事"`
  - `extractDelta(chunk) -> string`
  - `polishMessages(text, options?) -> Array<{ role, content }>`（`options.babyName`）
  - `buildStoryMaterial(records, profile, today, lib) -> { babyName, ageText, items: [{ date, title, excerpt }] }`
  - `storyMessages(material, options?) -> Array<{ role, content }>`（`options.previousTitle`）
  - `parseStory(raw) -> { title, body }`

- [ ] **Step 1: Write the failing test**

Create `tests/ai.test.cjs`:

```js
const test = require("node:test");
const assert = require("node:assert/strict");
const ai = require("../js/ai.js");

test("extractDelta reads string content and ignores reasoning_content", () => {
  assert.equal(ai.extractDelta({ choices: [{ delta: { content: "你好" } }] }), "你好");
  assert.equal(ai.extractDelta({ choices: [{ delta: { content: "", reasoning_content: "想一想" } }] }), "");
  assert.equal(ai.extractDelta({ choices: [{ delta: { reasoning_content: "只想不说" } }] }), "");
  assert.equal(ai.extractDelta({ choices: [{ delta: { content: null } }] }), "");
  assert.equal(ai.extractDelta({ choices: [] }), "");
  assert.equal(ai.extractDelta({}), "");
  assert.equal(ai.extractDelta(null), "");
});

test("polishMessages builds system/user messages and appends baby name", () => {
  assert.equal(ai.AI_MODEL, "deepseek-v4.1-flash");
  const base = ai.polishMessages("今天团团会走路了！");
  assert.equal(base.length, 2);
  assert.equal(base[0].role, "system");
  assert.match(base[0].content, /润色/);
  assert.match(base[0].content, /不编造/);
  assert.equal(base[1].role, "user");
  assert.equal(base[1].content, "今天团团会走路了！");
  assert.doesNotMatch(base[0].content, /宝宝小名/);

  const named = ai.polishMessages("草稿", { babyName: "团团" });
  assert.match(named[0].content, /宝宝小名：团团/);
  assert.equal(named[1].content, "草稿");
});

test("buildStoryMaterial sorts, filters, limits, truncates and falls back", () => {
  assert.equal(ai.DEFAULT_STORY_TITLE, "今晚的睡前故事");
  const seen = [];
  const fakeLib = {
    monthAge(birth, date) {
      seen.push([birth, date]);
      return "第 12 个月";
    },
  };
  const longText = "  很长的正文\n\n第二段  " + "字".repeat(200);
  const records = [
    { kind: "photo", title: "照片", content: "不参与", happened_on: "2026-12-27" },
    { kind: "diary", title: "  ", content: "  ", happened_on: "2026-12-26" },
    { kind: "diary", title: "第一篇", content: longText, happened_on: "2026-12-20" },
    { kind: "milestone", title: "迈出第一步", content: "松开了沙发", happened_on: "2026-12-22" },
    { kind: "diary", title: "", content: "只有正文", happened_on: "2026-12-21" },
    { kind: "milestone", title: "只有标题", content: "", happened_on: "2026-12-19" },
    { kind: "diary", title: "更早", content: "更早的正文", happened_on: "2026-12-18" },
    { kind: "diary", title: "最早", content: "最早的正文", happened_on: "2026-12-17" },
  ];
  const material = ai.buildStoryMaterial(
    records,
    { baby_name: " 团团 ", birth_date: "2025-12-01" },
    "2026-12-28",
    fakeLib
  );
  assert.deepEqual(seen, [["2025-12-01", "2026-12-28"]]);
  assert.equal(material.babyName, "团团");
  assert.equal(material.ageText, "第 12 个月");
  assert.deepEqual(material.items.map((i) => i.title), ["迈出第一步", "", "第一篇", "只有标题", "更早"]);
  assert.deepEqual(material.items.map((i) => i.date), ["2026-12-22", "2026-12-21", "2026-12-20", "2026-12-19", "2026-12-18"]);
  assert.equal(material.items[2].excerpt.length, 161);
  assert.ok(material.items[2].excerpt.endsWith("…"));
  assert.ok(!material.items[2].excerpt.includes("\n"));
  assert.equal(material.items[1].excerpt, "只有正文");
  assert.equal(material.items[3].excerpt, "");

  const fallback = ai.buildStoryMaterial([], null, "2026-12-28", fakeLib);
  assert.deepEqual(fallback, { babyName: "宝宝", ageText: "", items: [] });
  const noLib = ai.buildStoryMaterial([], { baby_name: "x", birth_date: "2025-12-01" }, "2026-12-28", null);
  assert.equal(noLib.ageText, "");
});

test("storyMessages includes material, formatting and variation hint", () => {
  const material = {
    babyName: "团团",
    ageText: "第 12 个月",
    items: [
      { date: "2026-12-20", title: "小帽子", excerpt: "戴上红色小帽" },
      { date: "2026-12-19", title: "只有标题", excerpt: "" },
      { date: "2026-12-18", title: "", excerpt: "只有摘录" },
    ],
  };
  const msgs = ai.storyMessages(material);
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, "system");
  assert.match(msgs[0].content, /睡前故事/);
  assert.match(msgs[0].content, /12 个字/);
  assert.match(msgs[1].content, /宝宝小名：团团/);
  assert.match(msgs[1].content, /月龄：第 12 个月/);
  assert.match(msgs[1].content, /- 2026-12-20 小帽子：戴上红色小帽/);
  assert.match(msgs[1].content, /- 2026-12-19 只有标题\n/);
  assert.match(msgs[1].content, /- 2026-12-18 只有摘录$/);

  const varied = ai.storyMessages(material, { previousTitle: "月亮船上的小脚印" });
  assert.match(varied[0].content, /上一个故事标题是《月亮船上的小脚印》/);

  const empty = ai.storyMessages({ babyName: "宝宝", ageText: "", items: [] });
  assert.match(empty[1].content, /最近还没有记录/);
});

test("buildStoryMaterial tolerates non-string fields and null records", () => {
  const odd = ai.buildStoryMaterial(
    [
      { kind: "diary", title: "怪字段", content: { bad: true }, happened_on: "" },
      { kind: "milestone", title: 123, content: ["x"], happened_on: null },
      null,
    ],
    null,
    "2026-12-28",
    null
  );
  assert.deepEqual(odd, {
    babyName: "宝宝",
    ageText: "",
    items: [{ date: "", title: "怪字段", excerpt: "" }],
  });
});

test("parseStory separates a short title line and keeps raw stream partials", () => {
  assert.deepEqual(ai.parseStory("月亮船上的小脚印\n\n从前，有一个小朋友…"), {
    title: "月亮船上的小脚印",
    body: "从前，有一个小朋友…",
  });
  assert.deepEqual(ai.parseStory("《月亮船》\r\n\r\n正文"), { title: "月亮船", body: "正文" });
  assert.deepEqual(ai.parseStory("# 星星糖罐\n正文"), { title: "星星糖罐", body: "正文" });
  assert.deepEqual(ai.parseStory("还没有换行的标题"), { title: "", body: "还没有换行的标题" });
  assert.deepEqual(ai.parseStory("标题\n"), { title: "", body: "标题" });
  const longLine = "这".repeat(25) + "\n正文";
  assert.deepEqual(ai.parseStory(longLine), { title: "", body: longLine });
  assert.deepEqual(ai.parseStory("这".repeat(24) + "\n正文"), { title: "这".repeat(24), body: "正文" });
  assert.deepEqual(ai.parseStory("《》\n正文"), { title: "", body: "《》\n正文" });
  assert.deepEqual(ai.parseStory(""), { title: "", body: "" });
  assert.deepEqual(ai.parseStory(null), { title: "", body: "" });
  assert.deepEqual(ai.parseStory("<b>标题</b>\n<script>alert(1)</script>"), {
    title: "<b>标题</b>",
    body: "<script>alert(1)</script>",
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/ai.test.cjs`
Expected: FAIL — `Cannot find module '../js/ai.js'`

- [ ] **Step 3: Implement `js/ai.js`**

UMD 包装与 `js/api.js` 同构（`module.exports = factory()` / `root.FootprintsAi = factory()`）。内部常量 prompt 原文如下，逐字使用：

```js
var SYSTEM_POLISH = "你是一位温柔、细腻的儿童成长绘本编辑。请把家长写的成长日记草稿润色得通顺、温暖、有画面感：保留全部事实、人名、时间与细节，不编造新的事件；保持原文的人称与语气；篇幅与原文接近，最多略长；不要添加标题、解释或引号，只输出润色后的正文。";
var SYSTEM_STORY = "你是一位给宝宝讲睡前故事的童话作家。请为宝宝写一则约 300–500 字的原创睡前故事：语气温柔、有画面感、有安全感，避免惊吓、说教和复杂长句；可以自然融入下面的成长记录里的小事（不要逐条罗列，也不要出现真实日期）。第一行只写故事标题（不超过 12 个字，不加书名号、序号或引号），空一行后写正文。只输出故事本身。";
```

函数签名与规则：

- `extractDelta(chunk)`：逐层校验 `chunk.choices[0].delta`，仅当 `typeof delta.content === "string"` 返回该字符串，其余一律 `""`；不读取 `reasoning_content`。
- `polishMessages(text, options)`：system = `SYSTEM_POLISH` +（`options.babyName` trim 后非空时追加 `"宝宝小名：" + babyName + "，请保持称呼一致。"`）；user = `String(text == null ? "" : text)`。
- `buildStoryMaterial(records, profile, today, lib)`：
  - `babyName`：`profile.baby_name` trim 后非空用之，否则 `"宝宝"`。
  - `ageText`：`profile.birth_date` 非空且 `lib && typeof lib.monthAge === "function"` 时取 `String(lib.monthAge(profile.birth_date, today) || "")`，否则 `""`。
  - 候选：`kind` 为 `"diary"` 或 `"milestone"` 且记录为非 null 对象；`title` = `typeof r.title === "string" ? r.title.trim() : ""`；`excerpt` = `(typeof r.content === "string" ? r.content : "").replace(/\s+/g, " ").trim()`，长度 > 160 时截为前 160 字 + `"…"`；`title` 与 `excerpt` 都为空则跳过；`date` = `typeof r.happened_on === "string" ? r.happened_on : ""`。
  - 按 `date` 字符串倒序（同日期保持原顺序，可用带原下标的比较），取前 5 条，输出 `{ date, title, excerpt }`。
- `storyMessages(material, options)`：
  - system = `SYSTEM_STORY` +（`material.ageText` 非空时追加 `"宝宝月龄：" + ageText + "，请让故事贴合这个年龄的理解力。"`）+（`options.previousTitle` 非空时追加 `"上一个故事标题是《" + previousTitle + "》，请换一个全新的场景与情节，不要重复。"`）。
  - user 逐行拼接：`"宝宝小名：" + material.babyName`；有 `ageText` 时加 `"月龄：" + ageText`；`items` 非空时加 `"最近的成长记录："`，每条按 `"- " + date`，非空 `title` 追加 `" " + title`，非空 `excerpt` 追加 `(title ? "：" : " ") + excerpt`；`items` 为空时加 `"最近还没有记录，请围绕宝宝的小名写一个温柔的原创睡前故事。"`。
- `parseStory(raw)`：
  - `String(raw == null ? "" : raw).replace(/\r\n?/g, "\n").trim()`；空串返回 `{ title: "", body: "" }`。
  - 按第一个 `\n` 拆分；无换行返回 `{ title: "", body: text }`。
  - 首行依次去前导 `#+\s*`、去掉成对包裹的 `《》` 或 `“”` 或英文双引号，再 trim 得 `title`；`rest` 为其余部分 trim。
  - `title` 非空且 `title.length <= 24` 且 `rest` 非空时返回 `{ title, body: rest }`，否则返回 `{ title: "", body: text }`。
- 导出：`AI_MODEL`、`DEFAULT_STORY_TITLE`、`extractDelta`、`polishMessages`、`buildStoryMaterial`、`storyMessages`、`parseStory`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/ai.test.cjs`
Expected: PASS（6 tests）

- [ ] **Step 5: Commit**

```bash
git add js/ai.js tests/ai.test.cjs
git commit -m "feat: add AI prompt and story parsing helpers"
```

---

### Task 2: `js/ai.js` 流式编排 `create({ api, lib })`

**Files:**
- Modify: `js/ai.js`
- Test: `tests/ai.test.cjs`

**Interfaces:**
- Consumes: Task 1 纯函数；`api.streamChat(messages, { model, kind, signal }) -> AsyncIterable<chunk>`（Task 3 提供，本任务测试用假实现）。
- Produces: `FootprintsAi.create({ api, lib? }) -> { model, streamPolish, streamStory }`
  - `streamPolish(text, { babyName?, signal?, onDelta? }?) -> Promise<{ text: string, aborted: boolean }>`
  - `streamStory({ records, profile, today, previousTitle? }, { signal?, onDelta? }?) -> Promise<{ raw, title, body, aborted }>`
  - `onDelta(delta, accumulatedText)`；`create().model === "deepseek-v4.1-flash"`。

- [ ] **Step 1: Write the failing test**

向 `tests/ai.test.cjs` 追加：

```js
function fakeApi(chunks, behavior) {
  const calls = [];
  return {
    calls,
    streamChat(messages, options) {
      calls.push({ messages, options });
      return (async function* () {
        for (const chunk of chunks) {
          if (behavior && behavior.onChunk) behavior.onChunk(chunk);
          yield chunk;
        }
      })();
    },
  };
}
const textChunk = (content) => ({ choices: [{ delta: { content } }] });
const reasoningChunk = { choices: [{ delta: { content: "", reasoning_content: "内心独白" } }] };

test("create.streamPolish accumulates content deltas and passes model/kind/signal", async () => {
  const api = fakeApi([reasoningChunk, textChunk("今天"), textChunk("团团")]);
  const aiStream = ai.create({ api });
  const deltas = [];
  const signal = { aborted: false };
  const result = await aiStream.streamPolish("草稿", {
    babyName: "团团",
    signal,
    onDelta: (delta, full) => deltas.push([delta, full]),
  });
  assert.equal(aiStream.model, "deepseek-v4.1-flash");
  assert.deepEqual(result, { text: "今天团团", aborted: false });
  assert.deepEqual(deltas, [["今天", "今天"], ["团团", "今天团团"]]);
  assert.equal(api.calls.length, 1);
  assert.equal(api.calls[0].options.model, "deepseek-v4.1-flash");
  assert.equal(api.calls[0].options.kind, "polish");
  assert.equal(api.calls[0].options.signal, signal);
  assert.equal(api.calls[0].messages[1].content, "草稿");
  assert.match(api.calls[0].messages[0].content, /宝宝小名：团团/);
});

test("streamPolish rejects empty output and tolerates onDelta errors", async () => {
  const empty = ai.create({ api: fakeApi([reasoningChunk]) });
  await assert.rejects(() => empty.streamPolish("草稿"), /AI 暂时没有回应，请稍后再试。/);
  const noisy = ai.create({ api: fakeApi([textChunk("  "), textChunk("好")]) });
  const result = await noisy.streamPolish("草稿", { onDelta() { throw new Error("ui boom"); } });
  assert.deepEqual(result, { text: "好", aborted: false });
});

test("streamStory returns parsed title/body and passes material + previousTitle", async () => {
  const api = fakeApi([reasoningChunk, textChunk("月亮船上的小脚印\n\n"), textChunk("从前有颗星")]);
  const aiStream = ai.create({ api, lib: { monthAge: () => "第 35 个月" } });
  const raws = [];
  const result = await aiStream.streamStory(
    {
      records: [{ kind: "diary", title: "小帽子", content: "戴上红帽子", happened_on: "2026-12-20" }],
      profile: { baby_name: "团团", birth_date: "2024-01-01" },
      today: "2026-12-28",
      previousTitle: "云朵邮差",
    },
    { onDelta: (delta, raw) => raws.push(raw) }
  );
  assert.deepEqual(result, {
    raw: "月亮船上的小脚印\n\n从前有颗星",
    title: "月亮船上的小脚印",
    body: "从前有颗星",
    aborted: false,
  });
  assert.deepEqual(raws, ["月亮船上的小脚印\n\n", "月亮船上的小脚印\n\n从前有颗星"]);
  assert.equal(api.calls[0].options.kind, "story");
  assert.match(api.calls[0].messages[0].content, /上一个故事标题是《云朵邮差》/);
  assert.match(api.calls[0].messages[1].content, /宝宝小名：团团/);
  assert.match(api.calls[0].messages[1].content, /- 2026-12-20 小帽子：戴上红帽子/);
  assert.match(api.calls[0].messages[1].content, /月龄：第 35 个月/);
});

test("streamStory falls back to the default title when no title line is present", async () => {
  const api = fakeApi([textChunk("从前有一只小熊，住在云朵里。")]);
  const result = await ai.create({ api }).streamStory({ records: [], profile: null, today: "2026-12-28" });
  assert.equal(result.title, ai.DEFAULT_STORY_TITLE);
  assert.equal(result.body, "从前有一只小熊，住在云朵里。");
  assert.match(api.calls[0].messages[1].content, /最近还没有记录/);
});

test("stream helpers honor pre-aborted and mid-stream abort without throwing", async () => {
  const api = fakeApi([textChunk("不该出现")]);
  const pre = await ai.create({ api }).streamPolish("草稿", { signal: { aborted: true } });
  assert.deepEqual(pre, { text: "", aborted: true });
  assert.equal(api.calls.length, 0);

  const controller = { aborted: false };
  let seen = 0;
  const midApi = fakeApi([textChunk("第一段"), textChunk("第二段")], {
    onChunk: () => { seen += 1; if (seen === 2) controller.aborted = true; },
  });
  const mid = await ai.create({ api: midApi }).streamPolish("草稿", { signal: controller });
  assert.equal(mid.aborted, true);
  assert.equal(mid.text, "第一段");

  const abortApi = {
    streamChat() {
      throw Object.assign(new Error("aborted"), { name: "AbortError" });
    },
  };
  const aborted = await ai.create({ api: abortApi }).streamStory({ records: [], profile: null, today: "2026-12-28" });
  assert.equal(aborted.aborted, true);
});

test("stream helpers surface api errors and missing api", async () => {
  const failing = { streamChat: async function* () { throw new Error("network down"); } };
  await assert.rejects(() => ai.create({ api: failing }).streamPolish("草稿"), /network down/);
  const missing = ai.create({ api: null });
  await assert.rejects(() => missing.streamPolish("草稿"), /AI 功能未能加载，请刷新页面重试。/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/ai.test.cjs`
Expected: FAIL — `ai.create is not a function`

- [ ] **Step 3: Implement `create` in `js/ai.js`**

实现要点（签名与前缀不变，导出对象追加 `create`）：

```js
function create(options) {
  var opts = options || {};
  var api = opts.api;
  var lib = opts.lib || (typeof globalThis !== "undefined" ? globalThis.FootprintsLib : null);

  async function consume(messages, streamOpts) {
    var o = streamOpts || {};
    var signal = o.signal || null;
    var onDelta = typeof o.onDelta === "function" ? o.onDelta : null;
    var acc = "";
    if (!api || typeof api.streamChat !== "function") {
      throw new Error("AI 功能未能加载，请刷新页面重试。");
    }
    if (signal && signal.aborted) return { text: acc, aborted: true };
    try {
      var stream = api.streamChat(messages, { model: AI_MODEL, kind: o.kind, signal: signal });
      var iterator = stream[Symbol.asyncIterator]();
      while (true) {
        var step = await iterator.next();
        if (step.done) break;
        if (signal && signal.aborted) return { text: acc, aborted: true };
        var delta = extractDelta(step.value);
        if (delta) {
          acc += delta;
          if (onDelta) { try { onDelta(delta, acc); } catch (ignored) { /* 忽略 UI 回调异常 */ } }
        }
      }
    } catch (error) {
      if ((signal && signal.aborted) || (error && error.name === "AbortError")) {
        return { text: acc, aborted: true };
      }
      throw error;
    }
    if (signal && signal.aborted) return { text: acc, aborted: true };
    return { text: acc, aborted: false };
  }

  async function streamPolish(text, streamOpts) {
    var o = streamOpts || {};
    var result = await consume(polishMessages(text, { babyName: o.babyName }), {
      kind: "polish", signal: o.signal, onDelta: o.onDelta,
    });
    var out = result.text.trim();
    if (result.aborted) return { text: out, aborted: true };
    if (!out) throw new Error("AI 暂时没有回应，请稍后再试。");
    return { text: out, aborted: false };
  }

  async function streamStory(input, streamOpts) {
    var data = input || {};
    var o = streamOpts || {};
    var material = buildStoryMaterial(data.records, data.profile, data.today, lib);
    var result = await consume(storyMessages(material, { previousTitle: data.previousTitle }), {
      kind: "story", signal: o.signal, onDelta: o.onDelta,
    });
    var raw = result.text.trim();
    if (result.aborted) return { raw: raw, title: "", body: raw, aborted: true };
    if (!raw) throw new Error("AI 暂时没有回应，请稍后再试。");
    var parsed = parseStory(raw);
    return { raw: raw, title: parsed.title || DEFAULT_STORY_TITLE, body: parsed.body, aborted: false };
  }

  return { model: AI_MODEL, streamPolish: streamPolish, streamStory: streamStory };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/ai.test.cjs`
Expected: PASS（12 tests）

- [ ] **Step 5: Commit**

```bash
git add js/ai.js tests/ai.test.cjs
git commit -m "feat: add AI streaming polish and story orchestration"
```

---

### Task 3: `api.streamChat` 薄封装与演示模式假流式

**Files:**
- Modify: `js/api.js`、`js/demo.js`
- Test: `tests/api.test.cjs`

**Interfaces:**
- Consumes: SDK `client.llm.chat.completions.create({ model, messages, stream: true, signal }) -> AsyncIterable<chunk>`；`demo.create()` transport 新增 `streamChat(messages, options)`。
- Produces: `api.streamChat(messages, options) -> AsyncIterable<chunk>`；真实模式只传 `model/messages/stream/signal`（不透传 `kind/delayMs`），缺 `llm` 抛「云端组件未能加载，请检查网络后刷新页面。」；演示模式 `yield* transport.streamChat(messages, options)`。

- [ ] **Step 1: Write the failing test**

向 `tests/api.test.cjs` 追加：

```js
test("real mode streamChat forwards model/messages/stream/signal to client.llm", async () => {
  const seen = [];
  const chunks = [
    { choices: [{ delta: { content: "", reasoning_content: "想一想" } }] },
    { choices: [{ delta: { content: "你好" } }] },
    { choices: [{ delta: {}, finish_reason: "stop" }] },
  ];
  const client = {
    database: { rpc: async () => ({ data: null }) },
    llm: {
      chat: {
        completions: {
          create(params) {
            seen.push(params);
            return (async function* () { for (const c of chunks) yield c; })();
          },
        },
      },
    },
  };
  const api = apiMod.create({
    config: { endpoint: "https://e", publishableKey: "k" },
    cloud: { createWorkBuddyCloud: () => client },
    storage: null,
    search: "",
    demo: null,
  });
  const signal = { aborted: false };
  const messages = [{ role: "user", content: "写个故事" }];
  const got = [];
  for await (const chunk of api.streamChat(messages, { model: "deepseek-v4.1-flash", kind: "story", signal })) {
    got.push(chunk);
  }
  assert.deepEqual(got, chunks);
  assert.equal(seen.length, 1);
  assert.deepEqual(Object.keys(seen[0]).sort(), ["messages", "model", "signal", "stream"]);
  assert.equal(seen[0].model, "deepseek-v4.1-flash");
  assert.equal(seen[0].messages, messages);
  assert.equal(seen[0].stream, true);
  assert.equal(seen[0].signal, signal);
});

test("streamChat throws a Chinese error when llm module is missing", async () => {
  const client = { database: { rpc: async () => ({ data: null }) } };
  const api = apiMod.create({
    config: { endpoint: "https://e", publishableKey: "k" },
    cloud: { createWorkBuddyCloud: () => client },
    storage: null,
    search: "",
    demo: null,
  });
  await assert.rejects(async () => {
    for await (const chunk of api.streamChat([{ role: "user", content: "hi" }], { model: "m" })) {
      void chunk;
    }
  }, /云端组件未能加载，请检查网络后刷新页面。/);
});

test("demo streamChat streams local fake text without network and rotates stories", async () => {
  const api = apiMod.create({ config: {}, cloud: null, storage: null, search: "?demo=1", demo: demoMod });
  const textOf = (chunks) => chunks.map((c) => c.choices[0].delta.content || "").join("");
  const run = async (messages, options) => {
    const chunks = [];
    for await (const c of api.streamChat(messages, options)) chunks.push(c);
    return chunks;
  };
  const storyMessages = [
    { role: "system", content: "你是童话作家。第一行标题。" },
    { role: "user", content: "宝宝小名：团团\n最近的成长记录：\n- 2026-12-20 小帽子：红帽子" },
  ];
  const first = await run(storyMessages, { model: "deepseek-v4.1-flash", kind: "story", delayMs: 0 });
  assert.equal(first[0].choices[0].delta.content || "", "");
  assert.ok(first[0].choices[0].delta.reasoning_content);
  assert.equal(first[first.length - 1].choices[0].finish_reason, "stop");
  const firstText = textOf(first);
  assert.match(firstText, /^月亮船上的小脚印\n\n/);
  assert.match(firstText, /团团/);

  const second = await run(
    [
      { role: "system", content: "上一个故事标题是《月亮船上的小脚印》，请换一个全新的场景与情节，不要重复。" },
      storyMessages[1],
    ],
    { kind: "story", delayMs: 0 }
  );
  assert.match(textOf(second), /^云朵邮差的小铃铛\n\n/);

  const polished = await run(
    [{ role: "system", content: "润色" }, { role: "user", content: "今天团团会走路了！" }],
    { kind: "polish", delayMs: 0 }
  );
  assert.match(textOf(polished), /^今天团团会走路了。那一刻，时光好像也放轻了脚步/);

  const aborted = await run(storyMessages, { kind: "story", delayMs: 0, signal: { aborted: true } });
  assert.deepEqual(aborted, []);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/api.test.cjs`
Expected: FAIL — `api.streamChat is not a function` / `transport.streamChat is not a function`

- [ ] **Step 3: Implement `streamChat` in `js/api.js` and `js/demo.js`**

`js/api.js` 的 `create()` 内（`isDemo`、`client`、`transport` 已在闭包中）新增并加入返回对象：

```js
async function* streamChat(messages, options) {
  var opts = options || {};
  if (isDemo) {
    if (!transport || typeof transport.streamChat !== "function") {
      throw new Error("AI 功能未能加载，请刷新页面重试。");
    }
    yield* transport.streamChat(messages, opts);
    return;
  }
  if (!client || !client.llm || !client.llm.chat || !client.llm.chat.completions || typeof client.llm.chat.completions.create !== "function") {
    throw new Error("云端组件未能加载，请检查网络后刷新页面。");
  }
  var stream = client.llm.chat.completions.create({
    model: opts.model,
    messages: messages,
    stream: true,
    signal: opts.signal
  });
  for await (var chunk of stream) yield chunk;
}
```

`js/demo.js` 在模块级（`create` 外）新增演示文本工具并让 `create()` 返回对象增加 `streamChat`：

- 三则演示故事标题固定为 `["月亮船上的小脚印", "云朵邮差的小铃铛", "星星糖罐的夜晚"]`，每则正文 2–3 段、约 120–200 字，用 `{name}` 占位符替换为宝宝名（每则至少出现一次宝宝名）。
- `demoPolish(text)`：trim 后为空返回 `"今天的小事像一颗软软的糖，甜在爸爸妈妈的心里。"`；否则 `trimmed.replace(/[。.!！?？\s]+$/, "") + "。那一刻，时光好像也放轻了脚步，我们把这份小小的美好，轻轻收进了今天的绘本里。"`
- 选故事：从 `messages` 中 role 为 `system` 的 `content` 用 `/上一个故事标题是《([^》]+)》/` 提取 `previousTitle`；在标题数组里找到其下标后取下一则（取模），未找到取第 0 则；若结果标题恰等于 `previousTitle` 再往后取一则。宝宝名从最后一条 `role === "user"` 的 `content` 用 `/宝宝小名：([^\n]+)/` 提取并 trim，缺省 `"宝宝"`。
- `async function* streamChat(messages, options)`：
  - `opts = options || {}`；`delayMs = typeof opts.delayMs === "number" ? opts.delayMs : 20`；`signal = opts.signal`；若 `signal && signal.aborted` 直接 `return`。
  - 先 `yield { choices: [{ delta: { content: "", reasoning_content: "（演示）先在心里想一想……" } }] }`。
  - 文本按 `opts.kind === "story"` 取演示故事（`标题 + "\n\n" + 正文`），否则取 `demoPolish(最后一条 user 内容)`；用 `Array.from(text)` 按每 8 个字符切片，每片：`delayMs > 0` 时等待，`signal && signal.aborted` 则 `return`，随后 `yield { choices: [{ delta: { content: piece } }] }`。
  - 结束时若未中止，`yield { choices: [{ delta: {}, finish_reason: "stop" }] }`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/api.test.cjs tests/ai.test.cjs`
Expected: PASS（含新增 3 项 api 测试）

- [ ] **Step 5: Commit**

```bash
git add js/api.js js/demo.js tests/api.test.cjs
git commit -m "feat: add cloud LLM stream wrapper and local demo stream"
```

---

### Task 4: `js/ui.js` 浮层关闭回调 `onOverlayClose`

**Files:**
- Modify: `js/ui.js`
- Test: `tests/ui-overlay-close.test.cjs`（新建）

**Interfaces:**
- Consumes: `ui.js` 现有 `openOverlay` / `closeOverlay` / `overlayStack`。
- Produces: `FootprintsUI.onOverlayClose(id, handler)`；`closeOverlay` 在 `onLightboxClosed(entry.el)` 之后调用该浮层 id 的已注册回调（参数为浮层元素），`try/catch` 隔离单个回调异常；同一 `id` 可注册多个，同一函数重复注册去重；非法参数（非字符串 id、非函数 handler）静默忽略；返回无。

- [ ] **Step 1: Write the failing test**

创建 `tests/ui-overlay-close.test.cjs`：

```js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function makeNode(id, tag) {
  const el = {
    nodeType: 1, id: id || "", tagName: String(tag || "DIV").toUpperCase(), className: "",
    textContent: "", children: [], parentNode: null, attributes: {}, style: {}, _classes: {},
  };
  el.classList = {
    add(n) { el._classes[n] = true; },
    remove(n) { delete el._classes[n]; },
    contains(n) { return !!el._classes[n]; },
    toggle(n, on) { on = on === undefined ? !el._classes[n] : on; if (on) el._classes[n] = true; else delete el._classes[n]; return !!on; },
  };
  el.setAttribute = (k, v) => { el.attributes[k] = String(v); };
  el.getAttribute = (k) => (Object.prototype.hasOwnProperty.call(el.attributes, k) ? el.attributes[k] : null);
  el.hasAttribute = (k) => Object.prototype.hasOwnProperty.call(el.attributes, k);
  el.removeAttribute = (k) => { delete el.attributes[k]; };
  el.appendChild = (c) => { c.parentNode = el; el.children.push(c); return c; };
  el.removeChild = (c) => { const i = el.children.indexOf(c); if (i >= 0) el.children.splice(i, 1); c.parentNode = null; return c; };
  el.querySelector = () => null;
  el.querySelectorAll = () => [];
  el.closest = () => null;
  el.contains = (n) => n === el;
  el.focus = () => {};
  el.getClientRects = () => [];
  return el;
}

function overlayNode(id) {
  const overlay = makeNode(id, "DIV");
  overlay.setAttribute("data-overlay", "");
  const card = makeNode("", "DIV");
  card.className = "overlay-card";
  overlay.querySelector = (sel) => (sel === ".overlay-card" ? card : null);
  return overlay;
}

function loadUI() {
  const doc = {
    _byId: {},
    _listeners: {},
    body: makeNode("body", "BODY"),
    documentElement: makeNode("html", "HTML"),
    activeElement: null,
    getElementById(id) { return doc._byId[id] || null; },
    createElement(tag) { return makeNode("", tag); },
    addEventListener(name, fn) { (doc._listeners[name] = doc._listeners[name] || []).push(fn); },
    contains() { return true; },
  };
  const overlayA = overlayNode("editorBackdrop");
  const overlayB = overlayNode("storyBackdrop");
  doc._byId.editorBackdrop = overlayA;
  doc._byId.storyBackdrop = overlayB;
  const sandbox = { document: doc, setTimeout(fn) { return { fn }; }, clearTimeout() {} };
  sandbox.window = sandbox;
  vm.runInNewContext(read("js/ui.js"), sandbox);
  const UI = sandbox.FootprintsUI;
  UI.initOverlays();
  return { UI, overlayA, overlayB };
}

test("onOverlayClose runs registered handlers once per close and isolates failures", () => {
  const { UI, overlayA } = loadUI();
  const log = [];
  const first = (el) => log.push(["first", el.id]);
  UI.onOverlayClose("editorBackdrop", first);
  UI.onOverlayClose("editorBackdrop", first);
  UI.onOverlayClose("editorBackdrop", (el) => { log.push(["boom", el.id]); throw new Error("handler boom"); });
  UI.onOverlayClose("editorBackdrop", (el) => log.push(["second", el.id]));
  UI.onOverlayClose("storyBackdrop", (el) => log.push(["story", el.id]));
  UI.onOverlayClose("", first);
  UI.onOverlayClose("editorBackdrop", null);

  UI.openOverlay("editorBackdrop");
  UI.closeOverlay("editorBackdrop");
  assert.deepEqual(log, [["first", "editorBackdrop"], ["boom", "editorBackdrop"], ["second", "editorBackdrop"]]);
  assert.equal(overlayA.classList.contains("open"), false);
  assert.equal(overlayA.getAttribute("aria-hidden"), "true");

  UI.openOverlay("storyBackdrop");
  UI.closeOverlay("storyBackdrop");
  assert.deepEqual(log.slice(3), [["story", "storyBackdrop"]]);
});

test("closing without handlers or closing the top layer by default stays safe", () => {
  const { UI, overlayA, overlayB } = loadUI();
  const log = [];
  UI.onOverlayClose("storyBackdrop", () => log.push("story"));
  UI.openOverlay("editorBackdrop");
  UI.openOverlay("storyBackdrop");
  UI.closeOverlay();
  assert.deepEqual(log, ["story"]);
  assert.equal(overlayA.classList.contains("open"), true);
  assert.equal(overlayB.classList.contains("open"), false);
  UI.closeOverlay("editorBackdrop");
  assert.equal(overlayA.classList.contains("open"), false);
  UI.closeOverlay("editorBackdrop");
  UI.closeOverlay("missing");
  assert.deepEqual(log, ["story"]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/ui-overlay-close.test.cjs`
Expected: FAIL — `UI.onOverlayClose is not a function`

- [ ] **Step 3: Implement `onOverlayClose` in `js/ui.js`**

- 模块级新增 `var overlayCloseHandlers = Object.create(null);`
- 新增函数 `onOverlayClose(id, handler)`：仅当 `typeof id === "string" && id && typeof handler === "function"` 时注册；`overlayCloseHandlers[id]` 为数组，同一 `handler` 已存在则不重复加入。
- 新增内部 `runOverlayCloseHandlers(overlayEl)`：取 `overlayEl && overlayEl.id` 对应数组的副本，逐个 `try { fn(overlayEl); } catch (error) { /* 忽略 */ }`。
- 在 `closeOverlay` 中 `onLightboxClosed(entry.el);` 之后调用 `runOverlayCloseHandlers(entry.el);`（其余显隐、焦点恢复、滚动锁逻辑不变）。
- 导出处追加 `root.FootprintsUI.onOverlayClose = onOverlayClose;`

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/ui-overlay-close.test.cjs`
Expected: PASS（2 tests）

- [ ] **Step 5: Commit**

```bash
git add js/ui.js tests/ui-overlay-close.test.cjs
git commit -m "feat: add overlay close hook for aborting AI streams"
```

---

### Task 5: 编辑器「AI 润色」UI 与控制器

**Files:**
- Modify: `index.html`、`js/app.js`、`css/shell.css`
- Test: `tests/ai.test.cjs`

**Interfaces:**
- Consumes: `window.FootprintsAi.create({ api, lib })`（Task 2）、`api.streamChat`（Task 3）、`FootprintsUI.onOverlayClose`（Task 4）。
- Produces: 编辑器 DOM：`#entryPolish[data-action="ai-polish"]`、`#polishPanel.ai-result.hidden`、`#polishText`、`#polishAccept[data-action="polish-accept"][disabled]`、`#polishReject[data-action="polish-reject"]`；`js/app.js` 模块级 `ai` 实例（Task 6 复用）与 `resetPolish()` / `runPolish()` / `acceptPolish()` / `rejectPolish()`。

- [ ] **Step 1: Write the failing test**

在 `tests/ai.test.cjs` 顶部补 `const fs = require("node:fs"); const path = require("node:path"); const ROOT = path.join(__dirname, ".."); const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");`，并追加：

```js
test("index.html wires ai.js, polish controls and keeps script order", () => {
  const html = read("index.html");
  assert.match(html, /<script src="js\/ai\.js\?v=[^"]+"><\/script>/);
  assert.ok(html.indexOf("js/api.js") < html.indexOf("js/ai.js"));
  assert.ok(html.indexOf("js/ai.js") < html.indexOf("js/app.js"));
  ["entryPolish", "polishPanel", "polishText", "polishAccept", "polishReject"].forEach((id) => {
    assert.ok(html.includes('id="' + id + '"'), id + " missing");
  });
  assert.match(html, /id="entryPolish"[^>]*data-action="ai-polish"/);
  assert.match(html, /id="polishAccept"[^>]*data-action="polish-accept"[^>]*disabled/);
  assert.match(html, /id="polishReject"[^>]*data-action="polish-reject"/);
  assert.match(html, /id="polishPanel"[^>]*class="ai-result hidden"/);
});

test("app.js wires polish handlers, resets on editor close and input", () => {
  const app = read("js/app.js");
  assert.match(app, /FootprintsAi\.create\(\{\s*api:\s*api/);
  assert.match(app, /action === "ai-polish"/);
  assert.match(app, /action === "polish-accept"/);
  assert.match(app, /action === "polish-reject"/);
  assert.match(app, /UI\.onOverlayClose\("editorBackdrop"/);
  assert.match(app, /reqId !== polish\.requestId/);
  assert.match(app, /entryContentInput\.addEventListener\("input"/);
  assert.match(app, /if \(polish\.streaming \|\| polish\.done\) resetPolish\(\);/);
});

test("all frontend scripts avoid innerHTML and write polish output as text", () => {
  fs.readdirSync(path.join(ROOT, "js")).forEach((file) => {
    assert.ok(!/innerHTML/.test(read("js/" + file)), "innerHTML in js/" + file);
  });
  const app = read("js/app.js");
  assert.match(app, /\$\("polishText"\)[\s\S]{0,200}textContent\s*=/);
});

test("shell.css styles the polish panel and button row", () => {
  const css = read("css/shell.css");
  assert.match(css, /\.ai-result\s*\{/);
  assert.match(css, /\.ai-result-text\s*\{[^}]*white-space:\s*pre-wrap/);
  assert.match(css, /\.ai-polish-row\s*\{/);
  assert.match(css, /\.ai-result-actions\s*\{/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/ai.test.cjs`
Expected: FAIL — `js/ai.js` script 标签 / 控件 id 缺失

- [ ] **Step 3: Implement**

**`index.html`**

- 在 `<script src="js/api.js?v=20261228b"></script>` 之后插入 `<script src="js/ai.js?v=20261228b"></script>`。
- 在编辑器「内容」字段的 `<textarea id="entryContent" ...></textarea>` 之后、字段 `</div>` 之前插入（保持该 id 顺序与属性）：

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

**`css/shell.css`**（放在浮层样式区 `.overlay-card .notice` 附近）

- `.ai-polish-row { display: flex; justify-content: flex-end; margin-top: 8px; }`
- `.ai-polish-btn.btn { min-height: 36px; padding: 6px 16px; font-size: 13px; }`
- `.ai-result`：`margin-top: 10px; padding: 12px 14px 14px; border: 1.5px dashed rgba(143, 126, 232, .45); border-radius: var(--radius-md); background: var(--cream);`
- `.ai-result-label`：`margin: 0 0 6px; font-family: var(--font-round); font-size: 12px; font-weight: 700; letter-spacing: .08em; color: var(--plum);`
- `.ai-result-text`：`margin: 0; max-height: 180px; overflow-y: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14.5px; line-height: 1.75; color: var(--ink);`
- `.ai-result-actions`：`display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; margin-top: 10px;`
- `.ai-result-actions .btn`：`min-height: 38px; padding: 7px 18px; font-size: 13.5px;`

**`js/app.js`**

- 在 `var media = window.FootprintsMedia.create(...)` 之后创建：

```js
var ai = window.FootprintsAi ? window.FootprintsAi.create({ api: api, lib: L }) : null;
var polish = { controller: null, requestId: 0, text: "", done: false, streaming: false };
```

- `resetPolish()`：若 `polish.controller` 存在则 `abort()`；`polish.controller = null`；`polish.requestId += 1`；`text = ""; done = false; streaming = false`；`#polishPanel` 加 `hidden`、`#polishText.textContent = ""`；`#entryPolish` 恢复 `disabled = false` 与文案 `"AI 润色"`；`#polishAccept.disabled = true`。
- `runPolish()`（async）：`if (polish.streaming) return;` 读 `#entryContent.value.trim()`；为空则 `notice($("editorNotice"), "先写几句，再让 AI 润色。", "error")` 并聚焦内容框返回；`ai` 为空则 `notice($("editorNotice"), "AI 功能未能加载，请刷新页面重试。", "error")` 返回；随后 `polish.requestId += 1`、记录 `reqId`、清空旧结果、显示面板、禁用按钮并改文案 `"润色中…"`、禁用采用、清空 `#editorNotice`；创建 `AbortController`（存在时）赋给 `polish.controller`；`await ai.streamPolish(content, { babyName: state.profile && state.profile.baby_name ? state.profile.baby_name : "", signal, onDelta })`，`onDelta` 写成：

```js
onDelta: function (delta, full) {
  if (reqId !== polish.requestId) return;
  var textEl = $("polishText");
  if (textEl) textEl.textContent = full;
}
```

（只更新 `#polishText`，从不改 `#entryContent`）。成功且 `reqId` 未过期：`streaming = false; done = true; text = result.text; controller = null`，恢复按钮、启用采用。失败且 `reqId` 未过期：复位 `streaming/done/text/controller`、隐藏面板并清空 `#polishText`、恢复按钮、禁用采用，在 `#editorNotice` 显示 `api.friendlyError(error, "AI 暂时没有回应，请稍后再试。")`。
- `acceptPolish()`：仅 `polish.done && !polish.streaming && polish.text` 时执行 `#entryContent.value = polish.text`，`resetPolish()`，清空 `#editorNotice`，聚焦内容框。
- `rejectPolish()`：`resetPolish()`，清空 `#editorNotice`。
- `openEditor` 重置字段后调用 `resetPolish()`。
- `bindEvents`：
  - 在 `editorForm` 绑定之后，绑定正文输入中止（变量名固定）：

```js
var entryContentInput = $("entryContent");
if (entryContentInput) {
  entryContentInput.addEventListener("input", function () {
    if (polish.streaming || polish.done) resetPolish();
  });
}
```

  - 注册 `UI.onOverlayClose("editorBackdrop", function () { resetPolish(); });`
  - 在既有文档级 `[data-action]` 委托块内追加 `ai-polish` → `runPolish()`、`polish-accept` → `acceptPolish()`、`polish-reject` → `rejectPolish()`（都先 `event.preventDefault()`）。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/ai.test.cjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add index.html js/app.js css/shell.css tests/ai.test.cjs
git commit -m "feat: add AI polish preview panel to diary editor"
```

---

### Task 6: 「今晚讲故事」浮层、入口按钮与控制器

**Files:**
- Modify: `index.html`、`js/views.js`、`js/app.js`、`css/shell.css`、`css/views.css`、`css/home.css`
- Test: `tests/ai.test.cjs`

**Interfaces:**
- Consumes: `ai.streamStory`（Task 2）、`window.FootprintsAi.parseStory`、`openEditor(kind, opener)`（现有）、`UI.onOverlayClose`（Task 4）、Task 5 的 `ai` 实例。
- Produces: `views.js` 内 `storyCta()`（`button.btn.ghost`、文案「今晚讲故事」、`data-action="ai-story"`）；DOM `#storyBackdrop`、`#storyHeading`、`#storyTitleText`、`#storyText`、`#storyNotice`、`#storyRegenerate[data-action="story-regenerate"]`、`#storySave[data-action="story-save"][disabled]`、`#storyClose[data-overlay-close]`；`app.js` 模块级 `story` 状态与 `openStory/startStory/regenerateStory/saveStoryAsDiary/resetStory`。

- [ ] **Step 1: Write the failing test**

向 `tests/ai.test.cjs` 追加（含 views vm 轻量假 DOM）：

```js
const vm = require("node:vm");

function makeNode(tag) {
  const node = {
    nodeType: 1, tagName: String(tag).toUpperCase(), className: "", textContent: "",
    children: [], parentNode: null, attributes: {}, _classes: {},
  };
  node.classList = {
    add(n) { node._classes[n] = true; },
    remove(n) { delete node._classes[n]; },
    contains(n) { return !!node._classes[n]; },
    toggle(n, on) { on = on === undefined ? !node._classes[n] : on; if (on) node._classes[n] = true; else delete node._classes[n]; return !!on; },
  };
  node.setAttribute = (k, v) => { node.attributes[k] = String(v); };
  node.getAttribute = (k) => (Object.prototype.hasOwnProperty.call(node.attributes, k) ? node.attributes[k] : null);
  node.appendChild = (child) => {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = node;
    node.children.push(child);
    return child;
  };
  node.removeChild = (child) => {
    const i = node.children.indexOf(child);
    if (i >= 0) node.children.splice(i, 1);
    child.parentNode = null;
    return child;
  };
  return node;
}

function loadViews() {
  const sandbox = {
    document: {
      createElement: (tag) => makeNode(tag),
      createElementNS: (ns, tag) => makeNode(tag),
    },
    matchMedia() { return { matches: false }; },
    innerWidth: 1280,
    FootprintsLib: require("../js/lib.js"),
  };
  sandbox.window = sandbox;
  vm.runInNewContext(read("js/views.js"), sandbox);
  return sandbox.FootprintsViews;
}

function walk(node, visit) {
  if (node && typeof visit === "function") visit(node);
  (node && node.children ? node.children : []).forEach((child) => walk(child, visit));
}

function findAction(root, action) {
  let found = null;
  walk(root, (n) => {
    if (!found && typeof n.getAttribute === "function" && n.getAttribute("data-action") === action) found = n;
  });
  return found;
}

function countAction(root, action) {
  let count = 0;
  walk(root, (n) => {
    if (typeof n.getAttribute === "function" && n.getAttribute("data-action") === action) count += 1;
  });
  return count;
}

test("views.js renders the story CTA in diary header, empty state and home chapter", () => {
  const V = loadViews();
  const emptyRoot = makeNode("div");
  V.renderDiary(emptyRoot, { diaries: [], profile: null });
  const emptyCta = findAction(emptyRoot, "ai-story");
  assert.ok(emptyCta, "empty state story CTA missing");
  assert.equal(emptyCta.textContent, "今晚讲故事");
  assert.equal(emptyCta.className, "btn ghost");
  assert.equal(emptyCta.getAttribute("data-kind"), null);
  assert.ok(findAction(emptyRoot, "open-editor"), "diary CTA missing");

  const listRoot = makeNode("div");
  V.renderDiary(listRoot, {
    diaries: [{ id: "d1", kind: "diary", title: "小帽子", content: "正文", happened_on: "2026-12-20", tags: [], media_paths: [] }],
    profile: null,
  });
  assert.equal(countAction(listRoot, "ai-story"), 1);

  const views = read("js/views.js");
  assert.ok(views.includes("actions.appendChild(storyCta())"));
  assert.ok(views.includes("[diaryCta(), storyCta()]"));
});

test("index.html contains the bedtime story overlay contract", () => {
  const html = read("index.html");
  assert.match(html, /<div id="storyBackdrop" class="overlay" data-overlay aria-hidden="true">/);
  assert.match(html, /role="dialog" aria-modal="true" aria-labelledby="storyHeading"/);
  ["storyHeading", "storyTitleText", "storyText", "storyNotice", "storyRegenerate", "storySave", "storyClose"].forEach((id) => {
    assert.ok(html.includes('id="' + id + '"'), id + " missing");
  });
  assert.match(html, /id="storyRegenerate"[^>]*data-action="story-regenerate"/);
  assert.match(html, /id="storySave"[^>]*data-action="story-save"[^>]*disabled/);
  assert.match(html, /id="storyClose"[^>]*data-overlay-close/);
  assert.match(html, /<h3 id="storyTitleText" class="ai-story-title hidden"><\/h3>/);
  assert.ok(html.includes("根据宝宝的小名和最近的成长记录，现编一则今晚的故事"));
});

test("app.js wires story handlers, abort guards and prefill editor flow", () => {
  const app = read("js/app.js");
  assert.match(app, /action === "ai-story"/);
  assert.match(app, /action === "story-regenerate"/);
  assert.match(app, /action === "story-save"/);
  assert.match(app, /UI\.onOverlayClose\("storyBackdrop"/);
  assert.match(app, /reqId !== story\.requestId/);
  assert.match(app, /openEditor\("diary", opener\)/);
  assert.match(app, /\$\("entryTitle"\)\s*\.value\s*=\s*title/);
  assert.match(app, /\$\("entryContent"\)\s*\.value\s*=\s*body/);
  assert.match(app, /\$\("storyTitleText"\)[\s\S]{0,400}textContent\s*=/);
  assert.match(app, /\$\("storyText"\)[\s\S]{0,400}textContent\s*=/);
});

test("story overlay styles, caret reduced-motion and responsive action rows exist", () => {
  const shell = read("css/shell.css");
  const views = read("css/views.css");
  const home = read("css/home.css");
  assert.match(shell, /\.ai-story-card\s*\{/);
  assert.match(shell, /\.ai-story-title\s*\{/);
  assert.match(shell, /\.ai-story-text\s*\{[^}]*white-space:\s*pre-wrap/);
  assert.match(shell, /\.ai-story-card\.is-streaming \.ai-story-text::after/);
  const reducedAt = shell.lastIndexOf("@media (prefers-reduced-motion: reduce)");
  assert.ok(reducedAt > 0);
  assert.ok(shell.indexOf("is-streaming .ai-story-text::after") < reducedAt);
  assert.match(shell.slice(reducedAt), /\.ai-story-text::after\s*\{[^}]*animation:\s*none/);
  assert.match(views, /\.view-head-actions\s*\{/);
  assert.match(views, /\.view-head-actions \.btn\.primary/);
  assert.match(home, /\.diary-actions \.btn\.ghost\s*\{/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/ai.test.cjs`
Expected: FAIL — views 无 `ai-story`、index 无 `storyBackdrop`、CSS 缺 `.ai-story-card`

- [ ] **Step 3: Implement**

**`index.html`**：在编辑器浮层 `#editorBackdrop` 结束之后、观片器注释之前插入：

```html
  <!-- ═══ 今晚的睡前故事（AI 生成） ═══ -->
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

**`js/views.js`**：

- 在 `diaryCta()` 之后新增：

```js
function storyCta() {
  var btn = el("button", "btn ghost", "今晚讲故事");
  btn.type = "button";
  btn.setAttribute("data-action", "ai-story");
  return btn;
}
```

- `buildDiaries`（首页睡前故事章）：有日记时在 `.diary-actions` 内 `diaryCta()` 之后 `actions.appendChild(storyCta())`；空态改为 `emptyState("#ill-book", "还没有日记", "今天发生了什么值得记住的小事？", [diaryCta(), storyCta()])`。
- `renderDiary`（日记页）：头部右侧改为 `<div class="view-head-actions">` 包裹 `diaryCta()` 与 `storyCta()` 后 append 到 `head`；空态同样传数组 `[diaryCta(), storyCta()]`。

**`css/shell.css`**（放在润色样式之后、最终 reduced-motion 块之前）：

- `.ai-story-card { max-width: min(620px, 100%); }`
- `.ai-story-sub { margin: 6px 0 0; font-size: 13px; line-height: 1.5; color: var(--ink-soft); }`
- `.ai-story-body { max-height: 46vh; overflow-y: auto; margin-top: 4px; }`
- `.ai-story-title { margin: 0 0 10px; font-family: var(--font-display); font-size: 22px; line-height: 1.4; color: var(--ink); }`
- `.ai-story-text { margin: 0; min-height: 6em; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 15.5px; line-height: 1.9; color: var(--ink); }`
- 流式光标：`.ai-story-card.is-streaming .ai-story-text::after { content: ""; display: inline-block; width: 2px; height: 1em; margin-left: 3px; vertical-align: -0.15em; background: var(--rose-deep, var(--plum)); animation: ai-caret 1s steps(1) infinite; }` 与 `@keyframes ai-caret { 50% { opacity: 0; } }`
- 在文件末尾已有的 `@media (prefers-reduced-motion: reduce)` 块内追加 `.ai-story-text::after { animation: none !important; }`
- 窄屏沿用现有 `.overlay-actions` 移动端规则，不另加特殊布局。

**`css/views.css`**：

- 新增 `.view-head-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }` 与 `.view-head-actions .btn.ghost { min-height: 46px; padding: 10px 20px; font-family: var(--font-round); font-size: 15px; font-weight: 700; letter-spacing: .04em; }`。
- 把所有 `.view-head > .btn.primary` 选择器（基础、`:hover`、`:active`、`≤720px` 媒体查询内、reduced-motion 块内）扩展为并列 `.view-head > .btn.primary, .view-head-actions .btn.primary`；在 `≤720px` 块中给 `.view-head-actions .btn.ghost` 设 `min-height: 44px; padding: 9px 16px; font-size: 14px;`。

**`css/home.css`**：在 `.diary-actions .btn.primary` 规则旁补 `.diary-actions .btn.ghost { min-height: 50px; padding: 12px 24px; font-family: var(--font-display); font-size: 16px; font-weight: 700; letter-spacing: .08em; }`（避免与主按钮高度失衡）。

**`js/app.js`**：

- 模块级新增：

```js
var story = {
  controller: null, requestId: 0, raw: "", title: "", body: "",
  done: false, streaming: false, previousTitle: "", opener: null
};
```

- `resetStory()`：中止并清空 `controller`；`requestId += 1`；清空全部字段（含 `previousTitle`、`opener`）；DOM：`#storyTitleText` 清空并加 `hidden`、`#storyText` 清空、`notice($("storyNotice"), "")`、`#storyRegenerate` 恢复 `disabled = false` 与文案 `"重新生成"`、`#storySave.disabled = true`、`.ai-story-card` 移除 `is-streaming`。
- `renderStory(raw, fallbackTitle)`：用 `window.FootprintsAi.parseStory(raw)` 得 `{ title, body }`；取 `titleEl = $("storyTitleText")`、`textEl = $("storyText")`，`titleEl.textContent = title || fallbackTitle || ""` 并据是否为空切换 `hidden`，`textEl.textContent = body`；若 `textEl.parentNode` 存在则 `scrollTop = scrollHeight`。
- `startStory()`（async）：中止旧 `controller`；`requestId += 1` 记 `reqId`；`streaming = true; done = false; raw = ""; title = ""; body = ""`；清空 `#storyTitleText`（加 hidden）与 `#storyText`、清空 `#storyNotice`；`#storyRegenerate.disabled = true`、`#storySave.disabled = true`；给 `.ai-story-card`（`$("storyBackdrop").querySelector(".ai-story-card")`）加 `is-streaming`。创建 `AbortController` 赋给 `story.controller`。调用 `ai.streamStory({ records: state.records, profile: state.profile, today: todayLocal(), previousTitle: story.previousTitle }, { signal, onDelta })`：`onDelta` 仅在 `reqId === story.requestId` 时 `story.raw = raw; renderStory(raw);`。完成后（`reqId` 匹配）：`controller = null; streaming = false; done = true; raw = result.raw; title = result.title; body = result.body; previousTitle = result.title;` `renderStory(result.raw, result.title)`，移除 `is-streaming`，`#storyRegenerate` 恢复可点文案 `"重新生成"`，`#storySave.disabled = false`。失败（`reqId` 匹配）：`controller = null; streaming = false; done = false`，移除 `is-streaming`，`#storyRegenerate` 恢复可点，`#storySave` 保持禁用，`notice($("storyNotice"), api.friendlyError(error, "AI 暂时没有回应，请稍后再试。"), "error")`。
- `openStory(opener)`：`ai` 为空则 `UI.toast("AI 功能未能加载，请刷新页面重试。", "error")` 并返回（不打开浮层）；否则 `resetStory()`、`story.opener = opener || null`、`UI.openOverlay("storyBackdrop", opener || undefined)`、`startStory()`。
- `regenerateStory()`：`if (story.streaming) return;` `startStory()`（保留 `previousTitle`，仅完整成功时才会写入它，见上）。
- `saveStoryAsDiary()`：`if (!story.done || story.streaming) return;` 先取局部 `title/body/opener`；`UI.closeOverlay("storyBackdrop")`；`openEditor("diary", opener)`；随后 `$("entryTitle").value = title;`、`$("entryContent").value = body;`、`notice($("editorNotice"), "")`。
- `bindEvents`：注册 `UI.onOverlayClose("storyBackdrop", function () { resetStory(); });`；文档级 `[data-action]` 委托追加 `ai-story` → `openStory(actionTrigger)`、`story-regenerate` → `regenerateStory()`、`story-save` → `saveStoryAsDiary()`（都先 `event.preventDefault()`）。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/ai.test.cjs`
Expected: PASS（全部 AI/契约测试通过）

- [ ] **Step 5: Commit**

```bash
git add index.html js/views.js js/app.js css/shell.css css/views.css css/home.css tests/ai.test.cjs
git commit -m "feat: add AI bedtime story overlay and entry buttons"
```

---

### Task 7: README 更新与整体验收

**Files:**
- Modify: `README.md`
- 验收：全量测试 + 浏览器演示模式

**Interfaces:**
- Consumes: Task 1–6 全部成果。
- Produces: 更新后的 README 文档；全量测试通过记录。

- [ ] **Step 1: Run the full test suite**

Run: `node --test`
Expected: 全部通过；记下实际测试文件数与测试项总数（基线为 15 个文件共 147 项）。

- [ ] **Step 2: Update `README.md`**

- 「功能」列表新增两条：
  - 编辑器 AI 润色：内容框下方「AI 润色」把当前草稿流式改写为更流畅温暖的版本，结果先在编辑器内预览，「采用」才替换正文、「放弃」收起，原稿在采用前不受影响；改正文或关闭编辑器自动中止请求。
  - 今晚讲故事：首页「睡前故事」章与日记页的「今晚讲故事」入口打开浮层，按宝宝小名、月龄与最近几条日记/里程碑流式生成一则约 300 字睡前故事（默认 WorkBuddy 云 LLM 模型 `deepseek-v4.1-flash`），可「重新生成」避开上一则标题，「存为日记」把标题与正文预填进「记一笔」编辑器确认保存。
- 「技术栈」/ `js/` 目录：说明 `js/ai.js`（默认模型常量、prompt 构造、流式增量提取、故事标题解析；`api.streamChat` 走 `client.llm.chat.completions` 仅流式、忽略 `reasoning_content`；演示模式走本地假流式）；`tests/` 更新为实际文件数/项数（含新增 `tests/ai.test.cjs`、`tests/ui-overlay-close.test.cjs`）。
- 「演示模式」说明：AI 润色与晚安故事在 `?demo=1` 使用本地假流式文本，不发云端请求。

- [ ] **Step 3: Demo-mode browser acceptance**

Run: `python -m http.server 4173 --directory C:/footprints` 后打开 `http://localhost:4173/?demo=1`，逐项确认：

- 编辑器写入草稿 →「AI 润色」→ 仅正文流式出现在结果面板（无思考内容）→「采用」替换正文 /「放弃」收起且原文不变；空内容点润色提示「先写几句，再让 AI 润色。」；流式中关闭编辑器或保存无报错、无迟到文本；再次打开编辑器面板已复位；润色期间继续改正文会收起面板。
- 首页「睡前故事」章与日记页头部「今晚讲故事」→ 浮层流式出现标题与正文 →「重新生成」得到不同故事 →「存为日记」打开编辑器且标题/正文/今天日期/类型「成长日记」已预填 → 保存后出现在日记列表。
- 流式中点关闭/Esc/遮罩可中止请求，没有残留更新；关闭再开状态干净；`?demo=1&empty=1` 仍可生成故事并保存。
- 键盘：入口按钮、浮层内按钮可聚焦，Esc 关闭，关闭后焦点回到触发按钮；窄屏（≤720px）按钮换行不溢出；reduced-motion 模拟下无光标闪烁。
- DevTools Network 过滤 `llm`：演示模式无任何 `/.cloud/llm` 请求。
- 回归：既有编辑器保存、上传、观片器、相册、时间轴、首页动效与既有测试正常。

- [ ] **Step 4: Real-mode smoke（如具备测试账号）**

在 `http://localhost:4173/` 用现有账号登录后各点一次「AI 润色」与「今晚讲故事」，确认 `deepseek-v4.1-flash` 返回流式正文、中文错误兜底可重试；若无法登录或网络不可用，记录为待用户验证项，不阻塞。

- [ ] **Step 5: Commit**

```bash
git add README.md
git commit -m "docs: describe AI polish and bedtime story features"
```
