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

test("renderGallery renders tag chips above month chips and marks the active tag", () => {
  const V = loadViews();
  const root = makeNode("section");
  V.renderGallery(root, {
    photos: makePhotos(3),
    months: [{ key: "2026-12", label: "2026 年 12 月", count: 3 }],
    activeMonth: "all",
    tags: [{ name: "户外", count: 2 }, { name: "日常", count: 1 }],
    activeTag: "户外",
    totalPhotos: 3,
    shown: 60,
  });

  const tagBars = byClass(root, "tag-chips");
  const monthBars = byClass(root, "month-chips");
  assert.equal(tagBars.length, 1);
  assert.equal(monthBars.length, 1);
  assert.ok(root.children.indexOf(tagBars[0]) < root.children.indexOf(monthBars[0]), "tag chips render above month chips");
  assert.equal(tagBars[0].getAttribute("aria-label"), "按标签筛选");

  const chips = byClass(root, "tag-chip");
  assert.equal(chips.length, 3, "all + two tags");
  assert.equal(chips[0].getAttribute("data-action"), "gallery-tag");
  assert.equal(chips[0].getAttribute("data-tag"), "all");
  assert.equal(chips[0].getAttribute("aria-pressed"), "false");
  assert.equal(chips[1].getAttribute("data-tag"), "户外");
  assert.equal(chips[1].getAttribute("aria-pressed"), "true");
  assert.equal(chips[2].getAttribute("data-tag"), "日常");
  assert.equal(chips[2].getAttribute("aria-pressed"), "false");
  const counts = byClass(tagBars[0], "tag-chip-count").map((n) => n.textContent);
  assert.deepEqual(counts, ["2", "1"]);
});

test("renderGallery hides the tag row without tags and shows a reset CTA when filters match nothing", () => {
  const V = loadViews();
  const noTags = makeNode("section");
  V.renderGallery(noTags, {
    photos: makePhotos(3),
    months: [{ key: "2026-12", label: "2026 年 12 月", count: 3 }],
    activeMonth: "all",
    tags: [],
    activeTag: "all",
    totalPhotos: 3,
    shown: 60,
  });
  assert.equal(byClass(noTags, "tag-chips").length, 0);
  assert.equal(byClass(noTags, "month-chip").length, 2);

  const filteredEmpty = makeNode("section");
  V.renderGallery(filteredEmpty, {
    photos: [],
    months: [{ key: "2026-12", label: "2026 年 12 月", count: 3 }],
    activeMonth: "2026-12",
    tags: [{ name: "户外", count: 2 }],
    activeTag: "户外",
    totalPhotos: 3,
    shown: 60,
  });
  assert.equal(byClass(filteredEmpty, "tag-chip").length, 2);
  assert.equal(byClass(filteredEmpty, "month-chip").length, 2);
  const resets = [];
  walk(filteredEmpty, (n) => { if (n.getAttribute("data-action") === "gallery-reset") resets.push(n); });
  assert.equal(resets.length, 1);
  assert.equal(byClass(filteredEmpty, "gallery-wall").length, 0);
  assert.ok(byClass(filteredEmpty, "gallery-empty-filter").length === 1);

  const emptyAlbum = makeNode("section");
  V.renderGallery(emptyAlbum, {
    photos: [],
    months: [],
    activeMonth: "all",
    tags: [],
    activeTag: "all",
    totalPhotos: 0,
    shown: 60,
  });
  assert.equal(byClass(emptyAlbum, "tag-chip").length, 0);
  assert.equal(byClass(emptyAlbum, "month-chip").length, 0);
  const uploads = [];
  walk(emptyAlbum, (n) => { if (n.getAttribute("data-action") === "open-upload") uploads.push(n); });
  assert.ok(uploads.length >= 1);
});

test("app.js and index.html wire tag filters, tag inputs and the lightbox tag editor", () => {
  const app = read("js/app.js");
  const html = read("index.html");
  const css = read("css/views.css");
  assert.match(html, /id="quickTags"/);
  assert.match(html, /id="entryTags"/);
  assert.match(html, /id="lbTags"/);
  assert.match(html, /id="lbTagEdit"/);
  assert.match(html, /id="tagEditorForm"/);
  assert.match(html, /id="tagEditorInput"/);
  assert.match(app, /action === "gallery-tag"/);
  assert.match(app, /action === "gallery-reset"/);
  assert.match(app, /action === "edit-tags"/);
  assert.match(app, /api\.updateRecordTags/);
  assert.match(app, /L\.filterPhotos\(/);
  assert.match(app, /L\.photoTagCounts\(/);
  assert.match(css, /\.tag-chips\s*\{/);
  assert.match(css, /\.tag-chip\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.tag-chip\.active\s*\{[^}]*linear-gradient/);
});
