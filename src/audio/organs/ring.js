import { gain } from '../param.js';

export const ring = {
  type: 'ring',
  name: 'RING',
  sub: 'MULT',
  w: 176,
  inputs: [
    { key: 'a', label: 'A' },
    { key: 'b', label: 'B' },
  ],
  outputs: [{ key: 'out', label: 'A*B' }],
  params: [
    { key: 'bias', kind: 'knob', label: 'BIAS', min: 0, max: 1, def: 0, fmt: 'pct' },
    { key: 'depth', kind: 'knob', label: 'DEPTH', min: 0, max: 1, def: 1, fmt: 'pct' },
  ],
  build(ctx, api) {
    const p = api.inst.params;
    const mult = gain(ctx, 0);
    const depth = gain(ctx, 1);
    const out = gain(ctx, 0.9);

    api.inst.inputs.a.connect(mult);
    api.inst.inputs.b.connect(depth);
    depth.connect(mult.gain);
    mult.connect(out);

    function set(key, value) {
      const t = ctx.currentTime;
      if (key === 'bias') mult.gain.setTargetAtTime(value, t, 0.02);
      if (key === 'depth') depth.gain.setTargetAtTime(value, t, 0.02);
    }

    for (const k in p) set(k, p[k]);

    return {
      outputs: { out },
      mods: {
        bias: { param: mult.gain, scale: 1 },
        depth: { param: depth.gain, scale: 1 },
      },
      set,
    };
  },
};
