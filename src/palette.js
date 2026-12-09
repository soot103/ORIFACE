// The palette is a contract. Every colour lives once in the stylesheet tokens;
// this module only reads them for canvases, and holds the ramp helpers every
// dithered surface shares. No colour literal may appear outside a token.

import { BAYER4, BAYER8, ditherRect } from './fx/dither.js';

const cache = new Map();

function read(name, fallback = '#000000') {
  if (!cache.has(name)) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    cache.set(name, v || fallback);
  }
  return cache.get(name);
}

// Water
export const abyss = () => read('--abyss', '#01050a');
export const trench = () => read('--trench', '#04111a');
export const silt = () => read('--silt', '#0a1d26');
export const siltHi = () => read('--silt-hi', '#10303a');

// Concrete
export const bone = () => read('--bone', '#e8e2d0');
export const ash = () => read('--ash', '#8d9c98');
export const slag = () => read('--slag', '#2a3a3c');

// Bioluminescence
export const audio = () => read('--glow-audio', '#2bfff0');
export const cv = () => read('--glow-cv', '#ff2fa6');
export const gate = () => read('--glow-gate', '#c8ff00');
export const seq = () => read('--glow-seq', '#8a5cff');
export const wound = () => read('--wound', '#ff5a1f');
export const bright = () => read('--static', '#ffffff');
export const voidInk = () => read('--void', '#000000');

// Heritage aliases: the organ displays were written against these names.
export const ink = abyss;
export const dim = ash;
export const lime = gate;
export const hot = wound;

/** A signal tone as a canvas colour. */
export function glow(tone) {
  switch (tone) {
    case 'cv': return cv();
    case 'gate': return gate();
    case 'seq': return seq();
    case 'bone': return bone();
    case 'wound': return wound();
    default: return audio();
  }
}

function parse(hex) {
  const h = String(hex).replace('#', '').trim();
  if (h.length === 3) {
    return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
  }
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Mix two hex colours; used for the cable jacket (signal into silt). */
export function mix(a, b, t = 0.5) {
  const [r1, g1, b1] = parse(a);
  const [r2, g2, b2] = parse(b);
  const k = Math.max(0, Math.min(1, t));
  const hex = (n) => Math.round(n).toString(16).padStart(2, '0');
  return `#${hex(r1 + (r2 - r1) * k)}${hex(g1 + (g2 - g1) * k)}${hex(b1 + (b2 - b1) * k)}`;
}

export { BAYER4 as BAYER, BAYER8, ditherRect };
