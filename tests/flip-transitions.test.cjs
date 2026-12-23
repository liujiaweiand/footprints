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
    resizeListeners: [],
    timelineChildren: [],
  };
  let uid = 0;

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
      style: { visibility: "", minHeight: "", transform: "" },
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
    el.addEventListener = (name, fn) => {
      if (name === "resize" && el === doc) calls.resizeListeners.push(fn);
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

/* 搭一个最小观片器场景：lightbox / lbFrame / lbImg + 触发按钮（含缩略图） */
function setupLightbox(env, opts) {
  const o = opts || {};
  const lightbox = env.makeEl("div", { id: "lightbox" });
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

test("lightboxFlyIn: guards, clone lifecycle, lbFrame fallback, completion restores #lbImg", () => {
  const env = createEnv({});
  const M = env.M;
  assert.doesNotThrow(() => M.lightboxFlyIn(null));
  assert.doesNotThrow(() => M.lightboxFlyIn({}));
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);

  const scene = setupLightbox(env, {});
  /* 无 img / 空 src / 零尺寸 → 不创建克隆、不动 #lbImg */
  const noImg = env.makeEl("button");
  M.lightboxFlyIn(noImg);
  const emptySrc = env.makeEl("button", { map: { img: env.makeEl("img", { src: "", rect: fakeRect(10, 10, 100, 100) }) } });
  M.lightboxFlyIn(emptySrc);
  const zeroRect = env.makeEl("button", { map: { img: env.makeEl("img", { src: "blob:x", rect: fakeRect(0, 0, 0, 0) }) } });
  M.lightboxFlyIn(zeroRect);
  assert.equal(env.calls.fromTo.length, 0);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(scene.lbImg.style.visibility, "");

  /* lbImg 无尺寸 → 目标退回 #lbFrame 矩形 */
  M.lightboxFlyIn(scene.trigger);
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
  assert.equal(rec.fromVars.left, 80);
  assert.equal(rec.fromVars.top, 200);
  assert.equal(rec.fromVars.width, 120);
  assert.equal(rec.fromVars.height, 120);
  assert.equal(rec.fromVars.borderRadius, 10);
  assert.equal(rec.toVars.left, 300);
  assert.equal(rec.toVars.top, 100);
  assert.equal(rec.toVars.width, 500);
  assert.equal(rec.toVars.height, 400);
  assert.equal(rec.toVars.borderRadius, 14);
  assert.equal(rec.toVars.duration, 0.48);
  assert.equal(rec.toVars.ease, "power3.inOut");

  /* 完成：移除克隆、恢复 #lbImg 可见性 */
  rec.toVars.onComplete();
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(scene.lbImg.style.visibility, "");
});

test("lightboxFlyIn while another flight is running cancels the old clone; flyOut flies back to trigger", () => {
  const env = createEnv({});
  const M = env.M;
  const scene = setupLightbox(env, {});
  /* 第一次飞入进行中（未完成） */
  M.lightboxFlyIn(scene.trigger);
  const first = env.calls.fromTo[0];
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 1);

  /* 第二次飞入（快速关开）：先杀掉上一次 tween、移除旧克隆，再建新克隆 */
  M.lightboxFlyIn(scene.trigger);
  assert.equal(first.killed, true);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 1);
  assert.notEqual(env.calls.fromTo[1].target, first.target);
  assert.equal(scene.lbImg.style.visibility, "hidden");

  /* 飞入完成后关闭：lbImg 这时有 src 与有效矩形 → 从 lbImg 矩形飞回 trigger img 矩形 */
  const second = env.calls.fromTo[1];
  scene.lbImg.src = "blob:full-1";
  scene.lbImg._rect = fakeRect(320, 120, 460, 360);
  second.toVars.onComplete();
  assert.equal(scene.lbImg.style.visibility, "");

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
  out.vars.onComplete();
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(env.calls.to.length, 1);

  /* 飞出完成后再次关闭：没有 trigger 记录 → 不再产生任何动画 */
  M.lightboxFlyOut(scene.lightbox);
  assert.equal(env.calls.to.length, 1);
});

