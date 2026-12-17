(function () {
  "use strict";

  var config = window.FOOTPRINTS_CLOUD_CONFIG;
  if (!config || !window.WorkBuddyCloud) {
    document.body.innerHTML =
      '<div class="login-wrap"><div class="login-card"><h1>加载失败</h1>' +
      '<p class="lede">云端组件未能加载，请检查网络后刷新页面。</p></div></div>';
    return;
  }

  var cloud = window.WorkBuddyCloud.createWorkBuddyCloud({
    endpoint: config.endpoint,
    oauthRelayBaseUrl: config.oauthRelayBaseUrl,
    publishableKey: config.publishableKey,
  });

  var state = {
    session: null,
    records: [],
    profile: null,
    signedUrls: {},
    view: "home",
    pendingOtp: null,
  };

  function $(id) { return document.getElementById(id); }

  function reducedMotion() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function animate(targets, vars) {
    if (!window.gsap || reducedMotion() || !targets) return;
    window.gsap.from(targets, vars);
  }

  function motionLogin() {
    animate(".login-card", { opacity: 0, y: 24, scale: 0.97, duration: 0.8, ease: "power3.out", clearProps: "transform,opacity" });
  }

  function motionAppEntrance() {
    animate(".site-header, .nav, #view-home .eyebrow, #homeTitle, #homeLede, .metric",
      { opacity: 0, y: 22, duration: 0.8, stagger: 0.07, ease: "power3.out", clearProps: "transform,opacity" });
  }

  function unwrap(result) {
    if (result && result.error) throw result.error;
    return result ? result.data : null;
  }

  function notice(el, message, kind) {
    if (!el) return;
    el.textContent = message || "";
    el.className = "notice" + (kind ? " " + kind : "") + (message ? "" : " hidden");
  }

  function newId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2);
  }

  function formatDate(value) {
    if (!value) return "—";
    var parts = String(value).slice(0, 10).split("-");
    return parts.length === 3 ? parts[0] + "." + parts[1] + "." + parts[2] : String(value);
  }

  function monthAge(dateStr) {
    if (!state.profile || !state.profile.birth_date || !dateStr) return "";
    var birth = new Date(state.profile.birth_date + "T00:00:00");
    var day = new Date(String(dateStr).slice(0, 10) + "T00:00:00");
    if (isNaN(birth.getTime()) || isNaN(day.getTime()) || day < birth) return "";
    var months = (day.getFullYear() - birth.getFullYear()) * 12 + day.getMonth() - birth.getMonth();
    if (day.getDate() < birth.getDate()) months -= 1;
    if (months < 0) return "";
    return "第 " + months + " 个月";
  }

  function showLogin(message) {
    $("appShell").classList.add("hidden");
    $("loginView").classList.remove("hidden");
    if (message) notice($("loginNotice"), message, "error");
    motionLogin();
  }

  function showApp() {
    $("loginView").classList.add("hidden");
    $("appShell").classList.remove("hidden");
    notice($("loginNotice"), "");
    var user = state.session && state.session.user;
    $("whoami").textContent = (user && (user.name || user.email || user.phone)) || "已登录";
    $("accountLabel").textContent = user
      ? "当前账号：" + (user.name || user.email || user.phone || "已登录用户")
      : "当前账号：已登录用户";
    motionAppEntrance();
  }

  async function restoreAuth() {
    var url = new URL(location.href);
    if (url.searchParams.has("code") || url.searchParams.has("error")) {
      var provider = url.searchParams.get("provider");
      var handler = null;
      if (provider === "wechat") {
        handler = cloud.auth.handleWechatWebCallback;
      } else if (provider === "workbuddy") {
        handler = cloud.auth.handleWorkBuddyCallback;
      } else {
        showLogin("登录回调缺少有效的登录方式，请重新登录。");
        return;
      }
      if (typeof handler !== "function") {
        showLogin("当前组件不支持该登录方式，请稍后重试。");
        return;
      }
      var result = await handler.call(cloud.auth);
      if (result.error) {
        showLogin(result.error.message || "登录失败，请重试。");
        return;
      }
      if (!result.data) {
        showLogin("登录未完成，请重新登录。");
        return;
      }
      for (var key of ["code", "state", "provider"]) url.searchParams.delete(key);
      history.replaceState(null, "", url.pathname + url.search + url.hash);
    }

    var sessionResult = await cloud.auth.getSession();
    if (sessionResult.error || !sessionResult.data) {
      state.session = null;
      showLogin();
      return;
    }
    state.session = sessionResult.data;
    showApp();
    await loadAll();
  }

  async function loadAll() {
    try {
      var records = unwrap(
        await cloud.database.from("growth_records").select("*").order("happened_on", { ascending: false })
      );
      state.records = Array.isArray(records) ? records : [];
      var profile = unwrap(
        await cloud.database.from("baby_profiles").select("*").limit(1).maybeSingle()
      );
      state.profile = profile || null;
      $("babyName").value = state.profile && state.profile.baby_name ? state.profile.baby_name : "";
      $("birthDate").value = state.profile && state.profile.birth_date ? state.profile.birth_date : "";
      renderAll();
    } catch (error) {
      notice($("editorNotice"), "读取记录失败：" + (error && error.message ? error.message : "请稍后重试"), "error");
      if (error && (error.code === "42P01" || error.code === "42501")) {
        showLogin("数据库尚未就绪，请稍后重试。");
      }
    }
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function tagsFor(record) {
    var wrap = el("div", "tags");
    var tags = Array.isArray(record.tags) ? record.tags : [];
    tags.forEach(function (tag) { wrap.appendChild(el("span", "tag", tag)); });
    return wrap;
  }

  function thumbsFor(record) {
    var wrap = el("div", "thumbs");
    var paths = Array.isArray(record.media_paths) ? record.media_paths : [];
    paths.slice(0, 4).forEach(function (path) {
      var img = el("img");
      img.alt = record.title || "成长照片";
      img.loading = "lazy";
      var cached = state.signedUrls[path];
      if (cached) {
        img.src = cached;
      } else {
        cloud.storage.createSignedUrl(path, 600).then(function (result) {
          var data = result && result.data;
          var url = data && (data.signedUrl || data.url) ? (data.signedUrl || data.url) : (typeof data === "string" ? data : null);
          if (url) {
            state.signedUrls[path] = url;
            img.src = url;
          }
        }).catch(function () {});
      }
      wrap.appendChild(img);
    });
    return wrap;
  }

  function recordNode(record) {
    var node = el("article", "timeline-item");
    node.appendChild(el("div", "timeline-date", formatDate(record.happened_on)));
    node.appendChild(el("span", "dot " + (record.kind || "diary")));
    var body = el("div");
    body.appendChild(el("h3", "entry-title", record.title));
    if (record.content) body.appendChild(el("p", "entry-body", record.content));
    var age = monthAge(record.happened_on);
    if (age) body.appendChild(el("span", "tag", age));
    body.appendChild(tagsFor(record));
    var paths = Array.isArray(record.media_paths) ? record.media_paths : [];
    if (paths.length) body.appendChild(thumbsFor(record));
    node.appendChild(body);
    return node;
  }

  function renderInto(container, records, emptyText) {
    container.textContent = "";
    if (!records.length) {
      container.appendChild(el("div", "empty", emptyText));
      return;
    }
    var lastMonth = "";
    records.forEach(function (record) {
      var month = String(record.happened_on || "").slice(0, 7);
      if (month !== lastMonth) {
        container.appendChild(el("div", "timeline-month", month ? month.replace("-", " 年 ") + " 月" : "未注明日期"));
        lastMonth = month;
      }
      container.appendChild(recordNode(record));
    });
    animate(container.querySelectorAll(".timeline-month, .timeline-item"),
      { opacity: 0, x: -14, duration: 0.5, stagger: 0.045, ease: "power2.out", clearProps: "transform,opacity" });
  }

  function renderHome() {
    var records = state.records;
    var milestones = records.filter(function (r) { return r.kind === "milestone"; }).length;
    var photos = records.reduce(function (sum, r) {
      return sum + (Array.isArray(r.media_paths) ? r.media_paths.length : 0);
    }, 0);
    $("m-records").textContent = String(records.length);
    $("m-milestones").textContent = String(milestones);
    $("m-photos").textContent = String(photos);
    if (state.profile && state.profile.baby_name) {
      $("homeTitle").textContent = state.profile.baby_name + "，一步一步长大";
      $("homeLede").textContent = state.profile.birth_date
        ? "出生于 " + formatDate(state.profile.birth_date) + " · 每一个细小的第一次，都值得被好好保存。"
        : "每一个细小的第一次，都值得被好好保存。";
    }
    renderInto($("homeRecent"), records.slice(0, 5), "还没有记录。点右上角「记一笔」，写下第一条吧。");
  }

  function renderTimeline() {
    renderInto($("timeline"), state.records, "时间轴还是空的。记录一次翻身、一声妈妈，都是珍贵的开始。");
  }

  function renderDiary() {
    var diaries = state.records.filter(function (r) { return r.kind === "diary"; });
    renderInto($("diaryList"), diaries, "还没有日记。今天发生了什么值得记住的小事？");
  }

  function renderGallery() {
    var gallery = $("gallery");
    gallery.textContent = "";
    var items = [];
    state.records.forEach(function (record) {
      var paths = Array.isArray(record.media_paths) ? record.media_paths : [];
      paths.forEach(function (path) { items.push({ record: record, path: path }); });
    });
    if (!items.length) {
      var empty = el("div", "empty", "相册还是空的。添加一张照片，留下成长的模样。");
      empty.style.gridColumn = "1 / -1";
      gallery.appendChild(empty);
      return;
    }
    items.slice(0, 120).forEach(function (item) {
      var figure = el("figure");
      var img = el("img");
      img.loading = "lazy";
      img.alt = item.record.title || "成长照片";
      var cached = state.signedUrls[item.path];
      if (cached) {
        img.src = cached;
      } else {
        cloud.storage.createSignedUrl(item.path, 600).then(function (result) {
          var data = result && result.data;
          var url = data && (data.signedUrl || data.url) ? (data.signedUrl || data.url) : (typeof data === "string" ? data : null);
          if (url) {
            state.signedUrls[item.path] = url;
            img.src = url;
          }
        }).catch(function () {});
      }
      figure.appendChild(img);
      figure.appendChild(el("figcaption", "", formatDate(item.record.happened_on) + " · " + (item.record.title || "照片")));
      gallery.appendChild(figure);
    });
    animate(gallery.querySelectorAll("figure"),
      { opacity: 0, y: 16, scale: 0.94, duration: 0.55, stagger: 0.05, ease: "back.out(1.4)", clearProps: "transform,opacity" });
  }

  function renderAll() {
    renderHome();
    renderTimeline();
    renderDiary();
    renderGallery();
  }

  function switchView(view) {
    state.view = view;
    ["home", "timeline", "gallery", "diary", "settings"].forEach(function (name) {
      $("view-" + name).classList.toggle("hidden", name !== view);
    });
    Array.prototype.forEach.call($("nav").querySelectorAll("button"), function (button) {
      button.classList.toggle("active", button.getAttribute("data-view") === view);
    });
    animate($("view-" + view).children,
      { opacity: 0, y: 16, duration: 0.55, stagger: 0.06, ease: "power3.out", clearProps: "transform,opacity" });
    window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });
  }

  function openEditor(kind) {
    $("entryKind").value = kind || "diary";
    $("entryDate").value = new Date().toISOString().slice(0, 10);
    $("entryTitle").value = "";
    $("entryContent").value = "";
    $("entryTags").value = "";
    $("entryFiles").value = "";
    notice($("editorNotice"), "");
    $("editorBackdrop").classList.remove("hidden");
  }

  function closeEditor() {
    $("editorBackdrop").classList.add("hidden");
  }

  async function uploadPhotos(files, session) {
    var paths = [];
    for (var i = 0; i < files.length; i += 1) {
      var file = files[i];
      if (!file.type || file.type.indexOf("image/") !== 0) continue;
      if (file.size > 10 * 1024 * 1024) {
        throw new Error("「" + file.name + "」超过 10 MB，请压缩后再上传。");
      }
      var ext = (file.name.split(".").pop() || "jpg").replace(/[^a-zA-Z0-9]/g, "").slice(0, 8) || "jpg";
      var path = cloud.storage.userPath(session.user.id, "growth/" + newId() + "." + ext);
      var result = await cloud.storage.upload(path, file, { contentType: file.type, upsert: false });
      if (result && result.error) throw result.error;
      paths.push(path);
    }
    return paths;
  }

  async function submitEditor(event) {
    event.preventDefault();
    if (!state.session) { showLogin("请先登录。"); return; }
    var saveButton = $("editorSave");
    saveButton.disabled = true;
    notice($("editorNotice"), "正在保存…", "ok");
    try {
      var files = Array.prototype.slice.call($("entryFiles").files || []);
      var paths = await uploadPhotos(files, state.session);
      var kind = $("entryKind").value;
      if (kind === "photo" && !paths.length) {
        throw new Error("请选择至少一张照片。");
      }
      var tags = $("entryTags").value.split(/[,，]/).map(function (t) { return t.trim(); }).filter(Boolean);
      var payload = {
        kind: kind,
        title: $("entryTitle").value.trim(),
        content: $("entryContent").value.trim() || null,
        happened_on: $("entryDate").value,
        tags: tags,
        media_paths: paths,
        owner_name: (state.session.user && state.session.user.name) || null,
      };
      var result = await cloud.database.from("growth_records").insert(payload).select();
      if (result.error) throw result.error;
      if (!result.data || !result.data.length) throw new Error("保存失败，请检查登录状态后重试。");
      closeEditor();
      await loadAll();
      switchView(kind === "milestone" ? "timeline" : kind === "photo" ? "gallery" : "diary");
    } catch (error) {
      notice($("editorNotice"), "保存失败：" + (error && error.message ? error.message : "请稍后重试"), "error");
    } finally {
      saveButton.disabled = false;
    }
  }

  async function saveProfile() {
    var payload = {
      baby_name: $("babyName").value.trim() || null,
      birth_date: $("birthDate").value || null,
      updated_at: new Date().toISOString(),
    };
    try {
      if (state.profile && state.profile.id) {
        var updated = await cloud.database.from("baby_profiles").update(payload).eq("id", state.profile.id).select();
        if (updated.error) throw updated.error;
        if (!updated.data || !updated.data.length) throw new Error("没有权限修改这份资料。");
        state.profile = updated.data[0];
      } else {
        var inserted = await cloud.database.from("baby_profiles").insert(payload).select();
        if (inserted.error) throw inserted.error;
        state.profile = inserted.data && inserted.data[0];
      }
      notice($("profileNotice"), "资料已保存。", "ok");
      renderHome();
    } catch (error) {
      notice($("profileNotice"), "保存失败：" + (error && error.message ? error.message : "请稍后重试"), "error");
    }
  }

  function exportData() {
    var data = {
      exportedAt: new Date().toISOString(),
      profile: state.profile,
      records: state.records,
    };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    var link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "footprints-backup-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
  }

  async function signOut() {
    var result = await cloud.auth.signOut();
    if (result && result.error) {
      notice($("loginNotice"), result.error.message || "退出失败，请重试。", "error");
      return;
    }
    state.session = null;
    state.records = [];
    state.profile = null;
    state.signedUrls = {};
    showLogin();
  }

  async function sendCode() {
    var phone = $("phone").value.trim();
    if (!/^1\d{10}$/.test(phone)) {
      notice($("phoneError"), "请输入正确的 11 位手机号", "error");
      return;
    }
    notice($("phoneError"), "");
    var button = $("sendCodeBtn");
    button.disabled = true;
    try {
      var sent = await cloud.auth.sendOtp({ phone: phone });
      if (sent.error) throw sent.error;
      state.pendingOtp = {
        phone: phone,
        verificationId: sent.data.verificationId,
        isExistingUser: sent.data.isExistingUser,
      };
      notice($("loginNotice"), "验证码已发送，请查收短信。", "ok");
      var seconds = 60;
      button.textContent = seconds + " 秒后重发";
      var timer = setInterval(function () {
        seconds -= 1;
        if (seconds <= 0) {
          clearInterval(timer);
          button.disabled = false;
          button.textContent = "重新获取";
        } else {
          button.textContent = seconds + " 秒后重发";
        }
      }, 1000);
    } catch (error) {
      button.disabled = false;
      notice($("loginNotice"), "验证码发送失败：" + (error && error.message ? error.message : "请稍后重试"), "error");
    }
  }

  async function submitPhone(event) {
    event.preventDefault();
    var phone = $("phone").value.trim();
    var code = $("code").value.trim();
    var pending = state.pendingOtp;
    if (!pending || pending.phone !== phone) {
      notice($("loginNotice"), "请先获取当前手机号的验证码。", "error");
      return;
    }
    if (!code) {
      notice($("loginNotice"), "请输入验证码。", "error");
      return;
    }
    notice($("loginNotice"), "正在登录…", "ok");
    var result = await cloud.auth.verifyOtp({
      phone: pending.phone,
      verificationId: pending.verificationId,
      isExistingUser: pending.isExistingUser,
      token: code,
    });
    if (result.error) {
      notice($("loginNotice"), result.error.message || "验证码不正确，请重试。", "error");
      return;
    }
    state.pendingOtp = null;
    var session = await cloud.auth.getSession();
    if (session.error || !session.data) {
      notice($("loginNotice"), "登录未完成，请重试。", "error");
      return;
    }
    state.session = session.data;
    showApp();
    await loadAll();
  }

  async function workbuddyLogin() {
    var back = new URL(location.href);
    back.pathname = "/";
    for (var key of ["code", "state", "provider"]) back.searchParams.delete(key);
    var result = await cloud.auth.signInWithOAuth({
      provider: "workbuddy",
      redirectTo: back.toString(),
    });
    if (result.error) {
      notice($("loginNotice"), result.error.message || "WorkBuddy 登录暂不可用。", "error");
      return;
    }
    location.assign(result.data.url);
  }

  async function wechatLogin() {
    notice($("loginNotice"), "正在跳转微信授权，请在打开的页面扫码或确认…", "ok");
    try {
      var result = await cloud.auth.signInWithOAuth({
        provider: "wechat",
        redirectTo: location.origin,
      });
      if (result.error) {
        notice($("loginNotice"), "微信登录未开启或域名未就绪：" + (result.error.message || "请稍后重试"), "error");
        return;
      }
      location.assign(result.data.url);
    } catch (error) {
      notice($("loginNotice"), "微信登录失败：" + (error && error.message ? error.message : "请稍后重试"), "error");
    }
  }

  $("nav").addEventListener("click", function (event) {
    var button = event.target.closest("button[data-view]");
    if (button) switchView(button.getAttribute("data-view"));
  });

  document.addEventListener("click", function (event) {
    var opener = event.target.closest("[data-open-editor]");
    if (opener) openEditor(opener.getAttribute("data-open-editor"));
  });

  $("editorCancel").addEventListener("click", closeEditor);
  $("editorForm").addEventListener("submit", submitEditor);
  $("galleryAdd").addEventListener("click", function () { openEditor("photo"); });
  $("diaryAdd").addEventListener("click", function () { openEditor("diary"); });
  $("saveProfile").addEventListener("click", saveProfile);
  $("exportData").addEventListener("click", exportData);
  $("signOut").addEventListener("click", signOut);
  $("signOutTop").addEventListener("click", signOut);
  $("sendCodeBtn").addEventListener("click", sendCode);
  $("phoneForm").addEventListener("submit", submitPhone);
  $("wechatLoginBtn").addEventListener("click", wechatLogin);
  $("workbuddyLoginBtn").addEventListener("click", workbuddyLogin);
  $("phone").addEventListener("input", function () { notice($("phoneError"), ""); });

  restoreAuth().catch(function (error) {
    showLogin("加载失败：" + (error && error.message ? error.message : "请稍后重试"));
  });
})();
