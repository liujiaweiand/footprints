/* ═══════════════════════════════════════════════════════════════
   ui.js — 通用浮层 UI（window.FootprintsUI）
   - toast(message, kind)：在 #toastHost 中弹出胶囊提示，3.2s 后自动滑出移除。
   - openOverlay(id, opener) / closeOverlay(id)：[data-overlay] 浮层开关。
     唯一显隐机制：CSS `[data-overlay]{display:none}` + `.open{display:grid}`，
     aria-hidden 同步；打开时锁 body 滚动并移入焦点，关闭时恢复原焦点。
     开闭顺序记录在栈中，Esc 关闭最上层。
   - initOverlays()：绑定（幂等）Esc、Tab 焦点圈闭、[data-overlay-close]
     点击、以及点击遮罩本身（事件目标为 [data-overlay] 容器）关闭；
     带 data-overlay-no-backdrop-close 的浮层（如观片器）忽略遮罩点击。
   - showDragOverlay(on)：全页拖拽遮罩 #dragOverlay 显隐（不属于浮层栈）。
   - initLightbox({ getThumbUrl, getFullUrl }) / openLightbox(items, startIndex)：
     观片器；#lightbox 复用浮层栈（滚动锁 / 焦点 / Esc / 关闭按钮）。
   ═══════════════════════════════════════════════════════════════ */
