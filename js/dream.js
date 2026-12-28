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

  /* ═══════════════════════════════════════════════════════════════
     运行 API：程序化 WebGL 梦境天空（水彩天空 + 云带 + 星屑粒子）
     约定：
     - Node 中 require 时不访问 window / document / WebGL；
       所有 DOM / 上下文访问都在 init() 及事件回调内守卫。
     - 只有上下文创建 + shader 编译全部成功后才加 body.dream-webgl；
       失败 / reduced-motion / context lost 时静默退回现有静态渐变。
     - 无贴图、无网络请求、无存储；所有画面由 GLSL 程序化生成。
     ═══════════════════════════════════════════════════════════════ */
  var DEFAULT_PROGRESS = 0.10;
  var CLOUD_LAYERS = 3;
  var FRAME_WARMUP = 24;
  var FRAME_SAMPLES = 45;

  /* 星屑配色：粉彩令牌 --butter / --rose / --sky / --mint / --lavender + 纸白 */
  var PARTICLE_COLORS = [
    [255, 217, 122],
    [255, 157, 190],
    [154, 216, 255],
    [169, 239, 214],
    [195, 185, 255],
    [255, 251, 245]
  ];

  var BG_VERT = [
    "attribute vec2 aPos;",
    "void main() {",
    "  gl_Position = vec4(aPos, 0.0, 1.0);",
    "}"
  ].join("\n");

  var BG_FRAG = [
    "#ifdef GL_FRAGMENT_PRECISION_HIGH",
    "precision highp float;",
    "#else",
    "precision mediump float;",
    "#endif",
    "uniform float uTime;",
    "uniform vec2 uRes;",
    "uniform vec3 uTop;",
    "uniform vec3 uMid;",
    "uniform vec3 uBottom;",
    "uniform vec3 uGlow;",
    "uniform vec2 uPointer;",
    "uniform float uNight;",
    "uniform float uClouds;",
    "float hash(vec2 p) {",
    "  vec3 p3 = fract(vec3(p.xyx) * 0.1031);",
    "  p3 += dot(p3, p3.yzx + 33.33);",
    "  return fract((p3.x + p3.y) * p3.z);",
    "}",
    "float noise(vec2 p) {",
    "  vec2 i = floor(p);",
    "  vec2 f = fract(p);",
    "  vec2 u = f * f * (3.0 - 2.0 * f);",
    "  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),",
    "             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);",
    "}",
    "float fbm4(vec2 p) {",
    "  float v = 0.0;",
    "  float a = 0.5;",
    "  for (int i = 0; i < 4; i++) {",
    "    v += a * noise(p);",
    "    p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.03 + vec2(11.3, 7.1);",
    "    a *= 0.5;",
    "  }",
    "  return v;",
    "}",
    "float fbm3(vec2 p) {",
    "  float v = 0.0;",
    "  float a = 0.5;",
    "  for (int i = 0; i < 3; i++) {",
    "    v += a * noise(p);",
    "    p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.07 + vec2(5.7, 9.2);",
    "    a *= 0.5;",
    "  }",
    "  return v;",
    "}",
    "void main() {",
    "  vec2 uv = gl_FragCoord.xy / uRes;",
    "  float aspect = uRes.x / max(uRes.y, 1.0);",
    "  vec2 p = vec2(uv.x * aspect, uv.y);",
    "  vec2 par = uPointer * 0.03;",
    "  float down = 1.0 - uv.y;",
    "  vec3 col = mix(uTop, uMid, smoothstep(0.0, 0.56, down));",
    "  col = mix(col, uBottom, smoothstep(0.5, 1.0, down));",
    "  float washA = fbm4(p * 1.5 + par + vec2(uTime * 0.006, -uTime * 0.004));",
    "  float washB = fbm4(p * 2.4 - par * 1.3 + vec2(-uTime * 0.008, uTime * 0.005) + 4.7);",
    "  col *= 0.93 + 0.12 * washA;",
    "  col = mix(col, uGlow, smoothstep(0.5, 0.85, washB) * (0.11 + 0.05 * uNight));",
    "  vec3 cloudCol = mix(uGlow, vec3(1.0), 0.62);",
    "  float cFar = smoothstep(0.40, 0.70, fbm3(p * 1.7 + par * 0.5 + vec2(uTime * 0.003, 0.0)));",
    "  float cMid = smoothstep(0.42, 0.72, fbm3(p * 2.5 + par * 0.9 + vec2(-uTime * 0.005, 3.1)));",
    "  float cNear = smoothstep(0.44, 0.74, fbm3(p * 3.4 + par * 1.4 + vec2(uTime * 0.008, 7.7)));",
    "  float clouds = cFar * 0.20 + cMid * 0.18 + cNear * 0.16;",
    "  if (uClouds < 2.5) clouds = cFar * 0.22 + cMid * 0.20;",
    "  clouds *= 0.72 + 0.28 * (1.0 - uNight);",
    "  col = mix(col, cloudCol, min(clouds, 0.55));",
    "  vec2 g = (uv - vec2(0.8, 0.8)) * vec2(aspect, 1.0);",
    "  float glow = exp(-dot(g, g) * 7.5) * (0.78 + 0.22 * sin(uTime * 0.42));",
    "  col += uGlow * glow * (0.20 + 0.08 * uNight);",
    "  vec2 v = uv - 0.5;",
    "  col *= 1.0 - dot(v, v) * (0.5 + 0.4 * uNight);",
    "  col += (hash(gl_FragCoord.xy + floor(uTime * 12.0) * 17.3) - 0.5) * 0.02;",
    "  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);",
    "}"
  ].join("\n");

  var STAR_VERT = [
    "attribute vec2 aBase;",
    "attribute vec4 aSeed;",
    "attribute vec3 aColor;",
    "uniform float uTime;",
    "uniform vec2 uViewport;",
    "uniform vec2 uPointer;",
    "uniform float uPixelRatio;",
    "uniform float uNight;",
    "uniform float uPush;",
    "varying vec3 vColor;",
    "varying float vAlpha;",
    "void main() {",
    "  float phase = aSeed.x * 6.2831853;",
    "  float speed = 0.004 + aSeed.y * 0.009;",
    "  float yy = fract(aBase.y + uTime * speed);",
    "  float sway = sin(uTime * (0.1 + aSeed.x * 0.18) + phase) * (0.006 + aSeed.w * 0.012);",
    "  float xx = fract(aBase.x + sway + 1.0);",
    "  vec2 pos = vec2(xx, yy) * uViewport;",
    "  vec2 d = pos - uPointer;",
    "  float dist = length(d);",
    "  float radius = 120.0 * uPixelRatio;",
    "  float push = 1.0 - smoothstep(0.0, radius, dist);",
    "  push *= push * uPush;",
    "  pos += (d / max(dist, 0.001)) * push * 64.0 * uPixelRatio;",
    "  gl_Position = vec4(pos / uViewport * 2.0 - 1.0, 0.0, 1.0);",
    "  float twinkle = 0.55 + 0.45 * sin(uTime * (0.65 + aSeed.y * 1.7) + phase);",
    "  gl_PointSize = max(1.0, aSeed.z * uPixelRatio * (0.82 + 0.18 * twinkle) * (0.85 + 0.25 * uNight));",
    "  vColor = aColor;",
    "  float edge = smoothstep(0.0, 0.05, yy) * (1.0 - smoothstep(0.95, 1.0, yy));",
    "  vAlpha = twinkle * (0.3 + 0.7 * uNight) * (0.55 + 0.45 * aSeed.w) * edge;",
    "}"
  ].join("\n");

  var STAR_FRAG = [
    "#ifdef GL_FRAGMENT_PRECISION_HIGH",
    "precision highp float;",
    "#else",
    "precision mediump float;",
    "#endif",
    "varying vec3 vColor;",
    "varying float vAlpha;",
    "void main() {",
    "  vec2 p = gl_PointCoord * 2.0 - 1.0;",
    "  float r = length(p);",
    "  float core = smoothstep(0.45, 0.0, r);",
    "  core *= core;",
    "  float ax = abs(p.x);",
    "  float ay = abs(p.y);",
    "  float rayH = (1.0 - smoothstep(0.0, 0.12, ay)) * (1.0 - smoothstep(0.2, 1.0, ax));",
    "  float rayV = (1.0 - smoothstep(0.0, 0.12, ax)) * (1.0 - smoothstep(0.2, 1.0, ay));",
    "  float alpha = core + max(rayH, rayV) * 0.5;",
    "  if (alpha < 0.004) discard;",
    "  gl_FragColor = vec4(vColor, alpha * vAlpha);",
    "}"
  ].join("\n");

  function smoothstep(edge0, edge1, x) {
    var t = clamp01((x - edge0) / (edge1 - edge0));
    return t * t * (3 - 2 * t);
  }

  function createState() {
    return {
      active: false,
      wantRunning: false,
      rafId: 0,
      resizeTimer: 0,
      win: null,
      doc: null,
      canvas: null,
      gl: null,
      bg: null,
      star: null,
      triBuffer: null,
      starBuffer: null,
      width: 0,
      height: 0,
      bufferWidth: 1,
      bufferHeight: 1,
      dpr: 1,
      mobile: false,
      scale: 1,
      degradeFactor: 1,
      pixelRatio: 1,
      particles: 0,
      clouds: CLOUD_LAYERS,
      fpsCap: 60,
      degradeLevel: 0,
      lowPower: false,
      time: 0,
      progress: DEFAULT_PROGRESS,
      progressTarget: DEFAULT_PROGRESS,
      pointerTargetX: 0,
      pointerTargetY: 0,
      pointerX: 0,
      pointerY: 0,
      pointerSeen: false,
      pointerStrength: 0,
      lastFrameTime: 0,
      lastDrawTime: 0,
      frameWarmup: 0,
      frameSamples: 0,
      frameTotal: 0
    };
  }

  var state = createState();

  function prefersReducedMotion(win) {
    if (!win || typeof win.matchMedia !== "function") return false;
    try {
      return !!win.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (error) {
      return false;
    }
  }

  function detectLowPower(win) {
    var nav = win && win.navigator;
    if (!nav) return false;
    var cores = nav.hardwareConcurrency;
    if (isFiniteNumber(cores) && cores > 0 && cores <= 4) return true;
    var memory = nav.deviceMemory;
    if (isFiniteNumber(memory) && memory > 0 && memory <= 2) return true;
    var conn = nav.connection || nav.mozConnection || nav.webkitConnection;
    if (conn && conn.saveData) return true;
    return false;
  }

  function compileShader(gl, type, source) {
    var shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function createProgram(gl, vertexSource, fragmentSource) {
    var vs = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
    if (!vs) return null;
    var fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    if (!fs) {
      gl.deleteShader(vs);
      return null;
    }
    var program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return null;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return null;
    }
    return program;
  }

  function getUniforms(gl, program, names) {
    var out = {};
    for (var i = 0; i < names.length; i += 1) {
      out[names[i]] = gl.getUniformLocation(program, names[i]);
    }
    return out;
  }

  function buildParticleData(count) {
    var data = new Float32Array(count * 9);
    for (var i = 0; i < count; i += 1) {
      var offset = i * 9;
      data[offset] = Math.random();
      data[offset + 1] = Math.random();
      data[offset + 2] = Math.random();
      data[offset + 3] = Math.random();
      data[offset + 4] = 6 + Math.random() * 13;
      data[offset + 5] = Math.random();
      var color = PARTICLE_COLORS[Math.floor(Math.random() * PARTICLE_COLORS.length)];
      data[offset + 6] = color[0] / 255;
      data[offset + 7] = color[1] / 255;
      data[offset + 8] = color[2] / 255;
    }
    return data;
  }

  function uploadStarBuffer() {
    var gl = state.gl;
    if (!gl || !state.starBuffer) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, state.starBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, buildParticleData(state.particles), gl.STATIC_DRAW);
  }

  function applySize() {
    var gl = state.gl;
    var win = state.win;
    if (!gl || !win) return;
    var width = Math.max(1, Number(win.innerWidth) || 1);
    var height = Math.max(1, Number(win.innerHeight) || 1);
    var mobile = width <= 720;
    var dpr = dprCap(Number(win.devicePixelRatio) || 1);
    var scale = renderScale(width, mobile) * state.degradeFactor;
    state.width = width;
    state.height = height;
    state.mobile = mobile;
    state.dpr = dpr;
    state.scale = scale;
    state.pixelRatio = dpr * scale;
    state.bufferWidth = Math.max(1, Math.round(width * dpr * scale));
    state.bufferHeight = Math.max(1, Math.round(height * dpr * scale));
    state.canvas.width = state.bufferWidth;
    state.canvas.height = state.bufferHeight;
    gl.viewport(0, 0, state.bufferWidth, state.bufferHeight);
    var budget = particleBudget({ width: width, height: height, mobile: mobile, lowPower: state.lowPower });
    if (budget !== state.particles) {
      state.particles = budget;
      uploadStarBuffer();
    }
  }

  function cancelFrame() {
    if (state.rafId && state.win && typeof state.win.cancelAnimationFrame === "function") {
      state.win.cancelAnimationFrame(state.rafId);
    }
    state.rafId = 0;
  }

  function requestFrame() {
    if (!state.active || !state.wantRunning || state.rafId) return;
    if (!state.win || typeof state.win.requestAnimationFrame !== "function") return;
    if (state.doc && state.doc.hidden) return;
    state.rafId = state.win.requestAnimationFrame(frame);
  }

  function updateAdaptive(frameMs) {
    if (state.degradeLevel >= 2) return;
    if (frameMs > 250) {
      state.frameWarmup = 0;
      state.frameSamples = 0;
      state.frameTotal = 0;
      return;
    }
    if (state.frameWarmup < FRAME_WARMUP) {
      state.frameWarmup += 1;
      return;
    }
    state.frameTotal += frameMs;
    state.frameSamples += 1;
    if (state.frameSamples < FRAME_SAMPLES) return;
    var avg = state.frameTotal / state.frameSamples;
    state.frameTotal = 0;
    state.frameSamples = 0;
    if (avg > 22 && state.degradeLevel === 0) {
      state.degradeLevel = 1;
      state.degradeFactor = 0.7;
      state.clouds = 2;
      applySize();
      state.frameWarmup = 0;
    } else if (avg > 30 && state.degradeLevel === 1) {
      state.degradeLevel = 2;
      state.fpsCap = 30;
      state.frameWarmup = 0;
    }
  }

  function render() {
    var gl = state.gl;
    var bg = state.bg;
    var star = state.star;
    if (!gl || !bg || !star) return;
    var palette = paletteAt(state.progress);
    var night = smoothstep(0.44, 0.78, state.progress);
    var pointerX = state.pointerX * state.pointerStrength;
    var pointerY = state.pointerY * state.pointerStrength;

    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(bg.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, state.triBuffer);
    gl.enableVertexAttribArray(bg.aPos);
    gl.vertexAttribPointer(bg.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1f(bg.u.uTime, state.time);
    gl.uniform2f(bg.u.uRes, state.bufferWidth, state.bufferHeight);
    gl.uniform3f(bg.u.uTop, palette.top[0] / 255, palette.top[1] / 255, palette.top[2] / 255);
    gl.uniform3f(bg.u.uMid, palette.mid[0] / 255, palette.mid[1] / 255, palette.mid[2] / 255);
    gl.uniform3f(bg.u.uBottom, palette.bottom[0] / 255, palette.bottom[1] / 255, palette.bottom[2] / 255);
    gl.uniform3f(bg.u.uGlow, palette.glow[0] / 255, palette.glow[1] / 255, palette.glow[2] / 255);
    gl.uniform2f(bg.u.uPointer, pointerX, pointerY);
    gl.uniform1f(bg.u.uNight, night);
    gl.uniform1f(bg.u.uClouds, state.clouds);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(bg.aPos);

    gl.useProgram(star.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, state.starBuffer);
    gl.enableVertexAttribArray(star.aBase);
    gl.vertexAttribPointer(star.aBase, 2, gl.FLOAT, false, 36, 0);
    gl.enableVertexAttribArray(star.aSeed);
    gl.vertexAttribPointer(star.aSeed, 4, gl.FLOAT, false, 36, 8);
    gl.enableVertexAttribArray(star.aColor);
    gl.vertexAttribPointer(star.aColor, 3, gl.FLOAT, false, 36, 24);
    gl.uniform1f(star.u.uTime, state.time);
    gl.uniform2f(star.u.uViewport, state.bufferWidth, state.bufferHeight);
    gl.uniform2f(
      star.u.uPointer,
      (state.pointerX * 0.5 + 0.5) * state.bufferWidth,
      (state.pointerY * 0.5 + 0.5) * state.bufferHeight
    );
    gl.uniform1f(star.u.uPixelRatio, state.pixelRatio);
    gl.uniform1f(star.u.uNight, night);
    gl.uniform1f(star.u.uPush, state.pointerStrength);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.drawArrays(gl.POINTS, 0, state.particles);
    gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(star.aBase);
    gl.disableVertexAttribArray(star.aSeed);
    gl.disableVertexAttribArray(star.aColor);
  }

  function frame(now) {
    state.rafId = 0;
    if (!state.active || !state.wantRunning) return;
    if (state.doc && state.doc.hidden) return;
    requestFrame();

    var timestamp = typeof now === "number" ? now : Date.now();
    var frameMs = state.lastFrameTime ? timestamp - state.lastFrameTime : 16.7;
    if (frameMs < 0) frameMs = 0;
    state.lastFrameTime = timestamp;

    if (state.lastDrawTime) {
      var minInterval = 1000 / state.fpsCap;
      if (timestamp - state.lastDrawTime < minInterval - 1.5) return;
    }
    state.lastDrawTime = timestamp;

    updateAdaptive(frameMs);

    var dt = Math.min(frameMs, 100) / 1000;
    state.time += dt;
    var progressK = 1 - Math.exp(-dt / 0.18);
    state.progress += (state.progressTarget - state.progress) * progressK;
    var pointerK = 1 - Math.exp(-dt / 0.14);
    state.pointerX += (state.pointerTargetX - state.pointerX) * pointerK;
    state.pointerY += (state.pointerTargetY - state.pointerY) * pointerK;
    var strengthK = 1 - Math.exp(-dt / 0.22);
    state.pointerStrength += ((state.pointerSeen ? 1 : 0) - state.pointerStrength) * strengthK;

    render();
  }

  function onPointerMove(event) {
    if (!state.active || !state.win || !event) return;
    if (event.pointerType === "touch") return;
    var width = Number(state.win.innerWidth) || 1;
    var height = Number(state.win.innerHeight) || 1;
    var nx = (Number(event.clientX) || 0) / width * 2 - 1;
    var ny = 1 - (Number(event.clientY) || 0) / height * 2;
    if (nx < -1) nx = -1;
    if (nx > 1) nx = 1;
    if (ny < -1) ny = -1;
    if (ny > 1) ny = 1;
    if (!state.pointerSeen) {
      state.pointerX = nx;
      state.pointerY = ny;
    }
    state.pointerTargetX = nx;
    state.pointerTargetY = ny;
    state.pointerSeen = true;
  }

  function onPointerLeave() {
    state.pointerSeen = false;
  }

  function onVisibilityChange() {
    if (!state.active || !state.doc) return;
    if (state.doc.hidden) {
      cancelFrame();
      state.lastFrameTime = 0;
      state.lastDrawTime = 0;
    } else if (state.wantRunning) {
      state.lastFrameTime = 0;
      state.lastDrawTime = 0;
      requestFrame();
    }
  }

  function onResize() {
    if (!state.active || !state.win) return;
    if (state.resizeTimer) state.win.clearTimeout(state.resizeTimer);
    state.resizeTimer = state.win.setTimeout(function () {
      state.resizeTimer = 0;
      if (!state.active || !state.gl) return;
      applySize();
    }, 150);
  }

  function onContextLost(event) {
    if (event && typeof event.preventDefault === "function") event.preventDefault();
    state.active = false;
    state.wantRunning = false;
    cancelFrame();
    if (state.resizeTimer && state.win) {
      state.win.clearTimeout(state.resizeTimer);
      state.resizeTimer = 0;
    }
    if (state.doc && state.doc.body && state.doc.body.classList) {
      state.doc.body.classList.remove("dream-webgl");
    }
    state.gl = null;
  }

  function releaseGl() {
    var gl = state.gl;
    if (!gl) return;
    try {
      if (state.bg && state.bg.program) gl.deleteProgram(state.bg.program);
      if (state.star && state.star.program) gl.deleteProgram(state.star.program);
      if (state.triBuffer) gl.deleteBuffer(state.triBuffer);
      if (state.starBuffer) gl.deleteBuffer(state.starBuffer);
    } catch (error) {
      /* 上下文可能已丢失，忽略释放异常 */
    }
    state.gl = null;
  }

  function init(canvasEl) {
    var win = typeof window !== "undefined" ? window : null;
    var doc = typeof document !== "undefined" ? document : null;
    if (!win || !doc) return false;
    if (state.active) return true;
    if (state.win || state.gl || state.canvas) destroy();
    if (prefersReducedMotion(win)) return false;
    if (typeof win.requestAnimationFrame !== "function") return false;

    var canvas = canvasEl || (typeof doc.getElementById === "function" ? doc.getElementById("dreamCanvas") : null);
    if (!canvas || typeof canvas.getContext !== "function") return false;

    var attrs = { alpha: false, antialias: false, depth: false, stencil: false };
    var gl = null;
    try {
      gl = canvas.getContext("webgl2", attrs) ||
        canvas.getContext("webgl", attrs) ||
        canvas.getContext("experimental-webgl", attrs);
    } catch (error) {
      gl = null;
    }
    if (!gl) return false;

    var bgProgram = null;
    var starProgram = null;
    var triBuffer = null;
    var starBuffer = null;
    try {
      bgProgram = createProgram(gl, BG_VERT, BG_FRAG);
      if (!bgProgram) return false;
      starProgram = createProgram(gl, STAR_VERT, STAR_FRAG);
      if (!starProgram) {
        gl.deleteProgram(bgProgram);
        return false;
      }
      var bgPos = gl.getAttribLocation(bgProgram, "aPos");
      var bgUniforms = getUniforms(gl, bgProgram, ["uTime", "uRes", "uTop", "uMid", "uBottom", "uGlow", "uPointer", "uNight", "uClouds"]);
      var starBase = gl.getAttribLocation(starProgram, "aBase");
      var starSeed = gl.getAttribLocation(starProgram, "aSeed");
      var starColor = gl.getAttribLocation(starProgram, "aColor");
      var starUniforms = getUniforms(gl, starProgram, ["uTime", "uViewport", "uPointer", "uPixelRatio", "uNight", "uPush"]);
      if (bgPos < 0 || starBase < 0 || starSeed < 0 || starColor < 0) {
        gl.deleteProgram(bgProgram);
        gl.deleteProgram(starProgram);
        return false;
      }
      triBuffer = gl.createBuffer();
      starBuffer = gl.createBuffer();
      if (!triBuffer || !starBuffer) {
        gl.deleteProgram(bgProgram);
        gl.deleteProgram(starProgram);
        if (triBuffer) gl.deleteBuffer(triBuffer);
        if (starBuffer) gl.deleteBuffer(starBuffer);
        return false;
      }

      var fresh = createState();
      fresh.win = win;
      fresh.doc = doc;
      fresh.canvas = canvas;
      fresh.gl = gl;
      fresh.lowPower = detectLowPower(win);
      fresh.triBuffer = triBuffer;
      fresh.starBuffer = starBuffer;
      fresh.bg = { program: bgProgram, aPos: bgPos, u: bgUniforms };
      fresh.star = { program: starProgram, aBase: starBase, aSeed: starSeed, aColor: starColor, u: starUniforms };
      fresh.progressTarget = state.progressTarget;
      fresh.progress = state.progressTarget;
      state = fresh;

      gl.bindBuffer(gl.ARRAY_BUFFER, triBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      applySize();

      win.addEventListener("pointermove", onPointerMove, false);
      win.addEventListener("resize", onResize, false);
      doc.addEventListener("visibilitychange", onVisibilityChange, false);
      doc.addEventListener("pointerleave", onPointerLeave, false);
      canvas.addEventListener("webglcontextlost", onContextLost, false);

      state.active = true;
      if (doc.body && doc.body.classList) doc.body.classList.add("dream-webgl");
      start();
      return true;
    } catch (error) {
      if (state.gl === gl) destroy();
      else {
        try {
          if (bgProgram) gl.deleteProgram(bgProgram);
          if (starProgram) gl.deleteProgram(starProgram);
          if (triBuffer) gl.deleteBuffer(triBuffer);
          if (starBuffer) gl.deleteBuffer(starBuffer);
        } catch (cleanupError) { /* 忽略清理异常 */ }
      }
      return false;
    }
  }

  function start() {
    if (!state.active) return;
    state.wantRunning = true;
    if (state.doc && state.doc.hidden) return;
    if (!state.rafId) {
      state.lastFrameTime = 0;
      state.lastDrawTime = 0;
      requestFrame();
    }
  }

  function stop() {
    state.wantRunning = false;
    cancelFrame();
  }

  function destroy() {
    cancelFrame();
    var win = state.win;
    var doc = state.doc;
    var canvas = state.canvas;
    if (state.resizeTimer && win && typeof win.clearTimeout === "function") {
      win.clearTimeout(state.resizeTimer);
    }
    if (win && typeof win.removeEventListener === "function") {
      win.removeEventListener("pointermove", onPointerMove, false);
      win.removeEventListener("resize", onResize, false);
    }
    if (doc && typeof doc.removeEventListener === "function") {
      doc.removeEventListener("visibilitychange", onVisibilityChange, false);
      doc.removeEventListener("pointerleave", onPointerLeave, false);
    }
    if (canvas && typeof canvas.removeEventListener === "function") {
      canvas.removeEventListener("webglcontextlost", onContextLost, false);
    }
    if (doc && doc.body && doc.body.classList) doc.body.classList.remove("dream-webgl");
    releaseGl();
    state = createState();
  }

  function setProgress(p) {
    if (!isFiniteNumber(p)) return;
    state.progressTarget = clamp01(p);
  }

  function isActive() {
    return !!state.active;
  }

  function quality() {
    if (!state.active) return null;
    return {
      scale: state.scale,
      dpr: state.dpr,
      particles: state.particles,
      clouds: state.clouds,
      fpsCap: state.fpsCap
    };
  }

  var api = {
    MOOD_STOPS: MOOD_STOPS,
    scrollProgress: scrollProgress,
    paletteAt: paletteAt,
    particleBudget: particleBudget,
    dprCap: dprCap,
    renderScale: renderScale,
    init: init,
    start: start,
    stop: stop,
    destroy: destroy,
    setProgress: setProgress,
    isActive: isActive,
    quality: quality
  };

  return api;
});
