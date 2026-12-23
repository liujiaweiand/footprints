const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("views.js wraps the hero name in .hero-name-text and tags exactly 7 titles with data-split", () => {
  const src = read("js/views.js");
  assert.match(src, /el\("span",\s*"hero-name-text",\s*babyName \|\| "我们的宝贝"\)/);
  const titles = [
    ["h2", "section-title", "时光照片墙"],
    ["h2", "section-title", "成长的脚印"],
    ["h2", "section-title", "成长徽章"],
    ["h2", "section-title", "睡前故事"],
    ["h2", "view-title", "照片墙"],
    ["h2", "view-title", "成长时间轴"],
    ["h2", "view-title", "成长日记"],
  ];
  titles.forEach(([tag, cls, text]) => {
    const re = new RegExp(
      'var titleEl = el\\("' + tag + '", "' + cls + '", "' + text + '"\\);\\s*\\n\\s*titleEl\\.setAttribute\\("data-split", ""\\);'
    );
    assert.match(src, re, text + " 缺少 data-split");
  });
  const total = (src.match(/setAttribute\("data-split", ""\)/g) || []).length;
  assert.equal(total, 7);
});

/* ── motion.js SplitText / DrawSVG 行为（vm 中立桩，不依赖 CDN） ───────── */
function loadMotion(opts) {
  const o = opts || {};
  const calls = {
    register: [],
    eases: [],
    splits: [],
    reverts: 0,
    to: [],
    tlFrom: [],
    tlTo: [],
    from: [],
    fromTo: [],
    set: [],
  };
  const gsap = {
    to(target, vars) {
      calls.to.push({ target, vars });
    },
    registerPlugin(plugin) {
      calls.register.push(plugin && plugin.__name);
    },
    timeline() {
      return {
        from(target, vars, pos) {
          calls.tlFrom.push({ target, vars, pos });
        },
        to(target, vars, pos) {
          calls.tlTo.push({ target, vars, pos });
        },
      };
    },
    from(target, vars) {
      calls.from.push({ target, vars });
    },
    fromTo(target, fromVars, toVars) {
      calls.fromTo.push({ target, fromVars, toVars });
    },
    set(target, vars) {
      calls.set.push({ target, vars });
    },
    globalTimeline: { getChildren() { return []; } },
    ticker: { add() {}, lagSmoothing() {} },
  };
  const ScrollTrigger = {
    update() {},
    config() {},
    getAll() { return []; },
    refresh() {},
    create() {},
  };
  function FakeSplitText(target, options) {
    this.target = target;
    this.options = options;
    this.chars = [{ nodeType: 1 }, { nodeType: 1 }];
    calls.splits.push(this);
  }
  FakeSplitText.prototype.revert = function () {
    calls.reverts += 1;
  };
  const sandbox = {
    gsap,
    ScrollTrigger,
    matchMedia(query) {
      return { matches: !!o.reduced && query.indexOf("reduce") !== -1 };
    },
    setTimeout,
    clearTimeout,
  };
  if (!o.missingSplit) sandbox.SplitText = FakeSplitText;
  if (!o.missingDraw) sandbox.DrawSVGPlugin = { __name: "DrawSVGPlugin" };
  if (!o.missingEase) {
    sandbox.CustomEase = {
      __name: "CustomEase",
      create(name, d) {
        calls.eases.push([name, d]);
      },
    };
  }
  sandbox.window = sandbox;
  vm.runInNewContext(read("js/motion.js"), sandbox);
  return { M: sandbox.FootprintsMotion, calls };
}

function fakeTarget(length) {
  return { nodeType: 1, parentElement: null, getTotalLength: () => length };
}

