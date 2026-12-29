const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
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
    if (file === "page-flip.browser.js") return; /* 第三方 MIT 翻页库，原样本地引入 */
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
