// THE MOUTH. A pixel face that opens with the signal. No text, no narration:
// the shape is the readout.

import { BAYER, ink, bone, dim, audio, wound, ditherRect } from '../palette.js';

function px(g, x, y, w, h, c) {
  g.fillStyle = c;
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

export function drawFace(g, w, h, opts) {
  const { level = 0, face = 0, dead = false, eyes = true } = opts;
  g.clearRect(0, 0, w, h);
  px(g, 0, 0, w, h, ink());

  // an ordered 1/16 silt speckle, not a diagonal lattice
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      if (BAYER[(y >> 1) & 3][(x >> 1) & 3] < 1) px(g, x, y, 2, 2, dim());
    }
  }

  const cx = Math.round(w / 2);
  const cy = Math.round(h / 2) - 2;

  // Eyes: the unpatched mouth has none. They open with the signal and close
  // when the mouth is muted; nothing blinks on a timer.
  if (eyes) {
    const lid = dead;
    const eyeY = cy - 15;
    const eyeDx = 18;
    const open = dead ? 2 : 4 + Math.round(Math.max(0, Math.min(1, level)) * 6);
    for (const side of [-1, 1]) {
      const ex = cx + side * eyeDx - 7;
      px(g, ex - 2, eyeY - 3, 18, open + (lid ? 3 : 0) + 7, ink());
      if (lid) {
        px(g, ex, eyeY + 1, 14, 2, bone());
      } else {
        px(g, ex, eyeY, 14, open, bone());
        px(g, ex + 5, eyeY + 2, 4, open - 4, ink());
        px(g, ex + 5, eyeY + 2, 1, 1, audio());
      }
    }
  }

  // nose
  px(g, cx - 1, cy - 5, 2, 6, dim());
  px(g, cx - 4, cy + 1, 8, 1, dim());

  // mouth: a dither throat that opens and glows
  const mw = face === 1 ? 64 : 48;
  const mh = Math.max(3, Math.round(3 + level * (face === 2 ? 30 : 22)));
  const mx = cx - Math.floor(mw / 2);
  const my = cy + 4;
  px(g, mx - 3, my - 3, mw + 6, mh + 6, ink());
  if (dead) {
    ditherRect(g, mx, my, mw, mh, 0.5, dim(), ink());
  } else if (level > 0.02) {
    ditherRect(g, mx, my, mw, mh, 0.35 + level * 0.5, audio(), ink());
    px(g, mx + 2, my + Math.round(mh * 0.45), mw - 4, 1, wound());
  } else {
    ditherRect(g, mx, my, mw, mh, 0.25, dim(), ink());
  }

  if (face === 2 && level > 0.05) {
    const teeth = Math.max(1, Math.floor(mh / 5));
    for (let i = 0; i < teeth; i++) {
      const ty = my + 2 + i * 5;
      px(g, mx + 2, ty, mw - 4, 2, bone());
    }
  } else if (face === 3 && level > 0.05) {
    px(g, mx + 3, my + mh - 4, mw - 6, 2, bone());
  }

  // chin dither, rises with level
  if (level > 0.05) {
    const rows = Math.round(level * 3);
    for (let i = 0; i < rows; i++) {
      for (let x = 0; x < mw; x += 4) {
        if ((x + i) % 8 === 0) px(g, mx + x, my + mh + 5 + i * 2, 2, 2, dim());
      }
    }
  }

  // a mute plate, solid and unmistakable
  if (dead) px(g, mx + mw - 6, my + mh + 5, 6, 3, wound());
  g.globalAlpha = 1;
}
