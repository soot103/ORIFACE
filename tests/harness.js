// The audit harness: render real organs offline, measure what came out.
//
// Everything here drives the real Engine and the real organs. Nothing is
// mocked: the only difference from the app is that the destination is an
// OfflineAudioContext we can read back.

import { Engine } from '../src/audio/engine.js';
import { mulberry } from '../src/audio/param.js';
import { normalize } from '../src/patch/model.js';

const summaryEl = document.getElementById('summary');
const logEl = document.getElementById('log');

/** A macrotask that is not a timer: hidden tabs throttle setTimeout, not this. */
const yieldTask = () => new Promise((resolve) => {
  const ch = new MessageChannel();
  ch.port1.onmessage = () => {
    ch.port1.close();
    resolve();
  };
  ch.port2.postMessage(0);
});

/**
 * Run the organs' setTimeout/setInterval on the offline audio clock instead of
 * the wall clock. An offline render runs faster than real time, and a hidden
 * tab throttles timers to seconds; either way wall-clock pacing is wrong here.
 * The transport, grains and LOOP cycles then land at the same audio time in
 * every run, and the whole audit finishes in seconds.
 */
function virtualTimers() {
  const real = {
    setTimeout: window.setTimeout,
    clearTimeout: window.clearTimeout,
    setInterval: window.setInterval,
    clearInterval: window.clearInterval,
  };
  let now = 0;
  let seq = 1;
  const timers = new Map();
  const add = (fn, ms, args, every) => {
    const id = seq++;
    const period = Math.max(0, Number(ms) || 0) / 1000;
    timers.set(id, {
      at: now + period,
      fn: () => fn(...args),
      every: every ? Math.max(0.001, period) : 0,
    });
    return id;
  };
  window.setTimeout = (fn, ms, ...args) => add(fn, ms, args, false);
  window.setInterval = (fn, ms, ...args) => add(fn, ms, args, true);
  window.clearTimeout = (id) => timers.delete(id);
  window.clearInterval = (id) => timers.delete(id);
  function advance(t) {
    now = t;
    let guard = 0;
    while (guard++ < 5000) {
      let dueId = null;
      let due = null;
      for (const [id, timer] of timers) {
        if (timer.at <= now + 1e-9 && (!due || timer.at < due.at)) {
          dueId = id;
          due = timer;
        }
      }
      if (!due) break;
      if (due.every) due.at += due.every;
      else timers.delete(dueId);
      try { due.fn(); } catch (err) { console.error('audit timer failed', err); }
    }
  }
  function restore() {
    timers.clear();
    window.setTimeout = real.setTimeout;
    window.clearTimeout = real.clearTimeout;
    window.setInterval = real.setInterval;
    window.clearInterval = real.clearInterval;
  }
  return { advance, restore };
}

export const state = {
  started: Date.now(),
  done: false,
  running: true,
  progress: 'booting',
  threshold: 0.08,
  nulls: [],
  results: [],
  passed: 0,
  failed: 0,
  skipped: 0,
  coverage: new Set(),
  error: null,
};
window.AUDIT = state;

function drawSummary() {
  if (!summaryEl) return;
  const secs = ((Date.now() - state.started) / 1000).toFixed(1);
  summaryEl.textContent = state.done
    ? `${state.passed} passed · ${state.failed} failed · ${state.skipped} skipped · ${secs}s\nthreshold ${state.threshold.toFixed(3)}`
    : `${state.passed} passed · ${state.failed} failed · ${state.skipped} skipped · ${secs}s\n${state.progress}`;
}

export function reset() {
  state.started = Date.now();
  state.done = false;
  state.running = true;
  state.progress = 'booting';
  state.threshold = 0.08;
  state.nulls = [];
  state.results = [];
  state.passed = 0;
  state.failed = 0;
  state.skipped = 0;
  state.coverage = new Set();
  state.error = null;
  if (logEl) logEl.replaceChildren();
  drawSummary();
}

export function note(msg) {
  state.progress = msg;
  drawSummary();
}

function line(text, cls) {
  if (!logEl) return;
  const d = document.createElement('div');
  d.className = cls;
  d.textContent = text;
  logEl.appendChild(d);
  if (logEl.parentElement) logEl.parentElement.scrollTop = logEl.parentElement.scrollHeight;
}

