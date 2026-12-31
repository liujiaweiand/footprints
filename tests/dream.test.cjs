const test = require("node:test");
const assert = require("node:assert/strict");
const dream = require("../js/dream.js");

test("MOOD_STOPS exposes the five spec stops", () => {
  assert.deepEqual(dream.MOOD_STOPS.map((s) => s.p), [0, 0.2, 0.5, 0.76, 1]);
  assert.equal(dream.MOOD_STOPS[1].top, "#BFE9FF");
  assert.equal(dream.MOOD_STOPS[4].bottom, "#8A6FB8");
});

test("scrollProgress clamps and treats zero scroll range as 0", () => {
  assert.equal(dream.scrollProgress(0, 2000, 1000), 0);
  assert.equal(dream.scrollProgress(500, 2000, 1000), 0.5);
  assert.equal(dream.scrollProgress(1000, 2000, 1000), 1);
  assert.equal(dream.scrollProgress(2500, 2000, 1000), 1);
  assert.equal(dream.scrollProgress(-80, 2000, 1000), 0);
  assert.equal(dream.scrollProgress(100, 1000, 1000), 0);
  assert.equal(dream.scrollProgress(100, 500, 1000), 0);
});

test("paletteAt returns exact stop colors and clamps out-of-range progress", () => {
  assert.deepEqual(dream.paletteAt(0), {
    top: [255, 233, 214], mid: [255, 227, 240], bottom: [255, 246, 224], glow: [255, 243, 196],
  });
  assert.deepEqual(dream.paletteAt(0.2), {
    top: [191, 233, 255], mid: [255, 227, 240], bottom: [255, 243, 214], glow: [255, 246, 216],
  });
  assert.deepEqual(dream.paletteAt(0.5), {
    top: [184, 180, 242], mid: [255, 201, 214], bottom: [255, 224, 184], glow: [255, 211, 161],
  });
  assert.deepEqual(dream.paletteAt(0.76), {
    top: [58, 52, 112], mid: [106, 87, 168], bottom: [169, 139, 200], glow: [255, 233, 176],
  });
  assert.deepEqual(dream.paletteAt(1), {
    top: [46, 42, 94], mid: [91, 75, 154], bottom: [138, 111, 184], glow: [255, 233, 176],
  });
  assert.deepEqual(dream.paletteAt(-1), dream.paletteAt(0));
  assert.deepEqual(dream.paletteAt(2), dream.paletteAt(1));
});

test("paletteAt interpolates linearly between stops", () => {
  assert.deepEqual(dream.paletteAt(0.05).top, [239, 233, 224]);
  const mid = dream.paletteAt(0.33);
  ["top", "mid", "bottom", "glow"].forEach((key) => {
    mid[key].forEach((v) => assert.ok(Number.isInteger(v) && v >= 0 && v <= 255));
  });
});

test("particleBudget respects mobile, lowPower and defaults", () => {
  assert.equal(dream.particleBudget({ width: 1440, height: 900 }), 160);
  assert.equal(dream.particleBudget({ width: 390, height: 844 }), 70);
  assert.equal(dream.particleBudget({ width: 1440, height: 900, lowPower: true }), 80);
  assert.equal(dream.particleBudget({ width: 390, height: 844, lowPower: true }), 35);
  assert.equal(dream.particleBudget({ width: 1440, mobile: true }), 70);
  assert.equal(dream.particleBudget(), 160);
});

test("dprCap clamps devicePixelRatio to 1.5 with safe fallbacks", () => {
  assert.equal(dream.dprCap(2), 1.5);
  assert.equal(dream.dprCap(1), 1);
  assert.equal(dream.dprCap(1.25), 1.25);
  assert.equal(dream.dprCap(0), 1);
  assert.equal(dream.dprCap(NaN), 1);
  assert.equal(dream.dprCap(-2), 1);
});

test("renderScale picks mobile 0.6 / desktop 0.8", () => {
  assert.equal(dream.renderScale(1440, false), 0.8);
  assert.equal(dream.renderScale(390, true), 0.6);
  assert.equal(dream.renderScale(390), 0.6);
  assert.equal(dream.renderScale(1440), 0.8);
});

test("runtime API is safe in Node without DOM", () => {
  assert.equal(dream.init(), false);
  assert.equal(dream.isActive(), false);
  assert.equal(dream.quality(), null);
  assert.doesNotThrow(() => dream.stop());
  assert.doesNotThrow(() => dream.start());
  assert.equal(dream.isActive(), false);
});
