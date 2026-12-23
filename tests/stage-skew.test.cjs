const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

/* ── motion.js milestonesStory / wallSkew / cleanups（vm 中立桩） ───────── */
function loadMotion(opts) {
  const o = opts || {};
  const calls = {
    register: [],
    timelines: [],
    from: [],
    fromTo: [],
    to: [],
    set: [],
    stCreate: [],
    mmAdd: [],
    stKilled: 0,
    tlKilled: 0,
  };
  let mmReverts = 0;
  const gsap = {
    to(target, vars) { calls.to.push({ target, vars }); },
    set(target, vars) { calls.set.push({ target, vars }); },
    registerPlugin(plugin) { calls.register.push(plugin && plugin.__name); },
    timeline(vars) {
      if (o.timelineThrows) throw new Error("timeline boom");
      const tl = {
        vars,
        from(target, fromVars, pos) {
          if (o.tweenThrows) throw new Error("tween boom");
          calls.from.push({ inline: true, target, vars: fromVars, pos });
        },
        fromTo(target, fromVars, toVars, pos) {
          if (o.tweenThrows) throw new Error("tween boom");
          calls.fromTo.push({ inline: true, target, fromVars, toVars, pos });
        },
        to() {},
        kill() { calls.tlKilled += 1; },
      };
      calls.timelines.push(tl);
      return tl;
    },
    from(target, vars) { calls.from.push({ target, vars }); },
    fromTo(target, fromVars, toVars) { calls.fromTo.push({ target, fromVars, toVars }); },
    globalTimeline: { getChildren() { return []; } },
  };
  if (!o.noMatchMedia) {
    gsap.matchMedia = function () {
      const cleanups = [];
      return {
        add(query, fn) {
          calls.mmAdd.push({ query, fn });
          if (!o.narrow) {
            const cleanup = fn();
            if (typeof cleanup === "function") cleanups.push(cleanup);
          }
          return this;
        },
        revert() {
          mmReverts += 1;
          cleanups.splice(0).forEach((fn) => fn());
        },
      };
    };
  }
  const ScrollTrigger = {
    update() {},
    config() {},
    getAll() { return []; },
    refresh() {},
    create(vars) {
      calls.stCreate.push(vars);
      return { kill() { calls.stKilled += 1; } };
    },
  };
  const sandbox = {
    gsap,
    ScrollTrigger,
    innerHeight: 800,
    setTimeout,
    clearTimeout,
    matchMedia(query) {
      if (query.indexOf("prefers-reduced-motion") !== -1) return { matches: !!o.reduced };
      if (query.indexOf("min-width: 900px") !== -1) return { matches: !o.narrow };
      return { matches: false };
    },
  };
  if (!o.missingDraw) sandbox.DrawSVGPlugin = { __name: "DrawSVGPlugin" };
  if (!o.noComputed) {
    sandbox.getComputedStyle = function (el) {
      if (el && el.__computed) return el.__computed;
      return { paddingTop: "0px", marginTop: "0px", marginBottom: "0px", bottom: "0px" };
    };
  }
  sandbox.window = sandbox;
  vm.runInNewContext(read("js/motion.js"), sandbox);
  return { M: sandbox.FootprintsMotion, calls, sandbox, mmReverts: () => mmReverts };
}

function fakeClassList() {
  const set = {};
  return {
    add(name) { set[name] = true; },
    remove(name) { delete set[name]; },
    contains(name) { return !!set[name]; },
  };
}

function fakeMilestones(opts) {
  const o = opts || {};
  const wrap = { nodeType: 1, offsetHeight: o.wrapH != null ? o.wrapH : 1200 };
  const head = {
    nodeType: 1,
    offsetHeight: o.headH != null ? o.headH : 134,
    __computed: {
      marginTop: o.marginTop != null ? o.marginTop : "0px",
      marginBottom: o.marginBottom != null ? o.marginBottom : "46px",
    },
  };
  const pathEl = { nodeType: 1 };
  const next = { nodeType: 1 };
  const cards = Array.from({ length: o.cards != null ? o.cards : 3 }, () => ({ nodeType: 1 }));
  const section = {
    nodeType: 1,
    id: "chapter-milestones",
    classList: fakeClassList(),
    __computed: { paddingTop: o.paddingTop != null ? o.paddingTop : "112px" },
    querySelector(sel) {
      if (sel === ".mile-path-wrap") return wrap;
      if (sel === ".section-head") return head;
      if (sel === ".mile-path-line") return o.noPath ? null : pathEl;
      if (sel === ".mile-next") return o.noNext ? null : next;
      return null;
    },
    querySelectorAll(sel) { return sel === ".mile-card" ? cards : []; },
  };
  const rootEl = {
    nodeType: 1,
    id: "view-home",
    querySelector(sel) { return sel === "#chapter-milestones" ? section : null; },
  };
  return { rootEl, section, wrap, head, pathEl, next, cards };
}

