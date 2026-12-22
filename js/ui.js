/* ═══════════════════════════════════════════════════════════════
   ui.js — 通用浮层 UI（window.FootprintsUI）
   - toast(message, kind)：在 #toastHost 中弹出胶囊提示，3.2s 后自动滑出移除。
   - openOverlay(id, opener) / closeOverlay(id)：[data-overlay] 浮层开关。
     唯一显隐机制：CSS `[data-overlay]{display:none}` + `.open{display:grid}`，
     aria-hidden 同步；打开时锁 body 滚动并移入焦点，关闭时恢复原焦点。
     开闭顺序记录在栈中，Esc 关闭最上层。
   - initOverlays()：绑定（幂等）Esc、Tab 焦点圈闭、[data-overlay-close]
     点击、以及点击遮罩本身（事件目标为 [data-overlay] 容器）关闭。
   - showDragOverlay(on)：全页拖拽遮罩 #dragOverlay 显隐（不属于浮层栈）。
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
    entry.el.classList.remove("open");
    entry.el.setAttribute("aria-hidden", "true");

    if (!overlayStack.length) {
      if (doc.body) doc.body.classList.remove("overlay-open");
      if (doc.documentElement) doc.documentElement.classList.remove("overlay-open");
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
        closeOverlay(owner);
      }
      return;
    }

    /* 点击遮罩本身（卡片之外的容器区域）关闭对应浮层 */
    if (typeof target.hasAttribute === "function" && target.hasAttribute("data-overlay")) {
      if (stackIndexOf(target) !== -1) closeOverlay(target);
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

  root.FootprintsUI = root.FootprintsUI || {};
  root.FootprintsUI.toast = toast;
  root.FootprintsUI.openOverlay = openOverlay;
  root.FootprintsUI.closeOverlay = closeOverlay;
  root.FootprintsUI.initOverlays = initOverlays;
  root.FootprintsUI.showDragOverlay = showDragOverlay;
})(typeof window !== "undefined" ? window : globalThis);