test("splitReveal splits [data-split] with aria auto and staggers chars via dream-ink", () => {
  const { M, calls } = loadMotion({});
  const h = fakeTarget(0);
  M.splitReveal(h);
  assert.equal(calls.splits.length, 1);
  assert.equal(calls.splits[0].target, h);
  assert.equal(JSON.stringify(calls.splits[0].options), JSON.stringify({ type: "chars", aria: "auto" }));
  assert.equal(calls.from.length, 1);
  const v = calls.from[0].vars;
  assert.equal(calls.from[0].target, calls.splits[0].chars);
  assert.equal(v.opacity, 0);
  assert.equal(v.y, 26);
  assert.equal(v.duration, 0.6);
  assert.equal(v.stagger, 0.03);
  assert.equal(v.ease, "dream-ink");
  assert.equal(v.clearProps, "opacity,transform");
  assert.equal(JSON.stringify(v.scrollTrigger), JSON.stringify({ trigger: h, start: "top 82%", once: true }));
});

test("splitReveal no-ops without SplitText or under reduced-motion", () => {
  [{ missingSplit: true }, { reduced: true }].forEach((opts) => {
    const { M, calls } = loadMotion(opts);
    assert.doesNotThrow(() => M.splitReveal(fakeTarget(0)));
    assert.equal(calls.splits.length, 0);
    assert.equal(calls.from.length, 0);
  });
});

test("splitReveal falls back to power3.out when CustomEase is missing", () => {
  const { M, calls } = loadMotion({ missingEase: true });
  M.splitReveal(fakeTarget(0));
  assert.equal(calls.from.length, 1);
  assert.equal(calls.from[0].vars.ease, "power3.out");
});

test("killAll reverts tracked SplitText instances once and tolerates throwing revert", () => {
  const { M, calls } = loadMotion({});
  M.splitReveal(fakeTarget(0));
  M.splitReveal(fakeTarget(0));
  M.killAll();
  assert.equal(calls.reverts, 2);
  M.killAll();
  assert.equal(calls.reverts, 2);

  const throwing = loadMotion({});
  throwing.M.splitReveal(fakeTarget(0));
  throwing.calls.splits[0].revert = function () { throw new Error("detached"); };
  assert.doesNotThrow(() => throwing.M.killAll());
});

test("drawPath uses DrawSVG scrub when available and dashoffset fallback when not", () => {
  const withDraw = loadMotion({});
  const p = fakeTarget(180);
  withDraw.M.drawPath(p);
  assert.equal(withDraw.calls.set.length, 0);
  assert.equal(withDraw.calls.fromTo.length, 1);
  assert.equal(withDraw.calls.fromTo[0].target, p);
  assert.equal(withDraw.calls.fromTo[0].fromVars.drawSVG, "0%");
  const to = withDraw.calls.fromTo[0].toVars;
  assert.equal(to.drawSVG, "100%");
  assert.equal(to.ease, "none");
  assert.equal(JSON.stringify(to.scrollTrigger), JSON.stringify({ trigger: p, start: "top 85%", end: "bottom 55%", scrub: 0.6 }));

  const noDraw = loadMotion({ missingDraw: true });
  const q = fakeTarget(180);
  noDraw.M.drawPath(q);
  assert.equal(noDraw.calls.fromTo.length, 0);
  assert.equal(noDraw.calls.set.length, 1);
  assert.equal(JSON.stringify(noDraw.calls.set[0].vars), JSON.stringify({ strokeDasharray: 180, strokeDashoffset: 180 }));
  assert.equal(noDraw.calls.to.length, 1);
  assert.equal(noDraw.calls.to[0].target, q);
  const fallbackTo = noDraw.calls.to[0].vars;
  assert.equal(fallbackTo.strokeDashoffset, 0);
  assert.equal(fallbackTo.ease, "none");
  assert.equal(JSON.stringify(fallbackTo.scrollTrigger), JSON.stringify({ trigger: q, scrub: 0.6, start: "top 85%", end: "bottom 55%" }));
  assert.equal(noDraw.calls.tlFrom.length, 0);
});

