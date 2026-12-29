const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function makeNode(tag) {
  const node = {
    nodeType: 1,
    tagName: String(tag).toUpperCase(),
    className: "",
    textContent: "",
    children: [],
    parentNode: null,
    attributes: {},
    style: { props: {}, setProperty(k, v) { this.props[k] = v; } },
  };
  node.setAttribute = (k, v) => { node.attributes[k] = String(v); };
  node.getAttribute = (k) => (Object.prototype.hasOwnProperty.call(node.attributes, k) ? node.attributes[k] : null);
  node.appendChild = (child) => {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = node;
    node.children.push(child);
    return child;
  };
  node.removeChild = (child) => {
    const i = node.children.indexOf(child);
    if (i >= 0) node.children.splice(i, 1);
    child.parentNode = null;
    return child;
  };
  node.classList = {
    add(...names) {
      const list = String(node.className || "").split(/\s+/).filter(Boolean);
      names.forEach((n) => { if (n && list.indexOf(n) === -1) list.push(n); });
      node.className = list.join(" ");
    },
    remove(...names) {
      node.className = String(node.className || "").split(/\s+/).filter((n) => n && names.indexOf(n) === -1).join(" ");
    },
    contains(name) {
      return String(node.className || "").split(/\s+/).indexOf(name) !== -1;
    },
    toggle(name, on) {
      const has = this.contains(name);
      const next = on === undefined ? !has : !!on;
      if (next) this.add(name);
      else this.remove(name);
      return next;
    },
  };
  return node;
}

function loadViews() {
  const sandbox = {
    document: {
      createElement: (tag) => makeNode(tag),
      createElementNS: (ns, tag) => makeNode(tag),
    },
    matchMedia() { return { matches: false }; },
    innerWidth: 1280,
    FootprintsLib: require("../js/lib.js"),
  };
  sandbox.window = sandbox;
  vm.runInNewContext(read("js/views.js"), sandbox);
  return sandbox.FootprintsViews;
}

function walk(node, visit) {
  if (!node) return;
  visit(node);
  (node.children || []).forEach((child) => walk(child, visit));
}

function byClass(root, cls) {
  const out = [];
  walk(root, (n) => {
    const list = String(n.className || "").split(/\s+/);
    if (list.indexOf(cls) !== -1) out.push(n);
  });
  return out;
}

function makePhotos(count) {
  return Array.from({ length: count }, (_, i) => ({
    mediaId: "m" + i,
    record: { id: "r" + i, kind: "photo", title: "照片" + i, happened_on: "2026-12-" + String((i % 28) + 1).padStart(2, "0") },
  }));
}

test("renderGallery renders a sticker-reveal collage with reduced-tilt feature cards", () => {
  const V = loadViews();
  const root = makeNode("section");
  V.renderGallery(root, {
    photos: makePhotos(9),
    months: [
      { key: "2026-12", label: "2026 年 12 月", count: 9 },
      { key: "2026-11", label: "2026 年 11 月", count: 2 },
    ],
    activeMonth: "all",
    shown: 7,
  });

  const walls = byClass(root, "gallery-wall");
  assert.equal(walls.length, 1);
  const wall = walls[0];
  assert.equal(wall.getAttribute("data-cols"), "4");
  const cols = byClass(wall, "gallery-col");
  assert.ok(cols.length >= 1 && cols.length <= 4);
  cols.forEach((col) => assert.equal(col.getAttribute("data-reveal-group"), "sticker"));

  const buttons = byClass(wall, "pola-btn");
  assert.equal(buttons.length, 7, "shown=7 caps rendered cards");
  assert.ok(buttons.every((b) => b.getAttribute("data-list") === "gallery"));
  assert.ok(buttons.every((b) => b.getAttribute("data-action") === "open-lightbox"));

  const features = buttons.filter((b) => b.getAttribute("data-feature") === "1");
  assert.equal(features.length, 1, "index 2 is the feature card in the first 7");
  const featureTilt = Math.abs(parseFloat(features[0].children[0].style.props["--tilt"]));
  assert.ok(featureTilt <= 1.8, "feature cards keep a gentler tilt, got " + featureTilt);
  const someTilt = Math.max.apply(null, buttons.map((b) => Math.abs(parseFloat(b.children[0].style.props["--tilt"]))));
  assert.ok(someTilt > 2.2, "normal cards use the livelier gallery tilt sequence");

  const more = [];
  walk(root, (n) => { if (n.getAttribute("data-action") === "gallery-more") more.push(n); });
  assert.equal(more.length, 1, "load more shows when shown < photos.length");

  const chips = byClass(root, "month-chip");
  assert.equal(chips.length, 3, "all + two months");
});

test("renderGallery renders every photo when shown exceeds count and hides load more", () => {
  const V = loadViews();
  const root = makeNode("section");
  V.renderGallery(root, { photos: makePhotos(5), months: [], activeMonth: "all", shown: 60 });
  const wall = byClass(root, "gallery-wall")[0];
  assert.equal(byClass(wall, "pola-btn").length, 5);
  const more = [];
  walk(root, (n) => { if (n.getAttribute("data-action") === "gallery-more") more.push(n); });
  assert.equal(more.length, 0);
});

