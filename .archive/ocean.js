// The room is the ocean. A fixed canvas behind the rack: dithered depth,
// registration crosses, marine snow, one caustic, and a heavy vignette.

import { BAYER4, BAYER8 } from './dither.js';
import { getSettings, onSettings } from './settings.js';
import { isReduced } from './quality.js';
import { abyss, trench, slag, ash, audio, voidInk } from '../palette.js';

export function createOcean({ canvas, levels, getScroll }) {
  if (!canvas) return { tear() {}, stop() {} };
  const g = canvas.getContext('2d', { alpha: false });
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  let W = 1;
  let H = 1;
  let dpr = 1;
  let layer = null;
  let caustic = null;
  let snow = [];
  let raf = 0;
  let last = performance.now();
  let time = 0;
  let tearFrames = 0;
  let tearY = 0;
  let flashFrames = 0;
  let flashY = 0;
  let needsDraw = true;

  function buildStatic() {
    layer = document.createElement('canvas');
    layer.width = W;
    layer.height = H;
    const s = layer.getContext('2d');
    s.imageSmoothingEnabled = false;
    s.fillStyle = abyss();
    s.fillRect(0, 0, W, H);

    // Depth: an ordered ramp toward the trench, never a smooth gradient.
    s.fillStyle = trench();
    for (let y = 0; y < H; y += 2) {
      const cov = Math.pow(y / H, 1.55) * 0.55;
      for (let x = 0; x < W; x += 2) {
        if (BAYER8[(y >> 1) & 7][(x >> 1) & 7] / 64 < cov) s.fillRect(x, y, 2, 2);
      }
    }

    // Registration crosses, brutalist blueprint marks.
    s.fillStyle = slag();
    for (let y = 64; y < H; y += 128) {
      for (let x = 64; x < W; x += 128) {
        s.fillRect(x - 5, y, 11, 1);
        s.fillRect(x, y - 5, 1, 11);
      }
    }

    // Vignette: a Bayer falloff, dense at the frame, on the same 2px grid.
    s.fillStyle = voidInk();
    const cell = 2;
    for (let y = 0; y < H; y += cell) {
      for (let x = 0; x < W; x += cell) {
        const edge = Math.min(x, W - x, y, H - y) / 220;
        if (edge >= 1) continue;
        const cov = (1 - edge) * (1 - edge) * 0.9;
        if (BAYER4[(y / cell) & 3][(x / cell) & 3] / 16 < cov) s.fillRect(x, y, cell, cell);
      }
    }
  }

  function buildSnow() {
    snow = [];
    for (let i = 0; i < 110; i++) {
      snow.push({
        x: Math.random() * (W + 40),
        y: Math.random() * H,
        z: 0.25 + Math.random() * 0.75,
        drift: Math.random() * Math.PI * 2,
        size: Math.random() < 0.25 ? 2 : 1,
      });
    }
  }

  function buildCaustic() {
    // Built at the size it is painted, so its 2px cells stay 2px on screen
    // instead of being stretched from a thumbnail.
    const aw = Math.max(120, Math.round(W * 0.9));
    const ah = Math.max(70, Math.round(H * 0.55));
    const low = document.createElement('canvas');
    low.width = aw;
    low.height = ah;
    const l = low.getContext('2d');
    const grad = l.createRadialGradient(aw * 0.5, 0, 2, aw * 0.5, 0, ah * 1.15);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.3)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    l.fillStyle = grad;
    l.fillRect(0, 0, aw, ah);
    const data = l.getImageData(0, 0, aw, ah).data;
    const out = document.createElement('canvas');
    out.width = aw;
    out.height = ah;
    const o = out.getContext('2d');
    o.fillStyle = audio();
    for (let y = 0; y < ah; y += 2) {
      for (let x = 0; x < aw; x += 2) {
        const a = data[(y * aw + x) * 4 + 3] / 255;
        if (a > BAYER4[(y >> 1) & 3][(x >> 1) & 3] / 16) o.fillRect(x, y, 2, 2);
      }
    }
    return out;
  }

  function resize() {
    W = Math.max(1, window.innerWidth);
    H = Math.max(1, window.innerHeight);
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.imageSmoothingEnabled = false;
    buildStatic();
    buildSnow();
    caustic = buildCaustic();
    needsDraw = true;
  }

  function paint() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.imageSmoothingEnabled = false;
    g.drawImage(layer, 0, 0);

    const settings = getSettings();
    const motion = settings.backgroundMotion && !reduced;
    if (!motion) return;

    if (caustic && !isReduced()) {
      const x = Math.sin(time * 0.045) * W * 0.08 - W * 0.04;
      g.globalAlpha = 0.055;
      g.drawImage(caustic, x, -H * 0.08, caustic.width, caustic.height);
      g.globalAlpha = 1;
    }

    const scroll = getScroll ? getScroll() : { x: 0, y: 0 };
    const master = levels ? levels.master : 0;
    const count = isReduced() ? 30 : snow.length;
    for (let i = 0; i < count; i++) {
      const p = snow[i];
      const px = (((p.x - scroll.x * 0.3) % (W + 40)) + W + 40) % (W + 40) - 20;
      const py = (((p.y - scroll.y * 0.3) % (H + 20)) + H + 20) % (H + 20) - 10;
      g.globalAlpha = 0.14 + p.z * 0.18;
      g.fillStyle = ash();
      g.fillRect(Math.round(px), Math.round(py), p.size, p.size);
    }
    g.globalAlpha = 1;
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (document.hidden) return;
    time += dt;

    const settings = getSettings();
    const motion = settings.backgroundMotion && !reduced;
    if (motion) {
      const master = levels ? levels.master : 0;
      for (const p of snow) {
        p.y += (5 + p.z * 9 + master * 28) * dt;
        p.x += Math.sin(time * 0.35 + p.drift) * (2 + p.z * 4) * dt;
        if (p.y > H + 12) {
          p.y = -12;
          p.x = Math.random() * (W + 40);
        }
      }
      if (tearFrames <= 0) needsDraw = true;
    }

    if (flashFrames > 0) {
      // Reduced motion gets the tear's information without the displacement:
      // one frame of a hard light line where the tear would have been.
      paint();
      g.fillStyle = '#e8e2d0';
      g.globalAlpha = 0.34;
      g.fillRect(0, flashY, W, 2);
      g.globalAlpha = 1;
      flashFrames -= 1;
    } else if (tearFrames > 0) {
      paint();
      const stripH = Math.max(6, Math.round(H * 0.02));
      const offset = Math.round((Math.random() * 2 - 1) * 48);
      g.drawImage(layer, 0, tearY, W, stripH, offset, tearY, W, stripH);
      tearFrames -= 1;
    } else if (needsDraw) {
      paint();
      needsDraw = false;
    }
  }

  function tear() {
    if (isReduced()) return;
    const y = Math.round(H * (0.12 + Math.random() * 0.55));
    if (reduced) {
      flashY = y;
      flashFrames = 1;
      needsDraw = true;
      return;
    }
    tearY = y;
    tearFrames = 3;
  }

  resize();
  window.addEventListener('resize', resize);
  const offSettings = onSettings(() => { needsDraw = true; });
  raf = requestAnimationFrame(frame);

  return {
    tear,
    stop() {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      offSettings();
    },
  };
}
