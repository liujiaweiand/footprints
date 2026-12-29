const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

/* ── 纯函数与乐谱数据 ─────────────────────────────────────────── */

const music = require("../js/music.js");

test("parsePreference: defaults on, only explicit off disables", () => {
  assert.equal(music.parsePreference(null), true);
  assert.equal(music.parsePreference(undefined), true);
  assert.equal(music.parsePreference(""), true);
  assert.equal(music.parsePreference("on"), true);
  assert.equal(music.parsePreference("off"), false);
  assert.equal(music.parsePreference(" OFF "), false);
  assert.equal(music.serializePreference(true), "on");
  assert.equal(music.serializePreference(false), "off");
});

test("midiToFreq maps A4 to 440Hz and octaves double", () => {
  assert.equal(music.midiToFreq(69), 440);
  assert.ok(Math.abs(music.midiToFreq(81) - 880) < 1e-6);
  assert.ok(Math.abs(music.midiToFreq(57) - 220) < 1e-6);
});

test("song exposes a 16-bar, 48-beat, 66 BPM loop with valid sorted events", () => {
  const s = music.song;
  assert.equal(s.bpm, 66);
  assert.equal(s.beatsPerBar, 3);
  assert.equal(s.bars, 16);
  assert.equal(s.loopBeats, 48);
  assert.ok(Array.isArray(s.events) && s.events.length > 100);
  const kinds = { melody: 0, arp: 0, pad: 0 };
  let prevBeat = -1;
  s.events.forEach((ev) => {
    assert.ok(ev.beat >= 0 && ev.beat < s.loopBeats, "beat in range: " + ev.beat);
    assert.ok(ev.beat >= prevBeat, "events sorted by beat");
    prevBeat = ev.beat;
    assert.ok(ev.midi >= 36 && ev.midi <= 84, "midi in range: " + ev.midi);
    assert.ok(ev.dur > 0 && ev.dur <= 4, "dur valid: " + ev.dur);
    assert.ok(ev.vel > 0 && ev.vel <= 1, "vel valid: " + ev.vel);
    assert.ok(Object.prototype.hasOwnProperty.call(kinds, ev.kind));
    kinds[ev.kind] += 1;
  });
  assert.equal(kinds.melody, 51);
  assert.ok(kinds.arp >= 48, "arp covers every bar");
  assert.ok(kinds.pad >= 48, "pad covers every bar");
  const melody = s.events.filter((e) => e.kind === "melody");
  assert.equal(melody[0].beat, 0);
  assert.equal(melody[0].midi, 67);
  const lastMelody = melody[melody.length - 1];
  assert.equal(lastMelody.beat, 46);
  assert.equal(lastMelody.dur, 2);
  assert.ok(lastMelody.beat + lastMelody.dur <= s.loopBeats);
});

test("song phrases carry the expected Brahms Lullaby opening", () => {
  const melody = music.song.events.filter((e) => e.kind === "melody");
  const opening = melody.slice(0, 8).map((e) => [e.beat, e.midi, e.dur]);
  assert.deepEqual(opening, [
    [0, 67, 0.5],
    [0.5, 67, 0.5],
    [1, 70, 1.5],
    [2.5, 67, 0.5],
    [3, 67, 1],
    [4, 70, 1],
    [6, 67, 0.5],
    [6.5, 70, 0.5],
  ]);
  const cadence = melody.slice(-6).map((e) => [e.beat, e.midi, e.dur]);
  assert.deepEqual(cadence, [
    [42, 67, 0.5],
    [42.5, 63, 0.5],
    [43, 68, 1],
    [44, 67, 1],
    [45, 65, 1],
    [46, 63, 2],
  ]);
});

/* ── VM 运行环境桩（假 DOM / 假 AudioContext / 假时钟） ────────── */

function createParam(value) {
  return {
    value: value == null ? 0 : value,
    calls: [],
    setValueAtTime(v, t) { this.calls.push(["set", v, t]); this.value = v; },
    linearRampToValueAtTime(v, t) { this.calls.push(["linear", v, t]); this.value = v; },
    exponentialRampToValueAtTime(v, t) { this.calls.push(["exp", v, t]); this.value = v; },
    cancelScheduledValues(t) { this.calls.push(["cancel", t]); },
  };
}