const MQ = "(min-width: 900px) and (pointer: fine)";

test("milestonesStory guards return false without touching elements (no hidden state)", () => {
  const cases = [
    [{}, null, null],
    [{ narrow: true }, { cards: 3 }, "narrow"],
    [{}, { cards: 1 }, "cards<2"],
    [{ reduced: true }, { cards: 3 }, "reduced"],
    [{ missingDraw: true }, { cards: 3 }, "missingDraw"],
    [{ noMatchMedia: true }, { cards: 3 }, "noMatchMedia"],
    [{}, { cards: 3 }, "no section"],
  ];
  for (const [opts, dom, label] of cases) {
    const { M, calls } = loadMotion(opts);
    const f = dom ? fakeMilestones(dom) : null;
    const rootEl = f ? f.rootEl : null;
    const target = label === "no section" ? { id: "view-other", querySelector() { return null; } } : rootEl;
    assert.equal(M.milestonesStory(target), false, label);
    assert.equal(calls.timelines.length, 0, "no timeline " + label);
    assert.equal(calls.from.length + calls.fromTo.length + calls.set.length, 0, "no tween " + label);
    assert.equal(calls.mmAdd.length, 0, "no mm.add " + label);
    if (f) assert.equal(f.section.classList.contains("has-mile-stage"), false, "no story class " + label);
  }
});

test("milestonesStory setup builds the pinned timeline and returns true when matching", () => {
  const { M, calls, mmReverts } = loadMotion({});
  const f = fakeMilestones({ wrapH: 1200, headH: 134, cards: 3 });
  assert.equal(M.milestonesStory(f.rootEl), true);
  assert.equal(calls.mmAdd.length, 1);
  assert.equal(calls.mmAdd[0].query, MQ);
  assert.equal(f.section.classList.contains("has-mile-stage"), true);
  assert.equal(calls.timelines.length, 1);
  const st = calls.timelines[0].vars.scrollTrigger;
  assert.equal(st.trigger, f.section);
  assert.equal(st.pin, true);
  assert.equal(st.start, "top top");
  assert.equal(st.invalidateOnRefresh, true);
  assert.equal(st.scrub, 0.8);
  assert.equal(st.anticipatePin, 1);
  assert.equal(st.toggleClass, "is-pinned-stage");
  assert.equal(typeof st.end, "function");
  /* wrapTopOffset = paddingTop 112 + marginTop 0 + headH 134 + marginBottom 46 = 292
     shift = 292 + 1200 - (800 - 0) = 692 ; end = max(800*1.2, 692*1.1) = 960 */
  assert.equal(st.end(), "+=960");
  assert.equal(calls.fromTo.length, 3);
  const wrapTween = calls.fromTo[0];
  assert.equal(wrapTween.target, f.wrap);
  assert.equal(JSON.stringify(wrapTween.fromVars), JSON.stringify({ y: 0 }));
  assert.equal(wrapTween.toVars.y(), -692);
  assert.equal(wrapTween.toVars.ease, "none");
  assert.equal(wrapTween.toVars.duration, 0.7);
  assert.equal(wrapTween.pos, 0.25);
  const pathTween = calls.fromTo[1];
  assert.equal(pathTween.target, f.pathEl);
  assert.equal(pathTween.fromVars.drawSVG, "0%");
  assert.equal(pathTween.toVars.drawSVG, "100%");
  assert.equal(pathTween.toVars.ease, "none");
  assert.equal(pathTween.toVars.duration, 0.9);
  assert.equal(pathTween.pos, 0);
  const nextTween = calls.fromTo[2];
  assert.equal(nextTween.target, f.next);
  assert.equal(JSON.stringify(nextTween.fromVars), JSON.stringify({ opacity: 0, y: 26, scale: 0.9 }));
  assert.equal(JSON.stringify(nextTween.toVars), JSON.stringify({ opacity: 1, y: 0, scale: 1, duration: 0.25, ease: "back.out(1.45)" }));
  assert.equal(nextTween.pos, 0.75);
  assert.equal(calls.from.length, 1);
  const cardsTween = calls.from[0];
  assert.equal(cardsTween.target, f.cards);
  assert.equal(cardsTween.vars.opacity, 0);
  assert.equal(cardsTween.vars.y, 44);
  assert.equal(cardsTween.vars.stagger, 0.12);
  assert.equal(cardsTween.vars.duration, 0.45);
  assert.equal(cardsTween.vars.ease, "back.out(1.45)");
  assert.equal(cardsTween.pos, 0.08);
  assert.equal(cardsTween.vars.rotation(0), -5);
  assert.equal(cardsTween.vars.rotation(1), 5);
  /* cleanup via killAll reverts matchMedia and removes has-mile-stage */
  M.killAll();
  assert.equal(mmReverts(), 1);
  assert.equal(f.section.classList.contains("has-mile-stage"), false);
});

