(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FootprintsAi = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  var AI_MODEL = "deepseek-v4.1-flash";
  var DEFAULT_STORY_TITLE = "今晚的睡前故事";

  var SYSTEM_POLISH = "你是一位温柔、细腻的儿童成长绘本编辑。请把家长写的成长日记草稿润色得通顺、温暖、有画面感：保留全部事实、人名、时间与细节，不编造新的事件；保持原文的人称与语气；篇幅与原文接近，最多略长；不要添加标题、解释或引号，只输出润色后的正文。";
  var SYSTEM_STORY = "你是一位给宝宝讲睡前故事的童话作家。请为宝宝写一则约 300–500 字的原创睡前故事：语气温柔、有画面感、有安全感，避免惊吓、说教和复杂长句；可以自然融入下面的成长记录里的小事（不要逐条罗列，也不要出现真实日期）。第一行只写故事标题（不超过 12 个字，不加书名号、序号或引号），空一行后写正文。只输出故事本身。";

  var MAX_MATERIAL_ITEMS = 5;
  var MAX_EXCERPT_LENGTH = 160;
  var MAX_STORY_TITLE_LENGTH = 24;

  function extractDelta(chunk) {
    var choices = chunk && chunk.choices;
    var first = Array.isArray(choices) ? choices[0] : null;
    var delta = first && first.delta;
    if (!delta || typeof delta.content !== "string") return "";
    return delta.content;
  }

  function polishMessages(text, options) {
    var opts = options || {};
    var babyName = typeof opts.babyName === "string" ? opts.babyName.trim() : "";
    var system = SYSTEM_POLISH;
    if (babyName) system += "\n宝宝小名：" + babyName + "，请保持称呼一致。";
    return [
      { role: "system", content: system },
      { role: "user", content: String(text == null ? "" : text) }
    ];
  }

  function buildStoryMaterial(records, profile, today, lib) {
    var rawName = profile && typeof profile.baby_name === "string" ? profile.baby_name.trim() : "";
    var babyName = rawName || "宝宝";
    var birthDate = profile && typeof profile.birth_date === "string" ? profile.birth_date : "";
    var ageText = birthDate && lib && typeof lib.monthAge === "function"
      ? String(lib.monthAge(birthDate, today) || "")
      : "";

    var list = Array.isArray(records) ? records : [];
    var candidates = [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r || typeof r !== "object") continue;
      if (r.kind !== "diary" && r.kind !== "milestone") continue;
      var title = typeof r.title === "string" ? r.title.trim() : "";
      var excerpt = (typeof r.content === "string" ? r.content : "").replace(/\s+/g, " ").trim();
      if (excerpt.length > MAX_EXCERPT_LENGTH) excerpt = excerpt.slice(0, MAX_EXCERPT_LENGTH) + "…";
      if (!title && !excerpt) continue;
      var date = typeof r.happened_on === "string" ? r.happened_on : "";
      candidates.push({ date: date, title: title, excerpt: excerpt, index: i });
    }
    candidates.sort(function (a, b) {
      if (a.date === b.date) return a.index - b.index;
      return a.date < b.date ? 1 : -1;
    });
    var items = candidates.slice(0, MAX_MATERIAL_ITEMS).map(function (item) {
      return { date: item.date, title: item.title, excerpt: item.excerpt };
    });
    return { babyName: babyName, ageText: ageText, items: items };
  }

  function storyMessages(material, options) {
    var m = material || {};
    var opts = options || {};
    var babyName = m.babyName == null ? "" : String(m.babyName);
    var ageText = m.ageText == null ? "" : String(m.ageText);
    var previousTitle = opts.previousTitle == null ? "" : String(opts.previousTitle).trim();
    var items = Array.isArray(m.items) ? m.items : [];

    var system = SYSTEM_STORY;
    if (ageText) system += "\n宝宝月龄：" + ageText + "，请让故事贴合这个年龄的理解力。";
    if (previousTitle) system += "\n上一个故事标题是《" + previousTitle + "》，请换一个全新的场景与情节，不要重复。";

    var lines = ["宝宝小名：" + babyName];
    if (ageText) lines.push("月龄：" + ageText);
    if (items.length) {
      lines.push("最近的成长记录：");
      for (var i = 0; i < items.length; i++) {
        var item = items[i] || {};
        var date = item.date == null ? "" : String(item.date);
        var title = item.title == null ? "" : String(item.title);
        var excerpt = item.excerpt == null ? "" : String(item.excerpt);
        var line = "- " + date;
        if (title) line += " " + title;
        if (excerpt) line += (title ? "：" : " ") + excerpt;
        lines.push(line);
      }
    } else {
      lines.push("最近还没有记录，请围绕宝宝的小名写一个温柔的原创睡前故事。");
    }

    return [
      { role: "system", content: system },
      { role: "user", content: lines.join("\n") }
    ];
  }

  function parseStory(raw) {
    var text = String(raw == null ? "" : raw).replace(/\r\n?/g, "\n").trim();
    if (!text) return { title: "", body: "" };
    var newline = text.indexOf("\n");
    if (newline === -1) return { title: "", body: text };
    var line = text.slice(0, newline).replace(/^#+\s*/, "").trim();
    var rest = text.slice(newline + 1).trim();
    if (line.length >= 2) {
      var open = line.charAt(0);
      var close = line.charAt(line.length - 1);
      if ((open === "《" && close === "》") || (open === "“" && close === "”") || (open === "\"" && close === "\"")) {
        line = line.slice(1, -1).trim();
      }
    }
    if (line && line.length <= MAX_STORY_TITLE_LENGTH && rest) {
      return { title: line, body: rest };
    }
    return { title: "", body: text };
  }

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
        kind: "polish", signal: o.signal, onDelta: o.onDelta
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
        kind: "story", signal: o.signal, onDelta: o.onDelta
      });
      var raw = result.text.trim();
      if (result.aborted) return { raw: raw, title: "", body: raw, aborted: true };
      if (!raw) throw new Error("AI 暂时没有回应，请稍后再试。");
      var parsed = parseStory(raw);
      return { raw: raw, title: parsed.title || DEFAULT_STORY_TITLE, body: parsed.body, aborted: false };
    }

    return { model: AI_MODEL, streamPolish: streamPolish, streamStory: streamStory };
  }

  return {
    AI_MODEL: AI_MODEL,
    DEFAULT_STORY_TITLE: DEFAULT_STORY_TITLE,
    extractDelta: extractDelta,
    polishMessages: polishMessages,
    buildStoryMaterial: buildStoryMaterial,
    storyMessages: storyMessages,
    parseStory: parseStory,
    create: create
  };
});