function createNode() {
  return {
    connected: [],
    disconnected: false,
    connect(dest) { this.connected.push(dest); return dest; },
    disconnect() { this.disconnected = true; },
  };
}

function createAudioEnv(opts) {
  const options = opts || {};
  const instances = [];
  function FakeAudioContext() {
    this.state = options.startRunning ? "running" : "suspended";
    this.currentTime = 0;
    this.sampleRate = 8000;
    this.destination = createNode();
    this.allowResume = options.allowResume !== false;
    this.resumeCalls = 0;
    this.suspendCalls = 0;
    this.closeCalls = 0;
    this.oscillators = [];
    this.gains = [];
    this.onstatechange = null;
    instances.push(this);
  }
  FakeAudioContext.prototype.resume = function () {
    this.resumeCalls += 1;
    if (this.allowResume) {
      this.state = "running";
      if (typeof this.onstatechange === "function") this.onstatechange();
    }
    return Promise.resolve();
  };
  FakeAudioContext.prototype.suspend = function () {
    this.suspendCalls += 1;
    this.state = "suspended";
    return Promise.resolve();
  };
  FakeAudioContext.prototype.close = function () {
    this.closeCalls += 1;
    this.state = "closed";
    return Promise.resolve();
  };
  FakeAudioContext.prototype.createGain = function () {
    const g = createNode();
    g.gain = createParam(1);
    this.gains.push(g);
    return g;
  };
  FakeAudioContext.prototype.createOscillator = function () {
    const o = createNode();
    o.type = "sine";
    o.frequency = createParam(440);
    o.detune = createParam(0);
    o.starts = [];
    o.stops = [];
    o.waves = [];
    o.start = function (t) { o.starts.push(t); };
    o.stop = function (t) { o.stops.push(t); };
    o.setPeriodicWave = function (w) { o.waves.push(w); };
    this.oscillators.push(o);
    return o;
  };
  FakeAudioContext.prototype.createPeriodicWave = function (real, imag) {
    return { real, imag };
  };
  FakeAudioContext.prototype.createBiquadFilter = function () {
    const f = createNode();
    f.type = "lowpass";
    f.frequency = createParam(350);
    f.Q = createParam(1);
    return f;
  };
  FakeAudioContext.prototype.createConvolver = function () {
    const c = createNode();
    c.buffer = null;
    return c;
  };
  FakeAudioContext.prototype.createDelay = function () {
    const d = createNode();
    d.delayTime = createParam(0);
    return d;
  };
  FakeAudioContext.prototype.createDynamicsCompressor = function () {
    const c = createNode();
    c.threshold = createParam(-24);
    c.knee = createParam(30);
    c.ratio = createParam(12);
    c.attack = createParam(0.003);
    c.release = createParam(0.25);
    return c;
  };
  FakeAudioContext.prototype.createStereoPanner = function () {
    const p = createNode();
    p.pan = createParam(0);
    return p;
  };
  FakeAudioContext.prototype.createBuffer = function (ch, len, rate) {
    const channels = Array.from({ length: ch }, () => new Float32Array(len));
    return {
      numberOfChannels: ch,
      length: len,
      sampleRate: rate,
      getChannelData(i) { return channels[i]; },
    };
  };
  return { FakeAudioContext, instances };
}

function createClock() {
  let seq = 1;
  const intervals = new Map();
  const timeouts = new Map();
  return {
    intervals,
    timeouts,
    setInterval(fn, ms) {
      const id = seq++;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearInterval(id) { intervals.delete(id); },
    setTimeout(fn, ms) {
      const id = seq++;
      timeouts.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) { timeouts.delete(id); },
    runIntervals() {
      Array.from(intervals.values()).forEach((entry) => entry.fn());
    },
    flushTimeouts() {
      const list = Array.from(timeouts.values());
      timeouts.clear();
      list.forEach((entry) => entry.fn());
    },
  };
}

function createButton() {
  const attrs = {};
  const listeners = {};
  return {
    hidden: true,
    attrs,
    listeners,
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener(type, fn) { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); },
    click() {
      (listeners.click || []).slice().forEach((fn) => fn({ target: this, preventDefault() {} }));
    },
  };
}

