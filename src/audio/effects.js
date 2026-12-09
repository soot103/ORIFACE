// Shared building blocks for the effect organs.
//
// The rule for everything in here: a hole may change the sound, but it should
// hand back roughly the level it was given. THE MOUTH owns loudness.

import { gain, shaper } from './param.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Equal-power crossfade. Uncorrelated dry and wet then keep a flat level. */
export function mixLaw(mix) {
  const m = clamp01(mix) * Math.PI * 0.5;
  return { dry: Math.cos(m), wet: Math.sin(m) };
}

/**
 * The one level law the organs share: a wet path built on feedback f has a
 * steady-state gain of 1/sqrt(1-f^2) (a little more for a whole comb bank),
 * so scale it back by (1-f^2)^exponent to keep the effect's level flat.
 * `exponent` 0.5 is right for one voice; 0.75-1 suits a parallel bank.
 */
export function wetTrim(feedback, exponent = 0.5, gain = 1) {
  const f = clamp01(Math.abs(feedback));
  return gain * Math.pow(Math.max(0.02, 1 - f * f), exponent);
}

/** Move both sides of a mix together, without zipper noise. */
export function setMix(dry, wet, mix, time, trim = 1) {
  const law = mixLaw(mix);
  dry.gain.setTargetAtTime(law.dry, time, 0.02);
  wet.gain.setTargetAtTime(law.wet * trim, time, 0.02);
}

/** tanh with unity slope at zero: quiet passes untouched, loud folds over. */
export function satCurve(n = 2048, k = 1.6) {
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * k) / k;
  }
  return curve;
}

/** A zero-latency saturator, safe inside a feedback loop. */
export function sat(ctx, k = 1.6) {
  return shaper(ctx, satCurve(2048, k));
}

export function lowpass(ctx, freq = 8000, q = 0.5) {
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

export function highpass(ctx, freq = 90, q = 0.5) {
  const f = ctx.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

/** One mono gain stage forced to a single channel: effects are mono in. */
export function mono(ctx) {
  const g = gain(ctx, 1);
  g.channelCount = 1;
  g.channelCountMode = 'explicit';
  g.channelInterpretation = 'speakers';
  return g;
}

/**
 * A damped feedback comb, the atom of the CAVERN.
 * Feed `in`, take `out`; the tail darkens through `lp` and folds through a
 * soft saturator so a long feedback can never run away.
 */
export function comb(ctx, { time, feedback = 0.84, damp = 9000 }) {
  const delay = ctx.createDelay(2);
  delay.delayTime.value = time;
  const lp = lowpass(ctx, damp);
  // Without a highpass every comb has unity DC gain of 1/(1-f), and a stack of
  // eight of them turns any low end into mud (and a big level jump).
  const hp = highpass(ctx, 110, 0.5);
  const fb = gain(ctx, feedback);
  const fold = sat(ctx, 1.3);
  delay.connect(hp);
  hp.connect(lp);
  lp.connect(fb);
  fb.connect(fold);
  fold.connect(delay);
  return { in: delay, out: delay, lp, fb };
}
