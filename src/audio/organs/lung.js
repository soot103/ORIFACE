import { gain, constant, mulberry, shaper } from '../param.js';
import { clockPulses, syncActive } from '../sync.js';
import { PPQN, noteTicks } from '../time.js';

/** The LFO's musical range is unchanged; only its last stretch climbs into audio. */
export function lungRate(v) {
  const x = Math.max(0, Math.min(1, v));
  const base = 0.02 + x * x * x * 39.98;
  if (x <= 0.85) return base;
  const t = (x - 0.85) / 0.15;
  return base + t * t * (2000 - base);
}

// Whole cycles per beat, with the note value one cycle covers. 1 cycle per
// beat is a quarter note; 2 cycles per beat is an eighth, and so on.
const SYNC_CYCLES = [
  { cycles: 0.25, label: '1/1' },
  { cycles: 0.5, label: '1/2' },
  { cycles: 1, label: '1/4' },
  { cycles: 2, label: '1/8' },
  { cycles: 4, label: '1/16' },
  { cycles: 8, label: '1/32' },
  { cycles: 16, label: '1/64' },
];

function syncCycle(v, bpm) {
  const beat = Math.max(20, bpm || 96) / 60;
  const want = lungRate(v) / beat;
  let best = SYNC_CYCLES[0];
  let bestD = Infinity;
  for (const choice of SYNC_CYCLES) {
    const d = Math.abs(Math.log2(choice.cycles / Math.max(0.0001, want)));
    if (d < bestD) {
      bestD = d;
      best = choice;
    }
  }
  return best;
}

/** The note value of one LFO cycle when SYNC is on. */
export function lungDivision(v, bpm) {
  return syncCycle(v, bpm).label;
}

function waveFromFn(ctx, fn, harmonics = 28) {
  const N = 512;
  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);
  const samples = new Float32Array(N);
  for (let i = 0; i < N; i++) samples[i] = fn(i / N);
  for (let k = 1; k <= harmonics; k++) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < N; i++) {
      const a = (2 * Math.PI * k * i) / N;
      re += samples[i] * Math.cos(a);
      im += samples[i] * Math.sin(a);
    }
    real[k] = (2 / N) * re;
    imag[k] = (2 / N) * im;
  }
  return ctx.createPeriodicWave(real, imag);
}

// UNI is a 0..1 control, even when DEPTH is driven past the knob's range.
// A hard clamp is correct here: the jack promises a unipolar control voltage,
// and a cable must not be able to make it negative or greater than one.
function uniCurve(n = 2048) {
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.max(0, Math.min(1, x));
  }
  return curve;
}

function randomWave(ctx) {
  const n = 20;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  const rand = mulberry(41);
  for (let i = 1; i < n; i++) {
    real[i] = (rand() * 2 - 1) / i;
    imag[i] = (rand() * 2 - 1) / i;
  }
  return ctx.createPeriodicWave(real, imag);
}