function createDoc(button) {
  const listeners = {};
  return {
    hidden: false,
    button,
    listeners,
    getElementById(id) { return id === "bgmToggle" ? button : null; },
    addEventListener(type, fn, capture) {
      (listeners[type] = listeners[type] || []).push({ fn, capture: !!capture });
    },
    removeEventListener(type, fn, capture) {
      listeners[type] = (listeners[type] || []).filter((l) => !(l.fn === fn && l.capture === !!capture));
    },
    dispatch(type, event) {
      (listeners[type] || []).slice().forEach((l) => l.fn(event));
    },
    count(type) { return (listeners[type] || []).length; },
  };
}

function loadMusicEnv(opts) {
  const options = opts || {};
  const audio = createAudioEnv({ allowResume: options.allowResume, startRunning: options.startRunning });
  const clock = createClock();
  const button = createButton();
  const doc = createDoc(button);
  const storageData = Object.assign({}, options.storage || {});
  const storage = options.brokenStorage
    ? {
        getItem() { throw new Error("denied"); },
        setItem() { throw new Error("denied"); },
      }
    : {
        data: storageData,
        getItem(k) { return Object.prototype.hasOwnProperty.call(this.data, k) ? this.data[k] : null; },
        setItem(k, v) { this.data[k] = String(v); },
      };
  const sandbox = {
    document: doc,
    localStorage: storage,
    AudioContext: options.noAudio ? undefined : audio.FakeAudioContext,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    Float32Array,
    Math,
    Promise,
  };
  sandbox.window = sandbox;
  vm.runInNewContext(read("js/music.js"), sandbox);
  return { M: sandbox.FootprintsMusic, audio, clock, button, doc, storage, sandbox };
}

function flushMicrotasks() {
  return Promise.resolve().then(() => Promise.resolve()).then(() => Promise.resolve());
}

function clickThroughButton(env) {
  env.doc.dispatch("click", { target: env.button, preventDefault() {} });
  env.button.click();
}

/* ── 引擎状态机测试 ───────────────────────────────────────────── */

test("init: without AudioContext hides the button and never throws", () => {
  const env = loadMusicEnv({ noAudio: true });
  assert.doesNotThrow(() => {
    assert.equal(env.M.init(), false);
  });
  assert.equal(env.button.hidden, true);
  assert.equal(env.M.state().supported, false);
  assert.equal(env.M.state().playing, false);
});

test("init: missing/blocked localStorage still defaults to enabled", async () => {
  const env = loadMusicEnv({ brokenStorage: true, allowResume: true });
  assert.equal(env.M.init(), true);
  await flushMicrotasks();
  assert.equal(env.M.state().enabled, true);
  assert.equal(env.M.state().playing, true);
  assert.doesNotThrow(() => env.M.setEnabled(false));
  assert.doesNotThrow(() => env.M.setEnabled(true));
});

test("autoplay blocked: arms gesture listeners and starts on first non-button gesture", async () => {
  const env = loadMusicEnv({ allowResume: false, startRunning: false });
  assert.equal(env.M.init(), true);
  await flushMicrotasks();
  const blockedState = env.M.state();
  assert.equal(blockedState.enabled, true);
  assert.equal(blockedState.playing, false);
  assert.equal(blockedState.unlocked, false);
  assert.equal(blockedState.supported, true);
  assert.equal(env.button.hidden, false);
  assert.equal(env.button.getAttribute("aria-pressed"), "false");
  assert.equal(env.button.getAttribute("aria-label"), "开启背景音乐");
  assert.equal(env.button.getAttribute("data-state"), "pending");
  assert.equal(env.doc.count("pointerdown"), 1);
  assert.equal(env.doc.count("touchend"), 1);
  assert.equal(env.doc.count("click"), 1);
  assert.equal(env.doc.count("keydown"), 1);

  const ctx = env.audio.instances[0];
  ctx.allowResume = true;
  env.doc.dispatch("click", { target: { id: "loginBtn" }, preventDefault() {} });
  await flushMicrotasks();
  assert.equal(env.M.state().enabled, true);
  assert.equal(env.M.state().playing, true);
  assert.equal(env.M.state().unlocked, true);
  assert.equal(env.button.getAttribute("aria-pressed"), "true");
  assert.equal(env.button.getAttribute("aria-label"), "关闭背景音乐");
  assert.equal(env.button.getAttribute("data-playing"), "true");
  assert.equal(env.button.getAttribute("data-state"), "playing");
  assert.equal(env.doc.count("click"), 0);
  assert.ok(ctx.oscillators.length >= 3, "schedules voices on start");
  assert.equal(env.clock.intervals.size, 1);
});

