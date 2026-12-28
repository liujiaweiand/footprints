const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const j = (v) => JSON.stringify(v);

/* ── 轻量假 DOM：只实现 motion.js Task 7 用到的接口 ───────────────────── */
function createEnv(opts) {
  const o = opts || {};
  const calls = {
    flipGetState: [],
    flipFrom: [],
    fromTo: [],
    to: [],
    set: [],
    from: [],
    killed: [],
    killTweensOf: [],
    rafQueue: [],
    cancelledRaf: [],
    resizeListeners: [],
    timelineChildren: [],
  };
  let uid = 0;
  let rafSeq = 0;

  const doc = { _byId: {}, body: null, documentElement: null };

  function makeClassList(el) {
    const set = {};
    return {
      add(name) { set[name] = true; el._classes[name] = true; },
      remove(name) { delete set[name]; el._classes[name] = false; },
      contains(name) { return !!set[name]; },
      toggle(name, on) { if (on) this.add(name); else this.remove(name); },
    };
  }

  function makeEl(tag, spec) {
    const s = spec || {};
    const el = {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      id: s.id || "",
      className: s.className || "",
      _classes: {},
      children: [],
      parentNode: null,
      attributes: {},
      style: { visibility: "", minHeight: "", transform: "", animation: "" },
      dataset: {},
      isConnected: s.isConnected !== false,
      offsetLeft: s.offsetLeft || 0,
      offsetTop: s.offsetTop || 0,
      offsetWidth: s.offsetWidth || 0,
      offsetHeight: s.offsetHeight || 0,
      _rect: s.rect || { left: 0, top: 0, width: 0, height: 0 },
      _src: s.src || "",
      _queryMap: s.map || {},
      _querySelectorAll: s.selectorMap || {},
      textContent: "",
    };
    uid += 1;
    el.classList = makeClassList(el);
    el.getBoundingClientRect = () => Object.assign({}, el._rect);
    el.setAttribute = (k, v) => {
      el.attributes[k] = String(v);
      if (k === "src") el._src = String(v);
    };
    el.getAttribute = (k) => (Object.prototype.hasOwnProperty.call(el.attributes, k) ? el.attributes[k] : (k === "src" && el._src ? el._src : null));
    el.querySelector = (sel) => (Object.prototype.hasOwnProperty.call(el._queryMap, sel) ? el._queryMap[sel] : null);
    el.querySelectorAll = (sel) => el._querySelectorAll[sel] || [];
    el.appendChild = (child) => {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = el;
      el.children.push(child);
      if (child.id) doc._byId[child.id] = child;
      return child;
    };
    el.removeChild = (child) => {
      const i = el.children.indexOf(child);
      if (i >= 0) el.children.splice(i, 1);
      child.parentNode = null;
      if (child.id && doc._byId[child.id] === child) delete doc._byId[child.id];
      return child;
    };
    el.contains = (node) => {
      let cur = node;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentNode;
      }
      return false;
    };
    el._listeners = {};
    el.addEventListener = (name, fn) => {
      if (name === "resize" && el === doc) calls.resizeListeners.push(fn);
      (el._listeners[name] = el._listeners[name] || []).push(fn);
    };
    el.removeEventListener = (name, fn) => {
      const list = el._listeners[name];
      if (!list) return;
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    };
    Object.defineProperty(el, "src", {
      get() { return el._src; },
      set(v) { el._src = String(v); el.attributes.src = String(v); },
    });
    Object.defineProperty(el, "currentSrc", { get() { return el._src; } });
    return el;
  }

  doc.createElement = (tag) => makeEl(tag);
  doc.createElementNS = (ns, tag) => makeEl(tag);
  doc.getElementById = (id) => doc._byId[id] || null;
  doc.querySelectorAll = (sel) => {
    if (sel === ".lb-flight-clone") {
      return doc.body.children.filter((c) => c.className === "lb-flight-clone" || c.classList.contains("lb-flight-clone"));
    }
    return [];
  };
  doc.body = makeEl("body");
  doc.documentElement = makeEl("html");
  doc.documentElement.contains = (node) => doc.contains(node);
  doc.contains = (node) => {
    let cur = node;
    while (cur) {
      if (cur === doc.documentElement || cur === doc.body) return true;
      cur = cur.parentNode;
    }
    return false;
  };
  doc.body.parentNode = doc.documentElement;

  const gsap = {
    to(target, vars) {
      const rec = { target, vars };
      calls.to.push(rec);
      return { kill() { rec.killed = true; calls.killed.push(vars); } };
    },
    set(target, vars) { calls.set.push({ target, vars }); return {}; },
    killTweensOf(target) { calls.killTweensOf.push(target); return []; },
    from(target, vars) { calls.from.push({ target, vars }); return {}; },
    fromTo(target, fromVars, toVars) {
      const rec = { target, fromVars, toVars };
      calls.fromTo.push(rec);
      return { kill() { rec.killed = true; calls.killed.push(toVars); } };
    },
    registerPlugin() {},
    globalTimeline: { getChildren() { return calls.timelineChildren; } },
  };
  const ScrollTrigger = {
    update() {},
    config() {},
    getAll() { return []; },
    refresh() {},
    create() { return { kill() {} }; },
  };
  const sandbox = {
    gsap,
    ScrollTrigger,
    document: doc,
    matchMedia(query) {
      if (query.indexOf("prefers-reduced-motion") !== -1) return { matches: !!o.reduced };
      return { matches: false };
    },
    addEventListener(name, fn) {
      if (name === "resize") calls.resizeListeners.push(fn);
    },
    requestAnimationFrame(fn) {
      rafSeq += 1;
      const rec = { id: rafSeq, fn, cancelled: false };
      calls.rafQueue.push(rec);
      return rafSeq;
    },
    cancelAnimationFrame(id) {
      calls.cancelledRaf.push(id);
      calls.rafQueue.forEach((r) => { if (r.id === id) r.cancelled = true; });
    },
    setTimeout,
    clearTimeout,
  };
  if (!o.noFlip) {
    sandbox.Flip = {
      __name: "Flip",
      getState(targets) {
        const state = { __state: true, targets };
        calls.flipGetState.push({ targets, state });
        return state;
      },
      from(state, vars) {
        const tl = { __tl: true, vars };
        calls.flipFrom.push({ state, vars, tl });
        return tl;
      },
    };
  }
  sandbox.window = sandbox;
  vm.runInNewContext(read("js/motion.js"), sandbox);
  return { M: sandbox.FootprintsMotion, calls, sandbox, doc, makeEl };
}

function fakeRect(left, top, width, height) {
  return { left, top, width, height };
}

/* 执行当前排队的 rAF 回调（模拟下一帧）；已取消的回调跳过 */
function flushRaf(env) {
  const queue = env.calls.rafQueue.splice(0);
  queue.forEach((rec) => { if (!rec.cancelled) rec.fn(); });
}

