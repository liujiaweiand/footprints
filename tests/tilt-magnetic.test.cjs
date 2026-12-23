const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const j = (v) => JSON.stringify(v);

/* ── motion.js tilt / magnetic / viewEnter（vm 中立桩，不依赖 CDN） ───── */
function loadMotion(opts) {
  const o = opts || {};
  const state = { tweening: false };
  const calls = {
    quickTo: [],
    to: [],
    set: [],
    from: [],
    fromTo: [],
    killTweensOf: [],
  };
  const gsap = {
    to(target, vars) { calls.to.push({ target, vars }); return { kill() {} }; },
    set(target, vars) { calls.set.push({ target, vars }); },
    from(target, vars) { calls.from.push({ target, vars }); },
    fromTo(target, fromVars, toVars) { calls.fromTo.push({ target, fromVars, toVars }); },
    killTweensOf(target, props) { calls.killTweensOf.push({ target, props }); },
    isTweening() { return state.tweening; },
    getTweensOf() { return state.tweens || []; },
    registerPlugin() {},
    globalTimeline: { getChildren() { return []; } },
  };
  if (!o.noQuickTo) {
    gsap.quickTo = function (target, property, vars) {
      const rec = { target, property, vars, values: [] };
      const callbacks = {};
      const fn = function (value) { rec.values.push(value); };
      fn.tween = {
        eventCallback(name, cb) { callbacks[name] = cb; },
        complete() { if (callbacks.onComplete) callbacks.onComplete(); },
      };
      rec.fn = fn;
      calls.quickTo.push(rec);
      return fn;
    };
  }
  const ScrollTrigger = {
    update() {},
    config() {},
    getAll() { return []; },
    refresh() {},
  };
  const bodyClassList = (function () {
    const set = {};
    return {
      add(name) { set[name] = true; },
      remove(name) { delete set[name]; },
      contains(name) { return !!set[name]; },
    };
  })();
  const sandbox = {
    gsap,
    ScrollTrigger,
    document: { body: { classList: bodyClassList } },
    matchMedia(query) {
      if (query.indexOf("prefers-reduced-motion") !== -1) return { matches: !!o.reduced };
      if (query.indexOf("hover: hover") !== -1) return { matches: o.fine !== false };
      if (query.indexOf("min-width: 900px") !== -1) return { matches: true };
      return { matches: false };
    },
  };
  sandbox.window = sandbox;
  vm.runInNewContext(read("js/motion.js"), sandbox);
  return { M: sandbox.FootprintsMotion, calls, sandbox, state, bodyClassList };
}