test("pending toggle tap starts playback and stays enabled instead of double-toggling", async () => {
  const env = loadMusicEnv({ allowResume: false, startRunning: false });
  env.M.init();
  await flushMicrotasks();
  const ctx = env.audio.instances[0];
  // global capture listener must ignore events on the toggle button itself
  env.doc.dispatch("click", { target: env.button, preventDefault() {} });
  await flushMicrotasks();
  assert.equal(ctx.resumeCalls, 1, "only the init resume happened so far");

  ctx.allowResume = true;
  clickThroughButton(env);
  await flushMicrotasks();
  assert.equal(env.M.state().enabled, true);
  assert.equal(env.M.state().playing, true);
  assert.equal(env.storage.data["footprints.bgm"], undefined);
});

test("playing toggle off persists off and fades/suspends; toggle on resumes and persists on", async () => {
  const env = loadMusicEnv({ allowResume: true });
  env.M.init();
  await flushMicrotasks();
  const ctx = env.audio.instances[0];
  assert.equal(env.M.state().playing, true);

  env.button.click();
  assert.equal(env.M.state().enabled, false);
  assert.equal(env.M.state().playing, false);
  assert.equal(env.storage.data["footprints.bgm"], "off");
  assert.equal(env.button.getAttribute("aria-pressed"), "false");
  assert.equal(env.button.getAttribute("aria-label"), "开启背景音乐");
  assert.equal(env.button.getAttribute("data-state"), "off");
  assert.equal(env.button.getAttribute("data-playing"), null);
  assert.equal(env.clock.intervals.size, 0);
  assert.equal(env.clock.timeouts.size, 1);
  env.clock.flushTimeouts();
  assert.equal(ctx.suspendCalls, 1);
  assert.equal(ctx.state, "suspended");
  assert.ok(ctx.gains.some((g) => g.disconnected), "old session bus is disconnected so tails cannot ghost on resume");

  env.button.click();
  await flushMicrotasks();
  assert.equal(env.M.state().enabled, true);
  assert.equal(env.M.state().playing, true);
  assert.equal(env.storage.data["footprints.bgm"], "on");
  assert.equal(env.button.getAttribute("aria-pressed"), "true");
  assert.equal(env.clock.intervals.size, 1);
});

test("stored off preference prevents autoplay until the user taps the button", async () => {
  const env = loadMusicEnv({ storage: { "footprints.bgm": "off" }, allowResume: true });
  env.M.init();
  await flushMicrotasks();
  assert.equal(env.audio.instances.length, 0, "no AudioContext is created while off");
  assert.equal(env.M.state().enabled, false);
  assert.equal(env.M.state().playing, false);
  assert.equal(env.button.getAttribute("data-state"), "off");
  assert.equal(env.button.getAttribute("aria-label"), "开启背景音乐");

  env.button.click();
  await flushMicrotasks();
  const ctx = env.audio.instances[0];
  assert.equal(ctx.resumeCalls, 1);
  assert.equal(env.M.state().enabled, true);
  assert.equal(env.M.state().playing, true);
  assert.equal(env.storage.data["footprints.bgm"], "on");
});

test("visibilitychange suspends on hide and resumes a single scheduler on show", async () => {
  const env = loadMusicEnv({ allowResume: true });
  env.M.init();
  await flushMicrotasks();
  const ctx = env.audio.instances[0];
  assert.equal(env.clock.intervals.size, 1);

  env.doc.hidden = true;
  env.doc.dispatch("visibilitychange", {});
  assert.equal(env.M.state().playing, false);
  assert.equal(env.clock.intervals.size, 0);
  assert.equal(ctx.suspendCalls, 1);
  assert.equal(ctx.state, "suspended");

  env.doc.hidden = false;
  env.doc.dispatch("visibilitychange", {});
  await flushMicrotasks();
  assert.equal(env.M.state().playing, true);
  assert.equal(env.clock.intervals.size, 1);
});

