// Creature glyphs: one-bit pictograms that move only with the organ's signal.

import { ash, bone, audio, cv, gate, seq, wound } from '../palette.js';

const toneOf = (type) => {
  if (['lung', 'gasp', 'dice'].includes(type)) return cv();
  if (type === 'clock') return gate();
  if (type === 'spine') return seq();
  if (['mouth', 'eye'].includes(type)) return bone();
  return audio();
};

function line(g, pts) {
  g.beginPath();
  g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.stroke();
}

export function drawGlyph(g, type, w, h, level = 0, t = 0) {
  g.clearRect(0, 0, w, h);
  const cx = Math.round(w / 2);
  const cy = Math.round(h / 2);
  const p = Math.max(0, Math.min(1, level));
  const ink = p > 0.02 ? toneOf(type) : ash();
  g.strokeStyle = ink;
  g.fillStyle = ink;
  g.lineWidth = 1;
  g.globalAlpha = 0.35 + p * 0.6;

  const breathe = Math.sin(t * (2 + p * 4));

  switch (type) {
    case 'wheezer': {
      // bellows: two plates squeezing
      const s = Math.round(2 + p * 4);
      line(g, [cx - 9 - s, cy - 5, cx - 5 - s, cy, cx - 9 - s, cy + 5]);
      line(g, [cx + 9 + s, cy - 5, cx + 5 + s, cy, cx + 9 + s, cy + 5]);
      line(g, [cx - 3, cy, cx + 3, cy]);
      break;
    }
    case 'dust': {
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4 + t * (0.2 + p);
        const r = 3 + ((i * 5) % 9) + p * 3;
        g.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r * 0.6), 1, 1);
      }
      break;
    }
    case 'hollowbox': {
      g.strokeRect(cx - 9, cy - 6, 18, 12);
      for (let i = 0; i < 3; i++) {
        const y = cy - 4 + i * 4;
        g.fillRect(cx - 6, y, Math.round(4 + p * 8), 1);
      }
      break;
    }
    case 'teeth': {
      for (let i = 0; i < 6; i++) {
        const x = cx - 9 + i * 3;
        line(g, [x, cy + 4, x + 1.5, cy - 3 - p * 2, x + 3, cy + 4]);
      }
      break;
    }
    case 'ring': {
      g.beginPath();
      g.arc(cx - 3, cy, 5, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(cx + 3, cy, 5, 0, Math.PI * 2);
      g.stroke();
      break;
    }
    case 'well': {
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.arc(cx, cy, 3 + i * 3 + Math.round(p * 2), 0, Math.PI * 2);
        g.stroke();
      }
      break;
    }
    case 'cavern': {
      g.beginPath();
      g.arc(cx, cy + 4, 9, Math.PI, 0);
      g.stroke();
      line(g, [cx - 9, cy + 4, cx - 9, cy + 7, cx + 9, cy + 7, cx + 9, cy + 4]);
      break;
    }
    case 'bowl': {
      for (let i = 0; i < 4; i++) {
        const x = cx - 9 + i * 6;
        g.beginPath();
        g.arc(x, cy - 2, 2.5, 0, Math.PI);
        g.stroke();
      }
      break;
    }
    case 'lung': {
      const s = Math.round(p * 4);
      for (const side of [-1, 1]) {
        g.beginPath();
        g.ellipse(cx + side * 5, cy + 1, 3 + s, 5 + s * 0.6, 0, 0, Math.PI * 2);
        g.stroke();
      }
      g.fillRect(cx - 1, cy - 7, 1, 5);
      break;
    }
    case 'gasp': {
      line(g, [cx - 10, cy + 5, cx - 4, cy - 6 - Math.round(p * 3), cx + 2, cy + 2, cx + 9, cy - 3]);
      g.fillRect(cx - 11, cy + 6, 21, 1);
      break;
    }
    case 'spine': {
      for (let i = 0; i < 4; i++) {
        const y = cy - 6 + i * 4;
        g.strokeRect(cx - 3 - (i % 2) + Math.round(breathe), y, 7, 2);
      }
      break;
    }
    case 'dice': {
      g.strokeRect(cx - 7, cy - 7, 14, 14);
      const on = [[-3, -3], [3, 3], [3, -3], [-3, 3]];
      for (let i = 0; i < 2 + Math.round(p * 2); i++) {
        g.fillRect(cx + on[i][0], cy + on[i][1], 1, 1);
      }
      break;
    }
    case 'eye': {
      g.beginPath();
      g.ellipse(cx, cy, 10, 5, 0, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(cx, cy, 2 + Math.round(p * 1.5), 0, Math.PI * 2);
      g.fill();
      break;
    }
    case 'mouth': {
      g.strokeRect(cx - 10, cy - 4, 20, 8);
      const gap = 1 + p * 4;
      for (let i = 1; i < 6; i++) {
        g.fillRect(cx - 10 + i * 3.3, cy - 4, 1, Math.round(gap));
        g.fillRect(cx - 10 + i * 3.3, cy + 4 - Math.round(gap), 1, Math.round(gap));
      }
      break;
    }
    case 'clock': {
      g.beginPath();
      g.arc(cx, cy, 7, 0, Math.PI * 2);
      g.stroke();
      const a = p > 0.02 ? t * 1.4 : Math.PI * 0.75;
      line(g, [cx, cy, cx + Math.cos(a) * 5, cy + Math.sin(a) * 5]);
      break;
    }
    default: {
      g.beginPath();
      g.arc(cx, cy, 6 + Math.round(p * 3), 0, Math.PI * 2);
      g.stroke();
      g.fillRect(cx - 1, cy - 1, 2, 2);
      break;
    }
  }
  g.globalAlpha = 1;
}
