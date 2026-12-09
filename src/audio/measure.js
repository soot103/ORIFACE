// What came out of a render, as numbers. One implementation for the console
// handle (window.ORIFICE.renderTest) and the audit, so the two cannot drift.

/** Split a stereo buffer into a mono sum, its side signal, and the metrics. */
export function measure(buffer, seconds, segments = 4) {
  const sr = buffer.sampleRate;
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
  const n = ch0.length;
  const data = new Float32Array(n);
  let side = 0;
  for (let i = 0; i < n; i++) {
    data[i] = (ch0[i] + ch1[i]) * 0.5;
    const d = (ch0[i] - ch1[i]) * 0.5;
    side += d * d;
  }

  let sum = 0;
  let peak = 0;
  let nan = 0;
  let zc = 0;
  let low = 0;
  let mid = 0;
  let high = 0;
  let lp = 0;
  let hp = 0;
  let prev = 0;
  const a1 = 1 - Math.exp((-2 * Math.PI * 200) / sr);
  const a2 = 1 - Math.exp((-2 * Math.PI * 2000) / sr);
  const count = n || 1;
  const per = Math.max(1, Math.floor(count / segments));
  const acc = Array.from({ length: segments }, () => ({ sum: 0, zc: 0, low: 0, mid: 0, high: 0, cnt: 0 }));
  for (let i = 0; i < count; i++) {
    const v = data[i];
    if (!Number.isFinite(v)) nan++;
    sum += v * v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
    const crossed = (v >= 0) !== (prev >= 0);
    if (crossed) zc++;
    prev = v;
    lp += (v - lp) * a1;
    hp += (v - hp) * a2;
    low += lp * lp;
    mid += (hp - lp) * (hp - lp);
    high += (v - hp) * (v - hp);
    const bucket = acc[Math.min(segments - 1, Math.floor(i / per))];
    if (crossed) bucket.zc++;
    bucket.sum += v * v;
    bucket.low += lp * lp;
    bucket.mid += (hp - lp) * (hp - lp);
    bucket.high += (v - hp) * (v - hp);
    bucket.cnt++;
  }
  const segSeconds = seconds / segments;
  return {
    rms: Math.sqrt(sum / count),
    peak,
    nan,
    zcr: zc / seconds,
    low: Math.sqrt(low / count),
    mid: Math.sqrt(mid / count),
    high: Math.sqrt(high / count),
    lr: Math.sqrt(side / count),
    features: { zcr: zc / seconds, low: Math.sqrt(low / count), mid: Math.sqrt(mid / count), high: Math.sqrt(high / count) },
    segments: acc.map((b) => ({
      rms: Math.sqrt(b.sum / (b.cnt || 1)),
      zcr: b.zc / segSeconds,
      low: Math.sqrt(b.low / (b.cnt || 1)),
      mid: Math.sqrt(b.mid / (b.cnt || 1)),
      high: Math.sqrt(b.high / (b.cnt || 1)),
    })),
  };
}

/**
 * Render a loaded engine's patch offline and measure it. Control-rate worklet
 * messages (gates, meters) only land while audio is rendering, so the context
 * is suspended every 50ms and resumed from a macrotask, as the app's live
 * context does on its own.
 */
export async function renderOffline(Engine, off, seconds) {
  const ctx = off.ctx;
  const tick = new MessageChannel();
  tick.port1.onmessage = () => ctx.resume();
  for (let t = 0.05; t < seconds - 0.02; t += 0.05) {
    ctx.suspend(+t.toFixed(3)).then(() => tick.port2.postMessage(0)).catch(() => {});
  }
  const buffer = await ctx.startRendering();
  tick.port1.close();
  const m = measure(buffer, seconds, 4);
  return {
    modules: off.modules.size,
    cables: off.cables.size,
    knots: off.knots,
    channels: buffer.numberOfChannels,
    seconds,
    ...m,
    modValues: [...off.modules.values()].map((mod) => ({ type: mod.type, values: { ...mod.modValues } })),
  };
}