test("scheduler loops seamlessly past the 48-beat loop boundary in small ticks", async () => {
  const env = loadMusicEnv({ allowResume: true });
  env.M.init();
  await flushMicrotasks();
  const ctx = env.audio.instances[0];
  const firstCount = ctx.oscillators.length;
  assert.ok(firstCount > 0);
  assert.equal(env.clock.intervals.size, 1);

  let maxPerTick = 0;
  for (let i = 1; i <= 1900; i += 1) {
    ctx.currentTime = Math.round(i * 50) / 1000;
    const before = ctx.oscillators.length;
    env.clock.runIntervals();
    const delta = ctx.oscillators.length - before;
    if (delta > maxPerTick) maxPerTick = delta;
  }
  const starts = ctx.oscillators.map((o) => o.starts[0]);
  const loopSeconds = 60 / music.song.bpm * music.song.loopBeats;
  assert.ok(starts.some((t) => t > loopSeconds), "schedules events into the second loop");
  assert.ok(starts.some((t) => t > loopSeconds * 2), "schedules events into the third loop");
  assert.ok(maxPerTick <= 12, "no catch-up burst per 50ms tick: " + maxPerTick);
  assert.equal(env.clock.intervals.size, 1);
});

test("scheduler drops stale events after a main-thread stall instead of firing a chord burst", async () => {
  const env = loadMusicEnv({ allowResume: true });
  env.M.init();
  await flushMicrotasks();
  const ctx = env.audio.instances[0];
  ctx.currentTime = 20;
  const before = ctx.oscillators.length;
  env.clock.runIntervals();
  const delta = ctx.oscillators.length - before;
  assert.ok(delta > 0, "schedules upcoming events");
  assert.ok(delta < 20, "does not replay every overdue event: " + delta);
  const starts = ctx.oscillators.slice(before).map((o) => o.starts[0]);
  assert.ok(starts.every((t) => t >= 20 - 0.13), "no stale events started in the past");
});

test("scheduler stays idle when the context is not running", async () => {
  const env = loadMusicEnv({ allowResume: true });
  env.M.init();
  await flushMicrotasks();
  const ctx = env.audio.instances[0];
  const before = ctx.oscillators.length;
  ctx.state = "suspended";
  env.clock.runIntervals();
  assert.equal(ctx.oscillators.length, before);
});

test("init while hidden arms playback when the page becomes visible", async () => {
  const env = loadMusicEnv({ allowResume: false });
  env.doc.hidden = true;
  env.M.init();
  await flushMicrotasks();
  assert.equal(env.audio.instances.length, 0);
  assert.equal(env.M.state().playing, false);

  env.doc.hidden = false;
  env.doc.dispatch("visibilitychange", {});
  await flushMicrotasks();
  assert.equal(env.audio.instances.length, 1);
  assert.equal(env.doc.count("click"), 1, "gesture listeners armed after becoming visible");

  env.audio.instances[0].allowResume = true;
  env.doc.dispatch("click", { target: { id: "hero" }, preventDefault() {} });
  await flushMicrotasks();
  assert.equal(env.M.state().playing, true);
});

test("init is idempotent and destroy cleans listeners and closes context", async () => {
  const env = loadMusicEnv({ allowResume: true });
  env.M.init();
  env.M.init();
  await flushMicrotasks();
  assert.equal(env.button.listeners.click.length, 1);
  assert.equal(env.doc.count("visibilitychange"), 1);
  const ctx = env.audio.instances[0];
  env.M.destroy();
  assert.equal(env.clock.intervals.size, 0);
  assert.equal(env.doc.count("visibilitychange"), 0);
  assert.equal(env.button.listeners.click.length, 0);
  assert.equal(ctx.closeCalls, 1);
  assert.equal(env.M.state().playing, false);
});

/* ── 静态契约：按钮 / 图标 / 样式 / 接入顺序 ─────────────────── */