test("lightboxFlyOut edge cases: in-flight fly-in, detached trigger, missing lbImg src, trigger-only rect", () => {
  const env = createEnv({});
  const M = env.M;

  /* 1) 飞入进行中立刻关闭：旧克隆先被清理，再从相框飞回触发缩略图 */
  const a = setupLightbox(env, {});
  M.lightboxFlyIn(a.trigger);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 1);
  M.lightboxFlyOut(a.lightbox);
  assert.equal(env.calls.fromTo[0].killed, true);
  assert.equal(env.calls.to.length, 1);
  assert.equal(env.calls.to[0].target.src, "blob:thumb-1");
  assert.equal(env.calls.to[0].target.parentNode, env.doc.body);
  /* lbImg 没有 src → 起始矩形退回 #lbFrame（300,100,500,400） */
  assert.equal(env.calls.to[0].target.style.left, "300px");
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 1);
  env.calls.to[0].vars.onComplete();
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);

  /* 2) 触发按钮已脱离 DOM：只清理，不创建飞出克隆 */
  M.lightboxFlyIn(a.trigger);
  env.calls.fromTo[1].toVars.onComplete();
  a.trigger.isConnected = false;
  const beforeTo = env.calls.to.length;
  M.lightboxFlyOut(a.lightbox);
  assert.equal(env.calls.to.length, beforeTo);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  a.trigger.isConnected = true;

  /* 3) 触发按钮内没有 img（或 img 零尺寸）→ 飞回 trigger 自身矩形 */
  a.trigger._queryMap.img = null;
  a.trigger._rect = fakeRect(50, 60, 100, 80);
  M.lightboxFlyIn(a.trigger); /* 无 img → 不飞入 */
  assert.equal(env.calls.fromTo.length, 2);
  /* 恢复 img 后再飞入 + 完成，然后移除 img 测 fallback */
  a.trigger._queryMap.img = a.thumb;
  M.lightboxFlyIn(a.trigger);
  env.calls.fromTo[2].toVars.onComplete();
  a.thumb._rect = fakeRect(0, 0, 0, 0);
  M.lightboxFlyOut(a.lightbox);
  const out2 = env.calls.to[env.calls.to.length - 1];
  assert.equal(out2.vars.left, 50);
  assert.equal(out2.vars.top, 60);
  assert.equal(out2.vars.width, 100);
  assert.equal(out2.vars.height, 80);
  assert.equal(out2.target.src, "blob:thumb-1");
  out2.vars.onComplete();

  /* 4) 没飞入过（lbFlight 为空）：flyOut 是安全的 no-op */
  const beforeTo3 = env.calls.to.length;
  M.lightboxFlyOut(a.lightbox);
  assert.equal(env.calls.to.length, beforeTo3);
});

test("killAll removes stray flight clones, restores #lbImg visibility and clears lbFlight", () => {
  const env = createEnv({});
  const M = env.M;
  const scene = setupLightbox(env, {});
  M.lightboxFlyIn(scene.trigger);
  assert.equal(scene.lbImg.style.visibility, "hidden");
  /* 人为再塞一个残留克隆 */
  const stray = env.doc.createElement("img");
  stray.className = "lb-flight-clone";
  env.doc.body.appendChild(stray);
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 2);

  M.killAll();
  assert.equal(env.doc.querySelectorAll(".lb-flight-clone").length, 0);
  assert.equal(scene.lbImg.style.visibility, "");
  /* lbFlight 已清空：再关闭不会飞回 */
  const beforeTo = env.calls.to.length;
  M.lightboxFlyOut(scene.lightbox);
  assert.equal(env.calls.to.length, beforeTo);
  /* 重复 killAll 也安全 */
  assert.doesNotThrow(() => M.killAll());
});