/* 模拟缩略图落到 #lbImg 并解码完成：#lbImg 获得 src、固有尺寸与布局矩形 */
function loadLbImg(scene, opts) {
  const o = opts || {};
  const rect = o.rect || fakeRect(320, 120, 640, 520);
  scene.lbImg.src = o.src || "blob:thumb-1";
  scene.lbImg.naturalWidth = o.naturalWidth != null ? o.naturalWidth : 640;
  scene.lbImg.offsetWidth = o.offsetWidth != null ? o.offsetWidth : 0;
  scene.lbImg.offsetHeight = o.offsetHeight != null ? o.offsetHeight : 0;
  scene.lbImg._rect = rect;
}

/* 派发元素上的事件（如 #lbImg 的 load） */
function fireEl(el, name) {
  const list = el._listeners && el._listeners[name] ? el._listeners[name].slice() : [];
  list.forEach((fn) => fn({ type: name, target: el }));
}

/* 当前挂在元素上的 load 监听数量（检查挂载 / 解绑是否干净） */
function loadWatchCount(el) {
  return el._listeners && el._listeners.load ? el._listeners.load.length : 0;
}

/* 模拟 #lbImg.is-ready 的 lb-img-in scale(.985) 动画中帧矩形：布局盒 (w×h) 居中在 (cx, cy) */
function scaledRect(cx, cy, w, h, scale) {
  const s = scale == null ? 0.985 : scale;
  return fakeRect(cx - w * s / 2, cy - h * s / 2, w * s, h * s);
}

/* 搭一个最小观片器场景：lightbox（.open）/ lbFrame / lbImg + 触发按钮（含缩略图） */
function setupLightbox(env, opts) {
  const o = opts || {};
  const lightbox = env.makeEl("div", { id: "lightbox" });
  if (o.open !== false) lightbox.classList.add("open");
  const lbFrame = env.makeEl("figure", { id: "lbFrame", rect: o.frameRect || fakeRect(300, 100, 500, 400) });
  const lbImg = env.makeEl("img", { id: "lbImg", rect: o.imgRect || fakeRect(0, 0, 0, 0), src: o.lbImgSrc || "" });
  env.doc.body.appendChild(lightbox);
  env.doc.body.appendChild(lbFrame);
  env.doc.body.appendChild(lbImg);
  const thumb = env.makeEl("img", { src: o.thumbSrc || "blob:thumb-1", rect: o.thumbRect || fakeRect(80, 200, 120, 120) });
  const trigger = env.makeEl("button", { map: { img: thumb } });
  env.doc.body.appendChild(trigger);
  return { lightbox, lbFrame, lbImg, thumb, trigger };
}

test("capturePola / flipPola respect guards and pass the new DOM cards as Flip targets", () => {
  const env = createEnv({});
  const M = env.M;
  assert.equal(M.capturePola(null), null);
  assert.equal(M.capturePola({ querySelectorAll() { return []; } }), null);

  const cards = [{ nodeType: 1 }, { nodeType: 1 }];
  const root = { querySelectorAll(sel) { return sel === ".pola-btn[data-flip-id]" ? cards : []; } };
  const state = M.capturePola(root);
  assert.equal(env.calls.flipGetState.length, 1);
  assert.equal(env.calls.flipGetState[0].targets, cards);
  assert.equal(state.__state, true);

  M.flipPola(root, null);
  M.flipPola(null, state);
  assert.equal(env.calls.flipFrom.length, 0);

  const wall = { style: { minHeight: "" }, offsetHeight: 820 };
  root.querySelector = (sel) => (sel === ".gallery-wall" ? wall : null);
  const newCards = [{ nodeType: 1 }, { nodeType: 1 }, { nodeType: 1 }];
  root.querySelectorAll = (sel) => (sel === ".pola-btn[data-flip-id]" ? newCards : []);
  const tl = M.flipPola(root, state);
  assert.equal(tl.__tl, true);
  assert.equal(env.calls.flipFrom.length, 1);
  const rec = env.calls.flipFrom[0];
  assert.equal(rec.state, state);
  assert.equal(rec.vars.targets, newCards);
  assert.equal(rec.vars.duration, 0.55);
  assert.equal(rec.vars.ease, "power3.inOut");
  assert.equal(rec.vars.stagger, 0.012);
  assert.equal(rec.vars.absolute, true);
  assert.equal(rec.vars.prune, true);
  assert.equal(typeof rec.vars.onEnter, "function");
  /* absolute 飞行期间锁定墙高，complete 后释放 */
  assert.equal(wall.style.minHeight, "820px");
  rec.vars.onComplete();
  assert.equal(wall.style.minHeight, "");
  /* onEnter 返回新卡片的入场 tween */
  const enterTween = rec.vars.onEnter([{ nodeType: 1 }]);
  assert.ok(enterTween);
  assert.equal(env.calls.fromTo.length, 1);
});

test("capturePola / flipPola no-op without Flip or under reduced motion", () => {
  const env = createEnv({ noFlip: true });
  const root = { querySelectorAll() { return [{ nodeType: 1 }]; } };
  assert.equal(env.M.hasFlip(), false);
  assert.equal(env.M.capturePola(root), null);
  assert.doesNotThrow(() => env.M.flipPola(root, { __state: true }));

  const reduced = createEnv({ reduced: true });
  assert.equal(reduced.M.capturePola(root), null);
  assert.doesNotThrow(() => reduced.M.flipPola(root, { __state: true }));
  assert.doesNotThrow(() => reduced.M.lightboxFlyIn({ nodeType: 1 }));
  assert.doesNotThrow(() => reduced.M.lightboxFlyOut({ id: "lightbox" }));
  assert.doesNotThrow(() => reduced.M.moveDockPill());
  assert.equal(reduced.calls.flipFrom.length, 0);
  assert.equal(reduced.calls.fromTo.length, 0);
  assert.equal(reduced.calls.set.length, 0);
  assert.equal(reduced.doc.body.classList.contains("has-dock-pill"), false);
});

