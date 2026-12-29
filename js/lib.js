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

  function parseTags(value) {
    if (value === null || typeof value === "undefined") return [];
    var parts = String(value).split(/[,，、]/);
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < parts.length; i += 1) {
      var tag = parts[i].trim();
      if (!tag || seen[tag]) continue;
      seen[tag] = true;
      out.push(tag);
    }
    return out;
  }

  function recordTags(record) {
    var raw = record && Array.isArray(record.tags) ? record.tags : [];
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < raw.length; i += 1) {
      var tag = raw[i] === null || typeof raw[i] === "undefined" ? "" : String(raw[i]).trim();
      if (!tag || seen[tag]) continue;
      seen[tag] = true;
      out.push(tag);
    }
    return out;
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
  var HOME_PHOTO_LIMIT = 60;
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

  /* 相册标签集合：每个标签一组照片（保持日期新→旧顺序），
     按照片数倒序，同数量按首次出现（日期新→旧）排序 */
  function photoTagGroups(photos) {
    var list = Array.isArray(photos) ? photos : [];
    var groups = Object.create(null);
    var order = Object.create(null);
    var names = [];
    for (var i = 0; i < list.length; i += 1) {
      var photo = list[i];
      var tags = recordTags(photo && photo.record);
      for (var j = 0; j < tags.length; j += 1) {
        var tag = tags[j];
        if (!Object.prototype.hasOwnProperty.call(groups, tag)) {
          groups[tag] = [];
          order[tag] = names.length;
          names.push(tag);
        }
        groups[tag].push(photo);
      }
    }
    names.sort(function (a, b) {
      if (groups[a].length !== groups[b].length) return groups[b].length - groups[a].length;
      return order[a] - order[b];
    });
    return names.map(function (name) {
      return { name: name, count: groups[name].length, photos: groups[name] };
    });
  }

  function filterUntaggedPhotos(photos) {
    var list = Array.isArray(photos) ? photos : [];
    return list.filter(function (photo) {
      return recordTags(photo && photo.record).length === 0;
    });
  }

  function photoTagCounts(photos) {
    return photoTagGroups(photos).map(function (group) {
      return { name: group.name, count: group.count };
    });
  }

  function filterPhotosByTag(photos, tag) {
    var list = Array.isArray(photos) ? photos : [];
    if (!tag || tag === "all") return list.slice();
    var wanted = String(tag);
    return list.filter(function (photo) {
      return recordTags(photo && photo.record).indexOf(wanted) !== -1;
    });
  }

  function filterPhotos(photos, filters) {
    var opts = filters || {};
    return filterPhotosByMonth(filterPhotosByTag(photos, opts.tag), opts.month);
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

  /* ── WebGL 照片墙场景布局（纯函数，首页最多 60 张）：
     1–7 张：紧凑漂浮簇（全部落在入口英雄位，镜头轻微推进）；
     8–60 张：5 张入口簇 + 沿中轴左右轻微错落的一条照片流（逐张错开
     3.1 纵深、x 仅 ±0.16–0.25 摆动，在竖屏里也始终铺满画面中部）
     + 1 张终点主图；x 坐标按视口宽高比横向展开（竖屏比例 0.46 时为 1×，
     宽屏最多 4.6×），纵向与纵深不变。返回与 home.photos 对齐的卡片
     （含 wallCardMeta 的形状与大图标记）、相机路径点、路径长度与建议
     滚动高度（100vh 舞台 + 行程，30 张后每多一张增加 16vh 行程，
     上限 1200vh）。卡片 pos 为 Three.js 世界坐标
     （z 负方向为前进方向），坐标基准为竖屏手机。 ── */
  var WALL3D_HERO_SLOTS = [
    { pos: [-0.22, 0.12, 0.6], size: 1.06, rotZ: 0.055, yaw: 0.12, tape: "rose" },
    { pos: [0.34, 0.48, -0.55], size: 0.94, rotZ: -0.065, yaw: -0.14, tape: "butter" },
    { pos: [0.02, 1.16, -1.5], size: 0.7, rotZ: 0.03, yaw: 0.02, tape: "mint" },
    { pos: [-0.58, -1.0, -2.3], size: 0.86, rotZ: -0.075, yaw: 0.16, tape: null },
    { pos: [0.56, -0.92, -3.2], size: 0.88, rotZ: 0.085, yaw: -0.16, tape: "sky" }
  ];
  var WALL3D_HERO_EXTRA = [
    { pos: [-0.62, 0.72, -4.0], size: 0.78, rotZ: 0.05, yaw: 0.2, tape: "lavender" },
    { pos: [0.6, 0.45, -4.6], size: 0.78, rotZ: -0.06, yaw: -0.2, tape: null }
  ];
  var WALL3D_CORRIDOR_Z_START = -5.6;
  var WALL3D_CORRIDOR_Z_STEP = 3.1;
  var WALL3D_CORRIDOR_X = [0.2, 0.16, 0.22, 0.18];
  var WALL3D_CORRIDOR_Y = [0.42, -0.34, -0.46, 0.36, 0.28, -0.38];
  var WALL3D_CORRIDOR_SIZE = [0.98, 0.88, 1.02, 0.92];
  var WALL3D_CORRIDOR_TAPE = ["lavender", "butter", null, "mint", "sky", null];
  /* 退场角度（度）：0 = 沿各自一侧水平滑出，90 = 垂直上浮；7 张一循环，
     与左右交替的奇偶错开，让每张照片的离开方向各有变化。 */
  var WALL3D_EXIT_ANGLES = [0, 72, 36, 88, 54, 20, 64];
  var WALL3D_BASE_ASPECT = 0.46;
  var WALL3D_MAX_SPREAD = 4.6;
  var WALL3D_LOOK_TRAVEL = 0.94;

  function wall3dSpread(aspect) {
    var a = Number(aspect);
    if (!isFinite(a) || a <= 0) a = WALL3D_BASE_ASPECT;
    return Math.max(1, Math.min(WALL3D_MAX_SPREAD, 1 + (a - WALL3D_BASE_ASPECT) * 3.2));
  }

  function wall3dPath(endZ) {
    /* 横向几乎不摆动：竖屏视场窄，镜头一偏航整个画面就侧移，照片容易贴边裁切 */
    var pts = [[0, 0.25, 9], [0.04, 0.16, 4.5], [-0.05, 0.06, 0], [0.02, -0.06, -5]];
    var span = -5 - endZ;
    if (isFinite(span) && span > 0.5) {
      var steps = Math.max(2, Math.ceil(span / 5.5));
      for (var k = 1; k < steps; k += 1) {
        var z = -5 - (span * k) / steps;
        pts.push([
          Number((0.06 * Math.sin(k * 1.25 + 0.4)).toFixed(3)),
          Number((0.26 * Math.sin(k * 1.15 + 0.3)).toFixed(3)),
          Number(z.toFixed(2))
        ]);
      }
      pts.push([0, 0.28, Number(endZ.toFixed(2))]);
    }
    return pts;
  }

  function wall3dLayout(count, options) {
    var n = Number(count);
    n = isFinite(n) && n > 0 ? Math.floor(n) : 0;
    if (n <= 0) {
      return { mode: "empty", count: 0, cards: [], path: [], length: 0, heightVh: 160, finaleZ: null, aspect: WALL3D_BASE_ASPECT, spread: 1 };
    }
    var opts = options || {};
    var aspect = Number(opts.aspect);
    if (!isFinite(aspect) || aspect <= 0) aspect = WALL3D_BASE_ASPECT;
    var spread = wall3dSpread(aspect);

    function makeCard(index, role, slot) {
      var meta = wallCardMeta(index);
      return {
        index: index,
        role: role,
        shape: meta.shape,
        feature: meta.feature,
        pos: [Number((slot.pos[0] * spread).toFixed(3)), slot.pos[1], slot.pos[2]],
        size: slot.size,
        rotZ: slot.rotZ,
        yaw: slot.yaw,
        tape: slot.tape || null,
        exitAngle: WALL3D_EXIT_ANGLES[index % WALL3D_EXIT_ANGLES.length]
      };
    }

    var cards = [];
    var path;
    var finaleZ = null;
    var mode;

    if (n <= 7) {
      mode = "compact";
      for (var i = 0; i < n; i += 1) {
        var slot = i < WALL3D_HERO_SLOTS.length
          ? WALL3D_HERO_SLOTS[i]
          : WALL3D_HERO_EXTRA[i - WALL3D_HERO_SLOTS.length];
        cards.push(makeCard(i, "hero", slot));
      }
      path = [[0, 0.25, 9], [0.12, 0.2, 8.55], [-0.08, 0.22, 8.1]];
    } else {
      mode = "journey";
      for (var h = 0; h < WALL3D_HERO_SLOTS.length; h += 1) {
        cards.push(makeCard(h, "hero", WALL3D_HERO_SLOTS[h]));
      }
      var corridorCount = n - 6;
      var lastCorridorZ = WALL3D_CORRIDOR_Z_START;
      for (var j = 0; j < corridorCount; j += 1) {
        var side = j % 2 === 0 ? -1 : 1;
        var z = WALL3D_CORRIDOR_Z_START - j * WALL3D_CORRIDOR_Z_STEP;
        var bx = WALL3D_CORRIDOR_X[j % WALL3D_CORRIDOR_X.length];
        var by = WALL3D_CORRIDOR_Y[j % WALL3D_CORRIDOR_Y.length];
        cards.push(makeCard(5 + j, "corridor", {
          pos: [side * bx, by, z],
          size: WALL3D_CORRIDOR_SIZE[j % WALL3D_CORRIDOR_SIZE.length],
          rotZ: side * (0.045 + (j % 3) * 0.012),
          yaw: -side * 0.15,
          tape: WALL3D_CORRIDOR_TAPE[(j + 1) % WALL3D_CORRIDOR_TAPE.length]
        }));
        lastCorridorZ = z;
      }
      finaleZ = lastCorridorZ - 10;
      cards.push(makeCard(n - 1, "finale", {
        pos: [0, 1.15, finaleZ], size: 1.45, rotZ: -0.03, yaw: 0, tape: null
      }));
      path = wall3dPath(finaleZ + 6);
    }

    var length = 0;
    for (var k = 1; k < path.length; k += 1) {
      var dx = path[k][0] - path[k - 1][0];
      var dy = path[k][1] - path[k - 1][1];
      var dz = path[k][2] - path[k - 1][2];
      length += Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    var scrollCap = 620 + Math.max(0, Math.min(n - 30, 30)) * 16;
    var scrollDelta = Math.max(70, Math.min(scrollCap, Math.round(length * 9)));
    return {
      mode: mode,
      count: n,
      cards: cards,
      path: path,
      length: Number(length.toFixed(3)),
      heightVh: 100 + scrollDelta,
      finaleZ: finaleZ,
      lookTravel: WALL3D_LOOK_TRAVEL,
      aspect: aspect,
      spread: spread
    };
  }

  var api = {
    formatDate: formatDate,
    monthAge: monthAge,
    daysTogether: daysTogether,
    thumbId: thumbId,
    parseTags: parseTags,
    recordTags: recordTags,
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
    photoTagGroups: photoTagGroups,
    filterUntaggedPhotos: filterUntaggedPhotos,
    photoTagCounts: photoTagCounts,
    filterPhotosByTag: filterPhotosByTag,
    filterPhotos: filterPhotos,
    wallColumns: wallColumns,
    wallCardMeta: wallCardMeta,
    masonryColumns: masonryColumns,
    wall3dLayout: wall3dLayout
  };

  return api;
});
