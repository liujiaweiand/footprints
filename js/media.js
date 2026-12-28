/* ═══════════════════════════════════════════════════════════════
   media.js — 照片压缩、缩略图、上传、会话级缓存、懒加载与补传
   产出 window.FootprintsMedia / module.exports = { create }。
   浏览器专用 API（canvas / Image / FileReader / IntersectionObserver）
   只在 preparePhoto / mountLazy / 默认 makeThumb 被真正调用时才会触碰。
   ═══════════════════════════════════════════════════════════════ */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./lib.js"));
  else root.FootprintsMedia = factory(root.FootprintsLib);
})(typeof window !== "undefined" ? window : globalThis, function (lib) {
  "use strict";

  var MAX_PHOTO_EDGE = 1600;
  var MAX_PHOTO_BASE64 = 3000000;
  var MAX_FILE_BYTES = 25 * 1024 * 1024;
  var MAX_GIF_BYTES = 2200000;
  var PHOTO_QUALITY_START = 0.86;
  var PHOTO_QUALITY_MIN = 0.64;
  var PHOTO_QUALITY_STEP = 0.08;
  var PHOTO_SCALE_SHRINK = 0.8;
  var PHOTO_QUALITY_RESET = 0.78;
  var PHOTO_MAX_ATTEMPTS = 7;
  var THUMB_EDGE = 640;
  var THUMB_QUALITY = 0.8;
  var THUMB_QUALITY_LOW = 0.6;
  var THUMB_MAX_BASE64 = 300000;
  var LAZY_ROOT_MARGIN = "320px";
  var UPLOAD_CONCURRENCY = 4;

  function base64ToBlob(base64, mime) {
    var binary = atob(base64);
    var length = binary.length;
    var bytes = new Uint8Array(length);
    for (var i = 0; i < length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime || "application/octet-stream" });
  }

  /* 让异步任务总是在 Promise 微任务里启动，保证调用方先拿到 pending Promise */
  function runAsync(task) {
    return Promise.resolve().then(task);
  }

  function newId() {
    if (typeof crypto !== "undefined" && crypto && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    var bytes = new Uint8Array(16);
    if (typeof crypto !== "undefined" && crypto && typeof crypto.getRandomValues === "function") {
      crypto.getRandomValues(bytes);
    } else {
      for (var i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    var hex = "";
    for (var j = 0; j < 16; j += 1) hex += (bytes[j] + 256).toString(16).slice(1);
    return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
  }

  function readAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || "")); };
      reader.onerror = function () { reject(new Error("读取图片失败，请重试。")); };
      reader.readAsDataURL(file);
    });
  }

  function loadImageEl(blob, label) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () {
        try { URL.revokeObjectURL(url); } catch (error) { /* 忽略 */ }
        resolve(img);
      };
      img.onerror = function () {
        try { URL.revokeObjectURL(url); } catch (error) { /* 忽略 */ }
        reject(new Error("「" + (label || "图片") + "」不是可识别的图片。"));
      };
      img.src = url;
    });
  }

  /* 默认浏览器缩略图：最长边 640px JPEG q0.8（base64 > 300,000 时降到 q0.6）；GIF 画布取首帧 */
  async function defaultMakeThumb(blob) {
    var img = await loadImageEl(blob, "图片");
    var width = img.naturalWidth || img.width;
    var height = img.naturalHeight || img.height;
    if (!width || !height) throw new Error("图片无法解析。");
    var scale = Math.min(1, THUMB_EDGE / Math.max(width, height));
    var w = Math.max(1, Math.round(width * scale));
    var h = Math.max(1, Math.round(height * scale));
    var canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    var dataUrl = canvas.toDataURL("image/jpeg", THUMB_QUALITY);
    var base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
    if (base64.length > THUMB_MAX_BASE64) {
      dataUrl = canvas.toDataURL("image/jpeg", THUMB_QUALITY_LOW);
      base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
    }
    return { mime: "image/jpeg", base64: base64 };
  }

  function create(options) {
    var opts = options || {};
    var api = opts.api;
    var getToken = typeof opts.getToken === "function" ? opts.getToken : function () { return null; };
    var onUnauthorized = typeof opts.onUnauthorized === "function" ? opts.onUnauthorized : function () {};
    var urls = opts.urls || (typeof window !== "undefined" ? window.URL : null);
    var makeThumbFn = typeof opts.makeThumb === "function" ? opts.makeThumb : defaultMakeThumb;
    var preparePhotoFile = typeof opts.preparePhoto === "function" ? opts.preparePhoto : preparePhoto;

    var mediaUrls = {};
    var mediaPending = {};
    var backfillTried = {};
    var backfillQueue = [];
    var backfillRunning = false;
    var observers = [];
    var boundImages = new WeakSet();
    var generation = 0;

    function isUnauthorizedError(error) {
      try {
        return Boolean(api && typeof api.isUnauthorized === "function" && api.isUnauthorized(error));
      } catch (inner) {
        return false;
      }
    }

    function notifyUnauthorized(error, gen) {
      if (gen !== generation) return;
      try { onUnauthorized(error); } catch (inner) { /* 忽略回调自身异常 */ }
    }

    function createBlobUrl(base64, mime) {
      if (!urls || typeof urls.createObjectURL !== "function") return null;
      return urls.createObjectURL(base64ToBlob(base64, mime));
    }

    /* ── 拉取原图（缓存键 "f:"+id；mediaPending 中保存含原始字节的结果） ── */
    function fetchFull(id, token, gen) {
      var key = "f:" + id;
      if (mediaUrls[key]) return Promise.resolve({ url: mediaUrls[key], mime: null, base64: null });
      if (mediaPending[key]) return mediaPending[key];
      var pending = runAsync(async function () {
        try {
          var res = await api.getMedia(token, id);
          if (!res || !res.ok || !res.data) return null;
          if (gen !== generation) return null;
          var url = createBlobUrl(res.data, res.mime);
          if (!url) return null;
          mediaUrls[key] = url;
          return { url: url, mime: res.mime, base64: res.data };
        } catch (error) {
          if (isUnauthorizedError(error)) notifyUnauthorized(error, gen);
          return null;
        } finally {
          if (mediaPending[key] === pending) delete mediaPending[key];
        }
      });
      mediaPending[key] = pending;
      return pending;
    }

    /* ── 后台补传缩略图：串行队列（并发 1），同一 id 只尝试一次，失败静默 ── */
    function pumpBackfill() {
      if (backfillRunning) return;
      var job = backfillQueue.shift();
      if (!job) return;
      backfillRunning = true;
      runAsync(async function () {
        try {
          if (job.gen !== generation) return;
          var mime = job.mime;
          var base64 = job.base64;
          if (!base64) {
            var res = await api.getMedia(job.token, job.id);
            if (!res || !res.ok || !res.data) return;
            if (job.gen !== generation) return;
            mime = res.mime;
            base64 = res.data;
          }
          var thumb = await makeThumbFn(base64ToBlob(base64, mime), mime);
          if (!thumb || !thumb.base64) return;
          if (job.gen !== generation) return;
          var thumbMime = thumb.mime || "image/jpeg";
          var saved = await api.uploadMedia(job.token, {
            id: lib.thumbId(job.id),
            mime: thumbMime,
            base64: thumb.base64
          });
          if (!saved || !saved.ok) return;
          if (job.gen !== generation) return;
          var key = "t:" + job.id;
          if (!mediaUrls[key]) {
            var url = createBlobUrl(thumb.base64, thumbMime);
            if (url) mediaUrls[key] = url;
          }
        } catch (error) {
          if (isUnauthorizedError(error)) notifyUnauthorized(error, job.gen);
        } finally {
          backfillRunning = false;
          pumpBackfill();
        }
      });
    }

    function enqueueBackfill(id, token, mime, base64, gen) {
      if (backfillTried[id]) return;
      if (!lib.thumbId(id)) return;
      backfillTried[id] = true;
      backfillQueue.push({ id: id, token: token, mime: mime, base64: base64, gen: gen });
      pumpBackfill();
    }

    /* ── 缩略图优先，缺失回退原图并后台补传 ── */
    function loadThumb(id, token, gen) {
      var thumbKey = "t:" + id;
      if (mediaUrls[thumbKey]) return Promise.resolve(mediaUrls[thumbKey]);
      if (mediaPending[thumbKey]) return mediaPending[thumbKey];
      var pending = runAsync(async function () {
        try {
          var thumb = lib.thumbId(id);
          if (thumb) {
            var res = null;
            try {
              res = await api.getMedia(token, thumb);
            } catch (error) {
              if (isUnauthorizedError(error)) {
                notifyUnauthorized(error, gen);
                return null;
              }
              res = null;
            }
            if (res && res.ok && res.data) {
              if (gen !== generation) return null;
              try {
                var thumbUrl = createBlobUrl(res.data, res.mime);
                if (thumbUrl) {
                  mediaUrls[thumbKey] = thumbUrl;
                  return thumbUrl;
                }
              } catch (decodeError) {
                /* 缩略图数据不可用，继续回退原图 */
              }
            }
          }
          var full = await fetchFull(id, token, gen);
          if (!full || !full.url) return null;
          if (gen !== generation) return null;
          enqueueBackfill(id, token, full.mime, full.base64, gen);
          return full.url;
        } catch (error) {
          if (isUnauthorizedError(error)) notifyUnauthorized(error, gen);
          return null;
        } finally {
          if (mediaPending[thumbKey] === pending) delete mediaPending[thumbKey];
        }
      });
      mediaPending[thumbKey] = pending;
      return pending;
    }

    function mediaUrlFor(id, options) {
      if (!id) return Promise.resolve(null);
      var variant = options && options.variant === "full" ? "full" : "thumb";
      var token = getToken();
      if (!token) return Promise.resolve(null);
      var gen = generation;
      if (variant === "full") {
        return fetchFull(id, token, gen).then(function (full) {
          return full ? full.url : null;
        });
      }
      return loadThumb(id, token, gen);
    }

    function fullUrlFor(id) {
      return mediaUrlFor(id, { variant: "full" });
    }

    async function safeThumb(blob, mime) {
      try {
        var result = await makeThumbFn(blob, mime);
        if (!result || !result.base64) return null;
        return result;
      } catch (error) {
        return null;
      }
    }

    /* 压缩规则与旧实现一致：GIF ≤2MB 直传；其余最长边 1600px JPEG q0.86 递减 / 缩 0.8 倍，base64 ≤3,000,000 */
    async function preparePhoto(file) {
      if (!file || !file.type || file.type.indexOf("image/") !== 0) {
        throw new Error("「" + (file && file.name ? file.name : "文件") + "」不是图片文件。");
      }
      if (file.size > MAX_FILE_BYTES) {
        throw new Error("「" + file.name + "」超过 25 MB，请压缩后再上传。");
      }
      if (file.type === "image/gif") {
        if (file.size > MAX_GIF_BYTES) throw new Error("「" + file.name + "」GIF 超过 2 MB，请压缩后再上传。");
        var gifUrl = await readAsDataUrl(file);
        var gifBase64 = gifUrl.slice(gifUrl.indexOf(",") + 1);
        return { mime: "image/gif", base64: gifBase64, thumb: await safeThumb(file, "image/gif") };
      }
      var img = await loadImageEl(file, file.name);
      var width = img.naturalWidth || img.width;
      var height = img.naturalHeight || img.height;
      if (!width || !height) throw new Error("「" + file.name + "」无法解析。");
      var scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(width, height));
      var quality = PHOTO_QUALITY_START;
      for (var attempt = 0; attempt < PHOTO_MAX_ATTEMPTS; attempt += 1) {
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
        if (base64.length <= MAX_PHOTO_BASE64) {
          var thumb = await safeThumb(base64ToBlob(base64, "image/jpeg"), "image/jpeg");
          return { mime: "image/jpeg", base64: base64, thumb: thumb };
        }
        if (quality > PHOTO_QUALITY_MIN) quality -= PHOTO_QUALITY_STEP;
        else {
          scale *= PHOTO_SCALE_SHRINK;
          quality = PHOTO_QUALITY_RESET;
        }
      }
      throw new Error("「" + file.name + "」压缩后仍然过大，请换一张照片。");
    }

    async function uploadFiles(files, onProgress) {
      var list = files ? Array.prototype.slice.call(files) : [];
      if (!list.length) return [];
      var token = getToken();
      if (!token) throw new Error("请先登录。");
      var total = list.length;
      var gen = generation;
      var ids = [];
      for (var n = 0; n < total; n += 1) ids.push(newId());

      var free = UPLOAD_CONCURRENCY;
      var waiters = [];
      function acquireSlot() {
        if (free > 0) {
          free -= 1;
          return Promise.resolve();
        }
        return new Promise(function (resolve) { waiters.push(resolve); });
      }
      function releaseSlot() {
        var next = waiters.shift();
        if (next) next();
        else free += 1;
      }

      function cacheThumb(id, prepared) {
        if (gen !== generation) return;
        var thumb = prepared && prepared.thumb;
        if (!thumb || !thumb.base64) return;
        var key = "t:" + id;
        if (mediaUrls[key]) return;
        var url = createBlobUrl(thumb.base64, thumb.mime || "image/jpeg");
        if (url) mediaUrls[key] = url;
      }

      function uploadOne(id, prepared) {
        var tasks = [
          api.uploadMedia(token, { id: id, mime: prepared.mime, base64: prepared.base64 }).then(function (saved) {
            if (!saved || !saved.ok) throw new Error("照片上传失败，请重试。");
          })
        ];
        var thumb = prepared.thumb;
        if (thumb && thumb.base64) {
          var tid = lib.thumbId(id);
          if (tid) {
            tasks.push(
              api.uploadMedia(token, { id: tid, mime: thumb.mime || "image/jpeg", base64: thumb.base64 }).catch(function (error) {
                if (isUnauthorizedError(error)) notifyUnauthorized(error, gen);
              })
            );
          }
        }
        return Promise.all(tasks);
      }

      var completed = 0;
      var failed = false;
      var pending = [];
      function finishOne(id, prepared) {
        return function () {
          cacheThumb(id, prepared);
          releaseSlot();
          completed += 1;
          if (typeof onProgress === "function") onProgress(completed, total);
        };
      }
      try {
        for (var i = 0; i < total; i += 1) {
          if (failed) break;
          await acquireSlot();
          if (failed) {
            releaseSlot();
            break;
          }
          var prepared;
          try {
            prepared = await preparePhotoFile(list[i]);
          } catch (error) {
            releaseSlot();
            throw error;
          }
          if (failed) {
            releaseSlot();
            break;
          }
          var task = uploadOne(ids[i], prepared).then(finishOne(ids[i], prepared), function (error) {
            failed = true;
            releaseSlot();
            throw error;
          });
          /* 错误由 Promise.all 统一上抛：先挂空 catch 防止提前触发未处理拒绝 */
          task.catch(function () {});
          pending.push(task);
        }
        await Promise.all(pending);
        return ids;
      } catch (error) {
        /* 等待其余并发上传收尾，避免抛出后仍有在途请求改变缓存 / 触发未处理拒绝 */
        await Promise.all(pending.map(function (task) {
          return task.catch(function () {});
        }));
        throw error;
      }
    }

    function loadLazyImage(img) {
      var id = img.getAttribute("data-media-id");
      if (!id) return;
      var variant = img.getAttribute("data-variant") === "full" ? "full" : "thumb";
      mediaUrlFor(id, { variant: variant }).then(function (url) {
        if (!url) return;
        img.src = url;
        if (img.classList) img.classList.add("is-loaded");
        else img.className = (img.className ? img.className + " " : "") + "is-loaded";
      }).catch(function () { /* 失败保留骨架 */ });
    }

    function mountLazy(rootEl) {
      if (!rootEl || typeof rootEl.querySelectorAll !== "function") return;
      var nodes = rootEl.querySelectorAll("img[data-media-id]");
      if (!nodes || !nodes.length) return;
      var fresh = [];
      for (var i = 0; i < nodes.length; i += 1) {
        var img = nodes[i];
        if (!img || boundImages.has(img)) continue;
        if (!img.getAttribute("data-media-id")) continue;
        boundImages.add(img);
        fresh.push(img);
      }
      if (!fresh.length) return;
      var Observer = typeof IntersectionObserver !== "undefined" ? IntersectionObserver
        : (typeof window !== "undefined" ? window.IntersectionObserver : null);
      if (typeof Observer !== "function") {
        fresh.forEach(function (node) { loadLazyImage(node); });
        return;
      }
      var observer = new Observer(function (entries) {
        for (var k = 0; k < entries.length; k += 1) {
          var entry = entries[k];
          if (!entry || !entry.isIntersecting) continue;
          try { observer.unobserve(entry.target); } catch (error) { /* 忽略 */ }
          loadLazyImage(entry.target);
        }
      }, { rootMargin: LAZY_ROOT_MARGIN });
      observers.push(observer);
      fresh.forEach(function (node) { observer.observe(node); });
    }

    function revokeMedia(id) {
      if (!id) return;
      var thumb = lib.thumbId(id);
      var ids = thumb ? [id, thumb] : [id];
      ids.forEach(function (mid) {
        ["f:" + mid, "t:" + mid].forEach(function (key) {
          var url = mediaUrls[key];
          if (url && urls && typeof urls.revokeObjectURL === "function") {
            try { urls.revokeObjectURL(url); } catch (error) { /* 忽略 */ }
          }
          delete mediaUrls[key];
          delete mediaPending[key];
          delete backfillTried[mid];
        });
      });
    }

    function revokeAll() {
      generation += 1;
      Object.keys(mediaUrls).forEach(function (key) {
        var url = mediaUrls[key];
        if (!url || !urls || typeof urls.revokeObjectURL !== "function") return;
        try { urls.revokeObjectURL(url); } catch (error) { /* 忽略 */ }
      });
      mediaUrls = {};
      mediaPending = {};
      backfillTried = {};
      backfillQueue = [];
      observers.forEach(function (observer) {
        try { observer.disconnect(); } catch (error) { /* 忽略 */ }
      });
      observers = [];
      boundImages = new WeakSet();
    }

    return {
      preparePhoto: preparePhoto,
      uploadFiles: uploadFiles,
      mediaUrlFor: mediaUrlFor,
      fullUrlFor: fullUrlFor,
      mountLazy: mountLazy,
      revokeMedia: revokeMedia,
      revokeAll: revokeAll
    };
  }

  return { create: create };
});
