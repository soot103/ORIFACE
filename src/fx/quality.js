// Frame budget. When the machine struggles, the background decorations go
// first. Cable physics and cable light are never disabled.

export const quality = {
  frameMs: 16.7,
  degraded: false,
  // A dev switch: draw as if the machine were struggling, to see the reduced
  // look without waiting for a slow frame. The frame sampler never lowers it.
  forced: false,
};

/** The look the page draws, with the dev switch on top of the sampler. */
export const isReduced = () => quality.degraded || quality.forced;

let smoothed = 16.7;
let slowFor = 0;
let fastFor = 0;

export function sampleFrame(dtMs) {
  if (!Number.isFinite(dtMs) || dtMs <= 0) return quality;
  smoothed = smoothed * 0.92 + Math.min(80, dtMs) * 0.08;
  quality.frameMs = smoothed;
  if (smoothed > 20) {
    slowFor += 1;
    fastFor = 0;
  } else if (smoothed < 15) {
    fastFor += 1;
    slowFor = 0;
  }
  if (!quality.degraded && slowFor > 45) quality.degraded = true;
  if (quality.degraded && fastFor > 180) {
    quality.degraded = false;
    slowFor = 0;
    fastFor = 0;
  }
  return quality;
}
