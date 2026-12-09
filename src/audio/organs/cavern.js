import { gain, clamp } from '../param.js';
import { comb, highpass, mono, setMix, wetTrim } from '../effects.js';

// Freeverb tunings, in samples at 44.1 kHz. Fixed lengths, so SIZE can move
// without rebuilding an impulse response: it changes how long the room rings.
const COMB_T = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const SPREAD = 23;
const SR = 44100;

const dampHz = (v) => 16000 * Math.pow(2, -clamp(v, 0, 1) * 4.6);
const fbFor = (size) => 0.72 + clamp(size, 0, 1) * 0.2;

export const cavern = {
  type: 'cavern',
  name: 'CAVERN',
  sub: 'SPACE',
  w: 196,
  inputs: [
    { key: 'in', label: 'IN' },
    { key: 'size', label: 'SIZE' },
    { key: 'mix', label: 'MIX' },
  ],
  outputs: [{ key: 'out', label: 'OUT' }],
  params: [
    { key: 'size', kind: 'knob', label: 'SIZE', min: 0, max: 1, def: 0.45, fmt: 'pct' },
    { key: 'damp', kind: 'knob', label: 'DAMP', min: 0, max: 1, def: 0.4, fmt: 'pct' },
    { key: 'mix', kind: 'knob', label: 'MIX', min: 0, max: 1, def: 0.4, fmt: 'pct' },
    { key: 'freeze', kind: 'toggle', label: 'HOLD', def: 0 },
  ],
  build(ctx, api) {
    const p = api.inst.params;
    const input = mono(ctx);
    api.inst.inputs.in.connect(input);

    // Delays must land on whole samples: Web Audio interpolates fractional
    // delays, and inside a feedback loop that interpolation quietly adds gain
    // on every pass, so the room gets louder as it gets bigger.
    const sr = ctx.sampleRate;
    const at = (n) => Math.round((n * sr) / SR) / sr;

    const pre = ctx.createDelay(0.2);
    pre.delayTime.value = 0.012;
    // Keep the room off the very bottom: it stays clear and the level stays put.
    const band = highpass(ctx, 210, 0.6);
    const send = gain(ctx, p.freeze >= 0.5 ? 0 : 0.125);
    input.connect(band);
    band.connect(pre);
    pre.connect(send);

    const bank = (offset) => COMB_T.map((n) => comb(ctx, {
      time: at(n + offset),
      feedback: fbFor(p.size),
      damp: dampHz(p.damp),
    }));
    const left = bank(0);
    const right = bank(SPREAD);

    const busL = gain(ctx, 1);
    const busR = gain(ctx, 1);
    for (const c of left) { send.connect(c.in); c.out.connect(busL); }
    for (const c of right) { send.connect(c.in); c.out.connect(busR); }

    const merger = ctx.createChannelMerger(2);
    const dry = gain(ctx, 1);
    // A long room stores more of what is played into it, and eight parallel
    // combs add coherently on real material, so a static gain cannot hold SIZE
    // level. Ride the wet bus (gently) so SIZE changes the tail, not the level.
    const level = ctx.createDynamicsCompressor();
    level.threshold.value = -20;
    level.knee.value = 8;
    level.ratio.value = 3.5;
    level.attack.value = 0.02;
    level.release.value = 0.25;
    const norm = gain(ctx, 1);
    const wet = gain(ctx, 0);
    const out = gain(ctx, 1);

    busL.connect(merger, 0, 0);
    busR.connect(merger, 0, 1);
    merger.connect(level);
    level.connect(norm);
    norm.connect(wet);
    wet.connect(out);
    input.connect(dry);
    dry.connect(out);

    const all = [...left, ...right];
    let hold = false;
    let lastSize = -1;
    let lastDamp = -1;
    // SIZE and MIX are jacks as well as knobs: keep their control voltages so a
    // knob move does not silently overwrite what is sewn into the hole.
    let sizeCv = 0;
    let mixCv = 0;
    let modSizeCv = 0;
    let modMixCv = 0;
    const sizeNow = () => clamp(p.size + sizeCv + modSizeCv, 0, 1);
    const mixNow = () => p.mix + mixCv + modMixCv;

    function applySize(size, t) {
      if (lastSize >= 0 && Math.abs(size - lastSize) < 0.001) return;
      lastSize = size;
      const fb = fbFor(size);
      for (const c of all) c.fb.gain.setTargetAtTime(fb, t, 0.06);
      // Real material drives the comb bank from its low resonances, where the
      // sum grows like 1/(1-f^2) rather than 1/sqrt(1-f^2). Divide by that so a
      // bigger room rings longer instead of simply getting louder.
      norm.gain.setTargetAtTime(wetTrim(fb, 1, 3.3), t, 0.06);
      if (!hold) pre.delayTime.setTargetAtTime(0.006 + clamp(size, 0, 1) * 0.02, t, 0.06);
    }

    function applyDamp(value, t) {
      if (lastDamp >= 0 && Math.abs(value - lastDamp) < 0.002) return;
      lastDamp = value;
      const hz = dampHz(value);
      for (const c of all) c.lp.frequency.setTargetAtTime(hz, t, 0.05);
    }

    function apply(t) {
      if (!hold) {
        applySize(sizeNow(), t);
        applyDamp(clamp(p.damp, 0, 1), t);
      }
      setMix(dry, wet, mixNow(), t, 1);
    }

    api.simple('size', (m) => {
      sizeCv = m.value;
      if (!hold) applySize(sizeNow(), ctx.currentTime);
    });
    api.simple('mix', (m) => {
      mixCv = m.value;
      setMix(dry, wet, mixNow(), ctx.currentTime, 1);
    });

    function set(key, value) {
      const t = ctx.currentTime;
      if (key === 'freeze') {
        hold = value >= 0.5;
        send.gain.setTargetAtTime(hold ? 0 : 0.125, t, 0.05);
        if (hold) {
          for (const c of all) c.fb.gain.setTargetAtTime(0.995, t, 0.12);
          for (const c of all) c.lp.frequency.setTargetAtTime(14000, t, 0.12);
          // A frozen tail would otherwise be re-normalised for f = 0.995 and
          // swell. Keep the normalization it was caught at, not a scaled-down
          // one: HOLD should sustain the tail, not mute it.
          norm.gain.setTargetAtTime(norm.gain.value, t, 0.12);
        } else {
          lastSize = -1;
          lastDamp = -1;
          applySize(sizeNow(), t);
          applyDamp(clamp(p.damp, 0, 1), t);
        }
      } else {
        apply(t);
      }
    }

    for (const k in p) set(k, p[k]);

    let lastMix = p.mix;

    return {
      outputs: { out },
      mods: {
        size: {
          read: (m) => {
            modSizeCv = m.value;
            if (!hold) applySize(sizeNow(), ctx.currentTime);
          },
        },
        damp: { read: (m) => { if (!hold) applyDamp(clamp(p.damp + m.value, 0, 1), ctx.currentTime); } },
        mix: {
          read: (m) => {
            modMixCv = m.value;
            const value = mixNow();
            if (Math.abs(value - lastMix) < 0.002) return;
            lastMix = value;
            setMix(dry, wet, value, ctx.currentTime, 1);
          },
        },
      },
      set,
      dispose() {
        try { merger.disconnect(); } catch { /* gone */ }
      },
    };
  },
};