test("moveDockPill: guards, first-call set, later slide, immediate realign and debounced resize", async () => {
  const env = createEnv({});
  const M = env.M;
  const pill = env.makeEl("span");
  M.moveDockPill();
  assert.equal(env.doc.body.classList.contains("has-dock-pill"), false);
  assert.equal(env.calls.set.length, 0);

  /* 只有 aria-current、没有 .active 的按钮也能作为激活项 */
  const home = env.makeEl("button", { offsetLeft: 9, offsetTop: 7, offsetWidth: 64, offsetHeight: 54 });
  const active = env.makeEl("button", { offsetLeft: 165, offsetTop: 7, offsetWidth: 64, offsetHeight: 54 });
  active.classList.add("active");
  const nav = env.makeEl("nav", { id: "nav", map: { ".dock-pill": pill, "button.active": active } });
  env.doc.body.appendChild(nav);

  M.moveDockPill();
  assert.equal(env.doc.body.classList.contains("has-dock-pill"), true);
  assert.equal(env.calls.set.length, 1);
  assert.equal(env.calls.to.length, 0);
  assert.equal(j(env.calls.set[0].vars), j({ x: 165, y: 7, width: 64, height: 54, opacity: 1 }));
  assert.equal(env.calls.resizeListeners.length, 1);

  /* 第二次：滑动到新激活项（0.45s power3.out overwrite） */
  nav._queryMap["button.active"] = home;
  M.moveDockPill();
  assert.equal(env.calls.to.length, 1);
  assert.equal(env.calls.to[0].target, pill);
  const slideVars = env.calls.to[0].vars;
  assert.equal(slideVars.x, 9);
  assert.equal(slideVars.y, 7);
  assert.equal(slideVars.width, 64);
  assert.equal(slideVars.height, 54);
  assert.equal(slideVars.duration, 0.45);
  assert.equal(slideVars.ease, "power3.out");
  assert.equal(slideVars.overwrite, true);
  /* killAll 不会杀掉 dock 指示块的滑动 tween（其余全局 tween 照常结束） */
  const returned = [];
  const originalTo = env.sandbox.gsap.to;
  env.sandbox.gsap.to = function (target, vars) { const t = originalTo.call(this, target, vars); returned.push(t); return t; };
  M.moveDockPill();
  env.sandbox.gsap.to = originalTo;
  env.calls.timelineChildren = [{ kill() { this.killed = true; } }, returned[0]];
  M.killAll();
  assert.equal(env.calls.timelineChildren[0].killed, true);
  assert.equal(returned[0].killed, undefined);
  assert.equal(env.calls.resizeListeners.length, 1);

  /* immediate：直接 set 对齐（不滑动） */
  const beforeSet = env.calls.set.length;
  M.moveDockPill(true);
  assert.equal(env.calls.set.length, beforeSet + 1);
  assert.equal(env.calls.set[env.calls.set.length - 1].vars.x, 9);
  assert.equal(env.calls.set[env.calls.set.length - 1].vars.opacity, 1);
  assert.equal(env.calls.resizeListeners.length, 1);

  /* resize：100ms 去抖后立即对齐（真实计时器） */
  const beforeResizeSet = env.calls.set.length;
  env.calls.resizeListeners[0]();
  env.calls.resizeListeners[0]();
  assert.equal(env.calls.set.length, beforeResizeSet);
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(env.calls.set.length, beforeResizeSet + 1);
  assert.equal(env.calls.set[env.calls.set.length - 1].vars.x, 9);
});

test("moveDockPill skips zero-size (hidden dock) measurements without enabling the pill", async () => {
  const env = createEnv({});
  const pill = env.makeEl("span");
  const active = env.makeEl("button", { offsetLeft: 0, offsetTop: 0, offsetWidth: 0, offsetHeight: 0 });
  active.classList.add("active");
  const nav = env.makeEl("nav", { id: "nav", map: { ".dock-pill": pill, "button.active": active } });
  env.doc.body.appendChild(nav);
  env.M.moveDockPill();
  assert.equal(env.doc.body.classList.contains("has-dock-pill"), false);
  assert.equal(env.calls.set.length, 0);
  active.offsetWidth = 64;
  active.offsetHeight = 54;
  env.M.moveDockPill();
  assert.equal(env.doc.body.classList.contains("has-dock-pill"), true);
  assert.equal(env.calls.set.length, 1);
});

test("lightboxFlyIn waits for the loaded #lbImg (pending state), then flies the clone to the image rect, not the pre-load frame", () => {
  const env = createEnv({});
  const M = env.M;
  assert.doesNotThrow(() => M.lightboxFlyIn(null));
  assert.doesNotThrow(() => M.lightboxFlyIn({}));
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);

  const scene = setupLightbox(env, {});
  /* 无 img / 空 src / 零尺寸 → 不创建克隆、不动 #lbImg、不挂 body 类 */
  const noImg = env.makeEl("button");
  M.lightboxFlyIn(noImg);
  const emptySrc = env.makeEl("button", { map: { img: env.makeEl("img", { src: "", rect: fakeRect(10, 10, 100, 100) }) } });
  M.lightboxFlyIn(emptySrc);
  const zeroRect = env.makeEl("button", { map: { img: env.makeEl("img", { src: "blob:x", rect: fakeRect(0, 0, 0, 0) }) } });
  M.lightboxFlyIn(zeroRect);
  assert.equal(env.calls.fromTo.length, 0);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(scene.lbImg.style.visibility, "");
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);

  /* ui.js lbShowItem 刚清掉 #lbImg 的 src（0×0），此刻调用 flyIn：进入待定态，不量
     #lbFrame、不建克隆；立即隐藏 #lbImg、挂 body.lb-flying、抑制 #lbFrame 入场动画 */
  M.lightboxFlyIn(scene.trigger);
  assert.equal(env.calls.fromTo.length, 0);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(scene.lbImg.style.visibility, "hidden");
  assert.equal(env.doc.body.classList.contains("lb-flying"), true);
  assert.equal(scene.lbFrame.style.animation, "none");
  assert.equal(env.calls.rafQueue.length, 1);

  /* 缩略图已设置但尚未解码（naturalWidth 0）/ 或未加载：继续待定 */
  scene.lbImg.src = "blob:thumb-1";
  scene.lbImg._rect = fakeRect(300, 100, 500, 400);
  scene.lbImg.naturalWidth = 0;
  flushRaf(env);
  assert.equal(env.calls.fromTo.length, 0);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(env.calls.rafQueue.length, 1);

  /* 缩略图加载完成：#lbImg.is-ready 的 lb-img-in 可能正 scale(.985) → 用布局盒
     offsetWidth/Height + 矩形中心还原目标矩形（640×520 居中在 561.2,397.1），
     不是预加载前 #lbFrame 的 500×400 */
  scene.lbImg.naturalWidth = 640;
  scene.lbImg.offsetWidth = 640;
  scene.lbImg.offsetHeight = 520;
  scene.lbImg._rect = fakeRect(561.2 - 640 * 0.985 / 2, 397.1 - 520 * 0.985 / 2, 640 * 0.985, 520 * 0.985);
  flushRaf(env);
  assert.equal(env.calls.fromTo.length, 1);
  const rec = env.calls.fromTo[0];
  const clone = rec.target;
  assert.equal(clone.className, "lb-flight-clone");
  assert.equal(clone.getAttribute("aria-hidden"), "true");
  assert.equal(clone.src, "blob:thumb-1");
  assert.equal(clone.parentNode, env.doc.body);
  assert.equal(clone.style.position, "fixed");
  assert.equal(clone.style.pointerEvents, "none");
  assert.equal(clone.style.zIndex, "60");
  assert.equal(scene.lbImg.style.visibility, "hidden");
  assert.equal(env.doc.body.classList.contains("lb-flying"), true);
  assert.equal(rec.fromVars.left, 80);
  assert.equal(rec.fromVars.top, 200);
  assert.equal(rec.fromVars.width, 120);
  assert.equal(rec.fromVars.height, 120);
  assert.equal(rec.fromVars.borderRadius, 10);
  assert.ok(Math.abs(rec.toVars.left - (561.2 - 320)) < 0.01, "target left " + rec.toVars.left);
  assert.ok(Math.abs(rec.toVars.top - (397.1 - 260)) < 0.01, "target top " + rec.toVars.top);
  assert.equal(rec.toVars.width, 640);
  assert.equal(rec.toVars.height, 520);
  assert.equal(rec.toVars.borderRadius, 14);
  assert.equal(rec.toVars.duration, 0.48);
  assert.equal(rec.toVars.ease, "power3.inOut");
  /* 等待句柄已释放：不再排队 rAF */
  assert.equal(env.calls.rafQueue.length, 0);

  /* 完成：移除克隆、恢复 #lbImg 可见性、移除 body.lb-flying；相框内联抑制保留到
     关闭后（否则移除类会立刻重播 lb-frame-in 入场动画） */
  rec.toVars.onComplete();
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(scene.lbImg.style.visibility, "");
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);
  assert.equal(scene.lbFrame.style.animation, "none");

  /* 关闭（无后续飞出：trigger 脱离）后恢复相框入场动画 */
  scene.lightbox.classList.remove("open");
  scene.trigger.isConnected = false;
  M.lightboxFlyOut(scene.lightbox);
  assert.equal(env.calls.to.length, 0);
  flushRaf(env);
  assert.equal(scene.lbFrame.style.animation, "");
});