export function record(group, name, ok, detail = '') {
  const r = { group, name, ok, detail, at: Date.now() - state.started };
  state.results.push(r);
  if (ok) state.passed++;
  else state.failed++;
  line(`${ok ? 'PASS' : 'FAIL'} [${group}] ${name}${detail ? ` — ${detail}` : ''}`, ok ? 'p' : 'f');
  drawSummary();
  return r;
}

export async function check(group, name, fn) {
  note(`${group}: ${name}`);
  try {
    const detail = await fn();
    record(group, name, true, typeof detail === 'string' ? detail : '');
    return true;
  } catch (err) {
    record(group, name, false, err && err.message ? err.message : String(err));
    return false;
  }
}

export function skip(group, name, why) {
  state.skipped++;
  state.results.push({ group, name, ok: null, detail: why, at: Date.now() - state.started });
  line(`SKIP [${group}] ${name} — ${why}`, 's');
  drawSummary();
}

export function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}

export function approx(actual, expected, tol, msg) {
  assert(Number.isFinite(actual), `${msg || 'value'}: not finite (${actual})`);
  assert(Math.abs(actual - expected) <= tol, `${msg || 'value'}: ${actual} is not ${expected} ± ${tol}`);
}

export function cover(organ, key) {
  state.coverage.add(`${organ}.${key}`);
}

export function finish() {
  state.done = true;
  state.running = false;
  state.progress = 'done';
  drawSummary();
  const fails = state.results.filter((r) => r.ok === false);
  line(`\n${state.passed} passed, ${state.failed} failed, ${state.skipped} skipped.`, 'cal');
  for (const f of fails) line(`FAILED: [${f.group}] ${f.name} — ${f.detail}`, 'f');
  if (!fails.length) line('NO FAILURES.', 'p');
}

// ------------------------------------------------------------------ patches

export const patch = (modules, cables = [], bpm = 120) => ({ v: 1, bpm, modules, cables });
export const mod = (id, type, params = {}, data) => ({
  id, type, x: 0, y: 0, params, ...(data ? { data } : {}),
});
export const wire = (a, pa, b, pb, depth = 1) => ({ a, pa, b, pb, depth });

export function addSource(base, source, sourceOut, targetId, targetPort, depth = 1) {
  const modules = base.modules.filter((m) => m.id !== source.id).concat(source);
  const cables = base.cables.concat(wire(source.id, sourceOut, targetId, targetPort, depth));
  return { ...base, modules, cables };
}

// --------------------------------------------------------------- rendering

/**
 * Render a patch offline. Pace the context so worklet messages (gates, meter
 * readers) land while audio is still being rendered, exactly as the app does.
 *
 * opts:
 *   seconds    render length (default 2.2)
 *   seed       deterministic Math.random seed
 *   play       start the transport before rendering
 *   actions    [{ at, fn(engine, time) }] performed at that render time
 *   keep       keep the mono samples in the result
 *   raw        do not normalize the patch first
 *   onEngine   fn(engine) after load, before play
 */