function fakeEl(opts) {
  const o = opts || {};
  const listeners = {};
  const styleProps = {};
  if (o.tilt) styleProps["--tilt"] = o.tilt;
  const classes = {};
  const style = {
    transform: "",
    getPropertyValue(name) { return styleProps[name] || ""; },
    setProperty(name, val) { styleProps[name] = val; },
    removeProperty(name) {
      if (name === "transform") style.transform = "";
      else delete styleProps[name];
    },
  };
  return {
    nodeType: 1,
    dataset: {},
    style,
    __styleProps: styleProps,
    __listeners: listeners,
    classList: {
      add(name) { classes[name] = true; },
      remove(name) { delete classes[name]; },
      contains(name) { return !!classes[name]; },
    },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener(type, fn) {
      const list = listeners[type] || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    dispatch(type, ev) { (listeners[type] || []).slice().forEach((fn) => fn(ev || {})); },
    listenCount(type) { return (listeners[type] || []).length; },
    getBoundingClientRect() { return o.rect || { left: 100, top: 100, width: 200, height: 100 }; },
  };
}

const TILT_MQ = "(hover: hover) and (pointer: fine)";

test("tilt guards: null, reduced-motion, coarse pointer, missing quickTo -> no binding, no has-tilt", () => {
  const cases = [
    [{}, "null-el"],
    [{ reduced: true }, "reduced"],
    [{ fine: false }, "coarse"],
    [{ noQuickTo: true }, "no-quickTo"],
  ];
  for (const [opts, label] of cases) {
    const { M, calls, bodyClassList } = loadMotion(opts);
    const el = fakeEl({ tilt: "4deg" });
    assert.doesNotThrow(() => M.tilt(label === "null-el" ? null : el));
    assert.equal(el.listenCount("pointermove"), 0, label);
    assert.equal(el.listenCount("pointerleave"), 0, label);
    assert.equal(el.listenCount("blur"), 0, label);
    assert.equal(el.dataset.tiltBound === "1", false, label);
    assert.equal(bodyClassList.contains("has-tilt"), false, label);
    assert.equal(calls.set.length + calls.quickTo.length, 0, label);
  }
});

test("tilt adds has-tilt once, is idempotent per element, and drives 3D rotation from pointer position", () => {
  const { M, calls, bodyClassList } = loadMotion({});
  const el = fakeEl({ tilt: "4deg", rect: { left: 100, top: 100, width: 200, height: 100 } });
  M.tilt(el);
  M.tilt(el);
  assert.equal(bodyClassList.contains("has-tilt"), true);
  assert.equal(el.dataset.tiltBound, "1");
  assert.equal(el.listenCount("pointermove"), 1);
  assert.equal(el.listenCount("pointerleave"), 1);
  assert.equal(el.listenCount("blur"), 1);

  /* center-right edge: nx = 1, ny = 0 -> rotationY 9, rotationX 0 */
  el.dispatch("pointermove", { clientX: 300, clientY: 150 });
  assert.equal(el.classList.contains("is-tilting"), true);
  assert.equal(el.__styleProps["--glare-x"], "100.0%");
  assert.equal(el.__styleProps["--glare-y"], "50.0%");
  assert.equal(j(calls.set[0].vars), j({ transformPerspective: 900 }));
  const byProp = (name) => calls.quickTo.find((q) => q.property === name);
  assert.equal(byProp("rotationY").values[0], 9);
  assert.equal(Math.abs(byProp("rotationX").values[0]), 0);
  assert.equal(byProp("y").values[0], -8);
  /* GSAP quickTo 不支持 "scale" 别名，拆成 scaleX / scaleY 同步驱动 */
  assert.equal(byProp("scale"), undefined, "no unsupported quickTo('scale')");
  assert.equal(byProp("scaleX").values[0], 1.05);
  assert.equal(byProp("scaleY").values[0], 1.05);
  assert.equal(byProp("scaleX").vars.duration, 0.45);
  assert.equal(byProp("scaleY").vars.ease, "power2.out");
  assert.equal(byProp("rotation").values[0], -4);
  assert.equal(byProp("rotationY").vars.duration, 0.45);
  assert.equal(byProp("rotationY").vars.ease, "power2.out");
  /* rotation 必须最后创建（渲染顺序最后），onComplete 清 transform 时才不会
     有其它归零属性还在途中 */
  assert.equal(calls.quickTo[calls.quickTo.length - 1].property, "rotation");

  /* top-left corner: nx = -1, ny = -1 -> rotationY -9, rotationX 9, glare 0%/0% */
  el.dispatch("pointermove", { clientX: 100, clientY: 100 });
  assert.equal(byProp("rotationY").values[1], -9);
  assert.equal(byProp("rotationX").values[1], 9);
  assert.equal(el.__styleProps["--glare-x"], "0.0%");
  assert.equal(el.__styleProps["--glare-y"], "0.0%");

  /* pointer outside element clamps to [-1, 1] */
  el.dispatch("pointermove", { clientX: 5000, clientY: -5000 });
  assert.equal(byProp("rotationY").values[2], 9);
  assert.equal(byProp("rotationX").values[2], 9);
});

test("tilt ignores pointermove while reveal is tweening, and pointerleave resets then clears transform", () => {
  const { M, calls, state, bodyClassList } = loadMotion({});
  const el = fakeEl({ tilt: "6deg" });
  M.tilt(el);
  state.tweening = true;
  el.dispatch("pointermove", { clientX: 200, clientY: 150 });
  assert.equal(el.classList.contains("is-tilting"), false);
  assert.equal(calls.quickTo.length, 0);
  el.dispatch("pointerleave", {});
  assert.equal(calls.to.length, 0, "leave during reveal must not fight reveal tween");

  state.tweening = false;
  el.dispatch("pointermove", { clientX: 200, clientY: 150 });
  assert.equal(el.classList.contains("is-tilting"), true);
  /* re-engage during settling is allowed even though our own tweens are running */
  state.tweening = true;
  el.dispatch("pointerleave", {});
  assert.equal(el.classList.contains("is-tilting"), false);
  const byProp = (name) => calls.quickTo.find((q) => q.property === name);
  assert.equal(byProp("rotationX").values[byProp("rotationX").values.length - 1], 0);
  assert.equal(byProp("rotationY").values[byProp("rotationY").values.length - 1], 0);
  assert.equal(byProp("y").values[byProp("y").values.length - 1], 0);
  assert.equal(byProp("scaleX").values[byProp("scaleX").values.length - 1], 1);
  assert.equal(byProp("scaleY").values[byProp("scaleY").values.length - 1], 1);
  assert.equal(byProp("rotation").values[byProp("rotation").values.length - 1], 0);
  /* when the quickTo settle tween completes, inline transform is cleared */
  byProp("rotation").fn.tween.complete();
  const lastSet = calls.set[calls.set.length - 1];
  assert.equal(lastSet.target, el);
  assert.equal(j(lastSet.vars), j({ clearProps: "transform" }));

  /* entering again re-applies transformPerspective (cleared by reveal/settle) */
  state.tweening = false;
  const setCount = calls.set.length;
  el.dispatch("pointermove", { clientX: 200, clientY: 150 });
  assert.equal(calls.set.length, setCount + 1);
  assert.equal(j(calls.set[calls.set.length - 1].vars), j({ transformPerspective: 900 }));
});

test("tilt ignores pointermove for a reveal tween that is still pending (created this tick, isTweening not yet true)", () => {
  const { M, calls, state, bodyClassList } = loadMotion({});
  const el = fakeEl({ tilt: "4deg" });
  M.tilt(el);
  /* gsap.from() just created the reveal tween: getTweensOf lists it, but the
     ticker has not rendered/activated it yet so isTweening() returns false */
  state.tweening = false;
  state.tweens = [{}];
  el.dispatch("pointermove", { clientX: 200, clientY: 150 });
  assert.equal(el.classList.contains("is-tilting"), false);
  assert.equal(calls.quickTo.length, 0);
  assert.equal(calls.set.length, 0);
  el.dispatch("pointerleave", {});
  assert.equal(calls.to.length, 0);
  /* once the reveal tween is gone the same move engages normally */
  state.tweens = [];
  el.dispatch("pointermove", { clientX: 200, clientY: 150 });
  assert.equal(el.classList.contains("is-tilting"), true);
  assert.equal(calls.quickTo.length, 6);
  assert.equal(bodyClassList.contains("has-tilt"), true);
});

test("killAll removes tilt listeners, resets the bound flag and clears has-tilt when none remain", () => {
  const { M, calls, bodyClassList } = loadMotion({});
  const a = fakeEl({ tilt: "3deg" });
  const b = fakeEl({ tilt: "-3deg" });
  M.tilt(a);
  M.tilt(b);
  assert.equal(bodyClassList.contains("has-tilt"), true);
  M.killAll();
  assert.equal(a.listenCount("pointermove") + a.listenCount("pointerleave") + a.listenCount("blur"), 0);
  assert.equal(a.dataset.tiltBound, "");
  assert.equal(a.classList.contains("is-tilting"), false);
  assert.equal(b.dataset.tiltBound, "");
  assert.equal(bodyClassList.contains("has-tilt"), false);
  assert.ok(calls.set.some((c) => c.target === a && c.vars.clearProps === "transform"));

  /* after cleanup the element can be bound again (view re-render) */
  M.tilt(a);
  assert.equal(a.dataset.tiltBound, "1");
  assert.equal(bodyClassList.contains("has-tilt"), true);
});

test("magnetic guards and clamp math", () => {
  for (const [opts, label] of [[{ reduced: true }, "reduced"], [{ fine: false }, "coarse"], [{ noQuickTo: true }, "no-quickTo"]]) {
    const { M, calls } = loadMotion(opts);
    const el = fakeEl({});
    M.magnetic(el);
    assert.equal(el.listenCount("pointermove"), 0, label);
    assert.equal(calls.quickTo.length, 0, label);
  }

  const { M, calls } = loadMotion({});
  const el = fakeEl({ rect: { left: 0, top: 0, width: 100, height: 100 } });
  M.magnetic(el);
  M.magnetic(el);
  assert.equal(el.listenCount("pointermove"), 1);
  assert.equal(el.dataset.magneticBound, "1");

  /* center is (50, 50); dx = -10, dy = -10 -> x = -2.5, y = -3 */
  el.dispatch("pointermove", { clientX: 40, clientY: 40 });
  const qx = calls.quickTo.find((q) => q.property === "x");
  const qy = calls.quickTo.find((q) => q.property === "y");
  assert.equal(qx.values[0], -2.5);
  assert.equal(qy.values[0], -3);
  assert.equal(qx.vars.duration, 0.3);

  /* far pointer clamps to ±8 */
  el.dispatch("pointermove", { clientX: -5000, clientY: 5000 });
  assert.equal(qx.values[1], -8);
  assert.equal(qy.values[1], 8);
  el.dispatch("pointermove", { clientX: 9000, clientY: -9000 });
  assert.equal(qx.values[2], 8);
  assert.equal(qy.values[2], -8);
});

test("magnetic keeps following pointer while its own quickTo tween is active; only idle foreign tweens block", () => {
  const { M, calls, state } = loadMotion({});
  const el = fakeEl({ rect: { left: 0, top: 0, width: 100, height: 100 } });
  M.magnetic(el);

  /* idle + foreign tween on the element (e.g. reveal / viewEnter): ignored */
  state.tweening = true;
  el.dispatch("pointermove", { clientX: 54, clientY: 52 }); /* dx=4, dy=2 -> x=1, y=0.6 */
  assert.equal(calls.quickTo.length, 0);
  assert.equal(el.dataset.magneticBound, "1");

  /* foreign tween over: first accepted move engages and starts quickTo */
  state.tweening = false;
  el.dispatch("pointermove", { clientX: 54, clientY: 52 });
  const qx = calls.quickTo.find((q) => q.property === "x");
  const qy = calls.quickTo.find((q) => q.property === "y");
  assert.equal(qx.values.length, 1);
  assert.equal(qx.values[0], 1);
  assert.equal(qy.values[0], 0.6);
  const killAfterEngage = calls.killTweensOf.length;

  /* the 0.3s quickTo tween itself counts as "tweening" the element: a second
     move at +60px / +40px during it must still retarget x/y (clamped ±8) */
  state.tweening = true;
  el.dispatch("pointermove", { clientX: 160, clientY: 140 });
  assert.equal(qx.values.length, 2);
  assert.equal(qx.values[1], 8);
  assert.equal(qy.values[1], 8);
  /* still the same quickTo pair: engaged moves never rebuild / kill tweens */
  assert.equal(calls.quickTo.filter((q) => q.property === "x").length, 1);
  assert.equal(calls.killTweensOf.length, killAfterEngage);

  /* a move back inside the dead zone keeps tracking (same tween, new target) */
  el.dispatch("pointermove", { clientX: 65, clientY: 45 }); /* dx=15 -> 3.75; dy=-5 -> -1.5 */
  assert.equal(qx.values[2], 3.75);
  assert.equal(qy.values[2], -1.5);

  /* after leave, the elastic return owns the element (settling): moves pass
     again, kill the return and rebuild quickTo with the new clamped target */
  el.dispatch("pointerleave", {});
  el.dispatch("pointermove", { clientX: 160, clientY: 140 });
  assert.ok(calls.killTweensOf.some((k) => k.target === el && k.props === "x,y"));
  const qxNew = calls.quickTo.filter((q) => q.property === "x")[1];
  const qyNew = calls.quickTo.filter((q) => q.property === "y")[1];
  assert.ok(qxNew && qyNew, "quickTo rebuilt after re-enter");
  assert.equal(qxNew.values[0], 8);
  assert.equal(qyNew.values[0], 8);
});

test("magnetic leaves with elastic return, clears transform on complete, and cleans up on killAll", () => {
  const { M, calls, state } = loadMotion({});
  const el = fakeEl({ rect: { left: 0, top: 0, width: 100, height: 100 } });
  M.magnetic(el);
  el.dispatch("pointermove", { clientX: 60, clientY: 50 });
  const xTarget = calls.quickTo.find((q) => q.property === "x").values[0];
  assert.equal(xTarget, 2.5);

  /* re-enter while elastic return is running kills the return and rebuilds quickTo */
  el.dispatch("pointerleave", {});
  assert.equal(calls.to.length, 1);
  assert.equal(
    j({ x: calls.to[0].vars.x, y: calls.to[0].vars.y, duration: calls.to[0].vars.duration, ease: calls.to[0].vars.ease, overwrite: calls.to[0].vars.overwrite }),
    j({ x: 0, y: 0, duration: 0.55, ease: "elastic.out(1, 0.45)", overwrite: true })
  );
  state.tweening = true; /* elastic return tween running */
  el.dispatch("pointermove", { clientX: 60, clientY: 50 });
  assert.ok(calls.killTweensOf.some((k) => k.target === el && k.props === "x,y"));
  assert.equal(calls.quickTo.filter((q) => q.property === "x").length, 2);
  assert.equal(calls.quickTo.filter((q) => q.property === "x")[1].values[0], 2.5);

  /* leave again then complete the return tween -> clearProps x,y */
  state.tweening = false;
  el.dispatch("pointerleave", {});
  const lastTo = calls.to[calls.to.length - 1];
  assert.equal(typeof lastTo.vars.onComplete, "function");
  lastTo.vars.onComplete();
  const cleared = calls.set[calls.set.length - 1];
  assert.equal(cleared.target, el);
  assert.equal(j(cleared.vars), j({ clearProps: "x,y" }));

  /* killAll removes listeners, resets flag and clears x/y */
  M.killAll();
  assert.equal(el.listenCount("pointermove") + el.listenCount("pointerleave") + el.listenCount("blur"), 0);
  assert.equal(el.dataset.magneticBound, "");
  assert.ok(calls.set.some((c) => c.target === el && c.vars.clearProps === "x,y"));
});

test("viewEnter keeps kids stagger and adds a rotateY depth tween on the view root", () => {
  const { M, calls } = loadMotion({});
  const kid = { nodeType: 1 };
  const rootEl = { nodeType: 1, id: "view-settings", children: [kid] };
  M.viewEnter(rootEl);
  assert.equal(calls.from.length, 1);
  assert.equal(calls.from[0].target[0], kid);
  assert.equal(calls.from[0].vars.opacity, 0);
  assert.equal(calls.from[0].vars.y, 16);
  assert.equal(calls.from[0].vars.stagger, 0.05);
  assert.equal(calls.from[0].vars.clearProps, "opacity,transform");
  assert.equal(calls.fromTo.length, 1);
  const depth = calls.fromTo[0];
  assert.equal(depth.target, rootEl);
  assert.equal(j(depth.fromVars), j({ rotateY: -2.5, transformPerspective: 1200 }));
  assert.equal(depth.toVars.rotateY, 0);
  assert.equal(depth.toVars.duration, 0.6);
  assert.equal(depth.toVars.ease, "power3.out");
  assert.equal(depth.toVars.clearProps, "transform");
  assert.ok(calls.killTweensOf.some((k) => k.target === rootEl), "stale root tween killed on re-entry");
  assert.ok(calls.set.some((c) => c.target === rootEl && c.vars.clearProps === "transform"));
  /* killAll()/打断时 onInterrupt 清掉根元素残留（否则隐藏视图留着矩阵） */
  assert.equal(typeof depth.toVars.onInterrupt, "function");
  const setBefore = calls.set.length;
  depth.toVars.onInterrupt();
  assert.equal(calls.set.length, setBefore + 1);
  assert.equal(calls.set[calls.set.length - 1].target, rootEl);
  assert.equal(j(calls.set[calls.set.length - 1].vars), j({ clearProps: "transform" }));

  /* 快速重入：第二次调用杀掉并重新开始 */
  M.viewEnter(rootEl);
  assert.equal(calls.fromTo.length, 2);
  assert.equal(calls.killTweensOf.filter((k) => k.target === rootEl).length, 2);

  /* #view-home 永不参与根元素 rotateY / transform：pin 舞台的 fixed 定位
     依赖 #view-home 不作为包含块（启动加载态也会调一次 viewEnter） */
  const home = { nodeType: 1, id: "view-home", children: [kid] };
  const fromToBefore = calls.fromTo.length;
  const rootKillsBefore = calls.killTweensOf.filter((k) => k.target === home).length;
  const rootSetsBefore = calls.set.filter((c) => c.target === home).length;
  M.viewEnter(home);
  assert.equal(calls.from.length, 3, "home kids still get the stagger reveal");
  assert.equal(calls.from[calls.from.length - 1].target[0], kid);
  assert.equal(calls.fromTo.length, fromToBefore, "no root rotateY tween on #view-home");
  assert.equal(calls.killTweensOf.filter((k) => k.target === home).length, rootKillsBefore);
  assert.equal(calls.set.filter((c) => c.target === home).length, rootSetsBefore);

  /* reduced motion: nothing runs */
  const rm = loadMotion({ reduced: true });
  rm.M.viewEnter(rootEl);
  rm.M.viewEnter(home);
  assert.equal(rm.calls.fromTo.length, 0);
  assert.equal(rm.calls.from.length, 0);
});

test("motion.css removes transform from magnetic-bound button transitions without has-tilt scoping", () => {
  const css = read("css/motion.css");
  const m = /(^|\n)\[data-magnetic-bound="1"\]\s*\{([^}]*)\}/.exec(css);
  assert.ok(m, "unscoped [data-magnetic-bound=\"1\"] rule present");
  const body = m[2];
  assert.match(body, /transition\s*:/);
  assert.doesNotMatch(body, /transform/, "GSAP-driven transform must not be CSS-transitioned");
  for (const prop of ["box-shadow", "background-color", "border-color", "filter"]) {
    assert.match(body, new RegExp(prop + "\\s+\\.2s"), prop + " transition kept");
  }
  assert.doesNotMatch(css, /body\.has-tilt\s+\[data-magnetic-bound/, "login buttons bind without body.has-tilt");
  /* motion.js resets the dataset flag in cleanup, so the selector matches only bound buttons */
  assert.match(read("js/motion.js"), /el\.dataset\.magneticBound = "1";/);
  assert.match(read("js/motion.js"), /el\.dataset\.magneticBound = "";/);
});

test("motion.css scopes perspective away from #view-home and overrides hover sweep under has-tilt", () => {
  const css = read("css/motion.css");
  assert.match(css, /#view-timeline,\s*#view-gallery,\s*#view-diary,\s*#view-settings\s*\{\s*perspective:\s*1200px;/);
  assert.doesNotMatch(css, /(^|\n)\s*\.view\s*\{[^}]*perspective/, "generic .view perspective would break the fixed pin stage");
  assert.doesNotMatch(css, /#view-home\s*\{[^}]*perspective/);
  assert.match(css, /body\.has-tilt \.pola-btn \{\s*transition:\s*none;\s*\}/);
  assert.match(css, /body\.has-tilt \.pola-btn:hover \{\s*transform:\s*none;\s*\}/);
  assert.match(css, /body\.has-tilt \.pola::after \{[^}]*radial-gradient\(circle at var\(--glare-x, 50%\) var\(--glare-y, 50%\)/);
  assert.match(css, /body\.has-tilt \.pola-btn\.is-tilting \.pola::after \{[^}]*opacity:\s*1/);
  /* app wiring present */
  const app = read("js/app.js");
  assert.match(app, /root\.querySelectorAll\("\.pola-btn"\)\.forEach\(function \(el\) \{ M\.tilt\(el\); \}\);/);
  assert.match(app, /root\.querySelectorAll\("\.btn\.primary"\)\.forEach\(function \(el\) \{ M\.magnetic\(el\); \}\);/);
  assert.match(app, /loginView\.querySelectorAll\("\.btn\.primary"\)\.forEach\(function \(el\) \{ M\.magnetic\(el\); \}\);/);
});