test("lightboxFlyIn starts synchronously when #lbImg already has src and a usable rect", () => {
  const env = createEnv({});
  const M = env.M;
  const scene = setupLightbox(env, {});
  loadLbImg(scene, { rect: fakeRect(320, 120, 460, 360) });
  M.lightboxFlyIn(scene.trigger);
  assert.equal(env.calls.fromTo.length, 1);
  const rec = env.calls.fromTo[0];
  assert.equal(rec.toVars.left, 320);
  assert.equal(rec.toVars.top, 120);
  assert.equal(rec.toVars.width, 460);
  assert.equal(rec.toVars.height, 360);
  assert.equal(env.calls.rafQueue.length, 0);
  rec.toVars.onComplete();
  assert.equal(scene.lbImg.style.visibility, "");
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);
});

test("lightboxFlyIn pending: timeout cancels cleanly and never flies to the pre-load frame rect", () => {
  const env = createEnv({});
  const M = env.M;
  const scene = setupLightbox(env, {});
  const timers = [];
  const realSetTimeout = env.sandbox.setTimeout;
  const realClearTimeout = env.sandbox.clearTimeout;
  env.sandbox.setTimeout = function (fn, ms) { timers.push({ fn, ms }); return timers.length; };
  env.sandbox.clearTimeout = function () {};

  M.lightboxFlyIn(scene.trigger);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 1400);
  assert.equal(env.calls.fromTo.length, 0);

  /* 轮询几帧仍无可用矩形：#lbImg 无 src → 不量/不飞 #lbFrame */
  flushRaf(env);
  flushRaf(env);
  assert.equal(env.calls.fromTo.length, 0);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(scene.lbImg.style.visibility, "hidden");
  assert.equal(env.doc.body.classList.contains("lb-flying"), true);

  /* 超时：取消待定，恢复 #lbImg、移除 body 类、清空 lbFlight，无克隆、无错误目标飞行 */
  timers[0].fn();
  assert.equal(env.calls.fromTo.length, 0);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(scene.lbImg.style.visibility, "");
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);
  /* 轮询已停止（队列里的 rAF 已取消）：稍后缩略图才加载也不会再起飞 */
  assert.equal(env.calls.rafQueue.filter((r) => !r.cancelled).length, 0);
  loadLbImg(scene, {});
  flushRaf(env);
  assert.equal(env.calls.fromTo.length, 0);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);

  /* lbFlight 已清空：关闭时不产生飞出克隆（flyOut 在移除 .open 之前调用）；关闭后相框入场动画恢复 */
  M.lightboxFlyOut(scene.lightbox);
  assert.equal(env.calls.to.length, 0);
  assert.equal(scene.lbFrame.style.animation, "none");
  scene.lightbox.classList.remove("open");
  flushRaf(env);
  assert.equal(scene.lbFrame.style.animation, "");
  env.sandbox.setTimeout = realSetTimeout;
  env.sandbox.clearTimeout = realClearTimeout;
});

test("lightboxFlyIn pending aborts when trigger detaches or lightbox closes; pending Esc cancels the wait and flies out or cleans up", () => {
  const env = createEnv({});
  const M = env.M;

  /* 1) 待定中 trigger 脱离 DOM（重渲染）→ 取消待定，清理干净、不建克隆 */
  const a = setupLightbox(env, {});
  M.lightboxFlyIn(a.trigger);
  a.trigger.isConnected = false;
  flushRaf(env);
  assert.equal(env.calls.fromTo.length, 0);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(a.lbImg.style.visibility, "");
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);
  a.trigger.isConnected = true;
  a.lightbox.classList.remove("open");
  M.lightboxFlyOut(a.lightbox);
  assert.equal(env.calls.to.length, 0);
  flushRaf(env);
  assert.equal(a.lbFrame.style.animation, "");

  /* 2) 待定中 #lightbox 不再 .open → 下一次轮询取消待定 */
  const b = setupLightbox(env, {});
  M.lightboxFlyIn(b.trigger);
  b.lightbox.classList.remove("open");
  flushRaf(env);
  assert.equal(env.calls.fromTo.length, 0);
  assert.equal(b.lbImg.style.visibility, "");
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);

  /* 3) 待定中立刻 Esc（缩略图尚未落到 #lbImg）：取消等待，沿用既有飞出逻辑
     （#lbImg 无 src → 从 #lbFrame 矩形用触发缩略图飞回），无待定残留 */
  const c = setupLightbox(env, {});
  M.lightboxFlyIn(c.trigger);
  assert.equal(env.doc.body.classList.contains("lb-flying"), true);
  M.lightboxFlyOut(c.lightbox);
  assert.equal(env.calls.fromTo.length, 0);
  assert.equal(env.calls.to.length, 1);
  const out1 = env.calls.to[0];
  assert.equal(out1.target.src, "blob:thumb-1");
  assert.equal(out1.target.style.left, "300px");
  assert.equal(out1.target.style.top, "100px");
  assert.equal(env.doc.body.classList.contains("lb-flying"), true);
  c.lightbox.classList.remove("open");
  out1.vars.onComplete();
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);
  assert.equal(c.lbImg.style.visibility, "");
  assert.equal(c.lbFrame.style.animation, "");

  /* 4) 待定中 Esc 且缩略图已落到 #lbImg（有 src 与可用矩形）：飞出从 #lbImg 矩形起飞 */
  const d = setupLightbox(env, {});
  M.lightboxFlyIn(d.trigger);
  loadLbImg(d, { rect: fakeRect(330, 130, 420, 340) });
  M.lightboxFlyOut(d.lightbox);
  assert.equal(env.calls.fromTo.length, 0);
  assert.equal(env.calls.to.length, 2);
  const out2 = env.calls.to[1];
  assert.equal(out2.target.src, "blob:thumb-1");
  assert.equal(out2.target.style.left, "330px");
  assert.equal(out2.target.style.top, "130px");
  assert.equal(out2.target.style.width, "420px");
  d.lightbox.classList.remove("open");
  out2.vars.onComplete();
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);
  assert.equal(d.lbFrame.style.animation, "");
});