test("measureShift derives from computed padding/margins and is state-independent", () => {
  const { M, calls } = loadMotion({});
  /* 1024x768 responsive values: padding-top 9vw = 92.16, head margin-bottom 4vw = 40.96 */
  const f = fakeMilestones({ wrapH: 1200, headH: 134, paddingTop: "92.16px", marginBottom: "40.96px", cards: 3 });
  assert.equal(M.milestonesStory(f.rootEl), true);
  const st = calls.timelines[0].vars.scrollTrigger;
  const shift = 92.16 + 0 + 134 + 40.96 + 1200 - 800;
  assert.ok(Math.abs(calls.fromTo[0].toVars.y() + shift) < 1e-9);
  assert.equal(st.end(), "+=960");
  /* pinned stage uses the same clamp values as the unpinned layout: same numbers */
  f.section.__computed = { paddingTop: "92.16px" };
  f.head.__computed = { marginTop: "0px", marginBottom: "40.96px" };
  assert.ok(Math.abs(calls.fromTo[0].toVars.y() + shift) < 1e-9);

  /* no getComputedStyle available: falls back to 0 spacings without throwing */
  const noCs = loadMotion({ noComputed: true });
  const f2 = fakeMilestones({ wrapH: 1200, headH: 134, cards: 3 });
  assert.equal(noCs.M.milestonesStory(f2.rootEl), true);
  /* shift = 0 + 0 + 134 + 0 + 1200 - 800 = 534 */
  assert.equal(noCs.calls.fromTo[0].toVars.y(), -534);
});

test("milestonesStory setup is exception-safe: timeline throw removes class and returns false", () => {
  const { M, calls, mmReverts } = loadMotion({ timelineThrows: true });
  const f = fakeMilestones({ cards: 3 });
  let ret;
  assert.doesNotThrow(() => { ret = M.milestonesStory(f.rootEl); });
  assert.equal(ret, false);
  assert.equal(calls.timelines.length, 0);
  assert.equal(f.section.classList.contains("has-mile-stage"), false);
  /* mm.add ran and the cleanup was still registered; killAll reverts cleanly */
  assert.equal(calls.mmAdd.length, 1);
  assert.doesNotThrow(() => M.killAll());
  assert.equal(mmReverts(), 1);
  assert.equal(f.section.classList.contains("has-mile-stage"), false);
});

test("milestonesStory setup is exception-safe: tween throw kills the timeline and removes class", () => {
  const { M, calls, mmReverts } = loadMotion({ tweenThrows: true });
  const f = fakeMilestones({ cards: 3 });
  let ret;
  assert.doesNotThrow(() => { ret = M.milestonesStory(f.rootEl); });
  assert.equal(ret, false);
  assert.equal(calls.timelines.length, 1);
  assert.equal(calls.tlKilled, 1);
  assert.equal(f.section.classList.contains("has-mile-stage"), false);
  assert.equal(calls.mmAdd.length, 1);
  assert.doesNotThrow(() => M.killAll());
  assert.equal(mmReverts(), 1);
  assert.equal(f.section.classList.contains("has-mile-stage"), false);
});

test("milestonesStory tolerates missing path / next nodes and clamps negative shift to 0", () => {
  const { M, calls } = loadMotion({});
  const f = fakeMilestones({ wrapH: 300, headH: 134, cards: 2, noPath: true, noNext: true });
  assert.equal(M.milestonesStory(f.rootEl), true);
  assert.equal(calls.fromTo.length, 1, "only wrap tween when path and next are missing");
  assert.equal(calls.fromTo[0].target, f.wrap);
  assert.equal(Math.abs(calls.fromTo[0].toVars.y()), 0);
  assert.equal(calls.timelines[0].vars.scrollTrigger.end(), "+=960");
  assert.equal(calls.from.length, 1);
});

