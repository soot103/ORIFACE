// GNAP — a bass voice with its own breath. Pitch in, tone out.
//
// It is the piece that RING is for louder things: one oscillator, one filter
// and one envelope, so a bass line only needs a gate and a pitch cable, not a
// second LFO and a second filter to shape it.

import { gain, constant, noteHz, clamp } from '../param.js';
import { lowpass, sat } from '../effects.js';

const decaySec = (v) => 0.04 + clamp(v, 0, 1) * 1.4;

export const gnap = {
  type: 'gnap',
  name: 'GNAP',
  sub: 'BASS',
  w: 184,
  inputs: [
    { key: 'pitch', label: 'PCH' },
    { key: 'trig', label: 'TRIG' },
    { key: 'cut', label: 'CUT' },
    { key: 'dec', label: 'DEC' },
    { key: 'drv', label: 'DRV' },
  ],
  outputs: [{ key: 'out', label: 'OUT' }],
  params: [
    { key: 'wave', kind: 'step', label: 'WAVE', options: ['SIN', 'TRI', 'SAW'], def: 1 },
    { key: 'pitch', kind: 'knob', label: 'PITCH', min: -36, max: 12, step: 1, def: -12, unit: 'ST' },
    { key: 'cutoff', kind: 'knob', label: 'CUTOFF', min: 0, max: 1, def: 0.4, fmt: 'pct' },
    { key: 'env', kind: 'knob', label: 'SWEEP', min: 0, max: 1, def: 0.5, fmt: 'pct' },
    { key: 'decay', kind: 'knob', label: 'DECAY', min: 0, max: 1, def: 0.45, paramText: (v) => `${decaySec(v).toFixed(2)}S` },
    { key: 'drive', kind: 'knob', label: 'DRIVE', min: 0, max: 1, def: 0.15, fmt: 'pct' },
  ],
  build(ctx, api) {
    const p = api.inst.params;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    // The gate's amplitude envelope is built once, on a constant source, so a
    // cable into DECAY can stretch it without touching a door that is shut.
    const amp = gain(ctx, 0);
    const amplifier = constant(ctx, 0);
    const filter = lowpass(ctx, 400, 0.9);
    const drive = sat(ctx, 1.6);
    const out = gain(ctx, 0.6);
    const fold = gain(ctx, 0);

    amplifier.connect(amp.gain);
    osc.connect(amp);
    amp.connect(filter);
    filter.connect(out);
    filter.connect(fold);
    fold.connect(drive);
    drive.connect(out);

    const pitchScale = gain(ctx, 1200);
    api.inst.inputs.pitch.connect(pitchScale);
    pitchScale.connect(osc.detune);

    const cutScale = gain(ctx, 2400);
    api.inst.inputs.cut.connect(cutScale);
    cutScale.connect(filter.detune);

    let decCv = 0;
    api.simple('dec', (m) => {
      if (Number.isFinite(m.value)) decCv = m.value;
    });
    api.simple('drv', (m) => {
      if (Number.isFinite(m.value)) fold.gain.setTargetAtTime(clamp(p.drive + m.value, 0, 1), ctx.currentTime, 0.02);
    });

    let pitchCv = 0;
    api.simple('pitch', (m) => {
      if (Number.isFinite(m.value)) pitchCv = m.value;
    });

    const cutNow = () => 60 * Math.pow(2, clamp(p.cutoff, 0, 1) * 7);

    function tune() {
      const hz = noteHz(p.pitch + pitchCv * 12);
      osc.frequency.setTargetAtTime(hz, ctx.currentTime, 0.012);
    }

    function strike() {
      const t = ctx.currentTime;
      const d = decaySec(p.decay + decCv * 0.3);
      const hz = Math.max(30, noteHz(p.pitch + pitchCv * 12));
      const open = cutNow() * (1 + clamp(p.env, 0, 1) * 8);

      osc.frequency.cancelScheduledValues(t);
      osc.frequency.setValueAtTime(hz, t);

      amplifier.offset.cancelScheduledValues(t);
      amplifier.offset.setValueAtTime(0.0001, t);
      amplifier.offset.linearRampToValueAtTime(1, t + 0.008);
      amplifier.offset.exponentialRampToValueAtTime(0.0001, t + Math.max(0.05, d));

      filter.frequency.cancelScheduledValues(t);
      filter.frequency.setValueAtTime(clamp(open, 40, 16000), t);
      filter.frequency.exponentialRampToValueAtTime(clamp(cutNow(), 40, 16000), t + Math.max(0.06, d * 0.6));
    }

    api.gate('trig', (on) => {
      if (on) strike();
    });

    function set(key, value) {
      const t = ctx.currentTime;
      if (key === 'wave') {
        osc.type = ['sine', 'triangle', 'sawtooth'][Math.round(value)] || 'triangle';
      } else if (key === 'pitch') {
        tune();
      } else if (key === 'cutoff') {
        if (amplifier.offset.value < 0.001) filter.frequency.setTargetAtTime(clamp(cutNow(), 40, 16000), t, 0.02);
      } else if (key === 'drive') {
        const d = clamp(value, 0, 1);
        fold.gain.setTargetAtTime(d, t, 0.02);
        out.gain.setTargetAtTime(0.6 * (1 - d * 0.25), t, 0.02);
      }
    }

    tune();
    filter.frequency.value = clamp(cutNow(), 40, 16000);
    for (const k in p) set(k, p[k]);
    osc.start();

    return {
      outputs: { out },
      set,
      dispose() {
        try { osc.stop(); } catch { /* already stopped */ }
        try { osc.disconnect(); } catch { /* gone */ }
      },
    };
  },
};
