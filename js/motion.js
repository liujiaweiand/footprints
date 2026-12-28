/* ═══════════════════════════════════════════════════════════════
   motion.js — GSAP + ScrollTrigger 动效助手（window.FootprintsMotion）
   约定：
   - 元素在 CSS 中默认完全可见；!ready()（prefers-reduced-motion 或
     GSAP / ScrollTrigger 缺失）时所有方法静默降级（直接 return，或直接
     写终值），绝不先把元素隐藏。
   - 只动画 transform / opacity（外加路径描画的 dashoffset 与 countUp 文本）。
   - 首页 Hero 由 heroIntro 独立编排，其余章节由声明式 data-reveal /
     data-reveal-group 的风格参数驱动。
   ═══════════════════════════════════════════════════════════════ */
(function (root) {
  "use strict";

  var pluginRegistered = false;
  var splitRegistered = false;
  var drawSvgRegistered = false;
  var flipRegistered = false;
  var customEaseRegistered = false;
  var dreamEasesCreated = false;
  var lenisInstance = null;
  var splitInstances = [];
  /* 自定义清理回调：pin 舞台的 matchMedia revert、速度倾斜的 timer / clearProps 等；
     killAll() 逐个执行后清空，后续模块可继续 push */
  var cleanups = [];
  /* 桌面精细指针：里程碑 pin 舞台与照片墙速度倾斜只在桌面端启用 */
  var FINE_DESKTOP_MQ = "(min-width: 900px) and (pointer: fine)";

  /* 滚动揭示风格：rise 为默认上浮；sticker 为贴纸斜落；
     slideLeft / slideRight 为侧向柔入；pop 为弹性盖章 */
  var REVEAL_VARIANTS = {
    rise: { y: 36, ease: "power3.out" },
    sticker: { y: -26, scale: 0.92, rotate: "alternate", ease: "back.out(1.35)" },
    slideLeft: { x: -32, ease: "power3.out" },
    slideRight: { x: 32, ease: "power3.out" },
    pop: { y: 18, scale: 0.86, ease: "back.out(1.45)" }
  };

  function gsapRef() { return root.gsap || null; }
  function scrollRef() { return root.ScrollTrigger || null; }

  function hasGsap() {
    var g = gsapRef();
    return !!(g && typeof g.to === "function" && scrollRef());
  }

  /* 注册一次插件（GSAP 与 ScrollTrigger 都在时） */
  function ensurePlugin() {
    if (pluginRegistered) return true;
    if (!hasGsap()) return false;
    try {
      gsapRef().registerPlugin(scrollRef());
      var ST = scrollRef();
      if (ST && typeof ST.config === "function") ST.config({ ignoreMobileResize: true });
      pluginRegistered = true;
    } catch (error) {
      pluginRegistered = false;
    }
    return pluginRegistered;
  }

  /* 可按名字取到的可选插件（CDN 失败 / 未加载时为 null） */
  function pluginRef(name) {
    return root[name] || null;
  }

  function tryRegister(g, plugin) {
    if (!plugin) return false;
    try {
      g.registerPlugin(plugin);
      return true;
    } catch (error) {
      return false;
    }
  }

  /* 注册 ScrollTrigger 后再尝试注册存在的可选插件（SplitText / DrawSVGPlugin /
     Flip / CustomEase）；任一插件缺失或注册失败只跳过对应能力，绝不抛错。
     幂等：重复调用不会重复注册，CustomEase 的两条曲线只创建一次。 */
  function ensurePlugins() {
    if (!ensurePlugin()) return false;
    var g = gsapRef();
    if (!splitRegistered) splitRegistered = tryRegister(g, pluginRef("SplitText"));
    if (!drawSvgRegistered) drawSvgRegistered = tryRegister(g, pluginRef("DrawSVGPlugin"));
    if (!flipRegistered) flipRegistered = tryRegister(g, pluginRef("Flip"));
    if (!customEaseRegistered) customEaseRegistered = tryRegister(g, pluginRef("CustomEase"));
    if (customEaseRegistered && !dreamEasesCreated) {
      var customEase = pluginRef("CustomEase");
      if (customEase && typeof customEase.create === "function") {
        try {
          customEase.create("dream-jelly", "M0,0 C0.34,1.56 0.64,1 1,1");
          customEase.create("dream-ink", "M0,0 C0.22,1 0.36,1 1,1");
          dreamEasesCreated = true;
        } catch (error) {
          dreamEasesCreated = false;
        }
      }
    }
    return true;
  }

  ensurePlugins();

  function reduced() {
    try {
      return !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (error) {
      return false;
    }
  }

  function ready() {
    if (reduced()) return false;
    return ensurePlugins();
  }

  /* 可选插件能力查询：插件存在且已注册、且 !reduced-motion 且 GSAP/ScrollTrigger 就绪 */
  function hasSplit() { return ready() && splitRegistered; }
  function hasDrawSvg() { return ready() && drawSvgRegistered; }
  function hasFlip() { return ready() && flipRegistered; }
  function hasCustomEase() { return ready() && customEaseRegistered && dreamEasesCreated; }

  /* 自定义缓动名称：CustomEase 已注册（dream-jelly / dream-ink 已创建）时
     返回 customName，否则回退 fallback；缺失时不告警、不抛错 */
  function easeName(customName, fallback) {
    return hasCustomEase() ? customName : fallback;
  }

  function toElements(targets) {
    if (!targets) return [];
    var list;
    if (targets.nodeType === 1) list = [targets];
    else if (typeof targets.length === "number") list = Array.prototype.slice.call(targets);
    else return [];
    return list.filter(function (el) { return !!(el && el.nodeType === 1); });
  }

  function matchesFineDesktop() {
    try {
      return !!(root.matchMedia && root.matchMedia(FINE_DESKTOP_MQ).matches);
    } catch (error) {
      return false;
    }
  }

  /* 桌面悬停精细指针（鼠标 / 触控笔）：3D tilt 与磁吸按钮只在这样的设备启用 */
  var TILT_MQ = "(hover: hover) and (pointer: fine)";
  var MAGNETIC_RANGE = 8;
  /* 当前已成功绑定 tilt 的元素数：归零时移除 body.has-tilt，样式回到旧版 */
  var tiltBoundCount = 0;

  function matchesTiltPointer() {
    try {
      return !!(root.matchMedia && root.matchMedia(TILT_MQ).matches);
    } catch (error) {
      return false;
    }
  }

  /* 纯触屏设备（手机 / 平板）：没有滚轮平滑需求，不启动 Lenis 的 rAF 循环 */
  function matchesTouchOnly() {
    try {
      return !!(root.matchMedia && root.matchMedia("(hover: none)").matches);
    } catch (error) {
      return false;
    }
  }

  function clampNumber(value, min, max) {
    if (!isFinite(value)) return 0;
    return Math.max(min, Math.min(max, value));
  }

  /* 结束全部 ScrollTrigger 与全局 tween（视图切换 / 重新渲染前调用）；
     随后执行并清空登记的自定义清理（matchMedia revert 负责卸下 pin-spacer /
     舞台类、清掉速度倾斜的 timer 与 inline 残留），再 revert 全部 SplitText
     实例（还原原始文本节点），元素可能已随重渲染移除，逐个 try/catch 保护。
     自定义清理不依赖 GSAP 可用（无 GSAP 时也要清 timer / inline 残留）。
     不停止 Dream 层与 Lenis。 */
  function killAll() {
    if (hasGsap()) {
      var g = gsapRef();
      var ST = scrollRef();
      if (ST && typeof ST.getAll === "function") {
        ST.getAll().slice().forEach(function (trigger) {
          try { trigger.kill(); } catch (error) { /* 忽略单个实例异常 */ }
        });
      }
      var timeline = g.globalTimeline;
      if (timeline && typeof timeline.getChildren === "function") {
        timeline.getChildren(true, true, true).slice().forEach(function (child) {
          /* dock 指示块是全局常驻 UI：switchView 在 killAll 之后启动 pill 滑动 tween，
             随后 render*View 内部还会再调一次 killAll，不能把这段滑动打断 */
          if (child && child === dockPillTween) return;
          try { child.kill(); } catch (error) { /* 忽略单个实例异常 */ }
        });
      }
    }
    var pendingCleanups = cleanups;
    cleanups = [];
    pendingCleanups.forEach(function (cleanup) {
      try {
        if (typeof cleanup === "function") cleanup();
      } catch (error) { /* 忽略单个清理异常 */ }
    });
    splitInstances.forEach(function (instance) {
      try {
        if (instance && typeof instance.revert === "function") instance.revert();
      } catch (error) { /* 元素可能已被重渲染移除 */ }
    });
    splitInstances = [];
    /* 观片器 FLIP 飞行残留：移除克隆、恢复 #lbImg 可见性、清空 lbFlight（不依赖 GSAP） */
    cancelLbFlight();
  }

  function refresh() {
    if (!ready()) return;
    var ST = scrollRef();
    if (ST && typeof ST.refresh === "function") ST.refresh();
  }

  /* 平滑滚动（Lenis）生命周期：boot() 内 bindEvents() 之后调用一次，幂等。
     reduced-motion / 纯触屏设备（hover: none）/ GSAP / ScrollTrigger / Lenis
     任一缺失时不创建实例，手机走原生滚动；killAll() 不销毁 Lenis。 */
  function initScroll() {
    if (lenisInstance) return;
    if (reduced() || matchesTouchOnly() || !hasGsap() || !root.Lenis) return;
    var g = gsapRef();
    var ST = scrollRef();
    if (!g || !g.ticker || typeof g.ticker.add !== "function") return;
    if (!ST || typeof ST.update !== "function") return;
    ensurePlugins();
    var lenis = null;
    try {
      lenis = new root.Lenis({
        autoRaf: false,
        lerp: 0.11,
        smoothWheel: true,
        syncTouch: false
      });
      lenis.on("scroll", ST.update);
      g.ticker.add(function (time) { lenis.raf(time * 1000); });
      g.ticker.lagSmoothing(0);
      lenisInstance = lenis;
    } catch (error) {
      lenisInstance = null;
      if (lenis && typeof lenis.destroy === "function") {
        try { lenis.destroy(); } catch (destroyError) { /* 忽略 */ }
      }
    }
  }

  /* 浮层开合锁定 / 恢复滚动：有 Lenis 时 stop()/start()，无则 no-op
     （无 Lenis 时仅靠现有 CSS .overlay-open 的 overflow: hidden） */
  function lockScroll(locked) {
    if (!lenisInstance) return;
    try {
      if (locked) lenisInstance.stop();
      else lenisInstance.start();
    } catch (error) { /* 忽略 */ }
  }

  /* 回到顶部：有 Lenis 时立即跳到 0，随后始终用原生 scrollTo(0, 0) 兜底
     （无 Lenis / 降级时等同原 window.scrollTo({ top: 0 })） */
  function scrollToTop() {
    if (lenisInstance) {
      try { lenisInstance.scrollTo(0, { immediate: true }); } catch (error) { /* 忽略 */ }
    }
    if (typeof root.scrollTo === "function") root.scrollTo(0, 0);
  }

  /* 对 el 创建 SplitText chars 实例（aria: "auto" 保持读屏可读）并记入
     splitInstances；SplitText 缺失 / 未就绪 / 创建失败时返回 null */
  function createSplit(el) {
    if (!el || el.nodeType !== 1 || !hasSplit()) return null;
    var instance = null;
    try {
      instance = new root.SplitText(el, { type: "chars", aria: "auto" });
    } catch (error) {
      instance = null;
    }
    if (!instance || !instance.chars || !instance.chars.length) return null;
    splitInstances.push(instance);
    return instance;
  }

  /* 计算 SVG 路径长度，准备描画 */
  function pathLength(pathEl) {
    if (!pathEl || typeof pathEl.getTotalLength !== "function") return 0;
    try {
      var length = pathEl.getTotalLength();
      return length && isFinite(length) ? length : 0;
    } catch (error) {
      return 0;
    }
  }

  /* 首页首屏「翻开绘本」编排入场：天空柔入 → 拍立得错落弹入 →
     标题浮起 + 手绘下划线即时描画 → 副文案 / 按钮 / 滚动提示依次浮现。
     只动画 opacity / transform / strokeDashoffset，且 !ready() 时完全跳过。 */
  function heroIntro(rootEl) {
    if (!ready() || !rootEl || rootEl.nodeType !== 1) return;
    var hero = rootEl.querySelector("#chapter-hero") || (rootEl.id === "chapter-hero" ? rootEl : null);
    if (!hero) return;

    var g = gsapRef();
    var tl = g.timeline({ defaults: { ease: "power3.out" } });

    /* 天空装饰：柔和淡入（闲置漂浮由 CSS 独立属性负责，不冲突） */
    var decor = hero.querySelectorAll(".hero-sun, .hero-cloud, .hero-plane, .hero-balloon, .hero-star");
    if (decor.length) {
      tl.from(decor, {
        opacity: 0,
        duration: 1.1,
        stagger: 0.035,
        ease: "sine.out",
        clearProps: "opacity"
      }, 0);
    }

    /* 拍立得：只写 opacity / scale / rotation，位移 y 留给 parallax */
    var slots = hero.querySelectorAll(".hero-pola-slot");
    if (slots.length) {
      tl.from(slots, {
        opacity: 0,
        scale: 0.86,
        rotation: function (i) { return i % 2 ? 7 : -7; },
        duration: 0.92,
        stagger: 0.09,
        ease: "back.out(1.45)",
        clearProps: "opacity"
      }, 0.06);
    }

    var lead = hero.querySelector(".hero-eyebrow");
    var name = hero.querySelector(".hero-name");
    var rest = toElements(hero.querySelectorAll("[data-hero-enter]")).filter(function (el) {
      return el !== lead && el !== name;
    });

    if (lead) {
      tl.from(lead, { opacity: 0, y: 14, duration: 0.6, clearProps: "opacity,transform" }, 0.12);
    }
    if (name) {
      /* 有 SplitText 时逐字弹入（父级 .hero-name 不做整块动画，避免双重控制）；
         缺失时保留现有整块 .hero-name tween */
      var nameText = name.querySelector(".hero-name-text");
      var nameSplit = createSplit(nameText);
      if (nameSplit) {
        tl.from(nameSplit.chars, {
          opacity: 0,
          y: 34,
          rotation: function (i) { return i % 2 ? 4 : -4; },
          scale: 0.82,
          transformOrigin: "50% 100%",
          duration: 0.88,
          stagger: 0.055,
          ease: easeName("dream-jelly", "back.out(1.56)"),
          clearProps: "opacity,transform"
        }, 0.24);
      } else {
        tl.from(name, {
          opacity: 0,
          y: 26,
          scale: 0.94,
          duration: 0.88,
          ease: "back.out(1.2)",
          clearProps: "opacity,transform"
        }, 0.24);
      }
    }
    if (rest.length) {
      tl.from(rest, {
        opacity: 0,
        y: 18,
        duration: 0.66,
        stagger: 0.1,
        clearProps: "opacity,transform"
      }, 0.46);
    }

    /* 手绘下划线：首屏即时从左向右描画（不做滚动 scrub，避免首屏不可见）。
       有 DrawSVG 时由 DrawSVG 接管 dash 属性，不再手动写 strokeDasharray；
       缺失时回退现有 dashoffset 逻辑 */
    var paths = toElements(hero.querySelectorAll("[data-hero-draw]"));
    if (hasDrawSvg()) {
      paths.forEach(function (pathEl, index) {
        g.set(pathEl, { drawSVG: "0%" });
        tl.to(pathEl, {
          drawSVG: "100%",
          duration: 0.9 - index * 0.15,
          ease: "power2.inOut"
        }, 0.66 + index * 0.12);
      });
    } else {
      paths.forEach(function (pathEl, index) {
        var length = pathLength(pathEl);
        if (!length) return;
        g.set(pathEl, { strokeDasharray: length, strokeDashoffset: length });
        tl.to(pathEl, {
          strokeDashoffset: 0,
          duration: 0.9 - index * 0.15,
          ease: "power2.inOut"
        }, 0.66 + index * 0.12);
      });
    }
  }

  /* 滚动进入视口时：按风格位移 / 旋转 / 缩放到 CSS 终态；每组一个 once 触发器 */
  function reveal(targets, options) {
    if (!ready()) return;
    var els = toElements(targets);
    if (!els.length) return;
    var opts = options || {};
    var variant = REVEAL_VARIANTS[opts.style] || REVEAL_VARIANTS.rise;
    var y = opts.y != null ? Number(opts.y) : (variant.y || 0);
    var x = opts.x != null ? Number(opts.x) : (variant.x || 0);
    var scale = opts.scale != null ? Number(opts.scale) : (variant.scale != null ? variant.scale : 1);
    var rotate = opts.rotate != null ? Number(opts.rotate) : 0;
    var alternateRotate = variant.rotate === "alternate";
    var stagger = opts.stagger != null ? Number(opts.stagger) : 0.08;
    var duration = opts.duration != null ? Number(opts.duration) : 0.72;
    var start = opts.start != null ? opts.start : "top 85%";

    var fromVars = {
      opacity: 0,
      x: isFinite(x) ? x : 0,
      y: isFinite(y) ? y : 0,
      scale: isFinite(scale) ? scale : 1,
      rotate: alternateRotate
        ? function (i) { return (i % 2 ? 1 : -1) * 5; }
        : (isFinite(rotate) ? rotate : 0),
      duration: isFinite(duration) && duration > 0 ? duration : 0.72,
      ease: variant.ease || "power3.out",
      stagger: isFinite(stagger) ? stagger : 0.08,
      clearProps: "opacity,transform",
      scrollTrigger: {
        trigger: els[0],
        start: start,
        once: true
      }
    };
    gsapRef().from(els, fromVars);
  }

  /* 标题逐字浮现：SplitText chars 上浮 + 滚动 once 触发；!ready() / 无 SplitText
     时直接 return（文字保持可见） */
  function splitReveal(el) {
    if (!ready() || !hasSplit()) return;
    if (!el || el.nodeType !== 1) return;
    var instance = createSplit(el);
    if (!instance) return;
    gsapRef().from(instance.chars, {
      opacity: 0,
      y: 26,
      duration: 0.6,
      stagger: 0.03,
      ease: easeName("dream-ink", "power3.out"),
      clearProps: "opacity,transform",
      scrollTrigger: {
        trigger: el,
        start: "top 82%",
        once: true
      }
    });
  }

  /* 滚动视差：从 -distance/2 线性移动到 +distance/2（带 0.6s 惯性平滑） */
  function parallax(el, options) {
    if (!ready() || !el || el.nodeType !== 1) return;
    var opts = options || {};
    var distance = opts.distance != null ? Number(opts.distance) : 60;
    if (!isFinite(distance)) distance = 60;
    var trigger = opts.trigger || (el.closest ? el.closest("[data-parallax-scope]") : null) || el.parentElement || el;
    gsapRef().fromTo(el, { y: -distance / 2 }, {
      y: distance / 2,
      ease: "none",
      scrollTrigger: {
        trigger: trigger,
        scrub: 0.6,
        start: "top bottom",
        end: "bottom top"
      }
    });
  }

  /* 无限 yoyo 上下漂浮 */
  function float(el, options) {
    if (!ready() || !el || el.nodeType !== 1) return;
    var opts = options || {};
    var y = opts.y != null ? Number(opts.y) : 8;
    var duration = opts.duration != null ? Number(opts.duration) : 3.4;
    var delay = opts.delay != null ? Number(opts.delay) : 0;
    gsapRef().to(el, {
      y: isFinite(y) ? y : 8,
      duration: isFinite(duration) && duration > 0 ? duration : 3.4,
      delay: isFinite(delay) ? delay : 0,
      ease: "sine.inOut",
      repeat: -1,
      yoyo: true
    });
  }

  /* 进入视口时从 0 数到 target；数完轻轻回弹一下，像盖上一枚贴纸章 */
  function countUp(el, target, options) {
    if (!el || el.nodeType !== 1) return;
    var end = Number(target);
    if (!isFinite(end)) end = 0;
    if (!ready()) {
      el.textContent = String(end);
      return;
    }
    var opts = options || {};
    var duration = opts.duration != null ? Number(opts.duration) : 1.4;
    if (!isFinite(duration) || duration <= 0) duration = 1.4;
    el.textContent = "0";
    var counter = { innerText: 0 };
    var g = gsapRef();
    g.to(counter, {
      innerText: end,
      duration: duration,
      ease: "power2.out",
      snap: { innerText: 1 },
      scrollTrigger: {
        trigger: el,
        start: "top 85%",
        once: true
      },
      onUpdate: function () {
        el.textContent = String(counter.innerText);
      },
      onComplete: function () {
        el.textContent = String(end);
        if (end > 0) {
          g.fromTo(el,
            { scale: 1.14 },
            { scale: 1, duration: 0.55, ease: "elastic.out(1, 0.55)", clearProps: "transform" }
          );
        }
      }
    });
  }

  /* 滚动 scrub 描画 svg path；有 DrawSVG 时由 drawSVG 0% → 100% 接管，
     缺失时回退现有 dashoffset 实现；!ready() 不处理（整条可见） */
  function drawPath(pathEl, options) {
    if (!ready() || !pathEl || pathEl.nodeType !== 1) return;
    var opts = options || {};
    var trigger = opts.trigger || pathEl.parentElement || pathEl;
    var g = gsapRef();
    if (hasDrawSvg()) {
      g.fromTo(pathEl, { drawSVG: "0%" }, {
        drawSVG: "100%",
        ease: "none",
        scrollTrigger: {
          trigger: trigger,
          start: "top 85%",
          end: "bottom 55%",
          scrub: 0.6
        }
      });
      return;
    }
    var length = pathLength(pathEl);
    if (!length) return;
    g.set(pathEl, { strokeDasharray: length, strokeDashoffset: length });
    g.to(pathEl, {
      strokeDashoffset: 0,
      ease: "none",
      scrollTrigger: {
        trigger: trigger,
        scrub: 0.6,
        start: "top 85%",
        end: "bottom 55%"
      }
    });
  }

  /* 在 host 中心生成 count 个星形小点向外爆开淡出后移除 */
  function sparkleBurst(hostEl, options) {
    if (!ready() || !hostEl || hostEl.nodeType !== 1) return;
    var opts = options || {};
    var count = opts.count != null ? Math.floor(Number(opts.count)) : 10;
    if (!isFinite(count) || count < 1) return;
    var doc = hostEl.ownerDocument || root.document;
    if (!doc) return;
    var NS = "http://www.w3.org/2000/svg";
    var colors = ["#FFD97A", "#FF9DBE", "#9AD8FF", "#A9EFD6", "#C3B9FF"];
    var g = gsapRef();

    for (var i = 0; i < count; i += 1) {
      var angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.6;
      var dist = 34 + Math.random() * 30;
      var size = 10 + Math.random() * 10;
      var spark = doc.createElementNS(NS, "svg");
      spark.setAttribute("viewBox", "0 0 24 24");
      spark.setAttribute("class", "sparkle-burst");
      spark.setAttribute("aria-hidden", "true");
      spark.style.position = "absolute";
      spark.style.left = "50%";
      spark.style.top = "50%";
      spark.style.width = size + "px";
      spark.style.height = size + "px";
      spark.style.marginLeft = (-size / 2) + "px";
      spark.style.marginTop = (-size / 2) + "px";
      spark.style.color = colors[i % colors.length];
      spark.style.pointerEvents = "none";
      spark.style.zIndex = "2";
      var use = doc.createElementNS(NS, "use");
      use.setAttribute("href", "#spark");
      spark.appendChild(use);
      hostEl.appendChild(spark);

      var removeSpark = (function (node) {
        return function () {
          if (node.parentNode) node.parentNode.removeChild(node);
        };
      })(spark);

      g.fromTo(spark, {
        x: 0,
        y: 0,
        scale: 0.3,
        opacity: 1,
        rotate: 0
      }, {
        x: Math.cos(angle) * dist,
        y: Math.sin(angle) * dist,
        scale: 1.15,
        opacity: 0,
        rotate: (Math.random() - 0.5) * 180,
        duration: 0.75 + Math.random() * 0.35,
        ease: "power2.out",
        onComplete: removeSpark,
        /* killAll() 打断 tween 时同样清理节点，避免星点残留在 FAB 上 */
        onInterrupt: removeSpark
      });
    }
  }

  /* 视图切换入场：子元素淡入上移 16px，stagger 0.05，power3.out；整组再以
     轻微 rotateY(-2.5deg) → 0 带来纸面纵深（0.6s power3.out）。
     注意：rotateY 作用在视图根元素自身，根元素的 perspective 只对其子元素
     生效，所以这里用 transformPerspective: 1200 让根元素自己也有透视。
     CSS 侧的 .view perspective 只加在非首页视图（见 css/motion.css），
     首页保持 none，且 JS 也不给 #view-home 加根元素 rotateY（见下方守卫），
     避免根元素成为 fixed 子元素的包含块而破坏里程碑 pin 舞台。
     快速连续进入同一视图时先杀掉上一段根元素 tween 并清掉残留 transform。 */
  function viewEnter(rootEl) {
    if (!ready() || !rootEl || rootEl.nodeType !== 1) return;
    var kids = [];
    for (var i = 0; i < rootEl.children.length; i += 1) kids.push(rootEl.children[i]);
    if (!kids.length) return;
    var g = gsapRef();
    /* 清掉上次被打断的入场残留，确保终态是 CSS 自然状态 */
    if (typeof g.killTweensOf === "function") g.killTweensOf(kids);
    g.set(kids, { clearProps: "opacity,transform" });
    g.from(kids, {
      opacity: 0,
      y: 16,
      duration: 0.5,
      stagger: 0.05,
      ease: "power3.out",
      clearProps: "opacity,transform"
    });
    if (typeof g.fromTo === "function" && rootEl.id !== "view-home") {
      /* #view-home 绝不参与根元素 transform / perspective：里程碑 pin 舞台
         （#chapter-milestones.is-pinned-stage 的 position:fixed）在里面，根元素
         上一旦有 transform 或 perspective 就会成为 fixed 后代的包含块，舞台会
         随文档滚走（而 viewEnter 在启动加载态就会对 #view-home 调用一次，
         随后的 renderHomeView → killAll 会中途打断它）。首页的入场质感由
         heroIntro / 章节 reveal 承担；其余视图根元素在 killAll 打断时由
         onInterrupt 立刻清掉 inline transform，避免隐藏视图残留矩阵。 */
      if (typeof g.killTweensOf === "function") g.killTweensOf(rootEl);
      if (typeof g.set === "function") g.set(rootEl, { clearProps: "transform" });
      g.fromTo(rootEl, { rotateY: -2.5, transformPerspective: 1200 }, {
        rotateY: 0,
        duration: 0.6,
        ease: "power3.out",
        clearProps: "transform",
        onInterrupt: function () {
          try {
            if (typeof g.set === "function") g.set(rootEl, { clearProps: "transform" });
          } catch (error) { /* 忽略 */ }
        }
      });
    }
  }

  /* 首页整页滚动进度 → Dream 天空时段，由 killAll() 的 cleanups 统一回收。
     进度按设计 §6.1 的 scrollProgress(scrollTop, scrollHeight, viewportHeight) 从真实
     文档几何计算，并直接监听 window scroll / resize / ScrollTrigger refresh（而不是
    用 trigger:#view-home 的 ScrollTrigger）：桌面端 #chapter-milestones 的 pin 展开后
     文档会多出 pin 距离，而 ScrollTrigger.refresh() 测量时会临时撤下 pin-spacer，
     含 pin 后代的触发器 end 会停在 pin 之前（self.progress 提前到 1，滚动越过该点后
     也不再回调 onUpdate）；refresh / resize 时用下一帧再同步，等 pin 恢复后取准确高度。 */
  function bindDreamScroll(rootEl) {
    if (!ready() || !rootEl || rootEl.nodeType !== 1 || rootEl.id !== "view-home") return;
    var dream = root.FootprintsDream;
    if (!dream || typeof dream.setProgress !== "function") return;
    var doc = root.document;
    var docEl = doc && doc.documentElement;
    if (!doc || !docEl) return;
    var ST = scrollRef();
    var bound = true;
    var rafId = 0;

    function sync() {
      if (!bound) return;
      var p = 0;
      if (typeof dream.scrollProgress === "function") {
        var y = typeof root.scrollY === "number" ? root.scrollY : (root.pageYOffset || 0);
        var sh = docEl.scrollHeight;
        var vh = root.innerHeight || 0;
        if (sh > 0 && vh > 0) p = dream.scrollProgress(y, sh, vh);
      }
      dream.setProgress(p);
    }
    function schedule() {
      if (!bound || rafId) return;
      if (typeof root.requestAnimationFrame !== "function") { sync(); return; }
      rafId = root.requestAnimationFrame(function () {
        rafId = 0;
        sync();
      });
    }

    doc.addEventListener("scroll", sync, false);
    root.addEventListener("resize", schedule, false);
    if (ST && typeof ST.addEventListener === "function") ST.addEventListener("refresh", schedule);
    cleanups.push(function () {
      bound = false;
      if (rafId && typeof root.cancelAnimationFrame === "function") {
        try { root.cancelAnimationFrame(rafId); } catch (error) { /* 忽略 */ }
      }
      rafId = 0;
      doc.removeEventListener("scroll", sync, false);
      root.removeEventListener("resize", schedule, false);
      if (ST && typeof ST.removeEventListener === "function") ST.removeEventListener("refresh", schedule);
    });
    dream.setProgress(0);
  }

  /* ── 里程碑 pin 舞台：桌面 fine pointer 且 ≥2 张卡片时，把「成长的脚印」
     章节钉住约一屏多，随滚动平移小路容器并描画小路、卡片依次归位、末尾
     节点最后出现。返回 true 表示当前环境已由 pin 接管（调用方跳过章节内
     的通用 reveal / 描画）；任何守卫不满足时返回 false，元素保持默认可见，
     通用 reveal 照常接管。初始隐藏态只在 setup() 内由时间线建立，绝不在
     !ready() / 不匹配屏幕时预先隐藏。 ── */
  function milestonesStory(rootEl) {
    if (!rootEl || !ready() || !hasDrawSvg()) return false;
    var g = gsapRef();
    if (!g || typeof g.matchMedia !== "function" || typeof g.timeline !== "function") return false;
    if (root.matchMedia && !matchesFineDesktop()) return false;
    var section = rootEl.querySelector("#chapter-milestones") || (rootEl.id === "chapter-milestones" ? rootEl : null);
    if (!section) return false;
    var cards = section.querySelectorAll(".mile-card");
    if (!cards || cards.length < 2) return false;
    var wrap = section.querySelector(".mile-path-wrap");
    var head = section.querySelector(".section-head");
    var path = section.querySelector(".mile-path-line");
    var next = section.querySelector(".mile-next");
    var mm = g.matchMedia();
    var active = false;

    /* 底部固定 dock（约 62px 高 + 14px 底距）会盖住舞台末尾的「下一次第一次」
       节点与按钮；量出它占用的高度 + 14px 呼吸位，让平移终点停在 dock 上方 */
    function dockClearance() {
      var doc = root.document;
      var dock = doc && typeof doc.querySelector === "function" ? doc.querySelector(".dock") : null;
      if (!dock || typeof dock.getBoundingClientRect !== "function") return 0;
      var rect = dock.getBoundingClientRect();
      if (!rect || !rect.height) return 0;
      var cs = typeof root.getComputedStyle === "function" ? root.getComputedStyle(dock) : null;
      var bottom = cs ? parseFloat(cs.bottom) || 0 : 0;
      return Math.ceil(rect.height + bottom + 14);
    }

    /* 小路容器顶边到章节（= pin 后视口）顶边的偏移：章节上内边距 + 标题上外边距 +
       标题高度 + 标题下外边距。全部读自当前计算样式——css/motion.css 中
       .is-pinned-stage 的 padding-top / 标题 margin 与未 pin 时的 .home-section /
       .section-head 是完全相同的响应式 clamp 值，所以 pin 内外求值结果一致
       （measureShift() 与状态无关）。平移终点：wrap 底边恰好落在
       「视口底 - dockClearance()」处，不遮挡底部固定 dock。 */
    function stageTopOffset() {
      var cs = root.getComputedStyle;
      var secStyle = typeof cs === "function" ? cs.call(root, section) : null;
      var headStyle = typeof cs === "function" ? cs.call(root, head) : null;
      var paddingTop = secStyle ? parseFloat(secStyle.paddingTop) || 0 : 0;
      var marginTop = headStyle ? parseFloat(headStyle.marginTop) || 0 : 0;
      var marginBottom = headStyle ? parseFloat(headStyle.marginBottom) || 0 : 0;
      return paddingTop + marginTop + head.offsetHeight + marginBottom;
    }
    function measureShift() {
      if (!wrap || !head) return 0;
      var vh = root.innerHeight || 0;
      return Math.max(0, stageTopOffset() + wrap.offsetHeight - (vh - dockClearance()));
    }

    function setup() {
      /* 文档流里把章节压到约一屏高（CSS .has-mile-stage）：pin 释放后下一章
         紧接滚入，不留下「平移轨道全高」的空白；pin 前卡片本就在时间线起点
         （不可见），超出部分由 overflow: clip 裁掉。
         整段 setup 异常安全：任一步骤抛错都回滚已建时间线、摘掉 has-mile-stage、
         active 保持 false 并正常返回（不把异常抛给 wireMotion，后续 wallSkew /
         reveal 照常执行；mm.revert 由 mm.add 之后注册的 cleanup 负责）。 */
      var tl = null;
      try {
        if (section.classList) section.classList.add("has-mile-stage");
        tl = g.timeline({
          scrollTrigger: {
            trigger: section,
            pin: true,
            start: "top top",
            end: function () { return "+=" + Math.max(root.innerHeight * 1.2, measureShift() * 1.1); },
            invalidateOnRefresh: true,
            scrub: 0.8,
            anticipatePin: 1,
            toggleClass: "is-pinned-stage"
          }
        });
        if (wrap) {
          tl.fromTo(wrap, { y: 0 }, {
            y: function () { return -measureShift(); },
            ease: "none",
            duration: 0.7
          }, 0.25);
        }
        if (path) {
          tl.fromTo(path, { drawSVG: "0%" }, {
            drawSVG: "100%",
            ease: "none",
            duration: 0.9
          }, 0);
        }
        tl.from(cards, {
          opacity: 0,
          y: 44,
          rotation: function (i) { return i % 2 ? 5 : -5; },
          stagger: 0.12,
          duration: 0.45,
          ease: "back.out(1.45)"
        }, 0.08);
        if (next) {
          tl.fromTo(next, { opacity: 0, y: 26, scale: 0.9 }, {
            opacity: 1,
            y: 0,
            scale: 1,
            duration: 0.25,
            ease: "back.out(1.45)"
          }, 0.75);
        }
      } catch (error) {
        try { if (tl && typeof tl.kill === "function") tl.kill(); } catch (killError) { /* 忽略 */ }
        try {
          if (section.classList) section.classList.remove("has-mile-stage");
        } catch (removeError) { /* 元素可能已被重渲染移除 */ }
        active = false;
        return teardown;
      }
      active = true;
      return teardown;
    }

    function teardown() {
      try {
        if (section.classList) section.classList.remove("has-mile-stage");
      } catch (error) { /* 元素可能已被重渲染移除 */ }
    }

    /* 匹配桌面屏时 mm.add 会同步执行 setup（active 立即变 true）；
       revert 卸下 pin / 舞台类 / has-mile-stage（媒体查询失效时 GSAP 也会调用 teardown） */
    mm.add(FINE_DESKTOP_MQ, setup);
    cleanups.push(function () {
      try { mm.revert(); } catch (error) { /* 忽略 */ }
      teardown();
    });
    return active;
  }

  /* 照片墙速度微倾斜：桌面 fine pointer 下，把照片墙滚动速度映射为
     .wall-col .pola 的 skewY(±2.5deg) 与 scaleY(1 ± 0.02)，停止 90ms 后
     弹性回正。移动端 / reduced-motion / 无 .wall-grid 或无照片时完全不生效。 */
  function wallSkew(rootEl) {
    if (!ready() || !rootEl) return;
    var g = gsapRef();
    var ST = scrollRef();
    if (!g || typeof g.matchMedia !== "function" || typeof g.to !== "function") return;
    if (!ST || typeof ST.create !== "function") return;
    if (root.matchMedia && !matchesFineDesktop()) return;
    var wallGrid = rootEl.querySelector(".wall-grid");
    if (!wallGrid) return;
    /* WebGL 长廊接管时的隐藏降级网格不挂速度倾斜（避免零尺寸触发器） */
    if (typeof wallGrid.closest === "function" && wallGrid.closest("[data-wall3d]")) return;
    var els = rootEl.querySelectorAll(".wall-col .pola");
    if (!els || !els.length) return;

    var mm = g.matchMedia();
    var timer = null;

    function settle() {
      timer = null;
      try {
        g.to(els, { skewY: 0, scaleY: 1, duration: 0.6, ease: "power3.out", overwrite: true });
      } catch (error) { /* 忽略 */ }
    }

    mm.add(FINE_DESKTOP_MQ, function () {
      var st = ST.create({
        trigger: wallGrid,
        start: "top bottom",
        end: "bottom top",
        onUpdate: function (self) {
          var v = Math.max(-1, Math.min(1, self.getVelocity() / 2500));
          g.to(els, {
            skewY: v * 2.5,
            scaleY: 1 + Math.abs(v) * 0.02,
            duration: 0.15,
            ease: "power2.out",
            overwrite: true
          });
          if (timer) clearTimeout(timer);
          timer = setTimeout(settle, 90);
        }
      });
      return function () {
        if (timer) { clearTimeout(timer); timer = null; }
        try { st.kill(); } catch (error) { /* 忽略 */ }
      };
    });

    cleanups.push(function () {
      if (timer) { clearTimeout(timer); timer = null; }
      try { mm.revert(); } catch (error) { /* 忽略 */ }
      try {
        if (typeof g.set === "function") g.set(els, { clearProps: "transform" });
      } catch (error) { /* 忽略 */ }
    });
  }

  /* ── 照片墙相框内视差：卡片穿过视口时，.pola-photo 内的照片从
     scale 1.12 / yPercent -4 回落到居中 scale 1.04 / yPercent 0，离开时再
     缓慢放大漂移（yPercent 4 / scale 1.12）。.pola-photo 的 overflow: hidden
     负责裁切，缩放余量始终覆盖位移，不露白边。
     只作用于 .wall-grid / .gallery-wall 内的照片；!ready()、无图片或缺少
     触发卡片时静默跳过；单张异常不影响其余。ScrollTrigger 由 killAll 统一回收。 ── */
  function wallDrift(rootEl) {
    if (!ready() || !rootEl || typeof rootEl.querySelectorAll !== "function") return;
    var g = gsapRef();
    if (!g || typeof g.timeline !== "function") return;
    var imgs = rootEl.querySelectorAll(".wall-grid .pola-photo img, .gallery-wall .pola-photo img");
    if (!imgs || !imgs.length) return;
    Array.prototype.forEach.call(imgs, function (img) {
      if (!img || img.nodeType !== 1 || typeof img.closest !== "function") return;
      var card = img.closest(".pola-btn");
      if (!card) return;
      if (typeof card.closest === "function" && card.closest("[data-wall3d]")) return;
      try {
        var tl = g.timeline({
          scrollTrigger: {
            trigger: card,
            start: "top bottom",
            end: "bottom top",
            scrub: 0.5
          }
        });
        tl.fromTo(img, { yPercent: -4, scale: 1.12 }, { yPercent: 0, scale: 1.04, ease: "none", duration: 0.5 });
        tl.to(img, { yPercent: 4, scale: 1.12, ease: "none", duration: 0.5 });
      } catch (error) { /* 单张失败不影响其它照片 */ }
    });
  }

  /* ── 拍立得 3D 倾斜（仅 hover:hover + pointer:fine 且 !reduced()）：
     在 .pola-btn 上由 GSAP 驱动 rotationX / rotationY（指针相对中心归一化到
     [-1,1]，最大 ±9°）、抬起 y:-8 / scale:1.05 / rotation:-var(--tilt)，
     并把指针位置写成 --glare-x / --glare-y 供 .pola::after 的径向光泽跟随。
     首次成功绑定给 body 加 has-tilt，由 css/motion.css 让 .pola-btn:hover 的
     CSS 抬起让位给 GSAP（键盘 :focus-visible 轮廓与抬起仍保留）。
     reveal（clearProps: "opacity,transform"）进行中忽略移动；离场归零后再
     清掉 inline transform，把终态交还 CSS。dataset.tiltBound 防重复绑定，
     cleanup 归 killAll / 视图重渲染。 ── */
  function tilt(el) {
    if (!el || el.nodeType !== 1 || !ready()) return;
    var g = gsapRef();
    if (!g || typeof g.quickTo !== "function" || typeof g.set !== "function" || typeof g.to !== "function") return;
    if (!matchesTiltPointer()) return;
    if (!el.dataset) {
      try { el.dataset = {}; } catch (error) { return; }
    }
    if (el.dataset.tiltBound === "1") return;
    el.dataset.tiltBound = "1";
    var doc = root.document || null;
    if (doc && doc.body && doc.body.classList) doc.body.classList.add("has-tilt");
    tiltBoundCount += 1;

    var baseRotation = 0;
    try {
      baseRotation = parseFloat(el.style && typeof el.style.getPropertyValue === "function"
        ? el.style.getPropertyValue("--tilt")
        : "") || 0;
    } catch (error) { baseRotation = 0; }
    var engaged = false;
    var settling = false;
    var qRotX = null;
    var qRotY = null;
    var qLiftY = null;
    var qScaleX = null;
    var qScaleY = null;
    var qRot = null;

    function onSettled() {
      if (engaged) return;
      settling = false;
      try { g.set(el, { clearProps: "transform" }); } catch (error) { /* 忽略 */ }
    }

    /* reveal 是否正在接管该元素：gsap.isTweening() 只看“已激活”的 tween，刚由
       reveal()/gsap.from 创建、还没被 ticker 首次渲染的那一帧它返回 false；
       空闲态（未 engaged / 未 settling）下元素上不应存在任何自己的 tween，
       getTweensOf(el) 非空即说明有外部 tween（reveal / 墙速倾斜等）在跑。 */
    function isRevealBusy() {
      if (typeof g.isTweening === "function" && g.isTweening(el)) return true;
      if (typeof g.getTweensOf === "function") {
        try { return g.getTweensOf(el).length > 0; } catch (error) { return false; }
      }
      return false;
    }

    function ensureQuick() {
      if (qRotX) return;
      qRotX = g.quickTo(el, "rotationX", { duration: 0.45, ease: "power2.out" });
      qRotY = g.quickTo(el, "rotationY", { duration: 0.45, ease: "power2.out" });
      qLiftY = g.quickTo(el, "y", { duration: 0.45, ease: "power2.out" });
      /* GSAP 3.13 的 quickTo 不支持 "scale" 别名（resetTo 找不到对应的 propTween，
         目标值会被静默忽略），所以拆成 scaleX / scaleY 两个 quickTo 一起驱动，
         效果等同 scale: 1.05。rotation 放在最后创建 / 最后调用：它与其余 4 条
         tween 同 duration / ease / 起始时刻，但渲染顺序最后，它的 onComplete
         触发时其余属性已到终值，此时 clearProps 才是真正的“全部归位”。 */
      qScaleX = g.quickTo(el, "scaleX", { duration: 0.45, ease: "power2.out" });
      qScaleY = g.quickTo(el, "scaleY", { duration: 0.45, ease: "power2.out" });
      qRot = g.quickTo(el, "rotation", { duration: 0.45, ease: "power2.out" });
      /* 归零动画完成时清掉 inline transform，让 :focus-visible 的 CSS 抬起
         与 idle 状态（无内联 transform）完整生效 */
      var settleTween = qRot && qRot.tween;
      if (settleTween && typeof settleTween.eventCallback === "function") {
        settleTween.eventCallback("onComplete", onSettled);
      }
    }

    function onMove(event) {
      if (!event) return;
      /* 未进入交互时若该元素正在 tween（reveal 的 clearProps:"opacity,transform"
         还没结束），忽略本次移动；已进入 / 离场归零阶段则放行（那是自己的 tween） */
      if (!engaged && !settling && isRevealBusy()) return;
      var rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
      if (!rect || !rect.width || !rect.height) return;
      var nx = clampNumber((((event.clientX - rect.left) / rect.width) * 2) - 1, -1, 1);
      var ny = clampNumber((((event.clientY - rect.top) / rect.height) * 2) - 1, -1, 1);
      if (!engaged) {
        engaged = true;
        settling = false;
        /* reveal 的 clearProps:"transform" 会一并清掉 transformPerspective，
           所以每次进入交互都重新写入透视，保证悬停旋转始终有 3D 纵深 */
        g.set(el, { transformPerspective: 900 });
        if (el.classList) el.classList.add("is-tilting");
      }
      ensureQuick();
      qRotX(ny * -9);
      qRotY(nx * 9);
      qLiftY(-8);
      qScaleX(1.05);
      qScaleY(1.05);
      qRot(-baseRotation);
      if (el.style && typeof el.style.setProperty === "function") {
        el.style.setProperty("--glare-x", ((nx + 1) * 50).toFixed(1) + "%");
        el.style.setProperty("--glare-y", ((ny + 1) * 50).toFixed(1) + "%");
      }
    }

    function onLeave() {
      /* 只有已进入倾斜的元素才需要归位；未进入时（含 reveal 进行中）绝不写 transform */
      if (!engaged) return;
      engaged = false;
      settling = true;
      if (el.classList) el.classList.remove("is-tilting");
      ensureQuick();
      qRotX(0);
      qRotY(0);
      qLiftY(0);
      qScaleX(1);
      qScaleY(1);
      qRot(0);
    }

    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("blur", onLeave);

    cleanups.push(function () {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("blur", onLeave);
      if (el.dataset && el.dataset.tiltBound === "1") el.dataset.tiltBound = "";
      if (el.classList) el.classList.remove("is-tilting");
      tiltBoundCount = Math.max(0, tiltBoundCount - 1);
      if (tiltBoundCount === 0 && doc && doc.body && doc.body.classList) doc.body.classList.remove("has-tilt");
      try {
        if (typeof g.set === "function") g.set(el, { clearProps: "transform" });
      } catch (error) { /* 忽略 */ }
      try {
        if (el.style && typeof el.style.removeProperty === "function" && el.style.transform) {
          el.style.removeProperty("transform");
        }
      } catch (error) { /* 忽略 */ }
    });
  }

  /* ── 磁吸主按钮（同样仅 hover:hover + pointer:fine 且 !reduced()）：
     pointermove 按指针相对按钮中心的偏移（dx, dy），quickTo 把 x / y 拉向
     指针：x = clamp(dx * 0.25, ±8)、y = clamp(dy * 0.3, ±8)，duration 0.3；
     pointerleave / blur 用 elastic.out(1, 0.45) 弹回原点（0.55s），完成后
     清掉 inline x/y 把 hover / active 的 CSS 位移交还。只写 transform，
     不改布局；键盘 / 触屏零影响。dataset.magneticBound 防重复绑定。 ── */
  function magnetic(el) {
    if (!el || el.nodeType !== 1 || !ready()) return;
    var g = gsapRef();
    if (!g || typeof g.quickTo !== "function" || typeof g.to !== "function") return;
    if (!matchesTiltPointer()) return;
    if (!el.dataset) {
      try { el.dataset = {}; } catch (error) { return; }
    }
    if (el.dataset.magneticBound === "1") return;
    el.dataset.magneticBound = "1";

    var qX = null;
    var qY = null;
    var engaged = false;
    var settling = false;

    function bindQuick() {
      /* 离场弹性 tween 的 overwrite:true 会杀掉旧的 quickTo 内部 tween，
         所以每次重新进入都重建，保证下一次移动仍然顺滑 */
      qX = g.quickTo(el, "x", { duration: 0.3, ease: "power2.out" });
      qY = g.quickTo(el, "y", { duration: 0.3, ease: "power2.out" });
    }

    function onMove(event) {
      if (!event) return;
      /* 与 tilt 相同的 reveal 守卫：只在尚未进入交互（未 engaged / 未 settling）时
         把元素上的 tween 视为外部 tween（reveal / viewEnter）并忽略本次移动；
         已 engaged 后元素上的 tween 就是自己的 quickTo 磁吸 tween，必须继续放行，
         否则 0.3s tween 期间的每次 pointermove 都会被丢弃，按钮跟不上指针 */
      if (!engaged && !settling && typeof g.isTweening === "function" && g.isTweening(el)) return;
      var rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
      if (!rect || !rect.width || !rect.height) return;
      var dx = event.clientX - (rect.left + rect.width / 2);
      var dy = event.clientY - (rect.top + rect.height / 2);
      if (!engaged) {
        engaged = true;
        settling = false;
        try {
          if (typeof g.killTweensOf === "function") g.killTweensOf(el, "x,y");
        } catch (error) { /* 忽略 */ }
        bindQuick();
      }
      qX(clampNumber(dx * 0.25, -MAGNETIC_RANGE, MAGNETIC_RANGE));
      qY(clampNumber(dy * 0.3, -MAGNETIC_RANGE, MAGNETIC_RANGE));
    }

    function onLeave() {
      if (!engaged) return;
      engaged = false;
      settling = true;
      qX = null;
      qY = null;
      g.to(el, {
        x: 0,
        y: 0,
        duration: 0.55,
        ease: "elastic.out(1, 0.45)",
        overwrite: true,
        onComplete: function () {
          settling = false;
          if (engaged) return;
          try {
            if (typeof g.set === "function") g.set(el, { clearProps: "x,y" });
          } catch (error) { /* 忽略 */ }
        }
      });
    }

    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("blur", onLeave);

    cleanups.push(function () {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("blur", onLeave);
      if (el.dataset && el.dataset.magneticBound === "1") el.dataset.magneticBound = "";
      try {
        if (typeof g.killTweensOf === "function") g.killTweensOf(el, "x,y");
      } catch (error) { /* 忽略 */ }
      try {
        if (typeof g.set === "function") g.set(el, { clearProps: "x,y" });
      } catch (error) { /* 忽略 */ }
      try {
        if (el.style && typeof el.style.removeProperty === "function" && el.style.transform) {
          el.style.removeProperty("transform");
        }
      } catch (error) { /* 忽略 */ }
    });
  }

  /* ═══════════════════════════════════════════════════════════════
     Task 7 — FLIP 转场：相册月份重排 / 观片器开合飞行 / Dock 指示块
     - 相册：capturePola(rootEl) 在重渲染前采样 `.pola-btn[data-flip-id]` 的
       矩形快照；flipPola(rootEl, state) 在新 DOM 渲染后让 Flip 按 data-flip-id
       匹配重排。重渲染把旧节点整体替换掉了，Flip.from 必须显式拿到新节点作为
       targets（state.targets 指向的旧节点已脱离文档，仅靠它什么都不会动）。
     - 观片器：lightboxFlyIn(trigger) 在 openLightbox 之后调用；lightboxFlyOut
       (overlay) 在 closeOverlay 移除 .open 之前调用。飞行克隆 <img
       class="lb-flight-clone"> 挂在 body 上（fixed / z-index 60 / pointer-events
       none），任何退出路径（完成 / 打断 / killAll / 再次打开 / 飞出）都会移除
       克隆并恢复 #lbImg 的 visibility。
     - Dock：moveDockPill(immediate) 把 .dock-pill 定位 / 滑动到激活按钮矩形；
       首次成功调用加 body.has-dock-pill，!ready() 时不启用（旧 active 样式保留）。
     ═══════════════════════════════════════════════════════════════ */
  var lbFlight = null;
  var dockPillTween = null;
  var dockPillPositioned = false;
  var dockPillBound = false;
  var dockResizeTimer = null;

  /* ── 相册月份筛选重排（Flip）─────────────────────────────────────
     capturePola：采样当前 `.pola-btn[data-flip-id]`；!hasFlip() / 无卡片 → null。
     flipPola：Flip.from 以新节点为 targets 重排匹配卡片（duration 0.55 /
     power3.inOut / stagger 0.012 / absolute / prune）。absolute: true 会把卡片
     临时脱离文档流，列 / 墙高度瞬间塌陷并带动下方按钮与滚动位置跳动，所以飞行
     期间给 .gallery-wall 锁定 min-height，完成 / 打断 / killAll 时释放。
     新出现（没有旧位置）的卡片由 Flip 交给 onEnter：轻微淡入 + 放大归位。 ── */
  function capturePola(rootEl) {
    if (!rootEl || !hasFlip()) return null;
    var Flip = pluginRef("Flip");
    if (!Flip || typeof Flip.getState !== "function") return null;
    var targets;
    try {
      targets = rootEl.querySelectorAll(".pola-btn[data-flip-id]");
    } catch (error) {
      return null;
    }
    if (!targets || !targets.length) return null;
    try {
      return Flip.getState(targets);
    } catch (error) {
      return null;
    }
  }

  function flipPola(rootEl, state) {
    if (!rootEl || !state || !hasFlip()) return null;
    var Flip = pluginRef("Flip");
    if (!Flip || typeof Flip.from !== "function") return null;
    var targets;
    try {
      targets = rootEl.querySelectorAll(".pola-btn[data-flip-id]");
    } catch (error) {
      return null;
    }
    if (!targets || !targets.length) return null;
    var g = gsapRef();
    var wall = typeof rootEl.querySelector === "function" ? rootEl.querySelector(".gallery-wall") : null;
    var released = false;
    function releaseWall() {
      if (released) return;
      released = true;
      try {
        if (wall && wall.style) wall.style.minHeight = "";
      } catch (error) { /* 元素可能已被重渲染移除 */ }
    }
    if (wall && wall.style) {
      var held = Number(wall.offsetHeight) || 0;
      if (held > 0) wall.style.minHeight = held + "px";
    }
    /* 兜底：重渲染前的 killAll 会执行并清空 cleanups，保证被打断的飞行一定释放高度 */
    cleanups.push(releaseWall);
    try {
      return Flip.from(state, {
        targets: targets,
        duration: 0.55,
        ease: "power3.inOut",
        stagger: 0.012,
        absolute: true,
        prune: true,
        onEnter: function (els) {
          if (!g || typeof g.fromTo !== "function" || !els || !els.length) return;
          return g.fromTo(els, { opacity: 0, scale: 0.93 }, {
            opacity: 1,
            scale: 1,
            duration: 0.42,
            ease: "power2.out",
            stagger: 0.012,
            clearProps: "opacity,scale"
          });
        },
        onComplete: releaseWall,
        onInterrupt: releaseWall
      });
    } catch (error) {
      releaseWall();
      return null;
    }
  }

  /* ── 观片器开合飞行（缩略图 ⇄ 相框）─────────────────────────────
     纯装饰层：克隆不拦截事件（pointer-events: none）、aria-hidden，焦点圈闭 /
     Esc / 方向键 / 删除 / 滑动 / 滚动锁全由 ui.js 既有逻辑负责。 ── */
  function flightDoc() {
    return root.document || null;
  }

  function removeNode(node) {
    if (node && node.parentNode) {
      try { node.parentNode.removeChild(node); } catch (error) { /* 忽略 */ }
    }
  }

  function removeFlightClones() {
    var doc = flightDoc();
    if (!doc || typeof doc.querySelectorAll !== "function") return;
    var nodes = null;
    try { nodes = doc.querySelectorAll(".lb-flight-clone"); } catch (error) { nodes = null; }
    if (!nodes) return;
    for (var i = 0; i < nodes.length; i += 1) removeNode(nodes[i]);
  }

  function restoreLbImgVisibility() {
    var doc = flightDoc();
    if (!doc || typeof doc.getElementById !== "function") return;
    var img = doc.getElementById("lbImg");
    if (img && img.style) {
      try { img.style.visibility = ""; } catch (error) { /* 忽略 */ }
    }
  }

  /* 恢复本次飞行隐藏的目标元素可见性（旧观片器的 #lbImg 或书本模式的书页 img），
     并保留 #lbImg 兜底恢复以兼容既有生命周期 */
  function restoreFlightVisibility(flight) {
    var el = flight && flight.hiddenEl;
    if (el && el.style) {
      try { el.style.visibility = ""; } catch (error) { /* 忽略 */ }
    }
    restoreLbImgVisibility();
  }

  /* 待定飞行最长等待：缩略图落到 #lbImg 并量出可用矩形；超时则取消待定（不飞向
     预加载前的相框占位盒）。 */
  var LB_FLIGHT_WAIT_MS = 1400;

  /* body.lb-flying：待定或克隆在飞期间挂上，CSS 用它停掉 #lbFrame 的入场动画 */
  function setLbFlying(on) {
    var doc = flightDoc();
    var body = doc && doc.body;
    if (!body || !body.classList) return;
    try {
      if (on) body.classList.add("lb-flying");
      else body.classList.remove("lb-flying");
    } catch (error) { /* 忽略 */ }
  }

  function lbOverlayIsOpen() {
    var doc = flightDoc();
    var overlay = doc && typeof doc.getElementById === "function" ? doc.getElementById("lightbox") : null;
    if (!overlay || !overlay.classList) return false;
    try { return overlay.classList.contains("open"); } catch (error) { return false; }
  }

  /* 飞行待定 / 活跃期间给 #lbFrame 内联 animation: none。只在 CSS 里写
     body.lb-flying #lbFrame { animation: none } 不够：飞行完成移除 lb-flying 时，
     #lbFrame 仍匹配 shell.css 的 lb-frame-in，会立刻重新播放 0.38s 入场动画（相框带着
     已就位的图片再弹一次）。内联抑制要等 #lightbox 关闭（display: none）后才解除。 */
  function suppressLbFrameAnimation(on) {
    var doc = flightDoc();
    if (!doc || typeof doc.getElementById !== "function") return;
    var ids = ["lbFrame", "lbBookWrap"];
    for (var i = 0; i < ids.length; i += 1) {
      var node = doc.getElementById(ids[i]);
      if (!node || !node.style) continue;
      try { node.style.animation = on ? "none" : ""; } catch (error) { /* 忽略 */ }
    }
  }

  function releaseLbFrameSuppressionIfClosed() {
    if (!lbOverlayIsOpen()) suppressLbFrameAnimation(false);
  }

  /* 不创建飞出克隆就直接返回时（无 trigger / trigger 已脱离 / 无可用矩形）：
     closeOverlay 会同步移除 .open，等下一帧确认相框已隐藏后再解除内联抑制，
     下次打开仍能正常播放入场动画。 */
  function scheduleLbFrameRelease() {
    var run = function () { releaseLbFrameSuppressionIfClosed(); };
    try {
      if (typeof root.requestAnimationFrame === "function") {
        root.requestAnimationFrame(run);
        return;
      }
    } catch (error) { /* 落到 setTimeout */ }
    try {
      if (typeof root.setTimeout === "function") root.setTimeout(run, 0);
    } catch (error) { /* 忽略 */ }
  }

  function requestFlightFrame(fn) {
    try {
      if (typeof root.requestAnimationFrame === "function") {
        return { raf: true, id: root.requestAnimationFrame(fn) };
      }
      if (typeof root.setTimeout === "function") {
        return { raf: false, id: root.setTimeout(fn, 16) };
      }
    } catch (error) { /* 忽略 */ }
    return null;
  }

  function cancelFlightFrame(handle) {
    if (!handle) return;
    try {
      if (handle.raf) {
        if (typeof root.cancelAnimationFrame === "function") root.cancelAnimationFrame(handle.id);
      } else if (typeof root.clearTimeout === "function") {
        root.clearTimeout(handle.id);
      }
    } catch (error) { /* 忽略 */ }
  }

  /* 释放待定等待（轮询 rAF / 下一帧 setTimeout 与超时 timer）；幂等 */
  function releaseLbFlightWait(flight) {
    if (!flight) return;
    if (flight.timer != null) {
      try {
        if (typeof root.clearTimeout === "function") root.clearTimeout(flight.timer);
      } catch (error) { /* 忽略 */ }
      flight.timer = null;
    }
    if (flight.raf) {
      cancelFlightFrame(flight.raf);
      flight.raf = null;
    }
  }

  /* 待定飞行是否仍是当前飞行：lbFlight 未被替换、未结束、trigger 仍在文档、#lightbox 仍 .open */
  function lbFlightCurrent(flight, overlay) {
    if (!flight || flight.done || lbFlight !== flight) return false;
    var doc = flightDoc();
    var trigger = flight.trigger;
    if (!trigger || trigger.nodeType !== 1) return false;
    var attached = typeof trigger.isConnected === "boolean"
      ? trigger.isConnected
      : !!(doc && doc.documentElement && typeof doc.documentElement.contains === "function" && doc.documentElement.contains(trigger));
    if (!attached) return false;
    if (!overlay || !overlay.classList) return false;
    try {
      if (!overlay.classList.contains("open")) return false;
    } catch (error) {
      return false;
    }
    return true;
  }

  /* 取消待定 / 失效的飞行：仍是当前 flight 就走 cancelLbFlight 全套收尾；
     否则只标记结束并释放自己的等待句柄，不碰后来者 */
  function abortLbPending(flight) {
    if (!flight) return;
    if (lbFlight === flight) {
      cancelLbFlight();
      return;
    }
    flight.done = true;
    flight.pending = false;
    detachLbImgLoadWatch(flight);
    if (typeof flight.cancelWait === "function") {
      try { flight.cancelWait(); } catch (error) { /* 忽略 */ }
    }
    flight.cancelWait = null;
  }

  /* 立即终止飞行（待定加载 / 飞入 / 飞出）：停轮询与超时、停 tween、移除克隆、恢复
     #lbImg 可见性、移除 body.lb-flying（相框已关闭时一并解除内联动画抑制）、清空
     lbFlight；幂等，可在无飞行时安全调用（killAll 用它收拾一切残留）。 */
  function cancelLbFlight() {
    var flight = lbFlight;
    lbFlight = null;
    if (flight) {
      flight.done = true;
      flight.pending = false;
      detachLbImgLoadWatch(flight);
      if (typeof flight.cancelWait === "function") {
        try { flight.cancelWait(); } catch (error) { /* 忽略 */ }
        flight.cancelWait = null;
      }
      releaseLbFlightWait(flight);
      if (flight.tween && typeof flight.tween.kill === "function") {
        try { flight.tween.kill(); } catch (error) { /* 忽略 */ }
      }
      flight.tween = null;
      removeNode(flight.clone);
      flight.clone = null;
    }
    removeFlightClones();
    if (flight) restoreFlightVisibility(flight);
    else restoreLbImgVisibility();
    setLbFlying(false);
    releaseLbFrameSuppressionIfClosed();
  }

  /* 单次飞行正常结束 / 被打断：停等待、移除克隆、恢复 #lbImg、移除 body.lb-flying；
     flyIn 完成时保留 trigger 供随后的 lightboxFlyOut 飞回（lbFlight = { trigger,
     flightDone: true }），其余情况清空。内联相框动画抑制保留到 #lightbox 关闭后解除。 */
  function settleLbFlight(flight, keepTrigger) {
    if (!flight || flight.done) return;
    flight.done = true;
    flight.pending = false;
    detachLbImgLoadWatch(flight);
    if (typeof flight.cancelWait === "function") {
      try { flight.cancelWait(); } catch (error) { /* 忽略 */ }
      flight.cancelWait = null;
    }
    releaseLbFlightWait(flight);
    removeNode(flight.clone);
    flight.clone = null;
    flight.tween = null;
    restoreFlightVisibility(flight);
    setLbFlying(false);
    releaseLbFrameSuppressionIfClosed();
    if (lbFlight === flight) {
      lbFlight = keepTrigger && flight.trigger
        ? { trigger: flight.trigger, targetEl: flight.targetEl || flight.lbImg, flightDone: true }
        : null;
    }
  }

  function viewportRect(el) {
    if (!el || typeof el.getBoundingClientRect !== "function") return null;
    var r = null;
    try { r = el.getBoundingClientRect(); } catch (error) { return null; }
    if (!r) return null;
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }

  function usableRect(r) {
    return !!(r && isFinite(r.left) && isFinite(r.top) && isFinite(r.width) && isFinite(r.height)
      && r.width > 2 && r.height > 2);
  }

  function imgSrcOf(img) {
    if (!img) return "";
    var src = img.currentSrc || img.src || "";
    if (!src && typeof img.getAttribute === "function") src = img.getAttribute("src") || "";
    return String(src || "").replace(/^\s+|\s+$/g, "");
  }

  function createFlightClone(doc, src, rect) {
    var clone = doc.createElement("img");
    clone.className = "lb-flight-clone";
    clone.setAttribute("aria-hidden", "true");
    clone.setAttribute("alt", "");
    clone.setAttribute("draggable", "false");
    clone.src = src;
    if (clone.style) {
      clone.style.position = "fixed";
      clone.style.pointerEvents = "none";
      clone.style.zIndex = "60";
      clone.style.left = rect.left + "px";
      clone.style.top = rect.top + "px";
      clone.style.width = rect.width + "px";
      clone.style.height = rect.height + "px";
    }
    return clone;
  }

  /* #lbImg 已应用图片地址并解码出固有尺寸（naturalWidth > 0）且矩形可用时返回目标
     矩形，否则返回 null（继续等待 / 最终超时取消）。
     #lbImg.is-ready 的 lb-img-in 动画会给它加 scale(.985)：直接量 getBoundingClientRect
     会得到小 ~1.5% 的动画中帧（落地后再弹回 100%），所以用布局盒 offsetWidth/Height
     加当前矩形中心还原来缩放的目标矩形（transform-origin 为中心，中心不变）。 */
  function lbImgFlightTarget(lbImg) {
    if (!lbImg) return null;
    /* 以 src 属性为准：#lbImg 刚被 removeAttribute("src") 复位时 currentSrc /
       naturalWidth 可能还没随微任务更新，不能把上一张图的尺寸当成新图目标 */
    var hasAttr = typeof lbImg.getAttribute === "function";
    var attrSrc = hasAttr ? lbImg.getAttribute("src") : null;
    if (hasAttr && !attrSrc) return null;
    if (!hasAttr && !imgSrcOf(lbImg)) return null;
    if (typeof lbImg.naturalWidth === "number" && lbImg.naturalWidth <= 0) return null;
    var rect = viewportRect(lbImg);
    if (!usableRect(rect)) return null;
    var w = Number(lbImg.offsetWidth);
    var h = Number(lbImg.offsetHeight);
    if (isFinite(w) && isFinite(h) && w > 2 && h > 2) {
      return {
        left: rect.left + (rect.width - w) / 2,
        top: rect.top + (rect.height - h) / 2,
        width: w,
        height: h
      };
    }
    return rect;
  }

  /* 两个目标矩形是否有实际差异（任一边 > 1px） */
  function lbTargetChanged(a, b) {
    if (!usableRect(a) || !usableRect(b)) return false;
    return Math.abs(a.left - b.left) > 1
      || Math.abs(a.top - b.top) > 1
      || Math.abs(a.width - b.width) > 1
      || Math.abs(a.height - b.height) > 1;
  }

  /* 飞行途中监听 #lbImg 的 load：缩略图先落地、全尺寸图随后替换并撑大布局盒时，
     把克隆的 tween 重定向到新目标矩形。每趟飞行只挂一个监听器（flight.loadHandler），
     settle / cancel / abort 时解绑；不支持 addEventListener 的环境跳过（退化为按起飞
     时目标落地），不抛错。 */
  function attachLbImgLoadWatch(flight) {
    if (!flight || flight.done || flight.loadHandler) return;
    var img = flight.lbImg;
    if (!img || typeof img.addEventListener !== "function") return;
    var handler = function () { retargetLbFlight(flight); };
    try {
      img.addEventListener("load", handler);
    } catch (error) {
      return;
    }
    flight.loadHandler = handler;
  }

  function detachLbImgLoadWatch(flight) {
    if (!flight) return;
    var img = flight.lbImg;
    var handler = flight.loadHandler;
    flight.loadHandler = null;
    if (!img || !handler) return;
    if (typeof img.removeEventListener === "function") {
      try { img.removeEventListener("load", handler); } catch (error) { /* 忽略 */ }
    }
  }

  /* 全尺寸图在飞行途中到达（#lbImg 触发 load，布局盒从缩略图尺寸撑大到全尺寸）：
     - 只处理仍是当前 flight 的活跃飞入（未结束 / 克隆仍在 / 相框仍 .open /
       trigger 仍在文档）；已落地 / 已取消 / 已替换的飞行一律忽略。
     - 重算 #lbImg 目标矩形；与 flight.target 任一边差 ≤ 1px 则视为同一目标（含
       "全尺寸图在起飞前已加载、起飞目标已是全尺寸盒" 的情况），不重复创建 tween。
     - 重定向：先把 flight.tween 置空再杀旧 tween —— 旧 tween 的 onComplete /
       onInterrupt 带闭包守卫（flight.tween !== tween 直接 return），不会误结算
       飞行；然后从克隆当前位置（g.to 读取克隆当前 inline 值）0.32s power3.inOut
       飞向新矩形，新 tween 回调同样带守卫，旧回调永远不会结算新 tween。 */
  function retargetLbFlight(flight) {
    if (!flight || flight.done || lbFlight !== flight) return;
    if (flight.mode !== "in" || !flight.clone) return;
    if (!lbFlightCurrent(flight, flight.overlay)) return;
    var g = gsapRef();
    if (!g || typeof g.to !== "function") return;
    var newTarget = lbImgFlightTarget(flight.lbImg);
    if (!usableRect(newTarget) || !lbTargetChanged(newTarget, flight.target)) return;
    var clone = flight.clone;
    var oldTween = flight.tween;
    flight.tween = null;
    if (oldTween && typeof oldTween.kill === "function") {
      try { oldTween.kill(); } catch (error) { /* 忽略 */ }
    }
    flight.target = newTarget;
    var newTween = null;
    try {
      newTween = g.to(clone, {
        left: newTarget.left,
        top: newTarget.top,
        width: newTarget.width,
        height: newTarget.height,
        borderRadius: 14,
        duration: 0.32,
        ease: "power3.inOut",
        overwrite: true,
        onComplete: function () {
          if (flight.tween !== newTween) return;
          settleLbFlight(flight, true);
        },
        onInterrupt: function () {
          if (flight.tween !== newTween) return;
          settleLbFlight(flight, false);
        }
      }) || {};
    } catch (error) {
      settleLbFlight(flight, false);
      return;
    }
    flight.tween = newTween;
  }

  /* 待定等待结束：从缩略图起始矩形建克隆，飞到 #lbImg 的当前目标矩形（0.48s
     power3.inOut）；飞行期间 body.lb-flying / #lbImg 隐藏 / #lbFrame 内联抑制均已
     就位，并挂上 #lbImg 的 load 监听（全尺寸图后到可重定向）。flight.target 记录
     当前 tween 的目标矩形。 */
  function launchLbFlyIn(flight, targetRect) {
    var doc = flightDoc();
    var g = gsapRef();
    if (!doc || !doc.body || !g || typeof g.fromTo !== "function" || !lbFlightCurrent(flight, flight.overlay)) {
      abortLbPending(flight);
      return;
    }
    releaseLbFlightWait(flight);
    flight.cancelWait = null;
    flight.pending = false;
    flight.target = targetRect;
    var startRect = flight.startRect;
    var clone = createFlightClone(doc, flight.src, startRect);
    doc.body.appendChild(clone);
    flight.clone = clone;
    var launchTween = null;
    try {
      launchTween = g.fromTo(clone,
        {
          left: startRect.left,
          top: startRect.top,
          width: startRect.width,
          height: startRect.height,
          borderRadius: 10
        },
        {
          left: targetRect.left,
          top: targetRect.top,
          width: targetRect.width,
          height: targetRect.height,
          borderRadius: 14,
          duration: 0.48,
          ease: "power3.inOut",
          onComplete: function () {
            if (flight.tween !== launchTween) return;
            settleLbFlight(flight, true);
          },
          onInterrupt: function () {
            if (flight.tween !== launchTween) return;
            settleLbFlight(flight, false);
          }
        }
      ) || {};
      flight.tween = launchTween;
    } catch (error) {
      settleLbFlight(flight, false);
      return;
    }
    if (!flight.done && lbFlight === flight) attachLbImgLoadWatch(flight);
  }

  /* 待定等待：逐帧轮询 #lbImg 直到缩略图落到它上面并量出最终矩形；每帧先确认飞行
     仍有效（当前 flight / trigger 仍在文档 / #lightbox 仍 .open）。同步先量一次：
     若调用时 #lbImg 已有可用矩形，克隆立即起飞。1400ms 仍无矩形 → 取消待定。 */
  function armLbFlightWait(flight, lbImg, overlay) {
    function tick() {
      flight.raf = null;
      if (flight.done || lbFlight !== flight) return;
      if (!lbFlightCurrent(flight, overlay)) {
        abortLbPending(flight);
        return;
      }
      var target = lbImgFlightTarget(lbImg);
      if (target) {
        launchLbFlyIn(flight, target);
        return;
      }
      flight.raf = requestFlightFrame(tick);
      if (!flight.raf) abortLbPending(flight);
    }
    flight.cancelWait = function () { releaseLbFlightWait(flight); };
    tick();
    if (flight.done || !flight.pending) return;
    if (typeof root.setTimeout === "function") {
      flight.timer = root.setTimeout(function () {
        flight.timer = null;
        if (flight.done || lbFlight !== flight) return;
        /* 超时仍无可用矩形：干净取消，绝不把克隆飞向预加载前相框的最小占位盒 */
        abortLbPending(flight);
      }, LB_FLIGHT_WAIT_MS);
    }
  }

  /* 从缩略图（trigger 内 img，缺失或零尺寸时退回 trigger 本身）飞入相框：
     - 先把 flight 记为待定（lbFlight、body.lb-flying、立即隐藏 #lbImg、#lbFrame 停掉
       入场动画），不建克隆：lbShowItem 刚清掉 #lbImg 的 src，缩略图要在微任务里异步
       落到 #lbImg 上；此刻量矩形只会量到 0×0 或预加载前相框的最小占位盒（还会带入
       场位移）。
     - 等 #lbImg 出现可用矩形（armLbFlightWait）后，以缩略图起始矩形建克隆，0.48s
       power3.inOut 飞到 #lbImg 的最终矩形 → 交接时克隆与恢复显示的图片同矩形同图。
     - 完成：移除克隆、恢复 #lbImg、移除 body 类、保留 trigger 供飞出。
     - 超时 / 失败 / 被打断：cancelLbFlight 干净收尾。 */
  function lightboxFlyIn(trigger, targetEl) {
    if (!ready()) { cancelLbFlight(); return; }
    var doc = flightDoc();
    var g = gsapRef();
    if (!doc || !doc.body || !g || typeof g.fromTo !== "function") return;
    if (!trigger || trigger.nodeType !== 1 || typeof trigger.querySelector !== "function") return;
    var thumb = trigger.querySelector("img");
    var src = imgSrcOf(thumb);
    if (!src) return;
    var startRect = viewportRect(thumb);
    if (!usableRect(startRect)) startRect = viewportRect(trigger);
    if (!usableRect(startRect)) return;
    var overlay = typeof doc.getElementById === "function" ? doc.getElementById("lightbox") : null;
    /* 飞行目标：优先调用方传入的元素（StPageFlip 书页里的 img），否则沿用 #lbImg */
    var explicitTarget = targetEl && targetEl.nodeType === 1 ? targetEl : null;
    var lbImg = explicitTarget || (typeof doc.getElementById === "function" ? doc.getElementById("lbImg") : null);
    if (!overlay || !lbImg) return;

    /* 上一次未完成的飞行（待定 / 飞入 / 飞出 / 残留克隆）先彻底清理，再开始新的飞入 */
    cancelLbFlight();

    var flight = {
      trigger: trigger,
      overlay: overlay,
      lbImg: lbImg,
      targetEl: explicitTarget,
      hiddenEl: lbImg,
      clone: null,
      tween: null,
      target: null,
      loadHandler: null,
      done: false,
      mode: "in",
      pending: true,
      startRect: startRect,
      src: src,
      raf: null,
      timer: null,
      cancelWait: null
    };
    lbFlight = flight;
    setLbFlying(true);
    suppressLbFrameAnimation(true);
    if (lbImg.style) {
      try { lbImg.style.visibility = "hidden"; } catch (error) { /* 忽略 */ }
    }
    armLbFlightWait(flight, lbImg, overlay);
  }

  /* 关闭观片器前的反向飞行（在 #lightbox 仍可见时调用）：
     - 先保存 trigger（待定 / 飞入 / 已落地都带 trigger），再 cancelLbFlight 终止待定
       等待或进行中的克隆（保留 trigger 供本次飞出）。
     - trigger 已脱离 DOM / 零尺寸：只清理并重置（关闭后恢复相框入场动画）。
     - 否则从 #lbImg 当前矩形（无 src 或零尺寸时退回 #lbFrame，src 退回 trigger
       缩略图）创建克隆，飞回 trigger 内 img（无则 trigger）矩形后移除。 */
  function lightboxFlyOut(overlay, targetEl) {
    if (!ready()) { cancelLbFlight(); scheduleLbFrameRelease(); return; }
    var doc = flightDoc();
    var g = gsapRef();
    if (!doc || !doc.body || !g || typeof g.to !== "function") { cancelLbFlight(); return; }
    var el = overlay && overlay.id === "lightbox"
      ? overlay
      : (typeof doc.getElementById === "function" ? doc.getElementById("lightbox") : null);
    if (!el) { cancelLbFlight(); return; }

    var prev = lbFlight;
    var trigger = prev ? prev.trigger : null;
    var storedTarget = prev && prev.targetEl && prev.targetEl.nodeType === 1 ? prev.targetEl : null;
    var currentTarget = targetEl && targetEl.nodeType === 1 ? targetEl : storedTarget;
    cancelLbFlight();

    if (!trigger || trigger.nodeType !== 1) { scheduleLbFrameRelease(); return; }
    var attached = typeof trigger.isConnected === "boolean"
      ? trigger.isConnected
      : !!(doc.documentElement && typeof doc.documentElement.contains === "function" && doc.documentElement.contains(trigger));
    if (!attached) { scheduleLbFrameRelease(); return; }

    var triggerImg = typeof trigger.querySelector === "function" ? trigger.querySelector("img") : null;
    var targetRect = viewportRect(triggerImg);
    if (!usableRect(targetRect)) targetRect = viewportRect(trigger);
    if (!usableRect(targetRect)) { scheduleLbFrameRelease(); return; }

    var lbImg = typeof doc.getElementById === "function" ? doc.getElementById("lbImg") : null;
    var lbFrame = typeof doc.getElementById === "function" ? doc.getElementById("lbFrame") : null;
    /* 起飞源：优先当前目标（书本模式为当前书页 img，旧模式为 #lbImg），失效再退回
       #lbImg / #lbFrame 与触发缩略图 */
    var startEl = currentTarget || lbImg;
    var startRect = viewportRect(startEl);
    var src = imgSrcOf(startEl);
    if (!src || !usableRect(startRect)) {
      startRect = viewportRect(lbImg);
      src = imgSrcOf(lbImg);
      if (!src || !usableRect(startRect)) {
        startRect = viewportRect(lbFrame);
        if (!src) src = imgSrcOf(triggerImg);
      }
    }
    if (!usableRect(startRect) || !src) { scheduleLbFrameRelease(); return; }

    var clone = createFlightClone(doc, src, startRect);
    doc.body.appendChild(clone);

    var flight = { trigger: null, hiddenEl: null, targetEl: null, clone: clone, tween: null, done: false, mode: "out", pending: false, cancelWait: null };
    lbFlight = flight;
    setLbFlying(true);
    try {
      flight.tween = g.to(clone, {
        left: targetRect.left,
        top: targetRect.top,
        width: targetRect.width,
        height: targetRect.height,
        borderRadius: 10,
        duration: 0.42,
        ease: "power3.inOut",
        onComplete: function () { settleLbFlight(flight, false); },
        onInterrupt: function () { settleLbFlight(flight, false); }
      });
    } catch (error) {
      settleLbFlight(flight, false);
    }
  }

  /* ── Dock 指示块：把 .dock-pill 放到激活按钮矩形（相对 #nav 的 offset 值）──
     !ready() → 直接 return（不启用 pill，CSS 默认 opacity: 0，旧 active 样式完整）；
     首次成功定位加 body.has-dock-pill 并绑定一次 resize（100ms 去抖 → 立即对齐）；
     首次 / immediate → gsap.set；之后 → 0.45s power3.out 滑动。 ── */
  function moveDockPill(immediate) {
    if (!ready()) return;
    var doc = root.document;
    var g = gsapRef();
    if (!doc || !g || typeof doc.getElementById !== "function") return;
    var nav = doc.getElementById("nav");
    if (!nav || typeof nav.querySelector !== "function") return;
    var pill = nav.querySelector(".dock-pill");
    var active = nav.querySelector("button.active") || nav.querySelector('button[aria-current="page"]');
    if (!pill || !active) return;
    var x = Number(active.offsetLeft);
    var y = Number(active.offsetTop);
    var w = Number(active.offsetWidth);
    var h = Number(active.offsetHeight);
    if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h) || w <= 0 || h <= 0) return;

    if (!dockPillBound) {
      dockPillBound = true;
      if (doc.body && doc.body.classList) doc.body.classList.add("has-dock-pill");
      if (typeof root.addEventListener === "function") {
        root.addEventListener("resize", function () {
          if (dockResizeTimer) {
            try { root.clearTimeout(dockResizeTimer); } catch (error) { /* 忽略 */ }
          }
          dockResizeTimer = root.setTimeout(function () {
            dockResizeTimer = null;
            moveDockPill(true);
          }, 100);
        });
      }
    }

    if (!dockPillPositioned || immediate) {
      /* 立即对齐（首次 / resize）：先终止仍在滑动的旧 tween，否则旧 to 会继续写
         inline transform 并在随后覆盖本次 set，把指示块停在旧按钮上 */
      if (dockPillTween) {
        var staleTween = dockPillTween;
        dockPillTween = null;
        try {
          if (typeof staleTween.kill === "function") staleTween.kill();
        } catch (error) { /* 忽略 */ }
      }
      if (typeof g.killTweensOf === "function") {
        try { g.killTweensOf(pill); } catch (error) { /* 忽略 */ }
      }
      if (typeof g.set === "function") g.set(pill, { x: x, y: y, width: w, height: h, opacity: 1 });
      dockPillPositioned = true;
      return;
    }
    if (typeof g.to === "function") {
      var tween = g.to(pill, {
        x: x,
        y: y,
        width: w,
        height: h,
        duration: 0.45,
        ease: "power3.out",
        overwrite: true,
        onComplete: function () {
          if (dockPillTween === tween) dockPillTween = null;
        }
      });
      dockPillTween = tween || null;
    }
  }

  root.FootprintsMotion = {
    reduced: reduced,
    ready: ready,
    ensurePlugins: ensurePlugins,
    hasSplit: hasSplit,
    hasDrawSvg: hasDrawSvg,
    hasFlip: hasFlip,
    hasCustomEase: hasCustomEase,
    killAll: killAll,
    refresh: refresh,
    initScroll: initScroll,
    lockScroll: lockScroll,
    scrollToTop: scrollToTop,
    heroIntro: heroIntro,
    bindDreamScroll: bindDreamScroll,
    milestonesStory: milestonesStory,
    wallSkew: wallSkew,
    wallDrift: wallDrift,
    tilt: tilt,
    magnetic: magnetic,
    capturePola: capturePola,
    flipPola: flipPola,
    lightboxFlyIn: lightboxFlyIn,
    lightboxFlyOut: lightboxFlyOut,
    moveDockPill: moveDockPill,
    reveal: reveal,
    splitReveal: splitReveal,
    parallax: parallax,
    float: float,
    countUp: countUp,
    drawPath: drawPath,
    sparkleBurst: sparkleBurst,
    viewEnter: viewEnter
  };
})(typeof window !== "undefined" ? window : globalThis);
