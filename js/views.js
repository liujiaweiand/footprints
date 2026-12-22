/* ═══════════════════════════════════════════════════════════════
   views.js — 视图渲染（window.FootprintsViews）
   Task 9 提供：
   - el(tag, className, text)
   - polaroid(photo, { list, tilt, float, size }) → button.pola-btn
   - emptyState(illustrationId, title, text, cta) → .empty-state
   - renderHome(root, { profile, home })：首页长卷 —— 第一章「视差封面 Hero」
     （Task 9）+ 第二章「时光照片墙」（Task 10）+ 第三章「成长的脚印」
     （Task 11）；其余章节（#chapter-badges / #chapter-diaries /
     #chapter-ending）留空占位，由后续任务填充。
   所有文本通过 textContent 写入。
   ═══════════════════════════════════════════════════════════════ */
(function (root) {
  "use strict";

  var SVG_NS = "http://www.w3.org/2000/svg";

  var HERO_CLOUDS = [
    { cls: "hero-cloud cloud-far-1", sym: "cloud", box: "0 0 220 120", distance: 30 },
    { cls: "hero-cloud cloud-far-2", sym: "cloud-wisp", box: "0 0 160 80", distance: 36 },
    { cls: "hero-cloud cloud-mid-1", sym: "cloud", box: "0 0 220 120", distance: 60 },
    { cls: "hero-cloud cloud-mid-2", sym: "cloud-wisp", box: "0 0 160 80", distance: 54 },
    { cls: "hero-plane", sym: "plane", box: "0 0 120 100", distance: 90 },
    { cls: "hero-balloon", sym: "balloon", box: "0 0 120 160", distance: 90 },
    { cls: "hero-cloud cloud-near-1", sym: "cloud", box: "0 0 220 120", distance: -40 },
    { cls: "hero-cloud cloud-near-2", sym: "cloud-wisp", box: "0 0 160 80", distance: -52 }
  ];
  var HERO_STAR_COUNT = 9;
  var HERO_TILTS = [-6, 5, -4, 6, -5];
  var HERO_PARALLAX = [22, 34, 16, 28, 20];
  var HERO_SAMPLES = [
    { sym: "ill-sample-bear", date: "样片", title: "小熊玩伴", tilt: -5, distance: 22 },
    { sym: "ill-sample-sun", date: "样片", title: "晴天太阳", tilt: 5, distance: 30 },
    { sym: "ill-sample-rainbow", date: "样片", title: "雨后彩虹", tilt: -4, distance: 18 }
  ];
  /* 照片墙：倾斜角（符号交替，|tilt| ≤ 4）、各列视差振幅（±40–90 交替） */
  var WALL_TILTS = [-4, 3, -2.5, 4, -3, 2.5];
  var WALL_PARALLAX_DESKTOP = [60, -70, 80, -50];
  var WALL_PARALLAX_MOBILE = [50, -60];
  /* 里程碑小路：测量失败（容器不可见 / 零尺寸）时的降级 S 形路径 */
  var MILE_FALLBACK_VIEWBOX = "0 0 1000 1440";
  var MILE_FALLBACK_D = "M500 12 C500 140 690 160 690 300 C690 440 500 460 500 600 C500 740 310 760 310 900 C310 1040 500 1060 500 1200 C500 1290 560 1340 500 1400";

  function el(tag, className, text) {
    var node = root.document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function svgNode(tag, className, viewBox) {
    var node = root.document.createElementNS(SVG_NS, tag);
    if (className) node.setAttribute("class", className);
    if (viewBox) node.setAttribute("viewBox", viewBox);
    return node;
  }

  function svgUse(symbolId, className, viewBox) {
    var svg = svgNode("svg", className, viewBox);
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    var use = svgNode("use");
    use.setAttribute("href", "#" + symbolId);
    svg.appendChild(use);
    return svg;
  }

  /* 本地日期 YYYY-MM-DD（供 daysTogether 计算陪伴天数） */
  function todayLocal() {
    var now = new Date();
    var month = String(now.getMonth() + 1).padStart(2, "0");
    var day = String(now.getDate()).padStart(2, "0");
    return now.getFullYear() + "-" + month + "-" + day;
  }

  /* ── 拍立得：外层 button.pola-btn（开观片器）+ figure.pola ─────
     photo: { record, mediaId }
     opts: { list="wall", tilt=0, float=false, size } */
  function polaroid(photo, options) {
    var opts = options || {};
    var list = opts.list || "wall";
    var rawTilt = Number(opts.tilt);
    var tilt = isFinite(rawTilt) ? rawTilt : 0;
    var float = !!opts.float;
    var item = photo || {};
    var record = item.record || {};
    var mediaId = item.mediaId ? String(item.mediaId) : "";
    var title = record.title ? String(record.title) : "";
    var L = root.FootprintsLib;
    var dateText = L && typeof L.formatDate === "function"
      ? L.formatDate(record.happened_on)
      : String(record.happened_on || "");

    var btn = el("button", "pola-btn");
    btn.type = "button";
    btn.setAttribute("data-action", "open-lightbox");
    btn.setAttribute("data-list", list);
    btn.setAttribute("data-media-id", mediaId);
    btn.setAttribute("data-record-id", record.id ? String(record.id) : "");
    btn.style.setProperty("--tilt", tilt + "deg");

    var fig = el("figure", "pola");
    fig.style.setProperty("--tilt", tilt + "deg");
    fig.setAttribute("data-tilt", String(tilt));
    if (opts.size !== undefined && opts.size !== null && opts.size !== "") {
      fig.style.setProperty("--pola-w", typeof opts.size === "number" ? opts.size + "px" : String(opts.size));
    }
    if (float) fig.setAttribute("data-float", "8");

    var tape = el("span", "pola-tape");
    tape.setAttribute("aria-hidden", "true");
    fig.appendChild(tape);

    var img = el("img", "pola-img");
    img.setAttribute("alt", title);
    img.setAttribute("data-media-id", mediaId);
    img.setAttribute("data-variant", "thumb");
    img.setAttribute("loading", "lazy");
    img.setAttribute("draggable", "false");
    fig.appendChild(img);

    var cap = el("figcaption", "pola-cap");
    cap.appendChild(el("span", "pola-date", dateText));
    if (title) cap.appendChild(el("span", "pola-title", title));
    fig.appendChild(cap);

    btn.appendChild(fig);
    return btn;
  }

  /* ── 空状态：插画 + 标题 + 文案 + 可选 CTA（元素或元素数组） ──── */
  function emptyState(illustrationId, title, text, cta) {
    var wrap = el("div", "empty-state");
    if (illustrationId) {
      var art = el("div", "empty-art");
      art.setAttribute("aria-hidden", "true");
      /* 允许调用方传 "ill-frame" 或 "#ill-frame" 两种写法 */
      art.appendChild(svgUse(String(illustrationId).replace(/^#/, ""), "empty-art-svg", "0 0 100 100"));
      wrap.appendChild(art);
    }
    if (title) wrap.appendChild(el("h3", "empty-title", title));
    if (text) wrap.appendChild(el("p", "empty-text", text));
    var actions = el("div", "empty-actions");
    if (cta && cta.nodeType === 1) {
      actions.appendChild(cta);
    } else if (Array.isArray(cta)) {
      cta.forEach(function (node) {
        if (node && node.nodeType === 1) actions.appendChild(node);
      });
    }
    if (actions.childNodes.length) wrap.appendChild(actions);
    return wrap;
  }

  /* ── Hero：背景层（太阳 / 视差云与飞行物 / 闪烁星点） ─────────── */
  function buildHeroSky() {
    var sky = el("div", "hero-sky");
    sky.setAttribute("aria-hidden", "true");
    sky.appendChild(el("div", "hero-sun"));
    HERO_CLOUDS.forEach(function (spec) {
      var svg = svgUse(spec.sym, spec.cls, spec.box);
      svg.setAttribute("data-parallax", String(spec.distance));
      sky.appendChild(svg);
    });
    for (var i = 1; i <= HERO_STAR_COUNT; i += 1) {
      sky.appendChild(svgUse("spark", "hero-star twinkle tw-" + i, "0 0 24 24"));
    }
    return sky;
  }

  /* 空态样片拍立得（插画 symbol 代替照片，不可点击） */
  function samplePolaroid(spec) {
    var fig = el("figure", "pola pola-sample");
    fig.style.setProperty("--tilt", spec.tilt + "deg");
    fig.setAttribute("data-tilt", String(spec.tilt));
    fig.setAttribute("data-float", "6");

    var tape = el("span", "pola-tape");
    tape.setAttribute("aria-hidden", "true");
    fig.appendChild(tape);

    var ill = el("div", "pola-ill");
    ill.appendChild(svgUse(spec.sym, "pola-ill-svg", "0 0 100 100"));
    fig.appendChild(ill);

    var cap = el("figcaption", "pola-cap");
    cap.appendChild(el("span", "pola-date", spec.date));
    if (spec.title) cap.appendChild(el("span", "pola-title", spec.title));
    fig.appendChild(cap);
    return fig;
  }

  /* 漂浮拍立得簇：槽位承载视差（data-parallax），内层 figure 承载漂浮
     （data-float）—— 两者绝不同元素（R7） */
  function buildHeroPolaroids(photos) {
    var cluster = el("div", "hero-polaroids");
    if (photos.length) {
      photos.slice(0, 5).forEach(function (photo, index) {
        var slot = el("div", "hero-pola-slot slot-" + (index + 1));
        slot.setAttribute("data-parallax", String(HERO_PARALLAX[index % HERO_PARALLAX.length]));
        slot.appendChild(polaroid(photo, {
          list: "wall",
          tilt: HERO_TILTS[index % HERO_TILTS.length],
          float: true
        }));
        cluster.appendChild(slot);
      });
      return cluster;
    }
    cluster.className = "hero-polaroids hero-polaroids-samples";
    HERO_SAMPLES.forEach(function (spec, index) {
      var slot = el("div", "hero-pola-slot slot-" + (index + 1));
      slot.setAttribute("data-parallax", String(spec.distance));
      slot.appendChild(samplePolaroid(spec));
      cluster.appendChild(slot);
    });
    return cluster;
  }

  /* ── Hero 章节 #chapter-hero ─────────────────────────────────── */
  function buildHero(profile, home) {
    var L = root.FootprintsLib;
    var babyName = profile && profile.baby_name ? String(profile.baby_name).trim() : "";
    var birthDate = profile && profile.birth_date ? String(profile.birth_date) : "";
    var photos = home && Array.isArray(home.photos) ? home.photos : [];
    var dateText = L && typeof L.formatDate === "function" ? L.formatDate(birthDate) : birthDate;
    var days = birthDate && L && typeof L.daysTogether === "function"
      ? L.daysTogether(birthDate, todayLocal())
      : null;

    var hero = el("section", "chapter-hero");
    hero.id = "chapter-hero";
    hero.setAttribute("data-parallax-scope", "");
    hero.appendChild(buildHeroSky());

    var content = el("div", "hero-content");

    var eyebrow = el("p", "eyebrow hero-eyebrow", "footprints · 宝宝成长绘本");
    eyebrow.setAttribute("data-reveal", "");
    content.appendChild(eyebrow);

    var name = el("h1", "hero-name");
    name.setAttribute("data-reveal", "");
    name.appendChild(root.document.createTextNode(babyName || "我们的宝贝"));
    var underline = svgNode("svg", "hero-underline", "0 0 300 28");
    underline.setAttribute("aria-hidden", "true");
    underline.setAttribute("preserveAspectRatio", "none");
    underline.setAttribute("focusable", "false");
    var lineMain = svgNode("path", "hero-underline-main");
    lineMain.setAttribute("d", "M8 19 C 52 7, 104 25, 156 15 S 250 7, 292 17");
    lineMain.setAttribute("data-draw-path", "");
    underline.appendChild(lineMain);
    var lineSub = svgNode("path", "hero-underline-sub");
    lineSub.setAttribute("d", "M30 25 C 92 18, 190 25, 270 21");
    lineSub.setAttribute("data-draw-path", "");
    underline.appendChild(lineSub);
    name.appendChild(underline);
    content.appendChild(name);

    var tagline = el("p", "hero-tagline", babyName ? babyName + "，一步一步长大" : "一步一步，记下你的成长");
    tagline.setAttribute("data-reveal", "");
    content.appendChild(tagline);

    var metaText;
    if (birthDate) {
      metaText = "出生于 " + dateText + (typeof days === "number" ? " · 已陪伴 " + days + " 天" : "");
    } else {
      metaText = "那些细小的第一次，值得被好好保存。";
    }
    var meta = el("p", "hero-meta", metaText);
    meta.setAttribute("data-reveal", "");
    content.appendChild(meta);

    var cta = el("div", "hero-cta");
    cta.setAttribute("data-reveal", "");
    var uploadBtn = el("button", "btn primary", "放一张新照片");
    uploadBtn.type = "button";
    uploadBtn.setAttribute("data-action", "open-upload");
    cta.appendChild(uploadBtn);
    var galleryBtn = el("button", "btn ghost", "翻开相册");
    galleryBtn.type = "button";
    galleryBtn.setAttribute("data-action", "switch-view");
    galleryBtn.setAttribute("data-view", "gallery");
    cta.appendChild(galleryBtn);
    content.appendChild(cta);

    if (!photos.length) {
      content.appendChild(el("p", "hero-samples", "你的第一张照片会贴在这里"));
    }

    hero.appendChild(content);
    hero.appendChild(buildHeroPolaroids(photos));

    var hint = el("div", "scroll-hint");
    hint.setAttribute("data-reveal", "");
    hint.appendChild(el("span", "scroll-hint-text", "往下翻一页"));
    var arrow = svgNode("svg", "scroll-hint-arrow", "0 0 24 24");
    arrow.setAttribute("aria-hidden", "true");
    arrow.setAttribute("focusable", "false");
    var arrowPath = svgNode("path");
    arrowPath.setAttribute("d", "M5.5 9.5 12 16l6.5-6.5");
    arrowPath.setAttribute("fill", "none");
    arrowPath.setAttribute("stroke", "currentColor");
    arrowPath.setAttribute("stroke-width", "2.4");
    arrowPath.setAttribute("stroke-linecap", "round");
    arrowPath.setAttribute("stroke-linejoin", "round");
    arrow.appendChild(arrowPath);
    hint.appendChild(arrow);
    hero.appendChild(hint);

    return hero;
  }

  /* ── 时光照片墙网格：列数按视口（≤720px 两列 / 否则四列），
     轮转分列后空列不渲染。每列 .wall-col 承载 data-parallax（GSAP 只写
     y）与 data-reveal-group（子元素 .pola-btn 错落揭示）；拍立得本身
     不叠 data-float（R7）。data-col-count = 实际渲染列数，供 CSS 收拢稀疏版式。 */
  function buildWallGrid(photos) {
    var L = root.FootprintsLib;
    var narrow = root.matchMedia ? root.matchMedia("(max-width: 720px)") : null;
    var cols = narrow && narrow.matches ? 2 : 4;
    var columns = L.wallColumns(photos, cols);
    var distances = cols === 2 ? WALL_PARALLAX_MOBILE : WALL_PARALLAX_DESKTOP;
    var grid = el("div", "wall-grid");
    var rendered = 0;

    columns.forEach(function (items, colIndex) {
      if (!items.length) return;
      rendered += 1;
      var column = el("div", "wall-col");
      column.setAttribute("data-parallax", String(distances[colIndex % distances.length]));
      column.setAttribute("data-reveal-group", "");
      items.forEach(function (photo, rowIndex) {
        column.appendChild(polaroid(photo, {
          list: "wall",
          tilt: WALL_TILTS[(colIndex + rowIndex) % WALL_TILTS.length],
          float: false
        }));
      });
      grid.appendChild(column);
    });

    grid.setAttribute("data-col-count", String(rendered));
    return grid;
  }

  /* ── 时光照片墙章节 #chapter-wall ─────────────────────────────── */
  function buildWall(home) {
    var photos = home && Array.isArray(home.photos) ? home.photos : [];
    var section = el("section", "home-section");
    section.id = "chapter-wall";

    var head = el("header", "section-head");
    var copy = el("div", "section-head-copy");
    copy.appendChild(el("p", "eyebrow section-eyebrow", "PHOTO WALL"));
    copy.appendChild(el("h2", "section-title", "时光照片墙"));
    var sub = el("p", "section-sub", "把日子一张张贴起来");
    sub.setAttribute("data-reveal", "");
    copy.appendChild(sub);
    head.appendChild(copy);

    var more = el("button", "btn ghost", "查看全部");
    more.type = "button";
    more.setAttribute("data-action", "switch-view");
    more.setAttribute("data-view", "gallery");
    head.appendChild(more);
    section.appendChild(head);

    if (photos.length) {
      section.appendChild(buildWallGrid(photos));
      return section;
    }

    var cta = el("button", "btn primary", "放一张新照片");
    cta.type = "button";
    cta.setAttribute("data-action", "open-upload");
    var empty = emptyState(
      "#ill-frame",
      "第一张照片，等你来贴",
      "挑一张最想记住的照片贴上来，这面墙就开始有故事了。",
      cta
    );
    empty.classList.add("wall-empty");
    empty.setAttribute("data-reveal", "");
    section.appendChild(empty);
    return section;
  }

  /* ── 成长的脚印（里程碑）：单张卡片 ─────────────────────────────
     record: { id, kind, title, content, happened_on, tags, media_paths }
     index 决定左右交错（偶数 .left / 奇数 .right）；轻微倾斜终态由
     CSS（.mile-card.left/.right 的 rotate ±1.2deg）承担，不写 inline。 */
  function buildMileCard(record, index, birthDate) {
    var L = root.FootprintsLib;
    var rec = record || {};
    var card = el("article", "mile-card " + (index % 2 === 0 ? "left" : "right"));

    var head = el("header", "mile-head");
    var badge = el("span", "mile-badge");
    badge.setAttribute("aria-hidden", "true");
    badge.appendChild(svgUse("badge-star", "mile-badge-svg", "0 0 48 48"));
    head.appendChild(badge);

    var age = L && typeof L.monthAge === "function" ? L.monthAge(birthDate, rec.happened_on) : "";
    if (age) head.appendChild(el("span", "mile-age", age));

    var dateText = L && typeof L.formatDate === "function"
      ? L.formatDate(rec.happened_on)
      : String(rec.happened_on || "");
    var date = el("time", "mile-date", dateText);
    if (rec.happened_on) date.setAttribute("datetime", String(rec.happened_on).slice(0, 10));
    head.appendChild(date);
    card.appendChild(head);

    card.appendChild(el("h3", "mile-title", rec.title ? String(rec.title) : "里程碑"));

    var content = rec.content ? String(rec.content).trim() : "";
    if (content) card.appendChild(el("p", "mile-body", content));

    var tags = Array.isArray(rec.tags) ? rec.tags : [];
    var cleanTags = tags.map(function (tag) { return String(tag === undefined || tag === null ? "" : tag).trim(); })
      .filter(Boolean);
    if (cleanTags.length) {
      var tagList = el("div", "mile-tags");
      cleanTags.forEach(function (tag) {
        tagList.appendChild(el("span", "tag", tag));
      });
      card.appendChild(tagList);
    }
    return card;
  }

  /* 里程碑小路 SVG 骨架（几何在挂载后由 buildMilePath 按实测布局生成） */
  function buildMilePathSvg() {
    var svg = svgNode("svg", "mile-path", MILE_FALLBACK_VIEWBOX);
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.setAttribute("preserveAspectRatio", "none");
    var path = svgNode("path", "mile-path-line");
    path.setAttribute("d", MILE_FALLBACK_D);
    path.setAttribute("data-draw-path", "");
    svg.appendChild(path);
    return svg;
  }

  /* 挂载后按卡片实际位置生成 S 形小路：
     每个卡片行，小路摆到卡片对侧的空半区（行中）；行间缝隙回到中线。
     1 个用户单位 = 1 CSS 像素，viewBox 与容器同尺寸（preserveAspectRatio
     none 只用于字体加载后高度微变的拉伸兜底）。 */
  function buildMilePath(section) {
    if (!section || typeof section.querySelector !== "function") return;
    var wrap = section.querySelector(".mile-path-wrap");
    if (!wrap) return;
    var svg = wrap.querySelector(".mile-path");
    var cardsEl = wrap.querySelector(".mile-cards");
    var line = svg ? svg.querySelector(".mile-path-line") : null;
    if (!svg || !cardsEl || !line) return;
    var cards = Array.prototype.slice.call(cardsEl.children);
    if (!cards.length) return;

    var wrapRect = wrap.getBoundingClientRect();
    var width = Math.round(wrapRect.width);
    var height = Math.round(wrapRect.height);
    if (!(width > 0) || !(height > 0)) return; /* 容器不可见：保留降级路径 */

    var centerX = width / 2;
    var amp = Math.min(196, Math.max(48, width * 0.19));
    if (amp > centerX - 16) amp = Math.max(24, centerX - 16);

    var rows = cards.map(function (card) {
      var r = card.getBoundingClientRect();
      return { top: r.top - wrapRect.top, bottom: r.bottom - wrapRect.top };
    });

    var lastRow = rows[rows.length - 1];
    var endY = lastRow.bottom + 36;
    var nextEl = wrap.querySelector(".mile-next");
    if (nextEl) {
      var nextTop = nextEl.getBoundingClientRect().top - wrapRect.top;
      if (nextTop > lastRow.bottom) endY = nextTop + 8; /* 小路终点落在末尾节点上沿内侧、星标正上方 */
    }
    endY = Math.min(height - 10, endY);

    var points = [{ x: centerX, y: 12 }];
    rows.forEach(function (row, i) {
      /* 偶数行卡片在左 → 小路摆右；奇数行反之 */
      var dir = i % 2 === 0 ? 1 : -1;
      points.push({ x: centerX + dir * amp, y: (row.top + row.bottom) / 2 });
      if (i < rows.length - 1) points.push({ x: centerX, y: (row.bottom + rows[i + 1].top) / 2 });
    });
    var lastCenter = points[points.length - 1].y;
    points.push({ x: centerX, y: Math.min(height - 8, Math.max(endY, lastCenter + 40)) });

    function n(value) { return Math.round(value * 10) / 10; }
    var d = "M" + n(points[0].x) + " " + n(points[0].y);
    for (var k = 1; k < points.length; k += 1) {
      var a = points[k - 1];
      var b = points[k];
      var ctrl = (b.y - a.y) * 0.56;
      d += " C" + n(a.x) + " " + n(a.y + ctrl) + " " + n(b.x) + " " + n(b.y - ctrl) + " " + n(b.x) + " " + n(b.y);
    }

    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    line.setAttribute("d", d);
  }

  /* ── 成长的脚印（里程碑）章节 #chapter-milestones ─────────────── */
  function buildMilestones(profile, home) {
    var milestones = home && Array.isArray(home.milestones) ? home.milestones : [];
    var birthDate = profile && profile.birth_date ? String(profile.birth_date) : "";
    var section = el("section", "home-section");
    section.id = "chapter-milestones";

    var head = el("header", "section-head");
    var copy = el("div", "section-head-copy");
    copy.appendChild(el("p", "eyebrow section-eyebrow", "MILESTONES"));
    copy.appendChild(el("h2", "section-title", "成长的脚印"));
    var sub = el("p", "section-sub", "第一次翻身、第一声妈妈，都值得被记住");
    sub.setAttribute("data-reveal", "");
    copy.appendChild(sub);
    head.appendChild(copy);
    section.appendChild(head);

    function milestoneCta() {
      var btn = el("button", "btn primary", "记录里程碑");
      btn.type = "button";
      btn.setAttribute("data-action", "open-editor");
      btn.setAttribute("data-kind", "milestone");
      return btn;
    }

    if (milestones.length) {
      var wrap = el("div", "mile-path-wrap");
      wrap.appendChild(buildMilePathSvg());

      /* reveal 组只包卡片（直接子元素 = 卡片），SVG 小路与末尾节点不在组内，
         避免同一元素被 data-reveal-group 与 data-reveal 重复接管 */
      var cardsEl = el("div", "mile-cards");
      cardsEl.setAttribute("data-reveal-group", "");
      milestones.forEach(function (record, index) {
        cardsEl.appendChild(buildMileCard(record, index, birthDate));
      });
      wrap.appendChild(cardsEl);

      var next = el("div", "mile-next");
      next.setAttribute("data-reveal", "");
      next.appendChild(svgUse("spark", "mile-next-star", "0 0 24 24"));
      next.appendChild(el("p", "mile-next-text", "下一次第一次，正在路上…"));
      next.appendChild(milestoneCta());
      wrap.appendChild(next);

      section.appendChild(wrap);
      return section;
    }

    var empty = emptyState("#ill-footsteps", "还没有里程碑", "记录下第一个第一次吧", milestoneCta());
    empty.classList.add("mile-empty");
    empty.setAttribute("data-reveal", "");
    section.appendChild(empty);
    return section;
  }

  /* ── 首页渲染入口：#chapter-hero + #chapter-wall + #chapter-milestones
     + 后续章节占位 ──────────────────────────────────────────────── */
  var PLACEHOLDER_CHAPTERS = ["chapter-badges", "chapter-diaries", "chapter-ending"];

  function renderHome(rootEl, model) {
    if (!rootEl) return;
    var data = model || {};
    rootEl.textContent = "";

    rootEl.appendChild(buildHero(data.profile, data.home));
    rootEl.appendChild(buildWall(data.home));
    /* 里程碑章节挂载后再按实测布局生成小路几何 */
    var milestonesEl = buildMilestones(data.profile, data.home);
    rootEl.appendChild(milestonesEl);
    buildMilePath(milestonesEl);

    /* 后续任务填充：徽章 / 睡前故事 / 结尾（Task 12） */
    PLACEHOLDER_CHAPTERS.forEach(function (id) {
      var section = el("section", "chapter-placeholder");
      section.id = id;
      section.setAttribute("data-placeholder", "true");
      section.appendChild(root.document.createComment(" 后续任务填充 "));
      rootEl.appendChild(section);
    });
  }

  root.FootprintsViews = root.FootprintsViews || {};
  root.FootprintsViews.el = el;
  root.FootprintsViews.polaroid = polaroid;
  root.FootprintsViews.emptyState = emptyState;
  root.FootprintsViews.renderHome = renderHome;
})(typeof window !== "undefined" ? window : globalThis);
