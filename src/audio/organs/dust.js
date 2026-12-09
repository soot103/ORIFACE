import { gain } from '../param.js';
import { noiseBuffer, loopSource } from './shared.js';

/** Sparse impulses over two seconds: dust, but the kind that snaps. */
function crackleBuffer(ctx) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 2);
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  let seed = 0x51f15e;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let i = 0;
  while (i < len) {
    i += Math.floor(sr * (0.0002 + rnd() * 0.0018));
    if (i >= len) break;
    // Sparse impulses read much quieter than continuous noise at the same
    // peak, so give the crackle some weight before it meets the crusher.
    const amp = (rnd() * 2 - 1) * (0.15 + rnd() * 0.85) * 3;
    d[i] += amp;
    if (i + 1 < len) d[i + 1] += amp * rnd() * 0.6;
  }
  return buf;
}

export const dust = {
  type: 'dust',
  name: 'DUST',
  sub: 'NOISE',
  w: 180,
  inputs: [{ key: 'rate', label: 'RATE' }],
  outputs: [{ key: 'out', label: 'OUT' }],
  params: [
    { key: 'colour', kind: 'knob', label: 'COLOUR', min: 0, max: 1, def: 0.25, fmt: 'pct' },
    { key: 'rate', kind: 'knob', label: 'GRAIN', min: 0, max: 1, def: 0.55, fmt: 'pct' },
  ],
  build(ctx, api) {
    const p = api.inst.params;
    const nodes = {};

    const white = loopSource(ctx, noiseBuffer(ctx, 'white'));
    const pink = loopSource(ctx, noiseBuffer(ctx, 'pink'));
    const brown = loopSource(ctx, noiseBuffer(ctx, 'brown'));
    const crack = loopSource(ctx, crackleBuffer(ctx));
    const gw = gain(ctx, 1);
    const gp = gain(ctx, 0);
    const gb = gain(ctx, 0);
    const gk = gain(ctx, 0);
    white.connect(gw);
    pink.connect(gp);
    brown.connect(gb);
    crack.connect(gk);

    const crush = new AudioWorkletNode(ctx, 'crush', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    const rateParam = crush.parameters.get('rate');
    const bitsParam = crush.parameters.get('bits');
    bitsParam.value = 16;

    gw.connect(crush);
    gp.connect(crush);
    gb.connect(crush);
    gk.connect(crush);

    const out = gain(ctx, 0.24);
    crush.connect(out);

    const rateScale = gain(ctx, 0.9);
    api.inst.inputs.rate.connect(rateScale);
    rateScale.connect(rateParam);

    const mapRate = (v) => 0.02 + v * v * 0.98;

    // White → pink → brown → crackle, as three crossfades. A triangular basis
    // sums to one everywhere, so moving the colour never changes the level.
    const applyColour = (value) => {
      const pos = Math.max(0, Math.min(1, value)) * 3;
      const t = ctx.currentTime;
      gw.gain.setTargetAtTime(Math.max(0, 1 - Math.abs(pos - 0)), t, 0.03);
      gp.gain.setTargetAtTime(Math.max(0, 1 - Math.abs(pos - 1)), t, 0.03);
      gb.gain.setTargetAtTime(Math.max(0, 1 - Math.abs(pos - 2)), t, 0.03);
      gk.gain.setTargetAtTime(Math.max(0, 1 - Math.abs(pos - 3)), t, 0.03);
    };
    let cvColour = 0;

    function set(key, value) {
      if (key === 'colour') {
        applyColour(value);
      } else if (key === 'rate') {
        rateParam.setTargetAtTime(mapRate(value), ctx.currentTime, 0.03);
      }
    }

    for (const k in p) set(k, p[k]);

    return {
      outputs: { out },
      mods: {
        colour: {
          read: (m) => {
            cvColour = m.value * 0.5;
            applyColour(p.colour + cvColour);
          },
        },
      },
      set,
      dispose() {
        for (const n of [white, pink, brown, crack]) {
          try { n.stop(); } catch { /* gone */ }
        }
      },
    };
  },
};
