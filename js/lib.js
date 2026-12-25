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

  var MONTH_KEY_RE = /^(\d{4})-(\d{2})$/;
  var UNDATED_LABEL = "未注明日期";
  var HOME_PHOTO_LIMIT = 12;
  var HOME_MILESTONE_LIMIT = 6;
  var HOME_DIARY_LIMIT = 2;

  function sortByDateDesc(records) {
    var list = Array.isArray(records) ? records : [];
    var decorated = list.map(function (record, index) {
      var parts = parseDateParts(record && record.happened_on);
      return { record: record, index: index, key: parts ? parts.iso : "" };
    });
    decorated.sort(function (a, b) {
      if (a.key !== "" && b.key !== "") {
        if (a.key !== b.key) return a.key < b.key ? 1 : -1;
        return a.index - b.index;
      }
      if (a.key === "" && b.key === "") return a.index - b.index;
      return a.key === "" ? 1 : -1;
    });
    return decorated.map(function (item) {
      return item.record;
    });
  }

  function monthKey(dateStr) {
    var parts = parseDateParts(dateStr);
    return parts ? parts.iso.slice(0, 7) : "";
  }

  function monthLabel(key) {
    var match = typeof key === "string" ? MONTH_KEY_RE.exec(key) : null;
    if (!match) return UNDATED_LABEL;
    var month = Number(match[2]);
    if (month < 1 || month > 12) return UNDATED_LABEL;
    return match[1] + " 年 " + match[2] + " 月";
  }

  function groupByMonth(records) {
    var list = Array.isArray(records) ? records : [];
    var groups = [];
    var current = null;
    for (var i = 0; i < list.length; i += 1) {
      var record = list[i];
      var key = monthKey(record && record.happened_on);
      if (!current || current.key !== key) {
        current = { key: key, label: monthLabel(key), records: [] };
        groups.push(current);
      }
      current.records.push(record);
    }
    return groups;
  }

  function collectPhotos(records) {
    var sorted = sortByDateDesc(records);
    var photos = [];
    for (var i = 0; i < sorted.length; i += 1) {
      var record = sorted[i];
      var media = record && Array.isArray(record.media_paths) ? record.media_paths : [];
      for (var j = 0; j < media.length; j += 1) {
        photos.push({ record: record, mediaId: media[j] });
      }
    }
    return photos;
  }

  function filterByKind(records, kind) {
    var list = Array.isArray(records) ? records : [];
    var out = [];
    for (var i = 0; i < list.length; i += 1) {
      if (list[i] && list[i].kind === kind) out.push(list[i]);
    }
    return out;
  }

  function pickHomeData(records) {
    var list = Array.isArray(records) ? records : [];
    return {
      stats: stats(list),
      photos: collectPhotos(list).slice(0, HOME_PHOTO_LIMIT),
      milestones: sortByDateDesc(filterByKind(list, "milestone")).slice(0, HOME_MILESTONE_LIMIT),
      diaries: sortByDateDesc(filterByKind(list, "diary")).slice(0, HOME_DIARY_LIMIT)
    };
  }

  function photoMonths(photos) {
    var list = Array.isArray(photos) ? photos : [];
    var counts = {};
    var keys = [];
    for (var i = 0; i < list.length; i += 1) {
      var photo = list[i];
      var key = monthKey(photo && photo.record && photo.record.happened_on);
      if (!Object.prototype.hasOwnProperty.call(counts, key)) {
        counts[key] = 0;
        keys.push(key);
      }
      counts[key] += 1;
    }
    keys.sort(function (a, b) {
      if (a === b) return 0;
      if (a === "") return 1;
      if (b === "") return -1;
      return a < b ? 1 : -1;
    });
    return keys.map(function (key) {
      return { key: key, label: monthLabel(key), count: counts[key] };
    });
  }

  function filterPhotosByMonth(photos, key) {
    var list = Array.isArray(photos) ? photos : [];
    if (!key || key === "all") return list.slice();
    return list.filter(function (photo) {
      return monthKey(photo && photo.record && photo.record.happened_on) === key;
    });
  }

  function wallColumns(items, colCount) {
    var count = typeof colCount === "number" && isFinite(colCount) && colCount >= 1 ? Math.floor(colCount) : 1;
    var columns = [];
    for (var c = 0; c < count; c += 1) columns.push([]);
    var list = Array.isArray(items) ? items : [];
    for (var i = 0; i < list.length; i += 1) {
      columns[i % count].push(list[i]);
    }
    return columns;
  }

  /* 照片墙拼贴节奏：7 张一循环（与 2/3/4 列互质，避免同一列总是同一种比例），
     第 3 张（index % 7 === 2）为大图；weight 为相对高度单位（整数）。 */
  var WALL_CARD_SHAPES = ["square", "portrait", "square", "landscape", "square", "portrait", "landscape"];
  var WALL_CARD_WEIGHTS = { square: 100, portrait: 125, landscape: 80 };

  function wallCardMeta(index) {
    var i = Number(index);
    if (!isFinite(i) || i < 0) i = 0;
    i = Math.floor(i);
    var pos = i % WALL_CARD_SHAPES.length;
    var shape = WALL_CARD_SHAPES[pos];
    var feature = pos === 2;
    var base = WALL_CARD_WEIGHTS[shape];
    return { shape: shape, feature: feature, weight: Math.round(base * (feature ? 1.12 : 1)) + 16 };
  }

  /* 贪心均衡分列：每个 item 进入当前累计权重最小的列（并列取小序号）；
     等权重时结果与 wallColumns 轮转完全一致。权重非法按 1 计。 */
  function masonryColumns(items, colCount, weights) {
    var count = typeof colCount === "number" && isFinite(colCount) && colCount >= 1 ? Math.floor(colCount) : 1;
    var columns = [];
    var totals = [];
    for (var c = 0; c < count; c += 1) {
      columns.push([]);
      totals.push(0);
    }
    var list = Array.isArray(items) ? items : [];
    for (var i = 0; i < list.length; i += 1) {
      var target = 0;
      for (var k = 1; k < count; k += 1) {
        if (totals[k] < totals[target]) target = k;
      }
      columns[target].push(list[i]);
      var w = Number(weights && weights[i]);
      totals[target] += isFinite(w) && w > 0 ? w : 1;
    }
    return columns;
  }

  var api = {
    formatDate: formatDate,
    monthAge: monthAge,
    daysTogether: daysTogether,
    thumbId: thumbId,
    parseTags: parseTags,
    defaultPhotoTitle: defaultPhotoTitle,
    validateUploadBatch: validateUploadBatch,
    stats: stats,
    sortByDateDesc: sortByDateDesc,
    monthKey: monthKey,
    monthLabel: monthLabel,
    groupByMonth: groupByMonth,
    collectPhotos: collectPhotos,
    pickHomeData: pickHomeData,
    photoMonths: photoMonths,
    filterPhotosByMonth: filterPhotosByMonth,
    wallColumns: wallColumns,
    wallCardMeta: wallCardMeta,
    masonryColumns: masonryColumns
  };

  return api;
});
