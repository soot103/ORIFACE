// Small DSP helpers shared by the organs.

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function gain(ctx, value = 1) {
  const g = ctx.createGain();
  g.gain.value = value;
  return g;
}

export function constant(ctx, value = 0) {
  const c = ctx.createConstantSource();
  c.offset.value = value;
  c.start();
  return c;
}

/** tanh transfer curve, slightly asymmetric so BRK sounds broken. */
export function tanhCurve(n = 2048, k = 1.7) {
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * k) / Math.tanh(k);
  }
  return curve;
}

/** unity-slope soft clip: transparent under the knee, bounded above it. */
export function softClipCurve(n = 2048, knee = 0.7) {
  const curve = new Float32Array(n);
  const span = 1 - knee;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = x < 0 ? -x : x;
    curve[i] = a <= knee ? x : (x < 0 ? -1 : 1) * (knee + span * Math.tanh((a - knee) / span));
  }
  return curve;
}

/** hard sign curve: turns any audio into a clock. */
export function signCurve(n = 4096) {
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = x < 0 ? -1 : 1;
  }
  return curve;
}

/** |x| curve: rectifier for envelope followers. */
export function absCurve(n = 2048) {
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.abs(x);
  }
  return curve;
}

export function noiseArray(len, kind, rand) {
  const r = rand || Math.random;
  const out = new Float32Array(len);
  if (kind === 'brown') {
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + (r() * 2 - 1) * 0.06) * 0.995;
      out[i] = clamp(last * 3.2, -1, 1);
    }
  } else if (kind === 'pink') {
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = r() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029;
      b1 = 0.985 * b1 + w * 0.086;
      b2 = 0.95 * b2 + w * 0.14;
      out[i] = clamp((b0 + b1 + b2) * 1.6, -1, 1);
    }
  } else {
    for (let i = 0; i < len; i++) out[i] = r() * 2 - 1;
  }
  return out;
}

/** Deterministic pseudo random, so a patch sounds the same every time. */
export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Waveshaper node with a prepared curve. */
export function shaper(ctx, curve) {
  const ws = ctx.createWaveShaper();
  ws.curve = curve;
  ws.oversample = '2x';
  return ws;
}

export const noteHz = (semitones, base = 110) => base * Math.pow(2, semitones / 12);