export async function render(rawPatch, seconds = 2.2, opts = {}) {
  const seed = opts.seed ?? 7;
  const prevRandom = Math.random;
  Math.random = mulberry(seed);
  let off = null;
  let vt = null;
  try {
    off = await Engine.offline(seconds);
    vt = virtualTimers();
    const patchToLoad = opts.raw ? rawPatch : normalize(rawPatch);
    if (!patchToLoad) throw new Error('patch normalized to null');
    off.load(patchToLoad);
    if (opts.onEngine) opts.onEngine(off);
    if (opts.play) off.play();

    const ctx = off.ctx;
    vt.advance(0);
    const actions = [...(opts.actions || [])].sort((a, b) => a.at - b.at);
    let actionIndex = 0;
    const tick = new MessageChannel();
    tick.port1.onmessage = async () => {
      const t = ctx.currentTime;
      vt.advance(t);
      while (actionIndex < actions.length && actions[actionIndex].at <= t + 0.021) {
        const a = actions[actionIndex++];
        try {
          await a.fn(off, t);
        } catch (err) {
          console.error('audit action failed', err);
        }
      }
      // Let gate/meter messages from this block reach the main thread before
      // the audio clock moves on.
      await yieldTask();
      await yieldTask();
      ctx.resume();
    };

    const times = new Set();
    for (let t = 0.05; t < seconds - 0.02; t += 0.05) times.add(+t.toFixed(3));
    for (const a of actions) {
      if (a.at > 0.02 && a.at < seconds - 0.03) times.add(+a.at.toFixed(3));
    }
    for (const t of [...times].sort((a, b) => a - b)) {
      ctx.suspend(t).then(() => tick.port2.postMessage(0)).catch(() => {});
    }

    const buffer = await ctx.startRendering();
    tick.port1.close();
    if (off.playing) off.stop();

    const stats = analyze(buffer, seconds, !!opts.keep);
    stats.modules = off.modules.size;
    stats.cables = off.cables.size;
    stats.knots = off.knots;
    stats.modValues = [...off.modules.values()].map((m) => ({
      id: m.id,
      type: m.type,
      values: { ...m.modValues },
    }));
    return stats;
  } finally {
    if (vt) vt.restore();
    Math.random = prevRandom;
  }
}

function analyze(buffer, seconds, keep) {
  const n = buffer.length;
  const sr = buffer.sampleRate;
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
  const mono = new Float32Array(n);
  let nan = 0;
  let lrSum = 0;
  for (let i = 0; i < n; i++) {
    const a = ch0[i];
    const b = ch1[i];
    if (!Number.isFinite(a) || !Number.isFinite(b)) nan++;
    else {
      mono[i] = (a + b) * 0.5;
      const d = (a - b) * 0.5;
      lrSum += d * d;
    }
  }

  const segs = 8;
  const per = Math.max(1, Math.floor(n / segs));
  const segments = Array.from({ length: segs }, () => ({
    sum: 0, zc: 0, low: 0, mid: 0, high: 0, dc: 0, jumps: 0, cnt: 0,
  }));

  let sum = 0;
  let peak = 0;
  let min = 0;
  let max = 0;
  let dc = 0;
  let zc = 0;
  let low = 0;
  let mid = 0;
  let high = 0;
  let lp = 0;
  let hp = 0;
  let prev = 0;
  let maxJump = 0;
  let jumps = 0;
  let first20 = 0;
  let first20n = 0;
  const w20 = Math.max(1, Math.floor(sr * 0.02));
  const a1 = 1 - Math.exp((-2 * Math.PI * 200) / sr);
  const a2 = 1 - Math.exp((-2 * Math.PI * 2000) / sr);

  for (let i = 0; i < n; i++) {
    const v = mono[i];
    const abs = Math.abs(v);
    sum += v * v;
    dc += v;
    if (abs > peak) peak = abs;
    if (v < min) min = v;
    if (v > max) max = v;
    if (i < w20) {
      first20 += v * v;
      first20n++;
    }
    const crossed = (v >= 0) !== (prev >= 0);
    if (crossed) zc++;
    const jump = Math.abs(v - prev);
    if (jump > 0.02) jumps++;
    if (jump > maxJump) maxJump = jump;
    prev = v;
    lp += (v - lp) * a1;
    hp += (v - hp) * a2;
    low += lp * lp;
    mid += (hp - lp) * (hp - lp);
    high += (v - hp) * (v - hp);
    const bucket = segments[Math.min(segs - 1, Math.floor(i / per))];
    bucket.sum += v * v;
    bucket.dc += v;
    bucket.cnt++;
    if (crossed) bucket.zc++;
    if (jump > 0.02) bucket.jumps++;
    bucket.low += lp * lp;
    bucket.mid += (hp - lp) * (hp - lp);
    bucket.high += (v - hp) * (v - hp);
  }

  const segOut = segments.map((b) => ({
    rms: Math.sqrt(b.sum / (b.cnt || 1)),
    zcr: (b.zc / seconds) * segs,
    low: Math.sqrt(b.low / (b.cnt || 1)),
    mid: Math.sqrt(b.mid / (b.cnt || 1)),
    high: Math.sqrt(b.high / (b.cnt || 1)),
    dc: b.dc / (b.cnt || 1),
    jumps: b.jumps,
  }));
  const zcrs = segOut.map((s) => s.zcr);
  const rmss = segOut.map((s) => s.rms);
  const meanZ = zcrs.reduce((a, b) => a + b, 0) / segs;
  const meanR = rmss.reduce((a, b) => a + b, 0) / segs;
  const zcrSpread = (Math.max(...zcrs) - Math.min(...zcrs)) / Math.max(4, meanZ);
  const rmsSpread = (Math.max(...rmss) - Math.min(...rmss)) / Math.max(0.001, meanR);
  const rms = Math.sqrt(sum / Math.max(1, n));

  return {
    seconds,
    sr,
    channels: buffer.numberOfChannels,
    lr: Math.sqrt(lrSum / Math.max(1, n)),
    rms,
    peak,
    min,
    max,
    dc: dc / Math.max(1, n),
    nan,
    zcr: zc / seconds,
    low: Math.sqrt(low / Math.max(1, n)),
    mid: Math.sqrt(mid / Math.max(1, n)),
    high: Math.sqrt(high / Math.max(1, n)),
    maxJump,
    jumps,
    first20: Math.sqrt(first20 / Math.max(1, first20n)),
    silent: rms < 1e-4,
    zcrSpread,
    rmsSpread,
    segments: segOut,
    ...(keep ? { samples: mono } : {}),
  };
}