test("lightboxFlyIn while another flight is running cancels the old clone; flyOut flies back to trigger", () => {
  const env = createEnv({});
  const M = env.M;
  const scene = setupLightbox(env, {});
  /* 第一次飞入进行中（未完成）：先待定，缩略图加载后克隆起飞 */
  M.lightboxFlyIn(scene.trigger);
  loadLbImg(scene, { rect: fakeRect(320, 120, 460, 360) });
  flushRaf(env);
  const first = env.calls.fromTo[0];
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 1);

  /* 第二次飞入（#lbImg 已复位为 0×0 无 src，模拟 lbShowItem）：先杀掉上一次 tween、
     移除旧克隆，新 flight 处于待定态，等新缩略图落到 #lbImg 再起飞 */
  scene.lbImg.src = "";
  scene.lbImg.naturalWidth = 0;
  scene.lbImg._rect = fakeRect(0, 0, 0, 0);
  M.lightboxFlyIn(scene.trigger);
  assert.equal(first.killed, true);
  assert.equal(env.calls.fromTo.length, 1);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(scene.lbImg.style.visibility, "hidden");
  assert.equal(env.doc.body.classList.contains("lb-flying"), true);
  loadLbImg(scene, { rect: fakeRect(300, 110, 480, 380) });
  flushRaf(env);
  assert.equal(env.calls.fromTo.length, 2);
  assert.notEqual(env.calls.fromTo[1].target, first.target);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 1);
  const second = env.calls.fromTo[1];
  assert.equal(second.toVars.width, 480);
  assert.equal(second.toVars.height, 380);

  /* 若 #lbImg 在再次打开时已有可用矩形，新克隆同步起飞 */
  loadLbImg(scene, { rect: fakeRect(310, 115, 440, 350) });
  M.lightboxFlyIn(scene.trigger);
  assert.equal(env.calls.fromTo.length, 3);
  assert.equal(second.killed, true);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 1);
  const third = env.calls.fromTo[2];
  assert.equal(third.toVars.left, 310);
  assert.equal(third.toVars.width, 440);

  /* 飞入完成后关闭：lbImg 这时有 src 与有效矩形 → 从 lbImg 矩形飞回 trigger img 矩形 */
  scene.lbImg.src = "blob:full-1";
  scene.lbImg._rect = fakeRect(320, 120, 460, 360);
  third.toVars.onComplete();
  assert.equal(scene.lbImg.style.visibility, "");
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);

  M.lightboxFlyOut(scene.lightbox);
  assert.equal(env.calls.to.length, 1);
  const out = env.calls.to[0];
  const clone = out.target;
  assert.equal(clone.className, "lb-flight-clone");
  assert.equal(clone.src, "blob:full-1");
  assert.equal(clone.parentNode, env.doc.body);
  assert.equal(out.vars.left, 80);
  assert.equal(out.vars.top, 200);
  assert.equal(out.vars.width, 120);
  assert.equal(out.vars.height, 120);
  assert.equal(out.vars.duration, 0.42);
  assert.equal(out.vars.ease, "power3.inOut");
  assert.equal(out.vars.borderRadius, 10);
  assert.equal(env.doc.body.classList.contains("lb-flying"), true);
  scene.lightbox.classList.remove("open");
  out.vars.onComplete();
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(env.calls.to.length, 1);
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);
  assert.equal(scene.lbFrame.style.animation, "");

  /* 飞出完成后再次关闭：没有 trigger 记录 → 不再产生任何动画 */
  M.lightboxFlyOut(scene.lightbox);
  assert.equal(env.calls.to.length, 1);
});

test("lightboxFlyOut edge cases: in-flight fly-in, detached trigger, missing lbImg src, trigger-only rect", () => {
  const env = createEnv({});
  const M = env.M;

  /* 1) 飞入进行中立刻关闭：旧克隆先被清理，再从 #lbImg 当前矩形飞回触发缩略图 */
  const a = setupLightbox(env, {});
  M.lightboxFlyIn(a.trigger);
  loadLbImg(a, { rect: fakeRect(320, 130, 450, 360) });
  flushRaf(env);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 1);
  M.lightboxFlyOut(a.lightbox);
  assert.equal(env.calls.fromTo[0].killed, true);
  assert.equal(env.calls.to.length, 1);
  assert.equal(env.calls.to[0].target.src, "blob:thumb-1");
  assert.equal(env.calls.to[0].target.parentNode, env.doc.body);
  /* 从 #lbImg 矩形（320,130,450,360）起飞，而 lbImg 没有 naturalWidth → 不用 #lbFrame */
  assert.equal(env.calls.to[0].target.style.left, "320px");
  assert.equal(env.calls.to[0].target.style.top, "130px");
  assert.equal(env.calls.to[0].target.style.width, "450px");
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 1);
  a.lightbox.classList.remove("open");
  env.calls.to[0].vars.onComplete();
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);
  assert.equal(a.lbFrame.style.animation, "");

  /* 2) 触发按钮已脱离 DOM：只清理，不创建飞出克隆 */
  a.trigger.isConnected = true;
  a.lightbox.classList.add("open");
  M.lightboxFlyIn(a.trigger);
  assert.equal(env.calls.fromTo.length, 2);
  env.calls.fromTo[1].toVars.onComplete();
  a.trigger.isConnected = false;
  const beforeTo = env.calls.to.length;
  M.lightboxFlyOut(a.lightbox);
  assert.equal(env.calls.to.length, beforeTo);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);
  a.trigger.isConnected = true;

  /* 3) 触发按钮内没有 img（或 img 零尺寸）→ 飞回 trigger 自身矩形；
     #lbImg 无 src / 零尺寸时飞出克隆退回 #lbFrame 矩形 + 触发缩略图 src */
  const b = setupLightbox(env, {});
  b.trigger._queryMap.img = null;
  b.trigger._rect = fakeRect(50, 60, 100, 80);
  const beforeFromTo = env.calls.fromTo.length;
  M.lightboxFlyIn(b.trigger); /* 无 img → 不飞入、不挂待定态 */
  assert.equal(env.calls.fromTo.length, beforeFromTo);
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);
  /* 恢复 img 后再飞入（#lbImg 未加载 → 待定；Esc 时取消待定并走 #lbFrame 退回） */
  b.trigger._queryMap.img = b.thumb;
  b.thumb._rect = fakeRect(0, 0, 0, 0);
  M.lightboxFlyIn(b.trigger);
  assert.equal(env.doc.body.classList.contains("lb-flying"), true);
  M.lightboxFlyOut(b.lightbox);
  assert.equal(env.calls.to.length, 2);
  const out2 = env.calls.to[1];
  assert.equal(out2.vars.left, 50);
  assert.equal(out2.vars.top, 60);
  assert.equal(out2.vars.width, 100);
  assert.equal(out2.vars.height, 80);
  assert.equal(out2.target.src, "blob:thumb-1");
  assert.equal(out2.target.style.left, "300px"); /* #lbFrame 矩形 */
  assert.equal(out2.target.style.top, "100px");
  b.lightbox.classList.remove("open");
  out2.vars.onComplete();
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);

  /* 4) 没飞入过（lbFlight 为空）：flyOut 是安全的 no-op */
  const beforeTo3 = env.calls.to.length;
  M.lightboxFlyOut(b.lightbox);
  assert.equal(env.calls.to.length, beforeTo3);
  flushRaf(env);
  assert.equal(b.lbFrame.style.animation, "");
});

