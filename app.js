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

  var SESSION_KEY = "footprints.session.v1";
  var MAX_PHOTO_EDGE = 1600;
  var MAX_PHOTO_BASE64 = 3000000;
  var MAX_FILES_PER_RECORD = 30;

  var ERROR_TEXT = {
    invalid_kind: "记录类型不正确，请刷新页面后重试。",
    invalid_title: "标题不能为空，且不超过 120 个字。",
    content_too_long: "内容过长，请精简到 5000 字以内。",
    invalid_date: "日期无效，请重新选择。",
    photo_required: "请选择至少一张照片。",
    invalid_media_id: "照片标识无效，请重新选择照片。",
    invalid_media_type: "仅支持 JPG、PNG、WebP 或 GIF 图片。",
    media_too_large: "照片过大，请换一张或压缩后重试。",
    invalid_media_data: "照片数据损坏，请重新选择。",
    invalid_baby_name: "宝宝小名不能超过 40 个字。",
    weak_password: "新密码至少需要 8 位。",
    wrong_old_password: "当前密码不正确。",
    same_password: "新密码不能与当前密码相同。",
    invalid_input: "请完整填写密码信息。",
    not_found: "照片不存在或已被删除。",
  };

  var state = {
    session: null,
    records: [],
    profile: null,
    mediaUrls: {},
    mediaPending: {},
    view: "home",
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

  function notice(el, message, kind) {
    if (!el) return;
    el.textContent = message || "";
    el.className = "notice" + (kind ? " " + kind : "") + (message ? "" : " hidden");
  }

  function newId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }

  function todayLocal() {
    var now = new Date();
    var month = String(now.getMonth() + 1).padStart(2, "0");
    var day = String(now.getDate()).padStart(2, "0");
    return now.getFullYear() + "-" + month + "-" + day;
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

  function isUnauthorized(error) {
    var message = error && error.message ? String(error.message).toLowerCase() : "";
    return message.indexOf("unauthorized") !== -1;
  }

  function friendlyError(error, fallback) {
    var raw = error && error.message ? String(error.message).trim() : "";
    for (var key in ERROR_TEXT) {
      if (raw.indexOf(key) !== -1) return ERROR_TEXT[key];
    }
    if (raw && /[\u4e00-\u9fa5]/.test(raw) && !/DATABASE_|requestId|TypeError|Failed to fetch/i.test(raw)) return raw;
    return fallback || "操作失败，请稍后重试。";
  }

  async function callRpc(name, params) {
    var result = await cloud.database.rpc(name, params);
    if (result && result.error) throw result.error;
    return result ? result.data : null;
  }

  function readStoredSession() {
    try {
      var raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.token !== "string" || !/^[a-f0-9]{64}$/.test(parsed.token)) return null;
      return parsed;
    } catch (error) {
      return null;
    }
  }

  function writeStoredSession(session) {
    try {
      if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      else localStorage.removeItem(SESSION_KEY);
    } catch (error) {
      /* 浏览器禁用本地存储时，登录状态只在当前页面有效 */
    }
  }

  function userLabel() {
    var user = state.session && state.session.user;
    if (!user) return "已登录";
    return user.displayName || user.username || "已登录";
  }

  function clearMediaCache() {
    Object.keys(state.mediaUrls).forEach(function (id) {
      try { URL.revokeObjectURL(state.mediaUrls[id]); } catch (error) { /* 忽略 */ }
    });
    state.mediaUrls = {};
    state.mediaPending = {};
  }

  function resetSession() {
    state.session = null;
    state.records = [];
    state.profile = null;
    clearMediaCache();
    writeStoredSession(null);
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
    notice($("appNotice"), "");
    $("whoami").textContent = userLabel();
    $("accountLabel").textContent = "当前账号：" + userLabel();
    motionAppEntrance();
  }

  function handleUnauthorized(error) {
    if (!isUnauthorized(error)) return false;
    resetSession();
    showLogin("登录已过期，请重新登录。");
    return true;
  }

  async function restoreAuth() {
    var stored = readStoredSession();
    if (!stored) {
      showLogin();
      return;
    }
    try {
      var data = await callRpc("app_session", { p_token: stored.token });
      if (!data || !data.ok) {
        resetSession();
        showLogin("登录已过期，请重新登录。");
        return;
      }
      state.session = { token: stored.token, user: data.user };
      writeStoredSession(state.session);
      showApp();
      await loadAll();
    } catch (error) {
      state.session = null;
      showLogin("暂时无法连接服务，请检查网络后刷新重试。");
    }
  }

  async function loadAll() {
    if (!state.session) return;
    var token = state.session.token;
    try {
      var records = await callRpc("app_list_records", { p_token: token });
      state.records = Array.isArray(records) ? records : [];
      var profiles = await callRpc("app_get_profile", { p_token: token });
      state.profile = Array.isArray(profiles) && profiles.length ? profiles[0] : null;
      $("babyName").value = state.profile && state.profile.baby_name ? state.profile.baby_name : "";
      $("birthDate").value = state.profile && state.profile.birth_date ? state.profile.birth_date : "";
      notice($("appNotice"), "");
      renderAll();
    } catch (error) {
      if (handleUnauthorized(error)) return;
      notice($("appNotice"), "读取记录失败：" + friendlyError(error, "请稍后重试。"), "error");
    }
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function base64ToBlobUrl(base64, mime) {
    var binary = window.atob(base64);
    var length = binary.length;
    var bytes = new Uint8Array(length);
    for (var i = 0; i < length; i += 1) bytes[i] = binary.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: mime || "application/octet-stream" }));
  }

  function mediaUrlFor(id) {
    if (!id) return Promise.resolve(null);
    if (state.mediaUrls[id]) return Promise.resolve(state.mediaUrls[id]);
    if (state.mediaPending[id]) return state.mediaPending[id];
    if (!state.session) return Promise.resolve(null);
    var token = state.session.token;
    var pending = callRpc("app_get_media", { p_token: token, p_id: id }).then(function (data) {
      delete state.mediaPending[id];
      if (!data || !data.ok || !data.data) return null;
      var url = base64ToBlobUrl(data.data, data.mime);
      state.mediaUrls[id] = url;
      return url;
    }).catch(function (error) {
      delete state.mediaPending[id];
      handleUnauthorized(error);
      return null;
    });
    state.mediaPending[id] = pending;
    return pending;
  }

  function tagsFor(record) {
    var wrap = el("div", "tags");
    var tags = Array.isArray(record.tags) ? record.tags : [];
    tags.forEach(function (tag) { wrap.appendChild(el("span", "tag", tag)); });
    return wrap;
  }

  function thumbsFor(record) {
    var wrap = el("div", "thumbs");
    var ids = Array.isArray(record.media_paths) ? record.media_paths : [];
    ids.slice(0, 4).forEach(function (id) {
      var img = el("img");
      img.alt = record.title || "成长照片";
      img.loading = "lazy";
      img.dataset.mediaId = id;
      mediaUrlFor(id).then(function (url) { if (url) img.src = url; });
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
    var ids = Array.isArray(record.media_paths) ? record.media_paths : [];
    if (ids.length) body.appendChild(thumbsFor(record));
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
    var babyName = state.profile && state.profile.baby_name ? state.profile.baby_name : "";
    if (babyName) {
      $("homeTitle").textContent = babyName + "，一步一步长大";
      $("homeLede").textContent = state.profile.birth_date
        ? "出生于 " + formatDate(state.profile.birth_date) + " · 每一个细小的第一次，都值得被好好保存。"
        : "每一个细小的第一次，都值得被好好保存。";
    } else {
      $("homeTitle").textContent = "一步一步，记下你的成长";
      $("homeLede").textContent = "那些细小的第一次，值得被好好保存。";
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
      var ids = Array.isArray(record.media_paths) ? record.media_paths : [];
      ids.forEach(function (id) { items.push({ record: record, id: id }); });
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
      img.dataset.mediaId = item.id;
      mediaUrlFor(item.id).then(function (url) { if (url) img.src = url; });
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
    $("entryDate").value = todayLocal();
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

  function readAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || "")); };
      reader.onerror = function () { reject(new Error("读取图片失败，请重试。")); };
      reader.readAsDataURL(file);
    });
  }

  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("「" + file.name + "」不是可识别的图片。"));
      };
      img.src = url;
    });
  }

  async function preparePhoto(file) {
    if (!file || !file.type || file.type.indexOf("image/") !== 0) {
      throw new Error("「" + (file && file.name ? file.name : "文件") + "」不是图片文件。");
    }
    if (file.size > 25 * 1024 * 1024) {
      throw new Error("「" + file.name + "」超过 25 MB，请压缩后再上传。");
    }
    if (file.type === "image/gif") {
      if (file.size > 2200000) throw new Error("「" + file.name + "」GIF 超过 2 MB，请压缩后再上传。");
      var gifUrl = await readAsDataUrl(file);
      return { mime: "image/gif", base64: gifUrl.slice(gifUrl.indexOf(",") + 1) };
    }
    var img = await loadImage(file);
    var width = img.naturalWidth || img.width;
    var height = img.naturalHeight || img.height;
    if (!width || !height) throw new Error("「" + file.name + "」无法解析。");
    var scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(width, height));
    var quality = 0.86;
    for (var attempt = 0; attempt < 7; attempt += 1) {
      var w = Math.max(1, Math.round(width * scale));
      var h = Math.max(1, Math.round(height * scale));
      var canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      var dataUrl = canvas.toDataURL("image/jpeg", quality);
      var base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
      if (base64.length <= MAX_PHOTO_BASE64) return { mime: "image/jpeg", base64: base64 };
      if (quality > 0.64) quality -= 0.08;
      else { scale *= 0.8; quality = 0.78; }
    }
    throw new Error("「" + file.name + "」压缩后仍然过大，请换一张照片。");
  }

  async function uploadPhotos(files, session) {
    var ids = [];
    for (var i = 0; i < files.length; i += 1) {
      var prepared = await preparePhoto(files[i]);
      var id = newId();
      var saved = await callRpc("app_upload_media", {
        p_token: session.token,
        p_id: id,
        p_mime: prepared.mime,
        p_data: prepared.base64,
      });
      if (!saved || !saved.ok) throw new Error("照片上传失败，请重试。");
      ids.push(id);
    }
    return ids;
  }

  async function submitEditor(event) {
    event.preventDefault();
    if (!state.session) { showLogin("请先登录。"); return; }
    var files = Array.prototype.slice.call($("entryFiles").files || []);
    if (files.length > MAX_FILES_PER_RECORD) {
      notice($("editorNotice"), "一次最多保存 " + MAX_FILES_PER_RECORD + " 张照片，请分批添加。", "error");
      return;
    }
    var saveButton = $("editorSave");
    saveButton.disabled = true;
    notice($("editorNotice"), files.length ? "正在压缩并上传照片…" : "正在保存…", "ok");
    try {
      var ids = await uploadPhotos(files, state.session);
      var kind = $("entryKind").value;
      if (kind === "photo" && !ids.length) throw new Error(ERROR_TEXT.photo_required);
      var tags = $("entryTags").value.split(/[,，]/).map(function (t) { return t.trim(); }).filter(Boolean);
      var saved = await callRpc("app_create_record", {
        p_token: state.session.token,
        p_kind: kind,
        p_title: $("entryTitle").value.trim(),
        p_content: $("entryContent").value.trim(),
        p_happened_on: $("entryDate").value,
        p_tags: tags,
        p_media_paths: ids,
      });
      var created = Array.isArray(saved) ? saved[0] : saved;
      if (!created || !created.id) throw new Error("保存失败，请检查登录状态后重试。");
      closeEditor();
      await loadAll();
      switchView(kind === "milestone" ? "timeline" : kind === "photo" ? "gallery" : "diary");
    } catch (error) {
      if (handleUnauthorized(error)) return;
      notice($("editorNotice"), friendlyError(error, "保存失败，请稍后重试。"), "error");
    } finally {
      saveButton.disabled = false;
    }
  }

  async function saveProfile() {
    if (!state.session) return;
    var button = $("saveProfile");
    button.disabled = true;
    notice($("profileNotice"), "正在保存…", "ok");
    try {
      var saved = await callRpc("app_save_profile", {
        p_token: state.session.token,
        p_baby_name: $("babyName").value.trim(),
        p_birth_date: $("birthDate").value || null,
      });
      state.profile = Array.isArray(saved) && saved.length ? saved[0] : state.profile;
      notice($("profileNotice"), "资料已保存。", "ok");
      renderHome();
    } catch (error) {
      if (handleUnauthorized(error)) return;
      notice($("profileNotice"), "保存失败：" + friendlyError(error, "请稍后重试。"), "error");
    } finally {
      button.disabled = false;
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
    link.download = "footprints-backup-" + todayLocal() + ".json";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
  }

  async function signOut() {
    var token = state.session && state.session.token;
    resetSession();
    $("username").value = "";
    $("password").value = "";
    notice($("passwordNotice"), "");
    showLogin();
    if (token) {
      try { await callRpc("app_logout", { p_token: token }); } catch (error) { /* 本地已退出 */ }
    }
  }

  async function submitLogin(event) {
    event.preventDefault();
    var username = $("username").value.trim();
    var password = $("password").value;
    if (!username) {
      notice($("loginNotice"), "请输入账号。", "error");
      $("username").focus();
      return;
    }
    if (!password) {
      notice($("loginNotice"), "请输入密码。", "error");
      $("password").focus();
      return;
    }
    var button = $("loginBtn");
    button.disabled = true;
    notice($("loginNotice"), "正在登录…", "ok");
    try {
      var data = await callRpc("app_login", { p_username: username, p_password: password });
      if (!data || !data.ok) {
        if (data && data.reason === "locked") {
          var minutes = Math.max(1, Math.ceil((data.retry_after || 900) / 60));
          notice($("loginNotice"), "尝试次数过多，账号已暂时锁定，请 " + minutes + " 分钟后再试。", "error");
        } else {
          notice($("loginNotice"), "账号或密码不正确，请重试。", "error");
        }
        return;
      }
      state.session = { token: data.token, user: data.user };
      writeStoredSession(state.session);
      $("password").value = "";
      notice($("loginNotice"), "");
      showApp();
      await loadAll();
    } catch (error) {
      notice($("loginNotice"), "登录失败，请检查网络后重试。", "error");
    } finally {
      button.disabled = false;
    }
  }

  async function changePassword() {
    if (!state.session) return;
    var oldPassword = $("oldPassword").value;
    var newPassword = $("newPassword").value;
    var confirmPassword = $("confirmPassword").value;
    if (!oldPassword) {
      notice($("passwordNotice"), "请输入当前密码。", "error");
      $("oldPassword").focus();
      return;
    }
    if (newPassword.length < 8) {
      notice($("passwordNotice"), "新密码至少需要 8 位。", "error");
      $("newPassword").focus();
      return;
    }
    if (newPassword !== confirmPassword) {
      notice($("passwordNotice"), "两次输入的新密码不一致。", "error");
      $("confirmPassword").focus();
      return;
    }
    if (newPassword === oldPassword) {
      notice($("passwordNotice"), "新密码不能与当前密码相同。", "error");
      $("newPassword").focus();
      return;
    }
    var button = $("changePasswordBtn");
    button.disabled = true;
    notice($("passwordNotice"), "正在更新密码…", "ok");
    try {
      var result = await callRpc("app_change_password", {
        p_token: state.session.token,
        p_old_password: oldPassword,
        p_new_password: newPassword,
      });
      if (!result || !result.ok) {
        var reasonText = {
          wrong_old_password: "当前密码不正确。",
          weak_password: "新密码至少需要 8 位，且不超过 128 位。",
          same_password: "新密码不能与当前密码相同。",
          invalid_input: "请完整填写密码信息。",
        };
        notice($("passwordNotice"), (result && reasonText[result.reason]) || "密码更新失败，请重试。", "error");
        return;
      }
      $("oldPassword").value = "";
      $("newPassword").value = "";
      $("confirmPassword").value = "";
      notice($("passwordNotice"), "密码已更新，其他设备上的登录已失效。", "ok");
    } catch (error) {
      if (handleUnauthorized(error)) return;
      notice($("passwordNotice"), "密码更新失败，请稍后重试。", "error");
    } finally {
      button.disabled = false;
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
  $("loginForm").addEventListener("submit", submitLogin);
  $("changePasswordBtn").addEventListener("click", changePassword);
  $("username").addEventListener("input", function () { notice($("loginNotice"), ""); });
  $("password").addEventListener("input", function () { notice($("loginNotice"), ""); });

  restoreAuth().catch(function () {
    showLogin("加载失败，请检查网络后刷新重试。");
  });
})();
