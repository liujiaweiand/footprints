const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const lib = require("../js/lib.js");
const wall3d = require("../js/wall3d.js");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

/* ── lib.wall3dLayout 纯布局 ─────────────────────────────────── */
test("wall3dLayout returns an empty layout for invalid counts", () => {
  [0, -3, NaN, "x", null].forEach((value) => {
    const out = lib.wall3dLayout(value);
    assert.equal(out.mode, "empty");
    assert.equal(out.count, 0);
    assert.deepEqual(out.cards, []);
    assert.deepEqual(out.path, []);
    assert.equal(out.finaleZ, null);
  });
});

test("wall3dLayout compact mode places 1–7 photos in hero slots with card meta", () => {
  for (let n = 1; n <= 7; n += 1) {
    const out = lib.wall3dLayout(n);
    assert.equal(out.mode, "compact", "n=" + n);
    assert.equal(out.count, n);
    assert.equal(out.cards.length, n);
    assert.equal(out.finaleZ, null);
    assert.equal(out.aspect, 0.46);
    assert.equal(out.spread, 1);
    out.cards.forEach((card, i) => {
      assert.equal(card.index, i);
      assert.equal(card.role, "hero");
      assert.equal(card.shape, lib.wallCardMeta(i).shape);
      assert.equal(card.feature, lib.wallCardMeta(i).feature);
      assert.equal(card.pos.length, 3);
      assert.ok(card.pos[2] < out.path[0][2], "hero cards float ahead of camera start");
      assert.ok(Math.abs(card.pos[0]) <= 0.62, "compact cluster stays around the center line");
      assert.ok(card.exitAngle >= 0 && card.exitAngle <= 90, "exit angle stays in the upper half-plane");
    });
    assert.equal(out.path[0][2], 9);
    assert.ok(out.path[out.path.length - 1][2] > 7.5, "compact camera should barely move");
    assert.equal(out.heightVh, 170);
    assert.ok(out.length > 0);
  }
  assert.deepEqual(lib.wall3dLayout(7).cards[5].pos, [-0.62, 0.72, -4.0]);
  assert.deepEqual(lib.wall3dLayout(7).cards[6].pos, [0.6, 0.45, -4.6]);
});

test("wall3dLayout journey mode builds centered hero cluster, single-file corridor and raised finale", () => {
  const out = lib.wall3dLayout(12);
  assert.equal(out.mode, "journey");
  assert.equal(out.count, 12);
  assert.equal(out.cards.length, 12);
  const roles = out.cards.map((card) => card.role);
  assert.equal(roles.filter((r) => r === "hero").length, 5);
  assert.equal(roles.filter((r) => r === "corridor").length, 6);
  assert.equal(roles.filter((r) => r === "finale").length, 1);
  const indexes = out.cards.map((card) => card.index).sort((a, b) => a - b);
  assert.deepEqual(indexes, Array.from({ length: 12 }, (_, i) => i));
  const finale = out.cards.find((card) => card.role === "finale");
  assert.equal(finale.index, 11);
  assert.equal(finale.feature, lib.wallCardMeta(11).feature);
  assert.equal(finale.pos[0], 0);
  assert.equal(finale.pos[1], 1.15);
  assert.equal(finale.pos[2], out.finaleZ);
  assert.equal(finale.size, 1.45);

  const corridor = out.cards.filter((card) => card.role === "corridor");
  // 照片流逐张错开 3.1 纵深、在中轴左右 ±0.16–0.25 轻微摆动
  corridor.forEach((card, j) => {
    const side = j % 2 === 0 ? -1 : 1;
    assert.equal(Math.sign(card.pos[0]), side);
    assert.ok(Math.abs(card.pos[0]) >= 0.16 && Math.abs(card.pos[0]) <= 0.25, "corridor hugs the center line");
    assert.equal(card.pos[2], -5.6 - j * 3.1);
    assert.equal(Math.sign(card.yaw), side === -1 ? 1 : -1);
  });
  assert.equal(out.finaleZ, corridor[corridor.length - 1].pos[2] - 10);
  // 相机路径起点在舞台前，终点停在终点主图前 6 个世界单位
  assert.equal(out.path[0][2], 9);
  assert.equal(out.path[out.path.length - 1][2], Number((out.finaleZ + 6).toFixed(2)));
  out.path.forEach((pt) => {
    assert.ok(Math.abs(pt[0]) <= 0.06, "camera x sway must stay tiny in portrait");
    assert.ok(Math.abs(pt[1]) <= 0.3, "camera y wiggle must stay inside corridor");
  });
});