export const lung = {
  type: 'lung',
  name: 'LUNG',
  sub: 'LFO',
  w: 188,
  inputs: [
    { key: 'rate', label: 'RATE' },
    { key: 'clock', label: 'CLK' },
    { key: 'reset', label: 'RST' },
  ],
  outputs: [
    { key: 'bip', label: '+/-' },
    { key: 'uni', label: '0-1' },
  ],
  syncPort: 'clock',
  params: [
    {
      key: 'rate', kind: 'knob', label: 'RATE', min: 0, max: 1, def: 0.3,
      // From a twenty-millisecond breath to two kilohertz: this LFO is also an
      // oscillator you can hear.
      paramText: (v, inst, engine) => {
        if (inst && inst.params.sync >= 0.5 && syncActive(inst, engine)) return lungDivision(v, engine && engine.bpm);
        const hz = lungRate(v);
        return hz >= 1000 ? `${(hz / 1000).toFixed(1)}KHZ` : hz >= 10 ? `${Math.round(hz)}HZ` : `${hz.toFixed(2)}HZ`;
      },
    },
    { key: 'shape', kind: 'step', label: 'SHAPE', options: ['SIN', 'TRI', 'SAW', 'SQR', 'STP', 'RND'], def: 0 },
    { key: 'depth', kind: 'knob', label: 'DEPTH', min: 0, max: 1, def: 1, fmt: 'pct' },
    { key: 'sync', kind: 'toggle', label: 'SYNC', def: 0 },
  ],
  build(ctx, api) {
    const p = api.inst.params;
    const bip = gain(ctx, 1);
    const uniAmp = gain(ctx, 0.5);
    const uniSum = gain(ctx, 1);
    const uniClip = shaper(ctx, uniCurve());
    const half = constant(ctx, 0.5);

    api.gate('reset', (on) => { if (on) restart(); });
    api.gate('clock', (on) => { if (on) restart(ctx.currentTime + 0.002); });

    let osc = null;

    const mapRate = lungRate;
    // SYNC does not merely bend the rate with the tempo: it snaps the LFO to a
    // whole number of cycles per beat, so a bar is always a whole number of
    // cycles and the phase reset on the downbeat keeps it there.
    const freq = () => {
      const base = mapRate(p.rate);
      if (p.sync < 0.5 || !syncActive(api.inst, api.engine)) return base;
      return syncCycle(p.rate, api.engine.bpm).cycles * (api.engine.bpm / 60);
    };

    // One scaled bus for the whole organ; each new oscillator taps it once.
    const rateScale = gain(ctx, 20);
    api.inst.inputs.rate.connect(rateScale);

    function make(at) {
      const o = ctx.createOscillator();
      o.frequency.value = freq();
      applyShape(o);
      o.connect(bip);
      rateScale.connect(o.frequency);
      o.start(at == null ? ctx.currentTime : at);
      return o;
    }

    function applyShape(o) {
      const v = Math.round(p.shape);
      const type = ['sine', 'triangle', 'sawtooth', 'square'][v];
      if (type) o.type = type;
      else if (v === 4) o.setPeriodicWave(waveFromFn(ctx, (t) => (Math.floor(t * 8) / 8) * 2 - 1));
      else o.setPeriodicWave(randomWave(ctx));
    }

    function restart(at) {
      const t = ctx.currentTime;
      const startAt = Math.max(t + 0.001, at == null ? t : at);
      const old = osc;
      osc = null;
      if (old) {
        try { rateScale.disconnect(old.frequency); } catch { /* not connected */ }
        try { old.stop(startAt + 0.02); } catch { /* already stopped */ }
        setTimeout(() => { try { old.disconnect(); } catch { /* gone */ } }, (startAt - t) * 1000 + 320);
      }
      osc = make(startAt);
    }

    bip.connect(uniAmp);
    uniAmp.connect(uniSum);
    half.connect(uniSum);
    uniSum.connect(uniClip);

    function set(key, value) {
      const t = ctx.currentTime;
      if (key === 'rate' || key === 'sync') {
        if (osc) osc.frequency.setTargetAtTime(freq(), t, 0.02);
      } else if (key === 'shape') {
        if (osc) applyShape(osc);
      } else if (key === 'depth') {
        bip.gain.setTargetAtTime(value, t, 0.02);
      }
    }

    osc = make();
    for (const k in p) set(k, p[k]);

    const off = api.engine.on('transport', () => {
      if (osc && p.sync >= 0.5) osc.frequency.setTargetAtTime(freq(), ctx.currentTime, 0.03);
    });

    // Patching or pulling the clock changes whether SYNC has a source; the
    // LFO must leave or enter its tempo lock at once, not at the next knob move.
    const offCables = api.engine.on('cables', () => {
      if (osc && p.sync >= 0.5) osc.frequency.setTargetAtTime(freq(), ctx.currentTime, 0.03);
    });

    // The CLOCK organ's pulses restart the LFO so each cycle starts on a clock
    // tick and cannot drift. Without that cable the organ runs free.
    const offClock = clockPulses(api, {
      port: 'clock',
      every: () => (p.sync >= 0.5 ? noteTicks(syncCycle(p.rate, api.engine.bpm).label) : 0),
      sync: () => p.sync >= 0.5 && syncActive(api.inst, api.engine),
      onPulse: ({ time }) => restart(time),
    });

    return {
      outputs: { bip, uni: uniClip },
      mods: { depth: { param: bip.gain, scale: 1 } },
      set,
      dispose() {
        off();
        offCables();
        offClock();
        if (osc) {
          try { osc.stop(); } catch { /* gone */ }
        }
      },
    };
  },
};
