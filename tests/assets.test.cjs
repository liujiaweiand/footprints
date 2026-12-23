const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("index.html wires motion.css, dream canvas and dream.js before app.js", () => {
  const html = read("index.html");
  assert.match(html, /<link[^>]+href="css\/motion\.css\?v=[^"]+"[^>]*>/);
  assert.match(html, /<canvas[^>]+id="dreamCanvas"[^>]+aria-hidden="true"[^>]*>/);
  assert.ok(html.indexOf("js/dream.js") > 0);
  assert.ok(html.indexOf("js/dream.js") < html.indexOf("js/app.js"));
});

test("motion.css defines dream layer and dream-webgl overrides", () => {
  const css = read("css/motion.css");
  assert.match(css, /\.dream-canvas\s*\{[^}]*position:\s*fixed/);
  assert.match(css, /body\.dream-webgl[^{]*\.chapter-hero[^{]*\{[^}]*background:\s*transparent/);
  assert.match(css, /body\.dream-webgl[^{]*\.home-ending[^{]*\{[^}]*background:\s*transparent/);
});

test("index.html loads the gsap plugins and lenis before app.js", () => {
  const html = read("index.html");
  [
    "gsap@3.13.0/dist/SplitText.min.js",
    "gsap@3.13.0/dist/DrawSVGPlugin.min.js",
    "gsap@3.13.0/dist/Flip.min.js",
    "gsap@3.13.0/dist/CustomEase.min.js",
    "lenis@1.3.32/dist/lenis.min.js",
  ].forEach((src) => assert.ok(html.includes(src), src + " missing"));
  assert.ok(html.indexOf("ScrollTrigger.min.js") < html.indexOf("lenis@1.3.32"));
  assert.ok(html.indexOf("lenis@1.3.32") < html.indexOf("js/app.js"));
});

test("motion.css carries lenis helper rules", () => {
  const css = read("css/motion.css");
  assert.match(css, /\.lenis\.lenis-smooth\s*\{[^}]*scroll-behavior:\s*auto\s*!important/);
});

/* ── motion.js 插件 / Lenis 生命周期（vm 中立桩验证，不依赖 CDN） ───────── */
function loadMotion(overrides) {
  const opts = overrides || {};
  const calls = {
    register: [],
    eases: [],
    tickerAdds: [],
    lagSmoothing: [],
    events: [],
    raf: [],
    stops: 0,
    starts: 0,
    scrollTo: [],
    destroys: 0,
    windowScrollTo: null,
  };
  const gsap = {
    to() {},
    registerPlugin(plugin) {
      calls.register.push(plugin && plugin.__name);
    },
    ticker: {
      add(fn) {
        calls.tickerAdds.push(fn);
      },
      lagSmoothing(value) {
        calls.lagSmoothing.push(value);
      },
    },
  };
  const ScrollTrigger = { update() {}, config() {}, getAll() { return []; }, refresh() {} };
  function FakeLenis(options) {
    this.options = options;
    FakeLenis.instances.push(this);
  }
  FakeLenis.instances = [];
  FakeLenis.prototype.on = function (name, fn) {
    calls.events.push([name, fn]);
  };
  FakeLenis.prototype.raf = function (ms) {
    calls.raf.push(ms);
  };
  FakeLenis.prototype.stop = function () {
    calls.stops += 1;
  };
  FakeLenis.prototype.start = function () {
    calls.starts += 1;
  };
  FakeLenis.prototype.scrollTo = function (target, o) {
    calls.scrollTo.push([target, o]);
  };
  FakeLenis.prototype.destroy = function () {
    calls.destroys += 1;
  };

  const sandbox = {
    gsap,
    ScrollTrigger,
    Lenis: opts.noLenis ? undefined : FakeLenis,
    matchMedia(query) {
      return { matches: !!opts.reduced && query.indexOf("reduce") !== -1 };
    },
    scrollTo(a, b) {
      calls.windowScrollTo = [a, b];
    },
    setTimeout,
    clearTimeout,
  };
  if (!opts.missing) {
    sandbox.SplitText = { __name: "SplitText" };
    sandbox.DrawSVGPlugin = { __name: "DrawSVGPlugin" };
    sandbox.Flip = { __name: "Flip" };
    sandbox.CustomEase = {
      __name: "CustomEase",
      create(name, d) {
        calls.eases.push([name, d]);
      },
    };
  }
  sandbox.window = sandbox;
  vm.runInNewContext(read("js/motion.js"), sandbox);
  return { M: sandbox.FootprintsMotion, calls, FakeLenis };
}

test("motion.js registers available plugins once and exposes capability checks", () => {
  const { M, calls } = loadMotion({});
  assert.equal(M.ready(), true);
  assert.equal(M.hasSplit(), true);
  assert.equal(M.hasDrawSvg(), true);
  assert.equal(M.hasFlip(), true);
  assert.equal(M.hasCustomEase(), true);
  ["SplitText", "DrawSVGPlugin", "Flip", "CustomEase"].forEach((name) => {
    assert.ok(calls.register.includes(name), name + " not registered");
  });
  assert.equal(
    JSON.stringify(calls.eases),
    JSON.stringify([
      ["dream-jelly", "M0,0 C0.34,1.56 0.64,1 1,1"],
      ["dream-ink", "M0,0 C0.22,1 0.36,1 1,1"],
    ])
  );
  const registerCount = calls.register.length;
  const easeCount = calls.eases.length;
  M.ensurePlugins();
  M.ready();
  M.hasSplit();
  M.hasDrawSvg();
  M.hasFlip();
  M.hasCustomEase();
  assert.equal(calls.register.length, registerCount);
  assert.equal(calls.eases.length, easeCount);
});

test("motion.js tolerates missing optional plugins without throwing", () => {
  const { M } = loadMotion({ missing: true });
  assert.doesNotThrow(() => M.ensurePlugins());
  assert.equal(M.ready(), true);
  assert.equal(M.hasSplit(), false);
  assert.equal(M.hasDrawSvg(), false);
  assert.equal(M.hasFlip(), false);
  assert.equal(M.hasCustomEase(), false);
});

test("motion.js reduced-motion: capabilities false, no Lenis, degraded scroll helpers", () => {
  const { M, calls, FakeLenis } = loadMotion({ reduced: true });
  assert.equal(M.reduced(), true);
  assert.equal(M.ready(), false);
  assert.equal(M.hasSplit(), false);
  assert.equal(M.hasDrawSvg(), false);
  assert.equal(M.hasFlip(), false);
  M.initScroll();
  assert.equal(FakeLenis.instances.length, 0);
  assert.doesNotThrow(() => M.lockScroll(true));
  assert.doesNotThrow(() => M.lockScroll(false));
  M.scrollToTop();
  assert.deepEqual(calls.windowScrollTo, [0, 0]);
  assert.equal(calls.scrollTo.length, 0);
});

test("motion.js initScroll creates Lenis once and wires ticker/ScrollTrigger; killAll leaves it alone", () => {
  const { M, calls, FakeLenis } = loadMotion({});
  M.initScroll();
  M.initScroll();
  assert.equal(FakeLenis.instances.length, 1);
  const lenis = FakeLenis.instances[0];
  assert.equal(
    JSON.stringify(lenis.options),
    JSON.stringify({ autoRaf: false, lerp: 0.11, smoothWheel: true, syncTouch: false })
  );
  assert.equal(calls.events.length, 1);
  assert.equal(calls.events[0][0], "scroll");
  assert.equal(typeof calls.events[0][1], "function");
  assert.equal(calls.tickerAdds.length, 1);
  assert.equal(JSON.stringify(calls.lagSmoothing), JSON.stringify([0]));
  calls.tickerAdds[0](2);
  assert.equal(JSON.stringify(calls.raf), JSON.stringify([2000]));

  M.lockScroll(true);
  assert.equal(calls.stops, 1);
  assert.equal(calls.starts, 0);
  M.lockScroll(false);
  assert.equal(calls.starts, 1);

  M.scrollToTop();
  assert.equal(JSON.stringify(calls.scrollTo), JSON.stringify([[0, { immediate: true }]]));
  assert.deepEqual(calls.windowScrollTo, [0, 0]);

  M.killAll();
  assert.equal(calls.stops, 1);
  assert.equal(calls.destroys, 0);
});

test("index.html has dock pill and motion.js exposes flip helpers", () => {
  const html = read("index.html");
  assert.match(html, /<nav[^>]+id="nav"[^>]*>[\s\S]*?<span[^>]+class="dock-pill"[^>]+aria-hidden="true"/);
  const motion = read("js/motion.js");
  ["capturePola", "flipPola", "lightboxFlyIn", "lightboxFlyOut", "moveDockPill"].forEach((name) => {
    assert.ok(motion.includes(name), name + " missing");
  });
});

test("motion.js without Lenis: initScroll no-op and lockScroll degrades safely", () => {
  const { M, calls } = loadMotion({ noLenis: true });
  assert.doesNotThrow(() => M.initScroll());
  assert.doesNotThrow(() => M.lockScroll(true));
  assert.doesNotThrow(() => M.lockScroll(false));
  M.scrollToTop();
  assert.deepEqual(calls.windowScrollTo, [0, 0]);
  assert.equal(calls.stops, 0);
  assert.equal(calls.starts, 0);
  assert.equal(calls.scrollTo.length, 0);
});