test("wall3dLayout widens horizontal spread on landscape viewports without changing depth", () => {
  const phone = lib.wall3dLayout(12);
  const desktop = lib.wall3dLayout(12, { aspect: 1.6 });
  assert.equal(phone.spread, 1);
  assert.ok(desktop.spread > 4 && desktop.spread <= 4.6);
  phone.cards.forEach((card, i) => {
    const wide = desktop.cards[i];
    assert.equal(wide.pos[1], card.pos[1]);
    assert.equal(wide.pos[2], card.pos[2]);
    assert.equal(wide.pos[0], Number((card.pos[0] * desktop.spread).toFixed(3)));
  });
  assert.equal(desktop.finaleZ, phone.finaleZ);
  assert.deepEqual(desktop.path, phone.path);
  assert.equal(lib.wall3dLayout(1, { aspect: 3 }).spread, 4.6);
  assert.equal(lib.wall3dLayout(1, { aspect: 0.2 }).spread, 1);
});

test("wall3dLayout varies exit angles across consecutive cards and both sides", () => {
  const out = lib.wall3dLayout(20);
  const moving = out.cards.filter((card) => card.role !== "finale");
  const angles = moving.map((card) => card.exitAngle);
  assert.ok(new Set(angles).size >= 6, "should cover a wide range of exit directions");
  assert.ok(angles.includes(0), "some cards still glide straight sideways");
  assert.ok(angles.some((angle) => angle >= 85), "some cards lift nearly straight up");
  assert.ok(angles.some((angle) => angle > 0 && angle < 90), "diagonal exits exist");
  const corridor = out.cards.filter((card) => card.role === "corridor");
  for (let i = 1; i < corridor.length; i += 1) {
    assert.notEqual(corridor[i].exitAngle, corridor[i - 1].exitAngle, "neighbours should not repeat");
  }
  const leftAngles = corridor.filter((card) => card.pos[0] < 0).map((card) => card.exitAngle);
  const rightAngles = corridor.filter((card) => card.pos[0] > 0).map((card) => card.exitAngle);
  assert.ok(new Set(leftAngles).size >= 4);
  assert.ok(new Set(rightAngles).size >= 4);
});

test("wall3dLayout journey grows with corridor count and clamps scroll height", () => {
  const n8 = lib.wall3dLayout(8);
  const n12 = lib.wall3dLayout(12);
  const n20 = lib.wall3dLayout(20);
  const n30 = lib.wall3dLayout(30);
  const n60 = lib.wall3dLayout(60);
  assert.equal(n8.cards.filter((c) => c.role === "corridor").length, 2);
  assert.equal(n12.cards.filter((c) => c.role === "corridor").length, 6);
  assert.equal(n20.cards.filter((c) => c.role === "corridor").length, 14);
  assert.equal(n30.cards.filter((c) => c.role === "corridor").length, 24);
  assert.equal(n30.cards.length, 30);
  assert.equal(n30.cards.filter((c) => c.role === "hero").length, 5);
  assert.equal(n30.cards.filter((c) => c.role === "finale").length, 1);
  assert.ok(n12.heightVh > n8.heightVh);
  assert.ok(n20.heightVh > n12.heightVh);
  assert.ok(n20.heightVh <= 720);
  assert.equal(n30.heightVh, 720);
  assert.ok(n30.length > n20.length);
  assert.equal(n60.cards.length, 60);
  assert.equal(n60.cards.filter((c) => c.role === "corridor").length, 54);
  assert.equal(n60.heightVh, 1200);
  assert.ok(n60.heightVh > n30.heightVh);
  assert.ok(n60.length > n30.length);
  assert.ok(lib.wall3dLayout(2.9).count === 2);
});

