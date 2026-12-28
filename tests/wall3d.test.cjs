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
    out.cards.forEach((card, i) => {
      assert.equal(card.index, i);
      assert.equal(card.role, "hero");
      assert.equal(card.shape, lib.wallCardMeta(i).shape);
      assert.equal(card.feature, lib.wallCardMeta(i).feature);
      assert.equal(card.pos.length, 3);
      assert.ok(card.pos[2] < 0);
    });
    assert.equal(out.path[0][2], 9);
    assert.ok(out.path[out.path.length - 1][2] > 7.5, "compact camera should barely move");
    assert.equal(out.heightVh, 170);
    assert.ok(out.length > 0);
  }
  assert.deepEqual(lib.wall3dLayout(7).cards[5].pos, [-2.3, 0.4, -5.4]);
  assert.deepEqual(lib.wall3dLayout(7).cards[6].pos, [2.25, 0.15, -5.8]);
});

test("wall3dLayout journey mode builds hero cluster, paired corridor and raised finale", () => {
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
  assert.equal(finale.pos[1], 1.25);
  assert.equal(finale.pos[2], out.finaleZ);

  const corridor = out.cards.filter((card) => card.role === "corridor");
  // 长廊左右成对交替，每对右侧卡再后撤 2，成对间隔 5.4
  corridor.forEach((card, j) => {
    const pair = Math.floor(j / 2);
    const right = j % 2 === 1;
    assert.equal(card.pos[0], right ? 1.95 : -2.0);
    assert.equal(card.pos[2], -9.5 - pair * 5.4 - (right ? 2 : 0));
    assert.equal(Math.sign(card.yaw), right ? -1 : 1);
  });
  assert.equal(out.finaleZ, corridor[corridor.length - 1].pos[2] - 10);
  // 相机路径起点在舞台前，终点停在终点主图前 6 个世界单位
  assert.equal(out.path[0][2], 9);
  assert.equal(out.path[out.path.length - 1][2], Number((out.finaleZ + 6).toFixed(2)));
  out.path.forEach((pt) => {
    assert.ok(Math.abs(pt[0]) <= 0.4, "camera x wiggle must stay inside corridor");
    assert.ok(Math.abs(pt[1]) <= 0.45, "camera y wiggle must stay inside corridor");
  });
});

test("wall3dLayout journey grows with corridor count and clamps scroll height", () => {
  const n8 = lib.wall3dLayout(8);
  const n12 = lib.wall3dLayout(12);
  const n20 = lib.wall3dLayout(20);
  const n30 = lib.wall3dLayout(30);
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
