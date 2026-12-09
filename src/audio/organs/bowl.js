import { gain } from '../param.js';

export const bowl = {
  type: 'bowl',
  name: 'BOWL',
  sub: 'MIX',
  w: 188,
  inputs: [
    { key: 'a', label: '1' },
    { key: 'b', label: '2' },
    { key: 'c', label: '3' },
    { key: 'd', label: '4' },
  ],
  outputs: [{ key: 'out', label: 'OUT' }],
  params: [
    { key: 'g1', kind: 'knob', label: 'ONE', min: 0, max: 1, def: 0.7, fmt: 'pct' },
    { key: 'g2', kind: 'knob', label: 'TWO', min: 0, max: 1, def: 0.7, fmt: 'pct' },
    { key: 'g3', kind: 'knob', label: 'THREE', min: 0, max: 1, def: 0.7, fmt: 'pct' },
    { key: 'g4', kind: 'knob', label: 'FOUR', min: 0, max: 1, def: 0.7, fmt: 'pct' },
  ],
  build(ctx, api) {
    const p = api.inst.params;
    const out = gain(ctx, 0.7);
    const gains = {
      g1: gain(ctx, p.g1),
      g2: gain(ctx, p.g2),
      g3: gain(ctx, p.g3),
      g4: gain(ctx, p.g4),
    };
    api.inst.inputs.a.connect(gains.g1);
    api.inst.inputs.b.connect(gains.g2);
    api.inst.inputs.c.connect(gains.g3);
    api.inst.inputs.d.connect(gains.g4);
    for (const k in gains) gains[k].connect(out);

    function set(key, value) {
      if (gains[key]) gains[key].gain.setTargetAtTime(value, ctx.currentTime, 0.02);
    }
    for (const k in p) set(k, p[k]);

    return {
      outputs: { out },
      mods: {
        g1: { param: gains.g1.gain, scale: 1 },
        g2: { param: gains.g2.gain, scale: 1 },
        g3: { param: gains.g3.gain, scale: 1 },
        g4: { param: gains.g4.gain, scale: 1 },
      },
      set,
    };
  },
};
