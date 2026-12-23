(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FootprintsDream = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  var MOOD_STOPS = [
    { p: 0, top: "#FFE9D6", mid: "#FFE3F0", bottom: "#FFF6E0", glow: "#FFF3C4" },
    { p: 0.2, top: "#BFE9FF", mid: "#FFE3F0", bottom: "#FFF3D6", glow: "#FFF6D8" },
    { p: 0.5, top: "#B8B4F2", mid: "#FFC9D6", bottom: "#FFE0B8", glow: "#FFD3A1" },
    { p: 0.76, top: "#3A3470", mid: "#6A57A8", bottom: "#A98BC8", glow: "#FFE9B0" },
    { p: 1, top: "#2E2A5E", mid: "#5B4B9A", bottom: "#8A6FB8", glow: "#FFE9B0" }
  ];
  var COLOR_KEYS = ["top", "mid", "bottom", "glow"];

  function isFiniteNumber(value) {
    return typeof value === "number" && isFinite(value);
  }

  function clamp01(value) {
    if (value < 0) return 0;
    if (value > 1) return 1;
    return value;
  }

  function parseHex(hex) {
    return [
      parseInt(hex.charAt(1) + hex.charAt(2), 16),
      parseInt(hex.charAt(3) + hex.charAt(4), 16),
      parseInt(hex.charAt(5) + hex.charAt(6), 16)
    ];
  }

  var PARSED_STOPS = MOOD_STOPS.map(function (stop) {
    return {
      p: stop.p,
      top: parseHex(stop.top),
      mid: parseHex(stop.mid),
      bottom: parseHex(stop.bottom),
      glow: parseHex(stop.glow)
    };
  });

  function scrollProgress(scrollTop, scrollHeight, viewportHeight) {
    if (!isFiniteNumber(scrollTop) || !isFiniteNumber(scrollHeight) || !isFiniteNumber(viewportHeight)) return 0;
    var max = scrollHeight - viewportHeight;
    if (max <= 0) return 0;
    return clamp01(scrollTop / max);
  }

  function lerpColor(from, to, t) {
    return [
      Math.round(from[0] + (to[0] - from[0]) * t),
      Math.round(from[1] + (to[1] - from[1]) * t),
      Math.round(from[2] + (to[2] - from[2]) * t)
    ];
  }

  function paletteAt(p) {
    var t = isFiniteNumber(p) ? clamp01(p) : 0;
    var first = PARSED_STOPS[0];
    var last = PARSED_STOPS[PARSED_STOPS.length - 1];
    var a = first;
    var b = first;
    var local = 0;
    if (t >= last.p) {
      a = last;
      b = last;
    } else if (t > first.p) {
      for (var i = 0; i < PARSED_STOPS.length - 1; i += 1) {
        var left = PARSED_STOPS[i];
        var right = PARSED_STOPS[i + 1];
        if (t >= left.p && t <= right.p) {
          a = left;
          b = right;
          local = (t - left.p) / (right.p - left.p);
          break;
        }
      }
    }
    var out = {};
    for (var k = 0; k < COLOR_KEYS.length; k += 1) {
      var key = COLOR_KEYS[k];
      out[key] = lerpColor(a[key], b[key], local);
    }
    return out;
  }

  function particleBudget(options) {
    var opts = options || {};
    var width = opts.width;
    var mobile = opts.mobile;
    if (typeof mobile === "undefined") mobile = isFiniteNumber(width) && width > 0 && width <= 720;
    var base = mobile ? 70 : 160;
    if (opts.lowPower) return Math.max(1, Math.round(base / 2));
    return base;
  }

  function dprCap(dpr) {
    if (!isFiniteNumber(dpr) || dpr <= 0) return 1;
    return Math.min(dpr, 1.5);
  }

  function renderScale(width, mobile) {
    var isMobile = typeof mobile === "undefined" ? width <= 720 : !!mobile;
    return isMobile ? 0.6 : 0.8;
  }

  var api = {
    MOOD_STOPS: MOOD_STOPS,
    scrollProgress: scrollProgress,
    paletteAt: paletteAt,
    particleBudget: particleBudget,
    dprCap: dprCap,
    renderScale: renderScale
  };

  return api;
});
