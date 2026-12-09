// Waveform displays: 1px canvas, ordered dithering, no smoothing.

import { BAYER, ink, audio, dim } from '../palette.js';

export function drawScope(g, w, h, data, timeKnob = 0.5) {
  g.clearRect(0, 0, w, h);
  g.fillStyle = ink();
  g.fillRect(0, 0, w, h);

  // registration marks, not a cute dot grid
  g.fillStyle = dim();
  for (let x = 16; x < w; x += 32) {
    for (let y = 16; y < h; y += 32) {
      g.fillRect(x, y, 4, 1);
      g.fillRect(x + 1, y - 1, 1, 4);
    }
  }
  g.fillRect(0, Math.floor(h / 2), w, 1);

  if (!data || !data.length) return;
  const window = Math.max(64, Math.floor(data.length * (0.04 + (1 - timeKnob) * 0.9)));
  const step = window / w;
  const mid = h / 2;

  // Dithered fill under the trace: an audio ramp on ink, 5/16 coverage at
  // integer 2px cells (the canvas is shown 1:1).
  g.fillStyle = audio();
  for (let x = 0; x < w; x += 2) {
    const i = Math.floor(x * step);
    const v = data[i] || 0;
    const py = Math.round(mid - v * (h / 2 - 2));
    const top = Math.min(py, mid);
    const bot = Math.max(py, mid);
    for (let y = top - (top & 1); y < bot; y += 2) {
      if (BAYER[(y >> 1) & 3][(x >> 1) & 3] < 5) g.fillRect(x, y, 2, 2);
    }
  }

  // the trace, one pixel per column
  g.fillStyle = audio();
  for (let x = 0; x < w; x++) {
    const i = Math.floor(x * step);
    const v = data[i] || 0;
    const py = Math.round(mid - v * (h / 2 - 2));
    g.fillRect(x, Math.max(0, Math.min(h - 1, py)), 1, 1);
  }
}
