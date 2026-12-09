// ORIFICE — the body. A patch graph over native Web Audio nodes.
//
// Every organ exposes inputs (GainNodes) and outputs (AudioNodes). A cable is a
// GainNode from an output to an input, so any output can drive any input at
// audio rate. Cycles are legal: a cable that closes a loop gets a 5ms knot.

import { ORGAN_DEFS, sanitizeParams } from './organs/index.js';
import { PPQN, TICKS_PER_16TH, tickSeconds } from './time.js';

const base = (import.meta.env && import.meta.env.BASE_URL) || '/';
export const WORKLET_URLS = ['meter', 'crush', 'recorder'].map((n) => `${base}worklets/${n}.js`);

export const LIMITS = { modules: 24, cables: 64 };

export class Engine {
  constructor() {
    this.ctx = null;
    this.modules = new Map();
    this.cables = new Map();
    this.handlers = new Map();
    this.bpm = 96;
    this.loading = false;
    this.playing = false;
    this._mid = 0;
    this._cid = 0;
    this._timer = null;
    this._tickTime = 0;
    this._tickIndex = 0;
    this._stepIndex = 0;
    this.knots = 0;
    this.mount = null; // set by the rack; falls back to addModule
    this.unmount = null;
  }

  // ---------------------------------------------------------------- lifecycle

