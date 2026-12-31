(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FootprintsDemo = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  var DEMO_TOKEN = "demo";
  var IMAGE_WIDTH = 640;
  var IMAGE_HEIGHT = 520;

  var PALETTES = [
    { top: "#BDE6FF", bottom: "#FFF4E6", orb: "#FFD97A", halo: "rgba(255, 217, 122, 0.35)", hillBack: "#C3B9FF", hillFront: "#A9EFD6", star: "#FFFBF5" },
    { top: "#C3B9FF", bottom: "#FFE0EC", orb: "#FFFBF5", halo: "rgba(255, 251, 245, 0.45)", hillBack: "#BDE6FF", hillFront: "#FF9DBE", star: "#FFD97A" },
    { top: "#FFE0EC", bottom: "#FFF4E6", orb: "#FF8E7A", halo: "rgba(255, 142, 122, 0.3)", hillBack: "#FFD97A", hillFront: "#A9EFD6", star: "#FFFBF5" },
    { top: "#9AD8FF", bottom: "#BDE6FF", orb: "#FFFBF5", halo: "rgba(255, 251, 245, 0.4)", hillBack: "#A9EFD6", hillFront: "#C3B9FF", star: "#FFD97A" },
    { top: "#FFF4E6", bottom: "#FFE0EC", orb: "#FFD97A", halo: "rgba(255, 217, 122, 0.4)", hillBack: "#FF9DBE", hillFront: "#C3B9FF", star: "#9AD8FF" },
    { top: "#A9EFD6", bottom: "#FFFBF5", orb: "#FF9DBE", halo: "rgba(255, 157, 190, 0.3)", hillBack: "#BDE6FF", hillFront: "#FFD97A", star: "#FFF4E6" }
  ];

  function demoUser() {
    return { username: "demo", displayName: "演示家庭" };
  }

  function seedMediaId(index) {
    var hex = ("0" + index.toString(16)).slice(-2);
    return "11111111-1111-4111-8111-1111111111" + hex;
  }

  function thumbOf(id) {
    if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id)) return "";
    var head = id.slice(0, 24);
    var tail = id.slice(24);
    var out = "";
    for (var i = 0; i < tail.length; i += 1) {
      out += (parseInt(tail.charAt(i), 16) ^ 5).toString(16);
    }
    return head + out;
  }

  var SEED_MEDIA_IDS = [];
  for (var mediaIndex = 1; mediaIndex <= 16; mediaIndex += 1) SEED_MEDIA_IDS.push(seedMediaId(mediaIndex));

  function mediaIds(start, count) {
    return SEED_MEDIA_IDS.slice(start - 1, start - 1 + count);
  }

  function buildSeedRecords() {
    var records = [
      {
        id: "demo-p5",
        kind: "photo",
        title: "圣诞节的小帽子",
        content: "戴上红色的小绒帽，团团成了整条街最暖和的圣诞小精灵。",
        happened_on: "2026-12-20",
        media_paths: mediaIds(15, 2)
      },
      {
        id: "demo-m6",
        kind: "milestone",
        title: "迈出第一步",
        content: "团团松开沙发，摇摇晃晃迈出了人生的第一步，全家人都屏住了呼吸。",
        happened_on: "2026-11-15",
        media_paths: []
      },
      {
        id: "demo-p4",
        kind: "photo",
        title: "秋天的落叶",
        content: "满地金黄的落叶，踩上去沙沙作响。",
        happened_on: "2026-10-18",
        media_paths: mediaIds(11, 4)
      },
      {
        id: "demo-d3",
        kind: "diary",
        title: "落叶口袋",
        content: "团团蹲在树下，把一片金黄的落叶塞进了小口袋。回家后她献宝一样掏出来，郑重地放在妈妈手心里。原来小家伙也懂得收集秋天了。",
        happened_on: "2026-10-03",
        media_paths: []
      },
      {
        id: "demo-p3",
        kind: "photo",
        title: "周末动物园",
        content: "隔着栏杆和小鹿对视了好久，谁也不肯先眨眼。",
        happened_on: "2026-08-23",
        media_paths: mediaIds(8, 3)
      },
      {
        id: "demo-m5",
        kind: "milestone",
        title: "会坐啦",
        content: "团团不用扶着也能稳稳坐上一小会儿，像一只神气的小企鹅。",
        happened_on: "2026-08-02",
        media_paths: []
      },
      {
        id: "demo-d2",
        kind: "diary",
        title: "夏夜的小凉风",
        content: "傍晚下过一阵小雨，院子里凉快了许多。爸爸抱着团团坐在门口乘凉，她伸手去够摇摇晃晃的灯笼。风一吹，她咯咯地笑，眼睛亮晶晶的。",
        happened_on: "2026-07-12",
        media_paths: []
      },
      {
        id: "demo-m4",
        kind: "milestone",
        title: "第一颗小牙",
        content: "下门牙悄悄冒出了小白尖，笑起来像一颗闪亮的小珍珠。",
        happened_on: "2026-06-18",
        media_paths: []
      },
      {
        id: "demo-p2",
        kind: "photo",
        title: "第一次玩水",
        content: "小手拍得水花四溅，笑得停不下来。",
        happened_on: "2026-06-01",
        media_paths: mediaIds(5, 3)
      },
      {
        id: "demo-m3",
        kind: "milestone",
        title: "第一次叫妈妈",
        content: "清晨醒来，团团看着妈妈，软软地喊了一声「妈妈」，心都化了。",
        happened_on: "2026-05-20",
        media_paths: []
      },
      {
        id: "demo-p1",
        kind: "photo",
        title: "公园的下午",
        content: "阳光正好，草地软软的，团团第一次在公园里待了一整个下午。",
        happened_on: "2026-04-19",
        media_paths: mediaIds(1, 4)
      },
      {
        id: "demo-d1",
        kind: "diary",
        title: "春天的第一次散步",
        content: "午后的风暖暖的，推着小车在小区里走了一圈。团团盯着树梢上的新芽看了好久，小手还去抓飘下来的花瓣。回家的路上她睡着了，嘴角还带着笑。",
        happened_on: "2026-04-06",
        media_paths: []
      },
      {
        id: "demo-m2",
        kind: "milestone",
        title: "第一次笑出声",
        content: "妈妈挠挠小肚子，团团咯咯地笑出了声，像一串清脆的小铃铛。",
        happened_on: "2026-03-08",
        media_paths: []
      },
      {
        id: "demo-m1",
        kind: "milestone",
        title: "第一次翻身",
        content: "团团趴在垫子上，小胳膊一撑，咕噜一下就翻了过来，自己都愣了一下。",
        happened_on: "2026-02-14",
        media_paths: []
      }
    ];
    var seedTags = {
      "demo-p5": ["节日", "冬天"],
      "demo-m6": ["第一次"],
      "demo-p4": ["户外", "秋天"],
      "demo-d3": ["日常"],
      "demo-p3": ["户外", "旅行"],
      "demo-m5": ["第一次"],
      "demo-d2": ["日常"],
      "demo-m4": ["第一次"],
      "demo-p2": ["第一次", "夏天"],
      "demo-m3": ["第一次"],
      "demo-p1": ["户外", "日常"],
      "demo-d1": ["日常"],
      "demo-m2": ["第一次"],
      "demo-m1": ["第一次"]
    };
    return records.map(function (record) {
      record.tags = Array.isArray(seedTags[record.id]) ? seedTags[record.id].slice() : [];
      return record;
    });
  }

  function hashString(value) {
    var hash = 2166136261;
    var text = String(value);
    for (var i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function seededRandom(seed) {
    var state = (seed >>> 0) || 1;
    return function () {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function drawSparkle(ctx, x, y, radius, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - radius);
    ctx.quadraticCurveTo(x + radius * 0.28, y - radius * 0.28, x + radius, y);
    ctx.quadraticCurveTo(x + radius * 0.28, y + radius * 0.28, x, y + radius);
    ctx.quadraticCurveTo(x - radius * 0.28, y + radius * 0.28, x - radius, y);
    ctx.quadraticCurveTo(x - radius * 0.28, y - radius * 0.28, x, y - radius);
    ctx.fill();
  }

  function renderSeedImage(id) {
    if (typeof document === "undefined") return null;
    try {
      var canvas = document.createElement("canvas");
      if (!canvas || typeof canvas.getContext !== "function") return null;
      canvas.width = IMAGE_WIDTH;
      canvas.height = IMAGE_HEIGHT;
      var ctx = canvas.getContext("2d");
      if (!ctx) return null;

      var seed = hashString(id);
      var palette = PALETTES[seed % PALETTES.length];
      var random = seededRandom(seed);

      var gradient = ctx.createLinearGradient(0, 0, 0, IMAGE_HEIGHT);
      gradient.addColorStop(0, palette.top);
      gradient.addColorStop(1, palette.bottom);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);

      var orbX = 110 + random() * (IMAGE_WIDTH - 220);
      var orbY = 110 + random() * 70;
      ctx.fillStyle = palette.halo;
      ctx.beginPath();
      ctx.arc(orbX, orbY, 104, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = palette.orb;
      ctx.beginPath();
      ctx.arc(orbX, orbY, 68, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = palette.hillBack;
      ctx.beginPath();
      ctx.moveTo(0, IMAGE_HEIGHT);
      ctx.lineTo(0, 350);
      ctx.quadraticCurveTo(180, 270, 350, 355);
      ctx.quadraticCurveTo(510, 420, IMAGE_WIDTH, 330);
      ctx.lineTo(IMAGE_WIDTH, IMAGE_HEIGHT);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = palette.hillFront;
      ctx.beginPath();
      ctx.moveTo(0, IMAGE_HEIGHT);
      ctx.lineTo(0, 430);
      ctx.quadraticCurveTo(220, 350, 430, 435);
      ctx.quadraticCurveTo(550, 475, IMAGE_WIDTH, 410);
      ctx.lineTo(IMAGE_WIDTH, IMAGE_HEIGHT);
      ctx.closePath();
      ctx.fill();

      var starCount = 5 + Math.floor(random() * 3);
      for (var i = 0; i < starCount; i += 1) {
        drawSparkle(ctx, 40 + random() * (IMAGE_WIDTH - 80), 30 + random() * 220, 7 + random() * 11, palette.star);
      }

      var dataUrl = canvas.toDataURL("image/png");
      if (typeof dataUrl !== "string") return null;
      var comma = dataUrl.indexOf(",");
      return comma === -1 ? null : dataUrl.slice(comma + 1);
    } catch (error) {
      return null;
    }
  }

  var DEMO_STORY_TITLES = ["月亮船上的小脚印", "云朵邮差的小铃铛", "星星糖罐的夜晚"];
  var DEMO_STORIES = [
    {
      title: DEMO_STORY_TITLES[0],
      body: "夜深了，{name}躺在软软的小床上，听见窗外传来轻轻的摇橹声。原来是一只用月光折成的小船，船头挂着一盏暖暖的小灯笼，正等着{name}上船看看夜晚的秘密。\n\n小船沿着银河慢慢漂，河面上漂着亮晶晶的小星星。{name}伸出小手轻轻一碰，一颗星星就变成了会唱歌的小铃铛，把大家的梦都唱得甜甜的。\n\n月亮船长送给{name}一枚小脚印印章，说这是勇敢做梦的记号。小船靠回窗台，晚风轻轻盖上被子，{name}抱着这个秘密，笑着睡着了。"
    },
    {
      title: DEMO_STORY_TITLES[1],
      body: "清晨，一朵胖乎乎的云停在窗外，它背着一只大大的邮包，自称是云朵邮差。邮差从包里取出一只小铃铛递给{name}，说这是今天的第一份礼物。\n\n小铃铛轻轻一摇，叮铃铃的声音飘过屋顶，把沉睡的小鸟都叫醒了。{name}跟着云朵邮差去送信，把甜甜的早安送到了小树、小河和小草的家门口。\n\n太阳升起来的时候，云朵邮差要飞去远方了。它和{name}约定，明天还会带着新的故事回来。{name}把铃铛挂在床头，心里装满了暖洋洋的期待。"
    },
    {
      title: DEMO_STORY_TITLES[2],
      body: "夜里，窗台上多了一只透明的小糖罐，里面装着满满一罐亮闪闪的星星糖。{name}好奇地凑过去，罐子里的星星们一起眨眨眼，发出轻轻的沙沙声。\n\n糖罐里飘出一阵香甜的味道，像刚烤好的小饼干。{name}拿出一颗最小的星星糖，放在枕头边，梦里就多了一片软软的云和一弯弯弯的小月亮。\n\n星星们说，只要{name}每天好好吃饭、乖乖睡觉，糖罐就会一直亮着。夜风把窗帘轻轻吹起，{name}打了个小小的哈欠，甜甜地进入了梦乡。"
    }
  ];

  function demoDelay(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function lastDemoUserContent(messages) {
    var list = Array.isArray(messages) ? messages : [];
    for (var i = list.length - 1; i >= 0; i -= 1) {
      var message = list[i];
      if (message && message.role === "user") {
        return typeof message.content === "string" ? message.content : "";
      }
    }
    return "";
  }

  function demoPreviousTitle(messages) {
    var list = Array.isArray(messages) ? messages : [];
    for (var i = 0; i < list.length; i += 1) {
      var message = list[i];
      if (!message || message.role !== "system" || typeof message.content !== "string") continue;
      var match = message.content.match(/上一个故事标题是《([^》]+)》/);
      if (match) return match[1].trim();
    }
    return "";
  }

  function demoStory(messages) {
    var previousTitle = demoPreviousTitle(messages);
    var nameMatch = lastDemoUserContent(messages).match(/宝宝小名：([^\n]+)/);
    var name = (nameMatch ? nameMatch[1].trim() : "") || "宝宝";
    var index = DEMO_STORY_TITLES.indexOf(previousTitle);
    var nextIndex = index === -1 ? 0 : (index + 1) % DEMO_STORY_TITLES.length;
    if (DEMO_STORY_TITLES[nextIndex] === previousTitle) {
      nextIndex = (nextIndex + 1) % DEMO_STORY_TITLES.length;
    }
    var story = DEMO_STORIES[nextIndex];
    return story.title + "\n\n" + story.body.replace(/\{name\}/g, name);
  }

  function demoPolish(text) {
    var trimmed = String(text == null ? "" : text).trim();
    if (!trimmed) return "今天的小事像一颗软软的糖，甜在爸爸妈妈的心里。";
    return trimmed.replace(/[。.!！?？\s]+$/, "") + "。那一刻，时光好像也放轻了脚步，我们把这份小小的美好，轻轻收进了今天的绘本里。";
  }

  function create(options) {
    var search = options && options.search != null ? String(options.search) : "";
    var params = new URLSearchParams(search);
    var isEmpty = params.get("empty") === "1";

    var profile = isEmpty ? null : { baby_name: "团团", birth_date: "2025-12-01" };
    var records = isEmpty ? [] : buildSeedRecords();
    var uploads = new Map();
    var deleted = new Set();
    var nextRecordId = 1;

    async function* streamChat(messages, options) {
      var opts = options || {};
      var delayMs = typeof opts.delayMs === "number" ? opts.delayMs : 20;
      var signal = opts.signal;
      if (signal && signal.aborted) return;
      yield { choices: [{ delta: { content: "", reasoning_content: "（演示）先在心里想一想……" } }] };
      var text = opts.kind === "story" ? demoStory(messages) : demoPolish(lastDemoUserContent(messages));
      var chars = Array.from(text);
      for (var i = 0; i < chars.length; i += 8) {
        if (delayMs > 0) await demoDelay(delayMs);
        if (signal && signal.aborted) return;
        yield { choices: [{ delta: { content: chars.slice(i, i + 8).join("") } }] };
      }
      if (signal && signal.aborted) return;
      yield { choices: [{ delta: {}, finish_reason: "stop" }] };
    }

    return {
      login: async function (username, password) {
        return { ok: true, token: DEMO_TOKEN, user: demoUser() };
      },
      register: async function (username, password) {
        return { ok: true, token: DEMO_TOKEN, user: demoUser() };
      },
      validateSession: async function (token) {
        return { ok: true, user: demoUser() };
      },
      listRecords: async function (token) {
        return records.slice();
      },
      getProfile: async function (token) {
        return profile ? [profile] : [];
      },
      saveProfile: async function (token, babyName, birthDate) {
        profile = {
          baby_name: typeof babyName === "string" ? babyName : "",
          birth_date: typeof birthDate === "string" ? birthDate : ""
        };
        return [profile];
      },
      createRecord: async function (token, record) {
        var data = record || {};
        var created = {
          id: "demo-r" + nextRecordId,
          kind: data.kind,
          title: typeof data.title === "string" ? data.title : "",
          content: typeof data.content === "string" ? data.content : "",
          happened_on: typeof data.happenedOn === "string" ? data.happenedOn : "",
          tags: Array.isArray(data.tags) ? data.tags.slice() : [],
          media_paths: Array.isArray(data.mediaPaths) ? data.mediaPaths.slice() : []
        };
        nextRecordId += 1;
        records.unshift(created);
        return [created];
      },
      updateRecord: async function (token, id, record) {
        var data = record || {};
        var found = false;
        records = records.map(function (r) {
          if (!r || r.id !== id) return r;
          found = true;
          return Object.assign({}, r, {
            title: typeof data.title === "string" ? data.title : r.title,
            content: typeof data.content === "string" ? data.content : r.content,
            happened_on: typeof data.happenedOn === "string" ? data.happenedOn : r.happened_on,
            tags: Array.isArray(data.tags) ? data.tags.slice() : r.tags,
            media_paths: Array.isArray(data.mediaPaths) ? data.mediaPaths.slice() : r.media_paths
          });
        });
        return found ? { ok: true } : { ok: false, reason: "not_found" };
      },
      deleteRecord: async function (token, id) {
        var target = null;
        for (var i = 0; i < records.length; i += 1) {
          if (records[i] && records[i].id === id) { target = records[i]; break; }
        }
        if (!target) return { ok: false, reason: "not_found" };
        records = records.filter(function (r) { return !r || r.id !== id; });
        var paths = Array.isArray(target.media_paths) ? target.media_paths : [];
        paths.forEach(function (mediaId) {
          if (!mediaId) return;
          var thumb = thumbOf(mediaId);
          deleted.add(mediaId);
          if (thumb) deleted.add(thumb);
          uploads.delete(mediaId);
          if (thumb) uploads.delete(thumb);
        });
        records = records.map(function (r) {
          var list = Array.isArray(r.media_paths) ? r.media_paths : [];
          var filtered = list.filter(function (p) { return paths.indexOf(p) === -1; });
          return filtered.length === list.length ? r : Object.assign({}, r, { media_paths: filtered });
        }).filter(function (r) {
          return !(r && r.kind === "photo" && Array.isArray(r.media_paths) && r.media_paths.length === 0);
        });
        return { ok: true };
      },
      uploadMedia: async function (token, media) {
        var data = media || {};
        uploads.set(data.id, { mime: data.mime, data: data.base64 });
        return { ok: true };
      },
      getMedia: async function (token, id) {
        if (deleted.has(id)) return { ok: false };
        if (uploads.has(id)) {
          var stored = uploads.get(id);
          return { ok: true, mime: stored.mime, data: stored.data };
        }
        if (SEED_MEDIA_IDS.indexOf(id) !== -1) {
          var data = renderSeedImage(id);
          return data ? { ok: true, mime: "image/png", data: data } : { ok: false };
        }
        return { ok: false };
      },
      deleteMedia: async function (token, id) {
        var thumb = thumbOf(id);
        deleted.add(id);
        if (thumb) deleted.add(thumb);
        uploads.delete(id);
        if (thumb) uploads.delete(thumb);
        records = records.map(function (r) {
          var paths = Array.isArray(r.media_paths)
            ? r.media_paths.filter(function (p) { return p !== id; })
            : [];
          return Object.assign({}, r, { media_paths: paths });
        }).filter(function (r) {
          return !(r.kind === "photo" && r.media_paths.length === 0);
        });
        return { ok: true };
      },
      changePassword: async function (token, oldPassword, newPassword) {
        return { ok: true };
      },
      logout: async function (token) {
        return { ok: true };
      },
      streamChat: streamChat
    };
  }

  return { create: create };
});
