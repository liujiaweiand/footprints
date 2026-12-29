/* ═══════════════════════════════════════════════════════════════
   wall3d.js — 首页照片墙「WebGL 景深长廊」（window.FootprintsWall3D）
   约定：
   - 仅当 Three.js 已加载、WebGL 可用且未开启 prefers-reduced-motion 时
     supported() 才为 true；其余情况由 views.js 走既有 DOM 拼贴墙。
   - create({ section, photos, formatDate, getThumbUrl, onOpenPhoto, onFallback })
     把 #chapter-wall 内的 .wall3d 舞台变成随页面滚动推进的 3D 照片长廊：
     拍立得照片烘焙成贴图漂浮在景深空间里，天色随进度 晨曦→晴夜，相机沿
     CatmullRom 路径穿行；点击照片用投影矩形回调 onOpenPhoto，由 app 复用
     既有观片器（含飞入 / 飞回）；WebGL 上下文丢失或素材全失败时回调
     onFallback，由 app 重渲染成 DOM 拼贴墙。
   - 仅当舞台接近视口（IntersectionObserver rootMargin 15%）才开始初始化
     与加载贴图；离开视口 / 切后台 / 浮层打开时暂停渲染；上下文销毁由
     destroy() 统一释放（渲染器 / 贴图 / 几何 / 监听器 / 观察器）。
   - Node 中 require 不访问 window / WebGL；create() 直接返回 null。
   ═══════════════════════════════════════════════════════════════ */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FootprintsWall3D = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  var MOODS = [
    { p: 0.00, top: "#D9E9F3", mid: "#FFE3F0", bot: "#FFF5D9", glow: "#FFF6D8", fog: "#FFE9E6", glowX: 0.74, glowY: 0.20, glowAmt: 0.50 },
    { p: 0.22, top: "#B7E6FF", mid: "#FFE0F0", bot: "#FFF3D6", glow: "#FFF6D8", fog: "#FFE9E6", glowX: 0.78, glowY: 0.24, glowAmt: 0.48 },
    { p: 0.46, top: "#B9A4F5", mid: "#FFB9D4", bot: "#FFD8B0", glow: "#FFD2A0", fog: "#F4C4DA", glowX: 0.32, glowY: 0.34, glowAmt: 0.56 },
    { p: 0.70, top: "#403A84", mid: "#7459BC", bot: "#C892D6", glow: "#FFE9B0", fog: "#7C63BD", glowX: 0.30, glowY: 0.32, glowAmt: 0.72 },
    { p: 1.00, top: "#28245A", mid: "#56469A", bot: "#8F6FC4", glow: "#FFE9B0", fog: "#584A97", glowX: 0.50, glowY: 0.40, glowAmt: 0.82 }
  ];
  var SHAPES = {
    portrait: { w: 496, h: 620 },
    square: { w: 500, h: 500 },
    landscape: { w: 616, h: 493 }
  };
  var TAPE_COLORS = {
    rose: [255, 157, 190],
    butter: [255, 217, 122],
    mint: [169, 239, 214],
    lavender: [195, 185, 255],
    sky: [154, 216, 255]
  };
  var FRAME_PAD = 34;
  var CAPTION_H = 118;
  var SHADOW_MARGIN = 44;
  var EXIT_NEAR_DEPTH = 0.4;
  var EXIT_FAR_DEPTH = 5.2;
  var EXIT_OPACITY_START = 0.55;
  var EXIT_CLEARANCE = 0.35;
  var LOAD_CONCURRENCY = 6;

  function isFiniteNumber(value) {
    return typeof value === "number" && isFinite(value);
  }

  function clamp01(v) {
    return v <= 0 ? 0 : (v >= 1 ? 1 : v);
  }

  function smoothstep(a, b, x) {
    var span = b - a;
    if (!isFiniteNumber(span) || span === 0) return x < a ? 0 : 1;
    var t = clamp01((x - a) / span);
    return t * t * (3 - 2 * t);
  }

  function smootherstep(a, b, x) {
    var span = b - a;
    if (!isFiniteNumber(span) || span === 0) return x < a ? 0 : 1;
    var t = clamp01((x - a) / span);
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  function hexToRgb(hex) {
    return [
      parseInt(hex.slice(1, 3), 16) / 255,
      parseInt(hex.slice(3, 5), 16) / 255,
      parseInt(hex.slice(5, 7), 16) / 255
    ];
  }

  function lerp3(a, b, t, out) {
    out[0] = a[0] + (b[0] - a[0]) * t;
    out[1] = a[1] + (b[1] - a[1]) * t;
    out[2] = a[2] + (b[2] - a[2]) * t;
    return out;
  }

  var MOOD_DATA = MOODS.map(function (m) {
    return {
      p: m.p,
      top: hexToRgb(m.top),
      mid: hexToRgb(m.mid),
      bot: hexToRgb(m.bot),
      glow: hexToRgb(m.glow),
      fog: hexToRgb(m.fog),
      glowX: m.glowX,
      glowY: m.glowY,
      glowAmt: m.glowAmt
    };
  });

  function sampleMood(p, out) {
    var a = MOOD_DATA[0];
    var b = MOOD_DATA[MOOD_DATA.length - 1];
    var local = 0;
    if (p <= a.p) {
      b = a;
    } else if (p >= b.p) {
      a = b;
    } else {
      for (var i = 0; i < MOOD_DATA.length - 1; i += 1) {
        var l = MOOD_DATA[i];
        var r = MOOD_DATA[i + 1];
        if (p >= l.p && p <= r.p) {
          a = l;
          b = r;
          local = (p - l.p) / (r.p - l.p);
          break;
        }
      }
    }
    lerp3(a.top, b.top, local, out.top);
    lerp3(a.mid, b.mid, local, out.mid);
    lerp3(a.bot, b.bot, local, out.bot);
    lerp3(a.glow, b.glow, local, out.glow);
    lerp3(a.fog, b.fog, local, out.fog);
    out.glowX = a.glowX + (b.glowX - a.glowX) * local;
    out.glowY = a.glowY + (b.glowY - a.glowY) * local;
    out.glowAmt = a.glowAmt + (b.glowAmt - a.glowAmt) * local;
    return out;
  }

  /* 舞台进度：root 顶边滚过 (rootHeight - viewportHeight) 像素时 0 → 1 */
  function computeProgress(rectTop, rootHeight, viewportHeight) {
    var top = Number(rectTop);
    var h = Number(rootHeight);
    var vh = Number(viewportHeight);
    if (!isFiniteNumber(top) || !isFiniteNumber(h) || !isFiniteNumber(vh)) return 0;
    var travel = h - vh;
    if (travel <= 0) return 0;
    return clamp01(-top / travel);
  }

  function prefersReducedMotion(win) {
    try {
      return typeof win.matchMedia === "function" && win.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (error) {
      return false;
    }
  }

  function webglAvailable(doc) {
    try {
      if (!doc || typeof doc.createElement !== "function") return false;
      var c = doc.createElement("canvas");
      return !!(c.getContext("webgl2") || c.getContext("webgl") || c.getContext("experimental-webgl"));
    } catch (error) {
      return false;
    }
  }

  function supported() {
    if (typeof window === "undefined") return false;
    var win = window;
    if (!win.THREE) return false;
    if (prefersReducedMotion(win)) return false;
    return webglAvailable(win.document);
  }

  function create(options) {
    if (!supported()) return null;
    var win = window;
    var doc = win.document;
    var THREE = win.THREE;
    var opts = options || {};
    var section = opts.section;
    if (!section || typeof section.querySelector !== "function") return null;
    var rootEl = section.querySelector("[data-wall3d-root]");
    var viewport = rootEl ? rootEl.querySelector("[data-wall3d-viewport]") : null;
    var canvas = viewport ? viewport.querySelector(".wall3d-canvas") : null;
    if (!rootEl || !viewport || !canvas) return null;

    var photos = Array.isArray(opts.photos) ? opts.photos : [];
    var L = win.FootprintsLib || {};
    if (!photos.length || typeof L.wall3dLayout !== "function") return null;

    function measureAspect() {
      var w = viewport.clientWidth || win.innerWidth || 1;
      var h = viewport.clientHeight || win.innerHeight || 1;
      return w / Math.max(1, h);
    }

    var layout = L.wall3dLayout(photos.length, { aspect: measureAspect() });
    if (!layout || !layout.cards || !layout.cards.length) return null;

    var loader = rootEl.querySelector("[data-wall3d-loader]");
    var loaderText = rootEl.querySelector("[data-wall3d-loader-text]");
    var progressFill = rootEl.querySelector("[data-wall3d-progress]");
    var hud = rootEl.querySelector(".wall3d-hud");
    var hint = rootEl.querySelector("[data-wall3d-hint]");
    var finaleEl = rootEl.querySelector("[data-wall3d-finale]");

    var layoutByIndex = {};
    layout.cards.forEach(function (spec) { layoutByIndex[spec.index] = spec; });
    rootEl.style.height = layout.heightVh + "vh";
    var layoutMobile = false;

    var destroyed = false;
    var failed = false;
    var initialized = false;
    var revealed = false;
    var running = false;
    var ioHit = false;
    var rafId = 0;
    var time = 0;
    var lastFrame = 0;
    var smoothP = 0;
    var targetP = 0;
    var loadSettled = 0;
    var loadTotal = photos.length;

    var renderer = null;
    var scene = null;
    var camera = null;
    var curve = null;
    var bgScene = null;
    var bgCamera = null;
    var bgMat = null;
    var bgGeo = null;
    var particles = null;
    var glowSprite = null;
    var glowTexture = null;
    var planeGeo = null;
    var cards = [];
    var cardMeshes = [];
    var raycaster = null;
    var ndc = null;
    var mobile = false;
    var pixelRatio = 1;
    var hovered = null;
    var io = null;
    var resizeObserver = null;
    var bound = [];
    var textures = [];
    var materials = [];

    var pointerTargetX = 0;
    var pointerTargetY = 0;
    var pointerX = 0;
    var pointerY = 0;
    var pointerActive = false;
    var touching = false;
    var downId = null;
    var downX = 0;
    var downY = 0;
    var downMoved = false;
    var touchId = null;

    var camPos = null;
    var tangentVec = null;
    var lookPos = null;
    var tmpVec = null;

    var fps = 0;
    var elapsed = 0;
    var qFrames = 0;
    var qTime = 0;
    var degraded = false;

    var moodScratch = {
      top: [0, 0, 0], mid: [0, 0, 0], bot: [0, 0, 0], glow: [0, 0, 0], fog: [0, 0, 0],
      glowX: 0, glowY: 0, glowAmt: 0
    };

    function listen(target, type, fn, options) {
      if (!target || typeof target.addEventListener !== "function") return;
      target.addEventListener(type, fn, options);
      bound.push([target, type, fn, options]);
    }

    function overlayOpen() {
      var body = doc.body;
      return !!(body && body.classList && body.classList.contains("overlay-open"));
    }

    function isUiTarget(target) {
      return !!(target && typeof target.closest === "function" && target.closest("button, a, [data-action], input, textarea, select"));
    }

    function roundRectPath(ctx, x, y, w, h, r) {
      var rr = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + h, rr);
      ctx.arcTo(x + w, y + h, x, y + h, rr);
      ctx.arcTo(x, y + h, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
    }

    function fitText(ctx, text, maxWidth) {
      var str = String(text || "");
      if (ctx.measureText(str).width <= maxWidth) return str;
      var out = str;
      while (out.length > 1 && ctx.measureText(out + "…").width > maxWidth) out = out.slice(0, -1);
      return out + "…";
    }

    function makePolaroidTexture(img, shapeName, title, date, tapeName, resScale) {
      var shape = SHAPES[shapeName] || SHAPES.square;
      var cardW = shape.w + FRAME_PAD * 2;
      var cardH = FRAME_PAD + shape.h + CAPTION_H;
      var cw = cardW + SHADOW_MARGIN * 2;
      var ch = cardH + SHADOW_MARGIN * 2;
      var scale = isFiniteNumber(resScale) && resScale > 0 ? resScale : 1;
      var c = doc.createElement("canvas");
      c.width = Math.max(2, Math.round(cw * scale));
      c.height = Math.max(2, Math.round(ch * scale));
      var ctx = c.getContext("2d");
      if (!ctx) return null;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);

      var x0 = SHADOW_MARGIN;
      var y0 = SHADOW_MARGIN;
      ctx.save();
      ctx.shadowColor = "rgba(70, 44, 110, 0.30)";
      ctx.shadowBlur = 30;
      ctx.shadowOffsetY = 16;
      ctx.fillStyle = "#FFFDF9";
      roundRectPath(ctx, x0, y0, cardW, cardH, 10);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = "rgba(120, 96, 140, 0.10)";
      ctx.lineWidth = 2;
      roundRectPath(ctx, x0 + 1, y0 + 1, cardW - 2, cardH - 2, 9);
      ctx.stroke();
      ctx.restore();

      var px = x0 + FRAME_PAD;
      var py = y0 + FRAME_PAD;
      var iw = img.naturalWidth || img.width || 1;
      var ih = img.naturalHeight || img.height || 1;
      var scaleImg = Math.max(shape.w / iw, shape.h / ih) * 1.06;
      var sw = shape.w / scaleImg;
      var sh = shape.h / scaleImg;
      var sx = (iw - sw) / 2;
      var sy = (ih - sh) / 2;
      ctx.save();
      roundRectPath(ctx, px, py, shape.w, shape.h, 8);
      ctx.clip();
      ctx.drawImage(img, sx, sy, sw, sh, px, py, shape.w, shape.h);
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = "rgba(60, 40, 70, 0.10)";
      ctx.lineWidth = 2;
      roundRectPath(ctx, px + 1, py + 1, shape.w - 2, shape.h - 2, 7);
      ctx.stroke();
      ctx.restore();

      var capTop = py + shape.h;
      var dotColor = TAPE_COLORS[tapeName] || [255, 157, 190];
      var hasDate = !!date && date !== "—";
      if (hasDate) {
        ctx.fillStyle = "rgb(" + dotColor.join(",") + ")";
        ctx.beginPath();
        ctx.arc(px + 10, capTop + 35, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#B79BA8";
        ctx.font = '600 20px "Baloo 2", "Avenir Next", "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.textBaseline = "middle";
        ctx.fillText(date, px + 26, capTop + 36);
      }
      if (title) {
        ctx.fillStyle = "#4A3B5E";
        ctx.font = '700 38px "LXGW WenKai", "Kaiti SC", "STKaiti", "KaiTi", "PingFang SC", serif';
        ctx.textBaseline = "middle";
        ctx.fillText(fitText(ctx, title, shape.w - 12), px + 4, hasDate ? capTop + 78 : capTop + 66);
      }

      if (tapeName && TAPE_COLORS[tapeName]) {
        var tc = TAPE_COLORS[tapeName];
        ctx.save();
        ctx.translate(cw / 2, y0 + 4);
        ctx.rotate(tapeName === "rose" || tapeName === "lavender" ? -0.075 : 0.065);
        ctx.fillStyle = "rgba(" + tc.join(",") + ", 0.86)";
        roundRectPath(ctx, -78, -23, 156, 46, 4);
        ctx.fill();
        ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
        ctx.fillRect(-78, -11, 156, 5);
        ctx.fillRect(-78, 3, 156, 5);
        ctx.restore();
      }

      var tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      var maxAniso = renderer && renderer.capabilities && typeof renderer.capabilities.getMaxAnisotropy === "function"
        ? renderer.capabilities.getMaxAnisotropy()
        : 1;
      tex.anisotropy = Math.min(4, maxAniso);
      textures.push(tex);
      return {
        texture: tex,
        aspect: c.width / c.height,
        uv: {
          u0: px / cw,
          u1: (px + shape.w) / cw,
          v0: 1 - (py + shape.h) / ch,
          v1: 1 - py / ch
        }
      };
    }

    function makeGlowTexture() {
      var c = doc.createElement("canvas");
      c.width = 256;
      c.height = 256;
      var ctx = c.getContext("2d");
      if (!ctx) return null;
      var g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
      g.addColorStop(0, "rgba(255, 245, 214, 0.95)");
      g.addColorStop(0.22, "rgba(255, 232, 178, 0.62)");
      g.addColorStop(0.55, "rgba(255, 205, 190, 0.22)");
      g.addColorStop(1, "rgba(255, 190, 210, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
      var tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      textures.push(tex);
      return tex;
    }

    function buildParticles(count) {
      var positions = new Float32Array(count * 3);
      var sizes = new Float32Array(count);
      var phases = new Float32Array(count);
      var colors = new Float32Array(count * 3);
      var palette = [
        [1, 0.85, 0.48], [1, 0.62, 0.75], [0.6, 0.85, 1],
        [0.66, 0.94, 0.84], [0.76, 0.73, 1], [1, 0.98, 0.94]
      ];
      var seed = 20261228;
      function rnd() {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      }
      var minZ = layout.finaleZ !== null ? layout.finaleZ - 8 : -14;
      for (var i = 0; i < count; i += 1) {
        positions[i * 3] = (rnd() - 0.5) * 11;
        positions[i * 3 + 1] = (rnd() - 0.5) * 9 + 0.3;
        positions[i * 3 + 2] = 9 - rnd() * (9 - minZ);
        var big = rnd() < 0.16;
        sizes[i] = big ? 14 + rnd() * 10 : 4 + rnd() * 7;
        phases[i] = rnd();
        var c = palette[Math.floor(rnd() * palette.length)];
        colors[i * 3] = c[0];
        colors[i * 3 + 1] = c[1];
        colors[i * 3 + 2] = c[2];
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
      geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
      geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
      var mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: pixelRatio }
        },
        vertexShader: [
          "uniform float uTime;",
          "uniform float uPixelRatio;",
          "attribute float aSize;",
          "attribute float aPhase;",
          "attribute vec3 aColor;",
          "varying float vA;",
          "varying vec3 vC;",
          "void main() {",
          "  vec3 p = position;",
          "  p.x += sin(uTime * 0.25 + aPhase * 6.283) * 0.35;",
          "  p.y += cos(uTime * 0.2 + aPhase * 4.0) * 0.28;",
          "  vec4 mv = modelViewMatrix * vec4(p, 1.0);",
          "  gl_Position = projectionMatrix * mv;",
          "  float tw = 0.55 + 0.45 * sin(uTime * 1.3 + aPhase * 12.0);",
          "  gl_PointSize = min(90.0, aSize * uPixelRatio * (14.0 / max(2.0, -mv.z)));",
          "  vA = tw;",
          "  vC = aColor;",
          "}"
        ].join("\n"),
        fragmentShader: [
          "varying float vA;",
          "varying vec3 vC;",
          "void main() {",
          "  vec2 c = gl_PointCoord - 0.5;",
          "  float a = smoothstep(0.5, 0.0, length(c));",
          "  a = a * a;",
          "  gl_FragColor = vec4(vC, a * vA * 0.85);",
          "}"
        ].join("\n"),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      particles = new THREE.Points(geo, mat);
      particles.frustumCulled = false;
      scene.add(particles);
    }

    function createRenderer() {
      renderer = new THREE.WebGLRenderer({
        canvas: canvas,
        antialias: true,
        alpha: false,
        powerPreference: "high-performance"
      });
      mobile = (viewport.clientWidth || win.innerWidth || 1) <= 720;
      pixelRatio = Math.min(win.devicePixelRatio || 1, mobile ? 1.5 : 1.75);
      renderer.setPixelRatio(pixelRatio);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.autoClear = false;
    }

    function createBackground() {
      bgScene = new THREE.Scene();
      bgCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      bgMat = new THREE.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        uniforms: {
          uTop: { value: new THREE.Color(0xFFE9D6) },
          uMid: { value: new THREE.Color(0xFFE3F0) },
          uBot: { value: new THREE.Color(0xFFF6E0) },
          uGlow: { value: new THREE.Color(0xFFF3C4) },
          uGlowPos: { value: new THREE.Vector2(0.7, 0.8) },
          uGlowAmt: { value: 0.55 },
          uAspect: { value: 1 }
        },
        vertexShader: [
          "varying vec2 vUv;",
          "void main() {",
          "  vUv = uv;",
          "  gl_Position = vec4(position.xy, 0.0, 1.0);",
          "}"
        ].join("\n"),
        fragmentShader: [
          "uniform vec3 uTop;",
          "uniform vec3 uMid;",
          "uniform vec3 uBot;",
          "uniform vec3 uGlow;",
          "uniform vec2 uGlowPos;",
          "uniform float uGlowAmt;",
          "uniform float uAspect;",
          "varying vec2 vUv;",
          "void main() {",
          "  vec3 col = mix(uBot, uMid, smoothstep(0.0, 0.58, vUv.y));",
          "  col = mix(col, uTop, smoothstep(0.48, 1.0, vUv.y));",
          "  vec2 d = (vUv - uGlowPos) * vec2(uAspect, 1.0);",
          "  float glow = exp(-dot(d, d) * 5.5);",
          "  col = mix(col, uGlow, glow * uGlowAmt);",
          "  col += (vUv.y - 0.5) * 0.015;",
          "  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);",
          "  col += (n - 0.5) * 0.012;",
          "  gl_FragColor = vec4(col, 1.0);",
          "}"
        ].join("\n")
      });
      bgGeo = new THREE.PlaneGeometry(2, 2);
      bgScene.add(new THREE.Mesh(bgGeo, bgMat));
    }

    function cardSizeFor(spec, bakedAspect) {
      var feat = spec.feature && spec.role !== "finale" ? 1.12 : 1;
      var viewScale = 1;
      if (!mobile) {
        var wide = Math.max(0, Math.min(1, (measureAspect() - 0.7) / 0.9));
        viewScale = 1.22 + wide * 0.36;
      }
      var cardW = 1.94 * spec.size * feat * viewScale;
      return { width: cardW, height: cardW / bakedAspect };
    }

    /* 视口纵横比变化（旋转 / 改窗口）时只调整横向展开与卡片尺寸，z 与行程不变 */
    function syncLayout() {
      var next = L.wall3dLayout(photos.length, { aspect: measureAspect() });
      if (!next || !next.cards || !next.cards.length) return;
      var scaleChanged = mobile !== layoutMobile;
      var prevX = layout && layout.cards && layout.cards.length ? layout.cards[0].pos[0] : null;
      var nextX = next.cards[0] ? next.cards[0].pos[0] : null;
      if (!scaleChanged && prevX !== null && nextX !== null && Math.abs(prevX) > 0.0001) {
        var delta = Math.abs(nextX - prevX) / Math.abs(prevX);
        if (delta < 0.2) return;
      }
      layoutMobile = mobile;
      layout = next;
      layoutByIndex = {};
      layout.cards.forEach(function (spec) { layoutByIndex[spec.index] = spec; });
      rootEl.style.height = layout.heightVh + "vh";
      for (var i = 0; i < cards.length; i += 1) {
        var c = cards[i];
        var spec = layoutByIndex[c.photoIndex];
        if (!spec) continue;
        c.spec = spec;
        c.base.set(spec.pos[0], spec.pos[1], spec.pos[2]);
        c.rotZ = spec.rotZ;
        c.yaw = spec.yaw;
        var sized = cardSizeFor(spec, c.aspect);
        c.width = sized.width;
        c.height = sized.height;
        c.mesh.position.x = c.base.x;
        c.mesh.position.z = c.base.z;
        c.mesh.scale.set(c.width, c.height, 1);
      }
    }

    function buildCard(index, img, thumbUrl) {
      var spec = layoutByIndex[index];
      if (!spec) return;
      var photo = photos[index] || {};
      var record = photo.record || {};
      var title = record.title ? String(record.title) : (typeof L.defaultPhotoTitle === "function" ? L.defaultPhotoTitle(record.happened_on) : "成长照片");
      var date = typeof opts.formatDate === "function"
        ? opts.formatDate(record.happened_on)
        : (typeof L.formatDate === "function" ? L.formatDate(record.happened_on) : "");
      var largeSet = photos.length > 36;
      var resScale = mobile ? (largeSet ? 0.68 : 0.76) : (largeSet ? 0.92 : 1);
      var baked = makePolaroidTexture(img, spec.shape, title, date, spec.tape, resScale);
      if (!baked) return;
      var sized = cardSizeFor(spec, baked.aspect);
      var cardW = sized.width;
      var cardH = sized.height;
      var mat = new THREE.MeshBasicMaterial({
        map: baked.texture,
        transparent: true,
        depthWrite: false,
        fog: true
      });
      materials.push(mat);
      var mesh = new THREE.Mesh(planeGeo, mat);
      mesh.scale.set(cardW, cardH, 1);
      mesh.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      mesh.rotation.set(0, spec.yaw, spec.rotZ);
      scene.add(mesh);
      var card = {
        mesh: mesh,
        spec: spec,
        photoIndex: index,
        mediaId: photo.mediaId ? String(photo.mediaId) : "",
        title: title,
        thumbUrl: thumbUrl,
        base: mesh.position.clone(),
        rotZ: spec.rotZ,
        yaw: spec.yaw,
        width: cardW,
        height: cardH,
        aspect: baked.aspect,
        photoUv: baked.uv,
        phase: index * 1.37 + 0.4,
        hoverK: 0
      };
      mesh.userData.card = card;
      cards.push(card);
      cardMeshes.push(mesh);
    }

    function updateLoaderText() {
      if (loaderText) loaderText.textContent = "正在布置照片墙 " + loadSettled + " / " + loadTotal;
    }

    function loadImage(url) {
      return new Promise(function (resolve, reject) {
        var img = new win.Image();
        img.decoding = "async";
        img.onload = function () { resolve(img); };
        img.onerror = function () { reject(new Error("image load failed")); };
        img.src = url;
      });
    }

    function loadPhotos() {
      var queueIndex = 0;
      var active = 0;
      function finishOne(index, res) {
        active -= 1;
        if (res && !destroyed && !failed) {
          try { buildCard(index, res.img, res.url); } catch (error) { /* 单张失败不影响其余 */ }
        }
        loadSettled += 1;
        updateLoaderText();
        if (destroyed || failed) return;
        maybeReveal();
        if (destroyed || failed) return;
        if (loadSettled >= loadTotal) {
          finishLoading();
          return;
        }
        pump();
      }
      function pump() {
        while (!destroyed && !failed && active < LOAD_CONCURRENCY && queueIndex < photos.length) {
          var index = queueIndex;
          queueIndex += 1;
          var photo = photos[index] || {};
          var mediaId = photo.mediaId ? String(photo.mediaId) : "";
          if (!mediaId || typeof opts.getThumbUrl !== "function") {
            loadSettled += 1;
            updateLoaderText();
            if (loadSettled >= loadTotal) {
              finishLoading();
              return;
            }
            maybeReveal();
            if (destroyed || failed) return;
            continue;
          }
          active += 1;
          (function (idx, id) {
            Promise.resolve()
              .then(function () { return opts.getThumbUrl(id); })
              .then(function (url) {
                if (destroyed || failed || !url) return null;
                return loadImage(url).then(function (img) { return { img: img, url: url }; });
              })
              .then(function (res) { return { res: res }; }, function () { return { res: null }; })
              .then(function (outcome) { finishOne(idx, outcome.res); });
          })(index, mediaId);
        }
      }
      pump();
    }

    /* 入口前几张先就绪即可揭开加载层，长走廊剩余照片边加载边补进场景 */
    function maybeReveal() {
      if (revealed || destroyed || failed) return;
      var need = Math.max(1, Math.min(4, loadTotal));
      if (cards.length >= need || loadSettled >= loadTotal) {
        if (!cards.length) {
          fail("textures");
          return;
        }
        revealScene();
      }
    }

    function finishLoading() {
      if (destroyed || failed) return;
      if (!cards.length) {
        fail("textures");
        return;
      }
      if (!revealed) revealScene();
    }

    function revealScene() {
      if (revealed || destroyed) return;
      revealed = true;
      var rect = rootEl.getBoundingClientRect();
      targetP = computeProgress(rect.top, rect.height, viewport.clientHeight);
      smoothP = targetP;
      updateScene(smoothP, time, 0);
      renderFrame();
      updateHud(smoothP);
      if (loader) loader.classList.add("is-hidden");
    }

    function applyMood(p, t) {
      sampleMood(p, moodScratch);
      bgMat.uniforms.uTop.value.setRGB(moodScratch.top[0], moodScratch.top[1], moodScratch.top[2]);
      bgMat.uniforms.uMid.value.setRGB(moodScratch.mid[0], moodScratch.mid[1], moodScratch.mid[2]);
      bgMat.uniforms.uBot.value.setRGB(moodScratch.bot[0], moodScratch.bot[1], moodScratch.bot[2]);
      bgMat.uniforms.uGlow.value.setRGB(moodScratch.glow[0], moodScratch.glow[1], moodScratch.glow[2]);
      bgMat.uniforms.uGlowPos.value.set(moodScratch.glowX + Math.sin(t * 0.08) * 0.012, 1 - moodScratch.glowY);
      bgMat.uniforms.uGlowAmt.value = moodScratch.glowAmt;
      scene.fog.color.setRGB(moodScratch.fog[0], moodScratch.fog[1], moodScratch.fog[2], THREE.SRGBColorSpace);
    }

    function updateScene(p, t, dt) {
      if (!camera || !curve) return;
      var travel = isFiniteNumber(layout.lookTravel) ? layout.lookTravel : 0.94;
      var u = p * travel;
      curve.getPointAt(u, camPos);
      curve.getTangentAt(u, tangentVec);
      lookPos.copy(camPos).addScaledVector(tangentVec, 5.2);

      var aspect = camera.aspect || 1;
      var swayAmp = Math.min(1.6, 1.5 * aspect);
      camera.position.set(
        camPos.x + pointerX * (mobile ? 0.16 : 0.14),
        camPos.y + pointerY * 0.06,
        camPos.z
      );
      var swayX = pointerX * swayAmp + Math.sin(t * 0.22) * swayAmp * 0.07;
      var swayY = -pointerY * 0.55 + Math.sin(t * 0.17 + 1.2) * 0.08;
      camera.lookAt(lookPos.x + swayX, lookPos.y + swayY, lookPos.z);
      camera.rotateZ(-pointerX * 0.02);

      applyMood(p, t);
      if (particles) particles.material.uniforms.uTime.value = t;

      var halfTan = Math.tan((camera.fov * Math.PI) / 360);
      var camAspect = camera.aspect || 1;
      for (var i = 0; i < cards.length; i += 1) {
        var c = cards[i];
        var side = c.base.x >= 0 ? 1 : -1;
        var depth = camera.position.z - c.mesh.position.z;
        var exitK = 0;
        var driftX = 0;
        var driftY = 0;
        var exitTilt = 0;
        var nearOpacity = 1;
        if (c.spec.role !== "finale" && depth < EXIT_FAR_DEPTH) {
          /* 近镜头照片按各自角度平滑滑出 / 上浮离开，只在贴边时柔和淡出 */
          exitK = 1 - smoothstep(EXIT_NEAR_DEPTH, EXIT_FAR_DEPTH, depth);
          if (exitK > 0) {
            var halfVisX = Math.max(0.001, depth) * halfTan * camAspect;
            var halfVisY = Math.max(0.001, depth) * halfTan;
            var angleDeg = Math.max(0, Math.min(90, Number(c.spec.exitAngle) || 0));
            var angle = (angleDeg * Math.PI) / 180;
            var cosA = Math.cos(angle);
            var sinA = Math.sin(angle);
            var baseRelX = c.base.x - camera.position.x;
            var baseRelY = c.base.y - camera.position.y;
            var clearX = Math.max(0, halfVisX + c.width * 0.5 + EXIT_CLEARANCE - side * baseRelX);
            var clearY = Math.max(0, halfVisY + c.height * 0.5 + EXIT_CLEARANCE - baseRelY);
            var travel = Infinity;
            if (cosA > 0.001) travel = Math.min(travel, clearX / cosA);
            if (sinA > 0.001) travel = Math.min(travel, clearY / sinA);
            if (!isFiniteNumber(travel) || travel <= 0) travel = clearX;
            driftX = side * cosA * travel * exitK;
            driftY = sinA * travel * exitK;
            nearOpacity = 1 - smootherstep(EXIT_OPACITY_START, 1, exitK);
            exitTilt = -side * (0.04 + 0.08 * (angleDeg / 90)) * exitK;
          }
        }
        c.mesh.position.x = c.base.x + driftX;
        c.mesh.position.y = c.base.y + driftY + Math.sin(t * 0.55 + c.phase) * 0.09;
        c.mesh.rotation.z = c.rotZ + exitTilt + Math.sin(t * 0.33 + c.phase * 1.7) * 0.016;
        c.mesh.rotation.y = c.yaw + Math.sin(t * 0.24 + c.phase) * 0.018;
        var hoverTarget = c === hovered ? 1 : 0;
        c.hoverK += (hoverTarget - c.hoverK) * Math.min(1, dt * 10);
        var hs = 1 + c.hoverK * 0.055;
        c.mesh.scale.set(c.width * hs, c.height * hs, 1);
        var dist = camera.position.distanceTo(c.mesh.position);
        var fade = c.spec.role === "finale"
          ? 1 - smoothstep(14, 20, dist)
          : (1 - smootherstep(14.2, 17.4, dist)) * nearOpacity;
        c.mesh.visible = fade > 0.03;
        c.mesh.material.opacity = fade;
      }

      if (glowSprite) {
        var glowK = smoothstep(0.62, 0.88, p);
        var pulse = 1 + Math.sin(t * 0.8) * 0.04;
        glowSprite.visible = glowK > 0.02;
        glowSprite.scale.set(8.5 * pulse, 8.5 * pulse, 1);
        glowSprite.material.opacity = glowK * (0.78 + Math.sin(t * 0.6) * 0.06);
      }
    }

    function renderFrame() {
      if (!renderer || !scene || !camera || !bgScene || !bgMat) return;
      renderer.clear();
      renderer.render(bgScene, bgCamera);
      renderer.render(scene, camera);
    }

    function updateHud(p) {
      if (progressFill) progressFill.style.transform = "scaleX(" + p.toFixed(4) + ")";
      if (hint) hint.style.opacity = clamp01(1 - (p - 0.004) / 0.03).toFixed(3);
      var finO = smoothstep(0.88, 0.96, p);
      if (finaleEl) {
        finaleEl.classList.toggle("is-on", finO > 0.5);
        finaleEl.setAttribute("aria-hidden", finO > 0.5 ? "false" : "true");
      }
      if (hud) hud.style.opacity = (1 - smoothstep(0.88, 0.96, p)).toFixed(3);
    }

    function measureQuality(dt) {
      elapsed += dt;
      qFrames += 1;
      qTime += dt;
      if (qTime < 0.5) return;
      fps = qFrames / qTime;
      qFrames = 0;
      qTime = 0;
      if (!degraded && elapsed > 2.5 && fps < 34 && pixelRatio > 1) {
        degraded = true;
        pixelRatio = 1;
        try { renderer.setPixelRatio(1); } catch (error) { /* 忽略 */ }
        if (particles) particles.material.uniforms.uPixelRatio.value = 1;
      }
    }

    function frame(now) {
      rafId = 0;
      if (!running || destroyed) return;
      rafId = win.requestAnimationFrame(frame);
      if (doc.hidden || overlayOpen() || !revealed) {
        lastFrame = 0;
        return;
      }
      if (!lastFrame) lastFrame = now;
      var dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
      lastFrame = now;
      time += dt;

      var rect = rootEl.getBoundingClientRect();
      targetP = computeProgress(rect.top, rect.height, viewport.clientHeight);
      smoothP += (targetP - smoothP) * (1 - Math.exp(-dt * 7));
      if (Math.abs(targetP - smoothP) < 0.0004) smoothP = targetP;

      if (!pointerActive) {
        var decay = 1 - Math.exp(-dt * 1.1);
        pointerTargetX += (0 - pointerTargetX) * decay;
        pointerTargetY += (0 - pointerTargetY) * decay;
      }
      var follow = 1 - Math.exp(-dt * 4.5);
      pointerX += (pointerTargetX - pointerX) * follow;
      pointerY += (pointerTargetY - pointerY) * follow;

      updateScene(smoothP, time, dt);
      renderFrame();
      updateHud(smoothP);
      measureQuality(dt);
    }

    function start() {
      if (running || destroyed || failed || !initialized) return;
      if (doc.hidden) return;
      running = true;
      lastFrame = 0;
      if (!rafId) rafId = win.requestAnimationFrame(frame);
    }

    function stop() {
      running = false;
      if (rafId) {
        try { win.cancelAnimationFrame(rafId); } catch (error) { /* 忽略 */ }
        rafId = 0;
      }
    }

    function onResize() {
      if (!renderer || !camera || destroyed) return;
      var w = viewport.clientWidth || 1;
      var h = viewport.clientHeight || 1;
      mobile = w <= 720;
      camera.aspect = w / h;
      camera.fov = h > w ? 56 : 52;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(w, h, false);
      if (bgMat) bgMat.uniforms.uAspect.value = w / h;
      if (particles) particles.material.uniforms.uPixelRatio.value = pixelRatio;
      syncLayout();
    }

    function pick(clientX, clientY) {
      if (!raycaster || !camera || !cardMeshes.length) return null;
      var r = viewport.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      ndc.x = ((clientX - r.left) / r.width) * 2 - 1;
      ndc.y = -((clientY - r.top) / r.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      var hits = raycaster.intersectObjects(cardMeshes, false);
      for (var i = 0; i < hits.length; i += 1) {
        var obj = hits[i].object;
        if (!obj || !obj.visible || !obj.material || obj.material.opacity < 0.15) continue;
        return obj.userData.card || null;
      }
      return null;
    }

    function projectPhotoRect(card) {
      if (!card || !camera || !tmpVec) return null;
      var uv = card.photoUv;
      if (!uv) return null;
      var vr = viewport.getBoundingClientRect();
      if (!vr.width || !vr.height) return null;
      camera.updateMatrixWorld();
      card.mesh.updateMatrixWorld();
      var minX = Infinity;
      var minY = Infinity;
      var maxX = -Infinity;
      var maxY = -Infinity;
      var us = [uv.u0, uv.u1];
      var vs = [uv.v0, uv.v1];
      for (var i = 0; i < 2; i += 1) {
        for (var j = 0; j < 2; j += 1) {
          /* 平面几何是 1×1，mesh.scale 已经是卡片宽高：UV 映射到单位平面再
             经 localToWorld 应用缩放 / 旋转 / 平移，避免把宽高乘两次 */
          tmpVec.set(us[i] - 0.5, vs[j] - 0.5, 0);
          card.mesh.localToWorld(tmpVec);
          tmpVec.project(camera);
          if (!isFiniteNumber(tmpVec.x) || !isFiniteNumber(tmpVec.y) || tmpVec.z > 1) return null;
          var sx = vr.left + (tmpVec.x * 0.5 + 0.5) * vr.width;
          var sy = vr.top + (-tmpVec.y * 0.5 + 0.5) * vr.height;
          if (sx < minX) minX = sx;
          if (sx > maxX) maxX = sx;
          if (sy < minY) minY = sy;
          if (sy > maxY) maxY = sy;
        }
      }
      var w = maxX - minX;
      var h = maxY - minY;
      if (!isFiniteNumber(w) || !isFiniteNumber(h) || w < 4 || h < 4) return null;
      return { left: minX, top: minY, width: w, height: h };
    }

    function activateCard(card) {
      if (!card || destroyed || failed || overlayOpen()) return;
      if (typeof opts.onOpenPhoto !== "function") return;
      try {
        opts.onOpenPhoto({
          index: card.photoIndex,
          mediaId: card.mediaId,
          title: card.title,
          thumbUrl: card.thumbUrl,
          rect: projectPhotoRect(card)
        });
      } catch (error) { /* 打开观片器失败不影响继续浏览 */ }
    }

    function setSwayFromEvent(e) {
      var r = viewport.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var nx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
      var ny = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
      if (e.pointerType === "touch") {
        pointerTargetX = nx * 1.15;
        pointerTargetY = 0;
      } else {
        pointerTargetX = nx;
        pointerTargetY = ny;
      }
    }

    function onPointerDown(e) {
      if (!initialized || destroyed || failed || overlayOpen()) return;
      if (isUiTarget(e.target)) return;
      if (e.pointerType === "touch" && touchId !== null) return;
      downId = e.pointerId;
      downX = e.clientX;
      downY = e.clientY;
      downMoved = false;
      pointerActive = true;
      if (e.pointerType === "touch") {
        touchId = e.pointerId;
        touching = true;
      }
      setSwayFromEvent(e);
    }

    function onPointerMove(e) {
      if (!initialized || destroyed || failed || overlayOpen()) return;
      if (e.pointerType === "mouse") {
        pointerActive = true;
        setSwayFromEvent(e);
        hovered = pick(e.clientX, e.clientY);
        viewport.style.cursor = hovered ? "pointer" : "";
        return;
      }
      if (e.pointerId === downId) {
        if (Math.hypot(e.clientX - downX, e.clientY - downY) > 10) downMoved = true;
      }
      if (e.pointerId === touchId) setSwayFromEvent(e);
    }

    function onPointerUp(e) {
      if (!initialized || destroyed) return;
      if (e.pointerId !== downId) return;
      var wasMoved = downMoved;
      downId = null;
      if (e.pointerType === "touch") {
        touchId = null;
        touching = false;
        pointerActive = false;
      }
      if (!wasMoved && !overlayOpen()) {
        var card = pick(e.clientX, e.clientY);
        if (card) activateCard(card);
      }
    }

    function onPointerCancel(e) {
      if (e.pointerId === downId) downId = null;
      if (e.pointerId === touchId) {
        touchId = null;
        touching = false;
        pointerActive = false;
      }
      if (e.pointerType === "mouse") pointerActive = false;
    }

    function onPointerLeave() {
      pointerActive = false;
      hovered = null;
      viewport.style.cursor = "";
    }

    function onVisibility() {
      if (doc.hidden) stop();
      else if (ioHit) start();
    }

    function onContextLost(ev) {
      if (ev && typeof ev.preventDefault === "function") ev.preventDefault();
      if (!destroyed && !failed) fail("context-lost");
    }

    function attachListeners() {
      var passive = { passive: true };
      listen(viewport, "pointerdown", onPointerDown, passive);
      listen(viewport, "pointermove", onPointerMove, passive);
      listen(viewport, "pointerup", onPointerUp, passive);
      listen(viewport, "pointercancel", onPointerCancel, passive);
      listen(viewport, "pointerleave", onPointerLeave, passive);
      listen(win, "pointerup", onPointerUp, passive);
      listen(win, "pointercancel", onPointerCancel, passive);
      listen(win, "resize", onResize);
      listen(win, "orientationchange", onResize);
      listen(doc, "visibilitychange", onVisibility);
      listen(canvas, "webglcontextlost", onContextLost, false);
      if (typeof win.ResizeObserver === "function") {
        try {
          resizeObserver = new win.ResizeObserver(function () { onResize(); });
          resizeObserver.observe(viewport);
        } catch (error) {
          resizeObserver = null;
        }
      }
    }

    function removeListeners() {
      for (var i = 0; i < bound.length; i += 1) {
        var b = bound[i];
        try { b[0].removeEventListener(b[1], b[2], b[3]); } catch (error) { /* 忽略 */ }
      }
      bound = [];
    }

    function disposeScene() {
      if (renderer && typeof renderer.dispose === "function") {
        try { renderer.dispose(); } catch (error) { /* 忽略 */ }
      }
      renderer = null;
      for (var i = 0; i < textures.length; i += 1) {
        try { textures[i].dispose(); } catch (error) { /* 忽略 */ }
      }
      textures = [];
      for (var j = 0; j < materials.length; j += 1) {
        try { materials[j].dispose(); } catch (error) { /* 忽略 */ }
      }
      materials = [];
      if (planeGeo && typeof planeGeo.dispose === "function") {
        try { planeGeo.dispose(); } catch (error) { /* 忽略 */ }
      }
      if (bgGeo && typeof bgGeo.dispose === "function") {
        try { bgGeo.dispose(); } catch (error) { /* 忽略 */ }
      }
      if (bgMat && typeof bgMat.dispose === "function") {
        try { bgMat.dispose(); } catch (error) { /* 忽略 */ }
      }
      if (particles) {
        if (particles.geometry && particles.geometry.dispose) {
          try { particles.geometry.dispose(); } catch (error) { /* 忽略 */ }
        }
        if (particles.material && particles.material.dispose) {
          try { particles.material.dispose(); } catch (error) { /* 忽略 */ }
        }
      }
      if (glowSprite && glowSprite.material && glowSprite.material.dispose) {
        try { glowSprite.material.dispose(); } catch (error) { /* 忽略 */ }
      }
      planeGeo = null;
      bgGeo = null;
      bgMat = null;
      bgScene = null;
      bgCamera = null;
      particles = null;
      glowSprite = null;
      glowTexture = null;
      scene = null;
      camera = null;
      cards = [];
      cardMeshes = [];
      if (viewport) {
        try { viewport.style.cursor = ""; } catch (error) { /* 忽略 */ }
      }
    }

    function cleanup() {
      stop();
      if (io) {
        try { io.disconnect(); } catch (error) { /* 忽略 */ }
        io = null;
      }
      if (resizeObserver) {
        try { resizeObserver.disconnect(); } catch (error) { /* 忽略 */ }
        resizeObserver = null;
      }
      removeListeners();
      disposeScene();
      initialized = false;
    }

    function fail(reason) {
      if (failed || destroyed) return;
      failed = true;
      cleanup();
      if (typeof opts.onFallback === "function") {
        try { opts.onFallback(reason); } catch (error) { /* 忽略 */ }
      }
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      cleanup();
    }

    function ensureInit() {
      if (initialized || destroyed || failed) return;
      try {
        createRenderer();
        mobile = (viewport.clientWidth || win.innerWidth || 1) <= 720;
        scene = new THREE.Scene();
        scene.fog = new THREE.Fog(0xFFEBDD, 8, 48);
        camera = new THREE.PerspectiveCamera(56, 1, 0.15, 140);
        curve = new THREE.CatmullRomCurve3(layout.path.map(function (p) {
          return new THREE.Vector3(p[0], p[1], p[2]);
        }));
        camPos = new THREE.Vector3();
        tangentVec = new THREE.Vector3();
        lookPos = new THREE.Vector3();
        tmpVec = new THREE.Vector3();
        raycaster = new THREE.Raycaster();
        ndc = new THREE.Vector2();
        planeGeo = new THREE.PlaneGeometry(1, 1);
        createBackground();
        var count = mobile ? 100 : 170;
        var spanFactor = Math.max(1, Math.min(2.4, (layout.length || 37) / 37));
        count = Math.round(count * spanFactor);
        if (win.navigator && win.navigator.hardwareConcurrency && win.navigator.hardwareConcurrency <= 4) {
          count = Math.round(count * 0.65);
        }
        buildParticles(count);
        if (layout.finaleZ !== null && layout.finaleZ !== undefined) {
          glowTexture = makeGlowTexture();
          if (glowTexture) {
            var glowMat = new THREE.SpriteMaterial({
              map: glowTexture,
              transparent: true,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
              fog: false,
              opacity: 0.82
            });
            materials.push(glowMat);
            glowSprite = new THREE.Sprite(glowMat);
            var finY = 1.25;
            for (var fi = 0; fi < layout.cards.length; fi += 1) {
              if (layout.cards[fi].role === "finale") { finY = layout.cards[fi].pos[1]; break; }
            }
            glowSprite.position.set(0, finY + 0.12, layout.finaleZ - 0.9);
            glowSprite.scale.set(8.5, 8.5, 1);
            glowSprite.visible = false;
            scene.add(glowSprite);
          }
        }
        onResize();
        attachListeners();
        initialized = true;
      } catch (error) {
        fail("init");
        return;
      }
      loadPhotos();
    }

    if (typeof win.IntersectionObserver === "function") {
      io = new win.IntersectionObserver(function (entries) {
        var hit = false;
        for (var i = 0; i < entries.length; i += 1) {
          if (entries[i] && entries[i].isIntersecting) hit = true;
        }
        ioHit = hit;
        if (hit) {
          ensureInit();
          if (initialized) start();
        } else {
          stop();
        }
      }, { rootMargin: "15% 0px" });
      try {
        io.observe(rootEl);
      } catch (error) {
        ioHit = true;
        ensureInit();
        start();
      }
    } else {
      ioHit = true;
      ensureInit();
      start();
    }

    return {
      destroy: destroy,
      getState: function () {
        return {
          initialized: initialized,
          revealed: revealed,
          running: running,
          failed: failed,
          destroyed: destroyed,
          cards: cards.length,
          progress: smoothP,
          fps: fps,
          dpr: pixelRatio,
          degraded: degraded
        };
      }
    };
  }

  return {
    supported: supported,
    create: create,
    computeProgress: computeProgress,
    MOODS: MOODS
  };
});