(function (root) {
  "use strict";

  var TOAST_VISIBLE_MS = 3200;
  var TOAST_EXIT_MS = 320;

  var FOCUSABLE_SELECTOR = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled]):not([type=\"hidden\"])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "[tabindex]:not([tabindex=\"-1\"])"
  ].join(", ");

  /* 当前打开的浮层栈：[{ el, opener }]，数组末尾为最上层 */
  var overlayStack = [];
  var overlaysBound = false;

  function getDoc() {
    return root.document || null;
  }

  /* 平滑滚动锁（Lenis）：motion.js 未加载 / 未创建 Lenis 时静默跳过，
     仅依赖现有 CSS .overlay-open 的 overflow: hidden */
  function lockMotionScroll(locked) {
    var motion = root.FootprintsMotion;
    if (motion && typeof motion.lockScroll === "function") motion.lockScroll(!!locked);
  }

  /* 观片器 FLIP 转场（装饰层）：motion.js 未加载 / 未就绪时静默跳过。
     飞出必须在移除 .open 之前调用，克隆才能从 #lbImg 当前矩形起飞。 */
  function lightboxMotion(name, arg) {
    var motion = root.FootprintsMotion;
    if (motion && typeof motion[name] === "function") motion[name](arg);
  }

  /* ── Toast ─────────────────────────────────────────────────── */
  function toast(message, kind) {
    var doc = getDoc();
    if (!doc) return null;
    var host = doc.getElementById("toastHost");
    if (!host) return null;

    var isError = kind === "error";
    var el = doc.createElement("div");
    el.className = "toast" + (isError ? " error" : "");
    el.setAttribute("role", isError ? "alert" : "status");
    el.textContent = message == null ? "" : String(message);
    host.appendChild(el);

    /* 强制回流，让进入过渡从初始态开始 */
    void el.offsetWidth;
    el.classList.add("show");

    var removed = false;
    function remove() {
      if (removed) return;
      removed = true;
      if (el.parentNode) el.parentNode.removeChild(el);
    }
    function hide() {
      el.classList.remove("show");
      root.setTimeout(remove, TOAST_EXIT_MS);
    }
    root.setTimeout(hide, TOAST_VISIBLE_MS);
    return el;
  }

  /* ── 浮层：基础助手 ────────────────────────────────────────── */
  function resolveOverlay(target) {
    var doc = getDoc();
    if (!doc || !target) return null;
    var node = typeof target === "string" ? doc.getElementById(target) : target;
    if (!node || node.nodeType !== 1) return null;
    if (typeof node.hasAttribute !== "function" || !node.hasAttribute("data-overlay")) return null;
    return node;
  }

  function stackIndexOf(overlay) {
    for (var i = 0; i < overlayStack.length; i += 1) {
      if (overlayStack[i].el === overlay) return i;
    }
    return -1;
  }

  /* 忙碌中的浮层（带 data-overlay-locked，如上传中）：忽略 Esc / 遮罩 /
     关闭按钮等用户关闭路径，只允许程序化 closeOverlay 关闭 */
  function isOverlayLocked(overlay) {
    return Boolean(overlay && typeof overlay.hasAttribute === "function" && overlay.hasAttribute("data-overlay-locked"));
  }

  function isVisible(node) {
    if (!node || node.nodeType !== 1) return false;
    if (typeof node.getClientRects === "function" && node.getClientRects().length === 0) return false;
    var doc = node.ownerDocument;
    var view = doc && doc.defaultView;
    if (view && typeof view.getComputedStyle === "function") {
      try {
        var style = view.getComputedStyle(node);
        if (style && (style.display === "none" || style.visibility === "hidden")) return false;
      } catch (error) { /* 忽略 */ }
    }
    return true;
  }

  function focusableIn(container) {
    var list = [];
    if (!container || typeof container.querySelectorAll !== "function") return list;
    var nodes = container.querySelectorAll(FOCUSABLE_SELECTOR);
    for (var i = 0; i < nodes.length; i += 1) {
      var node = nodes[i];
      if (!node || node.disabled) continue;
      if (typeof node.getAttribute === "function" && node.getAttribute("aria-hidden") === "true") continue;
      if (node.tabIndex < 0) continue;
      if (typeof node.closest === "function" && node.closest("[inert]")) continue;
      if (!isVisible(node)) continue;
      list.push(node);
    }
    return list;
  }

  function focusNode(node) {
    if (!node || typeof node.focus !== "function") return;
    try { node.focus(); } catch (error) { /* 忽略 */ }
  }

  /* ── 浮层：打开 / 关闭 ─────────────────────────────────────── */
  function openOverlay(target, opener) {
    var doc = getDoc();
    var overlay = resolveOverlay(target);
    if (!doc || !overlay) return;
    if (stackIndexOf(overlay) !== -1) return;

    var active = opener && opener.nodeType === 1 ? opener : doc.activeElement;
    if (active === doc.body || active === doc.documentElement) active = null;

    overlay.classList.add("open");
    overlay.setAttribute("aria-hidden", "false");
    overlayStack.push({ el: overlay, opener: active || null });
    if (doc.body) doc.body.classList.add("overlay-open");
    if (doc.documentElement) doc.documentElement.classList.add("overlay-open");
    lockMotionScroll(true);

    /* 焦点移入容器：优先首个可聚焦控件，其次卡片本身 */
    var focusables = focusableIn(overlay);
    var fallback = overlay.querySelector(".overlay-card") || overlay;
    var focusTarget = focusables.length ? focusables[0] : fallback;
    if (!focusables.length && !focusTarget.hasAttribute("tabindex")) focusTarget.setAttribute("tabindex", "-1");
    focusNode(focusTarget);
  }

  function closeOverlay(target) {
    var doc = getDoc();
    if (!doc) return;
    var index;
    if (target == null) {
      if (!overlayStack.length) return;
      index = overlayStack.length - 1;
    } else {
      var overlay = resolveOverlay(target);
      if (!overlay) return;
      index = stackIndexOf(overlay);
      if (index === -1) return;
    }

    var entry = overlayStack[index];
    overlayStack.splice(index, 1);
    /* 观片器关闭前先从相框飞回触发缩略图（#lightbox 此时仍可见） */
    if (entry.el.id === "lightbox") lightboxMotion("lightboxFlyOut", entry.el);
    entry.el.classList.remove("open");
    entry.el.setAttribute("aria-hidden", "true");
    onLightboxClosed(entry.el);

    if (!overlayStack.length) {
      if (doc.body) doc.body.classList.remove("overlay-open");
      if (doc.documentElement) doc.documentElement.classList.remove("overlay-open");
      lockMotionScroll(false);
    }

    var opener = entry.opener;
    if (opener && doc.contains(opener) && isVisible(opener)) focusNode(opener);
  }

  /* ── 浮层：全局事件（Esc / Tab 圈闭 / 遮罩与关闭按钮点击） ── */
  function onKeydown(event) {
    var doc = getDoc();
    if (!doc || !overlayStack.length) return;
    var top = overlayStack[overlayStack.length - 1].el;
    var key = event.key;
    if (key === "Escape" || key === "Esc" || event.keyCode === 27) {
      if (isOverlayLocked(top)) return;
      if (typeof event.preventDefault === "function") event.preventDefault();
      closeOverlay(top);
      return;
    }
    if (key === "Tab" || event.keyCode === 9) {
      var focusables = focusableIn(top);
      if (!focusables.length) {
        if (typeof event.preventDefault === "function") event.preventDefault();
        focusNode(top.querySelector(".overlay-card") || top);
        return;
      }
      var first = focusables[0];
      var last = focusables[focusables.length - 1];
      var active = doc.activeElement;
      var inside = active && top.contains(active);
      if (event.shiftKey) {
        if (active === first || !inside) {
          if (typeof event.preventDefault === "function") event.preventDefault();
          focusNode(last);
        }
      } else if (active === last || !inside) {
        if (typeof event.preventDefault === "function") event.preventDefault();
        focusNode(first);
      }
    }
  }

  function onClick(event) {
    if (!overlayStack.length) return;
    var target = event.target;
    if (target && target.nodeType !== 1) target = target.parentElement || null;
    if (!target || typeof target.closest !== "function") return;

    var closer = target.closest("[data-overlay-close]");
    if (closer) {
      var owner = closer.closest("[data-overlay]");
      if (owner && stackIndexOf(owner) !== -1) {
        if (typeof event.preventDefault === "function") event.preventDefault();
        if (!isOverlayLocked(owner)) closeOverlay(owner);
      }
      return;
    }

    /* 点击遮罩本身（卡片之外的容器区域）关闭对应浮层；观片器等带
       data-overlay-no-backdrop-close 的浮层忽略，避免误触退出 */
    if (typeof target.hasAttribute === "function" && target.hasAttribute("data-overlay")) {
      if (stackIndexOf(target) === -1 || isOverlayLocked(target)) return;
      if (target.hasAttribute("data-overlay-no-backdrop-close")) return;
      closeOverlay(target);
    }
  }

  function initOverlays() {
    var doc = getDoc();
    if (!doc || overlaysBound) return;
    overlaysBound = true;
    doc.addEventListener("keydown", onKeydown);
    doc.addEventListener("click", onClick);
  }

  /* ── 全页拖拽遮罩：独立于浮层栈（不锁滚动、不参与 Esc） ────── */
  function showDragOverlay(on) {
    var doc = getDoc();
    if (!doc) return;
    var el = doc.getElementById("dragOverlay");
    if (!el) return;
    var active = Boolean(on);
    el.classList.toggle("open", active);
    el.setAttribute("aria-hidden", active ? "false" : "true");
  }

  /* ── 观片器 Lightbox：initLightbox / openLightbox ────────────
     #lightbox 复用浮层栈（.open / 滚动锁 / 焦点移入与恢复 / Esc / Tab 圈闭），
     带 data-overlay-no-backdrop-close，点击空白区域不会退出；本段负责观片器自身：
     - 先用缩略图占位，再拉原图；加载中 #lbSpinner 骨架微光，原图到位替换 src；
       快速切图时用递增令牌丢弃过期响应。
     - 预取相邻两张原图；#lbCount 为「(index+1) / 总数」。
     - ←/→ 循环切图（焦点在输入控件时不拦截）；在 #lbFrame 上
       pointerdown/pointerup 水平位移 > 40px 切图；#lbPrev/#lbNext 循环切图。
     - 关闭（#lbClose / 遮罩 / Esc）由 initOverlays 走 closeOverlay，
       经 onLightboxClosed 复位状态并清空说明卡文本。 */
  var LB_SWIPE_MIN = 40;
  var LB_SWIPE_GUARD_MS = 400;

  var lb = {
    bound: false,
    getThumbUrl: null,
    getFullUrl: null,
    items: [],
    index: 0,
    token: 0,
    isOpen: false,
    desiredSrc: "",
    desiredIsFull: false,
    fullApplied: false,
    img: null,
    caption: null,
    swipeGuard: false,
    swipeGuardTimer: null,
    backdropSlot: -1,
    backdropRequest: 0,
  };

  function lbById(id) {
    var doc = getDoc();
    return doc ? doc.getElementById(id) : null;
  }

  function lbSetText(el, text) {
    if (el) el.textContent = text == null ? "" : String(text);
  }

  function lbShowSpinner() {
    var el = lbById("lbSpinner");
    if (el) el.classList.remove("hidden");
  }

  function lbHideSpinner() {
    var el = lbById("lbSpinner");
    if (el) el.classList.add("hidden");
  }

  function lbIsEditable(node) {
    if (!node || node.nodeType !== 1) return false;
    var tag = node.tagName ? node.tagName.toUpperCase() : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    return Boolean(node.isContentEditable);
  }

  function lbIsTopmost() {
    var overlay = resolveOverlay("lightbox");
    if (!overlay || !overlayStack.length) return false;
    return overlayStack[overlayStack.length - 1].el === overlay;
  }

  function lbArmSwipeGuard() {
    lb.swipeGuard = true;
    if (lb.swipeGuardTimer) root.clearTimeout(lb.swipeGuardTimer);
    lb.swipeGuardTimer = root.setTimeout(function () {
      lb.swipeGuard = false;
      lb.swipeGuardTimer = null;
    }, LB_SWIPE_GUARD_MS);
  }

  /* 滑动后若指针抬起在相框外，浏览器可能补发一次落在遮罩根上的 click；吞掉它避免误关 */
  function lbOnClickCapture(event) {
    if (!lb.swipeGuard) return;
    var target = event.target;
    if (target && target.id === "lightbox") {
      lb.swipeGuard = false;
      if (typeof event.stopPropagation === "function") event.stopPropagation();
      if (typeof event.preventDefault === "function") event.preventDefault();
    }
  }

  /* 背景：当前照片的缩略图放大模糊铺底，双图层交替交叉淡入。旧层保持 .is-on
     直到新图 onload，避免切页闪空；同一 URL 已在激活层时跳过；关闭 / 无图清空，
     过期请求号或已关闭时的回调直接丢弃。 */
  function lbBackdropNodes() {
    var doc = getDoc();
    if (!doc) return null;
    var a = doc.getElementById("lbBackdropA");
    var b = doc.getElementById("lbBackdropB");
    if (!a || !b) return null;
    return { a: a, b: b };
  }

  function lbClearBackdrop() {
    lb.backdropRequest += 1;
    lb.backdropSlot = -1;
    var nodes = lbBackdropNodes();
    if (!nodes) return;
    [nodes.a, nodes.b].forEach(function (node) {
      node.classList.remove("is-on");
      if (node.removeAttribute) node.removeAttribute("src");
      node.onload = null;
      node.onerror = null;
    });
  }

  function lbSetBackdrop(mediaId) {
    var nodes = lbBackdropNodes();
    if (!nodes) return;
    var request = (lb.backdropRequest += 1);
    if (!mediaId || typeof lb.getThumbUrl !== "function") {
      nodes.a.classList.remove("is-on");
      nodes.b.classList.remove("is-on");
      lb.backdropSlot = -1;
      return;
    }
    Promise.resolve().then(function () { return lb.getThumbUrl(mediaId); }).then(function (url) {
      if (request !== lb.backdropRequest || !lb.isOpen || !url) return;
      var active = lb.backdropSlot === 0 ? nodes.a : (lb.backdropSlot === 1 ? nodes.b : null);
      var activeSrc = active && active.getAttribute ? active.getAttribute("src") : "";
      if (active && activeSrc === url) return;
      var nextIsA = active !== nodes.a;
      var next = nextIsA ? nodes.a : nodes.b;
      var nextSlot = nextIsA ? 0 : 1;
      var prev = active;
      function reveal() {
        if (request !== lb.backdropRequest || !lb.isOpen) return;
        if (next.onload === reveal) next.onload = null;
        next.classList.add("is-on");
        if (prev && prev !== next) prev.classList.remove("is-on");
        lb.backdropSlot = nextSlot;
      }
      /* 该图层之前已加载过同一张缩略图：可直接交叉淡入，无需等待再次 onload */
      if (next.getAttribute && next.getAttribute("src") === url) {
        reveal();
        return;
      }
      next.onload = reveal;
      next.onerror = function () { if (next.onload === reveal) next.onload = null; };
      next.src = url;
      if (next.complete && next.naturalWidth > 0) reveal();
    }).catch(function () {});
  }

  function lbApplySrc(token, url, isFull) {
    if (token !== lb.token || !lb.isOpen || !url) return false;
    var img = lb.img || lbById("lbImg");
    if (!img) return false;
    lb.desiredSrc = url;
    lb.desiredIsFull = Boolean(isFull);
    if (isFull) lb.fullApplied = true;
    var current = img.getAttribute("src") || "";
    if (current === url && img.complete && img.naturalWidth > 0) {
      img.classList.add("is-ready");
      if (isFull) lbHideSpinner();
      return true;
    }
    /* 缩略图已显示时，原图先离屏解码完成再替换，避免闪白或跳尺寸 */
    if (isFull && current && current !== url) {
      var PreloadImg = typeof root.Image === "function" ? root.Image : null;
      if (PreloadImg) {
        var pre = new PreloadImg();
        pre.onload = function () {
          if (token !== lb.token || !lb.isOpen || lb.desiredSrc !== url) return;
          img.src = url;
          img.classList.add("is-ready");
          lbHideSpinner();
        };
        pre.src = url;
        return true;
      }
    }
    /* 同一地址但上次解码失败时先移除再设置，强制重新加载 */
    if (current === url) img.removeAttribute("src");
    img.src = url;
    return true;
  }

  function lbOnImageLoad() {
    if (!lb.isOpen) return;
    var img = lb.img || lbById("lbImg");
    if (!img) return;
    var src = img.getAttribute("src") || "";
    if (!src || src !== lb.desiredSrc) return;
    img.classList.add("is-ready");
    if (lb.desiredIsFull) lbHideSpinner();
  }

  function lbOnImageError() {
    if (!lb.isOpen) return;
    var img = lb.img || lbById("lbImg");
    if (!img) return;
    var src = img.getAttribute("src") || "";
    if (!src || src !== lb.desiredSrc) return;
    if (lb.desiredIsFull) lbHideSpinner();
  }

  function lbFinishLoading(token) {
    if (token !== lb.token || !lb.isOpen) return;
    lbHideSpinner();
  }

  function lbPreloadNeighbors(index) {
    var n = lb.items.length;
    if (n < 2) return;
    var offsets = [n - 1, 1];
    var seen = {};
    for (var i = 0; i < offsets.length; i += 1) {
      var idx = (index + offsets[i]) % n;
      if (idx === index) continue;
      var item = lb.items[idx];
      var mediaId = item && item.mediaId;
      if (!mediaId || seen[mediaId]) continue;
      seen[mediaId] = true;
      if (typeof lb.getThumbUrl === "function") {
        try {
          var thumb = lb.getThumbUrl(mediaId);
          if (thumb && typeof thumb.catch === "function") thumb.catch(function () {});
        } catch (error) { /* 预取失败静默 */ }
      }
      if (typeof lb.getFullUrl === "function") {
        try {
          var started = lb.getFullUrl(mediaId);
          if (started && typeof started.catch === "function") started.catch(function () {});
        } catch (error) { /* 预取失败静默 */ }
      }
    }
  }

  function lbShowItem(index) {
    var doc = getDoc();
    if (!doc) return;
    var n = lb.items.length;
    if (!n) return;
    index = ((index % n) + n) % n;
    lb.index = index;
    var token = (lb.token += 1);
    var item = lb.items[index] || {};
    var record = item.record || {};

    var title = item.title || record.title || "成长照片";
    var meta = item.meta || "";
    var bodyText = record.content == null ? "" : String(record.content).trim();
    var tags = Array.isArray(record.tags) ? record.tags : [];

    lbSetText(lbById("lbTitle"), title);
    lbSetText(lbById("lbMeta"), meta);
    lbSetText(lbById("lbCount"), (index + 1) + " / " + n);

    var bodyEl = lbById("lbBody");
    if (bodyEl) {
      bodyEl.textContent = bodyText;
      bodyEl.classList.toggle("hidden", !bodyText);
      bodyEl.scrollTop = 0;
    }

    var tagsEl = lbById("lbTags");
    if (tagsEl) {
      tagsEl.textContent = "";
      var tagCount = 0;
      for (var i = 0; i < tags.length; i += 1) {
        var tagText = tags[i] == null ? "" : String(tags[i]).trim();
        if (!tagText) continue;
        var chip = doc.createElement("span");
        chip.className = "tag";
        chip.textContent = tagText;
        tagsEl.appendChild(chip);
        tagCount += 1;
      }
      tagsEl.classList.toggle("hidden", tagCount === 0);
    }

    var caption = lb.caption || doc.querySelector("#lightbox .lb-caption");
    if (caption) caption.scrollTop = 0;

    var img = lb.img || doc.getElementById("lbImg");
    if (img) {
      img.alt = title;
      img.classList.remove("is-ready");
      img.removeAttribute("src");
    }
    lb.desiredSrc = "";
    lb.desiredIsFull = false;
    lb.fullApplied = false;
    lbShowSpinner();

    var prevBtn = doc.getElementById("lbPrev");
    var nextBtn = doc.getElementById("lbNext");
    if (prevBtn) prevBtn.classList.toggle("hidden", n <= 1);
    if (nextBtn) nextBtn.classList.toggle("hidden", n <= 1);

    var mediaId = item.mediaId;
    if (mediaId) {
      if (typeof lb.getThumbUrl === "function") {
        Promise.resolve().then(function () { return lb.getThumbUrl(mediaId); }).then(function (url) {
          if (token !== lb.token || !lb.isOpen || lb.fullApplied) return;
          if (url) lbApplySrc(token, url, false);
        }).catch(function () {});
      }
      if (typeof lb.getFullUrl === "function") {
        Promise.resolve().then(function () { return lb.getFullUrl(mediaId); }).then(function (url) {
          if (token !== lb.token || !lb.isOpen) return;
          if (url) lbApplySrc(token, url, true);
          else lbFinishLoading(token);
        }).catch(function () {
          lbFinishLoading(token);
        });
      } else {
        lbFinishLoading(token);
      }
    } else {
      lbFinishLoading(token);
    }

    lbPreloadNeighbors(index);
  }

  function lbStep(delta) {
    var n = lb.items.length;
    if (!lb.isOpen || n < 2) return;
    lbShowItem(lb.index + delta);
  }

  function lbOnKeydown(event) {
    if (!lb.isOpen || !lbIsTopmost()) return;
    var key = event.key;
    if (key !== "ArrowLeft" && key !== "ArrowRight") return;
    var doc = getDoc();
    if (doc && lbIsEditable(doc.activeElement)) return;
    if (typeof event.preventDefault === "function") event.preventDefault();
    lbStep(key === "ArrowRight" ? 1 : -1);
  }

  function lbBindSwipe(frame) {
    var doc = getDoc();
    if (!doc) return;
    var start = null;
    frame.addEventListener("pointerdown", function (event) {
      if (!lb.isOpen) return;
      if (event.pointerType === "mouse" && typeof event.button === "number" && event.button !== 0) return;
      start = {
        id: event.pointerId,
        x: typeof event.clientX === "number" ? event.clientX : 0,
        y: typeof event.clientY === "number" ? event.clientY : 0
      };
      try {
        if (typeof frame.setPointerCapture === "function") frame.setPointerCapture(event.pointerId);
      } catch (error) { /* 合成事件的 pointerId 不是活动指针，忽略 */ }
    });
    doc.addEventListener("pointerup", function (event) {
      if (!start || event.pointerId !== start.id) return;
      var dx = (typeof event.clientX === "number" ? event.clientX : 0) - start.x;
      var dy = (typeof event.clientY === "number" ? event.clientY : 0) - start.y;
      var pointerId = start.id;
      start = null;
      try {
        if (typeof frame.hasPointerCapture === "function" && frame.hasPointerCapture(pointerId)) {
          frame.releasePointerCapture(pointerId);
        }
      } catch (error) { /* 忽略 */ }
      if (!lb.isOpen) return;
      if (Math.abs(dx) <= LB_SWIPE_MIN || Math.abs(dx) <= Math.abs(dy)) return;
      lbArmSwipeGuard();
      lbStep(dx < 0 ? 1 : -1);
    });
    doc.addEventListener("pointercancel", function (event) {
      if (!start) return;
      if (event && typeof event.pointerId === "number" && event.pointerId !== start.id) return;
      start = null;
    });
  }

  function onLightboxClosed(overlay) {
    if (!overlay || overlay.id !== "lightbox") return;
    lb.isOpen = false;
    lb.token += 1;
    lb.items = [];
    lb.index = 0;
    lb.desiredSrc = "";
    lb.desiredIsFull = false;
    lb.fullApplied = false;
    lb.swipeGuard = false;
    if (lb.swipeGuardTimer) {
      root.clearTimeout(lb.swipeGuardTimer);
      lb.swipeGuardTimer = null;
    }
    lbClearBackdrop();
    var doc = getDoc();
    if (!doc) return;
    var img = lb.img || doc.getElementById("lbImg");
    if (img) {
      img.classList.remove("is-ready");
      img.removeAttribute("src");
      img.alt = "";
    }
    var spinner = doc.getElementById("lbSpinner");
    if (spinner) spinner.classList.remove("hidden");
    ["lbTitle", "lbMeta", "lbBody", "lbCount"].forEach(function (id) {
      var node = doc.getElementById(id);
      if (node) node.textContent = "";
    });
    var bodyEl = doc.getElementById("lbBody");
    if (bodyEl) bodyEl.classList.add("hidden");
    var tagsEl = doc.getElementById("lbTags");
    if (tagsEl) {
      tagsEl.textContent = "";
      tagsEl.classList.add("hidden");
    }
    var caption = lb.caption || doc.querySelector("#lightbox .lb-caption");
    if (caption) caption.scrollTop = 0;
  }

  function initLightbox(deps) {
    var options = deps || {};
    if (typeof options.getThumbUrl === "function") lb.getThumbUrl = options.getThumbUrl;
    if (typeof options.getFullUrl === "function") lb.getFullUrl = options.getFullUrl;
    var doc = getDoc();
    if (!doc) return;
    var overlay = doc.getElementById("lightbox");
    if (!overlay || lb.bound) return;
    lb.bound = true;
    lb.img = doc.getElementById("lbImg");
    lb.caption = overlay.querySelector(".lb-caption");
    overlay.addEventListener("click", lbOnClickCapture, true);
    if (lb.img) {
      lb.img.addEventListener("load", lbOnImageLoad);
      lb.img.addEventListener("error", lbOnImageError);
    }
    var prevBtn = doc.getElementById("lbPrev");
    if (prevBtn) {
      prevBtn.addEventListener("click", function (event) {
        if (event) event.preventDefault();
        lbStep(-1);
      });
    }
    var nextBtn = doc.getElementById("lbNext");
    if (nextBtn) {
      nextBtn.addEventListener("click", function (event) {
        if (event) event.preventDefault();
        lbStep(1);
      });
    }
    var frame = doc.getElementById("lbFrame");
    if (frame) lbBindSwipe(frame);
    doc.addEventListener("keydown", lbOnKeydown);
  }

  function currentLightboxMediaId() {
    if (!lb.isOpen || !lb.items || !lb.items.length) return "";
    var item = lb.items[lb.index];
    return item && item.mediaId ? item.mediaId : "";
  }

  function openLightbox(items, startIndex, opener) {
    var doc = getDoc();
    if (!doc) return;
    var overlay = doc.getElementById("lightbox");
    if (!overlay) return;
    var list = Array.isArray(items) ? items.filter(Boolean) : [];
    if (!list.length) return;
    var n = list.length;
    var idx = typeof startIndex === "number" && isFinite(startIndex) ? Math.floor(startIndex) : 0;
    idx = ((idx % n) + n) % n;
    lb.items = list;
    lb.index = idx;
    lb.isOpen = true;
    openOverlay(overlay, opener && opener.nodeType === 1 ? opener : undefined);
    lbShowItem(idx);
    /* 浮层已显示且当前条目已就位后，从触发缩略图飞入相框（opener 非元素时内部跳过） */
    if (opener && opener.nodeType === 1) lightboxMotion("lightboxFlyIn", opener);
  }

  root.FootprintsUI = root.FootprintsUI || {};
  root.FootprintsUI.toast = toast;
  root.FootprintsUI.openOverlay = openOverlay;
  root.FootprintsUI.closeOverlay = closeOverlay;
  root.FootprintsUI.initOverlays = initOverlays;
  root.FootprintsUI.showDragOverlay = showDragOverlay;
  root.FootprintsUI.initLightbox = initLightbox;
  root.FootprintsUI.openLightbox = openLightbox;
  root.FootprintsUI.currentLightboxMediaId = currentLightboxMediaId;
})(typeof window !== "undefined" ? window : globalThis);
