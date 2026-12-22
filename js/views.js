/* ═══════════════════════════════════════════════════════════════
   views.js — 视图渲染（window.FootprintsViews）
   本任务提供：el(tag, className, text) 与临时 renderHome(root, model)
   （「记录列表（临时）」+ 两个临时入口按钮 + 每条记录一行），
   Task 9 会用正式首页长卷替换 renderHome；polaroid / emptyState 也由后续任务追加。
   所有文本通过 textContent 写入。
   ═══════════════════════════════════════════════════════════════ */
(function (root) {
  "use strict";

  var KIND_LABELS = { photo: "照片", milestone: "里程碑", diary: "日记" };

  function el(tag, className, text) {
    var node = root.document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  /* 兜底：未传 records 时，从 home（pickHomeData 结果）里去重还原记录 */
  function recordsFromHome(home) {
    var data = home || {};
    var seen = {};
    var out = [];
    function collect(list) {
      var items = Array.isArray(list) ? list : [];
      for (var i = 0; i < items.length; i += 1) {
        var item = items[i];
        var record = item && item.record ? item.record : item;
        if (!record || typeof record !== "object") continue;
        var key = record.id || ("__row_" + out.length);
        if (seen[key]) continue;
        seen[key] = true;
        out.push(record);
      }
    }
    collect(data.photos);
    collect(data.milestones);
    collect(data.diaries);
    return out;
  }

  /* 临时首屏列表（Task 9 替换为正式 renderHome(root, { profile, home })） */
  function renderHome(rootEl, model) {
    if (!rootEl) return;
    var data = model || {};
    var L = root.FootprintsLib;
    var records = Array.isArray(data.records) ? data.records.slice() : recordsFromHome(data.home);
    if (L && typeof L.sortByDateDesc === "function") records = L.sortByDateDesc(records);

    rootEl.textContent = "";
    var wrap = el("div", "home-temp");
    wrap.appendChild(el("h2", "home-temp-title", "记录列表（临时）"));

    var actions = el("div", "home-temp-actions");
    var milestoneBtn = el("button", "btn primary", "记录里程碑");
    milestoneBtn.type = "button";
    milestoneBtn.setAttribute("data-action", "open-editor");
    milestoneBtn.setAttribute("data-kind", "milestone");
    actions.appendChild(milestoneBtn);
    var diaryBtn = el("button", "btn ghost", "写一篇");
    diaryBtn.type = "button";
    diaryBtn.setAttribute("data-action", "open-editor");
    diaryBtn.setAttribute("data-kind", "diary");
    actions.appendChild(diaryBtn);
    wrap.appendChild(actions);

    if (!records.length) {
      wrap.appendChild(el("div", "empty", "还没有记录，先贴一张照片或写一篇日记吧。"));
      rootEl.appendChild(wrap);
      return;
    }

    var list = el("ul", "home-temp-list");
    records.forEach(function (record) {
      if (!record) return;
      var row = el("li", "home-temp-row");
      var mediaPaths = Array.isArray(record.media_paths) ? record.media_paths : [];
      var firstMediaId = mediaPaths.length ? mediaPaths[0] : "";
      if (firstMediaId) {
        var thumbBtn = el("button", "home-temp-thumb");
        thumbBtn.type = "button";
        thumbBtn.setAttribute("data-action", "open-lightbox");
        thumbBtn.setAttribute("data-list", "record");
        thumbBtn.setAttribute("data-record-id", record.id || "");
        var img = el("img");
        img.alt = record.title || "成长照片";
        img.setAttribute("data-media-id", firstMediaId);
        img.setAttribute("data-variant", "thumb");
        img.setAttribute("loading", "lazy");
        thumbBtn.appendChild(img);
        row.appendChild(thumbBtn);
      }
      var body = el("div", "home-temp-body");
      body.appendChild(el("h3", "home-temp-row-title", record.title || "未命名记录"));
      var dateText = L && typeof L.formatDate === "function"
        ? L.formatDate(record.happened_on)
        : String(record.happened_on || "");
      var kindLabel = KIND_LABELS[record.kind] || "";
      body.appendChild(el("p", "home-temp-row-meta", kindLabel ? dateText + " · " + kindLabel : dateText));
      row.appendChild(body);
      list.appendChild(row);
    });
    wrap.appendChild(list);
    rootEl.appendChild(wrap);
  }

  root.FootprintsViews = root.FootprintsViews || {};
  root.FootprintsViews.el = el;
  root.FootprintsViews.renderHome = renderHome;
})(typeof window !== "undefined" ? window : globalThis);
