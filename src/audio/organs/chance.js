import { constant, gain, clamp } from '../param.js';

export const chance = {
  type: 'chance',
  name: 'CHANCE',
  sub: 'PROB',
  w: 172,
  inputs: [
    { key: 'in', label: 'IN' },
    { key: 'flip', label: 'FLIP' },
  ],
  outputs: [
    { key: 'out', label: 'OUT' },
    { key: 'alt', label: 'ALT' },
  ],
  params: [
    { key: 'chance', kind: 'knob', label: 'CHANCE', min: 0, max: 1, def: 0.5, fmt: 'pct' },
  ],
  build(ctx, api) {
    const p = api.inst.params;
    const outSrc = constant(ctx, 0);
    const altSrc = constant(ctx, 0);
    const out = gain(ctx, 1);
    const alt = gain(ctx, 1);
    outSrc.connect(out);
    altSrc.connect(alt);

    let lastMain = false;

    function setGate(main, on, t) {
      outSrc.offset.setValueAtTime(main && on ? 1 : 0, t);
      altSrc.offset.setValueAtTime(!main && on ? 1 : 0, t);
    }

    // Take a side when IN rises; hold that side until IN falls. FLIP rises at
    // random above the preselected CHANCE, so OUT really is the likely side.
    api.gate('in', (on) => {
      const t = ctx.currentTime;
      if (on) {
        setGate(lastMain, true, t);
      } else {
        setGate(lastMain, false, t);
      }
    });
    api.gate('flip', (on) => {
      if (on) lastMain = Math.random() < clamp(p.chance, 0, 1);
    });

    return {
      outputs: { out, alt },
      set() {},
    };
  },
};
