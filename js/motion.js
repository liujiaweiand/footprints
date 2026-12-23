/* ═══════════════════════════════════════════════════════════════
   motion.js — GSAP + ScrollTrigger 动效助手（window.FootprintsMotion）
   约定：
   - 元素在 CSS 中默认完全可见；!ready()（prefers-reduced-motion 或
     GSAP / ScrollTrigger 缺失）时所有方法静默降级（直接 return，或直接
     写终值），绝不先把元素隐藏。
   - 只动画 transform / opacity（外加 drawPath 的 dashoffset 与 countUp 文本）。
   ═══════════════════════════════════════════════════════════════ */
(function (root) {
  "use strict";

  var pluginRegistered = false;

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

  ensurePlugin();

  function reduced() {
    try {
      return !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (error) {
      return false;
    }
  }

  function ready() {
    if (reduced()) return false;
    return ensurePlugin();
  }

  function toElements(targets) {
    if (!targets) return [];
    var list;
    if (targets.nodeType === 1) list = [targets];
    else if (typeof targets.length === "number") list = Array.prototype.slice.call(targets);
    else return [];
    return list.filter(function (el) { return !!(el && el.nodeType === 1); });
  }

  /* 结束全部 ScrollTrigger 与全局 tween（视图切换 / 重新渲染前调用） */
  function killAll() {
    if (!hasGsap()) return;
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
        try { child.kill(); } catch (error) { /* 忽略单个实例异常 */ }
      });
    }
  }

  function refresh() {
    if (!ready()) return;
    var ST = scrollRef();
    if (ST && typeof ST.refresh === "function") ST.refresh();
  }

  /* 滚动进入视口时：位移 / 旋转 / 透明度到 CSS 终态；每组一个 once 触发器 */
  function reveal(targets, options) {
    if (!ready()) return;
    var els = toElements(targets);
    if (!els.length) return;
    var opts = options || {};
    var y = opts.y != null ? Number(opts.y) : 36;
    var rotate = opts.rotate != null ? Number(opts.rotate) : 0;
    var stagger = opts.stagger != null ? Number(opts.stagger) : 0.08;
    var duration = opts.duration != null ? Number(opts.duration) : 0.7;
    var start = opts.start != null ? opts.start : "top 85%";
    gsapRef().from(els, {
      opacity: 0,
      y: isFinite(y) ? y : 36,
      rotate: isFinite(rotate) ? rotate : 0,
      duration: isFinite(duration) && duration > 0 ? duration : 0.7,
      ease: "power3.out",
      stagger: isFinite(stagger) ? stagger : 0.08,
      clearProps: "opacity,transform",
      scrollTrigger: {
        trigger: els[0],
        start: start,
        once: true
      }
    });
  }

  /* 滚动视差：从 -distance/2 线性移动到 +distance/2（scrub） */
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
        scrub: true,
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

  /* 进入视口时从 0 数到 target；!ready() 直接写终值 */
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
    gsapRef().to(counter, {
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
      }
    });
  }

  /* 滚动 scrub 描画 svg path；!ready() 不处理（整条可见） */
  function drawPath(pathEl, options) {
    if (!ready() || !pathEl || typeof pathEl.getTotalLength !== "function") return;
    var length = 0;
    try {
      length = pathEl.getTotalLength();
    } catch (error) {
      return;
    }
    if (!length || !isFinite(length)) return;
    var opts = options || {};
    var trigger = opts.trigger || pathEl.parentElement || pathEl;
    var g = gsapRef();
    g.set(pathEl, { strokeDasharray: length, strokeDashoffset: length });
    g.to(pathEl, {
      strokeDashoffset: 0,
      ease: "none",
      scrollTrigger: {
        trigger: trigger,
        scrub: true,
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

  /* 视图切换入场：子元素淡入上移 16px，stagger 0.05，power3.out */
  function viewEnter(rootEl) {
    if (!ready() || !rootEl || rootEl.nodeType !== 1) return;
    var kids = [];
    for (var i = 0; i < rootEl.children.length; i += 1) kids.push(rootEl.children[i]);
    if (!kids.length) return;
    var g = gsapRef();
    /* 清掉上次被打断的入场残留，确保终态是 CSS 自然状态 */
    g.killTweensOf(kids);
    g.set(kids, { clearProps: "opacity,transform" });
    g.from(kids, {
      opacity: 0,
      y: 16,
      duration: 0.5,
      stagger: 0.05,
      ease: "power3.out",
      clearProps: "opacity,transform"
    });
  }

  root.FootprintsMotion = {
    reduced: reduced,
    ready: ready,
    killAll: killAll,
    refresh: refresh,
    reveal: reveal,
    parallax: parallax,
    float: float,
    countUp: countUp,
    drawPath: drawPath,
    sparkleBurst: sparkleBurst,
    viewEnter: viewEnter
  };
})(typeof window !== "undefined" ? window : globalThis);
