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
     点击空白处不退出；点击照片或放大按钮打开 #lbZoom 放大查看层
     （滚轮 / 双指缩放、拖动平移、双击切换，Esc 先退出放大再退出观片器）。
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
  /* 浮层关闭回调：id -> 处理函数数组，closeOverlay 时逐个调用 */
  var overlayCloseHandlers = Object.create(null);

  function onOverlayClose(id, handler) {
    if (typeof id !== "string" || !id || typeof handler !== "function") return;
    var list = overlayCloseHandlers[id];
    if (!list) {
      list = [];
      overlayCloseHandlers[id] = list;
    }
    if (list.indexOf(handler) === -1) list.push(handler);
  }

  function runOverlayCloseHandlers(overlayEl) {
    var id = overlayEl && overlayEl.id;
    if (!id) return;
    var list = overlayCloseHandlers[id];
    if (!list || !list.length) return;
    var snapshot = list.slice();
    for (var i = 0; i < snapshot.length; i += 1) {
      try { snapshot[i](overlayEl); } catch (error) { /* 忽略单个回调异常 */ }
    }
  }

  function getDoc() {
    return root.document || null;
  }

  /* 平滑滚动锁（Lenis）：motion.js 未加载 / 未创建 Lenis 时静默跳过，
     仅依赖现有 CSS .overlay-open 的 overflow: hidden */
  function lockMotionScroll(locked) {
    var motion = root.FootprintsMotion;
    if (motion && typeof motion.lockScroll === "function") motion.lockScroll(!!locked);
  }

  /* 观片器动效（装饰层）：motion.js 未加载 / 未就绪时静默跳过。飞出必须在
     移除 .open 之前调用，克隆才能从当前目标（书页照片或 #lbImg）矩形起飞。 */
  function lightboxMotion(name, a, b) {
    var motion = root.FootprintsMotion;
    if (motion && typeof motion[name] === "function") return motion[name](a, b);
    return undefined;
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
    /* 观片器关闭前先从相框飞回触发缩略图（#lightbox 此时仍可见）；书本模式传入
       当前书页 img 作为起飞源（翻过页后逐页不同） */
    if (entry.el.id === "lightbox") lightboxMotion("lightboxFlyOut", entry.el, lbCurrentBookTarget());
    entry.el.classList.remove("open");
    entry.el.setAttribute("aria-hidden", "true");
    onLightboxClosed(entry.el);
    runOverlayCloseHandlers(entry.el);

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
      if (top.id === "lightbox" && lbCloseZoom()) {
        if (typeof event.preventDefault === "function") event.preventDefault();
        return;
      }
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
     - ←/→ 循环切图（焦点在输入控件时不拦截）；在 #lbFrame / 书页上
       pointerdown/pointerup 水平位移 > 40px 切图。
     - 轻点照片（位移不超过 10px）或点 #lbZoomOpen 打开 #lbZoom 放大查看层；
       放大层内支持滚轮 / 双指缩放、拖动平移、双击切换，Esc 先退出放大。
     - 关闭（#lbClose / Esc）由 initOverlays 走 closeOverlay，
       经 onLightboxClosed 复位状态并清空说明卡文本。 */
  var LB_SWIPE_MIN = 40;
  var LB_SWIPE_GUARD_MS = 400;
  var LB_TAP_SLOP = 10;
  var LB_TAP_MAX_MS = 350;
  var LB_DOUBLE_TAP_MS = 350;
  var LB_DOUBLE_TAP_DIST = 40;
  var LB_ZOOM_MIN = 1;
  var LB_ZOOM_MAX = 4;
  var LB_ZOOM_DOUBLE = 2.5;
  var LB_BACKDROP_FADE_MS = 600;
  var LB_BOOK_CROSSFADE_MS = 280;
  var LB_BOOK_SWIPE_MIN = 36;
  var LB_BOOK_CANVAS_MS = 800;
  var LB_BOOK_CANVAS_DPR_MAX = 2;
  var LB_BOOK_CANVAS_FALLBACK_W = 320;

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
    book: null,
    bookDrag: null,
    saveBusy: false
  };

  var lbZoomState = {
    open: false,
    token: 0,
    scale: 1,
    tx: 0,
    ty: 0,
    fitW: 0,
    fitH: 0,
    pointers: {},
    pinch: null,
    pan: null,
    lastTap: null,
    restoreFocus: null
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

  function lbBackdropClearTimer(node) {
    if (!node || !node.lbHideTimer) return;
    try { if (typeof root.clearTimeout === "function") root.clearTimeout(node.lbHideTimer); } catch (error) { /* 忽略 */ }
    node.lbHideTimer = null;
  }

  function lbClearBackdrop() {
    lb.backdropRequest += 1;
    lb.backdropSlot = -1;
    var nodes = lbBackdropNodes();
    if (!nodes) return;
    [nodes.a, nodes.b].forEach(function (node) {
      lbBackdropClearTimer(node);
      node.classList.remove("is-on");
      if (node.removeAttribute) node.removeAttribute("src");
      if (node.style) node.style.zIndex = "";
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
        /* 新层压在上层淡入，旧层保持不透明垫底，避免两层同时半透明造成背景亮暗闪烁 */
        if (next.style) next.style.zIndex = "2";
        if (prev && prev !== next && prev.style) prev.style.zIndex = "1";
        lbBackdropClearTimer(next);
        next.classList.add("is-on");
        if (prev && prev !== next) {
          lbBackdropClearTimer(prev);
          if (typeof root.setTimeout === "function") {
            prev.lbHideTimer = root.setTimeout(function () {
              prev.lbHideTimer = null;
              prev.classList.remove("is-on");
            }, LB_BACKDROP_FADE_MS);
          } else {
            prev.classList.remove("is-on");
          }
        }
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

  /* 说明卡 / 计数 / 翻页按钮 / 模糊背景：旧观片器与 StPageFlip 书本模式共用 */
  function lbRenderMeta(index) {
    var doc = getDoc();
    if (!doc) return null;
    var n = lb.items.length;
    if (!n) return null;
    var item = lb.items[index] || {};
    var record = item.record || {};
    var title = item.title || record.title || "成长照片";
    var meta = item.meta || "";
    var bodyText = record.content == null ? "" : String(record.content).trim();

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
      var rawTags = Array.isArray(record.tags) ? record.tags : [];
      var seenTags = Object.create(null);
      var shownTags = 0;
      for (var t = 0; t < rawTags.length; t += 1) {
        var tag = rawTags[t] === null || typeof rawTags[t] === "undefined" ? "" : String(rawTags[t]).trim();
        if (!tag || seenTags[tag]) continue;
        seenTags[tag] = true;
        var chip = doc.createElement("span");
        chip.className = "lb-tag";
        chip.textContent = tag;
        tagsEl.appendChild(chip);
        shownTags += 1;
      }
      tagsEl.classList.toggle("hidden", shownTags === 0);
    }
    var caption = lb.caption || doc.querySelector("#lightbox .lb-caption");
    if (caption) caption.scrollTop = 0;

    var editBtn = lbById("lbEditRecord");
    if (editBtn) {
      var recordId = record.id === undefined || record.id === null ? "" : String(record.id);
      editBtn.setAttribute("data-record-id", recordId);
      editBtn.classList.toggle("hidden", !recordId);
    }

    lbSetBackdrop(item.mediaId);
    return { item: item, title: title, mediaId: item.mediaId ? String(item.mediaId) : "" };
  }

  function lbApplyItem(index, token) {
    var doc = getDoc();
    if (!doc) return;
    var metaInfo = lbRenderMeta(index);
    if (!metaInfo) return;
    var title = metaInfo.title;
    var mediaId = metaInfo.mediaId;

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

  /* 旧观片器（回退模式 / 单张照片）：立即切换到第 index 张 */
  function lbShowItem(index) {
    var doc = getDoc();
    if (!doc) return;
    var n = lb.items.length;
    if (!n) return;
    index = ((index % n) + n) % n;
    lb.index = index;
    var token = (lb.token += 1);
    lbApplyItem(index, token);
  }

  /* ── StPageFlip 书本模式 ────────────────────────────────────────
     外部 page-flip 脚本可用、非 reduced-motion 且照片 ≥ 2 张时启用：用 StPageFlip
     单页竖屏 HTML 模式接管书页翻折 / 拖动 / 角标手势；说明卡、模糊背景、计数与
     删除逻辑仍由本模块同步。缩略图先铺页，原图预热解码后静默替换。 ── */
  /* 安卓 / 微信内置浏览器（XWeb）：StPageFlip 软页依赖逐帧 DOM clip-path，
     在 XWeb 上会出现整页消失 / 错位闪跳，改用 Canvas 2D 绘制等效软页卷页 */
  function lbUseCanvasBook() {
    if (lb.items.length < 2) return false;
    if (typeof root.matchMedia === "function") {
      try {
        if (root.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
      } catch (error) { /* 忽略 */ }
    }
    var ua = (root.navigator && root.navigator.userAgent) || "";
    return /Android/i.test(ua);
  }

  function lbUseBookMode() {
    if (typeof root.matchMedia === "function") {
      try {
        if (root.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
      } catch (error) { /* 忽略 */ }
    }
    if (lb.items.length < 2) return false;
    if (lbUseCanvasBook()) return true;
    if (!root.St || typeof root.St.PageFlip !== "function") return false;
    return true;
  }

  /* StPageFlip 的 render.start() 启动的 rAF 循环不会被 destroy() 停止：在
     loadFromHTML 同步窗口里临时拦截 rAF，把它的自循环包装成受 state.alive
     守卫的版本；关闭时 alive=false 即停（不影响 GSAP / Lenis 等其它回调）。 */
  function lbLoadBookWithRafGuard(state, start) {
    var raf = root.requestAnimationFrame;
    if (typeof raf !== "function") { start(); return; }
    var prev = raf;
    var entries = [];
    function lookup(fn) {
      for (var i = 0; i < entries.length; i += 1) {
        if (entries[i][0] === fn) return entries[i][1];
      }
      return null;
    }
    function wrap(fn) {
      var existing = lookup(fn);
      if (existing) return existing;
      var guard = function (time) {
        if (!state.alive) return;
        var current = root.requestAnimationFrame;
        root.requestAnimationFrame = function (next) {
          if (next === fn) return prev.call(root, guard);
          return current ? current.call(root, next) : prev.call(root, next);
        };
        try { fn(time); } finally { root.requestAnimationFrame = current; }
      };
      entries.push([fn, guard]);
      return guard;
    }
    root.requestAnimationFrame = function (fn) { return prev.call(root, wrap(fn)); };
    try { start(); } finally { root.requestAnimationFrame = prev; }
  }

  /* StPageFlip 2.0.7 在 portrait 单页模式下 flipPrev 会错误地把上一页放在离屏左半页
     翻转（当前页保持不动后硬切）。修正方式：
     1) 向前翻改为「镜像正翻」——临时把上一页放到下一页槽位，给书本容器加
        is-prev-mirror（scaleX(-1)，页内装裱层再 scaleX(-1) 保持照片正向），
        调用 flipNext 后屏幕上的卷页方向即镜像为从左往右；翻完复原页码与槽位；
     2) 禁掉库内 portrait BACK 的慢速拖拽折页（几何同样错误），快速右滑仍由
        UI 调 flipPrev → 本函数完成镜像翻页。 */
  function lbBookPrevRestore(state, rec, silent) {
    var book = state && state.book;
    if (!rec) return;
    if (rec.timer != null) {
      try { if (typeof root.clearTimeout === "function") root.clearTimeout(rec.timer); } catch (error) { /* 忽略 */ }
      rec.timer = null;
    }
    if (state && state.prevFlip === rec) state.prevFlip = null;
    if (state && state.wrap && state.wrap.classList) state.wrap.classList.remove("is-prev-mirror");
    var pages = book && book.pages;
    if (pages && Array.isArray(pages.pages)) {
      if (rec.hasNextSlot) pages.pages[rec.current + 1] = rec.displaced;
      else if (pages.pages.length > rec.pageCount) pages.pages.length = rec.pageCount;
    }
    if (rec.appendedSpread && pages && Array.isArray(pages.portraitSpread) && pages.portraitSpread.length) {
      pages.portraitSpread.pop();
    }
    if (silent && pages) {
      pages.currentSpreadIndex = rec.current;
      pages.currentPageIndex = rec.current;
    }
  }

  function lbBookFlipPrevMirrored(state, corner) {
    if (!state || !state.alive || lb.book !== state) return false;
    var book = state.book;
    if (!book) return false;
    var pages = book && book.pages;
    if (!pages || !Array.isArray(pages.pages) || typeof book.flipNext !== "function") return false;
    if (state.prevFlip) return true;
    var n = pages.pages.length;
    var current = typeof book.getCurrentPageIndex === "function" ? book.getCurrentPageIndex() : lb.index;
    current = Number(current);
    if (!isFinite(current)) current = lb.index;
    current = Math.floor(current);
    if (current <= 0 || current >= n) return false;
    var target = current - 1;
    var wrap = state.wrap;
    if (!wrap || !wrap.classList) return false;
    var hasNextSlot = current + 1 < n;
    var rec = {
      current: current,
      target: target,
      hasNextSlot: hasNextSlot,
      displaced: hasNextSlot ? pages.pages[current + 1] : undefined,
      appendedSpread: false,
      pageCount: n,
      timer: null
    };
    pages.pages[current + 1] = pages.pages[target];
    if (!hasNextSlot && Array.isArray(pages.portraitSpread)) {
      pages.portraitSpread.push([current + 1]);
      rec.appendedSpread = true;
    }
    state.prevFlip = rec;
    wrap.classList.add("is-prev-mirror");
    var ok = false;
    try {
      book.flipNext(corner);
      ok = true;
    } catch (error) {
      ok = false;
    }
    if (!ok) {
      lbBookPrevRestore(state, rec, true);
      return false;
    }
    if (typeof root.setTimeout === "function") {
      rec.timer = root.setTimeout(function () {
        rec.timer = null;
        if (state.alive && lb.book === state && state.prevFlip === rec) lbBookPrevRestore(state, rec, true);
      }, 1600);
    }
    return true;
  }

  function lbSetupBookPrevMirror(state, book) {
    if (!book) return;
    var pages = book.pages;
    if (pages && typeof pages.getFlippingPage === "function") {
      var origGetFlipping = pages.getFlippingPage;
      pages.getFlippingPage = function (direction) {
        if (direction === 1 && this.render && typeof this.render.getOrientation === "function" && this.render.getOrientation() === "portrait") {
          throw new Error("lb: portrait back fold uses mirrored next");
        }
        return origGetFlipping.call(this, direction);
      };
    }
    if (typeof book.flipPrev === "function") {
      var origFlipPrev = book.flipPrev;
      book.flipPrev = function (corner) {
        var pagesNow = book.pages;
        if (!pagesNow || !Array.isArray(pagesNow.pages) || typeof book.flipNext !== "function") {
          return origFlipPrev.call(book, corner);
        }
        return lbBookFlipPrevMirrored(state, corner);
      };
    }
  }

  /* ── 翻页临时副本预热 ──────────────────────────────────────────
     StPageFlip HTML 模式正向翻页会 cloneNode 当前页作临时副本再逐帧写 clip-path；
     微信内置浏览器（Android XWeb）里刚克隆的 <img> 往往要重新解码，翻页瞬间照片
     区域会闪白/短暂消失。这里让页对象保留临时副本并隐藏（display:none），当前页
     图片一就绪就预建副本并对其图片 decode()，翻页时直接复用已解码副本，不再在
     翻页瞬间克隆/解码。 */
  function lbBookPageObjects(book) {
    var collection = book && book.pages;
    if (collection && Array.isArray(collection.pages)) return collection.pages;
    if (Array.isArray(collection)) return collection;
    return null;
  }

  function lbInstallBookCopyCache(book) {
    var pages = lbBookPageObjects(book);
    if (!pages) return;
    for (var i = 0; i < pages.length; i += 1) {
      var page = pages[i];
      if (!page || page.__lbCopyCache || typeof page.hideTemporaryCopy !== "function") continue;
      page.__lbCopyCache = true;
      page.hideTemporaryCopy = function () {
        if (!this.temporaryCopy) return;
        var el = this.copiedElement;
        if (el && el.style && el.style.display !== "none") {
          try { el.style.cssText = "display: none"; } catch (error) { /* 忽略 */ }
        }
      };
    }
  }

  function lbDropBookCopy(page) {
    if (!page) return;
    var el = page.copiedElement;
    if (el && el.parentNode && typeof el.parentNode.removeChild === "function") {
      try { el.parentNode.removeChild(el); } catch (error) { /* 忽略 */ }
    }
    page.copiedElement = null;
    page.temporaryCopy = null;
    page.__lbCopySrc = "";
  }

  function lbWarmBookCopy(state, index) {
    if (!state || !state.alive || lb.book !== state) return;
    if (index !== lb.index) return;
    var book = state.book;
    if (!book) return;
    if (typeof book.getState === "function") {
      try {
        if (book.getState() !== "read") return;
      } catch (error) { /* 忽略 */ }
    }
    var pages = lbBookPageObjects(book);
    var entry = state.entries[index];
    if (!pages || !pages[index] || !entry || !entry.base) return;
    var page = pages[index];
    if (typeof page.newTemporaryCopy !== "function") return;
    if (!page.element || !page.element.parentNode) return;
    var base = entry.base;
    var src = base.getAttribute("src") || "";
    if (!src || base.getAttribute("data-shown") === null) return;
    if (page.temporaryCopy && page.__lbCopySrc === src) return;
    for (var i = 0; i < pages.length; i += 1) {
      if (i !== index && pages[i] && pages[i].temporaryCopy) lbDropBookCopy(pages[i]);
    }
    if (page.temporaryCopy) lbDropBookCopy(page);
    var copy;
    try {
      copy = page.newTemporaryCopy();
    } catch (error) {
      return;
    }
    page.__lbCopySrc = src;
    var el = page.copiedElement || (copy && typeof copy.getElement === "function" ? copy.getElement() : null);
    if (!el) return;
    if (el.style && el.style.display !== "none") el.style.cssText = "display: none";
    var imgs = typeof el.querySelectorAll === "function" ? el.querySelectorAll("img") : [];
    for (var k = 0; k < imgs.length; k += 1) {
      var im = imgs[k];
      if (!im || !im.getAttribute || !im.getAttribute("src")) continue;
      if (typeof im.decode === "function") {
        try { im.decode().catch(function () {}); } catch (error) { /* 忽略 */ }
      }
    }
  }

  function lbDeferWarmBookCopy(state, index) {
    if (typeof root.setTimeout !== "function") return;
    root.setTimeout(function () {
      if (!state || !state.alive || lb.book !== state) return;
      lbWarmBookCopy(state, index);
    }, 0);
  }

  function lbDestroyBook() {
    var state = lb.book;
    lb.book = null;
    if (!state) return;
    state.alive = false;
    state.busy = false;
    if (state.flip) {
      var flipRaf = state.flip.raf;
      state.flip.raf = null;
      if (flipRaf != null && typeof root.cancelAnimationFrame === "function") {
        try { root.cancelAnimationFrame(flipRaf); } catch (error) { /* 忽略 */ }
      }
      state.flip = null;
    }
    if (state.resizeHandler && typeof root.removeEventListener === "function") {
      try { root.removeEventListener("resize", state.resizeHandler); } catch (error) { /* 忽略 */ }
      state.resizeHandler = null;
    }
    if (state.resizeObserver) {
      try {
        if (typeof state.resizeObserver.disconnect === "function") state.resizeObserver.disconnect();
      } catch (error) { /* 忽略 */ }
      state.resizeObserver = null;
    }
    if (Array.isArray(state.entries)) {
      for (var e = 0; e < state.entries.length; e += 1) {
        var entry = state.entries[e];
        if (!entry) continue;
        if (entry.crossfadeTimer) {
          try { if (typeof root.clearTimeout === "function") root.clearTimeout(entry.crossfadeTimer); } catch (error) { /* 忽略 */ }
          entry.crossfadeTimer = null;
        }
        lbCanvasDropSnapshot(entry);
        lbClearBookLayer(entry.overlay);
        lbClearBookLayer(entry.base);
      }
    }
    try {
      if (state.book && typeof state.book.destroy === "function") state.book.destroy();
    } catch (error) { /* 忽略 */ }
    if (state.canvasEl && state.canvasEl.classList) state.canvasEl.classList.remove("is-on");
    state.ctx = null;
    state.canvasEl = null;
    var host = state.host;
    if (host && host.parentNode && typeof host.parentNode.removeChild === "function") {
      try { host.parentNode.removeChild(host); } catch (error) { /* 忽略 */ }
    }
    var wrap = state.wrap || lbById("lbBookWrap");
    if (wrap) wrap.classList.add("hidden");
    var frame = state.frame || lbById("lbFrame");
    if (frame) frame.classList.remove("hidden");
  }

  function lbClearBookLayer(img) {
    if (!img) return;
    img.onload = null;
    img.onerror = null;
    if (typeof img.removeAttribute === "function") {
      img.removeAttribute("data-shown");
      img.removeAttribute("src");
    }
  }

  function lbBookLayerDecode(img, done) {
    if (img && typeof img.decode === "function") {
      try {
        img.decode().then(done, done);
        return;
      } catch (error) { /* decode 不可用时按 load 直接展示 */ }
    }
    done();
  }

  /* 图片落层：等 load + decode 完再回调显示，避免解码期间露白/闪动 */
  function lbLoadBookLayer(state, img, url, onReady, onFail) {
    if (!img) return;
    function ready() {
      if (!state.alive || lb.book !== state) return;
      if (typeof onReady === "function") onReady();
    }
    img.onload = function () { lbBookLayerDecode(img, ready); };
    img.onerror = function () {
      if (!state.alive || lb.book !== state) return;
      if (typeof onFail === "function") onFail();
    };
    if (typeof img.getAttribute === "function" && img.getAttribute("src") === url) {
      if (img.complete && img.naturalWidth > 0) ready();
      return;
    }
    img.src = url;
  }

  function lbLoadBookPage(state, index, options) {
    if (!state || !state.alive || lb.book !== state) return;
    var entry = state.entries[index];
    if (!entry || !entry.mediaId || !entry.base) return;
    var wantFull = !options || options.full !== false;

    if (!entry.thumbRequested) {
      entry.thumbRequested = true;
      Promise.resolve().then(function () {
        return typeof lb.getThumbUrl === "function" ? lb.getThumbUrl(entry.mediaId) : "";
      }).then(function (url) {
        if (!state.alive || lb.book !== state || !url) return;
        entry.thumbUrl = String(url);
        var base = entry.base;
        if (entry.thumbShown || entry.fullShown || entry.img !== base) return;
        if (base.getAttribute("src")) return;
        lbLoadBookLayer(state, base, entry.thumbUrl, function () {
          if (entry.thumbShown || entry.fullShown || entry.img !== base) return;
          entry.thumbShown = true;
          base.setAttribute("data-shown", "1");
          if (entry.mount) entry.mount.classList.remove("is-loading");
          lbWarmBookCopy(state, index);
          lbCanvasEntryChanged(state, index);
        }, function () { /* 缩略图失败时等原图兜底 */ });
      }).catch(function () { /* 静默 */ });
    }

    if (wantFull && !entry.fullRequested && typeof lb.getFullUrl === "function") {
      entry.fullRequested = true;
      Promise.resolve().then(function () { return lb.getFullUrl(entry.mediaId); }).then(function (url) {
        if (!state.alive || lb.book !== state || !url) return;
        entry.fullUrl = String(url);
        if (entry.fullShown || !entry.base) return;
        var base = entry.base;
        var overlay = entry.overlay;

        function showOnBase() {
          lbLoadBookLayer(state, base, entry.fullUrl, function () {
            if (entry.fullShown) return;
            entry.fullShown = true;
            entry.thumbShown = false;
            base.setAttribute("data-shown", "1");
            if (entry.mount) entry.mount.classList.remove("is-loading");
            lbWarmBookCopy(state, index);
            lbCanvasEntryChanged(state, index);
          }, function () {
            if (!entry.thumbShown && entry.mount) entry.mount.classList.remove("is-loading");
          });
        }

        /* 缩略图已铺在底层：原图先在上层淡入，待完全不透明后再把原图换到被遮住的
           底层并清掉上层，全程不出现空帧，也不在同一张可见图上直接替换 src */
        function showOnOverlay() {
          if (!overlay) { showOnBase(); return; }
          lbLoadBookLayer(state, overlay, entry.fullUrl, function () {
            if (entry.fullShown) return;
            overlay.setAttribute("data-shown", "1");
            if (entry.mount) entry.mount.classList.remove("is-loading");
            lbCanvasEntryChanged(state, index);
            function swapBase() {
              entry.crossfadeTimer = null;
              if (!state.alive || lb.book !== state || entry.fullShown) return;
              function finishSwap() {
                if (!state.alive || lb.book !== state || entry.fullShown) return;
                entry.fullShown = true;
                entry.thumbShown = false;
                base.setAttribute("data-shown", "1");
                if (entry.mount) entry.mount.classList.remove("is-loading");
                lbClearBookLayer(overlay);
                lbWarmBookCopy(state, index);
                lbCanvasEntryChanged(state, index);
              }
              base.onload = function () {
                if (base.getAttribute("src") !== entry.fullUrl) return;
                lbBookLayerDecode(base, finishSwap);
              };
              base.onerror = function () {
                if (!state.alive || lb.book !== state) return;
                entry.fullShown = true;
                entry.thumbShown = false;
                entry.img = overlay;
                lbClearBookLayer(base);
                lbCanvasEntryChanged(state, index);
              };
              if (base.getAttribute("src") === entry.fullUrl) {
                if (base.complete && base.naturalWidth > 0) lbBookLayerDecode(base, finishSwap);
              } else {
                base.src = entry.fullUrl;
              }
            }
            if (typeof root.setTimeout === "function") {
              entry.crossfadeTimer = root.setTimeout(swapBase, LB_BOOK_CROSSFADE_MS);
            } else {
              swapBase();
            }
          }, function () { /* 原图加载失败时保留缩略图 */ });
        }

        var baseSrc = base.getAttribute("src") || "";
        var baseHidden = base.style && base.style.visibility === "hidden";
        if (baseSrc === entry.fullUrl) {
          entry.fullShown = true;
          entry.thumbShown = false;
          base.setAttribute("data-shown", "1");
          if (entry.mount) entry.mount.classList.remove("is-loading");
          lbWarmBookCopy(state, index);
          lbCanvasEntryChanged(state, index);
          return;
        }
        var Preload = typeof root.Image === "function" ? root.Image : null;
        if (!Preload) {
          /* 无 Image 的环境（测试桩）沿用直接替换 */
          base.onload = null;
          base.onerror = null;
          base.src = entry.fullUrl;
          base.setAttribute("data-shown", "1");
          entry.fullShown = true;
          if (entry.mount) entry.mount.classList.remove("is-loading");
          lbWarmBookCopy(state, index);
          lbCanvasEntryChanged(state, index);
          return;
        }
        var pre = new Preload();
        pre.onload = function () {
          if (!state.alive || lb.book !== state || entry.fullShown) return;
          var currentBaseSrc = base.getAttribute("src") || "";
          if (currentBaseSrc && currentBaseSrc !== entry.fullUrl && !baseHidden && entry.img === base) showOnOverlay();
          else showOnBase();
        };
        pre.onerror = function () {};
        pre.src = entry.fullUrl;
      }).catch(function () { /* 静默 */ });
    }
  }

  function lbWarmBookImages(state, index) {
    if (!state || !state.alive || lb.book !== state) return;
    var n = state.entries.length;
    var targets = [index - 2, index - 1, index, index + 1, index + 2];
    for (var k = 0; k < targets.length; k += 1) {
      var i = targets[k];
      if (i < 0 || i >= n) continue;
      /* 相邻两张预热原图；再远一张只预取缩略图，连续快翻时也有图可立即铺页 */
      lbLoadBookPage(state, i, { full: Math.abs(i - index) <= 1 });
    }
  }

  function lbOnBookFlip(index) {
    var state = lb.book;
    if (!state || !state.alive || !lb.isOpen) return;
    var n = lb.items.length;
    if (!n) return;
    var page = Number(index);
    if (!isFinite(page)) page = 0;
    page = ((Math.floor(page) % n) + n) % n;
    state.lastFlipPage = page;
    lb.index = page;
    lbRenderMeta(page);
    lbWarmBookImages(state, page);
    if (!state.canvas) {
      lbWarmBookCopy(state, page);
      lbDeferWarmBookCopy(state, page);
    }
  }

  /* 当前展示书页的照片元素：开合飞行与飞出起飞源都指向它 */
  function lbCurrentBookTarget() {
    var state = lb.book;
    if (!state || !state.alive || !state.entries) return null;
    var entry = state.entries[lb.index];
    return entry && entry.img ? entry.img : null;
  }

  function lbCreateBookPage(doc, item) {
    var data = item || {};
    var record = data.record || {};
    var pageEl = doc.createElement("div");
    pageEl.className = "lb-book-page";
    pageEl.setAttribute("data-density", "soft");
    var mount = doc.createElement("div");
    mount.className = "lb-book-mount is-loading";
    var img = doc.createElement("img");
    img.className = "lb-book-img";
    img.alt = data.title || record.title || "成长照片";
    img.setAttribute("draggable", "false");
    img.setAttribute("decoding", "sync");
    var overlay = doc.createElement("img");
    overlay.className = "lb-book-img";
    overlay.alt = "";
    overlay.setAttribute("aria-hidden", "true");
    overlay.setAttribute("draggable", "false");
    overlay.setAttribute("decoding", "sync");
    mount.appendChild(img);
    mount.appendChild(overlay);
    pageEl.appendChild(mount);
    return {
      pageEl: pageEl,
      entry: {
        mediaId: data.mediaId ? String(data.mediaId) : "",
        img: img,
        base: img,
        overlay: overlay,
        mount: mount,
        thumbRequested: false,
        fullRequested: false,
        thumbShown: false,
        fullShown: false,
        thumbUrl: "",
        fullUrl: "",
        crossfadeTimer: null,
        version: 0,
        snapshot: null,
        snapshotSizeVersion: -1,
        snapshotEntryVersion: -1,
        snapshotImgTag: -1
      }
    };
  }

  /* ── 安卓 Canvas 2D 软页引擎 ───────────────────────────────────
     每页在 base 图 data-shown 后按需合成离屏快照（云上童话奶油纸页 + 粉彩糖屑 + 旋转粉彩霓虹环 + 四角星轨
     角标 + 星芒 + 全息镭射相纸 + 照片，DPR 上限 2）；边框外围的贴纸徽章、插画角贴与圆角星轨环
     由 .lb-book-deco/.lb-frame-deco 独立 DOM 装饰层固定覆盖，不进入快照。翻页时只用 rAF 在 .lb-flip-canvas 上画目标页裁剪曲线、卷页背面带与内外渐变
     阴影，当前页 DOM 保持可见作静态底。动画完成才切换活动页并同步计数 / 说明卡 / 背景；
     空闲与关闭时停止 rAF 并释放快照 / 监听。 */

  function lbCanvasDropSnapshot(entry) {
    if (!entry || !entry.snapshot) return;
    var snap = entry.snapshot;
    entry.snapshot = null;
    entry.snapshotSizeVersion = -1;
    entry.snapshotEntryVersion = -1;
    entry.snapshotImgTag = -1;
    try {
      snap.width = 1;
      snap.height = 1;
    } catch (error) { /* 忽略 */ }
  }

  /* 只保留当前页及其相邻页的快照，长画廊连续翻页时不累计离屏画布内存 */
  function lbCanvasPruneSnapshots(state, keepIndex) {
    if (!state || !Array.isArray(state.entries)) return;
    for (var i = 0; i < state.entries.length; i += 1) {
      if (Math.abs(i - keepIndex) > 1) lbCanvasDropSnapshot(state.entries[i]);
    }
  }

  function lbCanvasMeasure(state) {
    var w = 0;
    var h = 0;
    /* clientWidth/clientHeight 不受入场动画 transform 影响；rect 仅在无布局尺寸时兜底 */
    if (state && state.host) {
      w = Number(state.host.clientWidth) || 0;
      h = Number(state.host.clientHeight) || 0;
      if ((!w || !h) && typeof state.host.getBoundingClientRect === "function") {
        try {
          var hostRect = state.host.getBoundingClientRect();
          if (hostRect && hostRect.width > 1 && hostRect.height > 1) {
            w = hostRect.width;
            h = hostRect.height;
          }
        } catch (error) { /* 忽略 */ }
      }
    }
    if (!w || !h) {
      var activeEl = state && state.pages ? state.pages[lb.index] : null;
      if (activeEl && typeof activeEl.getBoundingClientRect === "function") {
        try {
          var rect = activeEl.getBoundingClientRect();
          if (rect && isFinite(rect.width) && isFinite(rect.height) && rect.width > 1 && rect.height > 1) {
            w = rect.width;
            h = rect.height;
          }
        } catch (error) { /* 忽略 */ }
      }
    }
    if (!isFinite(w) || w <= 0) w = LB_BOOK_CANVAS_FALLBACK_W;
    if (!isFinite(h) || h <= 0) h = w * 1.25;
    var dpr = Number(root.devicePixelRatio) || 1;
    if (!(dpr > 0)) dpr = 1;
    var scale = Math.min(LB_BOOK_CANVAS_DPR_MAX, dpr);
    if (scale < 1) scale = 1;
    return { width: w, height: h, scale: scale };
  }

  function lbCanvasResolveMatPad(state) {
    if (typeof root.getComputedStyle === "function" && state && state.host) {
      try {
        var style = root.getComputedStyle(state.host);
        if (style && typeof style.getPropertyValue === "function") {
          var value = parseFloat(style.getPropertyValue("--lb-mat-pad"));
          if (value > 0) return value;
        }
      } catch (error) { /* 忽略 */ }
    }
    if (typeof root.matchMedia === "function") {
      try { return root.matchMedia("(max-width: 860px)").matches ? 11 : 13; } catch (error) { /* 忽略 */ }
    }
    return state && state.width && state.width <= 400 ? 11 : 13;
  }

  function lbCanvasSyncSize(state) {
    if (!state || !state.alive || lb.book !== state || !state.canvasEl) return false;
    var measured = lbCanvasMeasure(state);
    var changed = Math.abs(measured.width - state.width) > 0.5
      || Math.abs(measured.height - state.height) > 0.5
      || measured.scale !== state.dpr;
    state.width = measured.width;
    state.height = measured.height;
    state.dpr = measured.scale;
    state.matPad = lbCanvasResolveMatPad(state);
    var canvas = state.canvasEl;
    var bw = Math.max(1, Math.round(measured.width * measured.scale));
    var bh = Math.max(1, Math.round(measured.height * measured.scale));
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    if (changed || !state.sizeVersion) {
      state.sizeVersion = (state.sizeVersion || 0) + 1;
      if (Array.isArray(state.entries)) {
        for (var i = 0; i < state.entries.length; i += 1) {
          var entry = state.entries[i];
          if (entry) entry.snapshotSizeVersion = -1;
        }
      }
    }
    return changed;
  }

  function lbCanvasEntryPhoto(entry) {
    if (!entry) return null;
    function ready(img) {
      if (!img) return null;
      var nw = Number(img.naturalWidth) || 0;
      var nh = Number(img.naturalHeight) || 0;
      if (nw <= 0 || nh <= 0) return null;
      if (typeof img.getAttribute === "function" && img.getAttribute("data-shown") === null) return null;
      return img;
    }
    var overlay = ready(entry.overlay);
    if (overlay) return overlay;
    if (entry.img && entry.img !== entry.base) {
      var custom = ready(entry.img);
      if (custom) return custom;
    }
    var base = ready(entry.base);
    if (base) return base;
    return null;
  }

  function lbCanvasEntryChanged(state, index) {
    if (!state || !state.canvas || !state.alive || lb.book !== state) return;
    var entry = state.entries && state.entries[index];
    if (!entry) return;
    entry.version = (entry.version || 0) + 1;
    if (!state.flip && index === lb.index) lbCanvasEnsureSnapshot(state, index);
  }

  function lbCanvasRoundRect(ctx, x, y, w, h, r) {
    var rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function lbCanvasDrawStarfieldDot(ctx, cx, cy, r, color, alpha) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  function lbCanvasDrawSparkleStar(ctx, cx, cy, r, color, alpha) {
    var inner = r * 0.34;
    ctx.save();
    if (alpha != null) ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + inner, cy - inner);
    ctx.lineTo(cx + r, cy);
    ctx.lineTo(cx + inner, cy + inner);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - inner, cy + inner);
    ctx.lineTo(cx - r, cy);
    ctx.lineTo(cx - inner, cy - inner);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /* 与 --lb-paper-bg 的 88px 粉彩糖屑点阵同构，保证安卓快照与 DOM 童话纸底一致 */
  function lbCanvasDrawConfetti(ctx, W, H) {
    var dots = [
      [12, 14, 2.6, "#FFB3CF"], [52, 10, 1.8, "#FFD97A"],
      [32, 42, 2, "#9FE8CC"], [68, 46, 2.8, "#9AD8FF"],
      [44, 74, 2.4, "#FFD97A"], [76, 78, 1.8, "#FFB3CF"]
    ];
    ctx.save();
    for (var ty = 0; ty < H + 88; ty += 88) {
      for (var tx = 0; tx < W + 88; tx += 88) {
        for (var i = 0; i < dots.length; i += 1) {
          lbCanvasDrawStarfieldDot(ctx, tx + dots[i][0], ty + dots[i][1], dots[i][2], dots[i][3], 0.5);
        }
        lbCanvasDrawSparkleStar(ctx, tx + 74, ty + 14.2, 5.2, "#FFE08F", 0.5);
        lbCanvasDrawSparkleStar(ctx, tx + 14, ty + 59, 4, "#C3B9FF", 0.5);
      }
    }
    ctx.restore();
  }

  /* 四角赛博霓虹角标（对齐 --lb-corner-*：44px 角标、渐变描边 + 内沿白线 + 端点圆珠） */
  function lbCanvasDrawCornerBracket(ctx, ox, oy, size, flipX, flipY, c1, c2, dotColor) {
    var s = size / 56;
    function px(x) { return ox + (flipX ? (56 - x) : x) * s; }
    function py(y) { return oy + (flipY ? (56 - y) : y) * s; }
    var g = ctx.createLinearGradient(px(0), py(0), px(56), py(56));
    g.addColorStop(0, c1);
    g.addColorStop(1, c2);
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(px(4), py(36));
    ctx.lineTo(px(4), py(16.5));
    ctx.quadraticCurveTo(px(4), py(4), px(16.5), py(4));
    ctx.lineTo(px(36), py(4));
    ctx.strokeStyle = g;
    ctx.lineWidth = 4 * s;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(px(13), py(34));
    ctx.lineTo(px(13), py(16.5));
    ctx.quadraticCurveTo(px(13), py(13), px(16.5), py(13));
    ctx.lineTo(px(34), py(13));
    ctx.strokeStyle = "rgba(255,255,255,.7)";
    ctx.lineWidth = 1.3 * s;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px(43), py(4.5), 2.2 * s, 0, Math.PI * 2);
    ctx.fillStyle = dotColor;
    ctx.fill();
    ctx.restore();
  }

  /* 旋转霓虹环的静态快照版本：粉彩彩虹渐变描边 + 糖果柔光 */
  function lbCanvasDrawNeonRing(ctx, W, H, radius) {
    var g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#6FC6FF");
    g.addColorStop(0.22, "#A99BFF");
    g.addColorStop(0.45, "#FF8BBE");
    g.addColorStop(0.62, "#FFD05C");
    g.addColorStop(0.82, "#7FE6C6");
    g.addColorStop(1, "#6FC6FF");
    ctx.save();
    ctx.lineJoin = "round";
    ctx.lineWidth = 3;
    ctx.save();
    ctx.shadowColor = "rgba(154,216,255,.78)";
    ctx.shadowBlur = 12;
    lbCanvasRoundRect(ctx, 1.5, 1.5, W - 3, H - 3, Math.max(0, radius - 1.5));
    ctx.strokeStyle = g;
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.shadowColor = "rgba(255,157,190,.68)";
    ctx.shadowBlur = 10;
    lbCanvasRoundRect(ctx, 1.5, 1.5, W - 3, H - 3, Math.max(0, radius - 1.5));
    ctx.strokeStyle = g;
    ctx.stroke();
    ctx.restore();
    lbCanvasRoundRect(ctx, 1.5, 1.5, W - 3, H - 3, Math.max(0, radius - 1.5));
    ctx.strokeStyle = g;
    ctx.stroke();
    ctx.restore();
  }

  function lbCanvasDrawPage(ctx, state, index, W, H, img) {
    if (!ctx || !(W > 0) || !(H > 0)) return;
    var pageRadius = 22;
    var xm = W * 0.07;
    var ym = H * 0.07;
    var wm = W * 0.86;
    var hm = H * 0.86;
    ctx.save();
    lbCanvasRoundRect(ctx, 0, 0, W, H, pageRadius);
    ctx.save();
    ctx.clip();
    /* 云上童话纸底：暖纸渐变 + 四隅粉彩晕染 + 糖屑星点 */
    var paper = ctx.createLinearGradient(0, 0, W * 0.3, H);
    paper.addColorStop(0, "#FFFEFB");
    paper.addColorStop(0.5, "#FFF9F0");
    paper.addColorStop(1, "#FFF1E3");
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, W, H);
    var wash = ctx.createRadialGradient(W * 0.06, H * 0.02, 0, W * 0.06, H * 0.02, Math.max(W * 0.58, H * 0.46));
    wash.addColorStop(0, "rgba(255,214,230,.68)");
    wash.addColorStop(1, "rgba(255,214,230,0)");
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, W, H);
    wash = ctx.createRadialGradient(W * 0.96, H * 0.06, 0, W * 0.96, H * 0.06, Math.max(W * 0.52, H * 0.4));
    wash.addColorStop(0, "rgba(189,230,255,.62)");
    wash.addColorStop(1, "rgba(189,230,255,0)");
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, W, H);
    wash = ctx.createRadialGradient(W * 0.5, H * 1.06, 0, W * 0.5, H * 1.06, Math.max(W * 0.72, H * 0.52));
    wash.addColorStop(0, "rgba(195,185,255,.52)");
    wash.addColorStop(1, "rgba(195,185,255,0)");
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, W, H);
    wash = ctx.createRadialGradient(W * 0.86, H * 0.86, 0, W * 0.86, H * 0.86, Math.max(W * 0.42, H * 0.32));
    wash.addColorStop(0, "rgba(169,239,214,.32)");
    wash.addColorStop(1, "rgba(169,239,214,0)");
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, W, H);
    lbCanvasDrawConfetti(ctx, W, H);
    /* 照片区粉彩氛围光 */
    ctx.save();
    lbCanvasRoundRect(ctx, xm, ym, wm, hm, 16);
    ctx.clip();
    var mountGlow = ctx.createRadialGradient(xm + wm * 0.18, ym + hm * 0.14, 0, xm + wm * 0.18, ym + hm * 0.14, Math.max(wm * 0.58, hm * 0.46));
    mountGlow.addColorStop(0, "rgba(255,157,190,.18)");
    mountGlow.addColorStop(1, "rgba(255,157,190,0)");
    ctx.fillStyle = mountGlow;
    ctx.fillRect(xm, ym, wm, hm);
    mountGlow = ctx.createRadialGradient(xm + wm * 0.84, ym + hm * 0.88, 0, xm + wm * 0.84, ym + hm * 0.88, Math.max(wm * 0.58, hm * 0.46));
    mountGlow.addColorStop(0, "rgba(154,216,255,.2)");
    mountGlow.addColorStop(1, "rgba(154,216,255,0)");
    ctx.fillStyle = mountGlow;
    ctx.fillRect(xm, ym, wm, hm);
    ctx.restore();
    if (img) {
      lbCanvasDrawPhotoMat(ctx, state, img, xm, ym, wm, hm, W, H);
    } else {
      /* 未就绪占位：与书页粉彩骨架一致的斜向渐变块 */
      var skX = xm + wm * 0.08;
      var skY = ym + hm * 0.08;
      var skW = wm * 0.84;
      var skH = hm * 0.84;
      var sk = ctx.createLinearGradient(skX, skY, skX + skW, skY + skH);
      sk.addColorStop(0, "rgba(255,224,236,.95)");
      sk.addColorStop(0.5, "rgba(189,230,255,.92)");
      sk.addColorStop(1, "rgba(195,185,255,.95)");
      ctx.save();
      ctx.globalAlpha = 0.9;
      lbCanvasRoundRect(ctx, skX, skY, skW, skH, 10);
      ctx.fillStyle = sk;
      ctx.fill();
      ctx.restore();
    }
    /* 四角星轨霓虹角标 + 星芒（边框外围徽章/插画贴纸由 DOM 装饰层覆盖） */
    lbCanvasDrawCornerBracket(ctx, 9, 9, 44, false, false, "#5FC8FF", "#9B8CF2", "#5FC8FF");
    lbCanvasDrawCornerBracket(ctx, W - 53, 9, 44, true, false, "#9B8CF2", "#FF7FB2", "#FF7FB2");
    lbCanvasDrawCornerBracket(ctx, 9, H - 53, 44, false, true, "#3FD1AD", "#5FC8FF", "#3FD1AD");
    lbCanvasDrawCornerBracket(ctx, W - 53, H - 53, 44, true, true, "#FF7FB2", "#F5C64F", "#F5C64F");
    lbCanvasDrawSparkleStar(ctx, W - 39, 57, 11.9, "#4FB8FF", 0.35);
    lbCanvasDrawSparkleStar(ctx, W - 39, 57, 9, "#4FB8FF", 1);
    lbCanvasDrawSparkleStar(ctx, W - 39, 57, 4.1, "#FFFFFF", 0.92);
    lbCanvasDrawSparkleStar(ctx, 52, H - 44, 10.6, "#FF6FAE", 0.35);
    lbCanvasDrawSparkleStar(ctx, 52, H - 44, 8, "#FF6FAE", 1);
    lbCanvasDrawSparkleStar(ctx, 52, H - 44, 3.7, "#FFFFFF", 0.92);
    ctx.restore();
    /* 旋转霓虹环（静态快照版） */
    lbCanvasDrawNeonRing(ctx, W, H, pageRadius);
    ctx.restore();
  }

  function lbCanvasDrawMatCorner(ctx, ox, oy, tri, c1, c2, flipX, flipY) {
    var s = tri / 24;
    function px(x) { return ox + (flipX ? (24 - x) : x) * s; }
    function py(y) { return oy + (flipY ? (24 - y) : y) * s; }
    var g = ctx.createLinearGradient(px(3), py(3), px(21), py(21));
    g.addColorStop(0, c1);
    g.addColorStop(1, c2);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(px(3), py(7.2));
    ctx.quadraticCurveTo(px(3), py(3), px(7.2), py(3));
    ctx.lineTo(px(21), py(3));
    ctx.lineTo(px(3), py(21));
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.lineWidth = 2.4 * s;
    ctx.strokeStyle = "#FFFFFF";
    ctx.stroke();
    ctx.restore();
  }

  function lbCanvasDrawPhotoMat(ctx, state, img, xm, ym, wm, hm, W, H) {
    var nw = Number(img.naturalWidth) || 0;
    var nh = Number(img.naturalHeight) || 0;
    if (!(nw > 0) || !(nh > 0)) return;
    var pad = state && state.matPad > 0 ? state.matPad : 13;
    var border = 1.5;
    var availW = wm - 2 * (pad + border);
    var availH = hm - 2 * (pad + border);
    if (!(availW > 0) || !(availH > 0)) return;
    var aspect = nw / nh;
    var cw;
    var ch;
    if (aspect >= availW / availH) {
      cw = availW;
      ch = availW / aspect;
    } else {
      ch = availH;
      cw = availH * aspect;
    }
    var matW = cw + 2 * (pad + border);
    var matH = ch + 2 * (pad + border);
    var matX = xm + (wm - matW) / 2;
    var matY = ym + (hm - matH) / 2;
    var radius = 16;
    /* 相纸暗影 */
    ctx.save();
    ctx.shadowColor = "rgba(67,54,92,.28)";
    ctx.shadowBlur = Math.min(26, W * 0.06);
    ctx.shadowOffsetY = Math.min(12, H * 0.02);
    lbCanvasRoundRect(ctx, matX, matY, matW, matH, radius);
    ctx.fillStyle = "#F4FAFF";
    ctx.fill();
    ctx.restore();
    /* 全息镭射相纸 + 四角霓虹棱镜相角 */
    ctx.save();
    lbCanvasRoundRect(ctx, matX, matY, matW, matH, radius);
    ctx.clip();
    var matBg = ctx.createLinearGradient(matX, matY, matX + matW, matY + matH);
    matBg.addColorStop(0, "#FFFFFF");
    matBg.addColorStop(0.22, "#F0FAFF");
    matBg.addColorStop(0.46, "#FFF0F8");
    matBg.addColorStop(0.68, "#F4EEFF");
    matBg.addColorStop(0.86, "#ECFFF8");
    matBg.addColorStop(1, "#FFFFFF");
    ctx.fillStyle = matBg;
    ctx.fillRect(matX, matY, matW, matH);
    var tri = Math.min(24, matW * 0.48, matH * 0.48);
    if (tri > 1) {
      lbCanvasDrawMatCorner(ctx, matX, matY, tri, "#8FD8FF", "#5BB8FF", false, false);
      lbCanvasDrawMatCorner(ctx, matX + matW, matY, tri, "#FFA8D8", "#D67CFF", true, false);
      lbCanvasDrawMatCorner(ctx, matX, matY + matH, tri, "#FFE58F", "#FFB05C", false, true);
      lbCanvasDrawMatCorner(ctx, matX + matW, matY + matH, tri, "#8FF5DC", "#4CC6FF", true, true);
    }
    var imgX = matX + pad + border;
    var imgY = matY + pad + border;
    try {
      ctx.drawImage(img, imgX, imgY, Math.max(0.01, cw), Math.max(0.01, ch));
    } catch (error) { /* 图片解码异常时保留相纸底 */ }
    ctx.restore();
    ctx.save();
    ctx.shadowColor = "rgba(154,216,255,.55)";
    ctx.shadowBlur = 10;
    lbCanvasRoundRect(ctx, matX + 0.75, matY + 0.75, Math.max(1, matW - 1.5), Math.max(1, matH - 1.5), radius);
    ctx.strokeStyle = "rgba(255,143,190,.85)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  function lbCanvasEnsureSnapshot(state, index) {
    if (!state || !state.alive || lb.book !== state || !state.canvas || !state.ctx) return null;
    var entry = state.entries && state.entries[index];
    if (!entry) return null;
    var img = lbCanvasEntryPhoto(entry);
    var tag = img ? (img === entry.base ? 1 : (img === entry.overlay ? 2 : 3)) : 0;
    var sizeVersion = state.sizeVersion || 0;
    if (entry.snapshot
      && entry.snapshotSizeVersion === sizeVersion
      && entry.snapshotEntryVersion === (entry.version || 0)
      && entry.snapshotImgTag === tag) {
      return entry.snapshot;
    }
    var doc = getDoc();
    if (!doc || typeof doc.createElement !== "function") return null;
    var canvas = entry.snapshot;
    if (!canvas) {
      canvas = doc.createElement("canvas");
      if (!canvas || typeof canvas.getContext !== "function") return null;
    }
    var w = Math.max(1, Math.round(state.width * state.dpr));
    var h = Math.max(1, Math.round(state.height * state.dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    var ctx = null;
    try { ctx = canvas.getContext("2d"); } catch (error) { ctx = null; }
    if (!ctx) return null;
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
      lbCanvasDrawPage(ctx, state, index, state.width, state.height, img);
    } catch (error) {
      entry.snapshot = canvas;
      entry.snapshotSizeVersion = -1;
      return null;
    }
    entry.snapshot = canvas;
    entry.snapshotSizeVersion = sizeVersion;
    entry.snapshotEntryVersion = entry.version || 0;
    entry.snapshotImgTag = tag;
    return canvas;
  }

  function lbCanvasDrawPageLayer(ctx, state, index, W, H) {
    var snap = lbCanvasEnsureSnapshot(state, index);
    if (snap) {
      try {
        ctx.drawImage(snap, 0, 0, W, H);
        return;
      } catch (error) { /* 快照绘制失败时退回直接绘制 */ }
    }
    var entry = state.entries && state.entries[index];
    var img = entry ? lbCanvasEntryPhoto(entry) : null;
    lbCanvasDrawPage(ctx, state, index, W, H, img);
  }

  function lbCanvasEase(t) {
    var v = Number(t);
    if (!isFinite(v)) v = 1;
    if (v <= 0) return 0;
    if (v >= 1) return 1;
    return v * v * (3 - 2 * v);
  }

  function lbCanvasCurlGeom(W, H, p, mirror) {
    var envelope = Math.sin(Math.PI * p);
    var center = W * (1 - p);
    var tilt = W * 0.1 * envelope;
    var bulge = W * 0.06 * envelope;
    var band = W * 0.24 * Math.pow(Math.max(0, envelope), 0.85);
    var topU = center - tilt;
    var ctrlU = center - bulge;
    var bottomU = center + tilt;
    function mapX(u) { return mirror ? W - u : u; }
    return {
      p: p,
      mirror: mirror,
      envelope: envelope,
      band: band,
      top: { x: mapX(topU), y: 0 },
      ctrl: { x: mapX(ctrlU), y: H * 0.5 },
      bottom: { x: mapX(bottomU), y: H },
      outTop: { x: mapX(topU - band), y: 0 },
      outCtrl: { x: mapX(ctrlU - band), y: H * 0.5 },
      outBottom: { x: mapX(bottomU - band), y: H }
    };
  }

  function lbCanvasCurlMid(a, b, c) {
    return {
      x: 0.25 * a.x + 0.5 * b.x + 0.25 * c.x,
      y: 0.25 * a.y + 0.5 * b.y + 0.25 * c.y
    };
  }

  function lbCanvasCurlNormal(g, H, towardTarget) {
    var dx = g.bottom.x - g.top.x;
    var dy = H;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var nx = dy / len;
    var ny = -dx / len;
    if (towardTarget) {
      if (!g.mirror && nx < 0) { nx = -nx; ny = -ny; }
      if (g.mirror && nx > 0) { nx = -nx; ny = -ny; }
    } else {
      if (!g.mirror && nx > 0) { nx = -nx; ny = -ny; }
      if (g.mirror && nx < 0) { nx = -nx; ny = -ny; }
    }
    return { x: nx, y: ny };
  }

  function lbCanvasTraceFold(ctx, g) {
    ctx.moveTo(g.top.x, g.top.y);
    ctx.quadraticCurveTo(g.ctrl.x, g.ctrl.y, g.bottom.x, g.bottom.y);
  }

  function lbCanvasTraceOuter(ctx, g) {
    ctx.moveTo(g.outTop.x, g.outTop.y);
    ctx.quadraticCurveTo(g.outCtrl.x, g.outCtrl.y, g.outBottom.x, g.outBottom.y);
  }

  function lbCanvasCurlTargetPath(ctx, g, W, H) {
    ctx.beginPath();
    lbCanvasTraceFold(ctx, g);
    if (g.mirror) {
      ctx.lineTo(0, H);
      ctx.lineTo(0, 0);
    } else {
      ctx.lineTo(W, H);
      ctx.lineTo(W, 0);
    }
    ctx.closePath();
  }

  function lbCanvasCurlCurrentPath(ctx, g, W, H) {
    ctx.beginPath();
    if (g.mirror) {
      ctx.moveTo(W, 0);
      ctx.lineTo(g.outTop.x, g.outTop.y);
      ctx.quadraticCurveTo(g.outCtrl.x, g.outCtrl.y, g.outBottom.x, g.outBottom.y);
      ctx.lineTo(W, H);
    } else {
      ctx.moveTo(0, 0);
      ctx.lineTo(g.outTop.x, g.outTop.y);
      ctx.quadraticCurveTo(g.outCtrl.x, g.outCtrl.y, g.outBottom.x, g.outBottom.y);
      ctx.lineTo(0, H);
    }
    ctx.closePath();
  }

  function lbCanvasCurlBandPath(ctx, g, W, H) {
    ctx.beginPath();
    lbCanvasTraceFold(ctx, g);
    ctx.lineTo(g.outBottom.x, g.outBottom.y);
    ctx.quadraticCurveTo(g.outCtrl.x, g.outCtrl.y, g.outTop.x, g.outTop.y);
    ctx.closePath();
  }

  function lbCanvasDrawTargetShadow(ctx, g, W, H) {
    var env = g.envelope;
    if (env <= 0.001) return;
    var mid = lbCanvasCurlMid(g.top, g.ctrl, g.bottom);
    var n = lbCanvasCurlNormal(g, H, true);
    var span = W * 0.2;
    var grad = ctx.createLinearGradient(
      mid.x - n.x * W * 0.015,
      mid.y - n.y * W * 0.015,
      mid.x + n.x * span,
      mid.y + n.y * span
    );
    var opacity = 0.46 * Math.min(1, env * 1.2);
    grad.addColorStop(0, "rgba(24,14,46," + (opacity * 0.85).toFixed(3) + ")");
    grad.addColorStop(0.45, "rgba(24,14,46," + (opacity * 0.28).toFixed(3) + ")");
    grad.addColorStop(1, "rgba(24,14,46,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  function lbCanvasDrawCurrentShadow(ctx, g, W, H) {
    var env = g.envelope;
    if (env <= 0.001) return;
    var outerMid = lbCanvasCurlMid(g.outTop, g.outCtrl, g.outBottom);
    var n = lbCanvasCurlNormal(g, H, false);
    var span = W * 0.18;
    var grad = ctx.createLinearGradient(
      outerMid.x,
      outerMid.y,
      outerMid.x + n.x * span,
      outerMid.y + n.y * span
    );
    var opacity = 0.34 * Math.min(1, env * 1.2);
    grad.addColorStop(0, "rgba(24,14,46," + opacity.toFixed(3) + ")");
    grad.addColorStop(0.4, "rgba(24,14,46," + (opacity * 0.38).toFixed(3) + ")");
    grad.addColorStop(1, "rgba(24,14,46,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  function lbCanvasDrawBand(ctx, g, W, H) {
    var foldMid = lbCanvasCurlMid(g.top, g.ctrl, g.bottom);
    var outerMid = lbCanvasCurlMid(g.outTop, g.outCtrl, g.outBottom);
    var grad = ctx.createLinearGradient(outerMid.x, H * 0.5, foldMid.x, H * 0.5);
    grad.addColorStop(0, "#E9DDCC");
    grad.addColorStop(0.1, "#F7EEDF");
    grad.addColorStop(0.38, "#FFF9EE");
    grad.addColorStop(0.68, "#FCEFDD");
    grad.addColorStop(0.86, "#E7D3C6");
    grad.addColorStop(1, "#FFFDF7");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    var wash = ctx.createLinearGradient(0, 0, 0, H);
    wash.addColorStop(0, "rgba(255,255,255,.22)");
    wash.addColorStop(0.45, "rgba(255,255,255,0)");
    wash.addColorStop(1, "rgba(120,88,72,.1)");
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, W, H);
    ctx.beginPath();
    lbCanvasTraceOuter(ctx, g);
    ctx.strokeStyle = "rgba(224,166,66,.5)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    lbCanvasTraceFold(ctx, g);
    ctx.strokeStyle = "rgba(255,255,255,.85)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  function lbCanvasDrawFrame(state, frame, t) {
    var ctx = state && state.ctx;
    var canvas = state && state.canvasEl;
    if (!ctx || !canvas || !frame) return;
    var W = state.width;
    var H = state.height;
    var scale = state.dpr;
    if (!(W > 0) || !(H > 0) || !(scale > 0)) return;
    var bw = Math.max(1, Math.round(W * scale));
    var bh = Math.max(1, Math.round(H * scale));
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    var p = lbCanvasEase(t);
    if (p <= 0) return;
    ctx.save();
    lbCanvasRoundRect(ctx, 0, 0, W, H, 22);
    ctx.clip();
    if (p >= 1) {
      lbCanvasDrawPageLayer(ctx, state, frame.to, W, H);
      ctx.restore();
      return;
    }
    var g = lbCanvasCurlGeom(W, H, p, frame.dir < 0);
    ctx.save();
    lbCanvasCurlTargetPath(ctx, g, W, H);
    ctx.clip();
    lbCanvasDrawPageLayer(ctx, state, frame.to, W, H);
    lbCanvasDrawTargetShadow(ctx, g, W, H);
    ctx.restore();
    ctx.save();
    lbCanvasCurlCurrentPath(ctx, g, W, H);
    ctx.clip();
    lbCanvasDrawCurrentShadow(ctx, g, W, H);
    ctx.restore();
    if (g.band > 0.5) {
      ctx.save();
      lbCanvasCurlBandPath(ctx, g, W, H);
      ctx.clip();
      lbCanvasDrawBand(ctx, g, W, H);
      ctx.restore();
    }
    ctx.restore();
  }

  function lbCanvasFlip(state, delta) {
    if (!state || !state.alive || lb.book !== state || !state.canvas) return false;
    var n = lb.items.length;
    var pages = state.pages || [];
    if (n < 2 || pages.length !== n) return false;
    if (state.busy || state.flip) return true;
    var current = lb.index;
    var target = current + (delta > 0 ? 1 : -1);
    if (target < 0 || target >= n) return true;
    if (!state.ctx) return false;
    if (pages[current] && !pages[current].classList.contains("is-active")) pages[current].classList.add("is-active");
    if (pages[target] && pages[target].classList.contains("is-active")) pages[target].classList.remove("is-active");
    lbCanvasSyncSize(state);
    lbCanvasEnsureSnapshot(state, current);
    lbCanvasEnsureSnapshot(state, target);
    var frame = {
      from: current,
      to: target,
      dir: delta > 0 ? 1 : -1,
      startTime: null,
      lastT: 0,
      raf: null,
      duration: LB_BOOK_CANVAS_MS
    };
    state.busy = true;
    state.flip = frame;
    if (state.canvasEl && state.canvasEl.classList) state.canvasEl.classList.add("is-on");
    if (typeof root.requestAnimationFrame !== "function") {
      lbCanvasFinishFlip(state, frame);
      return true;
    }
    function step(ts) {
      if (!state.alive || lb.book !== state || state.flip !== frame) return;
      frame.raf = null;
      var now = typeof ts === "number" && isFinite(ts) ? ts : 0;
      if (frame.startTime === null) frame.startTime = now;
      var elapsed = now - frame.startTime;
      var t = frame.duration > 0 ? elapsed / frame.duration : 1;
      if (t < 0) t = 0;
      if (t >= 1) {
        lbCanvasFinishFlip(state, frame);
        return;
      }
      frame.lastT = t;
      try {
        lbCanvasDrawFrame(state, frame, t);
      } catch (error) {
        lbCanvasFinishFlip(state, frame);
        return;
      }
      frame.raf = root.requestAnimationFrame(step);
    }
    try {
      frame.raf = root.requestAnimationFrame(step);
    } catch (error) {
      lbCanvasFinishFlip(state, frame);
    }
    return true;
  }

  function lbCanvasFinishFlip(state, frame) {
    if (!state || !state.alive || lb.book !== state) return;
    if (state.flip !== frame) return;
    if (frame.raf != null && typeof root.cancelAnimationFrame === "function") {
      try { root.cancelAnimationFrame(frame.raf); } catch (error) { /* 忽略 */ }
    }
    frame.raf = null;
    state.flip = null;
    state.busy = false;
    var pages = state.pages || [];
    if (pages[frame.from] && pages[frame.from].classList) pages[frame.from].classList.remove("is-active");
    if (pages[frame.to] && pages[frame.to].classList) pages[frame.to].classList.add("is-active");
    if (state.canvasEl && state.canvasEl.classList) state.canvasEl.classList.remove("is-on");
    var ctx = state.ctx;
    var canvas = state.canvasEl;
    if (ctx && canvas) {
      try {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      } catch (error) { /* 忽略 */ }
    }
    lbOnBookFlip(frame.to);
    lbCanvasPruneSnapshots(state, frame.to);
  }

  function lbCanvasOnResize(state) {
    if (!state || !state.alive || lb.book !== state || !state.canvas) return;
    var changed = lbCanvasSyncSize(state);
    if (!changed) return;
    if (state.flip) {
      try { lbCanvasDrawFrame(state, state.flip, state.flip.lastT || 0); } catch (error) { /* 忽略 */ }
    } else if (lb.index >= 0) {
      lbCanvasEnsureSnapshot(state, lb.index);
    }
  }

  function lbCanvasBindResize(state) {
    if (typeof root.addEventListener === "function") {
      state.resizeHandler = function () { lbCanvasOnResize(state); };
      root.addEventListener("resize", state.resizeHandler);
    }
    if (typeof root.ResizeObserver === "function" && state.host) {
      try {
        state.resizeObserver = new root.ResizeObserver(function () { lbCanvasOnResize(state); });
        if (typeof state.resizeObserver.observe === "function") state.resizeObserver.observe(state.host);
      } catch (error) {
        state.resizeObserver = null;
      }
    }
  }

  function lbOpenCanvasBook(index) {
    var doc = getDoc();
    if (!doc) return false;
    var wrap = doc.getElementById("lbBookWrap");
    var frame = doc.getElementById("lbFrame");
    if (!wrap) return false;
    var canvas = doc.createElement("canvas");
    if (!canvas || typeof canvas.getContext !== "function") return false;
    var ctx = null;
    try { ctx = canvas.getContext("2d"); } catch (error) { ctx = null; }
    if (!ctx) return false;
    lbDestroyBook();
    if (frame) frame.classList.add("hidden");
    wrap.classList.remove("hidden");
    var host = doc.createElement("div");
    host.id = "lbBook";
    host.className = "lb-book lb-book-canvas";
    wrap.appendChild(host);
    var pages = [];
    var entries = [];
    for (var i = 0; i < lb.items.length; i += 1) {
      var made = lbCreateBookPage(doc, lb.items[i] || {});
      pages.push(made.pageEl);
      entries.push(made.entry);
      host.appendChild(made.pageEl);
    }
    canvas.className = "lb-flip-canvas";
    canvas.setAttribute("aria-hidden", "true");
    host.appendChild(canvas);
    var start = ((Math.floor(index) % pages.length) + pages.length) % pages.length;
    if (pages[start]) pages[start].classList.add("is-active");
    var state = {
      alive: true,
      host: host,
      wrap: wrap,
      frame: frame,
      entries: entries,
      pages: pages,
      book: null,
      canvas: true,
      ctx: ctx,
      canvasEl: canvas,
      flip: null,
      busy: false,
      width: 0,
      height: 0,
      dpr: 1,
      matPad: 13,
      sizeVersion: 0,
      resizeHandler: null,
      resizeObserver: null,
      lastFlipPage: start
    };
    lb.book = state;
    lbCanvasBindResize(state);
    lbCanvasSyncSize(state);
    lbOnBookFlip(start);
    return true;
  }

  function lbOpenBook(index) {
    var doc = getDoc();
    if (!doc) return false;
    var wrap = doc.getElementById("lbBookWrap");
    var frame = doc.getElementById("lbFrame");
    if (!wrap) return false;
    if (lbUseCanvasBook()) return lbOpenCanvasBook(index);
    if (!root.St || typeof root.St.PageFlip !== "function") return false;
    lbDestroyBook();
    if (frame) frame.classList.add("hidden");
    wrap.classList.remove("hidden");
    var host = doc.createElement("div");
    host.id = "lbBook";
    host.className = "lb-book";
    wrap.appendChild(host);
    var pages = [];
    var entries = [];
    for (var i = 0; i < lb.items.length; i += 1) {
      var made = lbCreateBookPage(doc, lb.items[i] || {});
      pages.push(made.pageEl);
      entries.push(made.entry);
    }
    var state = { alive: true, host: host, wrap: wrap, frame: frame, entries: entries, book: null, lastFlipPage: -1 };
    lb.book = state;
    var book;
    try {
      book = new root.St.PageFlip(host, {
        width: 800,
        height: 1000,
        size: "stretch",
        minWidth: 320,
        maxWidth: 700,
        minHeight: 200,
        maxHeight: 900,
        usePortrait: true,
        showCover: false,
        drawShadow: true,
        flippingTime: 800,
        maxShadowOpacity: 0.58,
        mobileScrollSupport: false,
        swipeDistance: 26,
        clickEventForward: false,
        useMouseEvents: true,
        showPageCorners: true,
        disableFlipByClick: true,
        autoSize: true,
        startPage: index
      });
    } catch (error) {
      lbDestroyBook();
      return false;
    }
    state.book = book;
    if (typeof book.on === "function") {
      book.on("flip", function (event) {
        if (!state.alive || lb.book !== state) return;
        var page = event && typeof event.data === "number"
          ? event.data
          : (typeof book.getCurrentPageIndex === "function" ? book.getCurrentPageIndex() : lb.index);
        if (state.prevFlip) {
          var rec = state.prevFlip;
          lbBookPrevRestore(state, rec, false);
          var pagesNow = book.pages;
          if (pagesNow) {
            pagesNow.currentSpreadIndex = rec.target;
            pagesNow.currentPageIndex = rec.target;
          }
          lbOnBookFlip(rec.target);
          return;
        }
        lbOnBookFlip(page);
      });
    }
    try {
      lbLoadBookWithRafGuard(state, function () { book.loadFromHTML(pages); });
    } catch (error) {
      lbDestroyBook();
      return false;
    }
    lbSetupBookPrevMirror(state, book);
    lbInstallBookCopyCache(book);
    /* 个别版本初始 show 不触发 flip 事件时兜底同步首屏元信息 */
    if (lb.book === state && state.lastFlipPage !== index) lbOnBookFlip(index);
    return true;
  }

  function lbStep(delta) {
    var n = lb.items.length;
    if (!lb.isOpen || n < 2 || lbZoomState.open) return;
    if (lb.book && lb.book.alive && lb.book.canvas) {
      lbCanvasFlip(lb.book, delta);
      return;
    }
    if (lb.book && lb.book.alive && lb.book.book) {
      var book = lb.book.book;
      if (delta > 0 && typeof book.flipNext === "function") book.flipNext();
      else if (delta < 0 && typeof book.flipPrev === "function") book.flipPrev();
      return;
    }
    lbShowItem(lb.index + delta);
  }

  function lbOnKeydown(event) {
    if (!lb.isOpen || !lbIsTopmost() || lbZoomState.open) return;
    var key = event.key;
    if (key !== "ArrowLeft" && key !== "ArrowRight") return;
    var doc = getDoc();
    if (doc && lbIsEditable(doc.activeElement)) return;
    if (typeof event.preventDefault === "function") event.preventDefault();
    lbStep(key === "ArrowRight" ? 1 : -1);
  }

  /* 书本模式触摸手势：屏蔽 StPageFlip 自带 touch 折叠（触屏跟手 fold 在移动端会与
     镜像上一张 / pointer 手势争抢，造成照片闪跳），统一由 pointer 手势驱动程序化
     翻页——左滑 ≥36px flipNext、右滑 ≥36px flipPrev（镜像正翻）、
     轻点打开放大查看层；桌面鼠标仍保留库内角标悬停，鼠标左拖不抢原生折页。 */
  function lbBindBookPrevDrag(wrap) {
    var doc = getDoc();
    if (!doc) return;
    function blockBookTouch(event) {
      if (typeof root.PointerEvent !== "function") return;
      if (!lb.isOpen || lbZoomState.open) return;
      var state = lb.book;
      if (!state || !state.alive) return;
      if (typeof event.stopPropagation === "function") event.stopPropagation();
      if ((event.type === "touchstart" || event.type === "touchmove") && typeof event.preventDefault === "function") {
        event.preventDefault();
      }
    }
    ["touchstart", "touchmove", "touchend", "touchcancel"].forEach(function (name) {
      wrap.addEventListener(name, blockBookTouch, { passive: false, capture: true });
    });
    wrap.addEventListener("pointerdown", function (event) {
      if (!lb.isOpen || lbZoomState.open || !lb.book || !lb.book.alive) return;
      if (event.pointerType === "mouse" && typeof event.button === "number" && event.button !== 0) return;
      lb.bookDrag = {
        id: event.pointerId,
        pointerType: event.pointerType || "",
        x: typeof event.clientX === "number" ? event.clientX : 0,
        y: typeof event.clientY === "number" ? event.clientY : 0,
        axis: ""
      };
    });
    doc.addEventListener("pointermove", function (event) {
      var start = lb.bookDrag;
      if (!start || event.pointerId !== start.id) return;
      var dx = (typeof event.clientX === "number" ? event.clientX : 0) - start.x;
      var dy = (typeof event.clientY === "number" ? event.clientY : 0) - start.y;
      if (!start.axis) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        start.axis = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : "y";
      }
    });
    doc.addEventListener("pointerup", function (event) {
      var start = lb.bookDrag;
      if (!start || event.pointerId !== start.id) return;
      lb.bookDrag = null;
      if (!lb.isOpen || lbZoomState.open) return;
      var dx = (typeof event.clientX === "number" ? event.clientX : 0) - start.x;
      var dy = (typeof event.clientY === "number" ? event.clientY : 0) - start.y;
      if (start.axis === "right") {
        if (dx >= LB_BOOK_SWIPE_MIN && dx > Math.abs(dy)) lbStep(-1);
        return;
      }
      if (start.axis === "left") {
        if (start.pointerType !== "mouse" && dx <= -LB_BOOK_SWIPE_MIN && -dx > Math.abs(dy)) lbStep(1);
        return;
      }
      if (start.axis || Math.abs(dx) > LB_TAP_SLOP || Math.abs(dy) > LB_TAP_SLOP) return;
      var state = lb.book;
      if (!state || !state.alive || state.prevFlip) return;
      if (state.canvas && (state.busy || state.flip)) return;
      var book = state.book;
      if (book && typeof book.getState === "function") {
        try {
          if (book.getState() !== "read") return;
        } catch (error) { /* 忽略 */ }
      }
      lbOpenZoom();
    });
    doc.addEventListener("pointercancel", function (event) {
      if (!lb.bookDrag) return;
      if (event && typeof event.pointerId === "number" && event.pointerId !== lb.bookDrag.id) return;
      lb.bookDrag = null;
    });
  }

  /* 旧观片器（回退模式 / 单张照片）：松手位移 > 40px 切到相邻照片；
     位移不超过 LB_TAP_SLOP 的轻点打开放大查看层 */
  function lbBindSwipe(frame) {
    var doc = getDoc();
    if (!doc) return;
    var start = null;
    frame.addEventListener("pointerdown", function (event) {
      if (!lb.isOpen || lbZoomState.open) return;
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
      if (!lb.isOpen || lbZoomState.open) return;
      if (lb.items.length >= 2 && Math.abs(dx) > LB_SWIPE_MIN && Math.abs(dx) > Math.abs(dy)) {
        lbArmSwipeGuard();
        lbStep(dx < 0 ? 1 : -1);
        return;
      }
      if (Math.abs(dx) <= LB_TAP_SLOP && Math.abs(dy) <= LB_TAP_SLOP) lbOpenZoom();
    });
    doc.addEventListener("pointercancel", function (event) {
      if (!start) return;
      if (event && typeof event.pointerId === "number" && event.pointerId !== start.id) return;
      start = null;
    });
  }

  /* ── 观片器放大查看层（#lbZoom）────────────────────────────────
     #lbZoom 是 #lightbox 内的独立覆盖层（不进入浮层栈）：盖住书页 / 相框，
     退出后原观片器状态不变。支持滚轮 / 双指缩放（围绕指针焦点，1×–4×）、
     放大后单指拖动平移（限制在图片边缘内）、双击 / 双点切换 2.5× 与还原；
     点空白不关闭，Esc 先退出放大再退出观片器。 */
  function lbZoomEls() {
    return {
      layer: lbById("lbZoom"),
      stage: lbById("lbZoomStage"),
      canvas: lbById("lbZoomCanvas"),
      img: lbById("lbZoomImg"),
      spinner: lbById("lbZoomSpinner"),
      close: lbById("lbZoomClose"),
      opener: lbById("lbZoomOpen")
    };
  }

  function lbViewerStage() {
    var overlay = resolveOverlay("lightbox");
    return overlay && typeof overlay.querySelector === "function" ? overlay.querySelector(".lb-stage") : null;
  }

  function lbRound(n) {
    return Math.round(n * 1000) / 1000;
  }

  function lbCurrentPhotoSrc() {
    var state = lb.book;
    var bookImg = state && state.alive ? lbCurrentBookTarget() : null;
    var img = bookImg || lb.img || lbById("lbImg");
    if (!img) return "";
    if (img.currentSrc) return String(img.currentSrc);
    if (typeof img.getAttribute === "function") {
      var attr = img.getAttribute("src");
      if (attr) return String(attr);
    }
    return img.src ? String(img.src) : "";
  }

  function lbZoomCenterPoint(clientX, clientY) {
    var els = lbZoomEls();
    var box = els.canvas || els.stage;
    var rect = box && typeof box.getBoundingClientRect === "function" ? box.getBoundingClientRect() : null;
    if (!rect) return { x: clientX, y: clientY };
    return {
      x: clientX - (rect.left + rect.width / 2),
      y: clientY - (rect.top + rect.height / 2)
    };
  }

  /* 按原图宽高比把 #lbZoomImg 铺到画布能容纳的最大尺寸（允许放大铺满），
     布局盒即真实图片矩形，平移边界与变换都以它为准 */
  function lbZoomSyncFit() {
    var els = lbZoomEls();
    var img = els.img;
    var canvas = els.canvas;
    if (!img || !canvas) return false;
    var nw = Number(img.naturalWidth) || 0;
    var nh = Number(img.naturalHeight) || 0;
    var cw = Number(canvas.clientWidth) || 0;
    var ch = Number(canvas.clientHeight) || 0;
    if (!nw || !nh || !cw || !ch) return false;
    var ratio = Math.min(cw / nw, ch / nh);
    var w = nw * ratio;
    var h = nh * ratio;
    if (img.style) {
      img.style.width = lbRound(w) + "px";
      img.style.height = lbRound(h) + "px";
    }
    lbZoomState.fitW = w;
    lbZoomState.fitH = h;
    return true;
  }

  function lbZoomClampView(scale, tx, ty) {
    var s = Number(scale);
    if (!isFinite(s)) s = LB_ZOOM_MIN;
    s = Math.max(LB_ZOOM_MIN, Math.min(LB_ZOOM_MAX, s));
    if (s <= 1.001) return { scale: 1, tx: 0, ty: 0 };
    var els = lbZoomEls();
    var canvas = els.canvas;
    var img = els.img;
    var vw = canvas ? Number(canvas.clientWidth) || 0 : 0;
    var vh = canvas ? Number(canvas.clientHeight) || 0 : 0;
    var w = lbZoomState.fitW || (img ? Number(img.offsetWidth) || 0 : 0);
    var h = lbZoomState.fitH || (img ? Number(img.offsetHeight) || 0 : 0);
    var maxX = w && vw ? Math.max(0, (w * s - vw) / 2) : 0;
    var maxY = h && vh ? Math.max(0, (h * s - vh) / 2) : 0;
    var x = Number(tx);
    var y = Number(ty);
    if (!isFinite(x)) x = 0;
    if (!isFinite(y)) y = 0;
    x = Math.max(-maxX, Math.min(maxX, x));
    y = Math.max(-maxY, Math.min(maxY, y));
    return { scale: s, tx: x, ty: y };
  }

  function lbZoomSetView(scale, tx, ty) {
    var view = lbZoomClampView(scale, tx, ty);
    lbZoomState.scale = view.scale;
    lbZoomState.tx = view.tx;
    lbZoomState.ty = view.ty;
    var els = lbZoomEls();
    if (els.img && els.img.style) {
      if (view.scale === 1) {
        els.img.style.transform = "";
      } else {
        els.img.style.transform = "translate3d(" + lbRound(view.tx) + "px, " + lbRound(view.ty) + "px, 0) scale(" + lbRound(view.scale) + ")";
      }
    }
    if (els.stage && els.stage.classList) {
      els.stage.classList.toggle("is-zoomed", view.scale > 1.01);
    }
    return view;
  }

  function lbZoomToggleAt(clientX, clientY) {
    if (!lbZoomState.open) return;
    if (lbZoomState.scale > 1.05) {
      lbZoomSetView(1, 0, 0);
      return;
    }
    var p = lbZoomCenterPoint(clientX, clientY);
    var k = LB_ZOOM_DOUBLE / lbZoomState.scale;
    lbZoomSetView(LB_ZOOM_DOUBLE, p.x - k * (p.x - lbZoomState.tx), p.y - k * (p.y - lbZoomState.ty));
  }

  function lbZoomImageReady(token) {
    if (token !== lbZoomState.token || !lbZoomState.open || !lb.isOpen) return;
    var els = lbZoomEls();
    if (!els.img) return;
    els.img.classList.add("is-ready");
    if (els.spinner) els.spinner.classList.add("hidden");
    lbZoomSyncFit();
    lbZoomSetView(lbZoomState.scale, lbZoomState.tx, lbZoomState.ty);
  }

  function lbZoomOnImageLoad() {
    if (!lbZoomState.open || !lb.isOpen) return;
    lbZoomImageReady(lbZoomState.token);
  }

  function lbZoomOnImageError() {
    if (!lbZoomState.open || !lb.isOpen) return;
    var els = lbZoomEls();
    if (els.spinner) els.spinner.classList.add("hidden");
  }

  function lbOpenZoom() {
    if (!lb.isOpen || lbZoomState.open || !lb.items.length) return false;
    var els = lbZoomEls();
    if (!els.layer || !els.stage || !els.img) return false;
    var item = lb.items[lb.index] || {};
    var record = item.record || {};
    var currentSrc = lbCurrentPhotoSrc();
    if (!item.mediaId && !currentSrc) return false;
    var doc = getDoc();
    var token = (lbZoomState.token += 1);
    lbZoomState.open = true;
    lbZoomState.scale = 1;
    lbZoomState.tx = 0;
    lbZoomState.ty = 0;
    lbZoomState.fitW = 0;
    lbZoomState.fitH = 0;
    lbZoomState.pointers = {};
    lbZoomState.pinch = null;
    lbZoomState.pan = null;
    lbZoomState.lastTap = null;
    lbZoomState.restoreFocus = doc && doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : (els.opener || null);

    els.img.alt = item.title || record.title || "成长照片";
    els.img.classList.remove("is-ready");
    els.img.removeAttribute("src");
    if (els.img.style) {
      els.img.style.width = "";
      els.img.style.height = "";
      els.img.style.transform = "";
    }
    if (els.stage.classList) els.stage.classList.remove("is-zoomed", "is-dragging");
    if (els.spinner) els.spinner.classList.remove("hidden");
    els.layer.classList.add("is-open");
    els.layer.setAttribute("aria-hidden", "false");
    var viewerStage = lbViewerStage();
    if (viewerStage) {
      if (typeof viewerStage.setAttribute === "function") {
        viewerStage.setAttribute("inert", "");
        viewerStage.setAttribute("aria-hidden", "true");
      }
    }
    if (els.close) focusNode(els.close);

    if (currentSrc) {
      els.img.src = currentSrc;
      if (els.img.complete && els.img.naturalWidth > 0) lbZoomImageReady(token);
    }
    var mediaId = item.mediaId ? String(item.mediaId) : "";
    if (mediaId && typeof lb.getFullUrl === "function") {
      Promise.resolve().then(function () { return lb.getFullUrl(mediaId); }).then(function (url) {
        if (token !== lbZoomState.token || !lbZoomState.open || !lb.isOpen) return;
        if (!url) {
          if (!els.img.getAttribute("src") && els.spinner) els.spinner.classList.add("hidden");
          return;
        }
        var current = els.img.getAttribute("src") || "";
        if (current !== url) els.img.src = url;
        if (els.img.complete && els.img.naturalWidth > 0) lbZoomImageReady(token);
      }).catch(function () {
        if (token !== lbZoomState.token || !lbZoomState.open) return;
        if (!els.img.getAttribute("src") && els.spinner) els.spinner.classList.add("hidden");
      });
    }
    return true;
  }

  function lbCloseZoom() {
    if (!lbZoomState.open) return false;
    lbZoomState.open = false;
    lbZoomState.token += 1;
    lbZoomState.scale = 1;
    lbZoomState.tx = 0;
    lbZoomState.ty = 0;
    lbZoomState.fitW = 0;
    lbZoomState.fitH = 0;
    lbZoomState.pointers = {};
    lbZoomState.pinch = null;
    lbZoomState.pan = null;
    lbZoomState.lastTap = null;
    var els = lbZoomEls();
    if (els.layer) {
      els.layer.classList.remove("is-open");
      els.layer.setAttribute("aria-hidden", "true");
    }
    if (els.img) {
      els.img.classList.remove("is-ready");
      els.img.removeAttribute("src");
      els.img.alt = "";
      if (els.img.style) {
        els.img.style.width = "";
        els.img.style.height = "";
        els.img.style.transform = "";
      }
    }
    if (els.spinner) els.spinner.classList.add("hidden");
    if (els.stage && els.stage.classList) els.stage.classList.remove("is-zoomed", "is-dragging");
    var viewerStage = lbViewerStage();
    if (viewerStage && typeof viewerStage.removeAttribute === "function") {
      viewerStage.removeAttribute("inert");
      viewerStage.removeAttribute("aria-hidden");
    }
    var restore = lbZoomState.restoreFocus;
    lbZoomState.restoreFocus = null;
    if (lb.isOpen) {
      if (els.opener) focusNode(els.opener);
      else if (restore && restore.nodeType === 1) focusNode(restore);
    }
    return true;
  }

  function lbZoomPointerId(event) {
    return event && event.pointerId != null ? event.pointerId : 1;
  }

  function lbZoomStartPinch(ids) {
    var p1 = lbZoomState.pointers[ids[0]];
    var p2 = lbZoomState.pointers[ids[1]];
    if (!p1 || !p2) return;
    var c1 = lbZoomCenterPoint(p1.x, p1.y);
    var c2 = lbZoomCenterPoint(p2.x, p2.y);
    var dx = p2.x - p1.x;
    var dy = p2.y - p1.y;
    var dist = Math.sqrt(dx * dx + dy * dy) || 1;
    lbZoomState.pinch = {
      startDist: dist,
      startScale: lbZoomState.scale,
      startTx: lbZoomState.tx,
      startTy: lbZoomState.ty,
      midX: (c1.x + c2.x) / 2,
      midY: (c1.y + c2.y) / 2
    };
  }

  function lbZoomPointerDown(event) {
    if (!lbZoomState.open || !lb.isOpen) return;
    if (event.pointerType === "mouse" && typeof event.button === "number" && event.button !== 0) return;
    if (typeof event.preventDefault === "function") {
      try { event.preventDefault(); } catch (error) { /* 忽略 */ }
    }
    var id = lbZoomPointerId(event);
    var x = Number(event.clientX) || 0;
    var y = Number(event.clientY) || 0;
    lbZoomState.pointers[id] = { x: x, y: y, sx: x, sy: y, startTime: Date.now(), moved: false };
    var stage = lbZoomEls().stage;
    if (stage && typeof stage.setPointerCapture === "function") {
      try { stage.setPointerCapture(id); } catch (error) { /* 合成事件无活动指针 */ }
    }
    var ids = Object.keys(lbZoomState.pointers);
    if (ids.length === 2) {
      lbZoomState.pan = null;
      lbZoomState.lastTap = null;
      lbZoomStartPinch(ids);
    } else if (ids.length === 1) {
      lbZoomState.pinch = null;
      lbZoomState.pan = {
        id: id,
        startX: x,
        startY: y,
        startTx: lbZoomState.tx,
        startTy: lbZoomState.ty
      };
    } else if (ids.length > 2) {
      lbZoomState.pinch = null;
      lbZoomState.pan = null;
    }
  }

  function lbZoomPointerMove(event) {
    if (!lbZoomState.open || !lb.isOpen) return;
    var id = lbZoomPointerId(event);
    var p = lbZoomState.pointers[id];
    if (!p) return;
    var x = Number(event.clientX) || 0;
    var y = Number(event.clientY) || 0;
    p.x = x;
    p.y = y;
    if (Math.abs(x - p.sx) > LB_TAP_SLOP || Math.abs(y - p.sy) > LB_TAP_SLOP) p.moved = true;
    var ids = Object.keys(lbZoomState.pointers);
    if (ids.length >= 2) {
      if (!lbZoomState.pinch) lbZoomStartPinch(ids);
      var pinch = lbZoomState.pinch;
      if (!pinch) return;
      var p1 = lbZoomState.pointers[ids[0]];
      var p2 = lbZoomState.pointers[ids[1]];
      if (!p1 || !p2) return;
      var dx = p2.x - p1.x;
      var dy = p2.y - p1.y;
      var dist = Math.sqrt(dx * dx + dy * dy) || 1;
      var next = Math.max(LB_ZOOM_MIN, Math.min(LB_ZOOM_MAX, pinch.startScale * (dist / pinch.startDist)));
      var mid = lbZoomCenterPoint((p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
      var k = next / pinch.startScale;
      if (typeof event.preventDefault === "function") event.preventDefault();
      lbZoomSetView(next, mid.x - k * (pinch.midX - pinch.startTx), mid.y - k * (pinch.midY - pinch.startTy));
      return;
    }
    var pan = lbZoomState.pan;
    if (!pan || pan.id !== id || lbZoomState.scale <= 1.001) return;
    if (p.moved) {
      var stage = lbZoomEls().stage;
      if (stage && stage.classList) stage.classList.add("is-dragging");
    }
    if (typeof event.preventDefault === "function") event.preventDefault();
    lbZoomSetView(lbZoomState.scale, pan.startTx + (x - pan.startX), pan.startTy + (y - pan.startY));
  }

  function lbZoomReleasePointer(id, event, allowTap) {
    var pointers = lbZoomState.pointers;
    var p = pointers[id];
    if (!p) return;
    var x = event && typeof event.clientX === "number" ? event.clientX : p.x;
    var y = event && typeof event.clientY === "number" ? event.clientY : p.y;
    if (Math.abs(x - p.sx) > LB_TAP_SLOP || Math.abs(y - p.sy) > LB_TAP_SLOP) p.moved = true;
    p.x = x;
    p.y = y;
    var hadMultiple = Object.keys(pointers).length >= 2;
    delete pointers[id];
    var idsAfter = Object.keys(pointers);
    if (idsAfter.length === 1) {
      var remain = pointers[idsAfter[0]];
      remain.moved = true;
      lbZoomState.pinch = null;
      lbZoomState.pan = {
        id: idsAfter[0],
        startX: remain.x,
        startY: remain.y,
        startTx: lbZoomState.tx,
        startTy: lbZoomState.ty
      };
      lbZoomState.lastTap = null;
      return;
    }
    if (idsAfter.length > 1) {
      lbZoomState.pinch = null;
      lbZoomState.pan = null;
      return;
    }
    lbZoomState.pinch = null;
    lbZoomState.pan = null;
    var stage = lbZoomEls().stage;
    if (stage && stage.classList) stage.classList.remove("is-dragging");
    if (!allowTap || hadMultiple || p.moved) return;
    var now = Date.now();
    if (now - p.startTime > LB_TAP_MAX_MS) return;
    var last = lbZoomState.lastTap;
    if (last && now - last.time <= LB_DOUBLE_TAP_MS) {
      var ddx = x - last.x;
      var ddy = y - last.y;
      if (ddx * ddx + ddy * ddy <= LB_DOUBLE_TAP_DIST * LB_DOUBLE_TAP_DIST) {
        lbZoomState.lastTap = null;
        lbZoomToggleAt(x, y);
        return;
      }
    }
    lbZoomState.lastTap = { time: now, x: x, y: y };
  }

  function lbZoomOnPointerUp(event) {
    if (!lbZoomState.open || !lb.isOpen) return;
    lbZoomReleasePointer(lbZoomPointerId(event), event, true);
  }

  function lbZoomOnPointerCancel(event) {
    if (!lbZoomState.open || !lb.isOpen) return;
    lbZoomReleasePointer(lbZoomPointerId(event), event, false);
  }

  function lbZoomWheel(event) {
    if (!lbZoomState.open || !lb.isOpen) return;
    if (typeof event.preventDefault === "function") event.preventDefault();
    var delta = Number(event.deltaY) || 0;
    if (!delta) return;
    var step = Math.max(-300, Math.min(300, delta));
    var factor = Math.exp(-step * 0.0015);
    var next = Math.max(LB_ZOOM_MIN, Math.min(LB_ZOOM_MAX, lbZoomState.scale * factor));
    if (Math.abs(next - lbZoomState.scale) < 0.0005) return;
    var p = lbZoomCenterPoint(Number(event.clientX) || 0, Number(event.clientY) || 0);
    var k = next / lbZoomState.scale;
    lbZoomState.lastTap = null;
    lbZoomSetView(next, p.x - k * (p.x - lbZoomState.tx), p.y - k * (p.y - lbZoomState.ty));
  }

  function lbZoomOnResize() {
    if (!lbZoomState.open || !lb.isOpen) return;
    lbZoomSyncFit();
    lbZoomSetView(lbZoomState.scale, lbZoomState.tx, lbZoomState.ty);
  }

  function lbBindZoom(doc) {
    var els = lbZoomEls();
    if (els.opener) {
      els.opener.addEventListener("click", function (event) {
        if (event && typeof event.preventDefault === "function") event.preventDefault();
        lbOpenZoom();
      });
    }
    if (els.close) {
      els.close.addEventListener("click", function (event) {
        if (event && typeof event.preventDefault === "function") event.preventDefault();
        lbCloseZoom();
      });
    }
    if (els.stage) {
      els.stage.addEventListener("pointerdown", lbZoomPointerDown);
      els.stage.addEventListener("wheel", lbZoomWheel, { passive: false });
    }
    if (els.img) {
      els.img.addEventListener("load", lbZoomOnImageLoad);
      els.img.addEventListener("error", lbZoomOnImageError);
    }
    doc.addEventListener("pointermove", lbZoomPointerMove);
    doc.addEventListener("pointerup", lbZoomOnPointerUp);
    doc.addEventListener("pointercancel", lbZoomOnPointerCancel);
    if (typeof root.addEventListener === "function") root.addEventListener("resize", lbZoomOnResize);
  }

  function onLightboxClosed(overlay) {
    if (!overlay || overlay.id !== "lightbox") return;
    lb.isOpen = false;
    lbCloseZoom();
    lb.token += 1;
    lbDestroyBook();
    lb.items = [];
    lb.index = 0;
    lb.desiredSrc = "";
    lb.desiredIsFull = false;
    lb.fullApplied = false;
    lb.swipeGuard = false;
    lb.bookDrag = null;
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
    var editBtn = doc.getElementById("lbEditRecord");
    if (editBtn) {
      editBtn.setAttribute("data-record-id", "");
      editBtn.classList.add("hidden");
    }
    lb.saveBusy = false;
    var saveBtn = doc.getElementById("lbSave");
    if (saveBtn) saveBtn.disabled = false;
  }

  /* ── 保存 / 分享当前照片（观片器说明卡按钮） ────────────────────
     优先 Web Share API 分享文件（手机分享面板可直接存相册 / 发微信），
     不支持或分享失败时回退 <a download> 下载原图；用户主动取消分享不触发下载。 */
  function lbSaveExt(mime) {
    var type = String(mime || "").toLowerCase();
    if (type.indexOf("image/png") === 0) return "png";
    if (type.indexOf("image/gif") === 0) return "gif";
    if (type.indexOf("image/webp") === 0) return "webp";
    return "jpg";
  }

  function lbSaveFilename(item, mime) {
    var record = (item && item.record) || {};
    var rawTitle = item && item.title ? String(item.title) : (record.title ? String(record.title) : "");
    var title = rawTitle.replace(/[\\/:*?"<>|\r\n\t]+/g, "").trim().slice(0, 40);
    var date = record.happened_on ? String(record.happened_on).slice(0, 10) : "";
    var base = title || (date ? "footprints-" + date : "footprints");
    if (title && date && title.indexOf(date.slice(0, 4)) === -1) base = title + "-" + date;
    return base + "." + lbSaveExt(mime);
  }

  function lbResolveSaveUrl(item) {
    var mediaId = item && item.mediaId ? String(item.mediaId) : "";
    var fallback = "";
    if (lb.img && lb.img.src) fallback = String(lb.img.src);
    if (!fallback && typeof lbCurrentBookTarget === "function") {
      var target = lbCurrentBookTarget();
      if (target && target.src) fallback = String(target.src);
    }
    if (mediaId && typeof lb.getFullUrl === "function") {
      try {
        var pending = lb.getFullUrl(mediaId);
        if (pending && typeof pending.then === "function") {
          return Promise.resolve(pending).then(function (url) {
            return url || fallback;
          }, function () { return fallback; });
        }
      } catch (error) { /* 回退当前显示图片 */ }
    }
    return Promise.resolve(fallback);
  }

  function lbFetchBlob(url) {
    if (!url || typeof root.fetch !== "function") return Promise.resolve(null);
    try {
      return Promise.resolve(root.fetch(url)).then(function (response) {
        if (!response || (typeof response.ok === "boolean" && !response.ok)) return null;
        return typeof response.blob === "function" ? response.blob() : null;
      }).catch(function () { return null; });
    } catch (error) {
      return Promise.resolve(null);
    }
  }

  function lbDownloadPhoto(url, filename) {
    var doc = getDoc();
    if (!doc || !url) return false;
    var a = doc.createElement("a");
    a.href = url;
    a.download = filename || "";
    a.rel = "noopener";
    if (a.style) a.style.display = "none";
    var parent = doc.body || doc.documentElement;
    if (parent && typeof parent.appendChild === "function") parent.appendChild(a);
    try {
      if (typeof a.click === "function") a.click();
      else return false;
    } catch (error) {
      return false;
    }
    root.setTimeout(function () {
      if (a.parentNode && typeof a.parentNode.removeChild === "function") a.parentNode.removeChild(a);
    }, 1000);
    return true;
  }

  function lbCanShareFiles(file) {
    try {
      return !!(root.navigator &&
        typeof root.navigator.share === "function" &&
        typeof root.navigator.canShare === "function" &&
        file && root.navigator.canShare({ files: [file] }));
    } catch (error) {
      return false;
    }
  }

  async function saveLightboxPhoto() {
    if (!lb.isOpen || !lb.items || !lb.items.length) return false;
    var item = lb.items[lb.index];
    if (!item || !item.mediaId) return false;
    if (lb.saveBusy) return false;
    var btn = lbById("lbSave");
    lb.saveBusy = true;
    if (btn) btn.disabled = true;
    try {
      var url = await lbResolveSaveUrl(item);
      if (!url) {
        toast("照片还没准备好，请稍后再试。", "error");
        return false;
      }
      var blob = await lbFetchBlob(url);
      var mime = blob && blob.type ? String(blob.type) : "";
      var filename = lbSaveFilename(item, mime);
      var file = null;
      if (blob) {
        if (typeof root.File === "function") {
          try { file = new root.File([blob], filename, { type: mime || "image/jpeg" }); }
          catch (error) { file = null; }
        }
        if (!file && typeof blob.name === "string") file = blob;
      }
      if (file && lbCanShareFiles(file)) {
        try {
          var record = item.record || {};
          await root.navigator.share({
            files: [file],
            title: item.title || record.title || "成长照片"
          });
          return true;
        } catch (error) {
          if (error && error.name === "AbortError") return false;
          /* 分享失败（含手势失效）回退下载 */
        }
      }
      var downloaded = lbDownloadPhoto(url, filename);
      if (!downloaded) toast("保存失败，请稍后重试。", "error");
      return downloaded;
    } finally {
      lb.saveBusy = false;
      if (btn) btn.disabled = false;
    }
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
    var frame = doc.getElementById("lbFrame");
    if (frame) lbBindSwipe(frame);
    var bookWrap = doc.getElementById("lbBookWrap");
    if (bookWrap) lbBindBookPrevDrag(bookWrap);
    var saveBtn = doc.getElementById("lbSave");
    if (saveBtn) saveBtn.addEventListener("click", function () { saveLightboxPhoto(); });
    lbBindZoom(doc);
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
    if (lbUseBookMode() && lbOpenBook(idx)) {
      var bookTargetImg = lbCurrentBookTarget();
      if (opener && opener.nodeType === 1 && bookTargetImg) lightboxMotion("lightboxFlyIn", opener, bookTargetImg);
      return;
    }
    lbShowItem(idx);
    /* 浮层已显示且当前条目已就位后，从触发缩略图飞入相框（opener 非元素时内部跳过） */
    if (opener && opener.nodeType === 1) lightboxMotion("lightboxFlyIn", opener);
  }

  root.FootprintsUI = root.FootprintsUI || {};
  root.FootprintsUI.toast = toast;
  root.FootprintsUI.openOverlay = openOverlay;
  root.FootprintsUI.closeOverlay = closeOverlay;
  root.FootprintsUI.onOverlayClose = onOverlayClose;
  root.FootprintsUI.initOverlays = initOverlays;
  root.FootprintsUI.showDragOverlay = showDragOverlay;
  root.FootprintsUI.initLightbox = initLightbox;
  root.FootprintsUI.openLightbox = openLightbox;
  root.FootprintsUI.currentLightboxMediaId = currentLightboxMediaId;
  root.FootprintsUI.saveLightboxPhoto = saveLightboxPhoto;
})(typeof window !== "undefined" ? window : globalThis);
