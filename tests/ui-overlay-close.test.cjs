const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function makeNode(id, tag) {
  const el = {
    nodeType: 1, id: id || "", tagName: String(tag || "DIV").toUpperCase(), className: "",
    textContent: "", children: [], parentNode: null, attributes: {}, style: {}, _classes: {},
  };
  el.classList = {
    add(n) { el._classes[n] = true; },
    remove(n) { delete el._classes[n]; },
    contains(n) { return !!el._classes[n]; },
    toggle(n, on) { on = on === undefined ? !el._classes[n] : on; if (on) el._classes[n] = true; else delete el._classes[n]; return !!on; },
  };
  el.setAttribute = (k, v) => { el.attributes[k] = String(v); };
  el.getAttribute = (k) => (Object.prototype.hasOwnProperty.call(el.attributes, k) ? el.attributes[k] : null);
  el.hasAttribute = (k) => Object.prototype.hasOwnProperty.call(el.attributes, k);
  el.removeAttribute = (k) => { delete el.attributes[k]; };
  el.appendChild = (c) => { c.parentNode = el; el.children.push(c); return c; };
  el.removeChild = (c) => { const i = el.children.indexOf(c); if (i >= 0) el.children.splice(i, 1); c.parentNode = null; return c; };
  el.querySelector = () => null;
  el.querySelectorAll = () => [];
  el.closest = () => null;
  el.contains = (n) => n === el;
  el.focus = () => {};
  el.getClientRects = () => [];
  return el;
}

function overlayNode(id) {
  const overlay = makeNode(id, "DIV");
  overlay.setAttribute("data-overlay", "");
  const card = makeNode("", "DIV");
  card.className = "overlay-card";
  overlay.querySelector = (sel) => (sel === ".overlay-card" ? card : null);
  return overlay;
}

function loadUI() {
  const doc = {
    _byId: {},
    _listeners: {},
    body: makeNode("body", "BODY"),
    documentElement: makeNode("html", "HTML"),
    activeElement: null,
    getElementById(id) { return doc._byId[id] || null; },
    createElement(tag) { return makeNode("", tag); },
    addEventListener(name, fn) { (doc._listeners[name] = doc._listeners[name] || []).push(fn); },
    contains() { return true; },
  };
  const overlayA = overlayNode("editorBackdrop");
  const overlayB = overlayNode("storyBackdrop");
  doc._byId.editorBackdrop = overlayA;
  doc._byId.storyBackdrop = overlayB;
  const sandbox = { document: doc, setTimeout(fn) { return { fn }; }, clearTimeout() {} };
  sandbox.window = sandbox;
  vm.runInNewContext(read("js/ui.js"), sandbox);
  const UI = sandbox.FootprintsUI;
  UI.initOverlays();
  return { UI, overlayA, overlayB };
}

test("onOverlayClose runs registered handlers once per close and isolates failures", () => {
  const { UI, overlayA } = loadUI();
  const log = [];
  const first = (el) => log.push(["first", el.id]);
  UI.onOverlayClose("editorBackdrop", first);
  UI.onOverlayClose("editorBackdrop", first);
  UI.onOverlayClose("editorBackdrop", (el) => { log.push(["boom", el.id]); throw new Error("handler boom"); });
  UI.onOverlayClose("editorBackdrop", (el) => log.push(["second", el.id]));
  UI.onOverlayClose("storyBackdrop", (el) => log.push(["story", el.id]));
  UI.onOverlayClose("", first);
  UI.onOverlayClose("editorBackdrop", null);

  UI.openOverlay("editorBackdrop");
  UI.closeOverlay("editorBackdrop");
  assert.deepEqual(log, [["first", "editorBackdrop"], ["boom", "editorBackdrop"], ["second", "editorBackdrop"]]);
  assert.equal(overlayA.classList.contains("open"), false);
  assert.equal(overlayA.getAttribute("aria-hidden"), "true");

  UI.openOverlay("storyBackdrop");
  UI.closeOverlay("storyBackdrop");
  assert.deepEqual(log.slice(3), [["story", "storyBackdrop"]]);
});

test("closing without handlers or closing the top layer by default stays safe", () => {
  const { UI, overlayA, overlayB } = loadUI();
  const log = [];
  UI.onOverlayClose("storyBackdrop", () => log.push("story"));
  UI.openOverlay("editorBackdrop");
  UI.openOverlay("storyBackdrop");
  UI.closeOverlay();
  assert.deepEqual(log, ["story"]);
  assert.equal(overlayA.classList.contains("open"), true);
  assert.equal(overlayB.classList.contains("open"), false);
  UI.closeOverlay("editorBackdrop");
  assert.equal(overlayA.classList.contains("open"), false);
  UI.closeOverlay("editorBackdrop");
  UI.closeOverlay("missing");
  assert.deepEqual(log, ["story"]);
});
