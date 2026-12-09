import { gain, shaper, softClipCurve, clamp } from '../param.js';
import { highpass, wetTrim } from '../effects.js';

const MODES = ['LP', 'HP', 'BP', 'NOTCH', 'COMB'];
const TYPES = ['lowpass', 'highpass', 'bandpass', 'notch', 'lowpass'];

const cutHz = (v) => clamp(40 * Math.pow(2, v * 8.4), 50, 16000);

export const hollowbox = {
  type: 'hollowbox',
  name: 'HOLLOW BOX',
  sub: 'FILTER',
  w: 196,
  inputs: [
    { key: 'in', label: 'IN' },
    { key: 'cutoff', label: 'CUT' },
    { key: 'res', label: 'RES' },
  ],
  outputs: [{ key: 'out', label: 'OUT' }],
  params: [
    { key: 'mode', kind: 'step', label: 'MODE', options: MODES, def: 0 },
    {
      key: 'cutoff', kind: 'knob', label: 'CUTOFF', min: 0, max: 1, def: 0.42,
      // In COMB mode, say the note the comb actually rings: it stops rising
      // once the graph's minimum cycle delay sets the floor.
      paramText: (v, inst, engine) => {
        const hz = cutHz(v);
        if (!inst || Math.round(inst.params.mode) !== 4) return `${Math.round(hz)}HZ`;
        const sr = (engine && engine.ctx && engine.ctx.sampleRate) || 48000;
        return `${Math.round(Math.min(hz, sr / 128))}HZ`;
      },
    },
    { key: 'res', kind: 'knob', label: 'RES', min: 0, max: 1, def: 0.24, fmt: 'pct' },
    { key: 'comb', kind: 'knob', label: 'COMB', min: 0, max: 1, def: 0.2, fmt: 'pct' },
  ],
  build(ctx, api) {
    const p = api.inst.params;
    const input = api.inst.inputs.in;

    const biquad = ctx.createBiquadFilter();
    const bGain = gain(ctx, 1);
    const sum = gain(ctx, 1);

    // The comb is tuned to the filter: its pitch follows the cutoff (down to
    // the floor the graph's minimum cycle delay sets), so COMB is a resonance
    // that moves with the filter instead of a second, unrelated control. It
    // runs in every mode; COMB bypasses the biquad and makes the knob its decay.
    const combSend = gain(ctx, 0);
    const comb = ctx.createDelay(0.2);
    const combLp = ctx.createBiquadFilter();
    combLp.type = 'lowpass';
    combLp.Q.value = 0.4;
    // A comb that can feed a loop needs its bottom removed, or DC piles up.
    const combHp = highpass(ctx, 35, 0.5);
    const combFb = gain(ctx, 0.4);
    // A comb in a patch can close a loop; bound the feedback so it rings
    // instead of exploding, and keep unity slope for ordinary levels.
    const combFold = shaper(ctx, softClipCurve(1024, 0.8));

    const clip = shaper(ctx, softClipCurve(2048, 0.85));
    const out = gain(ctx, 0.9);

    input.connect(bGain);
    bGain.connect(biquad);
    biquad.connect(sum);

    input.connect(combSend);
    combSend.connect(comb);
    comb.connect(sum);
    comb.connect(combLp);
    combLp.connect(combHp);
    combHp.connect(combFb);
    combFb.connect(combFold);
    combFold.connect(comb);

    sum.connect(clip);
    clip.connect(out);

    const cutScale = gain(ctx, 1200);
    api.inst.inputs.cutoff.connect(cutScale);
    cutScale.connect(biquad.detune);

    const resScale = gain(ctx, 14);
    api.inst.inputs.res.connect(resScale);
    resScale.connect(biquad.Q);

    function apply(t, tau = 0.02) {
      const mode = Math.round(p.mode);
      const combMode = mode === 4;
      const hz = cutHz(p.cutoff);
      const q = 0.4 + clamp(p.res, 0, 1) * 7.6;
      const send = combMode ? 0.95 : Math.pow(clamp(p.comb, 0, 1), 1.15) * 0.8;
      const fb = combMode ? 0.45 + clamp(p.comb, 0, 1) * 0.5 : 0.35 + clamp(p.comb, 0, 1) * 0.35;

      biquad.type = TYPES[mode] || 'lowpass';
      bGain.gain.setTargetAtTime(combMode ? 0 : 1, t, tau);
      biquad.frequency.setTargetAtTime(hz, t, 0.02);
      biquad.Q.setTargetAtTime(combMode ? 0.7 : q, t, 0.02);

      combSend.gain.setTargetAtTime(send, t, tau);
      combFb.gain.setTargetAtTime(fb, t, tau);
      // Web Audio inserts one render quantum into any cycle, so the resonant
      // period is delayTime + 128 samples. Subtract it or the comb sits a fixed
      // interval below the cutoff; above ~370 Hz the graph sets the floor.
      const cycle = 128 / ctx.sampleRate;
      comb.delayTime.setTargetAtTime(clamp(1 / hz - cycle, 0, 0.018), t, 0.03);
      combLp.frequency.setTargetAtTime(clamp(hz * (combMode ? 4 : 2.2), 400, 15000), t, 0.04);

      // A resonant biquad and a resonant comb both add energy. Take it back at
      // the output so the knob changes tone, not volume.
      const makeup = combMode ? 1 : 1 / (1 + q * 0.06);
      const trim = combMode ? wetTrim(fb, 0.78) : 1 - send * 0.47;
      out.gain.setTargetAtTime(0.9 * makeup * trim, t, tau);
    }

    function set(key, value) {
      const t = ctx.currentTime;
      apply(t, key === 'mode' ? 0.012 : 0.02);
    }

    for (const k in p) set(k, p[k]);

    return {
      outputs: { out },
      mods: { comb: { param: comb.delayTime, scale: 0.008 } },
      set,
      dispose() {
        try { combFold.disconnect(); } catch { /* gone */ }
      },
    };
  },
};
