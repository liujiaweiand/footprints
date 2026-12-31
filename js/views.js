/* ═══════════════════════════════════════════════════════════════
   views.js — 视图渲染（window.FootprintsViews）
   Task 9 提供：
   - el(tag, className, text)
   - polaroid(photo, { list, tilt, float, size, shape, feature }) → button.pola-btn
   - emptyState(illustrationId, title, text, cta) → .empty-state
   - renderHome(root, { profile, home })：首页长卷六章 —— 第一章「视差
     封面 Hero」（Task 9）+ 第二章「时光照片墙」（Task 10）+ 第三章
     「成长的脚印」（Task 11）+ 第四章「成长徽章」+ 第五章「睡前故事」
     + 第六章「结尾」与页脚（Task 12）。
   Task 13 提供：
   - renderGallery(rootEl, model)：
     相册页 —— 照片集总览（.collection-grid + .tag-stack 拍立得堆叠卡）
     与集合内照片墙（.gallery-collection-bar 返回条 + 跨多月时的月份
     筛选 .month-chips + .gallery-wall/.gallery-col（按视口 4/3/2 列）
     + 加载更多 + 空状态）。
   Task 14 提供：
   - renderTimeline(rootEl, { groups, profile })：
     时间轴页「成长小路」—— 视图头部（成长时间轴 + 记录里程碑）+
     月份缎带 .tl-month + 蜿蜒小路 .tl-path（居中虚线、左右交替
     .tl-item、类型色节点 .tl-node、纸卡 .tl-card、最多 4 张缩略图
     .tl-thumbs）+ 空状态。
   Task 15 提供：
   - renderDiary(rootEl, { diaries, profile })：
     日记页「绘本手账」—— 视图头部（成长日记 + 写一篇）+ 单列纸页
     .diary-list（直接子元素 = .diary-entry：复用首页睡前故事的
     .diary-page 纸卡 / 纸纹横线 / 纸胶带 / 日期印章 / 月龄 chip，
     另加正文 .diary-body、全部照片缩略图
     .tl-thumbs）+ 空状态。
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
  /* 相册手账墙：更活泼的倾斜角序列，大图只保留约一半倾斜免得太斜 */
  var GALLERY_TILTS = [-3.8, 2.6, -2.2, 3.4, -2.8, 1.8, -3.4, 2.2, -1.8, 3.0];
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
     opts: { list="wall", tilt=0, float=false, size, shape, feature }
     shape: "square"(默认) / "portrait" / "landscape"；feature 在按钮上写
     data-feature，由 CSS 横向放大成大图。照片包进 .pola-photo 裁切框，
     供滚动视差在框内缩放/位移。 */
  function polaroid(photo, options) {
    var opts = options || {};
    var list = opts.list || "wall";
    var rawTilt = Number(opts.tilt);
    var tilt = isFinite(rawTilt) ? rawTilt : 0;
    var float = !!opts.float;
    var shape = opts.shape === "portrait" || opts.shape === "landscape" ? opts.shape : "square";
    var feature = !!opts.feature;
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
    if (mediaId) btn.setAttribute("data-flip-id", "pola-" + mediaId);
    btn.setAttribute("data-record-id", record.id ? String(record.id) : "");
    if (feature) btn.setAttribute("data-feature", "1");
    btn.style.setProperty("--tilt", tilt + "deg");

    var fig = el("figure", "pola");
    fig.style.setProperty("--tilt", tilt + "deg");
    fig.setAttribute("data-tilt", String(tilt));
    fig.setAttribute("data-shape", shape);
    if (opts.size !== undefined && opts.size !== null && opts.size !== "") {
      fig.style.setProperty("--pola-w", typeof opts.size === "number" ? opts.size + "px" : String(opts.size));
    }
    if (float) fig.setAttribute("data-float", "8");

    var tape = el("span", "pola-tape");
    tape.setAttribute("aria-hidden", "true");
    fig.appendChild(tape);

    var img = el("img");
    img.setAttribute("alt", title);
    img.setAttribute("data-media-id", mediaId);
    img.setAttribute("data-variant", "thumb");
    img.setAttribute("loading", "lazy");
    img.setAttribute("draggable", "false");
    var frame = el("span", "pola-photo");
    frame.appendChild(img);
    fig.appendChild(frame);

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
    if (actions.children.length) wrap.appendChild(actions);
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
      sky.appendChild(svgUse("spark", "hero-star tw-" + i, "0 0 24 24"));
    }
    sky.appendChild(el("span", "hero-meteor"));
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
    eyebrow.setAttribute("data-hero-enter", "");
    content.appendChild(eyebrow);

    var name = el("h1", "hero-name");
    name.setAttribute("data-hero-enter", "");
    var nameText = el("span", "hero-name-text", babyName || "我们的宝贝");
    name.appendChild(nameText);
    var underline = svgNode("svg", "hero-underline", "0 0 300 28");
    underline.setAttribute("aria-hidden", "true");
    underline.setAttribute("preserveAspectRatio", "none");
    underline.setAttribute("focusable", "false");
    var lineMain = svgNode("path", "hero-underline-main");
    lineMain.setAttribute("d", "M8 19 C 52 7, 104 25, 156 15 S 250 7, 292 17");
    lineMain.setAttribute("data-hero-draw", "");
    underline.appendChild(lineMain);
    var lineSub = svgNode("path", "hero-underline-sub");
    lineSub.setAttribute("d", "M30 25 C 92 18, 190 25, 270 21");
    lineSub.setAttribute("data-hero-draw", "");
    underline.appendChild(lineSub);
    name.appendChild(underline);
    content.appendChild(name);

    var tagline = el("p", "hero-tagline", babyName ? babyName + "，一步一步长大" : "一步一步，记下你的成长");
    tagline.setAttribute("data-hero-enter", "");
    content.appendChild(tagline);

    var metaText;
    if (birthDate) {
      metaText = "出生于 " + dateText + (typeof days === "number" ? " · 已陪伴 " + days + " 天" : "");
    } else {
      metaText = "那些细小的第一次，值得被好好保存。";
    }
    var meta = el("p", "hero-meta", metaText);
    meta.setAttribute("data-hero-enter", "");
    content.appendChild(meta);

    var cta = el("div", "hero-cta");
    cta.setAttribute("data-hero-enter", "");
    var uploadBtn = el("button", "btn primary", "贴一张新照片");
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
      var samples = el("p", "hero-samples", "你的第一张照片会贴在这里");
      samples.setAttribute("data-hero-enter", "");
      content.appendChild(samples);
    }

    hero.appendChild(content);
    hero.appendChild(buildHeroPolaroids(photos));

    var hint = el("div", "scroll-hint");
    hint.setAttribute("data-hero-enter", "");
    hint.appendChild(el("span", "", "往下翻一页"));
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

  /* ── 时光照片墙网格：列数按视口（≤720px 两列 / 否则四列），按
     wallCardMeta 的预估高度用 masonryColumns 贪心均衡分列（空列不渲染）。
     每列 .wall-col 承载 data-parallax（GSAP 只写 y）与 data-reveal-group
     （子元素 .pola-btn 错落揭示）；拍立得本身不叠 data-float（R7）。
     data-col-count = 实际渲染列数，供 CSS 收拢稀疏版式。
     options.motion=false（WebGL 模式的隐藏降级墙）时不挂视差 / 揭示标记。 */
  function buildWallGrid(photos, options) {
    var opts = options || {};
    var motion = opts.motion !== false;
    var L = root.FootprintsLib;
    var narrow = root.matchMedia ? root.matchMedia("(max-width: 720px)") : null;
    var cols = narrow && narrow.matches ? 2 : 4;
    var cards = photos.map(function (photo, index) {
      return { photo: photo, meta: L.wallCardMeta(index) };
    });
    var weights = cards.map(function (card) { return card.meta.weight; });
    var columns = L.masonryColumns(cards, cols, weights);
    var distances = cols === 2 ? WALL_PARALLAX_MOBILE : WALL_PARALLAX_DESKTOP;
    var grid = el("div", "wall-grid");
    var rendered = 0;

    columns.forEach(function (items, colIndex) {
      if (!items.length) return;
      rendered += 1;
      var column = el("div", "wall-col");
      if (motion) {
        column.setAttribute("data-parallax", String(distances[colIndex % distances.length]));
        column.setAttribute("data-reveal-group", "sticker");
      }
      items.forEach(function (card, rowIndex) {
        column.appendChild(polaroid(card.photo, {
          list: "wall",
          tilt: WALL_TILTS[(colIndex + rowIndex) % WALL_TILTS.length],
          shape: card.meta.shape,
          feature: card.meta.feature,
          float: false
        }));
      });
      grid.appendChild(column);
    });

    grid.setAttribute("data-col-count", String(rendered));
    return grid;
  }

  /* ── WebGL 照片墙舞台：全幅 sticky 视口（canvas + 加载层 + 进度 / 提示 +
     终点引导），真实绘制与交互由 js/wall3d.js 接管；降级 DOM 拼贴墙与
     读屏按钮列表仍留在同一章节内，WebGL 失败 / 减弱动效时直接展示。 ── */
  function buildWall3DStage() {
    var wrap = el("div", "wall3d");
    wrap.setAttribute("data-wall3d-root", "");

    var viewport = el("div", "wall3d-viewport");
    viewport.setAttribute("data-wall3d-viewport", "");

    var canvas = el("canvas", "wall3d-canvas");
    canvas.id = "wall3dCanvas";
    canvas.setAttribute("aria-hidden", "true");
    viewport.appendChild(canvas);

    var vignette = el("div", "wall3d-vignette");
    vignette.setAttribute("aria-hidden", "true");
    viewport.appendChild(vignette);
    var grain = el("div", "wall3d-grain");
    grain.setAttribute("aria-hidden", "true");
    viewport.appendChild(grain);

    var loader = el("div", "wall3d-loader");
    loader.setAttribute("data-wall3d-loader", "");
    loader.setAttribute("role", "status");
    var loaderCard = el("div", "wall3d-loader-card");
    var spark = el("span", "wall3d-loader-spark");
    spark.setAttribute("aria-hidden", "true");
    loaderCard.appendChild(spark);
    var loaderText = el("p", "wall3d-loader-text", "正在布置照片墙…");
    loaderText.setAttribute("data-wall3d-loader-text", "");
    loaderCard.appendChild(loaderText);
    loader.appendChild(loaderCard);
    viewport.appendChild(loader);

    var hud = el("div", "wall3d-hud");
    var progress = el("div", "wall3d-progress");
    progress.setAttribute("aria-hidden", "true");
    var fill = el("span", "");
    fill.setAttribute("data-wall3d-progress", "");
    progress.appendChild(fill);
    hud.appendChild(progress);
    var hint = el("p", "wall3d-hint");
    hint.setAttribute("data-wall3d-hint", "");
    var arrow = el("span", "wall3d-hint-arrow");
    arrow.setAttribute("aria-hidden", "true");
    hint.appendChild(arrow);
    hint.appendChild(el("span", "", "向下滑动 · 左右轻扫看视差"));
    hud.appendChild(hint);
    viewport.appendChild(hud);

    var finale = el("div", "wall3d-finale");
    finale.setAttribute("data-wall3d-finale", "");
    finale.setAttribute("aria-hidden", "true");
    finale.appendChild(el("p", "wall3d-finale-eyebrow", "PHOTO WALL"));
    finale.appendChild(el("p", "wall3d-finale-text", "轻点照片，翻开它的故事"));
    var more = el("button", "btn wall3d-more", "翻开相册");
    more.type = "button";
    more.setAttribute("data-action", "switch-view");
    more.setAttribute("data-view", "gallery");
    finale.appendChild(more);
    viewport.appendChild(finale);

    wrap.appendChild(viewport);
    return wrap;
  }

  function buildWallA11y(photos) {
    var L = root.FootprintsLib;
    var list = el("ul", "wall3d-a11y");
    list.setAttribute("aria-label", "照片墙照片列表");
    photos.forEach(function (photo, index) {
      var item = photo || {};
      var record = item.record || {};
      var mediaId = item.mediaId ? String(item.mediaId) : "";
      var li = el("li", "");
      var btn = el("button", "wall3d-a11y-btn");
      btn.type = "button";
      btn.setAttribute("data-action", "open-lightbox");
      btn.setAttribute("data-list", "wall");
      btn.setAttribute("data-media-id", mediaId);
      btn.setAttribute("data-record-id", record.id ? String(record.id) : "");
      btn.setAttribute("data-wall3d-index", String(index));
      var title = record.title ? String(record.title) : "成长照片";
      var dateText = L && typeof L.formatDate === "function" ? L.formatDate(record.happened_on) : String(record.happened_on || "");
      btn.textContent = "打开照片：" + title + (dateText && dateText !== "—" ? "（" + dateText + "）" : "");
      li.appendChild(btn);
      list.appendChild(li);
    });
    return list;
  }

  /* ── 时光照片墙章节 #chapter-wall ─────────────────────────────── */
  function buildWall(home, options) {
    var opts = options || {};
    var photos = home && Array.isArray(home.photos) ? home.photos : [];
    var section = el("section", "home-section");
    section.id = "chapter-wall";

    var head = el("header", "section-head");
    var copy = el("div", "section-head-copy");
    copy.setAttribute("data-reveal", "slideLeft");
    copy.appendChild(el("p", "eyebrow section-eyebrow", "PHOTO WALL"));
    var titleEl = el("h2", "section-title", "时光照片墙");
    titleEl.setAttribute("data-split", "");
    copy.appendChild(titleEl);
    copy.appendChild(el("p", "section-sub", "把日子一张张贴起来"));
    head.appendChild(copy);

    var more = el("button", "btn ghost", "查看全部");
    more.type = "button";
    more.setAttribute("data-reveal", "slideRight");
    more.setAttribute("data-action", "switch-view");
    more.setAttribute("data-view", "gallery");
    head.appendChild(more);
    section.appendChild(head);

    if (photos.length) {
      if (opts.wall3d) {
        section.setAttribute("data-wall3d", "1");
        section.appendChild(buildWall3DStage());
        var fallback = el("div", "wall-fallback");
        fallback.appendChild(buildWallGrid(photos, { motion: false }));
        section.appendChild(fallback);
        section.appendChild(buildWallA11y(photos));
      } else {
        section.appendChild(buildWallGrid(photos));
      }
      return section;
    }

    var cta = el("button", "btn primary", "贴一张新照片");
    cta.type = "button";
    cta.setAttribute("data-action", "open-upload");
    var empty = emptyState(
      "#ill-frame",
      "第一张照片，等你来贴",
      "挑一张最想记住的照片贴上来，这面墙就开始有故事了。",
      cta
    );
    empty.classList.add("wall-empty");
    empty.setAttribute("data-reveal", "pop");
    section.appendChild(empty);
    return section;
  }

  /* ── 成长的脚印（里程碑）：单张卡片 ─────────────────────────────
     record: { id, kind, title, content, happened_on, media_paths }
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

  /* 「记录里程碑」主按钮：首页里程碑章节空态 / 末尾节点与时间轴头部共用 */
  function milestoneCta() {
    var btn = el("button", "btn primary", "记录里程碑");
    btn.type = "button";
    btn.setAttribute("data-action", "open-editor");
    btn.setAttribute("data-kind", "milestone");
    return btn;
  }

  /* 「写一篇」主按钮：首页睡前故事与日记页头部 / 空态共用 */
  function diaryCta() {
    var btn = el("button", "btn primary", "写一篇");
    btn.type = "button";
    btn.setAttribute("data-action", "open-editor");
    btn.setAttribute("data-kind", "diary");
    return btn;
  }

  /* 「今晚讲故事」次按钮：首页睡前故事章与日记页头部 / 空态共用 */
  function storyCta() {
    var btn = el("button", "btn ghost", "今晚讲故事");
    btn.type = "button";
    btn.setAttribute("data-action", "ai-story");
    return btn;
  }

  /* ── 成长的脚印（里程碑）章节 #chapter-milestones ─────────────── */
  function buildMilestones(profile, home) {
    var milestones = home && Array.isArray(home.milestones) ? home.milestones : [];
    var birthDate = profile && profile.birth_date ? String(profile.birth_date) : "";
    var section = el("section", "home-section");
    section.id = "chapter-milestones";

    var head = el("header", "section-head");
    var copy = el("div", "section-head-copy");
    copy.setAttribute("data-reveal", "slideLeft");
    copy.appendChild(el("p", "eyebrow section-eyebrow", "MILESTONES"));
    var titleEl = el("h2", "section-title", "成长的脚印");
    titleEl.setAttribute("data-split", "");
    copy.appendChild(titleEl);
    copy.appendChild(el("p", "section-sub", "第一次翻身、第一声妈妈，都值得被记住"));
    head.appendChild(copy);
    section.appendChild(head);

    if (milestones.length) {
      var wrap = el("div", "mile-path-wrap");
      wrap.appendChild(buildMilePathSvg());

      /* reveal 组只包卡片（直接子元素 = 卡片），SVG 小路与末尾节点不在组内，
         避免同一元素被 data-reveal-group 与 data-reveal 重复接管 */
      var cardsEl = el("div", "mile-cards");
      cardsEl.setAttribute("data-reveal-group", "sticker");
      milestones.forEach(function (record, index) {
        cardsEl.appendChild(buildMileCard(record, index, birthDate));
      });
      wrap.appendChild(cardsEl);

      var next = el("div", "mile-next");
      next.setAttribute("data-reveal", "pop");
      next.appendChild(svgUse("spark", "mile-next-star", "0 0 24 24"));
      next.appendChild(el("p", "mile-next-text", "下一次第一次，正在路上…"));
      next.appendChild(milestoneCta());
      wrap.appendChild(next);

      section.appendChild(wrap);
      return section;
    }

    var empty = emptyState("#ill-footsteps", "还没有里程碑", "记录下第一个第一次吧", milestoneCta());
    empty.classList.add("mile-empty");
    empty.setAttribute("data-reveal", "pop");
    section.appendChild(empty);
    return section;
  }

  /* ── 成长徽章（统计贴纸）章节 #chapter-badges ───────────────────
     4 枚贴纸徽章：成长记录 / 第一次 / 照片 / 陪伴天数。第 4 枚数值 =
     L.daysTogether(profile.birth_date, todayLocal())；结果为 null（无
     生日或不合法）时整枚不渲染，行上 data-count="3" 供 CSS 换三列。 */
  var BADGE_ICON_BOX = "0 0 48 48";
  var BADGE_DEFS = [
    { key: "records", cls: "badge-records", sym: "badge-book", label: "成长记录" },
    { key: "milestones", cls: "badge-milestones", sym: "badge-star", label: "第一次" },
    { key: "photos", cls: "badge-photos", sym: "badge-camera", label: "照片" },
    { key: "days", cls: "badge-days", sym: "badge-heart", label: "陪伴天数" }
  ];

  /* 统计值规整为非负整数（脏数据不显示 NaN） */
  function statCount(value) {
    var n = Number(value);
    if (!isFinite(n) || n < 0) return 0;
    return Math.round(n);
  }

  /* 单枚徽章：图标圆盘 + 大数字（data-countup 由 wireMotion 接管滚动计数）
     + 标签。静止微倾由 CSS nth-child rotate 承担，不写 inline。 */
  function buildStatBadge(def, value) {
    var count = statCount(value);
    var badge = el("div", "stat-badge " + def.cls);

    var icon = el("span", "stat-icon");
    icon.setAttribute("aria-hidden", "true");
    icon.appendChild(svgUse(def.sym, "stat-icon-svg", BADGE_ICON_BOX));
    badge.appendChild(icon);

    var num = el("span", "stat-num", String(count));
    num.setAttribute("data-countup", String(count));
    badge.appendChild(num);

    badge.appendChild(el("span", "stat-label", def.label));
    return badge;
  }

  function buildBadges(profile, home) {
    var L = root.FootprintsLib;
    var stats = home && home.stats ? home.stats : {};
    var birthDate = profile && profile.birth_date ? String(profile.birth_date) : "";
    var days = L && typeof L.daysTogether === "function"
      ? L.daysTogether(birthDate, todayLocal())
      : null;
    var values = {
      records: stats.records,
      milestones: stats.milestones,
      photos: stats.photos,
      days: days
    };

    var section = el("section", "home-section");
    section.id = "chapter-badges";

    var head = el("header", "section-head section-head-center");
    var copy = el("div", "section-head-copy");
    copy.setAttribute("data-reveal", "slideLeft");
    copy.appendChild(el("p", "eyebrow section-eyebrow", "LITTLE STATS"));
    var titleEl = el("h2", "section-title", "成长徽章");
    titleEl.setAttribute("data-split", "");
    copy.appendChild(titleEl);
    copy.appendChild(el("p", "section-sub", "每一个数字，都是长大的印记"));
    head.appendChild(copy);
    section.appendChild(head);

    var row = el("div", "badge-row");
    row.setAttribute("data-reveal-group", "pop");
    var rendered = 0;
    BADGE_DEFS.forEach(function (def) {
      if (def.key === "days" && (days === null || days === undefined)) return;
      row.appendChild(buildStatBadge(def, values[def.key]));
      rendered += 1;
    });
    row.setAttribute("data-count", String(rendered));
    section.appendChild(row);
    return section;
  }

  /* ── 睡前故事（日记摘录）章节 #chapter-diaries ──────────────────
     最新 1–2 篇日记渲染成绘本页：.paper-card 纸卡 + .paper-lines 淡横线
     纸纹（行高 28px 与横线对齐）+ 角落纸胶带 + 日期印章 + 可选月龄
     chip + 文楷标题 + 3 行节选；空态用 #ill-book 书本插画。 */
  function buildDiaryCard(record, birthDate) {
    var L = root.FootprintsLib;
    var rec = record || {};
    var card = el("article", "diary-page paper-card paper-lines");

    var tape = el("span", "diary-tape");
    tape.setAttribute("aria-hidden", "true");
    card.appendChild(tape);

    var head = el("header", "diary-head");
    var dateText = L && typeof L.formatDate === "function"
      ? L.formatDate(rec.happened_on)
      : String(rec.happened_on || "");
    head.appendChild(el("span", "diary-stamp", dateText));

    var age = L && typeof L.monthAge === "function" ? L.monthAge(birthDate, rec.happened_on) : "";
    if (age) head.appendChild(el("span", "diary-age", age));
    card.appendChild(head);

    card.appendChild(el("h3", "diary-title", rec.title ? String(rec.title) : "无题"));

    var content = rec.content ? String(rec.content).trim() : "";
    if (content) card.appendChild(el("p", "diary-excerpt", content));
    return card;
  }

  function buildDiaries(profile, home) {
    var diaries = home && Array.isArray(home.diaries) ? home.diaries.slice(0, 2) : [];
    var birthDate = profile && profile.birth_date ? String(profile.birth_date) : "";
    var section = el("section", "home-section");
    section.id = "chapter-diaries";

    var head = el("header", "section-head");
    var copy = el("div", "section-head-copy");
    copy.setAttribute("data-reveal", "slideLeft");
    copy.appendChild(el("p", "eyebrow section-eyebrow", "BEDTIME STORIES"));
    var titleEl = el("h2", "section-title", "睡前故事");
    titleEl.setAttribute("data-split", "");
    copy.appendChild(titleEl);
    copy.appendChild(el("p", "section-sub", "那些今天的碎碎念"));
    head.appendChild(copy);

    var all = el("button", "btn ghost", "全部日记");
    all.type = "button";
    all.setAttribute("data-reveal", "slideRight");
    all.setAttribute("data-action", "switch-view");
    all.setAttribute("data-view", "diary");
    head.appendChild(all);
    section.appendChild(head);

    if (diaries.length) {
      var grid = el("div", "diary-preview-grid");
      grid.setAttribute("data-reveal-group", "sticker");
      grid.setAttribute("data-count", String(diaries.length));
      diaries.forEach(function (record) {
        grid.appendChild(buildDiaryCard(record, birthDate));
      });
      section.appendChild(grid);

      var actions = el("div", "diary-actions");
      actions.setAttribute("data-reveal", "pop");
      actions.appendChild(diaryCta());
      actions.appendChild(storyCta());
      section.appendChild(actions);
      return section;
    }

    var empty = emptyState(
      "#ill-book",
      "还没有日记",
      "今天发生了什么值得记住的小事？",
      [diaryCta(), storyCta()]
    );
    empty.classList.add("diary-empty");
    empty.setAttribute("data-reveal", "pop");
    section.appendChild(empty);
    return section;
  }

  /* ── 结尾章节 #chapter-ending + 页脚 .site-footer ───────────────
     彩虹（小视差）在后、山丘景带（小视差）在前，均只挂 data-parallax，
     不叠 data-float / data-reveal（R7）。视差目标 svg 的父元素 =
     .ending-scene，即两者的滚动触发器。 */
  function buildEnding() {
    var section = el("section", "home-ending");
    section.id = "chapter-ending";

    var main = el("div", "ending-main");
    main.appendChild(el("p", "eyebrow ending-eyebrow", "TO BE CONTINUED"));

    var line = el("h2", "ending-line", "把今天，贴进绘本里");
    line.setAttribute("data-reveal", "pop");
    main.appendChild(line);

    var cta = el("div", "ending-cta");
    cta.setAttribute("data-reveal", "pop");
    var btn = el("button", "btn primary", "贴一张新照片");
    btn.type = "button";
    btn.setAttribute("data-action", "open-upload");
    cta.appendChild(btn);
    main.appendChild(cta);
    section.appendChild(main);

    var scene = el("div", "ending-scene");
    scene.setAttribute("aria-hidden", "true");
    var rainbow = svgUse("rainbow", "ending-rainbow", "0 0 240 150");
    rainbow.setAttribute("data-parallax", "20");
    scene.appendChild(rainbow);
    var hills = svgUse("hills-footer", "ending-hills", "0 0 1440 320");
    hills.setAttribute("preserveAspectRatio", "xMidYMax slice");
    hills.setAttribute("data-parallax", "32");
    scene.appendChild(hills);
    section.appendChild(scene);

    section.appendChild(el(
      "footer",
      "site-footer",
      "footprints · 一步一步，记下你的成长。仅登录用户可见，搜索引擎不收录。"
    ));
    return section;
  }

  /* ═══════════════════════════════════════════════════════════════
     相册页（Task 13）：照片墙 + 月份筛选 + 分批加载
     ═══════════════════════════════════════════════════════════════ */
  var GALLERY_DEFAULT_SHOWN = 60;
  /* 列数断点与 css/views.css 的 .gallery-wall 媒体查询保持一致 */
  var GALLERY_SMALL_MAX = 720;
  var GALLERY_MEDIUM_MAX = 1080;

  function galleryColCount() {
    var width = Number(root.innerWidth) || 0;
    if (width <= GALLERY_SMALL_MAX) return 2;
    if (width <= GALLERY_MEDIUM_MAX) return 3;
    return 4;
  }

  /* 月份胶囊：全部（无计数）+ 每月（label + 计数）；active 高亮 */
  function monthChip(key, label, count, active) {
    var btn = el("button", "chip month-chip" + (active ? " active" : ""));
    btn.type = "button";
    btn.setAttribute("data-action", "gallery-month");
    btn.setAttribute("data-month", key);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
    btn.appendChild(el("span", "month-chip-label", label));
    if (count !== undefined && count !== null) {
      btn.appendChild(el("span", "month-chip-count", count));
    }
    return btn;
  }

  function buildMonthChips(months, activeMonth) {
    var active = activeMonth || "all";
    var bar = el("div", "month-chips");
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "按月份筛选");
    bar.appendChild(monthChip("all", "全部", undefined, active === "all"));
    months.forEach(function (month) {
      /* key === "" 是「未注明日期」桶：filterPhotosByMonth 把空 key 当全部，
         无法单独筛选，所以不单独成 chip；这些照片仍显示在「全部」里 */
      if (!month || !month.key) return;
      var key = String(month.key);
      bar.appendChild(monthChip(key, String(month.label || key), month.count, active === key));
    });
    return bar;
  }

  /* 相册照片集堆叠卡：3 张拍立得叠放（front = 最新封面，back 依次用第 2 / 3 张，
     封面不足时后层为空白相纸），顶部纸胶带 + 下方标签名与张数；点开进入该集合。 */
  function buildTagStack(collection, index) {
    var item = collection || {};
    var key = item.key != null ? String(item.key) : "";
    var label = item.label != null ? String(item.label) : "";
    var count = Number(item.count) || 0;
    var covers = Array.isArray(item.covers) ? item.covers : [];
    var btn = el("button", "tag-stack");
    btn.type = "button";
    btn.setAttribute("data-action", "gallery-collection");
    btn.setAttribute("data-collection", key);
    btn.setAttribute("aria-label", label + "，" + count + " 张照片，点开查看");
    btn.style.setProperty("--stack-tilt", (index % 2 === 0 ? -2.4 : 2.2) + "deg");

    var pile = el("span", "tag-stack-pile");
    pile.setAttribute("aria-hidden", "true");
    var layers = [
      { cls: "back-2", coverIndex: 2 },
      { cls: "back-1", coverIndex: 1 },
      { cls: "front", coverIndex: 0 }
    ];
    layers.forEach(function (layer) {
      var cover = covers[layer.coverIndex];
      var card = el("span", "tag-stack-card " + layer.cls + (cover && cover.mediaId ? "" : " is-blank"));
      if (cover && cover.mediaId) {
        var img = el("img", "tag-stack-img");
        img.setAttribute("alt", "");
        img.setAttribute("data-media-id", String(cover.mediaId));
        img.setAttribute("data-variant", "thumb");
        img.setAttribute("loading", "lazy");
        img.setAttribute("draggable", "false");
        card.appendChild(img);
      }
      pile.appendChild(card);
    });
    var tape = el("span", "tag-stack-tape");
    tape.setAttribute("aria-hidden", "true");
    pile.appendChild(tape);
    btn.appendChild(pile);

    var meta = el("span", "tag-stack-meta");
    meta.appendChild(el("span", "tag-stack-name", label));
    meta.appendChild(el("span", "tag-stack-count", count + " 张"));
    btn.appendChild(meta);
    return btn;
  }

  function buildCollectionGrid(collections) {
    var grid = el("div", "collection-grid");
    grid.setAttribute("data-count", String(collections.length));
    collections.forEach(function (item, index) {
      grid.appendChild(buildTagStack(item, index));
    });
    return grid;
  }

  /* 集合详情顶部：返回照片集按钮 + 当前集合名 */
  function buildCollectionBar(collection) {
    var info = collection || {};
    var bar = el("div", "gallery-collection-bar");
    var back = el("button", "btn ghost gallery-back");
    back.type = "button";
    back.setAttribute("data-action", "gallery-back");
    back.setAttribute("aria-label", "返回照片集");
    back.appendChild(svgUse("ico-prev", "gallery-back-icon", "0 0 24 24"));
    back.appendChild(el("span", "gallery-back-label", "照片集"));
    bar.appendChild(back);
    bar.appendChild(el("h3", "gallery-collection-title", info.label != null ? String(info.label) : "照片集"));
    return bar;
  }

  /* 相册手账墙：按 wallCardMeta 预估高度用 masonryColumns 贪心均衡分列，空列不渲染；
     每列 .gallery-col（附带 .wall-col 语义别名，样式由 css/views.css 的
     .gallery-col 规则接管）直接子元素 = 拍立得按钮；列内 4 张一循环做宽窄 /
     左右错位，倾斜角取自 GALLERY_TILTS，data-reveal-group="sticker" 让卡片像
     贴纸一样弹落入场（不叠 [data-reveal]）。 */
  function buildGalleryWall(photos, cols) {
    var L = root.FootprintsLib;
    var cards = photos.map(function (photo, index) {
      return { photo: photo, meta: L.wallCardMeta(index) };
    });
    var weights = cards.map(function (card) { return card.meta.weight; });
    var columns = L.masonryColumns(cards, cols, weights);
    var wall = el("div", "gallery-wall");
    wall.setAttribute("data-cols", String(cols));
    var rendered = 0;
    columns.forEach(function (items, colIndex) {
      if (!items.length) return;
      rendered += 1;
      var column = el("div", "gallery-col wall-col");
      column.setAttribute("data-reveal-group", "sticker");
      items.forEach(function (card, rowIndex) {
        var baseTilt = GALLERY_TILTS[(colIndex * 2 + rowIndex * 3) % GALLERY_TILTS.length];
        var tilt = card.meta.feature ? baseTilt * 0.45 : baseTilt;
        column.appendChild(polaroid(card.photo, {
          list: "gallery",
          tilt: Number(tilt.toFixed(2)),
          shape: card.meta.shape,
          feature: card.meta.feature,
          float: false
        }));
      });
      wall.appendChild(column);
    });
    wall.setAttribute("data-col-count", String(rendered));
    return wall;
  }

  /* ── renderGallery(rootEl, model) ──
     mode: "collections"：照片集总览 —— collections: [{ key, label, count, covers }]，
       totalPhotos：相册总照片数，卡片呈拍立得叠放样式；
     mode: "collection"（默认）：某个集合内的照片墙 —— collection: { key, label }、
       photos：已按集合 + 月份过滤后的列表、months：photoMonths(集合照片)、
       activeMonth："all" 或 "YYYY-MM"、shown：已显示数量（默认 60）。 */
  function renderGallery(rootEl, model) {
    if (!rootEl) return;
    var data = model || {};
    var mode = data.mode === "collections" ? "collections" : "collection";
    var photos = Array.isArray(data.photos) ? data.photos : [];
    var months = Array.isArray(data.months) ? data.months : [];
    var collections = Array.isArray(data.collections) ? data.collections : [];
    var activeMonth = data.activeMonth ? String(data.activeMonth) : "all";
    var totalRaw = Number(data.totalPhotos);
    var hasTotal = isFinite(totalRaw);
    var headerCount = mode === "collections" ? (hasTotal ? totalRaw : 0) : photos.length;
    var shownRaw = Number(data.shown);
    var shown = isFinite(shownRaw) && shownRaw > 0 ? Math.floor(shownRaw) : GALLERY_DEFAULT_SHOWN;
    rootEl.textContent = "";

    /* 头部：标题 + 数量 chip（总览显示全部，集合内显示当前筛选结果）+ 添加照片 */
    var head = el("header", "view-head");
    var copy = el("div", "view-head-copy");
    copy.appendChild(el("p", "eyebrow view-eyebrow", "PHOTO ALBUM"));
    var titleRow = el("div", "view-title-row");
    var titleEl = el("h2", "view-title", "照片墙");
    titleEl.setAttribute("data-split", "");
    titleRow.appendChild(titleEl);
    titleRow.appendChild(el("span", "chip view-count", "共 " + headerCount + " 张"));
    copy.appendChild(titleRow);
    copy.appendChild(el("p", "view-sub", "把日子一张张贴起来"));
    head.appendChild(copy);
    var upload = el("button", "btn primary", "贴新照片");
    upload.type = "button";
    upload.setAttribute("data-action", "open-upload");
    head.appendChild(upload);
    rootEl.appendChild(head);

    if (mode === "collections") {
      if (!hasTotal || totalRaw <= 0 || !collections.length) {
        var cta = el("button", "btn primary", "贴一张新照片");
        cta.type = "button";
        cta.setAttribute("data-action", "open-upload");
        var empty = emptyState("#ill-frame", "相册还是空的", "贴一张照片吧", cta);
        empty.classList.add("gallery-empty");
        empty.setAttribute("data-reveal", "");
        rootEl.appendChild(empty);
        return;
      }
      rootEl.appendChild(el("p", "collection-hint", "点开一叠，翻看里面的照片"));
      rootEl.appendChild(buildCollectionGrid(collections));
      return;
    }

    if (!photos.length) {
      if (data.collection) {
        rootEl.appendChild(buildCollectionBar(data.collection));
        var back = el("button", "btn ghost", "返回照片集");
        back.type = "button";
        back.setAttribute("data-action", "gallery-back");
        var emptyCollection = emptyState("#ill-frame", "这一叠里还没有照片", "回到照片集看看别的吧", back);
        emptyCollection.classList.add("gallery-empty");
        emptyCollection.setAttribute("data-reveal", "");
        rootEl.appendChild(emptyCollection);
        return;
      }
      /* 空相册（兼容旧调用）：直接空状态 + CTA */
      var legacyCta = el("button", "btn primary", "贴一张新照片");
      legacyCta.type = "button";
      legacyCta.setAttribute("data-action", "open-upload");
      var legacyEmpty = emptyState("#ill-frame", "相册还是空的", "贴一张照片吧", legacyCta);
      legacyEmpty.classList.add("gallery-empty");
      legacyEmpty.setAttribute("data-reveal", "");
      rootEl.appendChild(legacyEmpty);
      return;
    }

    if (data.collection) rootEl.appendChild(buildCollectionBar(data.collection));
    if (months.length > 1) rootEl.appendChild(buildMonthChips(months, activeMonth));

    var cols = galleryColCount();
    rootEl.appendChild(buildGalleryWall(photos.slice(0, shown), cols));

    if (photos.length > shown) {
      var more = el("button", "btn ghost gallery-more", "加载更多照片");
      more.type = "button";
      more.setAttribute("data-action", "gallery-more");
      rootEl.appendChild(more);
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     时间轴页（Task 14）：成长小路 —— 月份缎带 + 蜿蜒小路 + 交替卡片
     ═══════════════════════════════════════════════════════════════ */
  /* 类型徽章：文案 + 精灵图标（里程碑=星 / 日记=书 / 照片=相机） */
  var TL_KINDS = {
    milestone: { label: "里程碑", sym: "badge-star", box: "0 0 48 48" },
    diary: { label: "日记", sym: "badge-book", box: "0 0 48 48" },
    photo: { label: "照片", sym: "badge-camera", box: "0 0 48 48" }
  };
  var TL_MAX_THUMBS = 4;

  /* 未知类型按日记呈现（记录类型由服务端/编辑器约束为以上三种） */
  function timelineKind(kind) {
    return TL_KINDS[kind] ? kind : "diary";
  }

  /* 单张缩略图按钮：打开观片器（record 列表）并定位到该照片
     （时间轴卡片与日记手账页共用） */
  function buildRecordThumb(record, mediaId, altText) {
    var btn = el("button", "tl-thumb");
    btn.type = "button";
    btn.setAttribute("data-action", "open-lightbox");
    btn.setAttribute("data-list", "record");
    btn.setAttribute("data-record-id", record.id ? String(record.id) : "");
    btn.setAttribute("data-media-id", mediaId);

    var img = el("img", "tl-thumb-img");
    img.setAttribute("alt", altText);
    img.setAttribute("data-media-id", mediaId);
    img.setAttribute("data-variant", "thumb");
    img.setAttribute("loading", "lazy");
    img.setAttribute("draggable", "false");
    btn.appendChild(img);
    return btn;
  }

  /* 记录操作（编辑 / 删除）：时间轴卡片与日记手账页共用，委托 app.js [data-action] */
  function buildRecordActions(record) {
    var rec = record || {};
    var id = rec.id === undefined || rec.id === null ? "" : String(rec.id);
    var suffix = rec.title ? "：" + String(rec.title) : "";
    var actions = el("div", "record-actions");

    var editBtn = el("button", "record-action");
    editBtn.type = "button";
    editBtn.setAttribute("data-action", "edit-record");
    editBtn.setAttribute("data-record-id", id);
    editBtn.setAttribute("aria-label", "编辑记录" + suffix);
    editBtn.appendChild(svgUse("ico-edit", "record-action-icon", "0 0 24 24"));
    editBtn.appendChild(el("span", "", "编辑"));
    actions.appendChild(editBtn);

    var deleteBtn = el("button", "record-action record-action-danger");
    deleteBtn.type = "button";
    deleteBtn.setAttribute("data-action", "delete-record");
    deleteBtn.setAttribute("data-record-id", id);
    deleteBtn.setAttribute("aria-label", "删除记录" + suffix);
    deleteBtn.appendChild(svgUse("ico-trash", "record-action-icon", "0 0 24 24"));
    deleteBtn.appendChild(el("span", "", "删除"));
    actions.appendChild(deleteBtn);
    return actions;
  }

  /* 记录卡片：类型徽章 + 日期 + 月龄 chip + 文楷标题 + 正文 + 缩略图 */
  function buildTimelineCard(record, birthDate) {
    var L = root.FootprintsLib;
    var rec = record || {};
    var kind = timelineKind(rec.kind);
    var def = TL_KINDS[kind];
    var title = rec.title ? String(rec.title) : def.label;
    var card = el("article", "tl-card");

    var meta = el("header", "tl-meta");
    var badge = el("span", "tl-kind");
    badge.setAttribute("data-kind", kind);
    var badgeIcon = el("span", "tl-kind-icon");
    badgeIcon.setAttribute("aria-hidden", "true");
    badgeIcon.appendChild(svgUse(def.sym, "tl-kind-svg", def.box));
    badge.appendChild(badgeIcon);
    badge.appendChild(el("span", "tl-kind-label", def.label));
    meta.appendChild(badge);

    var dateText = L && typeof L.formatDate === "function"
      ? L.formatDate(rec.happened_on)
      : String(rec.happened_on || "");
    var date = el("time", "tl-date", dateText);
    if (rec.happened_on) date.setAttribute("datetime", String(rec.happened_on).slice(0, 10));
    meta.appendChild(date);

    var age = L && typeof L.monthAge === "function" ? L.monthAge(birthDate, rec.happened_on) : "";
    if (age) meta.appendChild(el("span", "tl-age", age));
    card.appendChild(meta);

    card.appendChild(el("h3", "tl-title", title));

    var content = rec.content ? String(rec.content).trim() : "";
    if (content) card.appendChild(el("p", "tl-body", content));

    var mediaIds = (Array.isArray(rec.media_paths) ? rec.media_paths : [])
      .filter(function (id) { return id !== undefined && id !== null && String(id) !== ""; })
      .slice(0, TL_MAX_THUMBS);
    if (mediaIds.length) {
      var thumbs = el("div", "tl-thumbs");
      mediaIds.forEach(function (mediaId) {
        thumbs.appendChild(buildRecordThumb(rec, String(mediaId), title));
      });
      card.appendChild(thumbs);
    }
    if (rec.id) card.appendChild(buildRecordActions(rec));
    return card;
  }

  /* 时间线条目：类型色节点（钉在中心线上）+ 卡片；偶左奇右交替 */
  function buildTimelineItem(record, index, birthDate) {
    var rec = record || {};
    var kind = timelineKind(rec.kind);
    var item = el("li", "tl-item " + (index % 2 === 0 ? "left" : "right"));
    item.setAttribute("data-kind", kind);

    var node = el("span", "tl-node");
    node.setAttribute("data-kind", kind);
    node.setAttribute("aria-hidden", "true");
    item.appendChild(node);
    item.appendChild(buildTimelineCard(rec, birthDate));
    return item;
  }

  /* 单个月份分组：缎带标题（data-reveal）+ 小路列表（data-reveal-group，
     直接子元素 = .tl-item，统一错落揭示，不叠 [data-reveal]） */
  function buildTimelineGroup(group, birthDate) {
    var data = group || {};
    var records = Array.isArray(data.records) ? data.records : [];
    var frag = root.document.createDocumentFragment();

    var month = el("h3", "tl-month");
    month.setAttribute("data-reveal", "");
    month.appendChild(el("span", "tl-month-ribbon", data.label ? String(data.label) : "未注明日期"));
    frag.appendChild(month);

    if (!records.length) return frag;
    var path = el("ol", "tl-path");
    path.setAttribute("role", "list"); /* Safari/VoiceOver 对 list-style:none 的 ol 仍保留列表语义 */
    path.setAttribute("data-reveal-group", "");
    records.forEach(function (record, index) {
      path.appendChild(buildTimelineItem(record, index, birthDate));
    });
    frag.appendChild(path);
    return frag;
  }

  /* ── renderTimeline(rootEl, { groups, profile }) ─────────────────
     groups：L.groupByMonth(L.sortByDateDesc(records))；profile 可空。 */
  function renderTimeline(rootEl, model) {
    if (!rootEl) return;
    var data = model || {};
    var groups = Array.isArray(data.groups) ? data.groups : [];
    var profile = data.profile || null;
    var birthDate = profile && profile.birth_date ? String(profile.birth_date) : "";
    rootEl.textContent = "";

    /* 头部：标题 + 副句 + 记录里程碑 */
    var head = el("header", "view-head tl-head");
    var copy = el("div", "view-head-copy");
    copy.appendChild(el("p", "eyebrow view-eyebrow", "GROWING PATH"));
    var titleEl = el("h2", "view-title", "成长时间轴");
    titleEl.setAttribute("data-split", "");
    copy.appendChild(titleEl);
    copy.appendChild(el("p", "view-sub", "一步一步，串成一条长大的小路"));
    head.appendChild(copy);
    head.appendChild(milestoneCta());
    rootEl.appendChild(head);

    if (!groups.length) {
      var empty = emptyState(
        "#ill-footsteps",
        "时间轴还是空的",
        "记录一次翻身、一声妈妈，都是珍贵的开始。",
        milestoneCta()
      );
      empty.classList.add("tl-empty");
      empty.setAttribute("data-reveal", "");
      rootEl.appendChild(empty);
      return;
    }

    groups.forEach(function (group) {
      rootEl.appendChild(buildTimelineGroup(group, birthDate));
    });
  }

  /* ═══════════════════════════════════════════════════════════════
     日记页（Task 15）：绘本手账 —— 头部 + 单列纸页手账卡片
     ═══════════════════════════════════════════════════════════════ */

  /* 单篇手账页：复用首页睡前故事的 .diary-page 纸卡（paper-card +
     paper-lines 纸纹横线）+ 纸胶带 + 日期印章 + 月龄 chip + 文楷标题 +
     全文正文 + 全部照片缩略图（可开观片器 record 列表）。 */
  function buildDiaryEntry(record, birthDate) {
    var L = root.FootprintsLib;
    var rec = record || {};
    var title = rec.title ? String(rec.title) : "无题";
    var card = el("article", "diary-entry diary-page paper-card paper-lines");

    var tape = el("span", "diary-tape");
    tape.setAttribute("aria-hidden", "true");
    card.appendChild(tape);

    var head = el("header", "diary-head");
    var dateText = L && typeof L.formatDate === "function"
      ? L.formatDate(rec.happened_on)
      : String(rec.happened_on || "");
    var stamp = el("time", "diary-stamp", dateText);
    if (rec.happened_on) stamp.setAttribute("datetime", String(rec.happened_on).slice(0, 10));
    head.appendChild(stamp);

    var age = L && typeof L.monthAge === "function" ? L.monthAge(birthDate, rec.happened_on) : "";
    if (age) head.appendChild(el("span", "diary-age", age));
    card.appendChild(head);

    card.appendChild(el("h3", "diary-title", title));

    var content = rec.content ? String(rec.content).trim() : "";
    if (content) card.appendChild(el("p", "diary-body", content));

    var mediaIds = (Array.isArray(rec.media_paths) ? rec.media_paths : [])
      .filter(function (id) { return id !== undefined && id !== null && String(id) !== ""; });
    if (mediaIds.length) {
      var thumbs = el("div", "tl-thumbs diary-thumbs");
      mediaIds.forEach(function (mediaId) {
        thumbs.appendChild(buildRecordThumb(rec, String(mediaId), title));
      });
      card.appendChild(thumbs);
    }
    if (rec.id) card.appendChild(buildRecordActions(rec));
    return card;
  }

  /* ── renderDiary(rootEl, { diaries, profile }) ───────────────────
     diaries：L.sortByDateDesc(records.filter(kind === "diary"))；
     profile 可空。 */
  function renderDiary(rootEl, model) {
    if (!rootEl) return;
    var data = model || {};
    var diaries = Array.isArray(data.diaries) ? data.diaries : [];
    var profile = data.profile || null;
    var birthDate = profile && profile.birth_date ? String(profile.birth_date) : "";
    rootEl.textContent = "";

    /* 头部：标题 + 副句 + 写一篇 */
    var head = el("header", "view-head");
    var copy = el("div", "view-head-copy");
    copy.appendChild(el("p", "eyebrow view-eyebrow", "STORYBOOK DIARY"));
    var titleEl = el("h2", "view-title", "成长日记");
    titleEl.setAttribute("data-split", "");
    copy.appendChild(titleEl);
    copy.appendChild(el("p", "view-sub", "把今天的小事，写进绘本手账里"));
    head.appendChild(copy);
    var headActions = el("div", "view-head-actions");
    headActions.appendChild(diaryCta());
    headActions.appendChild(storyCta());
    head.appendChild(headActions);
    rootEl.appendChild(head);

    if (!diaries.length) {
      var empty = emptyState(
        "#ill-book",
        "还没有日记",
        "今天发生了什么值得记住的小事？",
        [diaryCta(), storyCta()]
      );
      empty.classList.add("diary-empty");
      empty.setAttribute("data-reveal", "");
      rootEl.appendChild(empty);
      return;
    }

    /* 手账列表：data-reveal-group 只包卡片（直接子元素 = .diary-entry），
       不叠 [data-reveal] */
    var list = el("div", "diary-list");
    list.setAttribute("data-reveal-group", "");
    diaries.forEach(function (record) {
      list.appendChild(buildDiaryEntry(record, birthDate));
    });
    rootEl.appendChild(list);
  }

  /* ── 首页渲染入口：六章真实内容（Hero / 照片墙 / 里程碑 /
     成长徽章 / 睡前故事 / 结尾与页脚），无占位章节 ──────────────── */
  function renderHome(rootEl, model) {
    if (!rootEl) return;
    var data = model || {};
    rootEl.textContent = "";

    rootEl.appendChild(buildHero(data.profile, data.home));
    rootEl.appendChild(buildWall(data.home, { wall3d: !!data.wall3d }));
    /* 里程碑章节挂载后再按实测布局生成小路几何 */
    var milestonesEl = buildMilestones(data.profile, data.home);
    rootEl.appendChild(milestonesEl);
    buildMilePath(milestonesEl);
    rootEl.appendChild(buildBadges(data.profile, data.home));
    rootEl.appendChild(buildDiaries(data.profile, data.home));
    rootEl.appendChild(buildEnding());
  }

  root.FootprintsViews = root.FootprintsViews || {};
  root.FootprintsViews.el = el;
  root.FootprintsViews.polaroid = polaroid;
  root.FootprintsViews.emptyState = emptyState;
  root.FootprintsViews.renderHome = renderHome;
  root.FootprintsViews.renderGallery = renderGallery;
  root.FootprintsViews.renderTimeline = renderTimeline;
  root.FootprintsViews.renderDiary = renderDiary;
})(typeof window !== "undefined" ? window : globalThis);
