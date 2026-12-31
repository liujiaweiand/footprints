const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function stripMedia(css, headerPattern) {
  let out = "";
  let i = 0;
  const re = new RegExp("@media\\s*" + headerPattern + "\\s*\\{", "g");
  while (i < css.length) {
    re.lastIndex = i;
    const m = re.exec(css);
    if (!m) {
      out += css.slice(i);
      break;
    }
    out += css.slice(i, m.index);
    let depth = 1;
    let j = m.index + m[0].length;
    while (j < css.length && depth > 0) {
      const ch = css[j];
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
      j += 1;
    }
    i = j;
  }
  return out;
}

function unguarded(css, mediaPattern) {
  return stripMedia(stripMedia(css, mediaPattern), "\\(prefers-reduced-motion:\\s*reduce\\)");
}

test("index.html declares mobile viewport-fit, theme color and no auto-detected links", () => {
  const html = read("index.html");
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1\.0, viewport-fit=cover"/);
  assert.match(html, /<meta name="theme-color" content="#FFFBF5"/);
  assert.match(html, /<meta name="format-detection" content="[^"]*telephone=no/);
});

test("fonts load early via preconnect and link tags instead of CSS @import", () => {
  const html = read("index.html");
  const base = read("css/base.css");
  assert.match(html, /<link rel="preconnect" href="https:\/\/cdn\.jsdelivr\.net" crossorigin/);
  assert.ok(html.includes("lxgw-wenkai-webfont@1.7.0/lxgwwenkai-regular.css"));
  assert.ok(html.includes("lxgw-wenkai-webfont@1.7.0/lxgwwenkai-bold.css"));
  assert.ok(html.includes("@fontsource/baloo-2@5.0.0/index.css"));
  assert.doesNotMatch(base, /@import\s+url\(["']https:\/\//);
  assert.ok(html.indexOf("lxgwwenkai-regular.css") < html.indexOf("css/base.css"));
});

test("local asset cache versions stay in sync after bumping", () => {
  const html = read("index.html");
  const refs = Array.from(html.matchAll(/(?:href|src)="([^"]+\.(?:css|js)(?:\?[^"]*)?)"/g)).map((m) => m[1]);
  const local = refs.filter((ref) => !/^(?:https?:|data:|\/\/)/.test(ref));
  assert.ok(local.length >= 15, "expected local css/js asset references");
  const versions = local.map((ref) => {
    const match = /\?v=([0-9a-z]+)$/.exec(ref);
    assert.ok(match, "local asset missing ?v= cache version: " + ref);
    assert.match(match[1], /^\d{8}[a-z]+$/, "unexpected cache version format in " + ref);
    return match[1];
  });
  assert.equal(new Set(versions).size, 1);
  assert.ok(versions[0] >= "20261231b", "cache version regressed: " + versions[0]);
});

test("base.css prevents iOS input zoom, text autosizing and double-tap zoom", () => {
  const css = read("css/base.css");
  assert.match(css, /html\s*\{[^}]*text-size-adjust:\s*100%/);
  assert.match(css, /-webkit-text-size-adjust:\s*100%/);
  assert.match(css, /input\[type="text"\][\s\S]*?\{[^}]*font-size:\s*16px/);
  assert.match(css, /button,\s*a,\s*\[role="button"\],\s*input,\s*select,\s*textarea\s*\{\s*touch-action:\s*manipulation;/);
});

test("form controls share custom select/date glyphs, single focus ring and styled file picker", () => {
  const base = read("css/base.css");
  const shell = read("css/shell.css");
  const home = read("css/home.css");
  const views = read("css/views.css");
  const html = read("index.html");
  const app = read("js/app.js");
  assert.match(base, /select\s*\{[^}]*appearance:\s*none[^}]*background-image:\s*url\("data:image\/svg\+xml/);
  assert.match(base, /input\[type="date"\]::-webkit-calendar-picker-indicator\s*\{[^}]*background:\s*transparent\s+url\("data:image\/svg\+xml/);
  assert.match(base, /select:focus\s*\{[^}]*outline:\s*3px solid transparent/);
  assert.match(shell, /\.file-pick\s*\{[^}]*min-height:\s*68px/);
  assert.match(shell, /\.file-pick-input\s*\{[^}]*position:\s*absolute[^}]*opacity:\s*0/);
  assert.match(shell, /\.file-pick:focus-within\s*\{[^}]*box-shadow/);
  assert.match(html, /<div class="file-pick">/);
  assert.match(html, /id="entryFiles"[^>]*class="file-pick-input"/);
  assert.match(app, /entryFilesInput\.addEventListener\("change", syncEntryFilesLabel\)/);
  assert.match(base, /--radius-control:\s*14px/);
  assert.match(base, /border-radius:\s*var\(--radius-control\)/);
  assert.match(base, /input:disabled,\s*textarea:disabled,\s*select:disabled\s*\{[^}]*cursor:\s*not-allowed/);
  assert.match(shell, /\.file-pick\s*\{[^}]*border-radius:\s*var\(--radius-control\)/);
  assert.match(shell, /\.overlay-actions\s*\{[^}]*flex-wrap:\s*wrap/);
  assert.match(shell, /\.overlay-close:disabled\s*\{[^}]*opacity:\s*\.55/);
  assert.match(shell, /\.lb-round:focus-visible\s*\{[^}]*outline-color:\s*var\(--butter\)/);
  assert.match(home, /\.pola-btn:focus-visible\s*\{[^}]*outline:\s*3px solid var\(--plum\)/);
  assert.match(views, /\.tl-thumb:focus-visible\s*\{[^}]*outline:\s*3px solid var\(--plum\)/);
});

test("touch targets meet the 44px mobile minimum or expand via pseudo hit area", () => {
  const base = read("css/base.css");
  const shell = read("css/shell.css");
  const home = read("css/home.css");
  const views = read("css/views.css");
  assert.match(base, /\.btn\s*\{[^}]*min-height:\s*44px/);
  assert.match(base, /\.password-toggle\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px/);
  assert.match(base, /\.password-wrap input\s*\{[^}]*padding-right:\s*54px/);
  assert.match(shell, /\.overlay-close\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px/);
  assert.match(shell, /\.login-switch-btn::after\s*\{[^}]*inset:\s*-12px -8px/);
  assert.match(shell, /\.quick-thumb-remove::after\s*\{[^}]*inset:\s*-5px/);
  assert.match(views, /\.month-chip\s*\{[^}]*min-height:\s*44px/);
  assert.doesNotMatch(views, /\.month-chip\s*\{[^}]*min-height:\s*(36|38)px/);
  assert.match(views, /\.gallery-back\.btn\.ghost\s*\{[^}]*min-height:\s*44px/);
  assert.match(home, /\.section-head > \.btn\.ghost\s*\{[^}]*min-height:\s*44px/);
  assert.match(views, /#view-settings \.form-actions \.btn\s*\{[^}]*min-height:\s*44px/);
  assert.match(shell, /\.ai-polish-btn\.btn\s*\{[^}]*min-height:\s*44px/);
  assert.match(shell, /\.ai-result-actions \.btn\s*\{[^}]*min-height:\s*44px/);
  assert.doesNotMatch(shell, /\.ai-polish-btn\.btn\s*\{[^}]*min-height:\s*(36|38)px/);
  assert.doesNotMatch(shell, /\.ai-result-actions \.btn\s*\{[^}]*min-height:\s*(36|38)px/);
});

test("safe-area insets cover login, topbar, views, fixed controls and mobile lightbox", () => {
  const shell = read("css/shell.css");
  assert.match(shell, /\.login-view\s*\{[^}]*env\(safe-area-inset-top/s);
  assert.match(shell, /\.topbar\s*\{[^}]*env\(safe-area-inset-top/s);
  assert.match(shell, /padding:\s*calc\(14px \+ env\(safe-area-inset-top\)\) max\(18px, env\(safe-area-inset-right/);
  assert.match(shell, /\.view\s*\{[^}]*padding-top:\s*calc\(76px \+ env\(safe-area-inset-top/);
  assert.match(shell, /#uploadFab\s*\{[^}]*right:\s*calc\(18px \+ env\(safe-area-inset-right/);
  assert.match(shell, /\.lb-stage\s*\{[^}]*env\(safe-area-inset-left/);
  assert.match(shell, /\.lb-delete\s*\{[^}]*left:\s*max\(12px, env\(safe-area-inset-left/);
});

test("mobile lightbox uses small viewport units instead of vh", () => {
  const shell = read("css/shell.css");
  const mobile = shell.slice(shell.indexOf("@media (max-width: 860px)"));
  assert.match(mobile, /#lbImg\s*\{[^}]*max-height:\s*min\(72svh/);
  assert.match(mobile, /#lbFrame\s*\{[^}]*min-height:\s*min\(190px, 24svh\)/);
  assert.doesNotMatch(mobile, /#lbImg\s*\{[^}]*72vh/);
});

test("mobile performance trims live backdrop blur on fixed nav and lightbox root", () => {
  const shell = read("css/shell.css");
  const tail = shell.slice(shell.lastIndexOf("/* ── 移动端收口"));
  assert.match(tail, /\.brand-chip,\s*\.dock\s*\{[^}]*backdrop-filter:\s*none/);
  assert.match(tail, /#lightbox\s*\{[^}]*backdrop-filter:\s*none/);
  assert.match(tail, /#lightbox\s*\{[^}]*background-color:\s*#3A2F5C/);
  assert.match(tail, /\.lb-zoom\s*\{[^}]*backdrop-filter:\s*none/);
});

test("hover transforms are guarded behind (hover: hover) so mobile taps do not stick", () => {
  const base = read("css/base.css");
  const shell = read("css/shell.css");
  const home = read("css/home.css");
  const views = read("css/views.css");

  assert.match(base, /@media\s*\(hover:\s*hover\)\s*\{\s*\.btn:hover\s*\{/);
  assert.match(home, /@media\s*\(hover:\s*hover\)\s*\{\s*\.pola-btn:hover\s*\{/);
  assert.match(views, /@media\s*\(hover:\s*hover\)\s*\{\s*\.month-chip:hover\s*\{/);
  assert.match(views, /@media\s*\(hover:\s*hover\)\s*\{\s*\.tag-stack:hover\s*\{/);
  assert.match(home, /@media\s*\(hover:\s*hover\)\s*\{\s*\.hero-pola-slot:hover\s*\{/);
  assert.match(home, /@media\s*\(hover:\s*hover\)\s*\{\s*\.wall-col:hover\s*\{/);
  assert.match(home, /@media\s*\(hover:\s*hover\)\s*\{\s*\.wall-col \.pola-btn:hover\s*\{/);
  assert.match(views, /@media\s*\(hover:\s*hover\)\s*\{\s*\.gallery-col:hover\s*\{/);
  assert.match(views, /@media\s*\(hover:\s*hover\)\s*\{\s*\.gallery-col \.pola-btn:hover\s*\{/);

  const baseLeft = unguarded(base, "\\(hover:\\s*hover\\)");
  const shellLeft = unguarded(shell, "\\(hover:\\s*hover\\)");
  const homeLeft = unguarded(home, "\\(hover:\\s*hover\\)");
  const viewsLeft = unguarded(views, "\\(hover:\\s*hover\\)");

  assert.doesNotMatch(baseLeft, /\.btn:hover\s*\{/);
  assert.doesNotMatch(baseLeft, /\.password-toggle:hover\s*\{/);
  assert.doesNotMatch(shellLeft, /\.dock button:hover\s*\{/);
  assert.doesNotMatch(shellLeft, /#uploadFab:hover\s*\{/);
  assert.doesNotMatch(shellLeft, /\.overlay-close:hover\s*\{/);
  assert.doesNotMatch(shellLeft, /\.quick-dropzone:hover\s*\{/);
  assert.doesNotMatch(shellLeft, /\.quick-add:hover\s*\{/);
  assert.doesNotMatch(shellLeft, /\.lb-round:hover\s*\{/);
  assert.doesNotMatch(homeLeft, /\.pola-btn:hover\s*\{/);
  assert.doesNotMatch(homeLeft, /\.mile-card:hover\s*\{/);
  assert.doesNotMatch(homeLeft, /\.wall-col:hover\s*\{/);
  assert.doesNotMatch(homeLeft, /\.wall-col \.pola-btn:hover\s*\{/);
  assert.doesNotMatch(viewsLeft, /\.month-chip:hover\s*\{/);
  assert.doesNotMatch(viewsLeft, /\.tag-stack:hover\s*\{/);
  assert.doesNotMatch(viewsLeft, /\.tl-card:hover\s*\{/);
  assert.doesNotMatch(viewsLeft, /\.tl-thumb:hover\s*\{/);
  assert.doesNotMatch(viewsLeft, /\.gallery-col:hover\s*\{/);
  assert.doesNotMatch(viewsLeft, /\.gallery-col \.pola-btn:hover\s*\{/);
});
