(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FootprintsApi = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  var SESSION_KEY = "footprints.session.v1";
  var TOKEN_RE = /^[a-f0-9]{64}$/;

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
    weak_password: "新密码至少需要 6 位。",
    wrong_old_password: "当前密码不正确。",
    same_password: "新密码不能与当前密码相同。",
    invalid_input: "请完整填写密码信息。",
    not_found: "照片不存在或已被删除。"
  };

  function isUnauthorized(error) {
    var message = error && error.message ? String(error.message).toLowerCase() : "";
    return message.indexOf("unauthorized") !== -1;
  }

  function friendlyError(error, fallback) {
    var raw = error && error.message ? String(error.message).trim() : "";
    for (var key in ERROR_TEXT) {
      if (Object.prototype.hasOwnProperty.call(ERROR_TEXT, key) && raw.indexOf(key) !== -1) return ERROR_TEXT[key];
    }
    if (raw && /[\u4e00-\u9fa5]/.test(raw) && !/DATABASE_|requestId|TypeError|Failed to fetch/i.test(raw)) return raw;
    return fallback || "操作失败，请稍后重试。";
  }

  function parseSession(raw) {
    try {
      var parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (!parsed || typeof parsed !== "object") return null;
      if (typeof parsed.token !== "string" || !TOKEN_RE.test(parsed.token)) return null;
      return parsed;
    } catch (error) {
      return null;
    }
  }

  function create(options) {
    var opts = options || {};
    var config = opts.config;
    var cloud = opts.cloud;
    var storage = opts.storage || null;
    var search = opts.search == null ? "" : String(opts.search);
    var demo = opts.demo;

    var params = new URLSearchParams(search);
    var isDemo = params.get("demo") === "1" && Boolean(demo && typeof demo.create === "function");
    var available = false;
    var client = null;
    var transport = null;

    if (isDemo) {
      transport = demo.create({ search: search });
    } else {
      available = Boolean(config && config.endpoint && config.publishableKey && cloud && cloud.createWorkBuddyCloud);
      if (available) {
        client = cloud.createWorkBuddyCloud({
          endpoint: config.endpoint,
          oauthRelayBaseUrl: config.oauthRelayBaseUrl,
          publishableKey: config.publishableKey
        });
      }
    }

    async function callRpc(name, rpcParams) {
      if (!client) throw new Error("云端组件未能加载，请检查网络后刷新页面。");
      var result = await client.database.rpc(name, rpcParams);
      if (result && result.error) throw result.error;
      return result ? result.data : null;
    }

    function readSession() {
      if (!storage) return null;
      try {
        return parseSession(storage.getItem(SESSION_KEY));
      } catch (error) {
        return null;
      }
    }

    function writeSession(session) {
      if (!storage) return;
      try {
        if (session) storage.setItem(SESSION_KEY, JSON.stringify(session));
        else storage.removeItem(SESSION_KEY);
      } catch (error) {
        /* 浏览器禁用本地存储时，登录状态只在当前页面有效 */
      }
    }

    function clearSession() {
      if (!storage) return;
      try {
        storage.removeItem(SESSION_KEY);
      } catch (error) {
        /* 忽略 */
      }
    }

    async function login(username, password) {
      if (isDemo) return transport.login(username, password);
      return callRpc("app_login", { p_username: username, p_password: password });
    }

    async function register(username, password) {
      if (isDemo) return transport.register(username, password);
      return callRpc("app_register", { p_username: username, p_password: password });
    }

    async function validateSession(token) {
      if (isDemo) return transport.validateSession(token);
      return callRpc("app_session", { p_token: token });
    }

    async function listRecords(token) {
      if (isDemo) return transport.listRecords(token);
      return callRpc("app_list_records", { p_token: token });
    }

    async function getProfile(token) {
      if (isDemo) return transport.getProfile(token);
      return callRpc("app_get_profile", { p_token: token });
    }

    async function saveProfile(token, babyName, birthDate) {
      var birth = birthDate || null;
      if (isDemo) return transport.saveProfile(token, babyName, birth);
      return callRpc("app_save_profile", { p_token: token, p_baby_name: babyName, p_birth_date: birth });
    }

    async function createRecord(token, record) {
      var data = record || {};
      var tags = Array.isArray(data.tags) ? data.tags.slice() : [];
      if (isDemo) {
        return transport.createRecord(token, {
          kind: data.kind,
          title: data.title,
          content: data.content,
          happenedOn: data.happenedOn,
          tags: tags,
          mediaPaths: data.mediaPaths
        });
      }
      return callRpc("app_create_record", {
        p_token: token,
        p_kind: data.kind,
        p_title: data.title,
        p_content: data.content,
        p_happened_on: data.happenedOn,
        p_tags: tags,
        p_media_paths: data.mediaPaths
      });
    }

    async function updateRecord(token, id, record) {
      var data = record || {};
      var tags = Array.isArray(data.tags) ? data.tags.slice() : [];
      if (isDemo) {
        return transport.updateRecord(token, id, {
          title: data.title,
          content: data.content,
          happenedOn: data.happenedOn,
          tags: tags,
          mediaPaths: data.mediaPaths
        });
      }
      return callRpc("app_update_record", {
        p_token: token,
        p_id: id,
        p_title: data.title,
        p_content: data.content,
        p_happened_on: data.happenedOn,
        p_tags: tags,
        p_media_paths: data.mediaPaths
      });
    }

    async function deleteRecord(token, id) {
      if (isDemo) return transport.deleteRecord(token, id);
      return callRpc("app_delete_record", { p_token: token, p_id: id });
    }

    async function uploadMedia(token, media) {
      var data = media || {};
      if (isDemo) {
        return transport.uploadMedia(token, { id: data.id, mime: data.mime, base64: data.base64 });
      }
      return callRpc("app_upload_media", {
        p_token: token,
        p_id: data.id,
        p_mime: data.mime,
        p_data: data.base64
      });
    }

    async function getMedia(token, id) {
      if (isDemo) return transport.getMedia(token, id);
      return callRpc("app_get_media", { p_token: token, p_id: id });
    }

    async function deleteMedia(token, id) {
      if (isDemo) return transport.deleteMedia(token, id);
      return callRpc("app_delete_media", { p_token: token, p_id: id });
    }

    async function changePassword(token, oldPassword, newPassword) {
      if (isDemo) return transport.changePassword(token, oldPassword, newPassword);
      return callRpc("app_change_password", {
        p_token: token,
        p_old_password: oldPassword,
        p_new_password: newPassword
      });
    }

    async function logout(token) {
      if (isDemo) return transport.logout(token);
      return callRpc("app_logout", { p_token: token });
    }

    async function* streamChat(messages, options) {
      var opts = options || {};
      if (isDemo) {
        if (!transport || typeof transport.streamChat !== "function") {
          throw new Error("AI 功能未能加载，请刷新页面重试。");
        }
        yield* transport.streamChat(messages, opts);
        return;
      }
      if (!client || !client.llm || !client.llm.chat || !client.llm.chat.completions || typeof client.llm.chat.completions.create !== "function") {
        throw new Error("云端组件未能加载，请检查网络后刷新页面。");
      }
      var stream = client.llm.chat.completions.create({
        model: opts.model,
        messages: messages,
        stream: true,
        signal: opts.signal
      });
      for await (var chunk of stream) yield chunk;
    }

    return {
      isDemo: isDemo,
      available: available,
      ERROR_TEXT: ERROR_TEXT,
      friendlyError: friendlyError,
      isUnauthorized: isUnauthorized,
      readSession: readSession,
      writeSession: writeSession,
      clearSession: clearSession,
      login: login,
      register: register,
      validateSession: validateSession,
      listRecords: listRecords,
      getProfile: getProfile,
      saveProfile: saveProfile,
      createRecord: createRecord,
      updateRecord: updateRecord,
      deleteRecord: deleteRecord,
      uploadMedia: uploadMedia,
      getMedia: getMedia,
      deleteMedia: deleteMedia,
      changePassword: changePassword,
      logout: logout,
      streamChat: streamChat
    };
  }

  return {
    create: create,
    friendlyError: friendlyError,
    isUnauthorized: isUnauthorized,
    parseSession: parseSession,
    ERROR_TEXT: ERROR_TEXT,
    SESSION_KEY: SESSION_KEY
  };
});