function fakeHero() {
  const nameText = { nodeType: 1 };
  const eyebrow = { nodeType: 1 };
  const name = {
    nodeType: 1,
    querySelector(sel) { return sel === ".hero-name-text" ? nameText : null; },
  };
  const pathMain = fakeTarget(200);
  const pathSub = fakeTarget(160);
  const hero = {
    nodeType: 1,
    id: "chapter-hero",
    querySelector(sel) {
      if (sel === "#chapter-hero") return hero;
      if (sel === ".hero-eyebrow") return eyebrow;
      if (sel === ".hero-name") return name;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === "[data-hero-draw]") return [pathMain, pathSub];
      if (sel === "[data-hero-enter]") return [eyebrow, name];
      return [];
    },
  };
  return { hero, eyebrow, name, nameText, pathMain, pathSub };
}

test("heroIntro splits .hero-name-text into jelly chars and draws underline via DrawSVG", () => {
  const { M, calls } = loadMotion({});
  const f = fakeHero();
  M.heroIntro(f.hero);
  assert.equal(calls.splits.length, 1);
  assert.equal(calls.splits[0].target, f.nameText);
  assert.equal(JSON.stringify(calls.splits[0].options), JSON.stringify({ type: "chars", aria: "auto" }));
  const nameTween = calls.tlFrom.find((c) => c.target === calls.splits[0].chars);
  assert.ok(nameTween, "missing char stagger tween");
  assert.equal(nameTween.pos, 0.24);
  const v = nameTween.vars;
  assert.equal(v.opacity, 0);
  assert.equal(v.y, 34);
  assert.equal(v.scale, 0.82);
  assert.equal(v.transformOrigin, "50% 100%");
  assert.equal(v.stagger, 0.055);
  assert.equal(v.ease, "dream-jelly");
  assert.equal(v.clearProps, "opacity,transform");
  assert.equal(v.rotation(0), -4);
  assert.equal(v.rotation(1), 4);
  assert.ok(!calls.tlFrom.some((c) => c.target === f.name), "parent .hero-name must not be animated when split");
  assert.equal(calls.set.length, 2);
  assert.equal(JSON.stringify(calls.set[0].vars), JSON.stringify({ drawSVG: "0%" }));
  assert.equal(JSON.stringify(calls.set[1].vars), JSON.stringify({ drawSVG: "0%" }));
  const pathTweens = calls.tlTo.filter((c) => c.vars.drawSVG === "100%");
  assert.equal(pathTweens.length, 2);
  assert.equal(pathTweens[0].pos, 0.66);
  assert.equal(pathTweens[1].pos, 0.78);
  assert.ok(!calls.set.some((c) => c.vars.strokeDasharray), "no manual dash when DrawSVG present");
});

test("heroIntro without SplitText/DrawSVG keeps whole-name tween and dashoffset drawing", () => {
  const { M, calls } = loadMotion({ missingSplit: true, missingDraw: true });
  const f = fakeHero();
  M.heroIntro(f.hero);
  assert.equal(calls.splits.length, 0);
  const nameTween = calls.tlFrom.find((c) => c.target === f.name);
  assert.ok(nameTween, "missing whole-name fallback tween");
  assert.equal(nameTween.pos, 0.24);
  assert.equal(calls.tlTo.filter((c) => c.vars.drawSVG).length, 0);
  const dashSets = calls.set.filter((c) => c.vars.strokeDasharray === 200 || c.vars.strokeDasharray === 160);
  assert.equal(dashSets.length, 2);
  const dashTweens = calls.tlTo.filter((c) => c.vars.strokeDashoffset === 0);
  assert.equal(dashTweens.length, 2);
  assert.equal(dashTweens[0].pos, 0.66);
  assert.equal(dashTweens[1].pos, 0.78);
});

test("heroIntro no-ops under reduced-motion", () => {
  const { M, calls } = loadMotion({ reduced: true });
  const f = fakeHero();
  assert.doesNotThrow(() => M.heroIntro(f.hero));
  assert.equal(calls.splits.length, 0);
  assert.equal(calls.tlFrom.length, 0);
  assert.equal(calls.tlTo.length, 0);
  assert.equal(calls.set.length, 0);
});
