const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

/* ── views.js polaroid 标记（vm + 轻量假 DOM） ─────────────────────── */
function makeNode(tag) {
  const node = {
    nodeType: 1,
    tagName: String(tag).toUpperCase(),
    className: "",
    textContent: "",
    children: [],
    parentNode: null,
    attributes: {},
    style: { props: {}, setProperty(k, v) { this.props[k] = v; } },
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

function findByClass(node, className) {
  return node.children.find((c) => c.className === className) || null;
}

test("polaroid wraps the image in a clipped .pola-photo frame and tags shape/feature", () => {
  const V = loadViews();
  const btn = V.polaroid(
    { record: { id: "r1", happened_on: "2026-12-20", title: "小帽子" }, mediaId: "m1" },
    { shape: "portrait", feature: true }
  );
  assert.equal(btn.className, "pola-btn");
  assert.equal(btn.getAttribute("data-feature"), "1");
  assert.equal(btn.getAttribute("data-flip-id"), "pola-m1");
  assert.equal(btn.getAttribute("data-action"), "open-lightbox");

  const fig = btn.children[0];
  assert.equal(fig.className, "pola");
  assert.equal(fig.getAttribute("data-shape"), "portrait");
  assert.ok(findByClass(fig, "pola-tape"), "tape missing");
  assert.ok(findByClass(fig, "pola-cap"), "caption missing");

  const frame = findByClass(fig, "pola-photo");
  assert.ok(frame, ".pola-photo frame missing");
  assert.equal(frame.children.length, 1);
  const img = frame.children[0];
  assert.equal(img.tagName, "IMG");
  assert.equal(img.getAttribute("data-variant"), "thumb");
  assert.equal(img.getAttribute("data-media-id"), "m1");
  assert.equal(img.getAttribute("loading"), "lazy");
});

test("polaroid defaults to square without feature and falls back on invalid shapes", () => {
  const V = loadViews();
  const plain = V.polaroid({ record: {}, mediaId: "m2" }, {});
  assert.equal(plain.getAttribute("data-feature"), null);
  assert.equal(plain.children[0].getAttribute("data-shape"), "square");
  const bad = V.polaroid({ record: {}, mediaId: "m3" }, { shape: "weird" });
  assert.equal(bad.children[0].getAttribute("data-shape"), "square");
  assert.equal(bad.getAttribute("data-feature"), null);
});

test("both wall builders assign collage meta and distribute with masonryColumns", () => {
  const src = read("js/views.js");
  assert.equal((src.match(/L\.masonryColumns\(/g) || []).length, 2);
  assert.equal((src.match(/L\.wallColumns\(/g) || []).length, 0);
  assert.ok((src.match(/L\.wallCardMeta\(/g) || []).length >= 2);
  assert.match(src, /shape:\s*card\.meta\.shape/);
  assert.match(src, /feature:\s*card\.meta\.feature/);
});

test("home.css defines shape ratios, clipped photo frame and feature sizing", () => {
  const css = read("css/home.css");
  assert.match(css, /\.pola\s*\{[^}]*--pola-ratio:\s*1 \/ 1/);
  assert.match(css, /\.pola\[data-shape="portrait"\]\s*\{[^}]*--pola-ratio:\s*4 \/ 5/);
  assert.match(css, /\.pola\[data-shape="landscape"\]\s*\{[^}]*--pola-ratio:\s*5 \/ 4/);
  assert.match(css, /\.pola-photo\s*\{[^}]*overflow:\s*hidden/);
  assert.match(css, /\.pola-photo\s*\{[^}]*aspect-ratio:\s*var\(--pola-ratio/);
  assert.match(css, /\.pola-photo img\s*\{[^}]*object-fit:\s*cover/);
  assert.match(css, /\.pola::after\s*\{[^}]*aspect-ratio:\s*var\(--pola-ratio/);
  assert.match(css, /\.pola-btn\[data-feature\]\s*\{[^}]*width:\s*112%/);
  assert.match(css, /\.pola-btn\[data-feature\]\s*\{[^}]*margin-left:\s*-6%/);
  assert.match(css, /@media \(max-width: 720px\)\s*\{[\s\S]*\.pola-btn\[data-feature\]\s*\{[^}]*width:\s*106%[^}]*margin-left:\s*-3%[\s\S]*\}/);
});

/* ── motion.js wallDrift（vm 中立桩） ─────────────────────────────── */
function loadMotionForWall(opts) {
  const o = opts || {};
  const calls = { timelines: [], selector: null, timelineCalls: 0 };
  const gsap = {
    to() {},
    from() {},
    fromTo() {},
    set() {},
    registerPlugin() {},
    timeline(vars) {
      calls.timelineCalls += 1;
      if (o.throwOnTimelineCall === calls.timelineCalls) throw new Error("timeline boom");
      const rec = { vars, ops: [] };
      calls.timelines.push(rec);
      return {
        fromTo(target, fromVars, toVars, pos) {
          rec.ops.push({ type: "fromTo", target, fromVars, toVars, pos });
        },
        to(target, toVars, pos) {
          rec.ops.push({ type: "to", target, vars: toVars, pos });
        },
        kill() {},
      };
    },
    globalTimeline: { getChildren() { return []; } },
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
    matchMedia(query) {
      return { matches: !!o.reduced && query.indexOf("prefers-reduced-motion") !== -1 };
    },
    setTimeout,
    clearTimeout,
  };
  sandbox.window = sandbox;
  vm.runInNewContext(read("js/motion.js"), sandbox);
  return { M: sandbox.FootprintsMotion, calls };
}

function wallScene(count) {
  const cards = [];
  const imgs = [];
  for (let i = 0; i < count; i += 1) {
    const card = { nodeType: 1, id: "card-" + i };
    const img = { nodeType: 1, id: "img-" + i, closest(sel) { return sel === ".pola-btn" ? card : null; } };
    cards.push(card);
    imgs.push(img);
  }
  const rootEl = {
    querySelectorAll(sel) {
      if (sel.indexOf(".pola-photo img") !== -1) return imgs;
      return [];
    },
  };
  return { rootEl, cards, imgs };
}

test("wallDrift guards: reduced-motion, missing root or no images create no timelines", () => {
  const reduced = loadMotionForWall({ reduced: true });
  const scene = wallScene(2);
  reduced.M.wallDrift(scene.rootEl);
  assert.equal(reduced.calls.timelines.length, 0);

  const normal = loadMotionForWall({});
  normal.M.wallDrift(null);
  normal.M.wallDrift({});
  normal.M.wallDrift({ querySelectorAll() { return []; } });
  assert.equal(normal.calls.timelines.length, 0);
});

test("wallDrift scrubs each image from zoomed-in offset through center and out", () => {
  const { M, calls } = loadMotionForWall({});
  const scene = wallScene(2);
  M.wallDrift(scene.rootEl);

  assert.equal(calls.timelines.length, 2);
  calls.timelines.forEach((rec, i) => {
    const st = rec.vars.scrollTrigger;
    assert.equal(st.trigger, scene.cards[i]);
    assert.equal(st.start, "top bottom");
    assert.equal(st.end, "bottom top");
    assert.equal(st.scrub, 0.5);
    assert.equal(rec.ops.length, 2);
    const enter = rec.ops[0];
    assert.equal(enter.type, "fromTo");
    assert.equal(enter.target, scene.imgs[i]);
    assert.equal(enter.fromVars.yPercent, -4);
    assert.equal(enter.fromVars.scale, 1.12);
    assert.equal(enter.toVars.yPercent, 0);
    assert.equal(enter.toVars.scale, 1.04);
    assert.equal(enter.toVars.ease, "none");
    assert.equal(enter.toVars.duration, 0.5);
    const leave = rec.ops[1];
    assert.equal(leave.type, "to");
    assert.equal(leave.target, scene.imgs[i]);
    assert.equal(leave.vars.yPercent, 4);
    assert.equal(leave.vars.scale, 1.12);
    assert.equal(leave.vars.ease, "none");
    assert.equal(leave.vars.duration, 0.5);
  });
});

test("wallDrift skips images without a trigger card and tolerates one failing timeline", () => {
  const { M, calls } = loadMotionForWall({});
  const noClosest = { nodeType: 1 };
  const noCard = { nodeType: 1, closest() { return null; } };
  const orphanRoot = { querySelectorAll() { return [noClosest, noCard]; } };
  assert.doesNotThrow(() => M.wallDrift(orphanRoot));
  assert.equal(calls.timelines.length, 0);

  const failing = loadMotionForWall({ throwOnTimelineCall: 1 });
  const scene = wallScene(2);
  assert.doesNotThrow(() => failing.M.wallDrift(scene.rootEl));
  assert.equal(failing.calls.timelines.length, 1);
  assert.equal(failing.calls.timelines[0].vars.scrollTrigger.trigger, scene.cards[1]);
});

test("wallDrift is wired into wireMotion and exported on FootprintsMotion", () => {
  const motion = read("js/motion.js");
  const app = read("js/app.js");
  assert.match(motion, /wallDrift:\s*wallDrift/);
  assert.match(app, /M\.wallDrift\(root\)/);
  assert.ok(app.indexOf("M.wallSkew(root)") < app.indexOf("M.wallDrift(root)"));
});

test("wallDrift skips cards inside the hidden DOM fallback of the WebGL wall", () => {
  const { M, calls } = loadMotionForWall({});
  const card = { nodeType: 1, closest(sel) { return sel === "[data-wall3d]" ? {} : null; } };
  const img = { nodeType: 1, closest(sel) { return sel === ".pola-btn" ? card : null; } };
  M.wallDrift({ querySelectorAll() { return [img]; } });
  assert.equal(calls.timelines.length, 0);
});
