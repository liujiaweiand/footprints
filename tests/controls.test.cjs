const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function loadControls() {
  const sandbox = {};
  sandbox.window = sandbox;
  vm.runInNewContext(read("js/controls.js"), sandbox);
  return sandbox.FootprintsControls;
}

const plain = (value) => JSON.parse(JSON.stringify(value));

test("controls date helpers parse, format and reject invalid YYYY-MM-DD values", () => {
  const C = loadControls();
  assert.deepEqual(plain(C.parseYmd("2026-12-28")), { year: 2026, month: 11, day: 28 });
  assert.deepEqual(plain(C.parseYmd("2024-02-29")), { year: 2024, month: 1, day: 29 });
  assert.equal(C.parseYmd("2025-02-29"), null);
  assert.equal(C.parseYmd("2026-02-30"), null);
  assert.equal(C.parseYmd(""), null);
  assert.equal(C.parseYmd("2026-1-2"), null);
  assert.equal(C.toYmd(2024, 0, 5), "2024-01-05");
  assert.equal(C.formatDisplay("2024-01-05"), "2024/01/05");
  assert.equal(C.formatDisplay("not-a-date"), "");
});

test("controls monthCells builds Monday-first weeks with adjacent-month padding", () => {
  const C = loadControls();
  const feb2024 = C.monthCells(2024, 1);
  assert.equal(feb2024.length, 35);
  assert.deepEqual(plain(feb2024[0]), { year: 2024, month: 0, day: 29, value: "2024-01-29", outside: true });
  assert.deepEqual(plain(feb2024[3]), { year: 2024, month: 1, day: 1, value: "2024-02-01", outside: false });
  assert.equal(feb2024[31].value, "2024-02-29");
  assert.deepEqual(plain(feb2024[34]), { year: 2024, month: 2, day: 3, value: "2024-03-03", outside: true });

  const feb2021 = C.monthCells(2021, 1);
  assert.equal(feb2021.length, 28);
  assert.equal(feb2021[0].value, "2021-02-01");
  assert.equal(feb2021[27].value, "2021-02-28");

  const dec2026 = C.monthCells(2026, 11);
  assert.equal(dec2026.length % 7, 0);
  assert.ok(dec2026.some((cell) => cell.value === "2026-12-28" && !cell.outside));
  assert.ok(dec2026.some((cell) => cell.value === "2027-01-01" && cell.outside));
});

test("controls.js is loaded before app.js and exposes sync/init/closeAll hooks", () => {
  const html = read("index.html");
  const controlsAt = html.indexOf("js/controls.js?v=");
  const appAt = html.indexOf("js/app.js?v=");
  assert.ok(controlsAt > 0 && controlsAt < appAt);
  assert.ok(html.indexOf("js/ui.js?v=") < controlsAt);
  assert.match(html, /<symbol id="ico-calendar" viewBox="0 0 24 24">/);
  assert.match(html, /<symbol id="ico-chevron" viewBox="0 0 24 24">/);
  assert.match(html, /<symbol id="ico-check" viewBox="0 0 24 24">/);
  const controls = read("js/controls.js");
  assert.ok(!/innerHTML/.test(controls));
  ["init", "sync", "closeAll", "parseYmd", "monthCells", "focus"].forEach((name) => {
    assert.match(controls, new RegExp("\\b" + name + ":\\s*" + name));
  });
});

test("controls.css styles paper-card calendar dialog and select menu with 44px targets", () => {
  const base = read("css/base.css");
  assert.match(base, /\.date-control \.control-native,\s*\.select-control \.control-native\s*\{[^}]*clip-path:\s*inset\(50%\)/);
  assert.match(base, /\.date-trigger,\s*\.select-trigger\s*\{[^}]*min-height:\s*52px/);
  assert.match(base, /\.calendar-layer\s*\{[^}]*position:\s*fixed[^}]*z-index:\s*75/);
  assert.match(base, /\.calendar-layer\[hidden\]\s*\{[^}]*display:\s*none/);
  assert.match(base, /\.calendar-dialog\s*\{[^}]*border-radius:\s*var\(--radius-lg\)/);
  assert.match(base, /\.calendar-nav\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px/);
  assert.match(base, /\.calendar-day\s*\{[^}]*height:\s*44px/);
  assert.match(base, /\.calendar-day\.is-selected[\s\S]{0,260}?linear-gradient\(135deg,\s*var\(--rose\),\s*var\(--coral\)\)/);
  assert.match(base, /\.calendar-foot \.btn\s*\{[^}]*min-height:\s*44px/);
  assert.match(base, /\.select-option\s*\{[^}]*min-height:\s*48px/);
  assert.match(base, /\.select-option\[aria-selected="true"\]\s*\{[^}]*background:\s*linear-gradient/);
  assert.match(base, /\.select-menu\s*\{[^}]*max-height:\s*280px;[^}]*overflow-y:\s*auto/);
  assert.match(base, /\.select-option:not\(\[aria-selected="true"\]\):active\s*\{/);
});

test("base.css themes native browser chrome: selection, scrollbars, autofill and textarea resizer", () => {
  const base = read("css/base.css");
  assert.match(base, /::selection\s*\{[^}]*background:\s*rgba\(255,\s*157,\s*190/);
  assert.match(base, /\*\s*\{\s*scrollbar-width:\s*thin;\s*scrollbar-color:/);
  assert.match(base, /::-webkit-scrollbar-thumb\s*\{[^}]*background-color:\s*rgba\(195,\s*185,\s*255/);
  assert.match(base, /textarea::-webkit-resizer\s*\{[^}]*data:image\/svg\+xml/);
  assert.match(base, /input:-webkit-autofill,[\s\S]*?-webkit-text-fill-color:\s*var\(--ink\)/);
  assert.match(base, /input:-webkit-autofill:focus,[\s\S]*?box-shadow:\s*0 0 0 1000px #fff inset/);
  assert.match(base, /button\s*\{[^}]*appearance:\s*none/);
  assert.match(base, /input,\s*textarea\s*\{\s*caret-color:\s*var\(--plum\)/);
});

test("app.js initializes controls, syncs programmatic values and closes popups with overlays", () => {
  const app = read("js/app.js");
  assert.match(app, /window\.FootprintsControls\.init\(\)/);
  assert.match(app, /syncControl\(kindEl\)/);
  assert.match(app, /syncControl\(dateEl\)/);
  assert.match(app, /syncControl\(birthEl\)/);
  assert.match(app, /focusControl\(dateEl\)/);
  assert.match(app, /UI\.onOverlayClose\("quickUpload", function \(\) \{ closeControlPopups\(\); \}\)/);
  assert.match(app, /UI\.onOverlayClose\("editorBackdrop", function \(\) \{ resetPolish\(\); closeControlPopups\(\); resetEditorState\(\); \}\)/);
});