/* ── wall3d.js 模块边界（Node 无 DOM / WebGL） ─────────────────── */
test("wall3d module is Node-safe and exposes supported/create/computeProgress", () => {
  assert.equal(typeof wall3d.supported, "function");
  assert.equal(typeof wall3d.create, "function");
  assert.equal(typeof wall3d.computeProgress, "function");
  assert.equal(wall3d.supported(), false);
  assert.equal(wall3d.create({}), null);
  assert.equal(wall3d.create(null), null);
});

test("computeProgress clamps and handles zero travel", () => {
  assert.equal(wall3d.computeProgress(0, 3000, 1000), 0);
  assert.equal(wall3d.computeProgress(-1000, 3000, 1000), 0.5);
  assert.equal(wall3d.computeProgress(-2000, 3000, 1000), 1);
  assert.equal(wall3d.computeProgress(-5000, 3000, 1000), 1);
  assert.equal(wall3d.computeProgress(500, 3000, 1000), 0);
  assert.equal(wall3d.computeProgress(-10, 1000, 1000), 0);
  assert.equal(wall3d.computeProgress(NaN, 3000, 1000), 0);
  assert.equal(wall3d.computeProgress(-100, 2000, 1000), 0.1);
});

test("wall3d MOODS run from daytime pastel to starry night in 5 stops", () => {
  assert.equal(wall3d.MOODS.length, 5);
  assert.equal(wall3d.MOODS[0].p, 0);
  assert.equal(wall3d.MOODS[4].p, 1);
  assert.equal(wall3d.MOODS[4].top, "#28245A");
  wall3d.MOODS.forEach((m, i) => {
    if (i > 0) assert.ok(m.p > wall3d.MOODS[i - 1].p);
    ["top", "mid", "bot", "glow", "fog"].forEach((k) => assert.match(m[k], /^#[0-9A-F]{6}$/));
  });
});

/* ── 静态契约：视图 / 应用 / 样式 / 入口 ────────────────────────── */
test("views.js builds the 3D stage, hidden fallback wall and a11y list", () => {
  const src = read("js/views.js");
  assert.match(src, /function buildWall3DStage\(/);
  assert.match(src, /function buildWallA11y\(/);
  assert.match(src, /data-wall3d-root/);
  assert.match(src, /data-wall3d-viewport/);
  assert.match(src, /class="wall3d-canvas"|"canvas", "wall3d-canvas"/);
  assert.match(src, /data-wall3d-loader/);
  assert.match(src, /data-wall3d-progress/);
  assert.match(src, /data-wall3d-finale/);
  assert.match(src, /"btn wall3d-more"/);
  assert.match(src, /more\.setAttribute\("data-action", "switch-view"\)/);
  assert.match(src, /section\.setAttribute\("data-wall3d", "1"\)/);
  assert.match(src, /buildWallGrid\(photos, \{ motion: false \}\)/);
  assert.match(src, /section\.appendChild\(buildWallA11y\(photos\)\)/);
  assert.match(src, /buildWall\(data\.home, \{ wall3d: !!data\.wall3d \}\)/);
});

test("views.js 3D wall keeps masonry lenses on both wall builders", () => {
  const src = read("js/views.js");
  assert.equal((src.match(/L\.masonryColumns\(/g) || []).length, 2);
  assert.match(src, /data-action", "open-lightbox"/);
  assert.match(src, /data-wall3d-index/);
});

test("app.js wires wall3d lifecycle, fallback, trigger and lightbox cleanup", () => {
  const src = read("js/app.js");
  assert.match(src, /window\.FootprintsWall3D\.supported\(\)/);
  assert.match(src, /window\.FootprintsWall3D\.create\(\{/);
  assert.match(src, /onOpenPhoto:\s*openWallPhoto/);
  assert.match(src, /onFallback:\s*function/);
  assert.match(src, /function destroyWall3d\(/);
  assert.match(src, /destroyWall3d\(\);/);
  assert.match(src, /function cleanupWallFlightTrigger\(/);
  assert.match(src, /wall3d-flight-trigger/);
  assert.match(src, /UI\.onOverlayClose\("lightbox", function \(\) \{ cleanupWallFlightTrigger\(\); \}\);/);
  assert.match(src, /resolveLightboxItems\("wall", ""\)/);
  assert.match(src, /if \(view !== "home"\) destroyWall3d\(\);/);
});

test("motion.js skips DOM wall triggers inside data-wall3d fallback", () => {
  const src = read("js/motion.js");
  assert.match(src, /wallGrid\.closest\("\[data-wall3d\]"\)/);
  assert.match(src, /card\.closest\("\[data-wall3d\]"\)/);
});

test("wall3d.js adapts layout to viewport aspect and glides near cards off screen", () => {
  const src = read("js/wall3d.js");
  assert.match(src, /function measureAspect\(\)/);
  assert.match(src, /L\.wall3dLayout\(photos\.length, \{ aspect:/);
  assert.match(src, /function syncLayout\(\)/);
  assert.match(src, /syncLayout\(\);/);
  assert.match(src, /function smootherstep\(/);
  assert.match(src, /EXIT_NEAR_DEPTH = 2\.8/);
  assert.match(src, /EXIT_FAR_DEPTH = 5\.8/);
  assert.match(src, /smootherstep\(EXIT_NEAR_DEPTH, EXIT_FAR_DEPTH, depth\)/);
  assert.match(src, /nearOpacity = 1 - smootherstep\(EXIT_OPACITY_START, 1, exitK\)/);
  assert.match(src, /Math\.cos\(angle\)/);
  assert.match(src, /Math\.sin\(angle\)/);
  assert.match(src, /var travel = Infinity;/);
  assert.match(src, /driftX = side \* cosA \* travel \* exitK/);
  assert.match(src, /driftY = sinA \* travel \* exitK/);
  assert.match(src, /c\.mesh\.position\.x = c\.base\.x \+ driftX/);
  assert.match(src, /exitTilt = -side \* \(0\.04 \+ 0\.08 \* \(angleDeg \/ 90\)\) \* exitK/);
  assert.match(src, /1 - smootherstep\(14\.2, 17\.4, dist\)/);
  assert.match(src, /var LOAD_CONCURRENCY = 6;/);
  assert.match(src, /var largeSet = photos\.length > 36;/);
});

test("index.html loads vendored three.js and wall3d.js before app.js", () => {
  const html = read("index.html");
  const threeAt = html.indexOf("js/three.min.js?v=");
  const wallAt = html.indexOf("js/wall3d.js?v=");
  const appAt = html.indexOf("js/app.js?v=");
  assert.ok(threeAt > 0 && wallAt > threeAt && appAt > wallAt);
  assert.ok(html.indexOf("js/lib.js?v=") < wallAt);
  assert.doesNotMatch(html, /cdn\.jsdelivr\.net\/npm\/three@/);
  const three = fs.readFileSync(path.join(ROOT, "js/three.min.js"), "utf8");
  assert.ok(three.length > 500000);
  assert.match(three, /THREE|WebGLRenderer/);
});

test("home.css defines sticky wall3d stage, fallback switching and 44px finale CTA", () => {
  const css = read("css/home.css");
  assert.match(css, /#chapter-wall\[data-wall3d="1"\]\s*\{[^}]*max-width:\s*none/);
  assert.match(css, /#chapter-wall\[data-wall3d="1"\] \.wall-fallback,\s*#chapter-wall:not\(\[data-wall3d="1"\]\) \.wall3d\s*\{[^}]*display:\s*none/);
  assert.match(css, /\.wall3d-viewport\s*\{[^}]*position:\s*sticky[^}]*top:\s*0/);
  assert.match(css, /\.wall3d-viewport\s*\{[^}]*height:\s*100dvh/);
  assert.match(css, /\.wall3d-viewport\s*\{[^}]*touch-action:\s*pan-y/);
  assert.match(css, /\.wall3d-more\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.wall3d-a11y\s*\{[^}]*clip-path:\s*inset\(50%\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.wall3d-loader-spark,\s*\.wall3d-hint-arrow\s*\{\s*animation:\s*none/);
});