// ----------------------------------------------------------------- distance

/** How different do two renders sound? 0 = measurably identical. */
export function distance(a, b) {
  if (a.silent && b.silent) return 0;
  if (a.silent !== b.silent) return 1;
  const rel = (x, y, floor = 0.001) => Math.abs(x - y) / Math.max(floor, Math.abs(x), Math.abs(y));
  const feats = [
    rel(a.rms, b.rms, 0.002) * 1.5,
    rel(a.zcr, b.zcr, 8),
    rel(a.low, b.low, 0.001),
    rel(a.mid, b.mid, 0.001),
    rel(a.high, b.high, 0.001),
    rel(a.maxJump, b.maxJump, 0.002),
    rel(a.zcrSpread, b.zcrSpread, 0.01),
    rel(a.rmsSpread, b.rmsSpread, 0.01),
  ];
  let segR = 0;
  let segZ = 0;
  for (let i = 0; i < a.segments.length; i++) {
    segR = Math.max(segR, rel(a.segments[i].rms, b.segments[i].rms, 0.001));
    segZ = Math.max(segZ, rel(a.segments[i].zcr, b.segments[i].zcr, 4));
  }
  return Math.max(...feats, segR, segZ);
}

/**
 * Render a baseline and a variant, measure the difference, and record one
 * pass/fail. A custom `assert` may throw for direction/semantics.
 */
export async function compare(group, name, base, variant, opts = {}) {
  const seconds = opts.seconds ?? 2.2;
  const baseOpts = opts.baseOpts || opts.opts || {};
  const varOpts = opts.varOpts || opts.opts || {};
  const a = await render(base, seconds, baseOpts);
  const b = await render(variant, seconds, varOpts);
  let checkErr = null;
  try {
    if (opts.check) opts.check(a, b);
  } catch (err) {
    checkErr = err;
  }
  const d = distance(a, b);
  const threshold = opts.threshold ?? state.threshold;
  const ok = !checkErr && (opts.pass ? !!opts.pass(a, b, d) : d > threshold);
  const detail = `${checkErr ? `check: ${checkErr.message} · ` : ''}d=${d.toFixed(3)} th=${threshold.toFixed(3)} rms ${a.rms.toFixed(4)}→${b.rms.toFixed(4)}`;
  record(group, name, ok, detail);
  return { a, b, d, ok, checkErr };
}

/** Render the same patch twice, to learn how much jitter the machines have. */
export async function calibrateNull(name, p, seconds = 2.0, opts = {}) {
  const a = await render(p, seconds, opts);
  const b = await render(p, seconds, opts);
  const d = distance(a, b);
  state.nulls.push({ name, d, rms: a.rms, nan: a.nan });
  line(`null ${name}: d=${d.toFixed(4)} rms=${a.rms.toFixed(4)} nan=${a.nan}`, 'cal');
  return d;
}
