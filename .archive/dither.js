// Ordered dithering. Every soft thing in ORIFACE — fog, glow, shadow, shading —
// is a Bayer threshold, never a blur and never random noise. Tiles are baked
// once into integer-pixel canvases and reused; nothing dithers per frame.

/** Bayer 4x4 threshold map, 0..15. */
export const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/** Bayer 8x8 threshold map, 0..63. */
export const BAYER8 = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
];

export const matrixFor = (size) => (Number(size) === 8 ? BAYER8 : BAYER4);

/**
 * Bake a tile of `cell`-pixel blocks whose coverage is the Bayer threshold.
 * The tile is integer pixels so a scaled or repeated tile never blurs.
 */
export function tileCanvas(color, coverage = 0.5, cell = 2, size = 4) {
  const m = matrixFor(size);
  const span = size * cell;
  const c = document.createElement('canvas');
  c.width = span;
  c.height = span;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.fillStyle = color;
  const threshold = Math.max(0, Math.min(1, coverage)) * size * size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (m[y][x] < threshold) g.fillRect(x * cell, y * cell, cell, cell);
    }
  }
  return c;
}

/** The same tile as a data URI, for CSS backgrounds and pseudo-elements. */
export function ditherTile(color, coverage = 0.5, cell = 2, size = 4) {
  return tileCanvas(color, coverage, cell, size).toDataURL('image/png');
}

const patterns = new WeakMap();

/** A repeating, pixel-snapped pattern for a canvas context (cached per canvas). */
export function ditherPattern(ctx, color, coverage = 0.5, cell = 2, size = 4) {
  let map = patterns.get(ctx);
  if (!map) {
    map = new Map();
    patterns.set(ctx, map);
  }
  const key = `${color}|${coverage}|${cell}|${size}`;
  if (!map.has(key)) map.set(key, ctx.createPattern(tileCanvas(color, coverage, cell, size), 'repeat'));
  return map.get(key);
}

const rootTokens = () => getComputedStyle(document.documentElement);
const token = (n, fallback) => {
  const v = rootTokens().getPropertyValue(n).trim();
  return v || fallback;
};

/**
 * Install the palette's dither tiles as CSS custom properties. One call at
 * boot, so the stylesheet can paint a dithered shadow with no JS in the loop.
 */
export function installDitherVars() {
  const root = document.documentElement;
  const colors = {
    audio: token('--glow-audio', '#2bfff0'),
    cv: token('--glow-cv', '#ff2fa6'),
    gate: token('--glow-gate', '#c8ff00'),
    seq: token('--glow-seq', '#8a5cff'),
    bone: token('--bone', '#e8e2d0'),
    ash: token('--ash', '#8d9c98'),
    wound: token('--wound', '#ff5a1f'),
    silt: token('--silt', '#0a1d26'),
    siltHi: token('--silt-hi', '#10303a'),
    trench: token('--trench', '#04111a'),
    abyss: token('--abyss', '#01050a'),
  };
  for (const [name, color] of Object.entries(colors)) {
    // 75% is dense texture (text fills); 50% is the panel shadow and the halo; 25% is body shading.
    root.style.setProperty(`--tile-${name}-75`, `url("${ditherTile(color, 0.75, 2)}")`);
    root.style.setProperty(`--tile-${name}`, `url("${ditherTile(color, 0.5, 2)}")`);
    root.style.setProperty(`--tile-${name}-25`, `url("${ditherTile(color, 0.25, 2)}")`);
  }
  // The deep-water fog uses the coarser 8x8 matrix so it reads as weather, not grid.
  root.style.setProperty('--tile-fog', `url("${ditherTile(colors.trench, 0.5, 2, 8)}")`);
  root.style.setProperty('--tile-fog-light', `url("${ditherTile(colors.silt, 0.35, 2, 8)}")`);
}

/**
 * Paint a Bayer ramp rectangle into a canvas. Kept for the organ displays,
 * which draw their own one-bit shading.
 */
export function ditherRect(ctx, x, y, w, h, level, on, off) {
  if (off) {
    ctx.fillStyle = off;
    ctx.fillRect(x, y, w, h);
  }
  const lvl = Math.round(Math.max(0, Math.min(1, level)) * 16);
  if (lvl <= 0) return;
  ctx.fillStyle = on;
  for (let j = 0; j < h; j += 2) {
    for (let i = 0; i < w; i += 2) {
      if (BAYER4[((y + j) >> 1) & 3][((x + i) >> 1) & 3] < lvl) ctx.fillRect(x + i, y + j, 2, 2);
    }
  }
}

/**
 * Threshold a low-resolution alpha buffer against the Bayer matrix and paint
 * the result in `color` at integer `cell` size. Used for the ocean's caustic
 * so its glow is a dither, not a gradient.
 */
export function thresholdAlpha(ctx, alpha, aw, ah, color, cell = 2, strength = 1) {
  ctx.fillStyle = color;
  for (let y = 0; y < ah; y++) {
    for (let x = 0; x < aw; x++) {
      const a = alpha[y * aw + x] * strength;
      if (a <= 0) continue;
      const t = (BAYER4[y & 3][x & 3] + 0.5) / 16;
      if (a > t) ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }
}
