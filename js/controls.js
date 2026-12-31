/* ═══════════════════════════════════════════════════════════════
   controls.js — 表单自定义控件（window.FootprintsControls）
   - 日期选择器：增强 input[type="date"]，隐藏原生控件，弹出绘本风日历
     弹层；原生 input 仍是值来源（value 读写 / change 事件保持不变）。
   - 下拉选择器：增强 select，隐藏原生控件，弹出粉彩列表弹层；原生
     select 仍是值来源。
   - init()：自动增强页面上的日期与下拉控件，并创建日历弹层。
   - sync(el)：代码直接修改原生控件 value 后，同步自定义控件显示。
   - closeAll()：关闭已打开的日历 / 下拉弹层（浮层关闭时调用）。
   所有文本通过 textContent / 属性写入，不拼接 HTML 字符串。
   ═══════════════════════════════════════════════════════════════ */
(function (root) {
  "use strict";

  var SVG_NS = "http://www.w3.org/2000/svg";
  var WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];
  var initialized = false;
  var uid = 0;
  var cal = {
    layer: null,
    dialog: null,
    title: null,
    grid: null,
    open: false,
    input: null,
    trigger: null,
    viewYear: 0,
    viewMonth: 0
  };
  var openSelect = null;

  function getDoc() {
    return root.document || null;
  }

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function parseYmd(value) {
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
    if (!match) return null;
    var year = Number(match[1]);
    var month = Number(match[2]) - 1;
    var day = Number(match[3]);
    var date = new Date(year, month, day);
    if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) return null;
    return { year: year, month: month, day: day };
  }

  function toYmd(year, month, day) {
    return year + "-" + pad2(month + 1) + "-" + pad2(day);
  }

  function formatDisplay(value) {
    var parts = parseYmd(value);
    if (!parts) return "";
    /* 与内容区日期（2026.12.20）保持同一绘本排印格式 */
    return parts.year + "." + pad2(parts.month + 1) + "." + pad2(parts.day);
  }

  function todayParts() {
    var now = new Date();
    return {
      year: now.getFullYear(),
      month: now.getMonth(),
      day: now.getDate(),
      value: toYmd(now.getFullYear(), now.getMonth(), now.getDate())
    };
  }

  /* 固定周一为每周首日；返回完整周行（4–6 行，首尾补相邻月份日期） */
  function monthCells(year, month) {
    var first = new Date(year, month, 1);
    var y = first.getFullYear();
    var m = first.getMonth();
    var offset = (first.getDay() + 6) % 7;
    var daysInMonth = new Date(y, m + 1, 0).getDate();
    var prevDays = new Date(y, m, 0).getDate();
    var weeks = Math.ceil((offset + daysInMonth) / 7);
    var cells = [];
    for (var i = 0; i < weeks * 7; i += 1) {
      var dayNum = i - offset + 1;
      var cy = y;
      var cm = m;
      var cd = dayNum;
      var outside = false;
      if (dayNum <= 0) {
        outside = true;
        cm = m - 1;
        if (cm < 0) {
          cm = 11;
          cy -= 1;
        }
        cd = prevDays + dayNum;
      } else if (dayNum > daysInMonth) {
        outside = true;
        cm = m + 1;
        if (cm > 11) {
          cm = 0;
          cy += 1;
        }
        cd = dayNum - daysInMonth;
      }
      cells.push({
        year: cy,
        month: cm,
        day: cd,
        value: toYmd(cy, cm, cd),
        outside: outside
      });
    }
    return cells;
  }

  function svgUse(doc, symbolId, className, viewBox) {
    var svg = doc.createElementNS(SVG_NS, "svg");
    if (className) svg.setAttribute("class", className);
    svg.setAttribute("viewBox", viewBox || "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    var use = doc.createElementNS(SVG_NS, "use");
    use.setAttribute("href", "#" + symbolId);
    svg.appendChild(use);
    return svg;
  }

  function closestEl(node, selector) {
    var current = node;
    while (current && current.nodeType === 1) {
      if (typeof current.matches === "function" && current.matches(selector)) return current;
      current = current.parentNode;
    }
    return null;
  }

  function focusNode(node) {
    if (!node || typeof node.focus !== "function") return;
    try {
      node.focus({ preventScroll: true });
    } catch (error) {
      try { node.focus(); } catch (e2) { /* 忽略 */ }
    }
  }

  function fireEvent(el, name) {
    try {
      if (typeof root.Event === "function") el.dispatchEvent(new root.Event(name, { bubbles: true }));
    } catch (error) { /* 忽略 */ }
  }

  function stopEvent(event) {
    if (!event) return;
    if (typeof event.preventDefault === "function") event.preventDefault();
    if (typeof event.stopPropagation === "function") event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
  }

  /* ── 日期选择器 ─────────────────────────────────────────────── */
  function syncDateInput(input) {
    if (!input) return;
    var trigger = input._fpDateTrigger;
    var valueEl = input._fpDateValue;
    if (!trigger || !valueEl) return;
    var display = formatDisplay(input.value);
    valueEl.textContent = display || "选择日期";
    trigger.classList.toggle("is-empty", !display);
  }

  function applyDateValue(input, value) {
    if (!input) return;
    input.value = value;
    syncDateInput(input);
    fireEvent(input, "input");
    fireEvent(input, "change");
  }

  function ensureCalendarLayer() {
    var doc = getDoc();
    if (!doc || cal.layer) return;
    var host = doc.body || doc.documentElement;
    if (!host) return;

    var layer = doc.createElement("div");
    layer.className = "calendar-layer";
    layer.id = "fpCalendarLayer";
    layer.hidden = true;

    var backdrop = doc.createElement("div");
    backdrop.className = "calendar-backdrop";
    layer.appendChild(backdrop);

    var dialog = doc.createElement("div");
    dialog.className = "calendar-dialog";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "fpCalendarTitle");

    var head = doc.createElement("div");
    head.className = "calendar-head";
    var prev = doc.createElement("button");
    prev.type = "button";
    prev.id = "fpCalendarPrev";
    prev.className = "calendar-nav";
    prev.setAttribute("aria-label", "上个月");
    prev.appendChild(svgUse(doc, "ico-prev", "calendar-nav-icon", "0 0 24 24"));
    var title = doc.createElement("h3");
    title.id = "fpCalendarTitle";
    title.className = "calendar-title";
    title.setAttribute("aria-live", "polite");
    var next = doc.createElement("button");
    next.type = "button";
    next.id = "fpCalendarNext";
    next.className = "calendar-nav";
    next.setAttribute("aria-label", "下个月");
    next.appendChild(svgUse(doc, "ico-next", "calendar-nav-icon", "0 0 24 24"));
    head.appendChild(prev);
    head.appendChild(title);
    head.appendChild(next);
    dialog.appendChild(head);

    var weekdays = doc.createElement("div");
    weekdays.className = "calendar-weekdays";
    weekdays.setAttribute("aria-hidden", "true");
    for (var i = 0; i < WEEKDAYS.length; i += 1) {
      var wd = doc.createElement("span");
      wd.textContent = WEEKDAYS[i];
      weekdays.appendChild(wd);
    }
    dialog.appendChild(weekdays);

    var grid = doc.createElement("div");
    grid.className = "calendar-grid";
    grid.id = "fpCalendarGrid";
    dialog.appendChild(grid);

    var foot = doc.createElement("div");
    foot.className = "calendar-foot";
    var clearBtn = doc.createElement("button");
    clearBtn.type = "button";
    clearBtn.id = "fpCalendarClear";
    clearBtn.className = "btn ghost calendar-clear";
    clearBtn.textContent = "清除";
    var todayBtn = doc.createElement("button");
    todayBtn.type = "button";
    todayBtn.id = "fpCalendarToday";
    todayBtn.className = "btn primary calendar-today";
    todayBtn.textContent = "今天";
    foot.appendChild(clearBtn);
    foot.appendChild(todayBtn);
    dialog.appendChild(foot);

    layer.appendChild(dialog);
    host.appendChild(layer);

    cal.layer = layer;
    cal.dialog = dialog;
    cal.title = title;
    cal.grid = grid;

    backdrop.addEventListener("click", function (event) {
      stopEvent(event);
      closeCalendar(true);
    });
    prev.addEventListener("click", function () {
      shiftCalendar(-1);
    });
    next.addEventListener("click", function () {
      shiftCalendar(1);
    });
    clearBtn.addEventListener("click", function () {
      if (!cal.open || !cal.input) return;
      applyDateValue(cal.input, "");
      closeCalendar(true);
    });
    todayBtn.addEventListener("click", function () {
      if (!cal.open || !cal.input) return;
      applyDateValue(cal.input, todayParts().value);
      closeCalendar(true);
    });
    grid.addEventListener("click", function (event) {
      if (!cal.open || !cal.input) return;
      var btn = closestEl(event.target, ".calendar-day");
      if (!btn) return;
      var value = btn.getAttribute("data-date");
      if (!value) return;
      applyDateValue(cal.input, value);
      closeCalendar(true);
    });
    grid.addEventListener("keydown", onCalendarGridKeydown);
  }

  function renderCalendar(focusValue) {
    var doc = getDoc();
    if (!doc || !cal.grid) return;
    cal.title.textContent = cal.viewYear + "年" + (cal.viewMonth + 1) + "月";
    var selected = cal.input ? cal.input.value : "";
    var todayValue = todayParts().value;
    var cells = monthCells(cal.viewYear, cal.viewMonth);
    cal.grid.textContent = "";
    for (var i = 0; i < cells.length; i += 1) {
      var cell = cells[i];
      var btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "calendar-day" +
        (cell.outside ? " is-outside" : "") +
        (cell.value === selected ? " is-selected" : "") +
        (cell.value === todayValue ? " is-today" : "");
      btn.textContent = String(cell.day);
      btn.setAttribute("data-date", cell.value);
      btn.setAttribute("aria-label", cell.year + "年" + (cell.month + 1) + "月" + cell.day + "日");
      btn.setAttribute("aria-pressed", cell.value === selected ? "true" : "false");
      if (cell.value === todayValue) btn.setAttribute("aria-current", "date");
      cal.grid.appendChild(btn);
    }
    if (focusValue) {
      var target = cal.grid.querySelector('[data-date="' + focusValue + '"]');
      if (target) focusNode(target);
    }
  }

  function shiftCalendar(delta) {
    if (!cal.open) return;
    var d = new Date(cal.viewYear, cal.viewMonth + delta, 1);
    cal.viewYear = d.getFullYear();
    cal.viewMonth = d.getMonth();
    renderCalendar();
  }

  function focusCalendarDate(value) {
    var parts = parseYmd(value);
    if (!parts) return;
    cal.viewYear = parts.year;
    cal.viewMonth = parts.month;
    renderCalendar(value);
  }

  function onCalendarGridKeydown(event) {
    var target = closestEl(event.target, ".calendar-day");
    if (!target) return;
    var key = event.key;
    var parts = parseYmd(target.getAttribute("data-date"));
    if (!parts) return;
    if (key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown") {
      if (typeof event.preventDefault === "function") event.preventDefault();
      var delta = key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : key === "ArrowUp" ? -7 : 7;
      var next = new Date(parts.year, parts.month, parts.day + delta);
      focusCalendarDate(toYmd(next.getFullYear(), next.getMonth(), next.getDate()));
      return;
    }
    if (key === "PageUp" || key === "PageDown") {
      if (typeof event.preventDefault === "function") event.preventDefault();
      var monthDelta = key === "PageUp" ? -1 : 1;
      var monthStart = new Date(parts.year, parts.month + monthDelta, 1);
      var daysInMonth = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0).getDate();
      var day = Math.min(parts.day, daysInMonth);
      focusCalendarDate(toYmd(monthStart.getFullYear(), monthStart.getMonth(), day));
      return;
    }
    if (key === "Home" || key === "End") {
      if (typeof event.preventDefault === "function") event.preventDefault();
      var edge = key === "Home"
        ? new Date(parts.year, parts.month, 1)
        : new Date(parts.year, parts.month + 1, 0);
      focusCalendarDate(toYmd(edge.getFullYear(), edge.getMonth(), edge.getDate()));
    }
  }

  function openCalendar(input, trigger) {
    var doc = getDoc();
    if (!doc || !input || !trigger) return;
    ensureCalendarLayer();
    if (!cal.layer) return;
    closeSelectMenu(false);
    if (cal.open) closeCalendar(false);
    var parts = parseYmd(input.value);
    var today = todayParts();
    cal.open = true;
    cal.input = input;
    cal.trigger = trigger;
    cal.viewYear = parts ? parts.year : today.year;
    cal.viewMonth = parts ? parts.month : today.month;
    cal.layer.hidden = false;
    cal.layer.classList.add("is-open");
    if (doc.body) doc.body.classList.add("calendar-open");
    if (doc.documentElement) doc.documentElement.classList.add("calendar-open");
    trigger.setAttribute("aria-expanded", "true");
    renderCalendar();
    var selected = input.value;
    var cell = selected ? cal.grid.querySelector('[data-date="' + selected + '"]') : null;
    if (!cell) cell = cal.grid.querySelector('[data-date="' + today.value + '"]');
    if (!cell) cell = cal.grid.querySelector(".calendar-day");
    if (cell) focusNode(cell);
  }

  function closeCalendar(restoreFocus) {
    if (!cal.open) return;
    var doc = getDoc();
    var trigger = cal.trigger;
    cal.open = false;
    cal.input = null;
    cal.trigger = null;
    if (cal.layer) {
      cal.layer.classList.remove("is-open");
      cal.layer.hidden = true;
    }
    if (doc) {
      if (doc.body) doc.body.classList.remove("calendar-open");
      if (doc.documentElement) doc.documentElement.classList.remove("calendar-open");
    }
    if (trigger) {
      trigger.setAttribute("aria-expanded", "false");
      if (restoreFocus) focusNode(trigger);
    }
  }

  function calendarFocusables() {
    var list = [];
    if (!cal.dialog || typeof cal.dialog.querySelectorAll !== "function") return list;
    var nodes = cal.dialog.querySelectorAll("button:not([disabled])");
    for (var i = 0; i < nodes.length; i += 1) list.push(nodes[i]);
    return list;
  }

  function enhanceDateInput(input) {
    var doc = getDoc();
    if (!doc || !input || input.getAttribute("data-fp-enhanced") === "1") return;
    if (!input.parentNode) return;
    input.setAttribute("data-fp-enhanced", "1");
    var baseId = input.id || ("fpDate" + (++uid));
    if (!input.id) input.id = baseId;
    var triggerId = baseId + "Trigger";
    var valueId = baseId + "Value";

    var wrap = doc.createElement("div");
    wrap.className = "date-control";
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    input.classList.add("control-native");
    input.setAttribute("tabindex", "-1");
    input.setAttribute("aria-hidden", "true");

    var label = doc.querySelector('label[for="' + baseId + '"]');
    var labelId = "";
    if (label) {
      labelId = label.id || (baseId + "Label");
      label.id = labelId;
      label.setAttribute("for", triggerId);
    }

    var trigger = doc.createElement("button");
    trigger.type = "button";
    trigger.id = triggerId;
    trigger.className = "date-trigger";
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-controls", "fpCalendarLayer");
    if (labelId) trigger.setAttribute("aria-labelledby", labelId + " " + valueId);
    if (input.required) trigger.setAttribute("aria-required", "true");

    var valueEl = doc.createElement("span");
    valueEl.className = "date-value";
    valueEl.id = valueId;
    trigger.appendChild(valueEl);
    trigger.appendChild(svgUse(doc, "ico-calendar", "date-icon", "0 0 24 24"));
    wrap.appendChild(trigger);

    trigger.addEventListener("click", function () {
      if (cal.open && cal.input === input) closeCalendar(true);
      else openCalendar(input, trigger);
    });
    trigger.addEventListener("keydown", function (event) {
      if (event.key === "ArrowDown" && !(cal.open && cal.input === input)) {
        if (typeof event.preventDefault === "function") event.preventDefault();
        openCalendar(input, trigger);
      }
    });
    input.addEventListener("change", function () { syncDateInput(input); });
    input.addEventListener("input", function () { syncDateInput(input); });

    input._fpDateTrigger = trigger;
    input._fpDateValue = valueEl;
    syncDateInput(input);
  }

  /* ── 下拉选择器 ─────────────────────────────────────────────── */
  function syncSelect(select) {
    if (!select) return;
    var trigger = select._fpSelectTrigger;
    if (!trigger) return;
    var options = select.options || [];
    var idx = select.selectedIndex;
    var text = idx >= 0 && options[idx] ? options[idx].textContent : "";
    if (select._fpSelectValue) select._fpSelectValue.textContent = text || "";
    var optionEls = select._fpSelectOptions || [];
    for (var i = 0; i < optionEls.length; i += 1) {
      optionEls[i].setAttribute("aria-selected", i === idx ? "true" : "false");
    }
  }

  function updateActiveOption(state) {
    if (!state) return;
    var optionEls = state.optionEls;
    for (var i = 0; i < optionEls.length; i += 1) {
      var active = i === state.activeIndex;
      optionEls[i].classList.toggle("is-active", active);
      if (active) state.trigger.setAttribute("aria-activedescendant", optionEls[i].id);
    }
  }

  function openSelectMenu(select, trigger, menu, optionEls) {
    closeCalendar(false);
    if (openSelect) closeSelectMenu(false);
    var activeIndex = select.selectedIndex;
    if (activeIndex < 0 || activeIndex >= optionEls.length) activeIndex = 0;
    openSelect = {
      wrap: select._fpSelectWrap,
      select: select,
      trigger: trigger,
      menu: menu,
      optionEls: optionEls,
      activeIndex: activeIndex
    };
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    updateActiveOption(openSelect);
  }

  function closeSelectMenu(restoreFocus) {
    if (!openSelect) return;
    var state = openSelect;
    openSelect = null;
    state.menu.hidden = true;
    state.trigger.setAttribute("aria-expanded", "false");
    if (typeof state.trigger.removeAttribute === "function") state.trigger.removeAttribute("aria-activedescendant");
    for (var i = 0; i < state.optionEls.length; i += 1) {
      state.optionEls[i].classList.remove("is-active");
    }
    if (restoreFocus) focusNode(state.trigger);
  }

  function chooseSelectIndex(state, index) {
    if (!state || !state.select) return;
    var select = state.select;
    var options = select.options || [];
    if (index >= 0 && index < options.length) {
      select.selectedIndex = index;
      syncSelect(select);
      fireEvent(select, "input");
      fireEvent(select, "change");
    }
    closeSelectMenu(true);
  }

  function enhanceSelect(select) {
    var doc = getDoc();
    if (!doc || !select || select.getAttribute("data-fp-enhanced") === "1") return;
    if (!select.parentNode) return;
    select.setAttribute("data-fp-enhanced", "1");
    var baseId = select.id || ("fpSelect" + (++uid));
    if (!select.id) select.id = baseId;
    var triggerId = baseId + "Trigger";
    var valueId = baseId + "Value";
    var menuId = baseId + "Menu";

    var wrap = doc.createElement("div");
    wrap.className = "select-control";
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
    select.classList.add("control-native");
    select.setAttribute("tabindex", "-1");
    select.setAttribute("aria-hidden", "true");

    var label = doc.querySelector('label[for="' + baseId + '"]');
    var labelId = "";
    if (label) {
      labelId = label.id || (baseId + "Label");
      label.id = labelId;
      label.setAttribute("for", triggerId);
    }

    var trigger = doc.createElement("button");
    trigger.type = "button";
    trigger.id = triggerId;
    trigger.className = "select-trigger";
    trigger.setAttribute("role", "combobox");
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-controls", menuId);
    if (labelId) trigger.setAttribute("aria-labelledby", labelId + " " + valueId);
    if (select.required) trigger.setAttribute("aria-required", "true");
    if (select.disabled) trigger.disabled = true;

    var valueEl = doc.createElement("span");
    valueEl.className = "select-value";
    valueEl.id = valueId;
    var chevron = doc.createElement("span");
    chevron.className = "select-chevron";
    chevron.setAttribute("aria-hidden", "true");
    chevron.appendChild(svgUse(doc, "ico-chevron", "select-chevron-icon", "0 0 24 24"));
    trigger.appendChild(valueEl);
    trigger.appendChild(chevron);

    var menu = doc.createElement("div");
    menu.className = "select-menu";
    menu.id = menuId;
    menu.hidden = true;
    menu.setAttribute("role", "listbox");
    if (labelId) menu.setAttribute("aria-labelledby", labelId);

    var optionEls = [];
    var nativeOptions = select.options || [];
    for (var i = 0; i < nativeOptions.length; i += 1) {
      var option = doc.createElement("div");
      option.className = "select-option";
      option.id = baseId + "Option" + i;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", "false");
      option.setAttribute("data-index", String(i));
      var textEl = doc.createElement("span");
      textEl.className = "select-option-text";
      textEl.textContent = nativeOptions[i].textContent;
      var mark = doc.createElement("span");
      mark.className = "select-option-mark";
      mark.setAttribute("aria-hidden", "true");
      mark.appendChild(svgUse(doc, "ico-check", "select-option-check", "0 0 24 24"));
      option.appendChild(textEl);
      option.appendChild(mark);
      menu.appendChild(option);
      optionEls.push(option);
    }

    wrap.appendChild(trigger);
    wrap.appendChild(menu);
    select._fpSelectWrap = wrap;
    select._fpSelectTrigger = trigger;
    select._fpSelectValue = valueEl;
    select._fpSelectMenu = menu;
    select._fpSelectOptions = optionEls;

    trigger.addEventListener("click", function () {
      if (openSelect && openSelect.select === select) closeSelectMenu(true);
      else openSelectMenu(select, trigger, menu, optionEls);
    });
    trigger.addEventListener("keydown", function (event) {
      var key = event.key;
      var isOpen = openSelect && openSelect.select === select;
      if (!isOpen) {
        if (key === "ArrowDown" || key === "ArrowUp") {
          if (typeof event.preventDefault === "function") event.preventDefault();
          openSelectMenu(select, trigger, menu, optionEls);
        }
        return;
      }
      if (key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End") {
        if (typeof event.preventDefault === "function") event.preventDefault();
        var count = optionEls.length;
        if (!count) return;
        var nextIndex = openSelect.activeIndex;
        if (key === "ArrowDown") nextIndex = (nextIndex + 1) % count;
        else if (key === "ArrowUp") nextIndex = (nextIndex - 1 + count) % count;
        else if (key === "Home") nextIndex = 0;
        else nextIndex = count - 1;
        openSelect.activeIndex = nextIndex;
        updateActiveOption(openSelect);
      } else if (key === "Enter" || key === " " || key === "Spacebar") {
        if (typeof event.preventDefault === "function") event.preventDefault();
        chooseSelectIndex(openSelect, openSelect.activeIndex);
      } else if (key === "Escape" || key === "Esc") {
        if (typeof event.preventDefault === "function") event.preventDefault();
        closeSelectMenu(true);
      }
    });
    menu.addEventListener("click", function (event) {
      if (!openSelect) return;
      var option = closestEl(event.target, ".select-option");
      if (!option) return;
      var index = Number(option.getAttribute("data-index"));
      if (!isFinite(index)) return;
      chooseSelectIndex(openSelect, index);
    });
    select.addEventListener("change", function () { syncSelect(select); });

    syncSelect(select);
  }

  /* ── 全局事件与导出 ─────────────────────────────────────────── */
  function onDocPointerDown(event) {
    var target = event.target;
    if (openSelect) {
      var wrap = openSelect.wrap;
      if (!wrap || !target || !wrap.contains || !wrap.contains(target)) {
        closeSelectMenu(false);
      }
    }
    if (cal.open && cal.layer) {
      if (!target || !cal.layer.contains || !cal.layer.contains(target)) {
        closeCalendar(false);
      }
    }
  }

  function onDocKeyDown(event) {
    var doc = getDoc();
    var key = event.key;
    if (cal.open) {
      if (key === "Escape" || key === "Esc" || event.keyCode === 27) {
        stopEvent(event);
        closeCalendar(true);
        return;
      }
      if (key === "Tab" || event.keyCode === 9) {
        stopEvent(event);
        var list = calendarFocusables();
        if (!list.length) return;
        var active = doc ? doc.activeElement : null;
        var index = list.indexOf(active);
        var nextIndex;
        if (event.shiftKey) nextIndex = index <= 0 ? list.length - 1 : index - 1;
        else nextIndex = index === -1 || index >= list.length - 1 ? 0 : index + 1;
        focusNode(list[nextIndex]);
        return;
      }
      return;
    }
    if (openSelect) {
      if (key === "Escape" || key === "Esc" || event.keyCode === 27) {
        stopEvent(event);
        closeSelectMenu(true);
        return;
      }
      if (key === "Tab" || event.keyCode === 9) {
        closeSelectMenu(false);
      }
    }
  }

  function init() {
    var doc = getDoc();
    if (!doc || initialized) return;
    initialized = true;
    ensureCalendarLayer();
    var dates = doc.querySelectorAll('input[type="date"]');
    for (var i = 0; i < dates.length; i += 1) enhanceDateInput(dates[i]);
    var selects = doc.querySelectorAll("select");
    for (var j = 0; j < selects.length; j += 1) enhanceSelect(selects[j]);
    doc.addEventListener("pointerdown", onDocPointerDown, true);
    doc.addEventListener("keydown", onDocKeyDown, true);
  }

  function sync(el) {
    if (!el) return;
    var tag = el.tagName ? String(el.tagName).toUpperCase() : "";
    if (tag === "SELECT") syncSelect(el);
    else if (tag === "INPUT") syncDateInput(el);
  }

  function closeAll() {
    closeCalendar(false);
    closeSelectMenu(false);
  }

  function focusControl(el) {
    if (!el) return;
    var target = el._fpDateTrigger || el._fpSelectTrigger || el;
    try { target.focus(); } catch (error) { /* 忽略 */ }
  }

  root.FootprintsControls = {
    init: init,
    sync: sync,
    syncDate: syncDateInput,
    syncSelect: syncSelect,
    focus: focusControl,
    closeAll: closeAll,
    parseYmd: parseYmd,
    toYmd: toYmd,
    formatDisplay: formatDisplay,
    monthCells: monthCells
  };
})(typeof window !== "undefined" ? window : this);
