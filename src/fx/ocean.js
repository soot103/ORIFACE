// The room is the ocean. A fixed canvas behind the rack: dithered depth,
// registration crosses, drifting jellyfish, marine snow, one caustic, and a
// heavy vignette.

import { BAYER4, BAYER8 } from './dither.js';
import { getSettings, onSettings } from './settings.js';
import { isReduced } from './quality.js';
import { abyss, trench, slag, ash, bone, audio, cv, gate, seq, voidInk } from '../palette.js';

// The jellyfish wear the signal colours the modules already use, so the room
// and the rack speak one language. Each one is a soft mass of one colour.
const JELLY_TONES = [audio, cv, gate, seq];
// How many float in the room. Many and faint, so the colour is spread over
// the whole room instead of sitting in a few bright spots.
const JELLY_COUNT = 34;
// The soft edge is made by drawing the same mass a few times, each a little
// larger and fainter. This is a blur made of dithered layers, not a filter.
const JELLY_LAYERS = 4;

export function createOcean({ canvas, levels, getScroll }) {
  if (!canvas) return { tear() {}, stop() {} };
  const g = canvas.getContext('2d', { alpha: false });
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  let W = 1;
  let H = 1;
  let dpr = 1;
  let layer = null;
  let caustic = null;
  let jellies = [];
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

  /**
   * One jellyfish, baked at the size it is painted: a soft mass of one colour,
   * dithered in three ordered steps. The bell is a little wider than it is
   * tall, and the edge fades through the steps, so it reads as a glowing body
   * and not a disc. Nothing is blurred: every soft edge is a Bayer threshold.
   */
  function bakeJelly(r, color) {
    // The canvas holds the largest layer; the smaller ones sit inside it.
    const pad = 1 + (JELLY_LAYERS - 1) * 0.28;
    const w = Math.round(r * 2 * pad);
    const h = Math.round(r * 1.6 * pad);
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const o = out.getContext('2d');
    o.fillStyle = color;
    // Each layer is a soft mass with a smooth falloff, dithered against the
    // Bayer matrix. Layers are added from the outside in, so the middle is
    // dense and the edge fades away with no hard ring.
    for (let layer = 0; layer < JELLY_LAYERS; layer++) {
      const k = 1 - layer * 0.28;
      const lw = w * k;
      const lh = h * k;
      const ox = (w - lw) / 2;
      const oy = (h - lh) / 2;
      o.globalAlpha = 0.22 + layer * 0.1;
      for (let y = 0; y < lh; y += 2) {
        for (let x = 0; x < lw; x += 2) {
          const dx = (x - lw / 2) / (lw / 2);
          const dy = (y - lh / 2) / (lh / 2);
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d >= 1) continue;
          // A smooth falloff, so the mass has no edge at all.
          const level = Math.pow(1 - d, 1.6);
          const bayer = BAYER8[((y + oy) >> 1) & 7][((x + ox) >> 1) & 7] / 64;
          if (level > bayer) o.fillRect(x + ox, y + oy, 2, 2);
        }
      }
    }
    return out;
  }

  function buildJellies() {
    jellies = [];
    for (let i = 0; i < JELLY_COUNT; i++) {
      jellies.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 1,
        // A random depth, 0 (far) to 1 (near). Everything else follows from
        // it: size, strength, speed and how much the scroll moves it.
        depth: Math.random(),
        color: JELLY_TONES[i % JELLY_TONES.length](),
        img: null,
        // The life of one appearance: it grows in, holds, then fades away.
        // After that it waits, then comes back somewhere new.
        life: 0,
        span: 0,
        wait: 0,
      });
      // The room starts as water alone: each one appears at its own time.
      respawn(jellies[i], Math.random() * 26);
    }
  }

  /**
   * Start one appearance. The jellyfish takes a new place, a new size, a new
   * speed and a new length of life, so no two appearances look the same.
   */
  function respawn(j, wait) {
    const span = Math.min(W, H);
    // A new depth for each appearance, so the room never settles into layers.
    j.depth = Math.random();
    const d = j.depth;
    j.x = Math.random() * W;
    j.y = H * (0.15 + Math.random() * 0.85);
    // Distance reads in four ways at once:
    //  - a far one is smaller and fainter,
    //  - a far one rises and sways more slowly,
    //  - a far one moves less when the room is scrolled (parallax),
    //  - a far one is drawn first, so a near one passes in front of it.
    j.rise = (3 + Math.random() * 12) * (0.35 + d * 1.3);
    j.sway = (0.15 + Math.random() * 0.4) * (0.5 + d * 0.9);
    j.swayAmp = (6 + Math.random() * 22) * (0.4 + d * 1.1);
    j.pulse = (0.3 + Math.random() * 0.7) * (0.6 + d * 0.8);
    j.seed = Math.random() * Math.PI * 2;
    j.fade = 0.08 + Math.random() * 0.12;
    j.alpha = (0.07 + Math.random() * 0.12) * (0.45 + d * 0.9);
    // How much the scroll moves it: a near one moves almost with the room, a
    // far one hardly at all. This is the parallax.
    j.parallax = 0.08 + d * 0.5;
    // A new size needs a new baked mass; the colour stays its own.
    const r = Math.round(span * (0.1 + Math.random() * 0.16) * (0.5 + d * 0.9));
    if (!j.img || Math.abs(j.r - r) > span * 0.02) {
      j.r = r;
      j.img = bakeJelly(r, j.color);
    }
    j.life = 0;
    // An appearance lasts 8 to 20 seconds, then the room is quiet again.
    j.span = 8 + Math.random() * 12;
    j.wait = wait;
    // A random lift in brightness, at a random moment of its life. It is a
    // small lift, and it comes and goes smoothly, so it never flashes.
    j.liftAt = 0.25 + Math.random() * 0.45;
    j.liftWidth = 0.06 + Math.random() * 0.1;
    j.liftAmount = 0.12 + Math.random() * 0.22;
    // Just before it goes, it softens: the mass spreads wider and fainter.
    j.soften = 0.5 + Math.random() * 0.5;
  }

  /**
   * How much the mass spreads out right before it goes, 0 to 1. It stays 0
   * until the last part of the life, then rises smoothly to 1 at the end.
   */
  function softness(j) {
    if (j.wait > 0) return 0;
    const t = j.life / j.span;
    if (t <= 0.6) return 0;
    const v = (t - 0.6) / 0.4;
    return v * v * (3 - 2 * v) * j.soften;
  }

  /**
   * How strong one appearance is right now, 0 to 1. It grows in over the first
   * fifth, holds, then fades out over the last two fifths. The curve is smooth,
   * so nothing pops in or out.
   */
  function presence(j) {
    if (j.wait > 0) return 0;
    const t = j.life / j.span;
    if (t >= 1) return 0;
    const rise = Math.min(1, t / 0.2);
    const fall = Math.min(1, (1 - t) / 0.4);
    const ease = (v) => v * v * (3 - 2 * v);
    // A small, smooth lift at a random moment: a bell-shaped bump.
    const d = (t - j.liftAt) / j.liftWidth;
    const lift = Math.exp(-d * d) * j.liftAmount;
    return Math.min(1, ease(rise) * ease(fall) * (1 + lift));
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
    buildJellies();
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

    // Jellyfish under the grid. Each is a cached dithered mass, drawn at a
    // fractional position so the drift is smooth, and stretched a little by
    // its own slow pulse so the bell breathes. The whole set is a soft glow.
    // Far ones are drawn first, so near ones pass in front of them.
    const scroll = getScroll ? getScroll() : { x: 0, y: 0 };
    const ordered = [...jellies].sort((a, b) => a.depth - b.depth);
    for (const j of ordered) {
      const here = presence(j);
      if (here <= 0.002) continue;
      const beat = Math.sin(time * j.pulse + j.seed);
      // It grows a little as it arrives and shrinks a little as it goes.
      const grow = 0.7 + here * 0.3;
      // Right before it dies, the mass spreads out and thins: the same colour
      // over more water, so it goes soft instead of switching off.
      const soft = softness(j);
      const spread = 1 + soft * 0.9;
      const w = j.img.width * grow * spread * (1 + beat * 0.08);
      const h = j.img.height * grow * spread * (1 - beat * 0.08);
      // The scroll moves a near one more than a far one: that is the sense of
      // distance. The sway is added on top, so it stays smooth.
      const x = j.x - scroll.x * j.parallax + Math.sin(time * j.sway + j.seed) * j.swayAmp - w / 2;
      const y = j.y - scroll.y * j.parallax - h / 2;
      const breathe = 0.5 + 0.5 * Math.sin(time * j.fade + j.seed * 0.7);
      g.globalAlpha = j.alpha * here * (0.6 + breathe * 0.4) * (1 - soft * 0.65);
      g.drawImage(j.img, x, y, w, h);
    }
    g.globalAlpha = 1;

    if (caustic && !isReduced()) {
      const x = Math.sin(time * 0.045) * W * 0.08 - W * 0.04;
      g.globalAlpha = 0.055;
      g.drawImage(caustic, x, -H * 0.08, caustic.width, caustic.height);
      g.globalAlpha = 1;
    }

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
      // Each jellyfish lives its appearance, then waits, then returns.
      for (const j of jellies) {
        if (j.wait > 0) {
          j.wait -= dt;
          if (j.wait <= 0) respawn(j, 0);
          continue;
        }
        j.life += dt;
        j.y -= j.rise * dt;
        if (j.life >= j.span) {
          // Gone. The room is water again until it comes back.
          respawn(j, 3 + Math.random() * 22);
        }
      }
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
      g.fillStyle = bone();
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