test("killAll removes stray flight clones, restores #lbImg visibility, cancels pending waits and clears body.lb-flying", () => {
  const env = createEnv({});
  const M = env.M;
  const scene = setupLightbox(env, {});
  M.lightboxFlyIn(scene.trigger);
  assert.equal(scene.lbImg.style.visibility, "hidden");
  assert.equal(env.doc.body.classList.contains("lb-flying"), true);
  assert.equal(scene.lbFrame.style.animation, "none");
  /* 人为再塞一个残留克隆 */
  const stray = env.doc.createElement("img");
  stray.className = "lb-flight-clone";
  env.doc.body.appendChild(stray);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 1);
  assert.equal(env.calls.rafQueue.filter((r) => !r.cancelled).length, 1);

  M.killAll();
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(scene.lbImg.style.visibility, "");
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);
  /* 待定轮询已取消：之后缩略图加载也不会再起飞 */
  assert.equal(env.calls.rafQueue.filter((r) => !r.cancelled).length, 0);
  loadLbImg(scene, {});
  flushRaf(env);
  assert.equal(env.calls.fromTo.length, 0);
  /* 相框内联抑制在 #lightbox 仍打开时保留，不会重播入场动画 */
  assert.equal(scene.lbFrame.style.animation, "none");

  /* 关闭（lbFlight 已清空 → flyOut 只清理）：关闭后相框入场动画恢复 */
  scene.lightbox.classList.remove("open");
  const beforeTo = env.calls.to.length;
  M.lightboxFlyOut(scene.lightbox);
  assert.equal(env.calls.to.length, beforeTo);
  flushRaf(env);
  assert.equal(scene.lbFrame.style.animation, "");

  /* 活跃飞行中 killAll：旧克隆移除、tween 终止、无残留 */
  scene.lightbox.classList.add("open");
  loadLbImg(scene, { rect: fakeRect(320, 120, 460, 360) });
  M.lightboxFlyIn(scene.trigger);
  assert.equal(env.calls.fromTo.length, 1);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 1);
  M.killAll();
  assert.equal(env.calls.fromTo[0].killed, true);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(scene.lbImg.style.visibility, "");
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);
  /* 重复 killAll 也安全 */
  assert.doesNotThrow(() => M.killAll());
  scene.lightbox.classList.remove("open");
  M.lightboxFlyOut(scene.lightbox);
  flushRaf(env);
  assert.equal(scene.lbFrame.style.animation, "");
});

test("moveDockPill immediate/set kills a running slide tween so the stale target cannot override the new alignment", () => {
  const env = createEnv({});
  const M = env.M;
  const pill = env.makeEl("span");
  const home = env.makeEl("button", { offsetLeft: 9, offsetTop: 7, offsetWidth: 64, offsetHeight: 54 });
  const diary = env.makeEl("button", { offsetLeft: 320, offsetTop: 7, offsetWidth: 66, offsetHeight: 54 });
  home.classList.add("active");
  const nav = env.makeEl("nav", { id: "nav", map: { ".dock-pill": pill, "button.active": home } });
  env.doc.body.appendChild(nav);

  M.moveDockPill(); /* 首次 set 到 home */
  assert.equal(env.calls.set.length, 1);

  /* 切换视图 → 启动 0.45s 滑动到 diary */
  nav._queryMap["button.active"] = diary;
  M.moveDockPill();
  assert.equal(env.calls.to.length, 1);
  const slide = env.calls.to[0];
  assert.equal(slide.vars.x, 320);
  assert.notEqual(slide.killed, true);

  /* resize 在滑动途中触发（immediate）：必须先杀掉旧 to，再 set 到当前按钮 */
  nav._queryMap["button.active"] = home;
  M.moveDockPill(true);
  assert.equal(slide.killed, true);
  assert.ok(env.calls.killTweensOf.includes(pill));
  assert.equal(env.calls.set.length, 2);
  assert.equal(env.calls.set[1].vars.x, 9);
  assert.equal(env.calls.set[1].vars.y, 7);

  /* 下一次滑动不受上一轮残留影响；随后再次 immediate 继续生效 */
  nav._queryMap["button.active"] = diary;
  M.moveDockPill();
  assert.equal(env.calls.to.length, 2);
  nav._queryMap["button.active"] = home;
  M.moveDockPill(); /* 非 immediate 但 dockPillPositioned 已为 true → to；immediate 才走 set */
  assert.equal(env.calls.to.length, 3);
  assert.equal(env.calls.to[2].vars.x, 9);
  M.moveDockPill(true);
  assert.equal(env.calls.to[2].killed, true);
  assert.equal(env.calls.set.length, 3);
  assert.equal(env.calls.set[2].vars.x, 9);
});