function fakeWall(opts) {
  const o = opts || {};
  const polas = o.noPolas ? [] : [{ nodeType: 1 }, { nodeType: 1 }];
  const wallGrid = { nodeType: 1 };
  const rootEl = {
    nodeType: 1,
    id: "view-home",
    querySelector(sel) { return sel === ".wall-grid" ? (o.noGrid ? null : wallGrid) : null; },
    querySelectorAll(sel) { return sel === ".wall-col .pola" ? polas : []; },
  };
  return { rootEl, wallGrid, polas };
}

test("wallSkew guards: no grid, no polaroids, narrow, reduced, missing matchMedia", () => {
  const cases = [
    [{}, { noGrid: true }],
    [{}, { noPolas: true }],
    [{ narrow: true }, {}],
    [{ reduced: true }, {}],
    [{ noMatchMedia: true }, {}],
  ];
  for (const [opts, dom] of cases) {
    const { M, calls } = loadMotion(opts);
    const f = fakeWall(dom);
    assert.doesNotThrow(() => M.wallSkew(f.rootEl));
    assert.equal(calls.stCreate.length, 0, JSON.stringify([opts, dom]));
    assert.equal(calls.to.length + calls.set.length, 0, JSON.stringify([opts, dom]));
  }
});

test("wallSkew maps scroll velocity to clamped skewY/scaleY and debounces settle", async () => {
  const { M, calls, mmReverts } = loadMotion({});
  const f = fakeWall({});
  M.wallSkew(f.rootEl);
  assert.equal(calls.mmAdd.length, 1);
  assert.equal(calls.mmAdd[0].query, MQ);
  assert.equal(calls.stCreate.length, 1);
  const st = calls.stCreate[0];
  assert.equal(st.trigger, f.wallGrid);
  assert.equal(st.start, "top bottom");
  assert.equal(st.end, "bottom top");
  assert.equal(typeof st.onUpdate, "function");

  st.onUpdate({ getVelocity: () => 2500 });
  assert.equal(calls.to.length, 1);
  assert.equal(calls.to[0].target, f.polas);
  assert.equal(JSON.stringify(calls.to[0].vars), JSON.stringify({ skewY: 2.5, scaleY: 1.02, duration: 0.15, ease: "power2.out", overwrite: true }));

  st.onUpdate({ getVelocity: () => -5000 });
  assert.equal(calls.to[1].vars.skewY, -2.5);
  assert.equal(calls.to[1].vars.scaleY, 1.02);

  st.onUpdate({ getVelocity: () => 1250 });
  assert.equal(calls.to[2].vars.skewY, 1.25);
  assert.equal(calls.to[2].vars.scaleY, 1.01);

  /* debounce: settle fires once 90ms after the last update */
  await new Promise((resolve) => setTimeout(resolve, 150));
  const settle = calls.to[calls.to.length - 1];
  assert.equal(JSON.stringify(settle.vars), JSON.stringify({ skewY: 0, scaleY: 1, duration: 0.6, ease: "power3.out", overwrite: true }));

  /* killAll runs the registered cleanup: mm.revert + clearProps on the polaroids */
  M.killAll();
  assert.equal(mmReverts(), 1);
  assert.equal(calls.stKilled, 1);
  const clear = calls.set[calls.set.length - 1];
  assert.equal(clear.target, f.polas);
  assert.equal(JSON.stringify(clear.vars), JSON.stringify({ clearProps: "transform" }));
});

test("killAll clears pending wall skew timer and runs cleanups even when GSAP becomes unavailable", async () => {
  const { M, calls, sandbox, mmReverts } = loadMotion({});
  const f = fakeWall({});
  M.wallSkew(f.rootEl);
  calls.stCreate[0].onUpdate({ getVelocity: () => 2000 });
  assert.equal(calls.to.length, 1);
  /* GSAP disappears before killAll (degraded teardown): cleanup must still run */
  delete sandbox.gsap;
  M.killAll();
  assert.equal(mmReverts(), 1);
  assert.equal(calls.stKilled, 1);
  const toCountAfterKill = calls.to.length;
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(calls.to.length, toCountAfterKill, "pending settle timer must be cleared by killAll");
  assert.equal(JSON.stringify(calls.set[calls.set.length - 1].vars), JSON.stringify({ clearProps: "transform" }));
});
