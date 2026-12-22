(function () {
  "use strict";

  var L = window.FootprintsLib;
  var M = window.FootprintsMotion;

  var VIEW_NAMES = ["home", "timeline", "gallery", "diary", "settings"];

  function $(id) { return document.getElementById(id); }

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
    records: [],
    profile: null,
    view: "home"
  };

  function notice(el, message, kind) {
    if (!el) return;
    el.textContent = message || "";
    el.className = "notice" + (kind ? " " + kind : "") + (message ? "" : " hidden");
  }

  function userLabel() {
    var user = state.session && state.session.user;
    if (!user) return "已登录";
    return user.displayName || user.username || "已登录";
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

  function showLogin(message) {
    var shell = $("appShell");
    var loginView = $("loginView");
    if (shell) shell.classList.add("hidden");
    if (loginView) loginView.classList.remove("hidden");
    if (message) notice($("loginNotice"), message, "error");
    else notice($("loginNotice"), "");
  }

  function showApp() {
    var loginView = $("loginView");
    var shell = $("appShell");
    if (loginView) loginView.classList.add("hidden");
    if (shell) shell.classList.remove("hidden");
    notice($("loginNotice"), "");
    notice($("appNotice"), "");
    var whoami = $("whoami");
    if (whoami) whoami.textContent = userLabel();
    var accountLabel = $("accountLabel");
    if (accountLabel) accountLabel.textContent = "当前账号：" + userLabel();
    switchView("home");
  }

  function switchView(view) {
    if (VIEW_NAMES.indexOf(view) === -1) view = "home";
    state.view = view;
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
    var root = $("view-" + view);
    if (root && M && typeof M.viewEnter === "function") M.viewEnter(root);
    if (typeof window.scrollTo === "function") window.scrollTo({ top: 0 });
  }

  function resetSession() {
    state.session = null;
    state.records = [];
    state.profile = null;
    /* 演示模式不触碰这台设备上真实保存的会话 */
    if (!api.isDemo) api.clearSession();
  }

  /* 本任务为空实现；Task 7 接入数据加载与渲染 */
  async function loadAll() {}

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
    resetSession();
    if (M && typeof M.killAll === "function") M.killAll();
    var username = $("username");
    var password = $("password");
    if (username) username.value = "";
    if (password) password.value = "";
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

  function bindEvents() {
    var form = $("loginForm");
    if (form) form.addEventListener("submit", submitLogin);

    var username = $("username");
    if (username) username.addEventListener("input", function () { notice($("loginNotice"), ""); });

    var password = $("password");
    if (password) password.addEventListener("input", function () { notice($("loginNotice"), ""); });

    document.addEventListener("click", function (event) {
      var target = event.target && event.target.closest ? event.target : null;
      if (!target) return;

      var signOutTrigger = target.closest('[data-action="sign-out"]');
      if (signOutTrigger) {
        event.preventDefault();
        signOut();
        return;
      }

      var viewTrigger = target.closest("[data-view]");
      if (viewTrigger) {
        event.preventDefault();
        switchView(viewTrigger.getAttribute("data-view"));
      }
    });
  }

  function boot() {
    if (!api.available && !api.isDemo) {
      renderFatal("云端组件未能加载，请检查网络后刷新页面。");
      return;
    }
    bindEvents();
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