test("lightboxFlyIn retargets the clone tween when the full image loads larger than the thumb box mid-flight", () => {
  const env = createEnv({});
  const M = env.M;
  const scene = setupLightbox(env, {}); /* trigger thumb rect 80,200,120,120 */

  /* 待定阶段（未起飞）不挂 load 监听 */
  M.lightboxFlyIn(scene.trigger);
  assert.equal(loadWatchCount(scene.lbImg), 0);

  /* 缩略图（640×480 布局盒）先落地 → 克隆 0.48s 飞向缩略图目标 */
  loadLbImg(scene, { src: "blob:thumb-1", rect: fakeRect(320, 120, 640, 480), naturalWidth: 640, offsetWidth: 640, offsetHeight: 480 });
  flushRaf(env);
  assert.equal(env.calls.fromTo.length, 1);
  const first = env.calls.fromTo[0];
  const clone = first.target;
  assert.equal(first.toVars.left, 320);
  assert.equal(first.toVars.top, 120);
  assert.equal(first.toVars.width, 640);
  assert.equal(first.toVars.height, 480);
  assert.equal(first.toVars.duration, 0.48);
  assert.equal(first.killed, undefined);
  /* 克隆起飞后挂上唯一一个 #lbImg load 监听 */
  assert.equal(loadWatchCount(scene.lbImg), 1);

  /* 飞行途中克隆已推进到中途位置；全尺寸图（1600×1200）随后载入并替换 #lbImg：
     布局盒被撑大为 716×537，居中在 (640, 399.5)（is-ready 的 scale(.985) 动画中帧
     由布局盒 + 矩形中心还原 → 目标 282,131,716,537，而不是旧缩略图盒 320,120,640,480） */
  clone._rect = fakeRect(260, 150, 420, 330);
  loadLbImg(scene, { src: "blob:full-1", rect: scaledRect(640, 399.5, 716, 537), naturalWidth: 1600, offsetWidth: 716, offsetHeight: 537 });
  fireEl(scene.lbImg, "load");

  /* 旧 tween 被杀，但旧回调带闭包守卫：即使被调用也不会结算飞行 */
  assert.equal(first.killed, true);
  assert.doesNotThrow(() => { first.toVars.onInterrupt(); first.toVars.onComplete(); });
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 1);
  assert.equal(scene.lbImg.style.visibility, "hidden");
  assert.equal(env.doc.body.classList.contains("lb-flying"), true);

  /* 新 tween 从克隆当前值重定向到放大后的布局盒（0.32s power3.inOut、radius 14、overwrite） */
  assert.equal(env.calls.to.length, 1);
  const re = env.calls.to[0];
  assert.equal(re.target, clone);
  assert.ok(Math.abs(re.vars.left - 282) < 0.01, "retarget left " + re.vars.left);
  assert.ok(Math.abs(re.vars.top - 131) < 0.01, "retarget top " + re.vars.top);
  assert.equal(re.vars.width, 716);
  assert.equal(re.vars.height, 537);
  assert.equal(re.vars.borderRadius, 14);
  assert.equal(re.vars.duration, 0.32);
  assert.equal(re.vars.ease, "power3.inOut");
  assert.equal(re.vars.overwrite, true);
  assert.notEqual(re.killed, true);
  assert.equal(loadWatchCount(scene.lbImg), 1);
  assert.equal(env.doc.body.classList.contains("lb-flying"), true);
  assert.equal(scene.lbImg.style.visibility, "hidden");

  /* flight.target 已更新且监听不重复：同尺寸再触发 load 不新建 tween、不多挂监听 */
  fireEl(scene.lbImg, "load");
  assert.equal(env.calls.to.length, 1);
  assert.equal(loadWatchCount(scene.lbImg), 1);

  /* 再次放大（如更清晰的图替换）→ 再次重定向：上一支 tween 被杀且回调被守卫忽略 */
  loadLbImg(scene, { src: "blob:full-2", rect: fakeRect(200, 90, 900, 675), naturalWidth: 1600, offsetWidth: 900, offsetHeight: 675 });
  fireEl(scene.lbImg, "load");
  assert.equal(re.killed, true);
  assert.doesNotThrow(() => { re.vars.onInterrupt(); re.vars.onComplete(); });
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 1);
  assert.equal(scene.lbImg.style.visibility, "hidden");
  assert.equal(env.calls.to.length, 2);
  const re2 = env.calls.to[1];
  assert.equal(re2.target, clone);
  assert.equal(re2.vars.left, 200);
  assert.equal(re2.vars.top, 90);
  assert.equal(re2.vars.width, 900);
  assert.equal(re2.vars.height, 675);
  assert.equal(re2.vars.duration, 0.32);
  assert.equal(re2.vars.ease, "power3.inOut");

  /* 落地：最新 tween 完成才结算一次，克隆移除、#lbImg 恢复、body 类移除、监听解绑 */
  re2.vars.onComplete();
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(scene.lbImg.style.visibility, "");
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);
  assert.equal(scene.lbFrame.style.animation, "none");
  assert.equal(loadWatchCount(scene.lbImg), 0);
  /* 结算后旧回调再被调用也不产生副作用 / 异常 */
  assert.doesNotThrow(() => { re2.vars.onComplete(); re2.vars.onInterrupt(); re.vars.onComplete(); first.toVars.onInterrupt(); });
  assert.equal(scene.lbImg.style.visibility, "");
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);

  /* 结算后的 load 被忽略：不新建 tween、不复活克隆、不动可见性 / body 类 */
  loadLbImg(scene, { src: "blob:late", rect: fakeRect(150, 60, 980, 735), naturalWidth: 1600, offsetWidth: 980, offsetHeight: 735 });
  fireEl(scene.lbImg, "load");
  assert.equal(env.calls.to.length, 2);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(scene.lbImg.style.visibility, "");
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);
});

