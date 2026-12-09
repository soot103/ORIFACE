import { constant, gain, clamp } from '../param.js';

const NAMES = ['A', 'A#', 'B', 'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#'];
const SCALES = {
  CHROM: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  MAJ: [0, 2, 4, 5, 7, 9, 11],
  MIN: [0, 2, 3, 5, 7, 8, 10],
  PENT: [0, 2, 4, 7, 9],
  MPENT: [0, 3, 5, 7, 10],
  DOR: [0, 2, 3, 5, 7, 9, 10],
  MIXO: [0, 2, 4, 5, 7, 9, 10],
  HARM: [0, 2, 3, 5, 7, 8, 11],
};
const SCALE_NAMES = Object.keys(SCALES);

function quantize(semitones, root, scaleName) {
  const degrees = SCALES[scaleName] || SCALES.CHROM;
  const rel = semitones - root;
  const oct = Math.floor(rel / 12);
  const within = rel - oct * 12;
  let best = degrees[0];
  let bestDist = Infinity;
  for (let o = -1; o <= 1; o++) {
    for (const d of degrees) {
      const cand = o * 12 + d;
      const dist = Math.abs(within - cand);
      if (dist < bestDist) {
        bestDist = dist;
        best = cand;
      }
    }
  }
  return root + oct * 12 + best;
}

export const scale = {
  type: 'scale',
  name: 'SCALE',
  sub: 'QUANT',
  w: 184,
  inputs: [
    { key: 'in', label: 'IN' },
  ],
  outputs: [
    { key: 'out', label: 'OUT' },
  ],
  params: [
    { key: 'root', kind: 'step', label: 'ROOT', options: NAMES, def: 0 },
    { key: 'scale', kind: 'step', label: 'SCALE', options: SCALE_NAMES, def: 1 },
    { key: 'oct', kind: 'knob', label: 'OCT', min: -2, max: 2, step: 1, def: 0, fmt: 'int' },
  ],
  build(ctx, api) {
    const p = api.inst.params;
    const src = constant(ctx, 0);
    const out = gain(ctx, 1);
    src.connect(out);

    let lastIn = 0;

    function apply() {
      const root = clamp(Math.round(p.root), 0, 11);
      const scaleName = SCALE_NAMES[clamp(Math.round(p.scale), 0, SCALE_NAMES.length - 1)] || 'CHROM';
      const oct = clamp(Math.round(p.oct), -2, 2);
      const q = quantize(lastIn * 12, root, scaleName) + oct * 12;
      src.offset.setTargetAtTime(q / 12, ctx.currentTime, 0.01);
    }

    api.simple('in', (m) => {
      if (!Number.isFinite(m.value)) return;
      lastIn = m.value;
      apply();
    });

    function set() {
      apply();
    }

    for (const k in p) set(k, p[k]);

    return {
      outputs: { out },
      set,
    };
  },
};
