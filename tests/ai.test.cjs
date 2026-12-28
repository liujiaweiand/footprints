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