test("index.html wires bgm toggle, music icons, script order and app boot init", () => {
  const html = read("index.html");
  const app = read("js/app.js");
  assert.match(html, /<symbol id="ico-music" viewBox="0 0 24 24">/);
  assert.match(html, /<symbol id="ico-music-off" viewBox="0 0 24 24">/);
  const button = html.match(/<button[^>]*id="bgmToggle"[^>]*>/);
  assert.ok(button, "bgmToggle button missing");
  assert.match(button[0], /class="bgm-toggle"/);
  assert.match(button[0], /type="button"/);
  assert.match(button[0], /aria-label="关闭背景音乐"/);
  assert.match(button[0], /aria-pressed="true"/);
  assert.match(button[0], /\bhidden\b/);
  const buttonHtml = html.match(/<button[^>]*id="bgmToggle"[\s\S]*?<\/button>/);
  assert.ok(buttonHtml, "bgmToggle full markup missing");
  assert.match(buttonHtml[0], /class="bgm-icon bgm-icon-on"/);
  assert.match(buttonHtml[0], /class="bgm-note"/);
  assert.match(buttonHtml[0], /class="bgm-wave bgm-wave-1"/);
  assert.match(buttonHtml[0], /class="bgm-wave bgm-wave-2"/);
  assert.ok(html.includes("js/music.js?v=20261229k"));
  assert.ok(html.indexOf("js/music.js") < html.indexOf("js/app.js"));
  assert.match(app, /window\.FootprintsMusic[\s\S]{0,80}\.init\(\)/);
  assert.match(app, /function boot\(\) \{\s*if \(window\.FootprintsMusic/);
});

test("shell.css styles a 46px safe-area bgm toggle with hover/reduced-motion guards", () => {
  const css = read("css/shell.css");
  const app = read("js/app.js");
  assert.match(css, /\.bgm-toggle\s*\{[^}]*width:\s*46px;[^}]*height:\s*46px/s);
  assert.match(css, /\.bgm-toggle\s*\{[^}]*left:\s*calc\(18px \+ env\(safe-area-inset-left/s);
  assert.match(css, /\.bgm-toggle\s*\{[^}]*bottom:\s*calc\(92px \+ env\(safe-area-inset-bottom/s);
  assert.match(css, /\.bgm-toggle\s*\{[^}]*z-index:\s*31/s);
  assert.match(css, /\.bgm-toggle\[hidden\]\s*\{[^}]*display:\s*none/);
  assert.match(css, /body:has\(#loginView:not\(\.hidden\)\)\s*\.bgm-toggle,\s*body\.login-open\s*\.bgm-toggle\s*\{[^}]*top:\s*calc\(14px \+ env\(safe-area-inset-top/s);
  assert.match(app, /document\.body\.classList\.add\("login-open"\)/);
  assert.match(app, /document\.body\.classList\.remove\("login-open"\)/);
  assert.match(css, /@media\s*\(hover:\s*hover\)\s*\{\s*\.bgm-toggle:hover\s*\{/);
  assert.match(css, /\.bgm-toggle\[data-playing="true"\]\s*\.bgm-icon\s*\{[^}]*animation:\s*bgm-sway/s);
  assert.match(css, /\.bgm-toggle\[data-playing="true"\]\s*\.bgm-note\s*\{[^}]*animation:\s*bgm-hop/s);
  assert.match(css, /\.bgm-toggle\[data-playing="true"\]\s*\.bgm-wave-1\s*\{[^}]*animation:\s*bgm-wave/s);
  assert.match(css, /\.bgm-toggle\[data-playing="true"\]\s*\.bgm-wave-2\s*\{[^}]*animation:\s*bgm-wave/s);
  assert.match(css, /\.bgm-toggle\[data-playing="true"\]::before\s*\{[^}]*animation:\s*bgm-ripple/s);
  assert.match(css, /\.bgm-toggle\[data-playing="true"\]::after\s*\{[^}]*animation:\s*bgm-ripple/s);
  assert.match(css, /@keyframes\s+bgm-hop\b/);
  assert.match(css, /@keyframes\s+bgm-wave\b/);
  assert.match(css, /@keyframes\s+bgm-ripple\b/);
  assert.match(css, /\.bgm-toggle::before,\s*\.bgm-toggle::after,\s*\.bgm-toggle \.bgm-note,\s*\.bgm-toggle \.bgm-wave\s*\{[^}]*animation:\s*none\s*!important/s);
  assert.match(css, /\.bgm-toggle:hover,\s*\.bgm-toggle:active\s*\{[^}]*transform:\s*none\s*!important/s);
});

test("music.js contains no innerHTML, emoji or external media", () => {
  const js = read("js/music.js");
  assert.doesNotMatch(js, /innerHTML/);
  assert.doesNotMatch(js, /https?:\/\//);
  assert.doesNotMatch(js, /new\s+Audio\s*\(/);
  assert.doesNotMatch(js, /[\u{1F300}-\u{1FAFF}]/u);
});
