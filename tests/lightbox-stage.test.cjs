const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("lightbox backdrop markup provides two crossfade layers and a veil before the stars", () => {
  const html = read("index.html");
  const start = html.indexOf('id="lbBackdrop"');
  const starAt = html.indexOf("lb-star s1", start);
  assert.ok(start > 0 && starAt > start, "lbBackdrop / stars missing");
  const block = html.slice(start, starAt);
  assert.match(block, /<img[^>]+id="lbBackdropA"[^>]+class="lb-backdrop-img"/);
  assert.match(block, /<img[^>]+id="lbBackdropB"[^>]+class="lb-backdrop-img"/);
  assert.match(block, /class="lb-backdrop-veil"/);
});

test("shell.css styles blurred backdrop crossfade, photo breathing and mobile blur", () => {
  const css = read("css/shell.css");
  assert.match(css, /#lightbox\s*\{[\s\S]*?\.lb-backdrop-img/);
  assert.match(css, /\.lb-backdrop-img\s*\{[^}]*filter:\s*blur\(/);
  assert.match(css, /\.lb-backdrop-img\s*\{[^}]*transition:\s*opacity/);
  assert.match(css, /\.lb-backdrop-img\.is-on\s*\{[^}]*opacity:\s*1/);
  assert.match(css, /\.lb-backdrop-veil\s*\{[^}]*background:/);
  assert.match(css, /@keyframes lb-img-breathe\s*\{[\s\S]*?scale\(1\.035\)/);
  assert.match(css, /#lbImg\.is-ready\s*\{[^}]*animation:\s*[^;]*lb-img-in[^;]*lb-img-breathe/);
  assert.match(css, /@media \(max-width: 860px\)\s*\{[\s\S]*\.lb-backdrop-img\s*\{[^}]*blur\(22px\)[^}]*\}/);
});

test("shell.css reduced-motion disables backdrop transitions", () => {
  const css = read("css/shell.css");
  const mediaAt = css.lastIndexOf("@media (prefers-reduced-motion: reduce)");
  assert.ok(mediaAt > 0, "reduced-motion block missing");
  const block = css.slice(mediaAt);
  assert.match(block, /\.lb-backdrop-img\s*\{[^}]*transition:\s*none\s*!important/);
});

test("StPageFlip book mode wires script, container and page styles", () => {
  const html = read("index.html");
  const css = read("css/shell.css");
  assert.match(html, /<script src="js\/page-flip\.browser\.js\?v=[^"]+"><\/script>/);
  assert.ok(fs.existsSync(path.join(ROOT, "js/page-flip.browser.js")), "vendored page-flip bundle must exist");
  assert.ok(html.indexOf("js/page-flip.browser.js") < html.indexOf("js/app.js"));
  const bookAt = html.indexOf('id="lbBookWrap"');
  const captionAt = html.indexOf('class="lb-caption paper-card"');
  const frameClose = html.indexOf("</figure>");
  assert.ok(bookAt > frameClose && captionAt > bookAt, "#lbBookWrap should sit between #lbFrame and .lb-caption");
  assert.match(html, /id="lbBookWrap"[^>]+class="lb-book-wrap hidden"/);
  assert.match(css, /\.lb-book-wrap\s*\{[^}]*grid-column:\s*1/);
  assert.match(css, /\.lb-book-wrap\s*\{[^}]*pointer-events:\s*auto/);
  assert.match(css, /\.lb-book-page\s*\{[^}]*background:/);
  assert.match(css, /\.lb-book-mount\s*\{[^}]*position:\s*absolute/);
  assert.match(css, /\.lb-book-img\s*\{[^}]*object-fit:\s*contain/);
  assert.match(css, /\.lb-book-img\s*\{[^}]*position:\s*absolute/);
  assert.match(css, /\.lb-book-img\[data-shown\]\s*\{[^}]*opacity:\s*1/);
  assert.match(css, /\.lb-book-wrap\s*\{[^}]*touch-action:\s*none/);
  assert.match(css, /\.lb-book-wrap\.is-prev-mirror\s+\.lb-book\s*\{[^}]*scaleX\(-1\)/);
  assert.match(css, /\.lb-book-wrap\.is-prev-mirror\s+\.lb-book-mount\s*\{[^}]*scaleX\(-1\)/);
  assert.match(css, /\.lb-book-canvas\s*\{[^}]*position:\s*relative/);
  assert.match(css, /\.lb-book-canvas\s*\{[^}]*padding-bottom:\s*125%/);
  assert.match(css, /\.lb-book-canvas\s+\.lb-book-page\s*\{[^}]*display:\s*none/);
  assert.match(css, /\.lb-book-canvas\s+\.lb-book-page\.is-active\s*\{[^}]*display:\s*block/);
  assert.match(css, /\.lb-flip-canvas\s*\{[^}]*position:\s*absolute/);
  assert.match(css, /\.lb-flip-canvas\s*\{[^}]*pointer-events:\s*none/);
  assert.match(css, /\.lb-flip-canvas\.is-on\s*\{[^}]*display:\s*block/);
  assert.doesNotMatch(css, /\.lb-book-simple/);
  assert.doesNotMatch(css, /@keyframes lb-simple-turn/);
  assert.match(css, /@media \(max-width: 860px\)\s*\{[\s\S]*\.lb-book-wrap\s*\{[^}]*width:/);
  const motionCss = read("css/motion.css");
  assert.match(motionCss, /body\.lb-flying\s+\.lb-book-wrap\s*\{[^}]*animation:\s*none/);
  const ui = read("js/ui.js");
  assert.match(ui, /lbCanvasCurlGeom/);
  assert.match(ui, /lbCanvasDrawFrame/);
  assert.match(ui, /lbCanvasEnsureSnapshot/);
  assert.doesNotMatch(ui, /lb-book-simple|lbOpenSimpleBook|lbSimpleFlip/);
});

test("legacy hand-written page-turn helpers are removed from runtime code and markup", () => {
  const motion = read("js/motion.js");
  const ui = read("js/ui.js");
  const html = read("index.html");
  const css = read("css/shell.css");
  assert.doesNotMatch(motion, /lightboxTurn|lightboxDrag|cancelLightboxTurn|lbTurnVeil|lbCaptionCard|lbTurnPerspective/);
  assert.doesNotMatch(ui, /lightboxTurn|lightboxDrag|cancelLightboxTurn|lbPrepareImage|lbSignalReady|pendingReady|is-turn/);
  assert.doesNotMatch(html, /lbTurnVeil|lb-turn-veil|lbCaption/);
  assert.doesNotMatch(css, /lb-turn-veil|is-ready\.is-turn|#lbImg\.is-turn/);
  assert.doesNotMatch(html, /id="lbPrev"|id="lbNext"|lb-nav|lb-prev|lb-next/);
  assert.doesNotMatch(ui, /lbPrev|lbNext/);
  assert.doesNotMatch(css, /\.lb-nav|\.lb-prev|\.lb-next/);
});

/* ── ui.js 观片器（假 DOM + 假 St.PageFlip） ─────────────────────── */
function uiNode(id, tag, className) {
  const el = {
    nodeType: 1,
    id: id || "",
    tagName: String(tag || "DIV").toUpperCase(),
    className: className || "",
    textContent: "",
    scrollTop: 0,
    children: [],
    parentNode: null,
    attributes: {},
    listeners: {},
    style: {},
    _classes: {},
    onload: null,
    onerror: null,
    complete: false,
    naturalWidth: 0,
  };
  el.classList = {
    add(name) { el._classes[name] = true; },
    remove(name) { delete el._classes[name]; },
    contains(name) { return !!el._classes[name]; },
    toggle(name, on) {
      if (on === undefined) on = !el._classes[name];
      if (on) el._classes[name] = true;
      else delete el._classes[name];
      return !!on;
    },
  };
  el.setAttribute = (k, v) => { el.attributes[k] = String(v); };
  el.getAttribute = (k) => (Object.prototype.hasOwnProperty.call(el.attributes, k) ? el.attributes[k] : null);
  el.hasAttribute = (k) => Object.prototype.hasOwnProperty.call(el.attributes, k);
  el.removeAttribute = (k) => { delete el.attributes[k]; };
  el.addEventListener = (name, fn) => { (el.listeners[name] = el.listeners[name] || []).push(fn); };
  el.appendChild = (child) => { child.parentNode = el; el.children.push(child); return child; };
  el.removeChild = (child) => {
    const i = el.children.indexOf(child);
    if (i >= 0) el.children.splice(i, 1);
    child.parentNode = null;
    return child;
  };
  el.querySelector = () => null;
  el.querySelectorAll = () => [];
  el.closest = () => null;
  el.contains = (node) => node === el;
  el.focus = () => {};
  el.getClientRects = () => [];
  el.click = (() => { el.clicked = (el.clicked || 0) + 1; });
  el.fire = (name, event) => {
    const list = (el.listeners[name] || []).slice();
    list.forEach((fn) => fn(event || {}));
  };
  Object.defineProperty(el, "src", {
    get() { return el.attributes.src || ""; },
    set(v) { el.attributes.src = String(v); },
  });
  return el;
}

function makeFakeCtx(owner) {
  function gradient() {
    return { stops: [], addColorStop(offset, color) { this.stops.push([offset, color]); } };
  }
  const ctx = {
    canvas: owner,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    shadowColor: "",
    shadowBlur: 0,
    shadowOffsetY: 0,
    _ops: [],
    _clips: [],
    _path: null,
    save() { this._ops.push(["save"]); },
    restore() { this._ops.push(["restore"]); },
    setTransform(...args) { this._ops.push(["setTransform"].concat(args)); },
    translate(x, y) { this._ops.push(["translate", x, y]); },
    rotate(a) { this._ops.push(["rotate", a]); },
    scale(x, y) { this._ops.push(["scale", x, y]); },
    beginPath() { this._path = { pts: [], quads: [] }; },
    moveTo(x, y) {
      if (!this._path) this._path = { pts: [], quads: [] };
      this._path.pts.push({ x, y });
    },
    lineTo(x, y) {
      if (!this._path) this._path = { pts: [], quads: [] };
      this._path.pts.push({ x, y });
    },
    quadraticCurveTo(cx, cy, x, y) {
      if (!this._path) this._path = { pts: [], quads: [] };
      this._path.quads.push({ cx, cy, x, y });
      this._path.pts.push({ x, y });
    },
    bezierCurveTo(...args) {
      if (!this._path) this._path = { pts: [], quads: [] };
      this._path.pts.push({ x: args[4], y: args[5] });
    },
    arc(cx, cy) {
      if (!this._path) this._path = { pts: [], quads: [] };
      this._path.pts.push({ x: cx, y: cy });
    },
    closePath() {},
    rect(x, y, w, h) {
      if (!this._path) this._path = { pts: [], quads: [] };
      this._path.pts.push({ x, y }, { x: x + w, y: y + h });
    },
    clip() {
      this._clips.push(this._path ? JSON.parse(JSON.stringify(this._path)) : null);
      this._ops.push(["clip"]);
    },
    fill() { this._ops.push(["fill"]); },
    stroke() { this._ops.push(["stroke"]); },
    fillRect(x, y, w, h) { this._ops.push(["fillRect", x, y, w, h]); },
    clearRect(x, y, w, h) { this._ops.push(["clearRect", x, y, w, h]); },
    drawImage(img, x, y, w, h) { this._ops.push(["drawImage", img, x, y, w, h]); },
    createLinearGradient(x0, y0, x1, y1) {
      this._ops.push(["linearGradient", x0, y0, x1, y1]);
      return gradient();
    },
    createRadialGradient(...args) {
      this._ops.push(["radialGradient"].concat(args));
      return gradient();
    },
  };
  return ctx;
}

function loadUI(opts) {
  const o = opts || {};
  const calls = {
    flyOut: 0, flyIn: 0, flyInTarget: null, flyOutTarget: null, locked: [],
    books: [], flipNext: 0, flipPrev: 0, destroyed: 0,
    canvases: [], rafQueue: new Map(), rafNext: 1, cancelledRafs: [],
    thumbRequests: [], fullRequests: [], windowListeners: {}, created: [],
  };
  const doc = {
    _byId: {},
    _listeners: {},
    body: uiNode("body", "BODY"),
    documentElement: uiNode("html", "HTML"),
    activeElement: null,
    getElementById(id) { return doc._byId[id] || null; },
    createElement(tag) {
      const node = uiNode("", tag);
      calls.created.push(node);
      if (String(tag || "").toLowerCase() === "canvas") {
        calls.canvases.push(node);
        if (o.noCanvas2d) {
          node.getContext = () => null;
        } else {
          node.getContext = (type) => {
            if (type !== "2d") return null;
            if (!node._ctx) node._ctx = makeFakeCtx(node);
            return node._ctx;
          };
        }
      }
      return node;
    },
    addEventListener(name, fn) { (doc._listeners[name] = doc._listeners[name] || []).push(fn); },
    querySelector(sel) { return sel === "#lightbox .lb-caption" ? doc._byId.lbCaption : null; },
    contains() { return true; },
  };
  doc.fire = (name, event) => {
    const list = (doc._listeners[name] || []).slice();
    list.forEach((fn) => fn(event || {}));
  };

  const overlay = uiNode("lightbox", "DIV");
  overlay.setAttribute("data-overlay", "");
  overlay.setAttribute("data-overlay-no-backdrop-close", "");
  const caption = uiNode("lbCaption", "DIV", "lb-caption paper-card");
  const lbStage = uiNode("lbStage", "DIV", "lb-stage");
  overlay.querySelector = (sel) => (sel === ".lb-caption" ? caption : (sel === ".lb-stage" ? lbStage : null));
  doc._byId.lightbox = overlay;
  doc._byId.lbCaption = caption;
  doc._byId.lbStage = lbStage;
  const ids = [
    ["lbBackdropA", "IMG"], ["lbBackdropB", "IMG"], ["lbFrame", "FIGURE"], ["lbImg", "IMG"],
    ["lbBookWrap", "DIV"], ["lbSpinner", "DIV"], ["lbTitle", "H2"], ["lbMeta", "P"], ["lbBody", "P"],
    ["lbTags", "DIV"],
    ["lbCount", "SPAN"],
    ["lbZoom", "DIV"], ["lbZoomStage", "DIV"], ["lbZoomCanvas", "DIV"], ["lbZoomImg", "IMG"],
    ["lbZoomSpinner", "DIV"], ["lbZoomClose", "BUTTON"], ["lbZoomOpen", "BUTTON"],
    ["lbSave", "BUTTON"],
  ];
  ids.forEach(([id, tag]) => {
    const node = uiNode(id, tag);
    if (id === "lbBody") node.classList.add("hidden");
    if (id === "lbBookWrap") node.classList.add("hidden");
    if (id === "lbZoom") node.setAttribute("aria-hidden", "true");
    doc._byId[id] = node;
  });
  doc._byId.lbZoomSpinner.classList.add("hidden");

  const motion = {
    lockScroll(locked) { calls.locked.push(locked); },
    lightboxFlyIn(trigger, target) { calls.flyIn += 1; calls.flyInTarget = target || null; },
    lightboxFlyOut(overlayEl, target) { calls.flyOut += 1; calls.flyOutTarget = target || null; },
  };

  const timers = [];
  calls.timers = timers;
  const windowTarget = {
    addEventListener(name, fn) { (calls.windowListeners[name] = calls.windowListeners[name] || []).push(fn); },
    removeEventListener(name, fn) {
      const list = calls.windowListeners[name] || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
  };
  const sandbox = {
    document: doc,
    FootprintsMotion: motion,
    PointerEvent: function PointerEvent() {},
    navigator: { userAgent: o.android ? "Mozilla/5.0 (Linux; Android 14; ALI-AN00) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36 XWEB/1300 MicroMessenger/8.0" : "" },
    devicePixelRatio: o.dpr || 1,
    addEventListener: windowTarget.addEventListener,
    removeEventListener: windowTarget.removeEventListener,
    requestAnimationFrame(fn) {
      const id = calls.rafNext;
      calls.rafNext += 1;
      calls.rafQueue.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      calls.cancelledRafs.push(id);
      calls.rafQueue.delete(id);
    },
    matchMedia(query) {
      return { matches: !!o.reduced && query.indexOf("prefers-reduced-motion") !== -1 };
    },
    setTimeout(fn, ms) {
      const timer = { fn, ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimeout(timer) { if (timer && typeof timer === "object") timer.cleared = true; },
  };
  if (o.withImage) {
    function FakeImage() {
      this.onload = null;
      this.onerror = null;
      this._src = "";
    }
    Object.defineProperty(FakeImage.prototype, "src", {
      get() { return this._src; },
      set(v) {
        this._src = String(v);
        if (typeof this.onload === "function") this.onload();
      },
    });
    sandbox.Image = FakeImage;
  }
  if (o.useBook) {
    function FakePageFlip(host, settings) {
      if (o.throwBook) throw new Error("pageflip boom");
      this.host = host;
      this.settings = settings;
      this.listeners = {};
      this.index = settings.startPage || 0;
      this.pages = [];
      calls.books.push(this);
    }
    FakePageFlip.prototype.on = function (name, fn) { (this.listeners[name] = this.listeners[name] || []).push(fn); };
    FakePageFlip.prototype.emit = function (name, data) { (this.listeners[name] || []).slice().forEach((fn) => fn({ data, object: this })); };
    FakePageFlip.prototype.loadFromHTML = function (pages) {
      this.pages = pages;
      if (o.copyCache) {
        pages.forEach((pageEl) => {
          if (this.host) this.host.appendChild(pageEl);
          pageEl.element = pageEl;
          pageEl.copiedElement = null;
          pageEl.temporaryCopy = null;
          pageEl.newTemporaryCopy = function () {
            if (this.temporaryCopy) return this.temporaryCopy;
            const clone = uiNode("", "DIV", this.className);
            const mount = uiNode("", "DIV", "lb-book-mount");
            const base = this.children[0].children[0];
            const cimg = uiNode("", "IMG", "lb-book-img");
            Object.assign(cimg.attributes, base.attributes);
            cimg.decode = function () {
              calls.copyDecodes = (calls.copyDecodes || 0) + 1;
              return Promise.resolve();
            };
            mount.appendChild(cimg);
            clone.appendChild(mount);
            clone.querySelectorAll = (sel) => (sel === "img" ? [cimg] : []);
            this.copiedElement = clone;
            if (this.parentNode) this.parentNode.appendChild(clone);
            this.temporaryCopy = { getElement: () => clone };
            return this.temporaryCopy;
          };
          pageEl.hideTemporaryCopy = function () {
            if (!this.temporaryCopy) return;
            if (this.copiedElement && this.copiedElement.style) this.copiedElement.style.cssText = "display: none";
          };
          pageEl.getTemporaryCopy = function () { return this.temporaryCopy; };
        });
      }
      this.emit("flip", this.index);
    };
    FakePageFlip.prototype.flipNext = function () {
      calls.flipNext += 1;
      if (this.index < this.pages.length - 1) { this.index += 1; this.emit("flip", this.index); }
    };
    FakePageFlip.prototype.flipPrev = function () {
      calls.flipPrev += 1;
      if (this.index > 0) { this.index -= 1; this.emit("flip", this.index); }
    };
    FakePageFlip.prototype.getCurrentPageIndex = function () { return this.index; };
    FakePageFlip.prototype.destroy = function () { calls.destroyed += 1; this.destroyed = true; };
    sandbox.St = { PageFlip: FakePageFlip };
  }
  sandbox.window = sandbox;
  vm.runInNewContext(read("js/ui.js"), sandbox);
  const UI = sandbox.FootprintsUI;
  const urls = o.urls || { m1: "blob:thumb-1", m2: "blob:thumb-2", m3: "blob:thumb-3" };
  UI.initOverlays();
  UI.initLightbox({
    getThumbUrl(id) {
      calls.thumbRequests.push(id);
      return Promise.resolve(id === "missing" ? "" : (urls[id] || ""));
    },
    getFullUrl(id) {
      calls.fullRequests.push(id);
      if (typeof o.getFullUrl === "function") return o.getFullUrl(id);
      return Promise.resolve(id ? "blob:full-" + id : "");
    },
  });
  return { UI, doc, overlay, calls, motion, nodes: doc._byId, windowTarget, sandbox };
}

function uiItems() {
  return [
    { mediaId: "m1", title: "标题一", meta: "2026.12.20", record: { id: "r1", title: "标题一", content: "正文一" } },
    { mediaId: "m2", title: "标题二", meta: "2026.12.19", record: { id: "r2", title: "标题二", content: "正文二" } },
    { mediaId: "m3", title: "标题三", meta: "2026.12.18", record: { id: "r3", title: "标题三", content: "" } },
  ];
}

function flushUi() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function runTimers(calls, ms) {
  const list = (calls.timers || []).filter((t) => !t.cleared && t.ms === ms);
  list.forEach((t) => { t.cleared = true; t.fn(); });
}

function canvasBookParts(env) {
  const wrap = env.nodes.lbBookWrap;
  const host = wrap.children[0];
  const pages = host ? host.children.filter((ch) => ch.className && ch.className.indexOf("lb-book-page") === 0) : [];
  const canvas = host ? host.children.find((ch) => ch.className === "lb-flip-canvas") : null;
  return { host, pages, canvas, ctx: canvas && canvas._ctx };
}

function snapshotCanvases(env) {
  const { canvas } = canvasBookParts(env);
  return env.calls.canvases.filter((c) => c !== canvas);
}

function stepRaf(env, ts) {
  const pending = Array.from(env.calls.rafQueue.entries());
  env.calls.rafQueue.clear();
  pending.forEach(([, fn]) => fn(ts));
}

function resetCanvasLog(env) {
  const { ctx } = canvasBookParts(env);
  if (!ctx) return;
  ctx._ops.length = 0;
  ctx._clips.length = 0;
}

function findTargetClip(env, mirror, width, height) {
  const W = width || 320;
  const H = height || 400;
  const targetX = mirror ? 0 : W;
  const { ctx } = canvasBookParts(env);
  const clips = (ctx && ctx._clips) || [];
  return clips.find((c) => c && c.quads.length === 1 && c.pts.length === 4
    && Math.abs(c.pts[2].x - targetX) < 1e-6
    && Math.abs(c.pts[3].x - targetX) < 1e-6
    && Math.abs(c.pts[2].y - H) < 1e-6
    && Math.abs(c.pts[3].y - 0) < 1e-6);
}

function lastDrawImage(ctx) {
  const ops = (ctx && ctx._ops) || [];
  for (let i = ops.length - 1; i >= 0; i -= 1) {
    if (ops[i][0] === "drawImage") return ops[i];
  }
  return null;
}

function fireWindowResize(env) {
  (env.calls.windowListeners.resize || []).slice().forEach((fn) => fn({}));
}

test("openLightbox renders the first photo and fades the blurred backdrop in on load", async () => {
  const env = loadUI({});
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const n = env.nodes;
  assert.equal(n.lbTitle.textContent, "标题一");
  assert.equal(n.lbCount.textContent, "1 / 3");
  assert.equal(n.lbImg.getAttribute("src"), "blob:full-m1");
  assert.equal(n.lbBody.classList.contains("hidden"), false);

  assert.equal(n.lbBackdropA.getAttribute("src"), "blob:thumb-1");
  assert.equal(n.lbBackdropA.classList.contains("is-on"), false);
  n.lbBackdropA.onload();
  assert.equal(n.lbBackdropA.classList.contains("is-on"), true);
  assert.equal(n.lbBackdropB.classList.contains("is-on"), false);
});

test("lightbox renders read-only record tags on its caption", async () => {
  const env = loadUI({});
  const items = uiItems();
  items[0].record.tags = [];
  env.UI.openLightbox(items, 0);
  await flushUi();
  const n = env.nodes;
  assert.equal(n.lbTags.classList.contains("hidden"), true);

  items[0].record.tags = [" 户外 ", "日常", "户外", ""];
  env.UI.openLightbox(items, 0);
  await flushUi();
  assert.equal(n.lbTags.classList.contains("hidden"), false);
  assert.deepEqual(n.lbTags.children.map((c) => c.textContent), ["户外", "日常"]);
  assert.ok(n.lbTags.children.every((c) => c.className === "lb-tag"));

  items[0].record = {};
  env.UI.openLightbox(items, 0);
  await flushUi();
  assert.equal(n.lbTags.classList.contains("hidden"), true);
});

test("legacy fallback switches photos immediately via keys", async () => {
  const env = loadUI({});
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const n = env.nodes;

  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  assert.equal(n.lbTitle.textContent, "标题二");
  assert.equal(n.lbCount.textContent, "2 / 3");
  await flushUi();
  assert.equal(n.lbImg.getAttribute("src"), "blob:full-m2");

  env.doc.fire("keydown", { key: "ArrowLeft", preventDefault() {} });
  assert.equal(n.lbTitle.textContent, "标题一");
  assert.equal(n.lbCount.textContent, "1 / 3");

  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  assert.equal(n.lbTitle.textContent, "标题三");
  assert.equal(n.lbCount.textContent, "3 / 3");
});

test("legacy frame swipe pages past the threshold and ignores short or vertical drags", async () => {
  const env = loadUI({});
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const frame = env.nodes.lbFrame;
  const n = env.nodes;

  frame.fire("pointerdown", { pointerId: 1, pointerType: "touch", clientX: 200, clientY: 300, button: 0 });
  env.doc.fire("pointerup", { pointerId: 1, clientX: 110, clientY: 304 });
  assert.equal(n.lbTitle.textContent, "标题二");

  frame.fire("pointerdown", { pointerId: 2, pointerType: "touch", clientX: 200, clientY: 300, button: 0 });
  env.doc.fire("pointerup", { pointerId: 2, clientX: 170, clientY: 302 });
  assert.equal(n.lbTitle.textContent, "标题二");

  frame.fire("pointerdown", { pointerId: 3, pointerType: "touch", clientX: 200, clientY: 300, button: 0 });
  env.doc.fire("pointerup", { pointerId: 3, clientX: 192, clientY: 240 });
  assert.equal(n.lbTitle.textContent, "标题二");

  frame.fire("pointerdown", { pointerId: 4, pointerType: "touch", clientX: 100, clientY: 300, button: 0 });
  env.doc.fire("pointerup", { pointerId: 4, clientX: 200, clientY: 302 });
  assert.equal(n.lbTitle.textContent, "标题一");
});

test("backdrop crossfades layers, skips duplicate urls and cleans up on close", async () => {
  const env = loadUI({ urls: { m1: "blob:thumb-1", m2: "blob:thumb-2", m3: "blob:thumb-1" } });
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const n = env.nodes;
  n.lbBackdropA.onload();
  assert.equal(n.lbBackdropA.classList.contains("is-on"), true);

  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  await flushUi();
  assert.equal(n.lbBackdropB.getAttribute("src"), "blob:thumb-2");
  assert.equal(n.lbBackdropA.classList.contains("is-on"), true, "old layer stays until new image loads");
  assert.equal(n.lbBackdropB.classList.contains("is-on"), false);
  n.lbBackdropB.onload();
  assert.equal(n.lbBackdropB.classList.contains("is-on"), true);
  assert.equal(n.lbBackdropB.style.zIndex, "2", "new layer fades in above the old one");
  assert.equal(n.lbBackdropA.classList.contains("is-on"), true, "old layer stays opaque underneath until crossfade ends");
  assert.equal(n.lbBackdropA.style.zIndex, "1");
  runTimers(env.calls, 600);
  assert.equal(n.lbBackdropA.classList.contains("is-on"), false);

  /* 第三张缩略图与第一张同 URL：切回已加载过的 A 层直接交叉淡入 */
  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  await flushUi();
  assert.equal(n.lbBackdropA.classList.contains("is-on"), true);
  assert.equal(n.lbBackdropA.style.zIndex, "2");
  assert.equal(n.lbBackdropB.classList.contains("is-on"), true, "B stays beneath A until its fade-out timer");
  runTimers(env.calls, 600);
  assert.equal(n.lbBackdropB.classList.contains("is-on"), false);

  env.UI.closeOverlay("lightbox");
  assert.equal(env.calls.flyOut, 1);
  assert.equal(n.lbBackdropA.classList.contains("is-on"), false);
  assert.equal(n.lbBackdropB.classList.contains("is-on"), false);
  assert.equal(n.lbBackdropA.getAttribute("src"), null);
  assert.equal(n.lbBackdropB.getAttribute("src"), null);
});

test("book mode mounts StPageFlip with single-page settings, warms nearby pages and skips fly-in without opener", async () => {
  const env = loadUI({ useBook: true });
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const n = env.nodes;
  assert.equal(env.calls.books.length, 1);
  assert.equal(env.calls.flyIn, 0);
  const book = env.calls.books[0];
  assert.equal(book.settings.startPage, 0);
  assert.equal(book.settings.size, "stretch");
  assert.equal(book.settings.usePortrait, true);
  assert.equal(book.settings.mobileScrollSupport, false);
  assert.equal(book.settings.useMouseEvents, true);
  assert.equal(book.settings.disableFlipByClick, true, "portrait back flip goes through the mirrored-forward wrapper");
  assert.equal(book.pages.length, 3);
  assert.equal(book.pages[0].className, "lb-book-page");
  const mount = book.pages[0].children[0];
  assert.equal(mount.className.indexOf("lb-book-mount") !== -1, true);
  const imgs = book.pages.map((p) => p.children[0].children[0]);
  assert.equal(imgs[0].className, "lb-book-img");
  const overlays = book.pages.map((p) => p.children[0].children[1]);
  assert.equal(overlays[0].className, "lb-book-img");
  assert.equal(overlays[0].getAttribute("aria-hidden"), "true");
  assert.equal(n.lbFrame.classList.contains("hidden"), true);
  assert.equal(n.lbBookWrap.classList.contains("hidden"), false);
  assert.equal(n.lbBookWrap.children.length, 1);
  assert.equal(n.lbBookWrap.children[0].id, "lbBook");
  assert.equal(n.lbTitle.textContent, "标题一");
  assert.equal(n.lbCount.textContent, "1 / 3");
  assert.equal(n.lbBackdropA.getAttribute("src"), "blob:thumb-1");

  /* 预热相邻页原图；再远一页只预取缩略图（无 Image 环境下直接落到主图） */
  assert.equal(imgs[0].getAttribute("src"), "blob:full-m1");
  assert.equal(imgs[1].getAttribute("src"), "blob:full-m2");
  assert.equal(imgs[2].getAttribute("src"), "blob:thumb-3");
});

test("book mode crossfades decoded full image over thumb without flashing a visible src swap", async () => {
  const env = loadUI({ useBook: true, withImage: true });
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const book = env.calls.books[0];
  const mount = book.pages[0].children[0];
  const base = mount.children[0];
  const overlay = mount.children[1];
  assert.equal(base.getAttribute("src"), "blob:thumb-1");
  assert.equal(base.getAttribute("data-shown"), null);
  assert.equal(overlay.getAttribute("src"), "blob:full-m1");
  assert.equal(overlay.getAttribute("data-shown"), null);

  /* 缩略图解码完成先铺底层，撤掉骨架微光 */
  base.onload();
  assert.equal(base.getAttribute("data-shown"), "1");
  assert.equal(mount.classList.contains("is-loading"), false);

  /* 原图在上层淡入，此时不直接替换可见底层 src */
  overlay.onload();
  assert.equal(overlay.getAttribute("data-shown"), "1");
  assert.equal(base.getAttribute("src"), "blob:thumb-1");

  /* 淡入覆盖完成后再把底层换成原图并清掉上层 */
  runTimers(env.calls, 280);
  base.onload();
  assert.equal(base.getAttribute("src"), "blob:full-m1");
  assert.equal(base.getAttribute("data-shown"), "1");
  assert.equal(overlay.getAttribute("data-shown"), null);
  assert.equal(overlay.getAttribute("src"), null);

  env.UI.closeOverlay("lightbox");
  assert.equal(env.calls.flyOutTarget, base, "flight target stays the stable base book image");
});

test("book mode keeps a hidden pre-decoded page copy for flicker-free flipping", async () => {
  const env = loadUI({ useBook: true, copyCache: true });
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const book = env.calls.books[0];
  const page0 = book.pages[0];
  const page1 = book.pages[1];
  assert.ok(page0.temporaryCopy, "current page copy is pre-created");
  assert.equal(page0.copiedElement.parentNode, page0.parentNode);
  assert.equal(page0.copiedElement.style.cssText, "display: none");
  const cloneImg = page0.copiedElement.querySelectorAll("img")[0];
  assert.equal(cloneImg.getAttribute("src"), "blob:full-m1");
  assert.ok(env.calls.copyDecodes >= 1, "clone image is decoded before the flip");
  assert.equal(page1.temporaryCopy, null, "only the current page keeps a warm copy");

  /* 库每帧 clear 调 hideTemporaryCopy 时只隐藏副本元素，保留对象供翻页复用 */
  page0.hideTemporaryCopy();
  assert.ok(page0.temporaryCopy);
  assert.equal(page0.copiedElement.style.cssText, "display: none");

  /* 翻到下一页：为新当前页预建副本，旧页副本移除 */
  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  assert.ok(page1.temporaryCopy, "new current page copy is pre-created");
  assert.equal(page1.copiedElement.style.cssText, "display: none");
  assert.equal(page1.copiedElement.querySelectorAll("img")[0].getAttribute("src"), "blob:full-m2");
  assert.equal(page0.temporaryCopy, null);
  assert.equal(page0.copiedElement, null);
});

test("book mode flips via keys, updates meta and destroys cleanly on close", async () => {
  const env = loadUI({ useBook: true });
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const n = env.nodes;
  const book = env.calls.books[0];

  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  assert.equal(env.calls.flipNext, 1);
  assert.equal(n.lbTitle.textContent, "标题二");
  assert.equal(n.lbCount.textContent, "2 / 3");
  assert.equal(env.UI.currentLightboxMediaId(), "m2");

  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  assert.equal(env.calls.flipNext, 2);
  assert.equal(n.lbTitle.textContent, "标题三");
  assert.equal(n.lbCount.textContent, "3 / 3");
  await flushUi();
  const lastImg = book.pages[2].children[0].children[0];
  assert.equal(lastImg.getAttribute("src"), "blob:full-m3");

  env.doc.fire("keydown", { key: "ArrowLeft", preventDefault() {} });
  assert.equal(env.calls.flipPrev, 1);
  assert.equal(n.lbTitle.textContent, "标题二");
  assert.equal(n.lbCount.textContent, "2 / 3");

  env.doc.fire("keydown", { key: "ArrowLeft", preventDefault() {} });
  assert.equal(env.calls.flipPrev, 2);
  assert.equal(n.lbTitle.textContent, "标题一");

  env.UI.closeOverlay("lightbox");
  assert.equal(env.calls.destroyed, 1);
  assert.equal(book.destroyed, true);
  assert.equal(env.calls.flyOut, 1);
  assert.equal(env.calls.flyOutTarget, book.pages[0].children[0].children[0]);
  assert.equal(n.lbBookWrap.classList.contains("hidden"), true);
  assert.equal(n.lbFrame.classList.contains("hidden"), false);
  assert.equal(n.lbBookWrap.children.length, 0);
  assert.equal(n.lbTitle.textContent, "");
});

test("Android uses a Canvas 2D soft-page book instead of StPageFlip", async () => {
  const env = loadUI({ android: true, dpr: 3 });
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const n = env.nodes;
  const parts = canvasBookParts(env);
  assert.equal(parts.host.className, "lb-book lb-book-canvas");
  assert.equal(env.calls.books.length, 0, "StPageFlip must not be constructed on Android");
  assert.equal(parts.pages.length, 3);
  assert.equal(parts.host.children.length, 4, "three pages plus the flip canvas");
  assert.equal(parts.pages[0].classList.contains("is-active"), true);
  assert.equal(parts.pages[1].classList.contains("is-active"), false);
  assert.equal(parts.canvas.getAttribute("aria-hidden"), "true");
  assert.equal(parts.canvas.classList.contains("is-on"), false);
  assert.equal(parts.canvas.width, 640, "DPR is capped at 2");
  assert.equal(parts.canvas.height, 800);
  assert.equal(snapshotCanvases(env).length, 1, "only the current page snapshot is built up front");
  const imgs = parts.pages.map((page) => page.children[0].children[0]);
  assert.equal(imgs[0].getAttribute("src"), "blob:full-m1");
  assert.equal(imgs[1].getAttribute("src"), "blob:full-m2");
  assert.equal(imgs[2].getAttribute("src"), "blob:thumb-3");
  assert.deepEqual(env.calls.thumbRequests.slice().sort(), ["m1", "m1", "m2", "m3"]);
  assert.deepEqual(env.calls.fullRequests.slice().sort(), ["m1", "m2"]);
  assert.equal(n.lbFrame.classList.contains("hidden"), true);
  assert.equal(n.lbBookWrap.classList.contains("hidden"), false);
  assert.equal(n.lbTitle.textContent, "标题一");
  assert.equal(n.lbCount.textContent, "1 / 3");
});

test("Android canvas book warms only nearby photos and snapshots pages lazily", async () => {
  const env = loadUI({ android: true });
  const items = Array.from({ length: 8 }, (_, i) => ({
    mediaId: "m" + (i + 1),
    title: "标题" + (i + 1),
    meta: "2026.12.0" + (i + 1),
    record: { id: "r" + (i + 1), title: "标题" + (i + 1), content: "" },
  }));
  env.UI.openLightbox(items, 0);
  await flushUi();
  assert.deepEqual(env.calls.thumbRequests.slice().sort(), ["m1", "m1", "m2", "m3"]);
  assert.deepEqual(env.calls.fullRequests.slice().sort(), ["m1", "m2"]);
  assert.equal(snapshotCanvases(env).length, 1, "opening must not snapshot all pages");

  /* 连续翻过三页：旧页快照释放，只保留当前页及相邻页（最多 3 张） */
  for (let i = 0; i < 3; i += 1) {
    env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
    stepRaf(env, 0);
    stepRaf(env, 800);
  }
  assert.equal(env.nodes.lbCount.textContent, "4 / 8");
  const liveSnapshots = snapshotCanvases(env).filter((c) => c.width > 1);
  assert.ok(liveSnapshots.length <= 3, "old page snapshots are pruned while flipping through the album");
});

test("Android canvas flip draws curved rAF frames and syncs meta after completion", async () => {
  const env = loadUI({ android: true });
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const n = env.nodes;
  const parts = canvasBookParts(env);
  const { pages, canvas, ctx } = parts;

  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  assert.equal(canvas.classList.contains("is-on"), true);
  assert.equal(pages[0].classList.contains("is-active"), true);
  assert.equal(pages[1].classList.contains("is-active"), false);
  assert.equal(n.lbCount.textContent, "1 / 3");
  assert.equal(n.lbTitle.textContent, "标题一");
  assert.equal(env.calls.rafQueue.size, 1);
  assert.equal(snapshotCanvases(env).length, 2, "flip start builds the target snapshot once");

  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  assert.equal(env.calls.rafQueue.size, 1, "flip is ignored while animating");

  stepRaf(env, 0);
  resetCanvasLog(env);
  stepRaf(env, 240);
  const early = findTargetClip(env, false);
  assert.ok(early, "forward flip clips the target page from the right");
  assert.equal(early.quads.length, 1, "fold edge is a quadratic curve");
  assert.ok(early.pts[0].x > 160 && early.pts[1].x > 160, "fold starts on the right half");
  assert.ok(ctx._ops.filter((op) => op[0] === "linearGradient").length >= 2, "draws inner/outer gradients");
  assert.ok(lastDrawImage(ctx), "draws page snapshots on canvas");
  assert.equal(n.lbCount.textContent, "1 / 3");

  resetCanvasLog(env);
  stepRaf(env, 600);
  const late = findTargetClip(env, false);
  assert.ok(late, "late frame still clips the target page");
  assert.equal(late.quads.length, 1);
  assert.ok(late.pts[0].x < early.pts[0].x && late.pts[1].x < early.pts[1].x, "forward fold sweeps right to left");
  assert.ok(late.pts[0].x < 160 && late.pts[1].x < 160, "fold ends on the left half");
  assert.equal(n.lbCount.textContent, "1 / 3");

  stepRaf(env, 800);
  assert.equal(n.lbCount.textContent, "2 / 3");
  assert.equal(n.lbTitle.textContent, "标题二");
  assert.equal(env.UI.currentLightboxMediaId(), "m2");
  assert.equal(pages[0].classList.contains("is-active"), false);
  assert.equal(pages[1].classList.contains("is-active"), true);
  assert.equal(canvas.classList.contains("is-on"), false);
  assert.equal(env.calls.rafQueue.size, 0, "rAF stops when the flip finishes");
});

test("Android canvas flip mirrors previous direction and respects first/last bounds", async () => {
  const env = loadUI({ android: true });
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const n = env.nodes;
  const parts = canvasBookParts(env);
  const { pages, canvas } = parts;

  /* 首张上一张：忽略，不启动动画 */
  env.doc.fire("keydown", { key: "ArrowLeft", preventDefault() {} });
  assert.equal(canvas.classList.contains("is-on"), false);
  assert.equal(env.calls.rafQueue.size, 0);
  assert.equal(n.lbCount.textContent, "1 / 3");

  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  stepRaf(env, 0);
  stepRaf(env, 800);
  assert.equal(n.lbCount.textContent, "2 / 3");

  /* 上一张：目标页从左侧展开，折线从左往右扫，照片内容保持正向 */
  env.doc.fire("keydown", { key: "ArrowLeft", preventDefault() {} });
  assert.equal(canvas.classList.contains("is-on"), true);
  assert.equal(n.lbCount.textContent, "2 / 3");
  stepRaf(env, 0);
  resetCanvasLog(env);
  stepRaf(env, 240);
  const early = findTargetClip(env, true);
  assert.ok(early, "previous flip clips the target page from the left");
  assert.equal(early.quads.length, 1);
  assert.ok(early.pts[0].x < 160 && early.pts[1].x < 160, "mirrored fold starts on the left half");
  resetCanvasLog(env);
  stepRaf(env, 600);
  const late = findTargetClip(env, true);
  assert.ok(late, "late mirrored frame still clips the target page");
  assert.ok(late.pts[0].x > early.pts[0].x && late.pts[1].x > early.pts[1].x, "mirrored fold sweeps left to right");
  assert.ok(late.pts[0].x > 160 && late.pts[1].x > 160, "mirrored fold ends on the right half");
  stepRaf(env, 800);
  assert.equal(n.lbCount.textContent, "1 / 3");
  assert.equal(pages[0].classList.contains("is-active"), true);
  assert.equal(pages[1].classList.contains("is-active"), false);

  /* 末张下一张：忽略 */
  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  stepRaf(env, 0);
  stepRaf(env, 800);
  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  stepRaf(env, 0);
  stepRaf(env, 800);
  assert.equal(n.lbCount.textContent, "3 / 3");
  assert.equal(pages[2].classList.contains("is-active"), true);
  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  assert.equal(canvas.classList.contains("is-on"), false);
  assert.equal(env.calls.rafQueue.size, 0);
  assert.equal(n.lbCount.textContent, "3 / 3");
});

test("Android canvas book flips with placeholders before photos ready and refreshes snapshots on show", async () => {
  const env = loadUI({ android: true, withImage: true });
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const n = env.nodes;
  const parts = canvasBookParts(env);
  assert.equal(snapshotCanvases(env).length, 0, "no snapshot is built before any photo is shown");

  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  const snaps = snapshotCanvases(env);
  assert.equal(snaps.length, 2, "placeholder snapshots are built on demand for the flip");
  const snapCtx = snaps[0]._ctx;
  assert.ok(snapCtx._ops.some((op) => op[0] === "fillRect"), "placeholder page still draws paper and mount");
  stepRaf(env, 0);
  stepRaf(env, 400);
  stepRaf(env, 800);
  assert.equal(n.lbCount.textContent, "2 / 3");
  assert.equal(parts.pages[1].classList.contains("is-active"), true);

  /* 目标页缩略图 decode 完成后刷新当前页快照并复用同一张离屏画布 */
  const base1 = parts.pages[1].children[0].children[0];
  base1.complete = true;
  base1.naturalWidth = 120;
  base1.naturalHeight = 90;
  base1.onload();
  assert.equal(snapshotCanvases(env).length, 2, "snapshot canvas is reused, not recreated");
  const last = lastDrawImage(snaps[1]._ctx);
  assert.ok(last && last[1] === base1, "snapshot redraws once the image is shown");
});

test("Android canvas book adapts canvas size to DPR and resize during a flip", async () => {
  const env = loadUI({ android: true, dpr: 3 });
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const n = env.nodes;
  const parts = canvasBookParts(env);
  const { pages, canvas } = parts;
  assert.equal(canvas.width, 640);
  assert.equal(canvas.height, 800);

  pages[0].getBoundingClientRect = () => ({ width: 300, height: 375, left: 0, top: 0 });
  fireWindowResize(env);
  assert.equal(canvas.width, 600);
  assert.equal(canvas.height, 750);

  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  stepRaf(env, 0);
  stepRaf(env, 400);
  pages[0].getBoundingClientRect = () => ({ width: 280, height: 350, left: 0, top: 0 });
  resetCanvasLog(env);
  fireWindowResize(env);
  assert.equal(canvas.width, 560);
  assert.equal(canvas.height, 700);
  assert.ok(findTargetClip(env, false, 280, 350), "in-flight flip redraws with the resized canvas");
  stepRaf(env, 800);
  assert.equal(n.lbCount.textContent, "2 / 3");
  assert.equal(parts.canvas.classList.contains("is-on"), false);

  const beforeClose = (env.calls.windowListeners.resize || []).length;
  env.UI.closeOverlay("lightbox");
  assert.equal((env.calls.windowListeners.resize || []).length, beforeClose - 1, "resize listener is removed on destroy");
});

test("Android canvas book cancels rAF on mid-flip close and keeps zoom/flight/delete wiring", async () => {
  const env = loadUI({ android: true });
  const opener = uiNode("opener", "BUTTON");
  env.UI.openLightbox(uiItems(), 0, opener);
  await flushUi();
  const n = env.nodes;
  let parts = canvasBookParts(env);
  let imgs = parts.pages.map((page) => page.children[0].children[0]);
  assert.equal(env.calls.flyIn, 1);
  assert.equal(env.calls.flyInTarget, imgs[0]);

  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  stepRaf(env, 0);
  assert.equal(env.calls.rafQueue.size, 1);
  const staleRaf = Array.from(env.calls.rafQueue.values())[0];
  env.UI.closeOverlay("lightbox");
  assert.equal(env.calls.flyOut, 1);
  assert.equal(env.calls.flyOutTarget, imgs[0], "closing mid-flip flies out from the current page photo");
  assert.ok(env.calls.cancelledRafs.length >= 1, "pending rAF is cancelled on destroy");
  assert.equal(env.calls.rafQueue.size, 0);
  assert.equal(n.lbBookWrap.classList.contains("hidden"), true);
  assert.equal(n.lbFrame.classList.contains("hidden"), false);
  assert.equal(n.lbBookWrap.children.length, 0);
  assert.equal(n.lbCount.textContent, "");
  staleRaf(1000);
  assert.equal(n.lbCount.textContent, "", "stale rAF callback after destroy is ignored");

  /* 重新打开并翻到第二张：飞行目标、删除媒体 ID、放大层与滑动翻页都指向当前页 */
  env.UI.openLightbox(uiItems(), 0, opener);
  await flushUi();
  parts = canvasBookParts(env);
  imgs = parts.pages.map((page) => page.children[0].children[0]);
  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  stepRaf(env, 0);
  stepRaf(env, 800);
  assert.equal(n.lbCount.textContent, "2 / 3");
  assert.equal(env.UI.currentLightboxMediaId(), "m2");

  const wrap = n.lbBookWrap;
  wrap.fire("pointerdown", { pointerId: 30, pointerType: "touch", clientX: 100, clientY: 200, button: 0 });
  env.doc.fire("pointerup", { pointerId: 30, clientX: 102, clientY: 201 });
  await flushUi();
  assert.equal(n.lbZoom.classList.contains("is-open"), true);
  assert.equal(n.lbZoomImg.getAttribute("src"), "blob:full-m2");
  env.doc.fire("keydown", { key: "Escape", preventDefault() {} });
  assert.equal(n.lbZoom.classList.contains("is-open"), false);

  wrap.fire("pointerdown", { pointerId: 31, pointerType: "touch", clientX: 100, clientY: 200, button: 0 });
  env.doc.fire("pointermove", { pointerId: 31, clientX: 180, clientY: 202 });
  env.doc.fire("pointerup", { pointerId: 31, clientX: 180, clientY: 202 });
  assert.equal(parts.canvas.classList.contains("is-on"), true, "swipe starts a mirrored canvas flip");
  /* 翻页动画中轻点不会打开放大层 */
  wrap.fire("pointerdown", { pointerId: 32, pointerType: "touch", clientX: 100, clientY: 200, button: 0 });
  env.doc.fire("pointerup", { pointerId: 32, clientX: 102, clientY: 201 });
  assert.equal(n.lbZoom.classList.contains("is-open"), false);
  stepRaf(env, 0);
  stepRaf(env, 800);
  assert.equal(n.lbCount.textContent, "1 / 3");

  env.UI.closeOverlay("lightbox");
  assert.equal(env.calls.flyOutTarget, imgs[0], "fly-out follows the active page after flipping");
});

test("book mode falls back to the legacy image flow on reduced-motion, failure or single item", async () => {
  const reduced = loadUI({ useBook: true, reduced: true });
  reduced.UI.openLightbox(uiItems(), 0);
  await flushUi();
  assert.equal(reduced.calls.books.length, 0);
  assert.equal(reduced.nodes.lbFrame.classList.contains("hidden"), false);
  assert.equal(reduced.nodes.lbBookWrap.classList.contains("hidden"), true);
  assert.equal(reduced.nodes.lbImg.getAttribute("src"), "blob:full-m1");
  assert.equal(reduced.nodes.lbTitle.textContent, "标题一");

  const broken = loadUI({ useBook: true, throwBook: true });
  broken.UI.openLightbox(uiItems(), 0);
  await flushUi();
  assert.equal(broken.calls.books.length, 0);
  assert.equal(broken.nodes.lbFrame.classList.contains("hidden"), false);
  assert.equal(broken.nodes.lbBookWrap.classList.contains("hidden"), true);
  assert.equal(broken.nodes.lbBookWrap.children.length, 0);
  assert.equal(broken.nodes.lbImg.getAttribute("src"), "blob:full-m1");

  const single = loadUI({ useBook: true });
  single.UI.openLightbox([uiItems()[0]], 0);
  await flushUi();
  assert.equal(single.calls.books.length, 0);
  assert.equal(single.nodes.lbFrame.classList.contains("hidden"), false);
  assert.equal(single.nodes.lbImg.getAttribute("src"), "blob:full-m1");

  const noCanvas = loadUI({ android: true, noCanvas2d: true });
  noCanvas.UI.openLightbox(uiItems(), 0);
  await flushUi();
  assert.equal(noCanvas.nodes.lbFrame.classList.contains("hidden"), false);
  assert.equal(noCanvas.nodes.lbBookWrap.classList.contains("hidden"), true);
  assert.equal(noCanvas.nodes.lbBookWrap.children.length, 0);
  assert.equal(noCanvas.nodes.lbImg.getAttribute("src"), "blob:full-m1");
  assert.equal(noCanvas.nodes.lbCount.textContent, "1 / 3");

  const reducedAndroid = loadUI({ android: true, reduced: true });
  reducedAndroid.UI.openLightbox(uiItems(), 0);
  await flushUi();
  assert.equal(reducedAndroid.nodes.lbFrame.classList.contains("hidden"), false);
  assert.equal(reducedAndroid.nodes.lbBookWrap.classList.contains("hidden"), true);
  assert.equal(reducedAndroid.nodes.lbCount.textContent, "1 / 3");
});

test("book mode flies from the trigger thumbnail to the book photo and back from the current page", async () => {
  const env = loadUI({ useBook: true });
  const opener = uiNode("opener", "BUTTON");
  env.UI.openLightbox(uiItems(), 0, opener);
  await flushUi();
  const book = env.calls.books[0];
  const imgs = book.pages.map((p) => p.children[0].children[0]);
  assert.equal(env.calls.flyIn, 1);
  assert.equal(env.calls.flyInTarget, imgs[0]);

  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  assert.equal(env.nodes.lbCount.textContent, "2 / 3");
  env.UI.closeOverlay("lightbox");
  assert.equal(env.calls.flyOut, 1);
  assert.equal(env.calls.flyOutTarget, imgs[1], "fly-out must start from the current (flipped) book page");
});

test("book mode pointer swipes flip both ways and touch fold events stay blocked", async () => {
  const env = loadUI({ useBook: true });
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const wrap = env.nodes.lbBookWrap;
  wrap.fire("pointerdown", { pointerId: 7, pointerType: "touch", clientX: 100, clientY: 200, button: 0 });
  env.doc.fire("pointermove", { pointerId: 7, clientX: 180, clientY: 202 });
  env.doc.fire("pointerup", { pointerId: 7, clientX: 180, clientY: 202 });
  assert.equal(env.calls.flipPrev, 1);

  /* 触屏左滑走程序化 flipNext，不再进入库内跟手 fold；桌面鼠标左拖不抢原生折页 */
  wrap.fire("pointerdown", { pointerId: 8, pointerType: "touch", clientX: 200, clientY: 200, button: 0 });
  env.doc.fire("pointermove", { pointerId: 8, clientX: 120, clientY: 202 });
  env.doc.fire("pointerup", { pointerId: 8, clientX: 120, clientY: 202 });
  assert.equal(env.calls.flipNext, 1);

  wrap.fire("pointerdown", { pointerId: 9, pointerType: "mouse", clientX: 200, clientY: 200, button: 0 });
  env.doc.fire("pointermove", { pointerId: 9, clientX: 120, clientY: 202 });
  env.doc.fire("pointerup", { pointerId: 9, clientX: 120, clientY: 202 });
  assert.equal(env.calls.flipNext, 1, "mouse drag keeps native StPageFlip fold");

  let stopped = 0;
  let prevented = 0;
  wrap.fire("touchstart", {
    type: "touchstart",
    stopPropagation() { stopped += 1; },
    preventDefault() { prevented += 1; }
  });
  assert.equal(stopped, 1, "touchstart is stopped in capture before reaching StPageFlip fold handlers");
  assert.equal(prevented, 1);
});

function setupZoomStage(env) {
  const canvas = env.nodes.lbZoomCanvas;
  canvas.clientWidth = 1000;
  canvas.clientHeight = 800;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 800 });
  const img = env.nodes.lbZoomImg;
  img.naturalWidth = 640;
  img.naturalHeight = 520;
  img.complete = true;
}

test("lightbox opts out of backdrop-click close and ships the zoom layer markup and styles", () => {
  const html = read("index.html");
  const css = read("css/shell.css");
  const ui = read("js/ui.js");
  assert.match(html, /id="lightbox"[^>]*data-overlay-no-backdrop-close/);
  assert.match(ui, /data-overlay-no-backdrop-close/);
  assert.match(html, /id="lbZoomOpen"[^>]*aria-label="放大查看"/);
  assert.match(html, /id="lbZoom"[^>]*aria-hidden="true"/);
  assert.match(html, /id="lbZoomStage"/);
  assert.match(html, /id="lbZoomCanvas"/);
  assert.match(html, /id="lbZoomImg"/);
  assert.match(html, /id="lbZoomClose"/);
  assert.match(css, /\.lb-zoom\s*\{[^}]*z-index:\s*6/);
  assert.match(css, /\.lb-zoom\.is-open\s*\{[^}]*display:\s*block/);
  assert.match(css, /\.lb-zoom-stage\s*\{[^}]*touch-action:\s*none/);
  assert.match(css, /\.lb-zoom-img\s*\{[^}]*transform-origin:\s*center/);
  assert.match(css, /\.lb-zoom-open\s*\{[^}]*right:\s*72px/);
  const reduced = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(reduced, /\.lb-zoom-img[\s\S]*?transition:\s*none\s*!important/);
  assert.match(reduced, /\.lb-zoom-spinner::before/);
});

test("lightbox ignores blank-area clicks while Esc still closes; other overlays keep backdrop close", () => {
  const env = loadUI({});
  env.UI.openLightbox(uiItems(), 0);
  assert.equal(env.overlay.classList.contains("open"), true);
  env.doc.fire("click", { target: env.overlay, preventDefault() {} });
  assert.equal(env.overlay.classList.contains("open"), true, "clicking the lightbox backdrop must not close it");

  const other = uiNode("otherOverlay", "DIV");
  other.setAttribute("data-overlay", "");
  env.UI.openOverlay(other);
  assert.equal(other.classList.contains("open"), true);
  env.doc.fire("click", { target: other, preventDefault() {} });
  assert.equal(other.classList.contains("open"), false, "missing opt-out keeps backdrop-close behavior");
  assert.equal(env.overlay.classList.contains("open"), true);

  env.doc.fire("keydown", { key: "Escape", preventDefault() {} });
  assert.equal(env.overlay.classList.contains("open"), false);
});

test("tapping the photo opens the zoom layer; double-tap, wheel and drag zoom/pan within bounds", async () => {
  const env = loadUI({});
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const n = env.nodes;
  n.lbFrame.fire("pointerdown", { pointerId: 1, pointerType: "touch", clientX: 200, clientY: 300, button: 0 });
  env.doc.fire("pointerup", { pointerId: 1, clientX: 200, clientY: 302 });
  await flushUi();
  assert.equal(n.lbZoom.classList.contains("is-open"), true);
  assert.equal(n.lbZoom.getAttribute("aria-hidden"), "false");
  assert.equal(n.lbZoomImg.getAttribute("src"), "blob:full-m1");
  assert.equal(n.lbStage.hasAttribute("inert"), true);
  assert.equal(n.lbStage.getAttribute("aria-hidden"), "true");

  setupZoomStage(env);
  n.lbZoomImg.fire("load", {});
  assert.equal(n.lbZoomImg.classList.contains("is-ready"), true);
  assert.equal(n.lbZoomSpinner.classList.contains("hidden"), true);
  assert.equal(n.lbZoomImg.style.width, "984.615px");
  assert.equal(n.lbZoomImg.style.height, "800px");

  const tap = (x, y, id) => {
    n.lbZoomStage.fire("pointerdown", { pointerId: id, pointerType: "touch", clientX: x, clientY: y, button: 0 });
    env.doc.fire("pointerup", { pointerId: id, clientX: x, clientY: y });
  };
  tap(500, 400, 2);
  tap(500, 400, 3);
  assert.equal(n.lbZoomImg.style.transform, "translate3d(0px, 0px, 0) scale(2.5)");
  assert.equal(n.lbZoomStage.classList.contains("is-zoomed"), true);

  n.lbZoomStage.fire("pointerdown", { pointerId: 4, pointerType: "mouse", clientX: 500, clientY: 400, button: 0 });
  env.doc.fire("pointermove", { pointerId: 4, clientX: 600, clientY: 450 });
  assert.equal(n.lbZoomImg.style.transform, "translate3d(100px, 50px, 0) scale(2.5)");
  env.doc.fire("pointermove", { pointerId: 4, clientX: 5000, clientY: 5000 });
  assert.equal(n.lbZoomImg.style.transform, "translate3d(730.769px, 600px, 0) scale(2.5)");
  env.doc.fire("pointerup", { pointerId: 4, clientX: 5000, clientY: 5000 });

  tap(500, 400, 5);
  tap(500, 400, 6);
  assert.equal(n.lbZoomImg.style.transform, "");
  assert.equal(n.lbZoomStage.classList.contains("is-zoomed"), false);

  for (let i = 0; i < 12; i += 1) {
    n.lbZoomStage.fire("wheel", { deltaY: -300, clientX: 500, clientY: 400, preventDefault() {} });
  }
  assert.equal(n.lbZoomImg.style.transform, "translate3d(0px, 0px, 0) scale(4)");
});

test("zoom layer supports pinch gestures; Esc closes zoom before lightbox and close resets state", async () => {
  const env = loadUI({});
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const n = env.nodes;
  n.lbZoomOpen.fire("click", { preventDefault() {} });
  await flushUi();
  assert.equal(n.lbZoom.classList.contains("is-open"), true);
  assert.equal(n.lbZoomImg.getAttribute("src"), "blob:full-m1");
  setupZoomStage(env);
  n.lbZoomImg.fire("load", {});

  const stage = n.lbZoomStage;
  stage.fire("pointerdown", { pointerId: 10, pointerType: "touch", clientX: 400, clientY: 400 });
  stage.fire("pointerdown", { pointerId: 11, pointerType: "touch", clientX: 600, clientY: 400 });
  env.doc.fire("pointermove", { pointerId: 10, clientX: 300, clientY: 400 });
  assert.equal(n.lbZoomImg.style.transform, "translate3d(-50px, 0px, 0) scale(1.5)");
  env.doc.fire("pointermove", { pointerId: 11, clientX: 700, clientY: 400 });
  assert.equal(n.lbZoomImg.style.transform, "translate3d(0px, 0px, 0) scale(2)");
  env.doc.fire("pointerup", { pointerId: 10, clientX: 300, clientY: 400 });
  env.doc.fire("pointerup", { pointerId: 11, clientX: 700, clientY: 400 });
  assert.equal(n.lbZoomImg.style.transform, "translate3d(0px, 0px, 0) scale(2)", "lifting pinch fingers must not toggle zoom");

  env.doc.fire("keydown", { key: "Escape", preventDefault() {} });
  assert.equal(n.lbZoom.classList.contains("is-open"), false);
  assert.equal(n.lbZoom.getAttribute("aria-hidden"), "true");
  assert.equal(n.lbZoomImg.getAttribute("src"), null);
  assert.equal(n.lbStage.hasAttribute("inert"), false);
  assert.equal(env.overlay.classList.contains("open"), true);

  n.lbZoomOpen.fire("click", { preventDefault() {} });
  await flushUi();
  assert.equal(n.lbZoom.classList.contains("is-open"), true);
  env.UI.closeOverlay("lightbox");
  assert.equal(env.overlay.classList.contains("open"), false);
  assert.equal(n.lbZoom.classList.contains("is-open"), false);
  assert.equal(n.lbZoom.getAttribute("aria-hidden"), "true");
  assert.equal(n.lbZoomImg.getAttribute("src"), null);
  assert.equal(n.lbStage.hasAttribute("inert"), false);
});

test("book mode tap opens zoom for the current page photo; drags still flip without opening zoom", async () => {
  const env = loadUI({ useBook: true });
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const n = env.nodes;
  const wrap = n.lbBookWrap;
  env.doc.fire("keydown", { key: "ArrowRight", preventDefault() {} });
  await flushUi();
  assert.equal(n.lbCount.textContent, "2 / 3");

  wrap.fire("pointerdown", { pointerId: 20, pointerType: "touch", clientX: 100, clientY: 200, button: 0 });
  env.doc.fire("pointerup", { pointerId: 20, clientX: 102, clientY: 201 });
  await flushUi();
  assert.equal(n.lbZoom.classList.contains("is-open"), true);
  assert.equal(n.lbZoomImg.getAttribute("src"), "blob:full-m2");
  env.doc.fire("keydown", { key: "Escape", preventDefault() {} });
  assert.equal(n.lbZoom.classList.contains("is-open"), false);

  wrap.fire("pointerdown", { pointerId: 21, pointerType: "touch", clientX: 100, clientY: 200, button: 0 });
  env.doc.fire("pointermove", { pointerId: 21, clientX: 180, clientY: 202 });
  env.doc.fire("pointerup", { pointerId: 21, clientX: 180, clientY: 202 });
  assert.equal(env.calls.flipPrev, 1);
  assert.equal(n.lbZoom.classList.contains("is-open"), false);
  assert.equal(n.lbCount.textContent, "1 / 3");
});

test("single-photo fallback and explicit zoom button both open the zoom layer", async () => {
  const single = loadUI({});
  single.UI.openLightbox([uiItems()[0]], 0);
  await flushUi();
  single.nodes.lbFrame.fire("pointerdown", { pointerId: 1, pointerType: "touch", clientX: 50, clientY: 50, button: 0 });
  single.doc.fire("pointerup", { pointerId: 1, clientX: 50, clientY: 50 });
  await flushUi();
  assert.equal(single.nodes.lbZoom.classList.contains("is-open"), true);
  assert.equal(single.nodes.lbZoomImg.getAttribute("src"), "blob:full-m1");
  /* 放大层内点击空白（stage）不退出观片器也不关闭放大层 */
  single.doc.fire("click", { target: single.nodes.lbZoomStage, preventDefault() {} });
  assert.equal(single.nodes.lbZoom.classList.contains("is-open"), true);
  assert.equal(single.overlay.classList.contains("open"), true);
  single.nodes.lbZoomClose.fire("click", { preventDefault() {} });
  assert.equal(single.nodes.lbZoom.classList.contains("is-open"), false);
  assert.equal(single.overlay.classList.contains("open"), true);
});

test("lightbox save shares a File through Web Share API when file sharing is available", async () => {
  const env = loadUI({});
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  const fetched = [];
  env.sandbox.fetch = async (url) => {
    fetched.push(url);
    return { ok: true, blob: async () => ({ type: "image/png" }) };
  };
  env.sandbox.File = class FakeFile {
    constructor(parts, name, opts) {
      this.parts = parts;
      this.name = name;
      this.type = opts && opts.type ? opts.type : "";
    }
  };
  const shared = [];
  env.sandbox.navigator.canShare = (data) => !!(data && data.files && data.files.length === 1);
  env.sandbox.navigator.share = async (data) => { shared.push(data); };
  const ok = await env.UI.saveLightboxPhoto();
  assert.equal(ok, true);
  assert.deepEqual(fetched, ["blob:full-m1"]);
  assert.equal(shared.length, 1);
  assert.equal(shared[0].title, "标题一");
  assert.equal(shared[0].files.length, 1);
  assert.equal(shared[0].files[0].name, "标题一.png");
  assert.equal(shared[0].files[0].type, "image/png");
  assert.equal(env.nodes.lbSave.disabled, false);
  const anchors = env.calls.created.filter((n) => n.tagName === "A" && n.href);
  assert.equal(anchors.length, 0);
});

test("lightbox save falls back to a download anchor when Web Share files are unsupported", async () => {
  const env = loadUI({});
  const items = uiItems();
  items[0].record.happened_on = "2026-12-20";
  env.UI.openLightbox(items, 0);
  await flushUi();
  env.sandbox.fetch = async () => ({ ok: true, blob: async () => ({ type: "image/jpeg" }) });
  const ok = await env.UI.saveLightboxPhoto();
  assert.equal(ok, true);
  const anchors = env.calls.created.filter((n) => n.tagName === "A" && n.href);
  assert.equal(anchors.length, 1);
  assert.equal(anchors[0].href, "blob:full-m1");
  assert.equal(anchors[0].download, "标题一-2026-12-20.jpg");
  assert.equal(anchors[0].clicked, 1);
  assert.equal(env.nodes.lbSave.disabled, false);
});

test("lightbox save does not download when the user cancels the share sheet", async () => {
  const env = loadUI({});
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  env.sandbox.fetch = async () => ({ ok: true, blob: async () => ({ type: "image/jpeg" }) });
  env.sandbox.File = class FakeFile {
    constructor(parts, name, opts) { this.name = name; this.type = opts && opts.type; }
  };
  env.sandbox.navigator.canShare = () => true;
  env.sandbox.navigator.share = async () => {
    const error = new Error("cancel");
    error.name = "AbortError";
    throw error;
  };
  const ok = await env.UI.saveLightboxPhoto();
  assert.equal(ok, false);
  const anchors = env.calls.created.filter((n) => n.tagName === "A" && n.href);
  assert.equal(anchors.length, 0);
  assert.equal(env.nodes.lbSave.disabled, false);
});

test("lightbox save falls back to download when share rejects with a non-abort error", async () => {
  const env = loadUI({});
  env.UI.openLightbox(uiItems(), 0);
  await flushUi();
  env.sandbox.fetch = async () => ({ ok: true, blob: async () => ({ type: "image/jpeg" }) });
  env.sandbox.File = class FakeFile {
    constructor(parts, name, opts) { this.name = name; this.type = opts && opts.type; }
  };
  env.sandbox.navigator.canShare = () => true;
  env.sandbox.navigator.share = async () => { throw new Error("NotAllowedError"); };
  const ok = await env.UI.saveLightboxPhoto();
  assert.equal(ok, true);
  const anchors = env.calls.created.filter((n) => n.tagName === "A" && n.href);
  assert.equal(anchors.length, 1);
  assert.equal(anchors[0].clicked, 1);
});
