const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("index.html wires motion.css, dream canvas and dream.js before app.js", () => {
  const html = read("index.html");
  assert.match(html, /<link[^>]+href="css\/motion\.css\?v=[^"]+"[^>]*>/);
  assert.match(html, /<canvas[^>]+id="dreamCanvas"[^>]+aria-hidden="true"[^>]*>/);
  assert.ok(html.indexOf("js/dream.js") > 0);
  assert.ok(html.indexOf("js/dream.js") < html.indexOf("js/app.js"));
});

test("motion.css defines dream layer and dream-webgl overrides", () => {
  const css = read("css/motion.css");
  assert.match(css, /\.dream-canvas\s*\{[^}]*position:\s*fixed/);
  assert.match(css, /body\.dream-webgl[^{]*\.chapter-hero[^{]*\{[^}]*background:\s*transparent/);
  assert.match(css, /body\.dream-webgl[^{]*\.home-ending[^{]*\{[^}]*background:\s*transparent/);
});
