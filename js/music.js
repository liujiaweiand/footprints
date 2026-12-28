/* ═══════════════════════════════════════════════════════════════
   music.js — 内置八音盒背景音乐（window.FootprintsMusic）
   - 公版《勃拉姆斯摇篮曲》旋律的自有八音盒编曲（3/4 拍、66 BPM、
     16 小节 = 48 拍无缝循环），Web Audio 实时合成，无音频文件。
   - 移动端浏览器禁止无手势自动出声：进入页面先尝试 resume()；被拦截
     时在首次 pointerdown / touchend / click / keydown 自动解锁起播。
   - 开关 #bgmToggle：偏好存 localStorage（默认开着），切后台挂起、
     回前台恢复；无 AudioContext 时隐藏按钮且不抛错。
   - Node 可直接 require 纯函数（parsePreference / midiToFreq / song）。
   ═══════════════════════════════════════════════════════════════ */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FootprintsMusic = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  var STORAGE_KEY = "footprints.bgm";
  var BPM = 66;
  var BEATS_PER_BAR = 3;
  var BARS = 16;
  var LOOP_BEATS = BARS * BEATS_PER_BAR;
  var LOOKAHEAD_MS = 50;
  var SCHEDULE_AHEAD_S = 0.25;
  var LATE_GRACE_S = 0.12;
  var START_DELAY_S = 0.12;
  var FADE_IN_S = 1.4;
  var FADE_OUT_S = 0.2;
  var MASTER_LEVEL = 0.88;
  var GESTURE_EVENTS = ["pointerdown", "touchend", "click", "keydown"];

  /* ── 乐谱：公版旋律（自有八音盒编曲），beat 从 0 起 ─────────── */
  /* [beat, midi, durBeats]：G4=67, Bb4=70, C5=72, D5=74, Eb5=75,
     F4=65, Ab4=68, Eb4=63 —— 取自公有领域 Brahms《Wiegenlied》Op.49-4 */
  var MELODY = [
    [0, 67, 0.5], [0.5, 67, 0.5], [1, 70, 1.5], [2.5, 67, 0.5],
    [3, 67, 1], [4, 70, 1],
    [6, 67, 0.5], [6.5, 70, 0.5], [7, 75, 1], [8, 74, 1.5], [9.5, 72, 0.5], [10, 72, 1], [11, 70, 1],
    [12, 65, 0.5], [12.5, 67, 0.5], [13, 68, 1], [14, 65, 1],
    [15, 65, 0.5], [15.5, 67, 0.5], [16, 68, 1],
    [18, 65, 0.5], [18.5, 68, 0.5], [19, 74, 0.5], [19.5, 72, 0.5], [20, 70, 1],
    [21, 74, 1], [22, 75, 1],
    [24, 63, 0.5], [24.5, 63, 0.5], [25, 75, 2], [27, 72, 0.5], [27.5, 68, 0.5], [28, 70, 2],
    [30, 67, 0.5], [30.5, 63, 0.5], [31, 68, 1], [32, 70, 1], [33, 72, 1],
    [34, 70, 2],
    [36, 63, 0.5], [36.5, 63, 0.5], [37, 75, 2], [39, 72, 0.5], [39.5, 68, 0.5], [40, 70, 2],
    [42, 67, 0.5], [42.5, 63, 0.5], [43, 68, 1], [44, 67, 1], [45, 65, 1], [46, 63, 2]
  ];

  var BAR_CHORDS = [
    "Eb", "Eb", "Eb", "Eb",
    "Fm7", "Fm7", "Bb7", "Eb",
    "Eb", "Ab", "Eb", "Eb",
    "Eb", "Ab", "Eb", "Eb"
  ];

  var CHORDS = {
    Eb: { arp: [51, 58, 63], pad: [51, 58, 63, 67] },
    Fm7: { arp: [53, 60, 68], pad: [53, 60, 63, 68] },
    Bb7: { arp: [46, 53, 62], pad: [58, 62, 65, 68] },
    Ab: { arp: [56, 60, 68], pad: [56, 60, 63, 68] }
  };

  function buildSong() {
    var events = [];
    var i;
    for (i = 0; i < MELODY.length; i += 1) {
      events.push({ beat: MELODY[i][0], midi: MELODY[i][1], dur: MELODY[i][2], vel: 0.9, kind: "melody" });
    }
    for (var bar = 0; bar < BARS; bar += 1) {
      var chord = CHORDS[BAR_CHORDS[bar]];
      for (var a = 0; a < chord.arp.length; a += 1) {
        events.push({
          beat: bar * BEATS_PER_BAR + a,
          midi: chord.arp[a],
          dur: 1,
          vel: a === 0 ? 0.42 : 0.34,
          kind: "arp"
        });
      }
      for (var p = 0; p < chord.pad.length; p += 1) {
        events.push({
          beat: bar * BEATS_PER_BAR,
          midi: chord.pad[p],
          dur: BEATS_PER_BAR,
          vel: 0.55,
          kind: "pad"
        });
      }
    }
    var order = { melody: 0, arp: 1, pad: 2 };
    events.sort(function (x, y) {
      if (x.beat !== y.beat) return x.beat - y.beat;
      if (order[x.kind] !== order[y.kind]) return order[x.kind] - order[y.kind];
      return x.midi - y.midi;
    });
    return {
      bpm: BPM,
      beatsPerBar: BEATS_PER_BAR,
      bars: BARS,
      loopBeats: LOOP_BEATS,
      events: events
    };
  }

  var SONG = buildSong();

  function parsePreference(raw) {
    if (raw == null) return true;
    return String(raw).trim().toLowerCase() !== "off";
  }

  function serializePreference(enabled) {
    return enabled ? "on" : "off";
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (Number(midi) - 69) / 12);
  }

  function clamp(value, min, max) {
    if (value < min) return min;
    if (value > max) return max;
    return value;
  }

  /* ── 运行时状态 ─────────────────────────────────────────────── */
  function createState() {
    return {
      inited: false,
      supported: true,
      enabled: true,
      playing: false,
      unlocked: false,
      win: null,
      doc: null,
      button: null,
      ctxCtor: null,
      ctx: null,
      master: null,
      bus: null,
      sessionBus: null,
      sessionPad: null,
      wave: null,
      timer: 0,
      suspendTimer: 0,
      originTime: 0,
      nextLoop: 0,
      nextIndex: 0,
      gestureBound: false,
      gestureHandler: null,
      visHandler: null,
      clickHandler: null,
      stateHandler: null
    };
  }

  var state = createState();

  function readPreference(win) {
    try {
      return win && win.localStorage ? win.localStorage.getItem(STORAGE_KEY) : null;
    } catch (error) {
      return null;
    }
  }

  function writePreference(win, value) {
    try {
      if (win && win.localStorage) win.localStorage.setItem(STORAGE_KEY, value);
    } catch (error) { /* 隐私模式等场景忽略 */ }
  }

  function setAttr(el, name, value) {
    if (el && typeof el.setAttribute === "function") el.setAttribute(name, value);
  }

  function removeAttr(el, name) {
    if (el && typeof el.removeAttribute === "function") el.removeAttribute(name);
  }

  function renderButton() {
    var b = state.button;
    if (!b) return;
    if (!state.supported) {
      b.hidden = true;
      return;
    }
    b.hidden = false;
    var mode = !state.enabled ? "off" : (state.playing ? "playing" : "pending");
    var active = state.enabled && state.playing;
    setAttr(b, "aria-pressed", active ? "true" : "false");
    setAttr(b, "aria-label", active ? "关闭背景音乐" : "开启背景音乐");
    setAttr(b, "title", active ? "背景音乐：开" : "背景音乐：关");
    setAttr(b, "data-state", mode);
    if (state.playing) setAttr(b, "data-playing", "true");
    else removeAttr(b, "data-playing");
  }

  /* ── Web Audio 图与音色 ─────────────────────────────────────── */
  function cancelParam(param, time) {
    if (param && typeof param.cancelScheduledValues === "function") param.cancelScheduledValues(time);
  }

  function buildGraph(ctx) {
    var master = ctx.createGain();
    master.gain.value = 0.0001;
    if (typeof master.gain.setValueAtTime === "function") master.gain.setValueAtTime(0.0001, ctx.currentTime);

    if (typeof ctx.createDynamicsCompressor === "function") {
      var comp = ctx.createDynamicsCompressor();
      if (comp.threshold) comp.threshold.value = -14;
      if (comp.knee) comp.knee.value = 12;
      if (comp.ratio) comp.ratio.value = 2.5;
      if (comp.attack) comp.attack.value = 0.01;
      if (comp.release) comp.release.value = 0.25;
      master.connect(comp);
      comp.connect(ctx.destination);
    } else {
      master.connect(ctx.destination);
    }

    var bus = ctx.createGain();
    var dry = ctx.createGain();
    dry.gain.value = 0.85;
    bus.connect(dry);
    dry.connect(master);

    if (typeof ctx.createConvolver === "function" && typeof ctx.createBuffer === "function") {
      try {
        var conv = ctx.createConvolver();
        var rate = ctx.sampleRate || 44100;
        var len = Math.max(1, Math.floor(rate * 1.4));
        var impulse = ctx.createBuffer(2, len, rate);
        for (var ch = 0; ch < 2; ch += 1) {
          var data = impulse.getChannelData(ch);
          for (var i = 0; i < len; i += 1) {
            var k = i / len;
            data[i] = (Math.random() * 2 - 1) * Math.pow(1 - k, 2.4);
          }
        }
        conv.buffer = impulse;
        var wet = ctx.createGain();
        wet.gain.value = 0.26;
        bus.connect(conv);
        conv.connect(wet);
        wet.connect(master);
      } catch (error) { /* 混响不可用时保持干声 */ }
    } else if (typeof ctx.createDelay === "function") {
      var delay = ctx.createDelay(0.6);
      delay.delayTime.value = 0.32;
      var fb = ctx.createGain();
      fb.gain.value = 0.26;
      var wetDelay = ctx.createGain();
      wetDelay.gain.value = 0.22;
      bus.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(wetDelay);
      wetDelay.connect(master);
    }

    state.master = master;
    state.bus = bus;
  }

  function getWave(ctx) {
    if (state.wave) return state.wave;
    if (typeof ctx.createPeriodicWave !== "function" || typeof Float32Array === "undefined") return null;
    try {
      var imag = new Float32Array([0, 1, 0.34, 0.18, 0.09, 0.05, 0.025]);
      var real = new Float32Array(imag.length);
      state.wave = ctx.createPeriodicWave(real, imag);
    } catch (error) {
      state.wave = null;
    }
    return state.wave;
  }

  function ensureContext() {
    if (state.ctx) return state.ctx;
    if (!state.ctxCtor) return null;
    try {
      var ctx = new state.ctxCtor();
      state.ctx = ctx;
      buildGraph(ctx);
      state.stateHandler = function () { onContextStateChange(ctx); };
      ctx.onstatechange = state.stateHandler;
      return ctx;
    } catch (error) {
      state.ctx = null;
      state.supported = false;
      if (state.button) state.button.hidden = true;
      return null;
    }
  }

  function schedulePluck(ctx, evt, at) {
    var isMelody = evt.kind === "melody";
    var freq = midiToFreq(evt.midi);
    var secPerBeat = 60 / SONG.bpm;
    var durSec = evt.dur * secPerBeat;
    var decay = clamp(2.2 - (evt.midi - 63) * 0.025, 0.9, 2.6);
    var ring = Math.max(durSec * 1.35, decay);
    var peak = evt.vel * (isMelody ? 0.25 : 0.2);

    var osc = ctx.createOscillator();
    var wave = getWave(ctx);
    if (wave && typeof osc.setPeriodicWave === "function") osc.setPeriodicWave(wave);
    else osc.type = "sine";
    if (osc.frequency && typeof osc.frequency.setValueAtTime === "function") {
      osc.frequency.setValueAtTime(freq, at);
    } else if (osc.frequency) {
      osc.frequency.value = freq;
    }

    var env = ctx.createGain();
    var g = env.gain;
    if (g && typeof g.setValueAtTime === "function") {
      g.setValueAtTime(0.0001, at);
      g.linearRampToValueAtTime(peak, at + 0.006);
      g.exponentialRampToValueAtTime(0.0001, at + ring);
    } else if (g) {
      g.value = peak;
    }

    osc.connect(env);
    var tail = env;
    if (typeof ctx.createStereoPanner === "function") {
      var panner = ctx.createStereoPanner();
      if (panner.pan) panner.pan.value = clamp((evt.midi - 66) / 48, -0.3, 0.3);
      env.connect(panner);
      tail = panner;
    }
    tail.connect(state.sessionBus || state.bus);

    osc.start(at);
    osc.stop(at + ring + 0.05);
  }

  function schedulePad(ctx, evt, at) {
    var freq = midiToFreq(evt.midi);
    var secPerBeat = 60 / SONG.bpm;
    var durSec = evt.dur * secPerBeat;
    var attack = 0.9;
    var release = 1.1;
    var peak = evt.vel * 0.085;

    var osc = ctx.createOscillator();
    osc.type = "triangle";
    if (osc.frequency && typeof osc.frequency.setValueAtTime === "function") {
      osc.frequency.setValueAtTime(freq, at);
    } else if (osc.frequency) {
      osc.frequency.value = freq;
    }

    var env = ctx.createGain();
    var g = env.gain;
    if (g && typeof g.setValueAtTime === "function") {
      g.setValueAtTime(0.0001, at);
      g.linearRampToValueAtTime(peak, at + attack);
      g.setValueAtTime(peak, at + Math.max(attack, durSec - release));
      g.linearRampToValueAtTime(0.0001, at + durSec + release);
    } else if (g) {
      g.value = peak;
    }

    osc.connect(env);
    env.connect(state.sessionPad || state.sessionBus || state.bus);
    osc.start(at);
    osc.stop(at + durSec + release + 0.05);
  }

  function scheduleTick() {
    var ctx = state.ctx;
    if (!state.playing || !ctx || ctx.state !== "running") return;
    var events = SONG.events;
    var secPerBeat = 60 / SONG.bpm;
    var now = ctx.currentTime;
    var horizon = now + SCHEDULE_AHEAD_S;
    var tooLate = now - LATE_GRACE_S;
    var guard = 0;
    while (guard < 512) {
      var evt = events[state.nextIndex];
      var absBeat = state.nextLoop * SONG.loopBeats + evt.beat;
      var at = state.originTime + absBeat * secPerBeat;
      if (at > horizon) break;
      if (at >= tooLate) {
        var when = at < now ? now + 0.005 : at;
        if (evt.kind === "pad") schedulePad(ctx, evt, when);
        else schedulePluck(ctx, evt, when);
      }
      state.nextIndex += 1;
      if (state.nextIndex >= events.length) {
        state.nextIndex = 0;
        state.nextLoop += 1;
      }
      guard += 1;
    }
  }

  function disconnectSession() {
    var buses = [state.sessionPad, state.sessionBus];
    state.sessionPad = null;
    state.sessionBus = null;
    for (var i = 0; i < buses.length; i += 1) {
      var node = buses[i];
      if (node && typeof node.disconnect === "function") {
        try { node.disconnect(); } catch (error) { /* 忽略 */ }
      }
    }
  }

  function clearScheduler() {
    if (state.timer && state.win && typeof state.win.clearInterval === "function") {
      state.win.clearInterval(state.timer);
    }
    state.timer = 0;
  }

  function suspendContext(ctx) {
    if (!ctx || typeof ctx.suspend !== "function") return;
    try {
      var res = ctx.suspend();
      if (res && typeof res.catch === "function") res.catch(function () {});
    } catch (error) { /* 忽略挂起异常 */ }
  }

  function holdGainAt(gain, now) {
    if (!gain) return;
    if (typeof gain.cancelAndHoldAtTime === "function") {
      gain.cancelAndHoldAtTime(now);
      return;
    }
    cancelParam(gain, now);
    if (typeof gain.setValueAtTime === "function") gain.setValueAtTime(MASTER_LEVEL, now);
  }

  function startPlayback() {
    var ctx = state.ctx;
    if (!ctx || !state.enabled || !state.supported) return;
    if (state.doc && state.doc.hidden) return;
    if (state.playing || ctx.state !== "running") return;
    if (state.suspendTimer && state.win && typeof state.win.clearTimeout === "function") {
      state.win.clearTimeout(state.suspendTimer);
    }
    state.suspendTimer = 0;

    var now = ctx.currentTime;
    state.originTime = now + START_DELAY_S;
    state.nextLoop = 0;
    state.nextIndex = 0;
    state.playing = true;
    state.unlocked = true;

    disconnectSession();
    if (typeof ctx.createGain === "function") {
      try {
        var session = ctx.createGain();
        if (session.gain) session.gain.value = 1;
        session.connect(state.bus);
        state.sessionBus = session;
        var padSession = ctx.createGain();
        if (padSession.gain) padSession.gain.value = 1;
        if (typeof ctx.createBiquadFilter === "function") {
          var lp = ctx.createBiquadFilter();
          lp.type = "lowpass";
          lp.frequency.value = 620;
          lp.Q.value = 0.4;
          padSession.connect(lp);
          lp.connect(session);
        } else {
          padSession.connect(session);
        }
        state.sessionPad = padSession;
      } catch (error) {
        state.sessionBus = null;
        state.sessionPad = null;
      }
    }

    if (state.master && state.master.gain) {
      var gain = state.master.gain;
      cancelParam(gain, now);
      if (typeof gain.setValueAtTime === "function") gain.setValueAtTime(0.0001, now);
      if (typeof gain.linearRampToValueAtTime === "function") gain.linearRampToValueAtTime(MASTER_LEVEL, now + FADE_IN_S);
    }

    renderButton();
    scheduleTick();
    if (!state.timer && state.win && typeof state.win.setInterval === "function") {
      state.timer = state.win.setInterval(scheduleTick, LOOKAHEAD_MS);
    }
  }

  function stopPlayback(immediate) {
    state.playing = false;
    clearScheduler();
    var ctx = state.ctx;
    var now = ctx ? ctx.currentTime : 0;
    if (ctx && state.master && state.master.gain) {
      var gain = state.master.gain;
      if (immediate) {
        cancelParam(gain, now);
        if (typeof gain.setValueAtTime === "function") gain.setValueAtTime(0.0001, now);
        else gain.value = 0.0001;
      } else {
        holdGainAt(gain, now);
        if (typeof gain.linearRampToValueAtTime === "function") gain.linearRampToValueAtTime(0.0001, now + FADE_OUT_S);
      }
    }
    if (immediate) {
      disconnectSession();
      if (ctx && ctx.state === "running") suspendContext(ctx);
    } else if (ctx && ctx.state === "running" && state.win && typeof state.win.setTimeout === "function") {
      if (state.suspendTimer && typeof state.win.clearTimeout === "function") state.win.clearTimeout(state.suspendTimer);
      state.suspendTimer = state.win.setTimeout(function () {
        state.suspendTimer = 0;
        if (state.ctx === ctx && !state.playing) {
          disconnectSession();
          if (ctx.state === "running") suspendContext(ctx);
        }
      }, Math.ceil(FADE_OUT_S * 1000) + 40);
    }
    renderButton();
  }

  /* ── 自动播放 / 手势 / 可见性 ───────────────────────────────── */
  function settleRunning(ctx) {
    if (state.ctx !== ctx) return;
    if (ctx.state === "running") {
      state.unlocked = true;
      armGesture(false);
      if (state.enabled && !state.playing && !(state.doc && state.doc.hidden)) startPlayback();
    } else if (state.enabled) {
      armGesture(true);
    }
  }

  function attemptStart() {
    if (!state.supported || !state.enabled) return;
    if (state.doc && state.doc.hidden) return;
    var ctx = ensureContext();
    if (!ctx) return;
    if (ctx.state === "running") {
      settleRunning(ctx);
      return;
    }
    armGesture(true);
    var result = null;
    try {
      result = ctx.resume();
    } catch (error) {
      result = null;
    }
    if (result && typeof result.then === "function") {
      result.then(function () { settleRunning(ctx); }, function () { settleRunning(ctx); });
    } else {
      settleRunning(ctx);
    }
  }

  function onContextStateChange(ctx) {
    if (state.ctx !== ctx) return;
    if (ctx.state === "running") settleRunning(ctx);
  }

  function onGlobalGesture(event) {
    if (!state.enabled) return;
    var target = event && event.target;
    if (state.button && target) {
      if (target === state.button) return;
      if (typeof target.closest === "function" && target.closest("#bgmToggle") === state.button) return;
    }
    attemptStart();
  }

  function armGesture(enable) {
    var doc = state.doc;
    if (!doc) return;
    if (enable) {
      if (state.gestureBound) return;
      state.gestureBound = true;
      state.gestureHandler = function (event) { onGlobalGesture(event); };
      for (var i = 0; i < GESTURE_EVENTS.length; i += 1) {
        doc.addEventListener(GESTURE_EVENTS[i], state.gestureHandler, true);
      }
    } else {
      if (!state.gestureBound) return;
      state.gestureBound = false;
      for (var j = 0; j < GESTURE_EVENTS.length; j += 1) {
        doc.removeEventListener(GESTURE_EVENTS[j], state.gestureHandler, true);
      }
      state.gestureHandler = null;
    }
  }

  function onVisibilityChange() {
    var doc = state.doc;
    if (!doc) return;
    if (doc.hidden) {
      if (state.playing) stopPlayback(true);
    } else if (state.enabled && !state.playing) {
      attemptStart();
    }
  }

  function onToggleClick(event) {
    if (event && typeof event.preventDefault === "function") event.preventDefault();
    toggle();
  }

  /* ── 公开 API ───────────────────────────────────────────────── */
  function init() {
    if (state.inited) return state.supported;
    state.inited = true;
    var win = typeof window !== "undefined" ? window : null;
    var doc = win && win.document ? win.document : (typeof document !== "undefined" ? document : null);
    if (!win || !doc) {
      state.supported = false;
      return false;
    }
    state.win = win;
    state.doc = doc;
    var Ctor = win.AudioContext || win.webkitAudioContext || null;
    state.ctxCtor = Ctor;
    state.button = typeof doc.getElementById === "function" ? doc.getElementById("bgmToggle") : null;

    if (!Ctor) {
      state.supported = false;
      if (state.button) state.button.hidden = true;
      return false;
    }

    state.supported = true;
    state.enabled = parsePreference(readPreference(win));
    if (state.button) {
      state.button.hidden = false;
      state.clickHandler = function (event) { onToggleClick(event); };
      state.button.addEventListener("click", state.clickHandler);
    }
    state.visHandler = function () { onVisibilityChange(); };
    doc.addEventListener("visibilitychange", state.visHandler);
    renderButton();

    if (state.enabled && !doc.hidden) attemptStart();
    return true;
  }

  function setEnabled(value) {
    var next = !!value;
    if (state.enabled === next) {
      if (next && !state.playing) attemptStart();
      return;
    }
    state.enabled = next;
    writePreference(state.win, serializePreference(next));
    if (!next) {
      armGesture(false);
      stopPlayback(false);
    } else {
      attemptStart();
    }
    renderButton();
  }

  function toggle() {
    if (!state.supported) return;
    if (!state.enabled) {
      setEnabled(true);
      return;
    }
    if (!state.playing) {
      attemptStart();
      return;
    }
    setEnabled(false);
  }

  function getState() {
    return {
      enabled: !!state.enabled,
      playing: !!state.playing,
      unlocked: !!state.unlocked,
      supported: !!state.supported
    };
  }

  function destroy() {
    stopPlayback(true);
    armGesture(false);
    if (state.doc && state.visHandler && typeof state.doc.removeEventListener === "function") {
      state.doc.removeEventListener("visibilitychange", state.visHandler);
    }
    if (state.button && state.clickHandler && typeof state.button.removeEventListener === "function") {
      state.button.removeEventListener("click", state.clickHandler);
    }
    if (state.win) {
      if (state.suspendTimer && typeof state.win.clearTimeout === "function") state.win.clearTimeout(state.suspendTimer);
      if (state.timer && typeof state.win.clearInterval === "function") state.win.clearInterval(state.timer);
    }
    if (state.ctx) {
      try {
        state.ctx.onstatechange = null;
        if (typeof state.ctx.close === "function") {
          var result = state.ctx.close();
          if (result && typeof result.catch === "function") result.catch(function () {});
        }
      } catch (error) { /* 忽略关闭异常 */ }
    }
    state = createState();
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    parsePreference: parsePreference,
    serializePreference: serializePreference,
    midiToFreq: midiToFreq,
    song: SONG,
    init: init,
    toggle: toggle,
    setEnabled: setEnabled,
    state: getState,
    destroy: destroy
  };
});