test("lightboxFlyIn retarget ignores loads after settle / cancel / killAll, stale routes, and cleans up its #lbImg load listener", () => {
  const env = createEnv({});
  const M = env.M;
  const scene = setupLightbox(env, {});
  const thumbBox = () => loadLbImg(scene, { src: "blob:thumb-1", rect: fakeRect(320, 120, 640, 480), naturalWidth: 640, offsetWidth: 640, offsetHeight: 480 });
  const bigBox = (src, rect, w, h) => loadLbImg(scene, { src: src || "blob:full-1", rect: rect || fakeRect(282, 131, 716, 537), naturalWidth: 1600, offsetWidth: w != null ? w : 716, offsetHeight: h != null ? h : 537 });

  /* 1) 全尺寸图在起飞前已加载：起飞目标已是全尺寸盒；同尺寸 load 不重复 retarget */
  bigBox();
  M.lightboxFlyIn(scene.trigger);
  assert.equal(env.calls.fromTo.length, 1);
  assert.equal(env.calls.fromTo[0].toVars.width, 716);
  assert.equal(env.calls.fromTo[0].toVars.height, 537);
  assert.equal(loadWatchCount(scene.lbImg), 1);
  fireEl(scene.lbImg, "load");
  assert.equal(env.calls.to.length, 0);
  assert.equal(env.calls.fromTo[0].killed, undefined);
  /* 起飞后更大尺寸才 retarget */
  bigBox("blob:full-big", fakeRect(200, 90, 900, 675), 900, 675);
  fireEl(scene.lbImg, "load");
  assert.equal(env.calls.to.length, 1);
  assert.equal(env.calls.fromTo[0].killed, true);
  /* 结算：监听解绑 */
  env.calls.to[0].vars.onComplete();
  assert.equal(loadWatchCount(scene.lbImg), 0);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);

  /* 2) 飞入进行中 Esc（lightboxFlyOut）：监听立即解绑，之后 load 不会重定向到飞出 tween 上 */
  thumbBox();
  M.lightboxFlyIn(scene.trigger);
  assert.equal(env.calls.fromTo.length, 2);
  const inTween2 = env.calls.fromTo[1];
  assert.equal(loadWatchCount(scene.lbImg), 1);
  M.lightboxFlyOut(scene.lightbox);
  assert.equal(inTween2.killed, true);
  assert.equal(loadWatchCount(scene.lbImg), 0);
  const outCount = env.calls.to.length; /* 飞出 tween */
  assert.equal(outCount, 2);
  bigBox("blob:full-mid", fakeRect(200, 90, 900, 675), 900, 675);
  fireEl(scene.lbImg, "load");
  assert.equal(env.calls.to.length, outCount);
  assert.equal(env.calls.to[outCount - 1].target.className, "lb-flight-clone");
  assert.equal(env.calls.to[outCount - 1].vars.duration, 0.42);
  /* 结束飞出并关闭 */
  env.calls.to[outCount - 1].vars.onComplete();
  scene.lightbox.classList.remove("open");
  M.lightboxFlyOut(scene.lightbox);
  flushRaf(env);
  assert.equal(scene.lbFrame.style.animation, "");
  assert.equal(loadWatchCount(scene.lbImg), 0);

  /* 3) 活跃飞行中 killAll：监听解绑、重定向后的 tween 被杀；之后的 load 无效 */
  scene.lightbox.classList.add("open");
  thumbBox();
  M.lightboxFlyIn(scene.trigger);
  assert.equal(env.calls.fromTo.length, 3);
  assert.equal(loadWatchCount(scene.lbImg), 1);
  bigBox();
  fireEl(scene.lbImg, "load");
  assert.equal(env.calls.to.length, outCount + 1);
  const retargeted = env.calls.to[outCount];
  M.killAll();
  assert.equal(retargeted.killed, true);
  assert.equal(loadWatchCount(scene.lbImg), 0);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(scene.lbImg.style.visibility, "");
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);
  bigBox("blob:full-late", fakeRect(150, 60, 980, 735), 980, 735);
  fireEl(scene.lbImg, "load");
  assert.equal(env.calls.to.length, outCount + 1);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);
  assert.equal(scene.lbImg.style.visibility, "");

  /* 4) trigger 脱离文档 / #lightbox 不再 .open：load 被忽略（不重定向、不杀当前 tween），随后 killAll 收尾 */
  scene.lightbox.classList.remove("open");
  scene.lightbox.classList.add("open");
  thumbBox();
  M.lightboxFlyIn(scene.trigger);
  assert.equal(env.calls.fromTo.length, 4);
  const inTween4 = env.calls.fromTo[3];
  assert.equal(loadWatchCount(scene.lbImg), 1);
  scene.trigger.isConnected = false;
  bigBox();
  fireEl(scene.lbImg, "load");
  assert.equal(env.calls.to.length, outCount + 1);
  assert.equal(inTween4.killed, undefined);
  scene.trigger.isConnected = true;
  scene.lightbox.classList.remove("open");
  bigBox("blob:full-closed", fakeRect(200, 90, 900, 675), 900, 675);
  fireEl(scene.lbImg, "load");
  assert.equal(env.calls.to.length, outCount + 1);
  assert.equal(inTween4.killed, undefined);
  M.killAll();
  assert.equal(loadWatchCount(scene.lbImg), 0);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);

  /* 5) 反复打开 / 立即重开：旧飞行被取消时监听解绑，新飞行只挂一个（不重复叠加） */
  scene.lightbox.classList.add("open");
  thumbBox();
  M.lightboxFlyIn(scene.trigger);
  assert.equal(loadWatchCount(scene.lbImg), 1);
  /* 模拟 lbShowItem 复位 #lbImg 后立即重开：旧飞行被取消 → 监听解绑；新飞行待定期间不挂 */
  scene.lbImg.src = "";
  scene.lbImg.naturalWidth = 0;
  scene.lbImg._rect = fakeRect(0, 0, 0, 0);
  M.lightboxFlyIn(scene.trigger);
  assert.equal(loadWatchCount(scene.lbImg), 0);
  thumbBox();
  assert.equal(loadWatchCount(scene.lbImg), 0); /* 待定期间不挂 */
  flushRaf(env);
  assert.equal(loadWatchCount(scene.lbImg), 1);
  M.killAll();
  assert.equal(loadWatchCount(scene.lbImg), 0);

  /* 6) 不支持 addEventListener / removeEventListener 的环境：跳过监听、不抛错，飞行照常完成 */
  const env2 = createEnv({});
  const scene2 = setupLightbox(env2, {});
  delete scene2.lbImg.addEventListener;
  delete scene2.lbImg.removeEventListener;
  assert.doesNotThrow(() => env2.M.lightboxFlyIn(scene2.trigger));
  loadLbImg(scene2, { rect: fakeRect(320, 120, 640, 480), offsetWidth: 640, offsetHeight: 480 });
  assert.doesNotThrow(() => flushRaf(env2));
  assert.equal(env2.calls.fromTo.length, 1);
  assert.equal(env2.doc.querySelectorAll(".lb-flight-clone").length, 1);
  assert.equal(typeof env2.calls.fromTo[0].toVars.onComplete, "function");
  assert.doesNotThrow(() => env2.calls.fromTo[0].toVars.onComplete());
  assert.equal(env2.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(scene2.lbImg.style.visibility, "");
  assert.doesNotThrow(() => env2.M.killAll());
});

test("lightboxFlyIn / lightboxFlyOut support an explicit book page target", () => {
  const env = createEnv({});
  const scene = setupLightbox(env, {});
  const bookImg = env.makeEl("img", { src: "blob:book-thumb-1", rect: fakeRect(380, 160, 420, 480) });
  bookImg.naturalWidth = 640;
  bookImg.offsetWidth = 420;
  bookImg.offsetHeight = 480;
  env.doc.body.appendChild(bookImg);
  env.M.lightboxFlyIn(scene.trigger, bookImg);
  assert.equal(env.calls.fromTo.length, 1);
  assert.equal(bookImg.style.visibility, "hidden");
  assert.equal(scene.lbImg.style.visibility, "");
  assert.equal(env.doc.body.classList.contains("lb-flying"), true);
  const rec = env.calls.fromTo[0];
  assert.equal(rec.toVars.left, 380);
  assert.equal(rec.toVars.top, 160);
  assert.equal(rec.toVars.width, 420);
  assert.equal(rec.toVars.height, 480);
  rec.toVars.onComplete();
  assert.equal(bookImg.style.visibility, "");
  assert.equal(env.doc.body.classList.contains("lb-flying"), false);

  const currentImg = env.makeEl("img", { src: "blob:book-full-2", rect: fakeRect(400, 180, 360, 400) });
  env.doc.body.appendChild(currentImg);
  env.M.lightboxFlyOut(scene.lightbox, currentImg);
  assert.equal(env.calls.to.length, 1);
  const out = env.calls.to[0];
  assert.equal(out.target.src, "blob:book-full-2");
  assert.equal(out.target.style.left, "400px");
  assert.equal(out.target.style.top, "180px");
  assert.equal(out.target.style.width, "360px");
  assert.equal(out.target.style.height, "400px");
  assert.equal(out.vars.left, 80);
  assert.equal(out.vars.top, 200);
  out.vars.onComplete();
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);

  const env2 = createEnv({});
  const scene2 = setupLightbox(env2, {});
  const pendingImg = env2.makeEl("img", { src: "blob:book-not-ready", rect: fakeRect(0, 0, 0, 0) });
  pendingImg.naturalWidth = 0;
  env2.doc.body.appendChild(pendingImg);
  env2.M.lightboxFlyIn(scene2.trigger, pendingImg);
  assert.equal(pendingImg.style.visibility, "hidden");
  env2.M.killAll();
  assert.equal(pendingImg.style.visibility, "");
  assert.equal(env2.calls.fromTo.length, 0);
});
