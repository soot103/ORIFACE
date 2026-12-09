// Cables: verlet ropes with an opaque jacket and signal-coloured light.
// Drag from hole to hole, drop onto a knob, or click one hole then another.
// Cables draw above the panels; panels rise only while a cable is being dragged.

import { Rope } from '../fx/cablePhysics.js';
import { ditherPattern } from '../fx/dither.js';
import { getSettings, onSettings } from '../fx/settings.js';
import { isReduced, sampleFrame } from '../fx/quality.js';
import { portKind, portTone } from '../fx/signal.js';
import { glow, silt, bone, abyss, bright, mix } from '../palette.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const LIGHT_PX = 420;

export function createCables({ engine, svg, world, canvas, anchor, jackEl }) {
  let selected = null;
  let pending = null;
  let armed = null;
  let lastDragAt = 0;
  let hud = null;
  let dirty = true;
  let raf = 0;
  let last = performance.now();
  // The only camera value: the world's viewport origin. Draw translates by
  // this, and any change to it (scroll, bar reflow, the room-in animation)
  // wakes the canvas even when every cable is asleep.
  const origin = { left: 0, top: 0 };
  const views = new Map();
  const dropping = [];

  const bounds = () => ({ w: world.offsetWidth || 2600, h: world.offsetHeight || 1600 });
  const worldPoint = (e) => {
    const box = world.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const endpoint = (mod, port) => (port.charAt(0) === '#'
    ? anchor(mod, 'mod', port.slice(1))
    : anchor(mod, 'in', port));

  const offSettings = onSettings(() => { dirty = true; });

  // Panels rise above the cable layer only while a cable is being dragged, so
  // a target panel can receive the plug. At rest no hover or focus may raise a
  // panel, because that would hide the cables. A covered jack is still
  // reachable through the pointer-down fallback on the SVG path.
  let lifted = null;
  function liftFor(e) {
    if (!pending) {
      dropLift();
      return;
    }
    const els = document.elementsFromPoint(e.clientX, e.clientY);
    let organ = null;
    for (const el of els) {
      const found = el.closest && el.closest('.organ');
      if (found) { organ = found; break; }
    }
    if (organ === lifted) return;
    dropLift();
    lifted = organ;
    if (lifted) lifted.classList.add('lift');
  }
  function dropLift() {
    if (lifted) lifted.classList.remove('lift');
    lifted = null;
  }
  window.addEventListener('pointermove', liftFor, { passive: true });
  window.addEventListener('blur', dropLift);

  // ------------------------------------------------------------------ canvas

  let ctx = null;
  let dpr = 1;
  function sizeCanvas() {
    if (!canvas) return;
    // A viewport-sized surface, not the whole 2600x1600 room: only what can be
    // seen is cleared and painted. 1.5 DPR keeps the jacket crisp without
    // outgrowing a single GPU texture on a large display.
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(window.innerWidth * dpr));
    const h = Math.max(1, Math.round(window.innerHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dirty = true;
  }
  sizeCanvas();
  window.addEventListener('resize', sizeCanvas);

  // -------------------------------------------------------------------- views

  function newView(cable, from, to) {
    const src = engine.modules.get(cable.a);
    const tone = portTone(src && src.type, cable.pa);
    const color = glow(tone);
    const rope = new Rope(from.x, from.y, to.x, to.y, { bounds: bounds() });
    const view = {
      id: cable.id,
      cable,
      rope,
      tone,
      color,
      jacket: mix(silt(), color, 0.25),
      from,
      to,
      bright: new Float32Array(rope.N - 1),
      path: null,
      lastFlash: 0,
      age: 0,
    };
    setLeads(view);
    return view;
  }

  function setLeads(view) {
    const a = view.from;
    const b = view.to;
    view.rope.leadA = { x: a.x + (a.side || 1) * 13, y: a.y + 9 };
    view.rope.leadB = { x: b.x + (b.side || -1) * 13, y: b.y + 9 };
  }

  function sync() {
    const b = bounds();
    svg.setAttribute('viewBox', `0 0 ${b.w} ${b.h}`);
    svg.setAttribute('width', b.w);
    svg.setAttribute('height', b.h);

    const wanted = new Set();
    for (const cable of engine.cables.values()) {
      wanted.add(cable.id);
      const from = anchor(cable.a, 'out', cable.pa);
      const to = endpoint(cable.b, cable.pb);
      if (!from || !to) continue;
      let view = views.get(cable.id);
      if (!view) {
        view = newView(cable, from, to);
        views.set(cable.id, view);
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('class', 'cable cable-hit');
        p.setAttribute('data-id', cable.id);
        svg.appendChild(p);
        view.path = p;
      } else {
        const src = engine.modules.get(cable.a);
        view.tone = portTone(src && src.type, cable.pa);
        view.color = glow(view.tone);
        view.jacket = mix(silt(), view.color, 0.25);
        view.from = from;
        view.to = to;
        view.rope.setPin('a', from.x, from.y);
        view.rope.setPin('b', to.x, to.y);
        setLeads(view);
      }
      view.cable = cable;
      view.path.setAttribute('d', view.rope.pathD());
      if (selected === cable.id) view.path.classList.add('sel');
      else view.path.classList.remove('sel');
    }

    for (const [id, view] of views) {
      if (wanted.has(id)) continue;
      view.path.remove();
      views.delete(id);
    }

    paintHud();
    dirty = true;
  }

  function render() {
    sync();
  }

  // --------------------------------------------------------------------- hud

  function ensureHud() {
    if (hud) return hud;
    hud = document.createElement('div');
    hud.className = 'cable-hud';
    hud.innerHTML = '<span class="hud-depth"></span><span class="hud-hint">SCROLL TO SET DEPTH<br>DELETE TO REMOVE</span>';
    const host = document.getElementById('rack') || world;
    host.appendChild(hud);
    return hud;
  }

  let hudDepth = '';
  let hudX = -1;
  let hudY = -1;
  function paintHud() {
    if (!selected) {
      if (hud) hud.style.display = 'none';
      return;
    }
    const cable = engine.cables.get(selected);
    if (!cable) {
      selected = null;
      if (hud) hud.style.display = 'none';
      return;
    }
    const view = views.get(selected);
    const box = ensureHud();
    box.style.display = 'flex';
    const depth = `DEPTH ${cable.depth.toFixed(2)}`;
    if (depth !== hudDepth) {
      box.querySelector('.hud-depth').textContent = depth;
      hudDepth = depth;
    }
    if (view) {
      const i = Math.floor(view.rope.N / 2);
      const x = Math.round(view.rope.x(i));
      const y = Math.round(view.rope.y(i));
      if (x !== hudX || y !== hudY) {
        box.style.left = `${x}px`;
        box.style.top = `${y}px`;
        hudX = x;
        hudY = y;
      }
    }
  }

  function paintArmed() {
    for (const el of world.querySelectorAll('.jack.armed')) el.classList.remove('armed');
    if (!armed) return;
    const el = world.querySelector(
      `.jack[data-mod="${armed.mod}"][data-dir="${armed.dir}"][data-port="${armed.port}"]`,
    );
    if (el) el.classList.add('armed');
  }

  function clearHover() {
    for (const el of world.querySelectorAll('.jack.open, .jack.flinch')) {
      el.classList.remove('open', 'flinch');
    }
  }

  // ------------------------------------------------------------------ lights

  function computeLight(view, t, settings) {
    const rope = view.rope;
    const N = rope.N;
    const out = view.bright;
    const light = settings.cableLight;
    const speed = LIGHT_PX * settings.lightSpeed;
    if (light <= 0) {
      out.fill(0);
      return;
    }
    if (view.cable.kind === 'event') {
      out.fill(0);
      const pulses = view.cable.pulses;
      if (!pulses || !pulses.length) return;
      for (let p = 0; p < pulses.length; p++) {
        const head = speed * (t - pulses[p] / 1000);
        if (head < 0) continue;
        for (let i = 0; i < N - 1; i++) {
          const s = (i + 0.5) * rope.seg;
          if (s > head) break;
          const d = head - s;
          const tail = Math.exp(-d / 90);
          const core = d < 9 ? 0.55 : 0;
          const b = (tail * 0.85 + core) * light;
          if (b > out[i]) out[i] = Math.min(1, b);
        }
      }
    } else {
      const raw = view.cable.activity || 0;
      if (raw < 0.01) {
        out.fill(0);
        return;
      }
      // Perceptual lift, per §7.3: pow(level, 0.6) before the strength.
      const level = Math.pow(raw, 0.6);
      for (let i = 0; i < N - 1; i++) {
        const s = (i + 0.5) * rope.seg;
        const wave = 0.7 + 0.3 * (0.5 + 0.5 * Math.cos(((s - speed * t) / 60) * Math.PI * 2));
        out[i] = Math.min(1, level * wave * light);
      }
    }
  }

  function runsOf(view) {
    const out = view.bright;
    const runs = [];
    let start = -1;
    let bucket = 0;
    for (let i = 0; i < out.length; i++) {
      const b = out[i];
      const next = b < 0.05 ? 0 : Math.min(5, Math.ceil(b * 5));
      if (next !== bucket) {
        if (bucket > 0 && start >= 0) runs.push({ from: start, to: i, bucket });
        start = i;
        bucket = next;
      }
    }
    if (bucket > 0 && start >= 0) runs.push({ from: start, to: out.length, bucket });
    return runs;
  }

  function strokeRun(c, rope, from, to, color, width, alpha, fade = 1) {
    if (to - from < 0.5) return;
    c.strokeStyle = color;
    c.lineWidth = width;
    c.globalAlpha = alpha * fade;
    c.beginPath();
    c.moveTo(rope.x(from), rope.y(from));
    for (let i = from + 1; i <= to; i++) c.lineTo(rope.x(i), rope.y(i));
    c.stroke();
    c.globalAlpha = 1;
  }

  // -------------------------------------------------------------------- draw

  function drawPlug(c, x, y, angle, light, fade = 1) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    // A rigid bone head with a dark tip, drawn last so it sits on the jacket.
    c.globalAlpha = fade;
    c.fillStyle = bone();
    c.fillRect(-7, -7, 14, 14);
    c.fillStyle = abyss();
    c.fillRect(2, -3, 5, 6);
    if (light > 0.05) {
      c.globalAlpha = Math.min(1, light) * fade;
      c.fillStyle = bright();
      c.fillRect(-2, -1, 3, 2);
    }
    c.globalAlpha = 1;
    c.restore();
  }

  function readOrigin() {
    const box = world.getBoundingClientRect();
    if (box.left !== origin.left || box.top !== origin.top) {
      origin.left = box.left;
      origin.top = box.top;
      dirty = true;
    }
    return origin;
  }

  function draw(t) {
    if (!ctx) return;
    const settings = getSettings();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    // The canvas is fixed to the viewport while the ropes live in world
    // coordinates. Add the world's viewport origin, never subtract it.
    ctx.translate(origin.left, origin.top);

    const all = [...views.values()];
    for (const d of dropping) all.push(d);

    // Compute every light before drawing anything, so the halo pass is exact.
    for (const view of all) computeLight(view, t, settings);

    // 1. halo: ordered-dither band, only around light.
    if (settings.halo && !isReduced()) {
      for (const view of all) {
        const runs = runsOf(view);
        if (!runs.length) continue;
        const pattern = ditherPattern(ctx, view.color, 0.5, 2);
        ctx.strokeStyle = pattern;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const run of runs) {
          ctx.globalAlpha = Math.min(0.7, (run.bucket / 5) * 0.55) * (view.fade ?? 1);
          ctx.lineWidth = 18;
          ctx.beginPath();
          ctx.moveTo(view.rope.x(run.from), view.rope.y(run.from));
          for (let i = run.from + 1; i <= run.to; i++) ctx.lineTo(view.rope.x(i), view.rope.y(i));
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }

    // 2. jacket: solid and always visible, lit or not.
    for (const view of all) {
      const fade = view.fade ?? 1;
      strokeRun(ctx, view.rope, 0, view.rope.N - 1, view.jacket, 6, 1, fade);
      // a one-pixel upper highlight, so the jacket reads as round
      ctx.save();
      ctx.translate(0, -1);
      strokeRun(ctx, view.rope, 0, view.rope.N - 1, mix(view.jacket, bone(), 0.32), 1.2, 0.55, fade);
      ctx.restore();
    }

    // 3. light: per-segment brightness on top of the jacket.
    for (const view of all) {
      const runs = runsOf(view);
      if (!runs.length) continue;
      for (const run of runs) {
        const alpha = view.cable.kind === 'event'
          ? Math.min(1, run.bucket / 5)
          : Math.min(1, 0.25 + (run.bucket / 5) * 0.75);
        strokeRun(ctx, view.rope, run.from, run.to, view.color, 3, alpha * (view.fade ?? 1));
        if (view.cable.kind === 'event' && run.bucket >= 5) {
          strokeRun(ctx, view.rope, run.from, run.to, bright(), 1.2, 0.7 * (view.fade ?? 1));
        }
      }
    }

    // 4. selection: a bone dashed line over the cable.
    const sel = views.get(selected);
    if (sel) {
      ctx.save();
      ctx.setLineDash([6, 4]);
      strokeRun(ctx, sel.rope, 0, sel.rope.N - 1, bone(), 2, 0.85);
      ctx.restore();
    }

    // 5. plugs
    for (const view of all) {
      const rope = view.rope;
      const a = Math.atan2(rope.y(1) - rope.y(0), rope.x(1) - rope.x(0));
      const z = Math.atan2(rope.y(rope.N - 1) - rope.y(rope.N - 2), rope.x(rope.N - 1) - rope.x(rope.N - 2));
      const light = view.bright.length ? Math.max(...view.bright) : 0;
      const fade = view.fade ?? 1;
      drawPlug(ctx, rope.x(0), rope.y(0), a, light, fade);
      drawPlug(ctx, rope.x(rope.N - 1), rope.y(rope.N - 1), z, light, fade);
    }

    // 6. arrival flashes on input rings
    for (const view of views.values()) {
      if (view.cable.kind !== 'event' || !view.cable.pulses || !view.cable.pulses.length) continue;
      const rope = view.rope;
      const speed = LIGHT_PX * settings.lightSpeed;
      for (const p of view.cable.pulses) {
        const head = speed * (t - p / 1000);
        if (head < rope.rest || head > rope.rest + 45) continue;
        if (t - view.lastFlash < 0.18) continue;
        view.lastFlash = t;
        if (jackEl) {
          const el = jackEl(view.cable.b, view.cable.pb);
          if (el) {
            el.classList.add('arrival');
            setTimeout(() => el.classList.remove('arrival'), 140);
          }
        }
      }
    }

    if (pending) {
      const rope = pending.rope;
      strokeRun(ctx, rope, 0, rope.N - 1, mix(silt(), bone(), 0.35), 6, 0.9);
      const a = Math.atan2(rope.y(1) - rope.y(0), rope.x(1) - rope.x(0));
      const z = Math.atan2(rope.y(rope.N - 1) - rope.y(rope.N - 2), rope.x(rope.N - 1) - rope.x(rope.N - 2));
      drawPlug(ctx, rope.x(0), rope.y(0), a, 0);
      drawPlug(ctx, rope.x(rope.N - 1), rope.y(rope.N - 1), z, 0);
    }
  }

  // -------------------------------------------------------------------- loop

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    sampleFrame(dt * 1000);
    if (document.hidden) return;

    readOrigin();

    let moved = false;
    for (const view of views.values()) {
      const rope = view.rope;
      if (rope.step(dt)) {
        moved = true;
        if (view.path) view.path.setAttribute('d', rope.pathD());
      }
    }
    for (const view of dropping) {
      view.rope.step(dt);
      view.age += dt;
      view.fade = Math.max(0, 1 - view.age / 0.4);
      moved = true;
    }
    for (let i = dropping.length - 1; i >= 0; i--) {
      if (dropping[i].fade <= 0) dropping.splice(i, 1);
    }

    if (pending) {
      pending.rope.step(dt);
      moved = true;
    }

    // Any lit cable animates every frame; while it does, redraw.
    let lit = false;
    for (const cable of engine.cables.values()) {
      if ((cable.activity || 0) > 0.01 || (cable.pulses && cable.pulses.length)) {
        lit = true;
        break;
      }
    }
    if (moved || lit || dirty || pending || dropping.length) {
      draw(now / 1000);
      dirty = false;
      paintHud();
    }
  }
  raf = requestAnimationFrame(frame);

  // ------------------------------------------------------------ interaction

  function select(id) {
    selected = id;
    sync();
    dirty = true;
  }

  /** Explicit redraw after a programmatic camera change; also a test seam. */
  function drawNow() {
    readOrigin();
    draw(performance.now() / 1000);
    return { left: origin.left, top: origin.top };
  }

  /** Remove a cable through the same physical drop as pulling its plug. */
  function drop(id) {
    const cable = engine.cables.get(id);
    if (!cable) return;
    const view = views.get(id);
    engine.removeCable(id);
    if (!view) return;
    if (view.path) {
      view.path.remove();
      view.path = null;
    }
    view.rope.unpin('a');
    view.rope.unpin('b');
    view.cable = { kind: 'continuous', activity: 0, pulses: [] };
    view.fade = 1;
    view.age = 0;
    dropping.push(view);
    selected = null;
    dirty = true;
  }

  function link(from, to) {
    if (!from || !to || from.dir === to.dir) return null;
    if (from.dir === 'out') return engine.connect(from.mod, from.port, to.mod, to.port, 1);
    return engine.connect(to.mod, to.port, from.mod, from.port, 1);
  }

  function arm(mod, dir, port) {
    if (armed && armed.mod === mod && armed.dir === dir && armed.port === port) {
      armed = null;
      paintArmed();
      return;
    }
    if (armed && armed.dir !== dir) {
      const from = armed;
      armed = null;
      link(from, { mod, dir, port });
      paintArmed();
      return;
    }
    armed = { mod, dir, port };
    paintArmed();
  }

  function clickJack(mod, dir, port) {
    if (performance.now() - lastDragAt < 220) return;
    arm(mod, dir, port);
  }

  svg.addEventListener('pointerdown', (e) => {
    const path = e.target.closest('.cable, .cable-hit');
    // A path over a jack normally wins the hit test. Route any pointer type to
    // the covered jack so it remains clickable without a hover lift.
    if (path) {
      const under = document.elementsFromPoint(e.clientX, e.clientY)
        .find((el) => el.closest && el.closest('.jack'));
      if (under) {
        const jack = under.closest('.jack');
        beginDrag(jack.dataset.mod, jack.dataset.dir, jack.dataset.port, e);
        return;
      }
    }
    if (path) {
      e.preventDefault();
      e.stopPropagation();
      select(path.dataset.id);
    } else {
      select(null);
    }
  });

  svg.addEventListener('wheel', (e) => {
    if (!selected || !e.target.closest || !e.target.closest('.cable, .cable-hit')) return;
    const cable = engine.cables.get(selected);
    if (!cable) return;
    e.preventDefault();
    const step = e.shiftKey ? 0.01 : 0.05;
    engine.setDepth(selected, Math.max(0, Math.min(2, cable.depth + (e.deltaY > 0 ? -step : step))));
    paintHud();
  }, { passive: false });

  function beginDrag(mod, dir, port, ev) {
    ev.preventDefault();
    ev.stopPropagation();
    select(null);
    const p = worldPoint(ev);
    const from = anchor(mod, dir, port);
    if (!from) return;
    // Pulling an occupied hole pulls its plug. An input keeps its source end
    // in hand; an output with one cable keeps the input end. A busy output is
    // ambiguous, so it starts a new cable instead.
    let occupied = null;
    if (dir === 'in') {
      occupied = [...engine.cables.values()].find((c) => c.b === mod && c.pb === port) || null;
    } else {
      const leaving = [...engine.cables.values()].filter((c) => c.a === mod && c.pa === port);
      if (leaving.length === 1) occupied = leaving[0];
    }
    const rope = new Rope(from.x, from.y, p.x, p.y, { bounds: bounds() });
    rope.leadA = { x: from.x + (from.side || 1) * 13, y: from.y + 9 };
    pending = {
      mod, dir, port, from, rope, x: p.x, y: p.y,
      bright: new Float32Array(rope.N - 1),
      cable: { kind: 'continuous', activity: 0, pulses: [] },
      color: bone(),
      jacket: mix(silt(), bone(), 0.35),
      fade: 1,
      age: 0,
      occupied,
      rewire: null,
      depth: occupied ? occupied.depth : 1,
    };
    document.body.classList.add('sewing');
    dirty = true;

    const startX = ev.clientX;
    const startY = ev.clientY;

    const move = (e) => {
      if (!pending) return;
      const w = worldPoint(e);
      pending.x = w.x;
      pending.y = w.y;
      const travelled = Math.hypot(e.clientX - startX, e.clientY - startY);
      if (pending.occupied && travelled > 5) {
        const cable = pending.occupied;
        const wasInput = pending.dir === 'in';
        const held = wasInput
          ? { mod: cable.a, dir: 'out', port: cable.pa, at: anchor(cable.a, 'out', cable.pa) }
          : { mod: cable.b, dir: 'in', port: cable.pb, at: endpoint(cable.b, cable.pb) };
        const heldInst = engine.modules.get(held.mod);
        pending.occupied = null;
        engine.removeCable(cable.id);
        if (heldInst && held.at) {
          const tone = portTone(heldInst.type, held.port);
          const color = glow(tone);
          const rope = new Rope(held.at.x, held.at.y, w.x, w.y, { bounds: bounds() });
          pending.rope = rope;
          pending.from = held.at;
          pending.mod = held.mod;
          pending.dir = held.dir;
          pending.port = held.port;
          pending.rewire = true;
          pending.tone = tone;
          pending.color = color;
          pending.jacket = mix(silt(), color, 0.25);
          pending.cable = { kind: 'continuous', activity: 0, pulses: [] };
          pending.bright = new Float32Array(rope.N - 1);
        }
      }
      pending.rope.setPin('b', w.x, w.y);
      clearHover();
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const jack = el && el.closest ? el.closest('.jack') : null;
      const knob = el && el.closest ? el.closest('.knob[data-mod]') : null;
      if (jack) {
        const compatible = jack.dataset.dir && jack.dataset.dir !== dir;
        jack.classList.add(compatible ? 'open' : 'flinch');
      }
      if (knob && dir === 'out') knob.classList.add('open');
      dirty = true;
    };
    const up = (e) => {
      document.body.classList.remove('sewing');
      clearHover();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const start = pending;
      pending = null;
      lastDragAt = performance.now();
      const moved = Math.hypot(e.clientX - startX, e.clientY - startY);
      const knob = el && el.closest ? el.closest('.knob[data-mod]') : null;
      const jack = el && el.closest ? el.closest('.jack') : null;

      let settled = false;
      if (start && knob && start.dir === 'out') {
        engine.connect(start.mod, start.port, knob.dataset.mod, `#${knob.dataset.knob}`, start.depth || 1);
        settled = true;
      } else if (start && jack && jack.dataset.dir && jack.dataset.dir !== start.dir) {
        if (start.dir === 'out') {
          engine.connect(start.mod, start.port, jack.dataset.mod, jack.dataset.port, start.depth || 1);
        } else {
          link(start, { mod: jack.dataset.mod, dir: jack.dataset.dir, port: jack.dataset.port });
        }
        settled = true;
      } else if (start && moved < 5) {
        arm(start.mod, start.dir, start.port);
        settled = true;
      }
      if (!settled && start) {
        // A failed drop: the plug falls and the cable fades out.
        start.rope.unpin('b');
        start.fade = 1;
        start.age = 0;
        dropping.push(start);
      }
      dropLift();
      dirty = true;
      sync();
    };
    const cancel = () => {
      document.body.classList.remove('sewing');
      clearHover();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      const start = pending;
      pending = null;
      // An occupied jack was never detached, so its cable is still intact.
      if (start && !start.occupied) {
        start.rope.unpin('b');
        start.fade = 1;
        start.age = 0;
        dropping.push(start);
      }
      dropLift();
      dirty = true;
      sync();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    dirty = true;
  }

  return {
    render,
    beginDrag,
    clickJack,
    select,
    drop,
    drawNow,
    get selected() { return selected; },
    get armed() { return armed; },
    clearSelection() { select(null); },
    clearArm() { armed = null; paintArmed(); },
    stop() {
      cancelAnimationFrame(raf);
      offSettings();
      dropLift();
      window.removeEventListener('resize', sizeCanvas);
      window.removeEventListener('pointermove', liftFor);
      window.removeEventListener('blur', dropLift);
    },
  };
}
