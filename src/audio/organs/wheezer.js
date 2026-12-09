import { gain, shaper, tanhCurve, signCurve, noteHz, mulberry } from '../param.js';

function pulseWave(ctx, duty = 0.22) {
  const n = 64;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  for (let i = 1; i < n; i++) imag[i] = (2 / (i * Math.PI)) * Math.sin(Math.PI * i * duty);
  return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
}

function brokenWave(ctx) {
  const n = 24;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  const rand = mulberry(9);
  for (let i = 1; i < n; i++) {
    const a = rand() * 2 - 1;
    real[i] = a / (i * 0.5 + 0.6);
    imag[i] = ((i % 3 === 0 ? -1 : 1) / i) * (0.4 + rand() * 0.9);
  }
  return ctx.createPeriodicWave(real, imag);
}

export const wheezer = {
  type: 'wheezer',
  name: 'THE WHEEZER',
  sub: 'OSC',
  w: 196,
  inputs: [
    { key: 'pitch', label: 'PCH' },
    { key: 'warp', label: 'WRP' },
  ],
  outputs: [
    { key: 'out', label: 'OUT' },
    { key: 'sqr', label: 'SQR' },
  ],
  params: [
    { key: 'wave', kind: 'step', label: 'WAVE', options: ['SIN', 'TRI', 'SAW', 'SQR', 'PLS', 'BRK'], def: 2 },
    { key: 'pitch', kind: 'knob', label: 'PITCH', min: -24, max: 24, step: 1, def: -12, unit: 'ST' },
    { key: 'fine', kind: 'knob', label: 'FINE', min: -50, max: 50, step: 1, def: 0, unit: 'CT' },
    { key: 'warp', kind: 'knob', label: 'WARP', min: 0, max: 1, def: 0, fmt: 'pct' },
  ],
  build(ctx, api) {
    const p = api.inst.params;
    const osc = ctx.createOscillator();
    const pre = gain(ctx, 1);
    const fold = shaper(ctx, tanhCurve(2048, 1.8));
    const wet = gain(ctx, 0);
    const dry = gain(ctx, 1);
    const out = gain(ctx, 0.3);

    osc.connect(pre);
    pre.connect(fold);
    fold.connect(wet);
    wet.connect(out);
    osc.connect(dry);
    dry.connect(out);

    const pitchScale = gain(ctx, 1200);
    api.inst.inputs.pitch.connect(pitchScale);
    pitchScale.connect(osc.detune);

    const warpScale = gain(ctx, 14);
    api.inst.inputs.warp.connect(warpScale);
    warpScale.connect(pre.gain);

    const sqr = shaper(ctx, signCurve());
    out.connect(sqr);

    const waves = [null, null, null, null, pulseWave(ctx), brokenWave(ctx)];
    const setFreq = () => {
      const f = noteHz(p.pitch + p.fine / 100);
      osc.frequency.setTargetAtTime(f, ctx.currentTime, 0.012);
    };

    function set(key, value) {
      if (key === 'wave') {
        const v = Math.round(value);
        if (v < 4) osc.type = ['sine', 'triangle', 'sawtooth', 'square'][v] || 'sine';
        else osc.setPeriodicWave(waves[v] || waves[4]);
      } else if (key === 'pitch' || key === 'fine') {
        setFreq();
      } else if (key === 'warp') {
        const t = ctx.currentTime;
        const w = Math.max(0, Math.min(1, value));
        wet.gain.setTargetAtTime(w, t, 0.01);
        dry.gain.setTargetAtTime(1 - w * 0.9, t, 0.01);
        pre.gain.setTargetAtTime(1 + w * 14, t, 0.01);
      }
    }

    setFreq();
    for (const k in p) set(k, p[k]);
    osc.start();

    return {
      outputs: { out, sqr },
      mods: { fine: { param: osc.detune, scale: 50 } },
      set,
      dispose() {
        try { osc.stop(); } catch { /* already stopped */ }
        try { osc.disconnect(); } catch { /* gone */ }
      },
    };
  },
};