test("views.js keeps the masonry distribution and richer gallery tilt/reveal metadata", () => {
  const src = read("js/views.js");
  assert.match(src, /var GALLERY_TILTS = \[[^\]]+\];/);
  assert.match(src, /data-reveal-group", "sticker"\)/);
  assert.match(src, /var baseTilt = GALLERY_TILTS\[/);
  assert.match(src, /card\.meta\.feature \? baseTilt \* 0\.45 : baseTilt/);
  assert.equal((src.match(/L\.masonryColumns\(/g) || []).length, 2);
});

test("views.css styles the staggered scrapbook gallery with unequal tracks, feature card, tape variants and paper backdrop", () => {
  const css = read("css/views.css");
  assert.match(css, /\.gallery-wall\s*\{[^}]*grid-template-columns:\s*1\.06fr 0\.93fr 1\.05fr 0\.94fr/);
  assert.match(css, /\.gallery-wall\s*\{[^}]*isolation:\s*isolate/);
  assert.match(css, /\.gallery-wall::before,\s*\.gallery-wall::after\s*\{[^}]*z-index:\s*-1/);
  assert.match(css, /\.gallery-wall::before\s*\{[^}]*radial-gradient/);
  assert.match(css, /\.gallery-wall::after\s*\{[^}]*mask-image/);
  assert.match(css, /\.gallery-wall::after\s*\{[^}]*-webkit-mask-image/);
  assert.match(css, /\.gallery-col:nth-child\(2\)\s*\{[^}]*margin-top:\s*54px/);
  assert.match(css, /\.gallery-col:nth-child\(3\)\s*\{[^}]*margin-top:\s*20px/);
  assert.match(css, /\.gallery-col:nth-child\(4\)\s*\{[^}]*margin-top:\s*74px/);
  assert.match(css, /\.gallery-col \.pola-btn:nth-child\(4n\+1\)\s*\{[^}]*width:\s*92%/);
  assert.match(css, /\.gallery-col \.pola-btn\[data-feature\]\s*\{[^}]*width:\s*calc\(100% \+ 20px\)[^}]*margin-left:\s*-10px/);
  assert.match(css, /\.gallery-col \.pola-btn\[data-feature\] \.pola::before\s*\{/);
  assert.match(css, /\.gallery-col \.pola-btn:nth-child\(3n\+2\) \.pola-tape\s*\{[^}]*linear-gradient/);
  assert.match(css, /\.gallery-col \.pola-btn:nth-child\(3n\+3\) \.pola-tape\s*\{[^}]*linear-gradient/);
  assert.match(css, /\.gallery-col \.pola-btn:nth-child\(4n\+1\) \.pola-tape\s*\{[^}]*linear-gradient/);
  assert.match(css, /@media \(max-width:\s*1080px\)\s*\{\s*\.gallery-wall\s*\{[^}]*1\.05fr 0\.94fr 1\.05fr/);
  assert.match(css, /@media \(max-width:\s*720px\)\s*\{[\s\S]{0,400}\.gallery-wall\s*\{[^}]*1\.04fr 0\.96fr/);
  assert.match(css, /@media \(max-width:\s*720px\)\s*\{[\s\S]{0,1400}\.gallery-col \.pola-btn\[data-feature\]\s*\{[^}]*width:\s*calc\(100% \+ 12px\)[^}]*margin-left:\s*-6px/);
  assert.match(css, /@media \(hover:\s*hover\)\s*\{\s*\.gallery-col:hover\s*\{/);
  assert.match(css, /@media \(hover:\s*hover\)\s*\{\s*\.gallery-col \.pola-btn:hover\s*\{/);
});

test("renderGallery collections mode renders stacked tag collections with covers and counts", () => {
  const V = loadViews();
  const root = makeNode("section");
  const photos = makePhotos(3);
  V.renderGallery(root, {
    mode: "collections",
    totalPhotos: 9,
    collections: [
      { key: "all", label: "全部照片", count: 9, covers: photos },
      { key: "户外", label: "户外", count: 4, covers: photos.slice(0, 2) },
      { key: "__untagged__", label: "未分类", count: 2, covers: [] },
    ],
  });

  assert.equal(byClass(root, "view-count")[0].textContent, "共 9 张");
  assert.equal(byClass(root, "collection-hint").length, 1);
  const grids = byClass(root, "collection-grid");
  assert.equal(grids.length, 1);
  assert.equal(grids[0].getAttribute("data-count"), "3");
  assert.equal(byClass(root, "month-chips").length, 0);
  assert.equal(byClass(root, "gallery-wall").length, 0);

  const stacks = byClass(root, "tag-stack");
  assert.equal(stacks.length, 3);
  assert.ok(stacks.every((b) => b.getAttribute("data-action") === "gallery-collection"));
  assert.equal(stacks[0].getAttribute("data-collection"), "all");
  assert.equal(stacks[1].getAttribute("data-collection"), "户外");
  assert.equal(stacks[1].getAttribute("aria-label"), "户外，4 张照片，点开查看");
  assert.equal(byClass(stacks[1], "tag-stack-name")[0].textContent, "户外");
  assert.equal(byClass(stacks[1], "tag-stack-count")[0].textContent, "4 张");

  const cards = byClass(stacks[1], "tag-stack-card");
  assert.equal(cards.length, 3);
  assert.ok(cards[2].className.includes("front"));
  assert.ok(cards[1].className.includes("back-1"));
  assert.ok(cards[0].className.includes("back-2"));
  const frontImg = byClass(cards[2], "tag-stack-img")[0];
  assert.equal(frontImg.getAttribute("data-media-id"), "m0");
  assert.equal(frontImg.getAttribute("data-variant"), "thumb");
  assert.equal(frontImg.getAttribute("loading"), "lazy");
  assert.equal(byClass(cards[1], "tag-stack-img")[0].getAttribute("data-media-id"), "m1");
  assert.ok(cards[0].className.includes("is-blank"), "missing third cover falls back to blank paper");
  assert.equal(byClass(stacks[2], "tag-stack-img").length, 0, "empty cover list renders blank stack");
  assert.equal(byClass(stacks[1], "tag-stack-tape").length, 1);
});

test("renderGallery collections mode keeps the empty album CTA when there are no photos", () => {
  const V = loadViews();
  const root = makeNode("section");
  V.renderGallery(root, { mode: "collections", totalPhotos: 0, collections: [] });
  assert.equal(byClass(root, "collection-grid").length, 0);
  assert.equal(byClass(root, "view-count")[0].textContent, "共 0 张");
  const uploads = [];
  walk(root, (n) => { if (n.getAttribute("data-action") === "open-upload") uploads.push(n); });
  assert.ok(uploads.length >= 1);
});

test("renderGallery collection mode renders back bar, hides single-month chips and keeps the wall", () => {
  const V = loadViews();
  const root = makeNode("section");
  V.renderGallery(root, {
    mode: "collection",
    collection: { key: "户外", label: "户外" },
    photos: makePhotos(4),
    months: [{ key: "2026-12", label: "2026 年 12 月", count: 4 }],
    activeMonth: "all",
    shown: 60,
  });

  const bars = byClass(root, "gallery-collection-bar");
  assert.equal(bars.length, 1);
  const backs = [];
  walk(bars[0], (n) => { if (n.getAttribute("data-action") === "gallery-back") backs.push(n); });
  assert.equal(backs.length, 1);
  assert.equal(byClass(backs[0], "gallery-back-label")[0].textContent, "照片集");
  assert.equal(byClass(bars[0], "gallery-collection-title")[0].textContent, "户外");
  assert.equal(byClass(root, "month-chips").length, 0, "single month hides the month chip row");
  assert.equal(byClass(root, "gallery-wall").length, 1);
  assert.equal(byClass(byClass(root, "gallery-wall")[0], "pola-btn").length, 4);

  const multi = makeNode("section");
  V.renderGallery(multi, {
    mode: "collection",
    collection: { key: "all", label: "全部照片" },
    photos: makePhotos(3),
    months: [
      { key: "2026-12", label: "2026 年 12 月", count: 2 },
      { key: "2026-11", label: "2026 年 11 月", count: 1 },
    ],
    activeMonth: "all",
    shown: 60,
  });
  assert.equal(byClass(multi, "month-chip").length, 3);
  assert.equal(byClass(multi, "gallery-collection-title")[0].textContent, "全部照片");
});

test("app.js and index.html wire photo collections, tag inputs and the lightbox tag editor", () => {
  const app = read("js/app.js");
  const html = read("index.html");
  const css = read("css/views.css");
  assert.match(html, /id="quickTags"/);
  assert.match(html, /id="entryTags"/);
  assert.match(html, /id="lbTags"/);
  assert.match(html, /id="lbTagEdit"/);
  assert.match(html, /id="tagEditorForm"/);
  assert.match(html, /id="tagEditorInput"/);
  assert.match(app, /action === "gallery-collection"/);
  assert.match(app, /action === "gallery-back"/);
  assert.match(app, /action === "edit-tags"/);
  assert.match(app, /api\.updateRecordTags/);
  assert.match(app, /L\.photoTagGroups\(/);
  assert.match(app, /L\.filterUntaggedPhotos\(/);
  assert.match(app, /mode: "collections"/);
  assert.doesNotMatch(app, /gallery-tag|gallery-reset/);
  assert.match(css, /\.collection-grid\s*\{/);
  assert.match(css, /\.tag-stack\s*\{/);
  assert.match(css, /\.tag-stack-card\.back-2\s*\{[^}]*rotate\(-7deg\)/);
  assert.match(css, /\.tag-stack-card\.back-1\s*\{[^}]*rotate\(5\.5deg\)/);
  assert.match(css, /\.gallery-back\.btn\.ghost\s*\{[^}]*min-height:\s*44px/);
  assert.doesNotMatch(css, /\.tag-chip\b/);
});
