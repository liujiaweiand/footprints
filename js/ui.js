/* ═══════════════════════════════════════════════════════════════
   ui.js — 通用浮层 UI（window.FootprintsUI）
   当前提供 toast(message, kind)：在 #toastHost 中弹出胶囊提示，
   3.2s 后自动滑出移除。浮层 / 观片器在后续任务追加。
   ═══════════════════════════════════════════════════════════════ */
(function (root) {
  "use strict";

  var TOAST_VISIBLE_MS = 3200;
  var TOAST_EXIT_MS = 320;

  function toast(message, kind) {
    var doc = root.document;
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

  root.FootprintsUI = root.FootprintsUI || {};
  root.FootprintsUI.toast = toast;
})(typeof window !== "undefined" ? window : globalThis);
