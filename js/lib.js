(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FootprintsLib = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  var DAY_MS = 24 * 60 * 60 * 1000;
  var MAX_BATCH = 30;

  function parseDateParts(value) {
    if (value === null || typeof value === "undefined") return null;
    var iso = String(value).slice(0, 10);
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!match) return null;
    var year = Number(match[1]);
    var month = Number(match[2]);
    var day = Number(match[3]);
    var time = Date.UTC(year, month - 1, day);
    var date = new Date(time);
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return { year: year, month: month, day: day, time: time, iso: iso };
  }

  function todayTime() {
    var now = new Date();
    return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  }

  function formatDate(value) {
    var parts = parseDateParts(value);
    if (!parts) return "—";
    return parts.iso.replace(/-/g, ".");
  }

  function monthAge(birthDateStr, dateStr) {
    var birth = parseDateParts(birthDateStr);
    var date = parseDateParts(dateStr);
    if (!birth || !date) return "";
    if (date.time < birth.time || date.time > todayTime()) return "";
    var months = (date.year - birth.year) * 12 + (date.month - birth.month);
    if (date.day < birth.day) months -= 1;
    if (months < 0) return "";
    return "第 " + months + " 个月";
  }

  function daysTogether(birthDateStr, todayDateStr) {
    var birth = parseDateParts(birthDateStr);
    var today = parseDateParts(todayDateStr);
    if (!birth || !today) return null;
    var diff = Math.round((today.time - birth.time) / DAY_MS);
    if (diff < 0) return null;
    return diff + 1;
  }

  function thumbId(id) {
    if (typeof id !== "string" || !UUID_RE.test(id)) return "";
    var head = id.slice(0, 24);
    var tail = id.slice(24);
    var out = "";
    for (var i = 0; i < tail.length; i += 1) {
      out += (parseInt(tail.charAt(i), 16) ^ 5).toString(16);
    }
    return head + out;
  }

  function parseTags(str) {
    if (!str) return [];
    return String(str).split(/[,，]/).map(function (tag) {
      return tag.trim();
    }).filter(Boolean);
  }

  function defaultPhotoTitle(dateISO) {
    if (!dateISO) return "照片";
    return formatDate(dateISO) + " 的照片";
  }

  function validateUploadBatch(files, maxCount) {
    var limit = typeof maxCount === "number" ? maxCount : MAX_BATCH;
    var list = files ? Array.prototype.slice.call(files) : [];
    if (list.length > limit) {
      return { ok: false, message: "一次最多保存 " + limit + " 张照片，请分批添加。" };
    }
    for (var i = 0; i < list.length; i += 1) {
      var file = list[i];
      if (!file || typeof file.type !== "string" || file.type.indexOf("image/") !== 0) {
        var name = file && file.name ? file.name : "文件";
        return { ok: false, message: "「" + name + "」不是图片文件。" };
      }
    }
    return { ok: true, message: "" };
  }

  function stats(records) {
    var list = Array.isArray(records) ? records : [];
    var result = { records: list.length, milestones: 0, photos: 0, diaries: 0 };
    for (var i = 0; i < list.length; i += 1) {
      var record = list[i] || {};
      if (record.kind === "milestone") result.milestones += 1;
      else if (record.kind === "diary") result.diaries += 1;
      if (Array.isArray(record.media_paths)) result.photos += record.media_paths.length;
    }
    return result;
  }

  var api = {
    formatDate: formatDate,
    monthAge: monthAge,
    daysTogether: daysTogether,
    thumbId: thumbId,
    parseTags: parseTags,
    defaultPhotoTitle: defaultPhotoTitle,
    validateUploadBatch: validateUploadBatch,
    stats: stats
  };

  return api;
});
