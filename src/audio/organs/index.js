import { wheezer } from './wheezer.js';
import { dust } from './dust.js';
import { hollowbox } from './hollowbox.js';
import { teeth } from './teeth.js';
import { ring } from './ring.js';
import { well } from './well.js';
import { cavern } from './cavern.js';
import { bowl } from './bowl.js';
import { lung } from './lung.js';
import { gasp } from './gasp.js';
import { spine } from './spine.js';
import { dice } from './dice.js';
import { eye } from './eye.js';
import { mouth } from './mouth.js';
import { clock } from './clock.js';
import { scale } from './scale.js';
import { thump } from './thump.js';
import { chance } from './chance.js';
import { gnap } from './gnap.js';

export const ORGAN_LIST = [
  clock,
  wheezer, gnap, thump, dust,
  hollowbox, teeth, ring, well, cavern, bowl,
  lung, gasp, spine, scale, dice, chance, eye, mouth,
];

export const ORGAN_DEFS = Object.fromEntries(ORGAN_LIST.map((o) => [o.type, o]));

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** A patch may come from anywhere: coerce its params onto the organ's declared ranges. */
export function sanitizeParams(def, raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const p of def.params || []) {
    const v = Number(src[p.key]);
    if (p.kind === 'step') {
      const last = Math.max(0, (p.options ? p.options.length : 1) - 1);
      out[p.key] = Number.isFinite(v) ? clamp(Math.round(v), 0, last) : p.def;
    } else if (p.kind === 'toggle') {
      out[p.key] = Number.isFinite(v) ? (v >= 0.5 ? 1 : 0) : p.def;
    } else {
      out[p.key] = Number.isFinite(v) ? clamp(v, p.min ?? 0, p.max ?? 1) : p.def;
    }
  }
  return out;
}