  async open() {
    // Concurrent callers (the intro pad, a transport click, the returning-user
    // wake) must all wait for the same graph, not race the worklet load.
    if (this._opening) return this._opening;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        try { await this.ctx.resume(); } catch { /* ignored */ }
      }
      return this.ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    this._opening = (async () => {
      const ctx = new AC({ latencyHint: 'interactive' });
      this.ctx = ctx;
      try {
        await this.loadWorklets(ctx);
        this._buildMaster();
      } catch (err) {
        // A half-built graph must not masquerade as awake on the next try.
        this.ctx = null;
        try { await ctx.close(); } catch { /* already closed */ }
        throw err;
      }
      return ctx;
    })();
    try {
      return await this._opening;
    } finally {
      this._opening = null;
    }
  }

  async loadWorklets(ctx) {
    if (!ctx.audioWorklet) throw new Error('This browser has no AudioWorklet. Try a recent Chrome, Firefox or Safari.');
    await Promise.all(WORKLET_URLS.map((u) => ctx.audioWorklet.addModule(u)));
  }

  static async offline(seconds = 2.5, sampleRate = 48000) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) throw new Error('no OfflineAudioContext');
    const engine = new Engine();
    engine.ctx = new OAC(2, Math.ceil(sampleRate * seconds), sampleRate);
    await engine.loadWorklets(engine.ctx);
    engine._buildMaster();
    return engine;
  }

  _buildMaster() {
    const c = this.ctx;
    this.mouthBus = c.createGain();
    this.limiter = c.createDynamicsCompressor();
    const l = this.limiter;
    l.threshold.value = -9;
    l.knee.value = 9;
    l.ratio.value = 12;
    l.attack.value = 0.004;
    l.release.value = 0.22;

    this.master = c.createGain();
    this.master.gain.value = 0.9;

    this.tap = c.createGain(); // post-limiter, pre-volume: recordings ignore the knob
    this.analyser = c.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.4;

    this.sink = c.createGain(); // silent sink keeps meter/recorder worklets pulled
    this.sink.gain.value = 0;

    this.mouthBus.connect(l);
    l.connect(this.master);
    this.master.connect(c.destination);
    l.connect(this.tap);
    this.tap.connect(this.analyser);
    this.analyser.connect(this.sink);
    this.sink.connect(c.destination);
  }

  // ------------------------------------------------------------------- events

  on(evt, fn) {
    if (!this.handlers.has(evt)) this.handlers.set(evt, new Set());
    this.handlers.get(evt).add(fn);
    return () => this.handlers.get(evt)?.delete(fn);
  }

  emit(evt, payload) {
    const set = this.handlers.get(evt);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(payload); } catch (err) { console.error(err); }
    }
  }

  // ------------------------------------------------------------------ modules

  addModule(type, x, y, params, extra = {}) {
    const def = ORGAN_DEFS[type];
    if (!def) throw new Error(`no organ called ${type}`);
    if (!this.ctx) throw new Error('the machine is asleep');
    if (this.modules.size >= LIMITS.modules) return null;

    const id = 'm' + ++this._mid;
    const inst = {
      id,
      type,
      def,
      x: Math.round(x),
      y: Math.round(y),
      params: {},
      data: def.data ? JSON.parse(JSON.stringify(def.data)) : {},
    };
    const wanted = { ...(params && typeof params === 'object' ? params : {}), ...(extra.params || {}) };
    inst.params = sanitizeParams(def, wanted);
    if (extra.data && typeof extra.data === 'object') Object.assign(inst.data, extra.data);

    inst.inputs = {};
    inst.gates = [];
    for (const port of def.inputs || []) inst.inputs[port.key] = this.ctx.createGain();

    const api = {
      ctx: this.ctx,
      engine: this,
      inst,
      canvas: extra.canvas || null,
      gate: (key, cb, threshold) => {
        const handle = this._gate(inst.inputs[key], cb, threshold);
        inst.gates.push(handle);
        return handle;
      },
      simple: (key, cb) => {
        const handle = this._simpleGate(inst.inputs[key], cb);
        inst.gates.push(handle);
        return handle;
      },
    };

    const built = def.build(this.ctx, api) || {};
    inst.outputs = built.outputs || {};
    inst.built = built;
    inst.set = (key, value) => {
      const same = inst.params[key] === value;
      inst.params[key] = value;
      if (!same && built.set) built.set(key, value);
      this.emit('param', { id, key, value });
      if (!same) this.emit('change');
    };
    inst.render = built.render || null;
    inst.actions = { ...(inst.actions || {}), ...(built.actions || {}) };

    // Any knob can be a hole. A "mod" is a scaled gain into one AudioParam,
    // or a control-rate reader for parameters JS has to schedule itself.
    inst.mods = {};
    inst.modValues = {};

    // Analysis only: a meter per organ drives the slab's light and the cable
    // signal. It reads the graph; it never touches the scheduling.
    inst.level = 0;
    if (Object.keys(inst.outputs).length) {
      const analyser = this.ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0;
      // Meter the audible output only. Extra outputs (a square-wave helper, a
      // clock gate at +1) are full-scale by design and would pin the slab at
      // maximum; the named `out` is what the organ actually sounds like.
      const meterNodes = inst.outputs.out
        ? [inst.outputs.out]
        : Object.values(inst.outputs);
      for (const node of meterNodes) {
        try { node.connect(analyser); } catch { /* a source may refuse */ }
      }
      analyser.connect(this.sink);
      inst.analyser = analyser;
      inst.levelData = new Float32Array(analyser.fftSize);
    }
    for (const [key, spec] of Object.entries(built.mods || {})) {
      const bus = this.ctx.createGain();
      bus.gain.value = Number.isFinite(spec.scale) ? spec.scale : 1;
      inst.modValues[key] = 0;
      if (spec.param) {
        bus.connect(spec.param);
      } else if (spec.read) {
        inst.gates.push(this._meter(bus, (m) => {
          // A hole could be fed anything, including a patch that has gone bad.
          // Never let a non-finite sample reach an organ's scheduler.
          if (!Number.isFinite(m.value)) return;
          inst.modValues[key] = m.value;
          spec.read(m);
        }));
      }
      inst.mods[key] = { bus };
    }
    inst.dispose = () => {
      for (const gate of inst.gates) {
        try { gate.dispose(); } catch { /* already gone */ }
      }
      inst.gates = [];
      try { built.dispose && built.dispose(); } catch (err) { console.error(err); }
      for (const key in inst.outputs) {
        try { inst.outputs[key].disconnect(); } catch { /* already gone */ }
      }
      for (const key in inst.inputs) {
        try { inst.inputs[key].disconnect(); } catch { /* already gone */ }
      }
      for (const key in inst.mods) {
        try { inst.mods[key].bus.disconnect(); } catch { /* already gone */ }
      }
      if (inst.analyser) {
        try { inst.analyser.disconnect(); } catch { /* already gone */ }
        inst.analyser = null;
      }
    };

    this.modules.set(id, inst);
    this.emit('modules');
    this.emit('change');
    return inst;
  }

  removeModule(id) {
    const inst = this.modules.get(id);
    if (!inst) return;
    for (const cable of [...this.cables.values()]) {
      if (cable.a === id || cable.b === id) this.removeCable(cable.id);
    }
    inst.dispose();
    this.modules.delete(id);
    this.emit('modules');
    this.emit('change');
  }

  /** An input bus, or a knob's modulation bus for '#param'. */
  _target(inst, port) {
    if (port.charAt(0) === '#') {
      const mod = inst.mods[port.slice(1)];
      return mod ? mod.bus : null;
    }
    return inst.inputs[port] || null;
  }

  /** Is this input hole actually sewn to something? */
  isPatched(id, port) {
    for (const c of this.cables.values()) {
      if (c.b === id && c.pb === port) return true;
    }
    return false;
  }

  // ------------------------------------------------------------------- cables

  _path(fromId, toId) {
    // is there already a route from -> to?
    const seen = new Set();
    const walk = (id) => {
      if (id === toId) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      for (const c of this.cables.values()) {
        if (c.a === id && walk(c.b)) return true;
      }
      return false;
    };
    return walk(fromId);
  }

  connect(fromId, fromPort, toId, toPort, depth = 1) {
    const a = this.modules.get(fromId);
    const b = this.modules.get(toId);
    if (!a || !b) return null;
    const target = this._target(b, toPort);
    if (!a.outputs[fromPort] || !target) return null;
    if (this.cables.size >= LIMITS.cables) return null;

    for (const c of this.cables.values()) {
      if (c.a === fromId && c.pa === fromPort && c.b === toId && c.pb === toPort) return c;
    }

    const g = this.ctx.createGain();
    g.gain.value = depth;
    const knot = this._path(toId, fromId) ? this._knot() : null;

    try {
      a.outputs[fromPort].connect(g);
    } catch (err) {
      console.error(err);
      return null;
    }
    if (knot) {
      g.connect(knot);
      knot.connect(target);
    } else {
      g.connect(target);
    }

    const cable = {
      id: 'c' + ++this._cid,
      a: fromId,
      pa: fromPort,
      b: toId,
      pb: toPort,
      depth,
      gain: g,
      knot,
      source: a.outputs[fromPort],
    };
    this.cables.set(cable.id, cable);
    if (knot) {
      this.knots++;
      this.emit('knot', cable);
    }
    this.emit('connect', cable);
    this.emit('cables');
    this.emit('change');
    return cable;
  }

  _knot() {
    const d = this.ctx.createDelay(0.5);
    d.delayTime.value = 0.005;
    return d;
  }

  removeCable(id) {
    const c = this.cables.get(id);
    if (!c) return;
    try { c.source.disconnect(c.gain); } catch { /* already gone */ }
    try { c.gain.disconnect(); } catch { /* already gone */ }
    if (c.knot) {
      try { c.knot.disconnect(); } catch { /* already gone */ }
      this.knots = Math.max(0, this.knots - 1);
    }
    this.cables.delete(id);
    this.emit('disconnect', c);
    this.emit('cables');
    this.emit('change');
  }

  setDepth(id, depth) {
    const c = this.cables.get(id);
    if (!c) return;
    c.depth = depth;
    const t = this.ctx.currentTime;
    if (typeof c.gain.gain.cancelAndHoldAtTime === 'function') c.gain.gain.cancelAndHoldAtTime(t);
    c.gain.gain.setTargetAtTime(depth, t, 0.01);
    this.emit('change');
  }

  /**
   * A meter on one output, for the cable light. The worklet posts a peak every
   * few render quanta, so a short clock pulse is never missed by a rAF poll.
   */
  tapOutput(inst, port, cb) {
    const node = inst && inst.outputs && inst.outputs[port];
    if (!node || !this.ctx) return null;
    const n = new AudioWorkletNode(this.ctx, 'meter', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    // Above the gate threshold on purpose: this tap only wants meter reports.
    const th = n.parameters.get('threshold');
    if (th) th.value = 4;
    n.port.onmessage = (e) => {
      if (e.data && e.data.type === 'meter') cb(e.data);
    };
    try { node.connect(n); } catch { return null; }
    n.connect(this.sink);
    return {
      dispose() {
        try { node.disconnect(n); } catch { /* gone */ }
        try { n.disconnect(); } catch { /* gone */ }
        n.port.onmessage = null;
      },
    };
  }

  // -------------------------------------------------------------------- gates

  /** A meter worklet on a bus, wired to the silent sink so it is always pulled. */
  _meter(node, onMessage, threshold) {
    if (!node) return { dispose() {} };
    const n = new AudioWorkletNode(this.ctx, 'meter', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    if (threshold !== undefined) {
      const th = n.parameters.get('threshold');
      if (th) th.value = threshold;
    }
    n.port.onmessage = (e) => {
      if (e.data) onMessage(e.data);
    };
    node.connect(n);
    n.connect(this.sink);
    return {
      node: n,
      dispose() {
        try { node.disconnect(n); } catch { /* gone */ }
        try { n.disconnect(); } catch { /* gone */ }
        n.port.onmessage = null;
      },
    };
  }

  _gate(node, cb, threshold = 0.5) {
    return this._meter(node, (d) => {
      if (d.type === 'gate') cb(d.on);
    }, threshold);
  }

  /** Gate edges plus the last sample value, for organs that read a control signal. */
  _simpleGate(node, cb) {
    return this._meter(node, (d) => {
      if (d.type === 'meter') cb(d);
    });
  }

  recorder() {
    const n = new AudioWorkletNode(this.ctx, 'recorder', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    n.connect(this.sink);
    let done = null;
    n.port.onmessage = (e) => {
      if (e.data && e.data.type === 'done' && done) {
        const fn = done;
        done = null;
        fn(e.data.data);
      }
    };
    return {
      node: n,
      start() { n.port.postMessage('start'); },
      stop() {
        return new Promise((resolve) => {
          done = resolve;
          n.port.postMessage('stop');
        });
      },
      dispose() {
        try { n.disconnect(); } catch { /* gone */ }
        n.port.onmessage = null;
      },
    };
  }

  // ------------------------------------------------------------------ transport

  setBpm(bpm) {
    this.bpm = Math.max(30, Math.min(220, Math.round(bpm)));
    this.emit('transport', { playing: this.playing, bpm: this.bpm });
    this.emit('change');
  }

  play() {
    if (!this.ctx || this.playing) return;
    this.playing = true;
    this._tickIndex = 0;
    this._stepIndex = 0;
    this._tickTime = this.ctx.currentTime + 0.08;
    this._timer = setInterval(() => this._pump(), 25);
    this.emit('start');
    this._pump();
    this.emit('transport', { playing: true, bpm: this.bpm });
  }

  stop() {
    const wasPlaying = this.playing;
    this.playing = false;
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
    // STOP is a command, not a toggle: modules hear it even when the transport
    // was never started, so a clock-owned sampler cannot sing on its own.
    this.emit('stop');
    if (wasPlaying) this.emit('transport', { playing: false, bpm: this.bpm });
  }

  /**
   * The master clock: one 'clock' event per tick (24 per quarter note), and a
   * 'step' event every sixteenth so old patches and organs keep their grid.
   * Events are scheduled ahead of the audio clock, never played late.
   */
  _pump() {
    if (!this.ctx || !this.playing) return;
    const now = this.ctx.currentTime;
    const horizon = now + 0.12;
    const tick = tickSeconds(this.bpm);
    // A background tab can sleep for minutes. Skip the missed grid instead of
    // firing a burst of stale gates the moment it wakes.
    if (this._tickTime < now - 0.4) {
      const missed = Math.ceil((now - this._tickTime) / tick);
      this._tickTime += missed * tick;
      this._tickIndex += missed;
    }
    let guard = 0;
    while (this._tickTime < horizon && guard++ < 256) {
      const index = this._tickIndex;
      const time = this._tickTime;
      this.emit('clock', {
        time,
        tick: index,
        ppqn: PPQN,
        bpm: this.bpm,
        beat: Math.floor(index / PPQN),
        sixteenth: tick * TICKS_PER_16TH,
      });
      if (index % TICKS_PER_16TH === 0) {
        this._stepIndex = index / TICKS_PER_16TH;
        this.emit('step', { time, index: this._stepIndex, sixteenth: tick * TICKS_PER_16TH });
      }
      this._tickIndex = index + 1;
      this._tickTime = time + tick;
    }
  }

  // ------------------------------------------------------------------- patches

  load(patch) {
    const before = this.serialize();
    this.loading = true;
    try {
      this._apply(patch);
    } catch (err) {
      // A bad body must not eat the room: put the old one back and tell the caller.
      try { this._apply(before); } catch { this.clear(); }
      throw err;
    } finally {
      this.loading = false;
    }
  }

  _apply(patch) {
    this.clear();
    if (!patch) return;
    if (Number.isFinite(patch.bpm)) this.bpm = Math.max(30, Math.min(220, Math.round(patch.bpm)));
    const map = new Map();
    for (const m of patch.modules || []) {
      const inst = this.mount
        ? this.mount(m.type, m.x, m.y, m.params, m.data)
        : this.addModule(m.type, m.x, m.y, m.params, { data: m.data });
      if (inst) map.set(m.id, inst);
    }
    // A body that cannot be rebuilt whole must not be accepted half-built.
    if (map.size !== (patch.modules || []).length) throw new Error('the body did not fit');
    let wired = 0;
    for (const c of patch.cables || []) {
      const a = map.get(c.a);
      const b = map.get(c.b);
      if (!a || !b) continue;
      if (this.connect(a.id, c.pa, b.id, c.pb, Number.isFinite(c.depth) ? c.depth : 1)) wired++;
    }
    if (wired !== (patch.cables || []).length) throw new Error('a cable had nowhere to go');
    this.emit('transport');
    this.emit('loaded');
  }

  clear() {
    for (const c of [...this.cables.values()]) this.removeCable(c.id);
    for (const m of [...this.modules.values()]) {
      if (this.unmount) this.unmount(m.id);
      else this.removeModule(m.id);
    }
    this.modules.clear();
    this.knots = 0;
    this.emit('modules');
  }

  serialize() {
    return {
      v: 1,
      bpm: this.bpm,
      modules: [...this.modules.values()].map((m) => ({
        id: m.id,
        type: m.type,
        x: m.x,
        y: m.y,
        params: { ...m.params },
        data: { ...m.data },
      })),
      cables: [...this.cables.values()].map((c) => ({
        a: c.a, pa: c.pa, b: c.b, pb: c.pb, depth: c.depth,
      })),
    };
  }
}
