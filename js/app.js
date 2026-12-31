(function () {
  "use strict";

  var L = window.FootprintsLib;
  var M = window.FootprintsMotion;
  var V = window.FootprintsViews;
  var UI = window.FootprintsUI;

  var VIEW_NAMES = ["home", "timeline", "gallery", "diary", "settings"];
  var MAX_FILES_PER_RECORD = 30;
  var GALLERY_BATCH = 60;
  var GALLERY_UNTAGGED = "__untagged__";

  function defaultGalleryState() {
    return { collection: null, month: "all", shown: GALLERY_BATCH };
  }

  /* 集合 key → 照片列表：null/all 为全部，__untagged__ 为未打标签，其余为标签名 */
  function galleryCollectionPhotos(allPhotos, collection) {
    if (!collection || collection === "all") return allPhotos.slice();
    if (collection === GALLERY_UNTAGGED) return L.filterUntaggedPhotos(allPhotos);
    return L.filterPhotosByTag(allPhotos, collection);
  }
  var PASSWORD_RULE = "密码至少需要 6 位，且不超过 128 位。";
  var AUTH_COPY = {
    login: {
      title: "欢迎回来",
      lede: "这里只属于你和家人",
      switchText: "还没有账号？",
      switchAction: "注册一个"
    },
    register: {
      title: "初次见面",
      lede: "开一本属于你们的新绘本",
      switchText: "已经有账号了？",
      switchAction: "返回登录"
    }
  };

  function $(id) { return document.getElementById(id); }

  function syncControl(el) {
    if (!el) return;
    var controls = window.FootprintsControls;
    if (controls && typeof controls.sync === "function") controls.sync(el);
  }

  function closeControlPopups() {
    var controls = window.FootprintsControls;
    if (controls && typeof controls.closeAll === "function") controls.closeAll();
  }

  function focusControl(el) {
    if (!el) return;
    var controls = window.FootprintsControls;
    if (controls && typeof controls.focus === "function") {
      controls.focus(el);
      return;
    }
    try { el.focus(); } catch (error) { /* 忽略 */ }
  }

  /* 梦境天空层：脚本未加载 / 未初始化时静默跳过 */
  function dreamSetProgress(p) {
    var dream = window.FootprintsDream;
    if (dream && typeof dream.setProgress === "function") dream.setProgress(p);
  }

  function setDreamAway(away) {
    var hide = !!away;
    if (document.body) document.body.classList.toggle("dream-away", hide);
    var dream = window.FootprintsDream;
    if (!dream) return;
    if (hide) {
      if (typeof dream.stop === "function") dream.stop();
    } else if (typeof dream.start === "function") {
      dream.start();
    }
  }

  function safeStorage() {
    try {
      return window.localStorage || null;
    } catch (error) {
      return null;
    }
  }

  var api = window.FootprintsApi.create({
    config: window.FOOTPRINTS_CLOUD_CONFIG,
    cloud: window.WorkBuddyCloud,
    storage: safeStorage(),
    search: location.search,
    demo: window.FootprintsDemo
  });

  var state = {
    session: null,
    authMode: "login",
    records: [],
    profile: null,
    loadedOnce: false,
    loadFailed: false,
    view: "home",
    quickFiles: [],
    quickUrls: [],
    quickUploading: false,
    quickUploadToken: 0,
    gallery: { collection: null, month: "all", shown: GALLERY_BATCH }
  };

  var media = window.FootprintsMedia.create({
    api: api,
    getToken: function () { return state.session ? state.session.token : null; },
    onUnauthorized: handleUnauthorized
  });

  var ai = window.FootprintsAi ? window.FootprintsAi.create({ api: api, lib: L }) : null;
  var wall3d = null;
  var wall3dDisabled = false;
  var wallFlightTrigger = null;
  var wallFlightFocusBtn = null;
  var polish = { controller: null, requestId: 0, text: "", done: false, streaming: false };
  var editor = { recordId: "", kind: "", mediaPaths: [] };
  var scrollTuck = { lastY: 0, queued: false };
  var story = {
    controller: null, requestId: 0, raw: "", title: "", body: "",
    done: false, streaming: false, previousTitle: "", opener: null
  };

  function notice(el, message, kind) {
    if (!el) return;
    el.textContent = message || "";
    el.className = "notice" + (kind ? " " + kind : "") + (message ? "" : " hidden");
    if (el.style && typeof el.style.removeProperty === "function") el.style.removeProperty("--upload-progress");
  }

  function busyNotice(el, message, percent) {
    if (!el) return;
    el.textContent = message || "";
    el.className = "notice ok is-busy" + (message ? "" : " hidden");
    if (typeof percent === "number" && el.style && typeof el.style.setProperty === "function") {
      var clamped = Math.max(0, Math.min(100, percent));
      el.style.setProperty("--upload-progress", clamped + "%");
    }
  }

  function setBusyButton(btn, label) {
    if (!btn) return;
    if (!btn.hasAttribute("data-idle-label")) btn.setAttribute("data-idle-label", btn.textContent);
    btn.textContent = label;
    btn.classList.add("is-busy");
    btn.setAttribute("aria-busy", "true");
  }

  function clearBusyButton(btn) {
    if (!btn) return;
    var idle = btn.getAttribute("data-idle-label");
    if (idle !== null) {
      btn.textContent = idle;
      btn.removeAttribute("data-idle-label");
    }
    btn.classList.remove("is-busy");
    btn.removeAttribute("aria-busy");
  }

  function uploadFailedNames(failed) {
    var names = [];
    (Array.isArray(failed) ? failed : []).forEach(function (item) {
      var name = item && item.name ? String(item.name) : "";
      if (name && names.indexOf(name) === -1) names.push(name);
    });
    return names;
  }

  function uploadFailureMessage(failed) {
    var list = Array.isArray(failed) ? failed : [];
    if (!list.length) return "照片上传失败，请重试。";
    if (list.length === 1) {
      var one = list[0] || {};
      var msg = one.message ? String(one.message) : "";
      if (one.name && (!msg || msg.indexOf(String(one.name)) === -1)) {
        return "「" + one.name + "」上传失败，请重试。";
      }
      return msg || "上传失败，请重试。";
    }
    var names = uploadFailedNames(list);
    return "有 " + list.length + " 张照片未上传" +
      (names.length ? "：" + names.slice(0, 3).join("、") + (names.length > 3 ? " 等" : "") : "") +
      "，请检查后重试。";
  }

  function uploadFailedSummary(failed) {
    var list = Array.isArray(failed) ? failed : [];
    if (!list.length) return "";
    var names = uploadFailedNames(list);
    return list.length + " 张未上传" +
      (names.length ? "（" + names.slice(0, 2).join("、") + (names.length > 2 ? " 等" : "") + "）" : "");
  }

  function todayLocal() {
    var now = new Date();
    var month = String(now.getMonth() + 1).padStart(2, "0");
    var day = String(now.getDate()).padStart(2, "0");
    return now.getFullYear() + "-" + month + "-" + day;
  }

  function userLabel() {
    var user = state.session && state.session.user;
    if (!user) return "已登录";
    return user.displayName || user.username || "已登录";
  }

  /* 设置页资料表单：与 state.profile 同步（资料为空则清空两框） */
  function fillSettingsForm() {
    var nameEl = $("babyName");
    var birthEl = $("birthDate");
    if (nameEl) nameEl.value = state.profile && state.profile.baby_name ? state.profile.baby_name : "";
    if (birthEl) {
      birthEl.value = state.profile && state.profile.birth_date ? state.profile.birth_date : "";
      syncControl(birthEl);
    }
  }

  function svgUse(symbolId, className, viewBox) {
    var NS = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", className);
    svg.setAttribute("viewBox", viewBox);
    svg.setAttribute("aria-hidden", "true");
    var use = document.createElementNS(NS, "use");
    use.setAttribute("href", "#" + symbolId);
    svg.appendChild(use);
    return svg;
  }

  function renderFatal(message) {
    var loginView = $("loginView");
    var shell = $("appShell");
    if (shell) shell.classList.add("hidden");
    if (!loginView) return;

    loginView.textContent = "";
    loginView.classList.remove("hidden");

    var inner = document.createElement("div");
    inner.className = "login-inner";

    var card = document.createElement("div");
    card.className = "login-card paper-card fatal-card";

    var mark = document.createElement("div");
    mark.className = "brand-mark";
    mark.setAttribute("aria-hidden", "true");
    mark.appendChild(svgUse("logo-foot", "brand-icon", "0 0 48 48"));
    card.appendChild(mark);

    var title = document.createElement("h1");
    title.className = "login-title";
    title.textContent = "加载失败";
    card.appendChild(title);

    var lede = document.createElement("p");
    lede.className = "login-lede";
    lede.textContent = message || "云端组件未能加载，请检查网络后刷新页面。";
    card.appendChild(lede);

    inner.appendChild(card);
    loginView.appendChild(inner);
  }

  /* 首页加载态：云朵图标 + 「正在翻开绘本…」（首次数据加载完成前显示） */
  function renderHomeLoading() {
    var rootEl = $("view-home");
    if (!rootEl) return;
    rootEl.textContent = "";
    var wrap = V.el("div", "home-loading");
    wrap.setAttribute("role", "status");
    wrap.setAttribute("aria-live", "polite");
    wrap.appendChild(svgUse("cloud", "home-loading-cloud", "0 0 220 120"));
    wrap.appendChild(V.el("p", "home-loading-text", "正在翻开绘本…"));
    rootEl.appendChild(wrap);
  }

  /* 首次加载失败态：替换 .home-loading，给出明确说明与「重试」按钮 */
  function renderHomeError() {
    var rootEl = $("view-home");
    if (!rootEl) return;
    rootEl.textContent = "";
    var retry = V.el("button", "btn primary", "重试");
    retry.type = "button";
    retry.setAttribute("data-action", "retry-load");
    var box = V.emptyState("ill-book", "没能翻开绘本", "读取记录失败，请检查网络后重试。", retry);
    box.classList.add("home-load-error");
    rootEl.appendChild(box);
  }

  var PENDING_VIEW_TEXT = {
    timeline: "正在翻开时间轴…",
    gallery: "正在翻开照片墙…",
    diary: "正在翻开日记…"
  };

  /* 首次加载完成前（加载中 / 失败）进入其余视图：加载中显示云朵 + 纸卡骨架，
     失败仍给明确提示；不把尚未加载的数据误报成「空」 */
  function renderViewPending(root, view) {
    if (!root) return;
    root.textContent = "";
    if (state.loadFailed) {
      root.appendChild(V.el("div", "empty", "读取记录失败，请回到首页重试。"));
      return;
    }
    var wrap = V.el("div", "view-skeleton");
    wrap.setAttribute("role", "status");
    wrap.setAttribute("aria-live", "polite");
    wrap.appendChild(svgUse("cloud", "view-skeleton-cloud", "0 0 220 120"));
    wrap.appendChild(V.el("p", "view-skeleton-text", PENDING_VIEW_TEXT[view] || ""));
    for (var i = 0; i < 2; i += 1) {
      var card = V.el("div", "view-skeleton-card");
      card.appendChild(V.el("span", "view-skeleton-line"));
      card.appendChild(V.el("span", "view-skeleton-line w-70"));
      card.appendChild(V.el("span", "view-skeleton-line w-55"));
      wrap.appendChild(card);
    }
    root.appendChild(wrap);
  }

  /* 密码框显示 / 隐藏切换：输入类型与无障碍标签同步更新（图标由 aria-pressed 驱动） */
  function setPasswordVisible(input, button, visible) {
    if (!input || !button) return;
    input.type = visible ? "text" : "password";
    button.setAttribute("aria-label", visible ? "隐藏密码" : "显示密码");
    button.setAttribute("aria-pressed", visible ? "true" : "false");
  }

  function hideAllPasswords() {
    var buttons = document.querySelectorAll("[data-password-toggle]");
    for (var i = 0; i < buttons.length; i += 1) {
      var input = $(buttons[i].getAttribute("data-password-toggle"));
      if (input && input.type !== "password") setPasswordVisible(input, buttons[i], false);
    }
  }

  function setAuthMode(mode) {
    var next = mode === "register" ? "register" : "login";
    var isRegister = next === "register";
    state.authMode = next;
    var loginForm = $("loginForm");
    var registerForm = $("registerForm");
    if (loginForm) loginForm.classList.toggle("hidden", isRegister);
    if (registerForm) registerForm.classList.toggle("hidden", !isRegister);
    var copy = AUTH_COPY[next];
    var title = $("authTitle");
    if (title) title.textContent = copy.title;
    var lede = $("authLede");
    if (lede) lede.textContent = copy.lede;
    var switchText = $("authSwitchText");
    if (switchText) switchText.textContent = copy.switchText;
    var switchBtn = $("authSwitch");
    if (switchBtn) switchBtn.textContent = copy.switchAction;
    notice($("loginNotice"), "");
    /* 切换模式时清掉上一侧输入的密码，避免残留 */
    ["password", "regPassword", "regConfirm"].forEach(function (id) {
      var el = $(id);
      if (el) el.value = "";
    });
    hideAllPasswords();
  }

  /* 登录 / 注册主按钮磁吸（#loginView 常驻 DOM）：boot() 首次挂载，退出登录
     重新显示登录页时补挂（switchView 的 killAll 已卸载旧监听并清掉标记）；
     重复调用由 motion.js 的 data-magnetic-bound 守卫去重 */
  function bindLoginMagnetic() {
    if (!M || typeof M.magnetic !== "function") return;
    var loginView = $("loginView");
    if (!loginView) return;
    loginView.querySelectorAll(".btn.primary").forEach(function (el) { M.magnetic(el); });
  }

  function showLogin(message) {
    var shell = $("appShell");
    var loginView = $("loginView");
    if (document.body) document.body.classList.add("login-open");
    if (shell) shell.classList.add("hidden");
    if (loginView) loginView.classList.remove("hidden");
    setDreamAway(false);
    dreamSetProgress(0.10);
    setAuthMode("login");
    if (message) notice($("loginNotice"), message, "error");
    bindLoginMagnetic();
  }

  function showApp() {
    var loginView = $("loginView");
    var shell = $("appShell");
    if (document.body) document.body.classList.remove("login-open");
    if (loginView) loginView.classList.add("hidden");
    if (shell) shell.classList.remove("hidden");
    hideAllPasswords();
    notice($("loginNotice"), "");
    notice($("appNotice"), "");
    var accountLabel = $("accountLabel");
    if (accountLabel) accountLabel.textContent = "当前账号：" + userLabel();
    fillSettingsForm();
    notice($("profileNotice"), "");
    notice($("passwordNotice"), "");
    setDreamAway(state.view !== "home");
    switchView("home");
  }

  /* 滚动收起悬浮控件：向下滚动隐藏上传 FAB / 音乐开关，向上或回顶时恢复，
     避免长时间压住卡片正文与操作按钮 */
  function updateScrollTuck() {
    scrollTuck.queued = false;
    if (!state.session) {
      if (document.body) document.body.classList.remove("controls-tucked");
      scrollTuck.lastY = 0;
      return;
    }
    var y = typeof window.scrollY === "number" ? window.scrollY : (window.pageYOffset || 0);
    var last = scrollTuck.lastY;
    scrollTuck.lastY = y;
    if (!document.body) return;
    if (y <= 60) {
      document.body.classList.remove("controls-tucked");
      return;
    }
    var dy = y - last;
    if (dy > 10 && y > 140) document.body.classList.add("controls-tucked");
    else if (dy < -10) document.body.classList.remove("controls-tucked");
  }

  function showFloatingControls() {
    scrollTuck.lastY = typeof window.scrollY === "number" ? window.scrollY : (window.pageYOffset || 0);
    if (document.body) document.body.classList.remove("controls-tucked");
  }

  function switchView(view) {
    if (VIEW_NAMES.indexOf(view) === -1) view = "home";
    state.view = view;
    setDreamAway(view !== "home");
    if (view !== "home") dreamSetProgress(0.20);
    if (document.body) document.body.classList.toggle("hide-upload-fab", view !== "home");
    showFloatingControls();
    if (M && typeof M.scrollToTop === "function") M.scrollToTop();
    else if (typeof window.scrollTo === "function") window.scrollTo({ top: 0 });
    VIEW_NAMES.forEach(function (name) {
      var section = $("view-" + name);
      if (section) section.classList.toggle("hidden", name !== view);
    });
    var nav = $("nav");
    if (nav) {
      var buttons = nav.querySelectorAll("button[data-view]");
      for (var i = 0; i < buttons.length; i += 1) {
        var active = buttons[i].getAttribute("data-view") === view;
        buttons[i].classList.toggle("active", active);
        if (active) buttons[i].setAttribute("aria-current", "page");
        else buttons[i].removeAttribute("aria-current");
      }
    }
    if (M && typeof M.killAll === "function") M.killAll();
    if (view !== "home") destroyWall3d();
    /* Dock 指示块滑动：放在 killAll 之后（否则刚启动的滑动 tween 会被立刻杀掉），
       仍在各视图提前 return 之前；viewEnter 只动 .view 根元素，不与 pill 冲突。
       随后的 render*View 内部 killAll 也不会打断它（killAll 保留 dockPillTween）。 */
    if (M && typeof M.moveDockPill === "function") M.moveDockPill();
    var root = $("view-" + view);
    /* R6：killAll 会打断漂浮 / 视差 / 描画，每次回到首页都重新渲染并重新挂载动效；
       首次数据加载完成前首页仍是加载态 / 失败态（!state.loadedOnce），此时不重建。 */
    if (view === "home" && state.session && root && state.loadedOnce && !root.querySelector(".home-loading")) {
      renderHomeView();
      return;
    }
    /* 首次加载完成前进入其余视图：显示占位或失败提示，不渲染「空」态 */
    if ((view === "timeline" || view === "gallery" || view === "diary") && state.session && root && !state.loadedOnce) {
      renderViewPending(root, view);
      return;
    }
    /* 相册：每次进入都用最新数据重渲染（恢复被 killAll 打断的揭示 / 懒加载），
       与首页同理 */
    if (view === "gallery" && state.session && root) {
      renderGalleryView();
      return;
    }
    /* 时间轴：同上，每次进入都用最新记录重建小路并重新接入揭示 / 懒加载 */
    if (view === "timeline" && state.session && root) {
      renderTimelineView();
      return;
    }
    /* 日记：同上，每次进入都用最新记录重建绘本手账并重新接入揭示 / 懒加载 */
    if (view === "diary" && state.session && root) {
      renderDiaryView();
      return;
    }
    if (root && M && typeof M.viewEnter === "function") M.viewEnter(root);
  }

  function resetSession() {
    destroyWall3d();
    wall3dDisabled = false;
    state.session = null;
    scrollTuck.lastY = 0;
    scrollTuck.queued = false;
    if (document.body) {
      document.body.classList.remove("controls-tucked");
      document.body.classList.remove("hide-upload-fab");
    }
    state.records = [];
    state.profile = null;
    state.loadedOnce = false;
    state.loadFailed = false;
    state.gallery = defaultGalleryState();
    /* 作废进行中的快捷上传并解除面板忙锁 */
    state.quickUploadToken += 1;
    setQuickUploading(false);
    resetEditorState();
    pendingDeleteRecordId = "";
    if (media && typeof media.revokeAll === "function") media.revokeAll();
    renderHomeLoading();
    /* 未登录不渲染任何记录：清掉隐藏视图里上一账号遗留的正文 / 标题与账号标签 */
    ["view-timeline", "view-gallery", "view-diary"].forEach(function (id) {
      var node = $(id);
      if (node) node.textContent = "";
    });
    var accountLabel = $("accountLabel");
    if (accountLabel) accountLabel.textContent = "";
    fillSettingsForm();
    /* 演示模式不触碰这台设备上真实保存的会话 */
    if (!api.isDemo) api.clearSession();
  }

  /* ── 浮层与快捷上传队列的小工具 ─────────────────────────────── */
  function hasOpenOverlay() {
    return !!document.querySelector("[data-overlay].open:not(#dragOverlay)");
  }

  function closeOpenOverlays() {
    var open = document.querySelectorAll("[data-overlay].open");
    for (var i = 0; i < open.length; i += 1) {
      if (open[i].id === "dragOverlay") continue;
      UI.closeOverlay(open[i]);
    }
    UI.showDragOverlay(false);
  }

  function revokeQuickUrls() {
    for (var i = 0; i < state.quickUrls.length; i += 1) {
      var url = state.quickUrls[i];
      if (!url) continue;
      try { URL.revokeObjectURL(url); } catch (error) { /* 忽略 */ }
    }
    state.quickUrls = [];
  }

  function resetQuickFiles() {
    revokeQuickUrls();
    state.quickFiles = [];
    renderQuickPreview();
  }

  function renderQuickPreview() {
    var count = $("quickCount");
    if (count) count.textContent = "已选 " + state.quickFiles.length + " 张";
    var selected = count && count.parentNode;
    if (selected && selected.classList) {
      selected.classList.toggle("is-empty", state.quickFiles.length === 0);
    }
    var host = $("quickPreview");
    if (!host) return;
    host.textContent = "";

    if (!state.quickFiles.length) {
      var hint = V.el("p", "quick-empty");
      hint.appendChild(svgUse("ico-camera", "quick-empty-icon", "0 0 24 24"));
      hint.appendChild(V.el("span", "", "还没有选照片，点上面的云朵开始吧"));
      host.appendChild(hint);
      return;
    }

    state.quickFiles.forEach(function (file, index) {
      var card = V.el("figure", "quick-thumb");
      var img = V.el("img", "quick-thumb-img");
      img.alt = file && file.name ? file.name : "已选照片";
      if (state.quickUrls[index]) img.src = state.quickUrls[index];
      card.appendChild(img);

      var remove = V.el("button", "quick-thumb-remove");
      remove.type = "button";
      remove.setAttribute("data-quick-remove", String(index));
      remove.setAttribute("aria-label", "移除 " + (file && file.name ? file.name : "照片"));
      remove.appendChild(svgUse("ico-close", "quick-thumb-remove-icon", "0 0 24 24"));
      card.appendChild(remove);
      host.appendChild(card);
    });

    if (state.quickFiles.length < MAX_FILES_PER_RECORD) {
      var add = V.el("button", "quick-add");
      add.type = "button";
      add.setAttribute("data-quick-add", "1");
      add.setAttribute("aria-label", "继续添加照片");
      add.appendChild(svgUse("ico-plus", "quick-add-icon", "0 0 24 24"));
      host.appendChild(add);
    }
  }

  function addQuickFiles(fileList) {
    if (state.quickUploading) return;
    var files = fileList ? Array.prototype.slice.call(fileList) : [];
    if (!files.length) return;
    /* 校验合并后的整批：超 30 张或混入非图片都给出提示且不加入 */
    var combined = state.quickFiles.concat(files);
    var check = L.validateUploadBatch(combined);
    if (!check.ok) {
      notice($("quickNotice"), check.message, "error");
      return;
    }
    for (var i = 0; i < files.length; i += 1) {
      var url = "";
      try {
        url = URL.createObjectURL(files[i]);
      } catch (error) {
        url = "";
      }
      state.quickFiles.push(files[i]);
      state.quickUrls.push(url);
    }
    notice($("quickNotice"), "");
    renderQuickPreview();
  }

  function removeQuickFile(index) {
    if (state.quickUploading) return;
    if (isNaN(index) || index < 0 || index >= state.quickFiles.length) return;
    var url = state.quickUrls[index];
    if (url) {
      try { URL.revokeObjectURL(url); } catch (error) { /* 忽略 */ }
    }
    state.quickFiles.splice(index, 1);
    state.quickUrls.splice(index, 1);
    renderQuickPreview();
  }

  /* 快捷上传进行中锁：面板带 data-overlay-locked（ui.js 据此忽略 Esc / 遮罩 /
     关闭按钮点击），并禁用面板内的关闭按钮与提交按钮，避免上传中途被关掉 */
  function setQuickUploading(on) {
    var busy = Boolean(on);
    state.quickUploading = busy;
    var panel = $("quickUpload");
    if (panel) {
      if (busy) {
        panel.setAttribute("data-overlay-locked", "");
        panel.setAttribute("aria-busy", "true");
      } else {
        panel.removeAttribute("data-overlay-locked");
        panel.removeAttribute("aria-busy");
      }
      var closers = panel.querySelectorAll("[data-overlay-close]");
      for (var i = 0; i < closers.length; i += 1) closers[i].disabled = busy;
    }
    var submitBtn = $("quickSubmit");
    if (submitBtn) {
      submitBtn.disabled = busy;
      if (!busy) clearBusyButton(submitBtn);
    }
  }

  function openQuickUpload(opener) {
    if (state.quickUploading) return;
    var dateEl = $("quickDate");
    var captionEl = $("quickCaption");
    var tagsEl = $("quickTags");
    var filesEl = $("quickFiles");
    if (dateEl) {
      dateEl.value = todayLocal();
      syncControl(dateEl);
    }
    if (captionEl) captionEl.value = "";
    if (tagsEl) tagsEl.value = "";
    if (filesEl) filesEl.value = "";
    setQuickUploading(false);
    notice($("quickNotice"), "");
    resetQuickFiles();
    UI.openOverlay("quickUpload", opener);
  }

  function resetEditorState() {
    editor.recordId = "";
    editor.kind = "";
    editor.mediaPaths = [];
    var host = $("entryExisting");
    if (host) {
      host.textContent = "";
      host.classList.add("hidden");
    }
  }

  function isCoarsePointer() {
    try {
      return typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
    } catch (error) {
      return false;
    }
  }

  function photoPickCopy() {
    return isCoarsePointer() ? "点击选择照片" : "点击选择照片，或把照片拖进来";
  }

  /* 编辑态：在「照片」文件区上方展示已有照片缩略图条，直观确认保留内容 */
  function renderEditorExistingPhotos() {
    var host = $("entryExisting");
    if (!host) return;
    host.textContent = "";
    var paths = editor.recordId && Array.isArray(editor.mediaPaths) ? editor.mediaPaths : [];
    if (!paths.length) {
      host.classList.add("hidden");
      return;
    }
    host.classList.remove("hidden");
    paths.forEach(function (mediaId) {
      var fig = document.createElement("figure");
      fig.className = "entry-existing-thumb";
      var img = document.createElement("img");
      img.alt = "已有照片";
      img.setAttribute("data-media-id", String(mediaId));
      img.setAttribute("data-variant", "thumb");
      img.setAttribute("loading", "lazy");
      img.setAttribute("draggable", "false");
      fig.appendChild(img);
      host.appendChild(fig);
    });
    if (media && typeof media.mountLazy === "function") media.mountLazy(host);
  }

  function syncEntryFilesLabel() {
    var filesEl = $("entryFiles");
    var titleEl = $("entryFilesTitle");
    if (!titleEl) return;
    var count = filesEl && filesEl.files ? filesEl.files.length : 0;
    if (editor.recordId) {
      var existing = editor.mediaPaths.length;
      if (count > 0) {
        titleEl.textContent = "已选 " + count + " 张新照片" + (existing ? "（保留已有 " + existing + " 张）" : "");
      } else if (existing > 0) {
        titleEl.textContent = "已有 " + existing + " 张照片，可再选新照片追加";
      } else {
        titleEl.textContent = photoPickCopy();
      }
      return;
    }
    titleEl.textContent = count > 0
      ? "已选 " + count + " 张照片，点击可重新选择"
      : photoPickCopy();
  }

  function setEditorChrome(editing) {
    var titleEl = $("editorTitle");
    if (titleEl) titleEl.textContent = editing ? "编辑记录" : "记一笔";
    var saveEl = $("editorSave");
    if (saveEl) saveEl.textContent = editing ? "保存修改" : "保存记录";
    var kindField = $("entryKindField");
    if (kindField) kindField.classList.toggle("hidden", editing);
    var kindEl = $("entryKind");
    if (kindEl) kindEl.disabled = !!editing;
  }

  function openEditor(kind, opener) {
    closeControlPopups();
    resetEditorState();
    var saveEl = $("editorSave");
    if (saveEl) {
      saveEl.disabled = false;
      clearBusyButton(saveEl);
    }
    setEditorChrome(false);
    var kindEl = $("entryKind");
    if (kindEl) {
      kindEl.value = kind === "milestone" ? "milestone" : "diary";
      syncControl(kindEl);
    }
    var dateEl = $("entryDate");
    if (dateEl) {
      dateEl.value = todayLocal();
      syncControl(dateEl);
    }
    ["entryTitle", "entryContent", "entryTags", "entryFiles"].forEach(function (id) {
      var node = $(id);
      if (node) node.value = "";
    });
    renderEditorExistingPhotos();
    syncEntryFilesLabel();
    resetPolish();
    notice($("editorNotice"), "");
    UI.openOverlay("editorBackdrop", opener);
  }

  function openEditorForRecord(record, opener) {
    if (!record || record.id === undefined || record.id === null || String(record.id) === "") return;
    closeControlPopups();
    var kind = record.kind === "milestone" || record.kind === "photo" ? record.kind : "diary";
    editor.recordId = String(record.id);
    editor.kind = kind;
    editor.mediaPaths = Array.isArray(record.media_paths)
      ? record.media_paths.filter(function (id) {
        return id !== undefined && id !== null && String(id) !== "";
      }).map(String)
      : [];
    var saveEl = $("editorSave");
    if (saveEl) {
      saveEl.disabled = false;
      clearBusyButton(saveEl);
    }
    setEditorChrome(true);

    var dateEl = $("entryDate");
    if (dateEl) {
      dateEl.value = String(record.happened_on || "").slice(0, 10) || todayLocal();
      syncControl(dateEl);
    }
    var titleEl = $("entryTitle");
    if (titleEl) titleEl.value = record.title ? String(record.title) : "";
    var contentEl = $("entryContent");
    if (contentEl) contentEl.value = record.content === null || typeof record.content === "undefined" ? "" : String(record.content);
    var tagsEl = $("entryTags");
    if (tagsEl) {
      var tags = Array.isArray(record.tags) ? record.tags : [];
      tagsEl.value = tags.filter(function (tag) {
        return tag !== null && typeof tag !== "undefined" && String(tag).trim() !== "";
      }).map(function (tag) { return String(tag).trim(); }).join(", ");
    }
    var filesEl = $("entryFiles");
    if (filesEl) filesEl.value = "";
    renderEditorExistingPhotos();
    syncEntryFilesLabel();
    resetPolish();
    notice($("editorNotice"), "");
    UI.openOverlay("editorBackdrop", opener);
  }

  /* ── 编辑器 AI 润色 ─────────────────────────────────────────── */
  function resetPolish() {
    if (polish.controller && typeof polish.controller.abort === "function") polish.controller.abort();
    polish.controller = null;
    polish.requestId += 1;
    polish.text = "";
    polish.done = false;
    polish.streaming = false;
    var panel = $("polishPanel");
    if (panel) panel.classList.add("hidden");
    var textEl = $("polishText");
    if (textEl) textEl.textContent = "";
    var polishBtn = $("entryPolish");
    if (polishBtn) {
      polishBtn.disabled = false;
      polishBtn.textContent = "AI 润色";
    }
    var acceptBtn = $("polishAccept");
    if (acceptBtn) acceptBtn.disabled = true;
  }

  async function runPolish() {
    if (polish.streaming) return;
    var contentEl = $("entryContent");
    var content = contentEl ? contentEl.value.trim() : "";
    if (!content) {
      notice($("editorNotice"), "先写几句，再让 AI 润色。", "error");
      if (contentEl) contentEl.focus();
      return;
    }
    if (!ai) {
      notice($("editorNotice"), "AI 功能未能加载，请刷新页面重试。", "error");
      return;
    }
    polish.requestId += 1;
    var reqId = polish.requestId;
    polish.text = "";
    polish.done = false;
    polish.streaming = true;
    var panel = $("polishPanel");
    if (panel) panel.classList.remove("hidden");
    var textEl = $("polishText");
    if (textEl) textEl.textContent = "";
    var polishBtn = $("entryPolish");
    if (polishBtn) {
      polishBtn.disabled = true;
      polishBtn.textContent = "润色中…";
    }
    var acceptBtn = $("polishAccept");
    if (acceptBtn) acceptBtn.disabled = true;
    notice($("editorNotice"), "");
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    polish.controller = controller;
    try {
      var result = await ai.streamPolish(content, {
        babyName: state.profile && state.profile.baby_name ? state.profile.baby_name : "",
        signal: controller ? controller.signal : null,
        onDelta: function (delta, full) {
          if (reqId !== polish.requestId) return;
          var textEl = $("polishText");
          if (textEl) textEl.textContent = full;
        }
      });
      if (reqId !== polish.requestId) return;
      if (result.aborted) {
        resetPolish();
        return;
      }
      polish.streaming = false;
      polish.done = true;
      polish.text = result.text;
      polish.controller = null;
      if (textEl) textEl.textContent = result.text;
      if (polishBtn) {
        polishBtn.disabled = false;
        polishBtn.textContent = "AI 润色";
      }
      if (acceptBtn) acceptBtn.disabled = false;
    } catch (error) {
      if (reqId !== polish.requestId) return;
      polish.streaming = false;
      polish.done = false;
      polish.text = "";
      polish.controller = null;
      if (panel) panel.classList.add("hidden");
      if (textEl) textEl.textContent = "";
      if (polishBtn) {
        polishBtn.disabled = false;
        polishBtn.textContent = "AI 润色";
      }
      if (acceptBtn) acceptBtn.disabled = true;
      notice($("editorNotice"), api.friendlyError(error, "AI 暂时没有回应，请稍后再试。"), "error");
    }
  }

  function acceptPolish() {
    if (!polish.done || polish.streaming || !polish.text) return;
    var contentEl = $("entryContent");
    if (contentEl) contentEl.value = polish.text;
    resetPolish();
    notice($("editorNotice"), "");
    if (contentEl) contentEl.focus();
  }

  function rejectPolish() {
    resetPolish();
    notice($("editorNotice"), "");
  }

  /* ── 「今晚讲故事」浮层：生成 / 重新生成 / 存为日记 ─────────── */
  function storyCard() {
    var backdrop = $("storyBackdrop");
    return backdrop ? backdrop.querySelector(".ai-story-card") : null;
  }

  function resetStory() {
    if (story.controller && typeof story.controller.abort === "function") story.controller.abort();
    story.controller = null;
    story.requestId += 1;
    story.raw = "";
    story.title = "";
    story.body = "";
    story.done = false;
    story.streaming = false;
    story.previousTitle = "";
    story.opener = null;
    var titleEl = $("storyTitleText");
    if (titleEl) {
      titleEl.textContent = "";
      titleEl.classList.add("hidden");
    }
    var textEl = $("storyText");
    if (textEl) textEl.textContent = "";
    notice($("storyNotice"), "");
    var regenBtn = $("storyRegenerate");
    if (regenBtn) {
      regenBtn.disabled = false;
      regenBtn.textContent = "重新生成";
    }
    var saveBtn = $("storySave");
    if (saveBtn) saveBtn.disabled = true;
    var card = storyCard();
    if (card) card.classList.remove("is-streaming");
  }

  function renderStory(raw, fallbackTitle) {
    var parsed = window.FootprintsAi
      ? window.FootprintsAi.parseStory(raw)
      : { title: "", body: String(raw == null ? "" : raw) };
    var title = parsed.title || fallbackTitle || "";
    var titleEl = $("storyTitleText");
    var textEl = $("storyText");
    if (titleEl) {
      titleEl.textContent = title;
      titleEl.classList.toggle("hidden", !title);
    }
    if (textEl) {
      textEl.textContent = parsed.body;
      if (textEl.parentNode) textEl.parentNode.scrollTop = textEl.parentNode.scrollHeight;
    }
  }

  async function startStory() {
    if (!ai) return;
    if (story.controller && typeof story.controller.abort === "function") story.controller.abort();
    story.requestId += 1;
    var reqId = story.requestId;
    story.streaming = true;
    story.done = false;
    story.raw = "";
    story.title = "";
    story.body = "";
    var titleEl = $("storyTitleText");
    if (titleEl) {
      titleEl.textContent = "";
      titleEl.classList.add("hidden");
    }
    var textEl = $("storyText");
    if (textEl) textEl.textContent = "";
    notice($("storyNotice"), "");
    var regenBtn = $("storyRegenerate");
    if (regenBtn) regenBtn.disabled = true;
    var saveBtn = $("storySave");
    if (saveBtn) saveBtn.disabled = true;
    var card = storyCard();
    if (card) card.classList.add("is-streaming");
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    story.controller = controller;
    try {
      var result = await ai.streamStory(
        {
          records: state.records,
          profile: state.profile,
          today: todayLocal(),
          previousTitle: story.previousTitle
        },
        {
          signal: controller ? controller.signal : null,
          onDelta: function (delta, raw) {
            if (reqId !== story.requestId) return;
            story.raw = raw;
            renderStory(raw);
          }
        }
      );
      if (reqId !== story.requestId) return;
      if (result.aborted) {
        resetStory();
        return;
      }
      story.controller = null;
      story.streaming = false;
      story.done = true;
      story.raw = result.raw;
      story.title = result.title;
      story.body = result.body;
      story.previousTitle = result.title;
      renderStory(result.raw, result.title);
      if (card) card.classList.remove("is-streaming");
      if (regenBtn) {
        regenBtn.disabled = false;
        regenBtn.textContent = "重新生成";
      }
      if (saveBtn) saveBtn.disabled = false;
    } catch (error) {
      if (reqId !== story.requestId) return;
      story.controller = null;
      story.streaming = false;
      story.done = false;
      if (card) card.classList.remove("is-streaming");
      if (regenBtn) {
        regenBtn.disabled = false;
        regenBtn.textContent = "重新生成";
      }
      if (saveBtn) saveBtn.disabled = true;
      notice($("storyNotice"), api.friendlyError(error, "AI 暂时没有回应，请稍后再试。"), "error");
    }
  }

  function openStory(opener) {
    if (!ai) {
      UI.toast("AI 功能未能加载，请刷新页面重试。", "error");
      return;
    }
    resetStory();
    story.opener = opener || null;
    startStory();
    UI.openOverlay("storyBackdrop", opener || undefined);
  }

  function regenerateStory() {
    if (story.streaming) return;
    startStory();
  }

  function saveStoryAsDiary() {
    if (!story.done || story.streaming) return;
    var title = story.title;
    var body = story.body;
    var opener = story.opener;
    UI.closeOverlay("storyBackdrop");
    openEditor("diary", opener);
    $("entryTitle").value = title;
    $("entryContent").value = body;
    notice($("editorNotice"), "");
  }

  /* ── 观片器：条目解析与委托打开 ─────────────────────────────── */
  function resolveLightboxItems(list, recordId) {
    var raw = [];
    if (list === "record") {
      var record = null;
      for (var i = 0; i < state.records.length; i += 1) {
        if (state.records[i] && state.records[i].id === recordId) {
          record = state.records[i];
          break;
        }
      }
      if (record) {
        var mediaPaths = Array.isArray(record.media_paths) ? record.media_paths : [];
        raw = mediaPaths.filter(Boolean).map(function (mediaId) {
          return { record: record, mediaId: mediaId };
        });
      }
    } else if (list === "wall") {
      raw = L.pickHomeData(state.records).photos;
    } else if (list === "gallery") {
      /* 相册：用当前集合 + 月份过滤后的完整列表（不只已显示的批次），
         观片器才能翻到当前集合的最后一张 */
      var galleryCollection = state.gallery ? state.gallery.collection : null;
      var galleryMonth = state.gallery ? state.gallery.month : "all";
      raw = L.filterPhotosByMonth(
        galleryCollectionPhotos(L.collectPhotos(state.records), galleryCollection),
        galleryMonth
      );
    }
    var birthDate = state.profile ? state.profile.birth_date : "";
    return raw.map(function (item) {
      var record = item && item.record ? item.record : {};
      var monthAge = L.monthAge(birthDate, record.happened_on);
      var meta = L.formatDate(record.happened_on) + (monthAge ? " · " + monthAge : "");
      return {
        record: record,
        mediaId: item && item.mediaId ? item.mediaId : "",
        title: record.title || "成长照片",
        meta: meta
      };
    });
  }

  function openLightboxFromTrigger(trigger) {
    var list = trigger.getAttribute("data-list") || "";
    var recordId = trigger.getAttribute("data-record-id") || "";
    var mediaId = trigger.getAttribute("data-media-id") || "";
    var items = resolveLightboxItems(list, recordId);
    if (!items.length) return;
    var idx = 0;
    if (mediaId) {
      for (var i = 0; i < items.length; i += 1) {
        if (items[i].mediaId !== mediaId) continue;
        if (recordId && items[i].record && items[i].record.id && String(items[i].record.id) !== recordId) continue;
        idx = i;
        break;
      }
    } else if (recordId) {
      for (var j = 0; j < items.length; j += 1) {
        if (items[j].record && String(items[j].record.id) === recordId) { idx = j; break; }
      }
    }
    UI.openLightbox(items, idx, trigger);
  }

  /* ── WebGL 照片墙：实例生命周期与观片器衔接 ─────────────────── */
  function cleanupWallFlightTrigger() {
    if (wallFlightTrigger && wallFlightTrigger.parentNode) {
      wallFlightTrigger.parentNode.removeChild(wallFlightTrigger);
    }
    wallFlightTrigger = null;
    var focusBtn = wallFlightFocusBtn;
    wallFlightFocusBtn = null;
    if (focusBtn && typeof focusBtn.focus === "function") {
      try { focusBtn.focus({ preventScroll: true }); } catch (error) {
        try { focusBtn.focus(); } catch (e2) { /* 忽略 */ }
      }
    }
  }

  function destroyWall3d() {
    if (wall3d && typeof wall3d.destroy === "function") {
      try { wall3d.destroy(); } catch (error) { /* 忽略 */ }
    }
    wall3d = null;
    cleanupWallFlightTrigger();
  }

  /* 点击 3D 卡片：用卡片投影矩形造一个临时飞行起点（img 即缩略图），
     复用既有观片器飞入 / 飞回；关闭后移除并焦点回到读屏按钮 */
  function openWallPhoto(info) {
    if (!info) return;
    var items = resolveLightboxItems("wall", "");
    if (!items.length) return;
    var mediaId = info.mediaId ? String(info.mediaId) : "";
    var index = typeof info.index === "number" ? Math.floor(info.index) : -1;
    var idx = -1;
    if (index >= 0 && index < items.length && (!mediaId || items[index].mediaId === mediaId)) {
      idx = index;
    } else if (mediaId) {
      for (var i = 0; i < items.length; i += 1) {
        if (items[i].mediaId === mediaId) { idx = i; break; }
      }
    }
    if (idx === -1 && index >= 0 && index < items.length) idx = index;
    if (idx === -1) return;

    cleanupWallFlightTrigger();
    var trigger = null;
    var rect = info.rect;
    if (rect && info.thumbUrl && isFinite(rect.left) && isFinite(rect.top) && rect.width > 2 && rect.height > 2) {
      trigger = document.createElement("div");
      trigger.className = "wall3d-flight-trigger";
      trigger.setAttribute("aria-hidden", "true");
      var img = document.createElement("img");
      img.src = info.thumbUrl;
      img.alt = "";
      img.setAttribute("draggable", "false");
      img.style.position = "fixed";
      img.style.left = rect.left + "px";
      img.style.top = rect.top + "px";
      img.style.width = rect.width + "px";
      img.style.height = rect.height + "px";
      img.style.objectFit = "cover";
      trigger.appendChild(img);
      document.body.appendChild(trigger);
      wallFlightTrigger = trigger;
      var section = $("chapter-wall");
      var focusBtn = section ? section.querySelector('[data-wall3d-index="' + index + '"]') : null;
      wallFlightFocusBtn = focusBtn || null;
    }
    UI.openLightbox(items, idx, trigger || undefined);
  }

  /* ── 数据加载与渲染 ─────────────────────────────────────────── */
  /* 每次渲染后接入声明式动效（首屏编排 / data-reveal 风格 / 视差 / …） */
  function wireMotion(root) {
    if (!window.FootprintsMotion) return;
    if (typeof M.heroIntro === "function") M.heroIntro(root);
    if (typeof M.bindDreamScroll === "function") M.bindDreamScroll(root);
    /* 里程碑 pin 舞台先接管：返回 true 时章节内（#chapter-milestones）的
       reveal 组 / data-reveal / 小路描画全部交给 pin 时间线，跳过通用循环；
       未接管（移动端 / reduced-motion / 卡片 < 2 / 无 DrawSVG）时照常走 reveal */
    var pinned = !!(M && typeof M.milestonesStory === "function" && M.milestonesStory(root));
    if (M && typeof M.wallSkew === "function") M.wallSkew(root);
    if (M && typeof M.wallDrift === "function") M.wallDrift(root);
    function inPinnedStage(el) {
      return !!(pinned && el && el.closest && el.closest("#chapter-milestones"));
    }
    root.querySelectorAll("[data-reveal-group]").forEach(function (g) {
      if (inPinnedStage(g)) return;
      M.reveal(g.children, { style: g.getAttribute("data-reveal-group") || "rise" });
    });
    root.querySelectorAll("[data-reveal]").forEach(function (el) {
      if (inPinnedStage(el)) return;
      M.reveal([el], { style: el.getAttribute("data-reveal") || "rise" });
    });
    root.querySelectorAll("[data-float]").forEach(function (el) { M.float(el, { y: Number(el.dataset.float) || 8, delay: Math.random() * -3 }); });
    root.querySelectorAll("[data-parallax]").forEach(function (el) { M.parallax(el, { distance: Number(el.dataset.parallax) || 60 }); });
    root.querySelectorAll("[data-countup]").forEach(function (el) { M.countUp(el, Number(el.dataset.countup) || 0); });
    if (typeof M.splitReveal === "function") {
      root.querySelectorAll("[data-split]").forEach(function (h) { M.splitReveal(h); });
    }
    root.querySelectorAll("path[data-draw-path], line[data-draw-path]").forEach(function (p) {
      if (inPinnedStage(p)) return;
      M.drawPath(p);
    });
    /* 桌面精细指针：拍立得 3D 倾斜 + 主按钮磁吸（内部自带 reduced-motion /
       指针能力 / GSAP 缺失守卫与重复绑定防护，不满足时静默跳过） */
    if (typeof M.tilt === "function") {
      root.querySelectorAll(".pola-btn").forEach(function (el) { M.tilt(el); });
    }
    if (typeof M.magnetic === "function") {
      root.querySelectorAll(".btn.primary").forEach(function (el) { M.magnetic(el); });
    }
  }

  function renderHomeView() {
    destroyWall3d();
    if (M && typeof M.killAll === "function") M.killAll();
    var homeRoot = $("view-home");
    if (!homeRoot) return;
    var home = L.pickHomeData(state.records);
    var useWall3d = !wall3dDisabled && !!window.FootprintsWall3D
      && typeof window.FootprintsWall3D.supported === "function"
      && window.FootprintsWall3D.supported();
    V.renderHome(homeRoot, {
      profile: state.profile,
      home: home,
      wall3d: useWall3d
    });
    media.mountLazy(homeRoot);
    wireMotion(homeRoot);
    if (useWall3d) {
      var wallSection = homeRoot.querySelector("#chapter-wall");
      if (wallSection && wallSection.getAttribute("data-wall3d") === "1") {
        wall3d = window.FootprintsWall3D.create({
          section: wallSection,
          photos: home.photos,
          formatDate: L.formatDate,
          getThumbUrl: media.mediaUrlFor,
          onOpenPhoto: openWallPhoto,
          onFallback: function () {
            wall3dDisabled = true;
            if (state.view === "home") renderHomeView();
          }
        });
        if (!wall3d) {
          wallSection.removeAttribute("data-wall3d");
        }
      }
    }
    if (M && typeof M.refresh === "function") M.refresh();
  }

  /* ── 相册页：照片集（标签堆叠集合） + 集合内月份筛选 + 分批加载 ── */
  /* options.flip=true（集合内切换月份传入）：重渲染前采样 .pola-btn 矩形快照，
     渲染后由 Flip 把仍然存在的卡片从旧位置平滑重排到新位置；没有共有卡片
     时不启动 Flip，照常走通用 reveal 入场。 */
  function renderGalleryView(options) {
    var galleryRoot = $("view-gallery");
    if (!galleryRoot) return;
    var opts = options || {};
    var flipState = null;
    var flipIds = null;
    if (opts.flip && M && typeof M.capturePola === "function") {
      flipState = M.capturePola(galleryRoot);
      if (flipState) {
        flipIds = {};
        galleryRoot.querySelectorAll(".pola-btn[data-flip-id]").forEach(function (btn) {
          flipIds[btn.getAttribute("data-flip-id")] = true;
        });
      }
    }
    if (M && typeof M.killAll === "function") M.killAll();
    if (!state.gallery) state.gallery = defaultGalleryState();
    var allPhotos = L.collectPhotos(state.records);
    var tagGroups = L.photoTagGroups(allPhotos);
    var untaggedPhotos = L.filterUntaggedPhotos(allPhotos);
    var collection = state.gallery.collection || null;
    if (collection === "all") {
      if (!allPhotos.length) collection = null;
    } else if (collection === GALLERY_UNTAGGED) {
      if (!untaggedPhotos.length) collection = null;
    } else if (collection) {
      var collectionExists = false;
      for (var g = 0; g < tagGroups.length; g += 1) {
        if (tagGroups[g] && tagGroups[g].name === collection) { collectionExists = true; break; }
      }
      if (!collectionExists) collection = null;
    }
    state.gallery.collection = collection;
    if (!collection) {
      var stacks = [];
      if (allPhotos.length) {
        stacks.push({ key: "all", label: "全部照片", count: allPhotos.length, covers: allPhotos.slice(0, 3) });
        for (var s = 0; s < tagGroups.length; s += 1) {
          stacks.push({
            key: tagGroups[s].name,
            label: tagGroups[s].name,
            count: tagGroups[s].count,
            covers: tagGroups[s].photos.slice(0, 3)
          });
        }
        if (untaggedPhotos.length) {
          stacks.push({
            key: GALLERY_UNTAGGED,
            label: "未分类",
            count: untaggedPhotos.length,
            covers: untaggedPhotos.slice(0, 3)
          });
        }
      }
      V.renderGallery(galleryRoot, {
        mode: "collections",
        totalPhotos: allPhotos.length,
        collections: stacks
      });
    } else {
      var basePhotos = galleryCollectionPhotos(allPhotos, collection);
      var months = L.photoMonths(basePhotos);
      var month = state.gallery.month || "all";
      if (month !== "all") {
        var monthExists = false;
        for (var i = 0; i < months.length; i += 1) {
          if (months[i] && months[i].key === month) { monthExists = true; break; }
        }
        if (!monthExists) month = "all";
      }
      state.gallery.month = month;
      var collectionLabel = collection === "all" ? "全部照片" : (collection === GALLERY_UNTAGGED ? "未分类" : collection);
      V.renderGallery(galleryRoot, {
        mode: "collection",
        collection: { key: collection, label: collectionLabel },
        photos: L.filterPhotosByMonth(basePhotos, month),
        months: months,
        activeMonth: month,
        totalPhotos: allPhotos.length,
        shown: state.gallery.shown
      });
    }
    media.mountLazy(galleryRoot);
    /* FLIP 重排时跳过列上的通用 reveal：reveal 会让整列卡片从 opacity 0 / y 36
       重新入场并在结束时 clearProps("opacity,transform")，与 Flip 写在同批卡片上
       的绝对定位 / transform 争抢，导致重排卡片闪烁或中途被清掉位移。匹配卡片
       的位移动画与新卡片的淡入由 Flip 统一负责；没有共有卡片时保留 reveal。 */
    if (flipState) {
      var kept = false;
      var buttons = galleryRoot.querySelectorAll(".pola-btn[data-flip-id]");
      for (var b = 0; b < buttons.length; b += 1) {
        if (flipIds && flipIds[buttons[b].getAttribute("data-flip-id")]) { kept = true; break; }
      }
      if (kept) {
        galleryRoot.querySelectorAll(".gallery-col[data-reveal-group]").forEach(function (col) {
          col.removeAttribute("data-reveal-group");
        });
      } else {
        flipState = null;
      }
    }
    wireMotion(galleryRoot);
    if (M && typeof M.refresh === "function") M.refresh();
    if (flipState && M && typeof M.flipPola === "function") M.flipPola(galleryRoot, flipState);
    var monthBar = galleryRoot.querySelector(".month-chips");
    if (monthBar) {
      syncMonthChipsFade(monthBar);
      monthBar.addEventListener("scroll", function () { syncMonthChipsFade(monthBar); }, { passive: true });
      if (typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(function () {
          if (monthBar.isConnected !== false) centerGalleryActiveChip();
        });
      } else {
        centerGalleryActiveChip();
      }
    }
  }

  /* ── 时间轴页「成长小路」：按月份分组的全部记录 ──────────────── */
  function renderTimelineView() {
    var timelineRoot = $("view-timeline");
    if (!timelineRoot) return;
    if (M && typeof M.killAll === "function") M.killAll();
    V.renderTimeline(timelineRoot, {
      groups: L.groupByMonth(L.sortByDateDesc(state.records)),
      profile: state.profile
    });
    media.mountLazy(timelineRoot);
    wireMotion(timelineRoot);
    if (M && typeof M.refresh === "function") M.refresh();
  }

  /* ── 日记页「绘本手账」：全部日记（按日期倒序） ──────────────── */
  function renderDiaryView() {
    var diaryRoot = $("view-diary");
    if (!diaryRoot) return;
    if (M && typeof M.killAll === "function") M.killAll();
    V.renderDiary(diaryRoot, {
      diaries: L.sortByDateDesc(state.records.filter(function (r) {
        return r && r.kind === "diary";
      })),
      profile: state.profile
    });
    media.mountLazy(diaryRoot);
    wireMotion(diaryRoot);
    if (M && typeof M.refresh === "function") M.refresh();
  }

  /* 筛选切换后把键盘焦点还给选中的 chip */
  function focusGalleryChip(action, attr, value) {
    var galleryRoot = $("view-gallery");
    if (!galleryRoot) return;
    var chips = galleryRoot.querySelectorAll('[data-action="' + action + '"]');
    for (var i = 0; i < chips.length; i += 1) {
      if (chips[i].getAttribute(attr) === value) {
        try { chips[i].focus({ preventScroll: true }); } catch (error) { /* 忽略 */ }
        return;
      }
    }
  }

  /* 月份筛选条：滚动边缘渐隐 + 激活胶囊居中滚动（重渲染后不丢失横向位置） */
  function syncMonthChipsFade(bar) {
    if (!bar) return;
    var max = bar.scrollWidth - bar.clientWidth;
    var scrollable = max > 2;
    bar.classList.toggle("is-scrollable", scrollable);
    bar.classList.toggle("is-scrolled", scrollable && bar.scrollLeft > 2);
    bar.classList.toggle("is-at-end", scrollable && bar.scrollLeft >= max - 2);
  }

  function centerGalleryActiveChip() {
    var galleryRoot = $("view-gallery");
    if (!galleryRoot) return;
    var bar = galleryRoot.querySelector(".month-chips");
    if (!bar) return;
    syncMonthChipsFade(bar);
    var chip = bar.querySelector(".month-chip.active");
    if (!chip || bar.scrollWidth <= bar.clientWidth + 2) return;
    /* 只滚动横向胶囊条本身，不触发页面纵向跳动 */
    var target = chip.offsetLeft - (bar.clientWidth - chip.offsetWidth) / 2;
    var max = bar.scrollWidth - bar.clientWidth;
    if (target < 0) target = 0;
    if (target > max) target = max;
    var reduce = false;
    try {
      reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (error) {
      reduce = false;
    }
    if (typeof bar.scrollTo === "function") {
      try { bar.scrollTo({ left: target, behavior: reduce ? "auto" : "smooth" }); }
      catch (error2) { bar.scrollLeft = target; }
    } else {
      bar.scrollLeft = target;
    }
  }

  /* 切换月份：回到第一批加载量，并把键盘焦点与横向位置交给选中的 chip */
  function changeGalleryMonth(month) {
    if (!state.gallery) state.gallery = defaultGalleryState();
    state.gallery.month = month || "all";
    state.gallery.shown = GALLERY_BATCH;
    renderGalleryView({ flip: true });
    focusGalleryChip("gallery-month", "data-month", state.gallery.month);
    centerGalleryActiveChip();
  }

  /* 点开照片集：进入该集合的照片墙，重置月份与分批并聚焦返回按钮 */
  function openGalleryCollection(collection) {
    if (!state.gallery) state.gallery = defaultGalleryState();
    state.gallery.collection = collection || "all";
    state.gallery.month = "all";
    state.gallery.shown = GALLERY_BATCH;
    if (M && typeof M.scrollToTop === "function") M.scrollToTop();
    renderGalleryView();
    var galleryRoot = $("view-gallery");
    if (!galleryRoot) return;
    var back = galleryRoot.querySelector('[data-action="gallery-back"]');
    if (back) {
      try { back.focus({ preventScroll: true }); } catch (error) { /* 忽略 */ }
    }
  }

  /* 返回照片集总览：重置筛选并把焦点还给刚才打开的那一叠 */
  function closeGalleryCollection() {
    var previous = state.gallery ? state.gallery.collection : "";
    state.gallery = defaultGalleryState();
    if (M && typeof M.scrollToTop === "function") M.scrollToTop();
    renderGalleryView();
    var galleryRoot = $("view-gallery");
    if (!galleryRoot) return;
    var stacks = galleryRoot.querySelectorAll('[data-action="gallery-collection"]');
    for (var i = 0; i < stacks.length; i += 1) {
      if (stacks[i].getAttribute("data-collection") === previous) {
        try { stacks[i].focus({ preventScroll: true }); } catch (error) { /* 忽略 */ }
        return;
      }
    }
  }

  function showMoreGallery() {
    if (!state.gallery) state.gallery = defaultGalleryState();
    var previous = state.gallery.shown;
    state.gallery.shown += GALLERY_BATCH;
    renderGalleryView();
    var galleryRoot = $("view-gallery");
    if (!galleryRoot) return;
    /* 重渲染替换了被点击的「加载更多照片」按钮：按钮仍在时把焦点还给新按钮，
       全部展开后落到本批第一张新照片，避免键盘焦点丢回 body */
    var more = galleryRoot.querySelector('[data-action="gallery-more"]');
    if (more) {
      try { more.focus({ preventScroll: true }); } catch (error) { /* 忽略 */ }
      return;
    }
    var photos = L.filterPhotosByMonth(
      galleryCollectionPhotos(L.collectPhotos(state.records), state.gallery.collection),
      state.gallery.month || "all"
    );
    var firstNew = photos[previous];
    var targetId = firstNew && firstNew.mediaId ? String(firstNew.mediaId) : "";
    if (!targetId) return;
    var buttons = galleryRoot.querySelectorAll(".gallery-col .pola-btn");
    for (var i = 0; i < buttons.length; i += 1) {
      if (buttons[i].getAttribute("data-media-id") === targetId) {
        try { buttons[i].focus({ preventScroll: true }); } catch (error) { /* 忽略 */ }
        return;
      }
    }
  }

  function renderAll() {
    renderHomeView();
    /* 相册正显示时同步刷新（上传后立刻出现新照片）；隐藏时进入相册会重渲染 */
    if (state.view === "gallery") renderGalleryView();
    /* 时间轴同理：正在看时间轴时数据刷新后立即重建（例如从时间轴新建里程碑） */
    if (state.view === "timeline") renderTimelineView();
    /* 日记同理：正在看日记时数据刷新后立即重建（例如从日记页新建一篇） */
    if (state.view === "diary") renderDiaryView();
  }

  async function loadAll() {
    if (!state.session) return;
    var token = state.session.token;
    state.loadFailed = false;
    try {
      var results = await Promise.all([api.listRecords(token), api.getProfile(token)]);
      var records = results[0];
      var profiles = results[1];
      if (!state.session || state.session.token !== token) return;
      state.records = Array.isArray(records) ? records : [];
      state.profile = Array.isArray(profiles) && profiles.length ? profiles[0] : null;
      state.loadedOnce = true;
      fillSettingsForm();
      notice($("appNotice"), "");
      renderAll();
    } catch (error) {
      if (!state.session || state.session.token !== token) return;
      if (handleUnauthorized(error)) return;
      state.loadFailed = true;
      notice($("appNotice"), "读取记录失败：" + api.friendlyError(error, "请稍后重试。"), "error");
      /* 首次加载就失败：用失败态 + 重试按钮替换首页加载态，其余视图不报「空」 */
      if (!state.loadedOnce) {
        renderHomeError();
        if (state.view === "timeline" || state.view === "gallery" || state.view === "diary") {
          renderViewPending($("view-" + state.view), state.view);
        }
      }
    }
  }

  function handleUnauthorized(error) {
    if (!api.isUnauthorized(error)) return false;
    closeOpenOverlays();
    /* closeOpenOverlays 会触发观片器飞出克隆；必须在 resetSession 撤销媒体 blob URL
       之前先 killAll 清掉飞行克隆 / 恢复 #lbImg / 卸下首页滚动与指针监听，否则飞出
       克隆会重新请求已撤销的 blob（控制台报错），残留监听器也会挂在旧 DOM 上 */
    if (M && typeof M.killAll === "function") M.killAll();
    resetQuickFiles();
    notice($("quickNotice"), "");
    notice($("editorNotice"), "");
    resetSession();
    showLogin("登录已过期，请重新登录。");
    return true;
  }

  /* ── 快捷上传提交 ───────────────────────────────────────────── */
  async function submitQuick(event) {
    if (event) event.preventDefault();
    if (state.quickUploading) return;
    if (!state.session) {
      showLogin("请先登录。");
      return;
    }
    var token = state.session.token;
    var dateEl = $("quickDate");
    var date = dateEl ? dateEl.value : "";
    if (!date) {
      notice($("quickNotice"), "请选择日期。", "error");
      focusControl(dateEl);
      return;
    }
    if (!state.quickFiles.length) {
      notice($("quickNotice"), api.ERROR_TEXT.photo_required, "error");
      return;
    }
    var check = L.validateUploadBatch(state.quickFiles);
    if (!check.ok) {
      notice($("quickNotice"), check.message, "error");
      return;
    }
    var captionEl = $("quickCaption");
    var tagsEl = $("quickTags");
    var caption = captionEl ? captionEl.value.trim() : "";
    var title = caption || L.defaultPhotoTitle(date);
    var tags = L.parseTags(tagsEl ? tagsEl.value : "");

    var submitId = (state.quickUploadToken += 1);
    var panel = $("quickUpload");
    var submitBtn = $("quickSubmit");
    var total = state.quickFiles.length;
    setQuickUploading(true);
    setBusyButton(submitBtn, "上传中 0 / " + total);
    busyNotice($("quickNotice"), "正在上传 " + total + " 张照片，全部完成后会自动贴进绘本…", 0);
    try {
      var uploadResult = await media.uploadFiles(state.quickFiles, function (done, total) {
        var percent = Math.round((done / total) * 100);
        if (done < total) {
          setBusyButton(submitBtn, "上传中 " + done + " / " + total);
          busyNotice($("quickNotice"), "已上传 " + done + " / " + total + " 张，继续上传中…", percent);
        } else {
          setBusyButton(submitBtn, "正在贴进绘本…");
          busyNotice($("quickNotice"), "照片已全部上传，正在贴进绘本…", 100);
        }
      });
      var ids = uploadResult && Array.isArray(uploadResult.ids) ? uploadResult.ids : [];
      var failedUploads = uploadResult && Array.isArray(uploadResult.failed) ? uploadResult.failed : [];
      if (!ids.length) throw new Error(uploadFailureMessage(failedUploads));
      var saved = await api.createRecord(token, {
        kind: "photo",
        title: title,
        content: "",
        happenedOn: date,
        tags: tags,
        mediaPaths: ids
      });
      var created = Array.isArray(saved) ? saved[0] : saved;
      if (!created || !created.id) throw new Error("保存失败，请检查登录状态后重试。");
      if (submitId === state.quickUploadToken) {
        if (panel && panel.classList.contains("open")) UI.closeOverlay("quickUpload");
        resetQuickFiles();
        notice($("quickNotice"), "");
        /* 面板已收尾：立刻解锁，允许刷新期间重新打开；令牌保证旧提交不再干扰新面板 */
        setQuickUploading(false);
      }
      if (failedUploads.length) UI.toast("已贴进照片墙，" + uploadFailedSummary(failedUploads), "error");
      else UI.toast("已贴进照片墙");
      await loadAll();
      /* loadAll 会重渲染首页并 killAll：星光在刷新完成后再放，避免被立刻打断 */
      if (!state.session) return;
      if (M && typeof M.sparkleBurst === "function") M.sparkleBurst($("uploadFab"));
    } catch (error) {
      if (handleUnauthorized(error)) return;
      if (submitId !== state.quickUploadToken) return;
      var message = api.friendlyError(error, "保存失败，请稍后重试。");
      if (panel && panel.classList.contains("open")) {
        notice($("quickNotice"), message, "error");
      } else {
        /* 面板已不在：用 toast 兜底，不能把失败悄悄写进隐藏面板 */
        UI.toast(message, "error");
      }
    } finally {
      if (submitId === state.quickUploadToken && state.quickUploading) setQuickUploading(false);
    }
  }

  /* 编辑器保存后目标视图已重渲染（原触发按钮被替换）：把焦点移交给视图标题
     （tabindex="-1"，不进入 Tab 顺序，仅作程序化焦点落点） */
  function focusViewHeading(view) {
    var root = $("view-" + view);
    if (!root) return;
    var heading = root.querySelector(".view-title") || root.querySelector("h2");
    if (!heading) return;
    if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
    try { heading.focus({ preventScroll: true }); } catch (error) { /* 忽略 */ }
  }

  /* ── 编辑器提交 ─────────────────────────────────────────────── */
  async function submitEditor(event) {
    if (event) event.preventDefault();
    if (!state.session) {
      showLogin("请先登录。");
      return;
    }
    var token = state.session.token;
    var editing = !!editor.recordId;
    var editingId = editor.recordId;
    var editingKind = editor.kind;
    var existingMedia = editing ? editor.mediaPaths.slice() : [];
    var kindEl = $("entryKind");
    var kind = editing ? editingKind : (kindEl ? kindEl.value : "diary");
    if (!editing && kind !== "milestone" && kind !== "diary") kind = "diary";
    var dateEl = $("entryDate");
    var titleEl = $("entryTitle");
    var contentEl = $("entryContent");
    var tagsEl = $("entryTags");
    var filesEl = $("entryFiles");
    var date = dateEl ? dateEl.value : "";
    var title = titleEl ? titleEl.value.trim() : "";
    var content = contentEl ? contentEl.value.trim() : "";
    var tags = L.parseTags(tagsEl ? tagsEl.value : "");
    var files = filesEl && filesEl.files ? Array.prototype.slice.call(filesEl.files) : [];

    if (!date) {
      notice($("editorNotice"), "请选择日期。", "error");
      focusControl(dateEl);
      return;
    }
    if (!title) {
      notice($("editorNotice"), api.ERROR_TEXT.invalid_title, "error");
      if (titleEl) titleEl.focus();
      return;
    }
    var check = L.validateUploadBatch(files);
    if (!check.ok) {
      notice($("editorNotice"), check.message, "error");
      return;
    }

    var saveBtn = $("editorSave");
    var total = files.length;
    if (saveBtn) {
      saveBtn.disabled = true;
      setBusyButton(saveBtn, total ? "上传中 0 / " + total : "正在保存…");
    }
    if (total) busyNotice($("editorNotice"), "正在上传 " + total + " 张照片，全部完成后会自动保存…", 0);
    else notice($("editorNotice"), "正在保存…", "ok");
    try {
      var uploadResult = await media.uploadFiles(files, function (done, total) {
        var percent = Math.round((done / total) * 100);
        if (done < total) {
          setBusyButton(saveBtn, "上传中 " + done + " / " + total);
          busyNotice($("editorNotice"), "已上传 " + done + " / " + total + " 张，继续上传中…", percent);
        } else {
          setBusyButton(saveBtn, "正在保存记录…");
          busyNotice($("editorNotice"), "照片已全部上传，正在保存记录…", 100);
        }
      });
      var ids = uploadResult && Array.isArray(uploadResult.ids) ? uploadResult.ids : [];
      var failedUploads = uploadResult && Array.isArray(uploadResult.failed) ? uploadResult.failed : [];
      if (files.length && !ids.length) throw new Error(uploadFailureMessage(failedUploads));
      if (editing) {
        var updated = await api.updateRecord(token, editingId, {
          title: title,
          content: content,
          happenedOn: date,
          tags: tags,
          mediaPaths: existingMedia.concat(ids)
        });
        if (!updated || updated.ok === false) {
          var failReason = updated && updated.reason ? String(updated.reason) : "";
          if (failReason === "not_found") throw new Error("记录不存在或已被删除。");
          throw new Error(failReason ? api.friendlyError(new Error(failReason), "保存失败，请重试。") : "保存失败，请重试。");
        }
        UI.closeOverlay("editorBackdrop");
        UI.closeOverlay("lightbox");
        if (failedUploads.length) UI.toast("记录已更新，" + uploadFailedSummary(failedUploads), "error");
        else UI.toast("记录已更新");
        await loadAll();
        if (!state.session) return;
        focusViewHeading(state.view);
        return;
      }
      var saved = await api.createRecord(token, {
        kind: kind,
        title: title,
        content: content,
        happenedOn: date,
        tags: tags,
        mediaPaths: ids
      });
      var created = Array.isArray(saved) ? saved[0] : saved;
      if (!created || !created.id) throw new Error("保存失败，请检查登录状态后重试。");
      UI.closeOverlay("editorBackdrop");
      if (failedUploads.length) UI.toast("记录已保存，" + uploadFailedSummary(failedUploads), "error");
      else UI.toast("记录已保存");
      await loadAll();
      if (!state.session) return; /* 保存期间登录过期：已回到登录页，不再切视图 */
      var nextView = kind === "milestone" ? "timeline" : "diary";
      switchView(nextView);
      focusViewHeading(nextView);
    } catch (error) {
      if (handleUnauthorized(error)) return;
      notice($("editorNotice"), api.friendlyError(error, "保存失败，请稍后重试。"), "error");
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        clearBusyButton(saveBtn);
      }
    }
  }

  /* ── 全页拖拽 ───────────────────────────────────────────────── */
  function dragHasFiles(event) {
    var dt = event && event.dataTransfer;
    if (!dt || !dt.types) return false;
    var types = dt.types;
    for (var i = 0; i < types.length; i += 1) {
      if (types[i] === "Files") return true;
    }
    return false;
  }

  function onWindowDragEnter(event) {
    if (!dragHasFiles(event)) return;
    if (!state.session) return;
    if (hasOpenOverlay()) return;
    UI.showDragOverlay(true);
  }

  function onWindowDragOver(event) {
    if (!dragHasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) {
      try { event.dataTransfer.dropEffect = "copy"; } catch (error) { /* 忽略 */ }
    }
    if (!state.session) return;
    if (hasOpenOverlay()) return;
    UI.showDragOverlay(true);
  }

  function onWindowDragLeave(event) {
    if (event.relatedTarget === null) UI.showDragOverlay(false);
  }

  function onWindowDrop(event) {
    if (!dragHasFiles(event)) return;
    /* 编辑器打开时拖到「照片」文件框上：不拦截，交给浏览器原生 drop 填充文件 */
    var target = event.target;
    var entryFiles = $("entryFiles");
    if (target && entryFiles && (target === entryFiles || (entryFiles.contains && entryFiles.contains(target)))) {
      UI.showDragOverlay(false);
      return;
    }
    event.preventDefault();
    UI.showDragOverlay(false);
    if (!state.session) return;
    var files = event.dataTransfer ? event.dataTransfer.files : null;
    if (!files || !files.length) return;
    if (hasOpenOverlay()) {
      /* 面板已打开时拖入直接加入队列；编辑器打开时忽略 */
      var panel = $("quickUpload");
      if (panel && panel.classList.contains("open")) addQuickFiles(files);
      return;
    }
    openQuickUpload();
    addQuickFiles(files);
  }

  async function restoreAuth() {
    if (api.isDemo) {
      try {
        var demoData = await api.validateSession("demo");
        if (!demoData || !demoData.ok) {
          showLogin();
          return;
        }
        state.session = { token: "demo", user: demoData.user };
        showApp();
        await loadAll();
      } catch (error) {
        state.session = null;
        showLogin("暂时无法连接服务，请检查网络后刷新重试。");
      }
      return;
    }

    var stored = api.readSession();
    if (!stored) {
      showLogin();
      return;
    }

    try {
      var data = await api.validateSession(stored.token);
      if (!data || !data.ok) {
        resetSession();
        showLogin("登录已过期，请重新登录。");
        return;
      }
      state.session = { token: stored.token, user: data.user };
      api.writeSession(state.session);
      showApp();
      await loadAll();
    } catch (error) {
      state.session = null;
      showLogin("暂时无法连接服务，请检查网络后刷新重试。");
    }
  }

  async function signOut() {
    var token = state.session && state.session.token;
    closeOpenOverlays();
    resetQuickFiles();
    resetSession();
    if (M && typeof M.killAll === "function") M.killAll();
    var username = $("username");
    var password = $("password");
    if (username) username.value = "";
    if (password) password.value = "";
    ["regUsername", "regPassword", "regConfirm"].forEach(function (id) {
      var el = $(id);
      if (el) el.value = "";
    });
    notice($("passwordNotice"), "");
    showLogin();
    if (token) {
      try {
        await api.logout(token);
      } catch (error) {
        /* 本地已退出，远端登出尽力而为 */
      }
    }
  }

  /* ── 设置页：保存资料 / 修改密码 ─────────────────────────────── */
  async function saveProfile() {
    if (!state.session) return;
    var button = $("saveProfile");
    if (button) button.disabled = true;
    notice($("profileNotice"), "正在保存…", "ok");
    try {
      var nameEl = $("babyName");
      var birthEl = $("birthDate");
      var saved = await api.saveProfile(
        state.session.token,
        nameEl ? nameEl.value.trim() : "",
        birthEl && birthEl.value ? birthEl.value : null
      );
      state.profile = Array.isArray(saved) && saved.length ? saved[0] : state.profile;
      notice($("profileNotice"), "资料已保存。", "ok");
      renderAll();
    } catch (error) {
      if (handleUnauthorized(error)) return;
      notice($("profileNotice"), "保存失败：" + api.friendlyError(error, "请稍后重试。"), "error");
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function changePassword() {
    if (!state.session) return;
    var oldEl = $("oldPassword");
    var newEl = $("newPassword");
    var confirmEl = $("confirmPassword");
    var oldPassword = oldEl ? oldEl.value : "";
    var newPassword = newEl ? newEl.value : "";
    var confirmPassword = confirmEl ? confirmEl.value : "";
    if (!oldPassword) {
      notice($("passwordNotice"), "请输入当前密码。", "error");
      if (oldEl) oldEl.focus();
      return;
    }
    if (newPassword.length < 6) {
      notice($("passwordNotice"), "新密码至少需要 6 位。", "error");
      if (newEl) newEl.focus();
      return;
    }
    if (newPassword !== confirmPassword) {
      notice($("passwordNotice"), "两次输入的新密码不一致。", "error");
      if (confirmEl) confirmEl.focus();
      return;
    }
    if (newPassword === oldPassword) {
      notice($("passwordNotice"), "新密码不能与当前密码相同。", "error");
      if (newEl) newEl.focus();
      return;
    }
    var button = $("changePasswordBtn");
    if (button) button.disabled = true;
    notice($("passwordNotice"), "正在更新密码…", "ok");
    try {
      var result = await api.changePassword(state.session.token, oldPassword, newPassword);
      if (!result || !result.ok) {
        var reasonText = {
          wrong_old_password: "当前密码不正确。",
          weak_password: "新密码至少需要 6 位，且不超过 128 位。",
          same_password: "新密码不能与当前密码相同。",
          invalid_input: "请完整填写密码信息。"
        };
        notice($("passwordNotice"), (result && reasonText[result.reason]) || "密码更新失败，请重试。", "error");
        return;
      }
      if (oldEl) oldEl.value = "";
      if (newEl) newEl.value = "";
      if (confirmEl) confirmEl.value = "";
      hideAllPasswords();
      notice($("passwordNotice"), "密码已更新，其他设备上的登录已失效。", "ok");
    } catch (error) {
      if (handleUnauthorized(error)) return;
      notice($("passwordNotice"), "密码更新失败，请稍后重试。", "error");
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function submitLogin(event) {
    event.preventDefault();
    var usernameEl = $("username");
    var passwordEl = $("password");
    var loginNotice = $("loginNotice");
    var username = usernameEl ? usernameEl.value.trim() : "";
    var password = passwordEl ? passwordEl.value : "";

    if (!username) {
      notice(loginNotice, "请输入账号。", "error");
      if (usernameEl) usernameEl.focus();
      return;
    }
    if (!password) {
      notice(loginNotice, "请输入密码。", "error");
      if (passwordEl) passwordEl.focus();
      return;
    }

    var button = $("loginBtn");
    if (button) button.disabled = true;
    notice(loginNotice, "正在登录…", "ok");

    try {
      var data = await api.login(username, password);
      if (!data || data.ok === false || !data.token) {
        if (data && data.reason === "locked") {
          var minutes = Math.max(1, Math.ceil((data.retry_after || 900) / 60));
          notice(loginNotice, "尝试次数过多，账号已暂时锁定，请 " + minutes + " 分钟后再试。", "error");
        } else {
          notice(loginNotice, "账号或密码不正确，请重试。", "error");
        }
        return;
      }
      state.session = { token: data.token, user: data.user };
      if (!api.isDemo) api.writeSession(state.session);
      if (passwordEl) passwordEl.value = "";
      notice(loginNotice, "");
      showApp();
      await loadAll();
    } catch (error) {
      notice(loginNotice, "登录失败，请检查网络后重试。", "error");
    } finally {
      if (button) button.disabled = false;
    }
  }

  function registerErrorText(reason) {
    var reasonText = {
      invalid_username: "账号不能为空，且不超过 64 个字符。",
      username_taken: "这个账号已被注册，换一个试试。",
      weak_password: PASSWORD_RULE,
      invalid_input: "请完整填写账号和密码。"
    };
    return reasonText[reason] || "注册失败，请重试。";
  }

  async function submitRegister(event) {
    event.preventDefault();
    var usernameEl = $("regUsername");
    var passwordEl = $("regPassword");
    var confirmEl = $("regConfirm");
    var authNotice = $("loginNotice");
    var username = usernameEl ? usernameEl.value.trim().toLowerCase() : "";
    var password = passwordEl ? passwordEl.value : "";
    var confirm = confirmEl ? confirmEl.value : "";

    if (!username) {
      notice(authNotice, "请输入账号。", "error");
      if (usernameEl) usernameEl.focus();
      return;
    }
    if (!password) {
      notice(authNotice, "请输入密码。", "error");
      if (passwordEl) passwordEl.focus();
      return;
    }
    if (password.length < 6 || password.length > 128) {
      notice(authNotice, PASSWORD_RULE, "error");
      if (passwordEl) passwordEl.focus();
      return;
    }
    if (password !== confirm) {
      notice(authNotice, "两次输入的密码不一致。", "error");
      if (confirmEl) confirmEl.focus();
      return;
    }

    var button = $("registerBtn");
    if (button) button.disabled = true;
    notice(authNotice, "正在注册…", "ok");

    try {
      var data = await api.register(username, password);
      if (!data || data.ok === false || !data.token) {
        notice(authNotice, registerErrorText(data && data.reason), "error");
        return;
      }
      state.session = { token: data.token, user: data.user };
      if (!api.isDemo) api.writeSession(state.session);
      if (passwordEl) passwordEl.value = "";
      if (confirmEl) confirmEl.value = "";
      notice(authNotice, "");
      showApp();
      await loadAll();
    } catch (error) {
      notice(authNotice, "注册失败，请检查网络后重试。", "error");
    } finally {
      if (button) button.disabled = false;
    }
  }

  /* ── 删除照片：观片器内发起，确认后调用 RPC 并刷新 ───────────── */
  var pendingDeleteMediaId = "";

  function askDeletePhoto() {
    if (!state.session) return;
    var mediaId = UI.currentLightboxMediaId ? UI.currentLightboxMediaId() : "";
    if (!mediaId) return;
    pendingDeleteMediaId = mediaId;
    var confirmBtn = $("deletePhotoConfirm");
    if (confirmBtn) confirmBtn.disabled = false;
    notice($("deletePhotoNotice"), "");
    UI.openOverlay("deletePhotoBackdrop");
  }

  async function confirmDeletePhoto() {
    var mediaId = pendingDeleteMediaId;
    if (!mediaId || !state.session) return;
    var button = $("deletePhotoConfirm");
    if (button) button.disabled = true;
    notice($("deletePhotoNotice"), "正在删除…", "ok");
    try {
      var result = await api.deleteMedia(state.session.token, mediaId);
      if (!result || result.ok === false) {
        notice($("deletePhotoNotice"), (result && result.reason === "not_found") ? "照片不存在或已被删除。" : "删除失败，请重试。", "error");
        if (button) button.disabled = false;
        return;
      }
      pendingDeleteMediaId = "";
      notice($("deletePhotoNotice"), "");
      /* 照片已删除：先停掉观片器装饰飞行（killAll 移除飞行克隆并清空 trigger），
         否则随后 revokeMedia 撤销 blob 后，飞出克隆会用已失效的 blob URL 重新加载，
         在控制台留下一条资源加载失败；关闭观片器时也就只做清理、不再飞出 */
      if (M && typeof M.killAll === "function") M.killAll();
      if (media && typeof media.revokeMedia === "function") media.revokeMedia(mediaId);
      UI.closeOverlay("deletePhotoBackdrop");
      UI.closeOverlay("lightbox");
      UI.toast("照片已删除");
      await loadAll();
    } catch (error) {
      if (handleUnauthorized(error)) {
        pendingDeleteMediaId = "";
        UI.closeOverlay("deletePhotoBackdrop");
        return;
      }
      notice($("deletePhotoNotice"), "删除失败，请检查网络后重试。", "error");
      if (button) button.disabled = false;
    }
  }

  /* ── 删除记录：时间轴 / 日记卡片发起，确认后调用 RPC 并刷新 ───── */
  var pendingDeleteRecordId = "";

  function findRecordById(recordId) {
    if (recordId === undefined || recordId === null || String(recordId) === "") return null;
    var id = String(recordId);
    for (var i = 0; i < state.records.length; i += 1) {
      var rec = state.records[i];
      if (rec && rec.id !== undefined && rec.id !== null && String(rec.id) === id) return rec;
    }
    return null;
  }

  function askDeleteRecord(recordId) {
    if (!state.session) return;
    var record = findRecordById(recordId);
    if (!record) return;
    pendingDeleteRecordId = String(record.id);
    var copyEl = $("deleteRecordCopy");
    if (copyEl) {
      var count = Array.isArray(record.media_paths)
        ? record.media_paths.filter(function (p) { return p !== undefined && p !== null && String(p) !== ""; }).length
        : 0;
      copyEl.textContent = count > 0
        ? "删除后这条记录和其中的 " + count + " 张照片将从绘本、相册与时间轴中彻底移除，无法恢复。"
        : "删除后将从绘本、时间轴与日记中彻底移除，无法恢复。";
    }
    var confirmBtn = $("deleteRecordConfirm");
    if (confirmBtn) confirmBtn.disabled = false;
    notice($("deleteRecordNotice"), "");
    UI.openOverlay("deleteRecordBackdrop");
  }

  async function confirmDeleteRecord() {
    var recordId = pendingDeleteRecordId;
    if (!recordId || !state.session) return;
    var record = findRecordById(recordId);
    var button = $("deleteRecordConfirm");
    if (button) button.disabled = true;
    notice($("deleteRecordNotice"), "正在删除…", "ok");
    try {
      var result = await api.deleteRecord(state.session.token, recordId);
      if (!result || result.ok === false) {
        notice($("deleteRecordNotice"), (result && result.reason === "not_found") ? "记录不存在或已被删除。" : "删除失败，请重试。", "error");
        if (button) button.disabled = false;
        return;
      }
      pendingDeleteRecordId = "";
      notice($("deleteRecordNotice"), "");
      if (M && typeof M.killAll === "function") M.killAll();
      var mediaPaths = record && Array.isArray(record.media_paths) ? record.media_paths : [];
      mediaPaths.forEach(function (mediaId) {
        if (media && typeof media.revokeMedia === "function") media.revokeMedia(String(mediaId));
      });
      UI.closeOverlay("deleteRecordBackdrop");
      UI.toast("记录已删除");
      await loadAll();
      if (!state.session) return;
      focusViewHeading(state.view);
    } catch (error) {
      if (handleUnauthorized(error)) {
        pendingDeleteRecordId = "";
        UI.closeOverlay("deleteRecordBackdrop");
        return;
      }
      notice($("deleteRecordNotice"), "删除失败，请检查网络后重试。", "error");
      if (button) button.disabled = false;
    }
  }

  function bindEvents() {
    var form = $("loginForm");
    if (form) form.addEventListener("submit", submitLogin);

    var registerForm = $("registerForm");
    if (registerForm) registerForm.addEventListener("submit", submitRegister);

    var authSwitch = $("authSwitch");
    if (authSwitch) {
      authSwitch.addEventListener("click", function () {
        var next = state.authMode === "register" ? "login" : "register";
        setAuthMode(next);
        var target = $(next === "register" ? "regUsername" : "username");
        if (target) target.focus();
      });
    }

    var username = $("username");
    if (username) username.addEventListener("input", function () { notice($("loginNotice"), ""); });

    var password = $("password");
    if (password) password.addEventListener("input", function () { notice($("loginNotice"), ""); });

    ["regUsername", "regPassword", "regConfirm"].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener("input", function () { notice($("loginNotice"), ""); });
    });

    var passwordToggles = document.querySelectorAll("[data-password-toggle]");
    for (var toggleIndex = 0; toggleIndex < passwordToggles.length; toggleIndex += 1) {
      passwordToggles[toggleIndex].addEventListener("click", function () {
        var input = $(this.getAttribute("data-password-toggle"));
        if (input) setPasswordVisible(input, this, input.type === "password");
      });
    }

    var quickForm = $("quickForm");
    if (quickForm) quickForm.addEventListener("submit", submitQuick);

    var editorForm = $("editorForm");
    if (editorForm) editorForm.addEventListener("submit", submitEditor);

    var entryFilesInput = $("entryFiles");
    if (entryFilesInput) entryFilesInput.addEventListener("change", syncEntryFilesLabel);

    var entryContentInput = $("entryContent");
    if (entryContentInput) {
      entryContentInput.addEventListener("input", function () {
        if (polish.streaming || polish.done) resetPolish();
      });
    }

    UI.onOverlayClose("editorBackdrop", function () { resetPolish(); closeControlPopups(); resetEditorState(); });
    UI.onOverlayClose("quickUpload", function () { closeControlPopups(); });
    UI.onOverlayClose("storyBackdrop", function () { resetStory(); });
    UI.onOverlayClose("lightbox", function () { cleanupWallFlightTrigger(); });
    UI.onOverlayClose("deleteRecordBackdrop", function () { pendingDeleteRecordId = ""; });

    /* 设置页：退出登录走文档级 [data-action="sign-out"] 委托（#signOut） */
    var saveProfileBtn = $("saveProfile");
    if (saveProfileBtn) saveProfileBtn.addEventListener("click", saveProfile);

    var changePasswordBtn = $("changePasswordBtn");
    if (changePasswordBtn) changePasswordBtn.addEventListener("click", changePassword);

    var lbDelete = $("lbDelete");
    if (lbDelete) lbDelete.addEventListener("click", askDeletePhoto);

    var deletePhotoConfirm = $("deletePhotoConfirm");
    if (deletePhotoConfirm) deletePhotoConfirm.addEventListener("click", confirmDeletePhoto);

    var deleteRecordConfirm = $("deleteRecordConfirm");
    if (deleteRecordConfirm) deleteRecordConfirm.addEventListener("click", confirmDeleteRecord);

    var quickDropzone = $("quickDropzone");
    if (quickDropzone) {
      quickDropzone.addEventListener("click", function () {
        var input = $("quickFiles");
        if (input) input.click();
      });
    }

    var quickFiles = $("quickFiles");
    if (quickFiles) {
      quickFiles.addEventListener("change", function () {
        addQuickFiles(quickFiles.files);
        try { quickFiles.value = ""; } catch (error) { /* 忽略 */ }
        /* 隐藏的原生输入（aria-hidden）不保留焦点 */
        try { quickFiles.blur(); } catch (error) { /* 忽略 */ }
      });
    }

    document.addEventListener("click", function (event) {
      var target = event.target && event.target.closest ? event.target : null;
      if (!target) return;

      var actionTrigger = target.closest("[data-action]");
      if (actionTrigger) {
        var action = actionTrigger.getAttribute("data-action");
        if (action === "sign-out") {
          event.preventDefault();
          signOut();
          return;
        }
        if (action === "retry-load") {
          event.preventDefault();
          if (!state.session) return;
          renderHomeLoading();
          notice($("appNotice"), "");
          loadAll();
          return;
        }
        if (action === "open-upload") {
          event.preventDefault();
          openQuickUpload(actionTrigger);
          return;
        }
        if (action === "open-editor") {
          event.preventDefault();
          openEditor(actionTrigger.getAttribute("data-kind"), actionTrigger);
          return;
        }
        if (action === "edit-record") {
          event.preventDefault();
          var editRecord = findRecordById(actionTrigger.getAttribute("data-record-id") || "");
          if (editRecord) openEditorForRecord(editRecord, actionTrigger);
          return;
        }
        if (action === "delete-record") {
          event.preventDefault();
          askDeleteRecord(actionTrigger.getAttribute("data-record-id") || "");
          return;
        }
        if (action === "open-lightbox") {
          event.preventDefault();
          openLightboxFromTrigger(actionTrigger);
          return;
        }
        if (action === "gallery-month") {
          event.preventDefault();
          changeGalleryMonth(actionTrigger.getAttribute("data-month"));
          return;
        }
        if (action === "gallery-collection") {
          event.preventDefault();
          openGalleryCollection(actionTrigger.getAttribute("data-collection"));
          return;
        }
        if (action === "gallery-back") {
          event.preventDefault();
          closeGalleryCollection();
          return;
        }
        if (action === "gallery-more") {
          event.preventDefault();
          showMoreGallery();
          return;
        }
        if (action === "ai-polish") {
          event.preventDefault();
          runPolish();
          return;
        }
        if (action === "polish-accept") {
          event.preventDefault();
          acceptPolish();
          return;
        }
        if (action === "polish-reject") {
          event.preventDefault();
          rejectPolish();
          return;
        }
        if (action === "ai-story") {
          event.preventDefault();
          openStory(actionTrigger);
          return;
        }
        if (action === "story-regenerate") {
          event.preventDefault();
          regenerateStory();
          return;
        }
        if (action === "story-save") {
          event.preventDefault();
          saveStoryAsDiary();
          return;
        }
      }

      var removeTrigger = target.closest("[data-quick-remove]");
      if (removeTrigger) {
        event.preventDefault();
        removeQuickFile(Number(removeTrigger.getAttribute("data-quick-remove")));
        return;
      }

      var addTrigger = target.closest("[data-quick-add]");
      if (addTrigger) {
        event.preventDefault();
        var fileInput = $("quickFiles");
        if (fileInput) fileInput.click();
        return;
      }

      var viewTrigger = target.closest("[data-view]");
      if (viewTrigger) {
        event.preventDefault();
        switchView(viewTrigger.getAttribute("data-view"));
      }
    });

    window.addEventListener("dragenter", onWindowDragEnter);
    window.addEventListener("dragover", onWindowDragOver);
    window.addEventListener("dragleave", onWindowDragLeave);
    window.addEventListener("drop", onWindowDrop);

    window.addEventListener("scroll", function () {
      if (scrollTuck.queued) return;
      scrollTuck.queued = true;
      if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(updateScrollTuck);
      else updateScrollTuck();
    }, { passive: true });

    window.addEventListener("resize", function () {
      if (state.view !== "gallery") return;
      var galleryRoot = $("view-gallery");
      var bar = galleryRoot ? galleryRoot.querySelector(".month-chips") : null;
      if (bar) syncMonthChipsFade(bar);
    });

    /* 触屏软键盘弹出时，把浮层内的聚焦字段滚到可视区中部，避免被键盘/底部按钮遮挡 */
    document.addEventListener("focusin", function (event) {
      var target = event.target;
      if (!target || typeof target.closest !== "function") return;
      var card = target.closest(".overlay-card");
      if (!card) return;
      var tag = target.tagName ? String(target.tagName).toUpperCase() : "";
      var isField = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" ||
        (target.classList && (target.classList.contains("select-trigger") || target.classList.contains("date-trigger")));
      if (!isField || !isCoarsePointer()) return;
      window.setTimeout(function () {
        if (document.activeElement !== target) return;
        var reduce = false;
        try {
          reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        } catch (error) { reduce = false; }
        try { target.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" }); }
        catch (error2) { try { target.scrollIntoView(); } catch (error3) { /* 忽略 */ } }
      }, 280);
    }, true);

    UI.initOverlays();
    UI.initLightbox({
      getThumbUrl: media.mediaUrlFor,
      getFullUrl: media.fullUrlFor
    });
  }

  function boot() {
    if (window.FootprintsMusic && typeof window.FootprintsMusic.init === "function") {
      window.FootprintsMusic.init();
    }
    if (!api.available && !api.isDemo) {
      renderFatal("云端组件未能加载，请检查网络后刷新页面。");
      return;
    }
    if (window.FootprintsDream && typeof window.FootprintsDream.init === "function") window.FootprintsDream.init();
    if (window.FootprintsControls && typeof window.FootprintsControls.init === "function") window.FootprintsControls.init();
    bindEvents();
    if (M && typeof M.initScroll === "function") M.initScroll();
    bindLoginMagnetic();
    restoreAuth().catch(function () {
      showLogin("加载失败，请检查网络后刷新重试。");
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
