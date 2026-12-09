// The room: concrete slabs on an 8px grid, holes on their edges, ropes between.
// Cables are drawn on their own canvas above the panels; this file owns the
// panels, the jacks, the controls and the anchors the ropes are pinned to.

import { ORGAN_DEFS } from '../audio/organs/index.js';
import { createParam } from './knob.js';
import { createCables } from './cables.js';
import { drawGlyph } from './glyph.js';
import { LIMITS } from '../audio/engine.js';
import { clockPatched, syncActive } from '../audio/sync.js';
import { moduleTint, portTone } from '../fx/signal.js';
import { glow } from '../palette.js';
import { ditherTile } from '../fx/dither.js';

const PANEL_MIN = 248;

export function createRack({ engine, onFrame }) {
  const rackEl = document.getElementById('rack');
  const worldEl = document.getElementById('world');
  const svg = document.getElementById('wire-layer');

  // The cable canvas is created here if the shell did not provide one, so the
  // tests' minimal page can mount the same rack.
  let canvas = document.getElementById('cable-canvas');
  if (!canvas && rackEl) {
    canvas = document.createElement('canvas');
    canvas.id = 'cable-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    rackEl.appendChild(canvas);
  }

  const jacks = new Map();
  const ui = new Map();
  const tiles = new Map();
  let z = 10;
  let rafId = 0;

  function sigTile(color) {
    if (!tiles.has(color)) tiles.set(color, `url("${ditherTile(color, 0.5, 2)}")`);
    return tiles.get(color);
  }

  function jackEl(mod, port) {
    if (!port) return null;
    if (port.charAt(0) === '#') return jacks.get(`${mod}:mod:${port.slice(1)}`) || null;
    return jacks.get(`${mod}:in:${port}`) || null;
  }

  const cables = createCables({
    engine,
    svg,
    world: worldEl,
    canvas,
    jackEl,
    anchor(mod, dir, port) {
      const el = jacks.get(`${mod}:${dir}:${port}`);
      if (!el) return null;
      const a = el.getBoundingClientRect();
      const w = worldEl.getBoundingClientRect();
      return {
        x: a.left - w.left + a.width / 2,
        y: a.top - w.top + a.height / 2,
        side: dir === 'out' ? 1 : dir === 'in' ? -1 : 0,
      };
    },
  });

  function markCables() {
    for (const el of worldEl.querySelectorAll('.jack.lit, .knob.cv')) {
      el.classList.remove('lit', 'cv');
      el.style.removeProperty('--sig');
    }
    for (const cable of engine.cables.values()) {
      const src = engine.modules.get(cable.a);
      const color = glow(portTone(src && src.type, cable.pa));
      const a = jacks.get(`${cable.a}:out:${cable.pa}`);
      const b = jackEl(cable.b, cable.pb);
      for (const el of [a, b]) {
        if (!el) continue;
        el.classList.add('lit');
        el.style.setProperty('--sig', color);
        el.style.setProperty('--sig-tile', sigTile(color));
      }
      if (cable.pb.charAt(0) === '#') {
        const knob = jacks.get(`${cable.b}:mod:${cable.pb.slice(1)}`);
        if (knob) knob.classList.add('cv');
      }
    }
  }

  engine.on('cables', () => {
    markCables();
    cables.render();
  });

  // ------------------------------------------------------------------- panels

  function graft(type, x, y, params, data) {
    const def = ORGAN_DEFS[type];
    if (!def) return null;
    if (engine.modules.size >= LIMITS.modules) {
      engine.emit('limit', 'organs');
      return null;
    }

    const width = Math.max(PANEL_MIN, def.w + 48);
    const el = document.createElement('div');
    el.className = 'organ';
    el.dataset.type = type;
    el.dataset.tint = moduleTint(type);
    el.style.width = `${width}px`;
    // The room is drawn on an 8px grid; modules sit on it, not near it.
    const gx = Math.round(x / 8) * 8;
    const gy = Math.round(y / 8) * 8;
    el.style.left = `${gx}px`;
    el.style.top = `${gy}px`;
    el.style.zIndex = String(++z);
    // Slight misregistration, set once at spawn: printed-wrong, not rotated.
    el.style.setProperty('--mr-x', `${(gx / 8 + gy / 8) % 3}px`);
    el.style.setProperty('--mr-y', `${(gx / 8) % 2}px`);

    const head = document.createElement('div');
    head.className = 'organ-head';
    const name = document.createElement('span');
    name.className = 'organ-name';
    name.textContent = def.name;
    const tag = document.createElement('span');
    tag.className = 'organ-tag';
    tag.textContent = def.sub;
    const close = document.createElement('button');
    close.className = 'organ-x';
    close.type = 'button';
    close.textContent = '×';
    close.title = 'EXCISE';
    close.setAttribute('aria-label', `excise ${def.name}`);
    head.append(name, tag, close);

    const body = document.createElement('div');
    body.className = 'organ-body';

    let display = null;
    if (def.display) {
      const [w, h] = def.displaySize || [176, 56];
      display = document.createElement('canvas');
      display.className = 'organ-display';
      display.width = w;
      display.height = h;
      display.style.width = `${w}px`;
      display.style.height = `${h}px`;
      if (def.display === 'bars') display.classList.add('editable');
      body.appendChild(display);
    }

    const grid = document.createElement('div');
    grid.className = 'organ-grid';

    const inCol = document.createElement('div');
    inCol.className = 'holes in';
    const outCol = document.createElement('div');
    outCol.className = 'holes out';
    const mid = document.createElement('div');
    mid.className = 'controls';

    grid.append(inCol, mid, outCol);
    body.appendChild(grid);

    const foot = document.createElement('div');
    foot.className = 'organ-foot';
    const glyph = document.createElement('canvas');
    glyph.className = 'organ-glyph';
    glyph.width = 64;
    glyph.height = 28;
    glyph.setAttribute('aria-hidden', 'true');
    foot.appendChild(glyph);
    body.appendChild(foot);

    el.append(head, body);
    worldEl.appendChild(el);

    let inst = null;
    try {
      inst = engine.addModule(type, gx, gy, params, { canvas: display, data });
    } catch (err) {
      console.error(err);
    }
    if (!inst) {
      el.remove();
      return null;
    }
    inst.el = el;
    el.dataset.mod = inst.id;

    function hole(port, dir, host) {
      const wrap = document.createElement('div');
      wrap.className = 'hole';
      const jack = document.createElement('button');
      jack.className = 'jack';
      jack.type = 'button';
      jack.dataset.mod = inst.id;
      jack.dataset.dir = dir;
      jack.dataset.port = port.key;
      jack.title = port.label;
      jack.setAttribute('aria-label', `${port.label} ${dir === 'in' ? 'input' : 'output'}`);
      jack.addEventListener('pointerdown', (e) => cables.beginDrag(inst.id, dir, port.key, e));
      jack.addEventListener('click', () => cables.clickJack(inst.id, dir, port.key));
      const label = document.createElement('span');
      label.className = 'hole-label';
      label.textContent = port.label;
      wrap.append(jack, label);
      host.appendChild(wrap);
      jacks.set(`${inst.id}:${dir}:${port.key}`, jack);
    }
    for (const port of def.inputs || []) hole(port, 'in', inCol);
    for (const port of def.outputs || []) hole(port, 'out', outCol);
    if (!(def.inputs || []).length) inCol.classList.add('empty');
    if (!(def.outputs || []).length) outCol.classList.add('empty');

    const controls = new Map();
    for (const pdef of def.params || []) {
      const row = createParam(pdef, inst.params[pdef.key], (v) => inst.set(pdef.key, v), { inst, engine });
      controls.set(pdef.key, row);
      mid.appendChild(row);
      if (inst.mods[pdef.key]) {
        const knob = row.querySelector('.knob');
        if (knob) {
          knob.dataset.mod = inst.id;
          knob.dataset.knob = pdef.key;
          knob.classList.add('modulatable');
          knob.title = `${pdef.label} — drop a cable here to modulate it`;
          jacks.set(`${inst.id}:mod:${pdef.key}`, knob);
        }
      }
    }

    if (inst.actions && Object.keys(inst.actions).length) {
      const bar = document.createElement('div');
      bar.className = 'organ-actions';
      for (const action of def.actions || []) {
        if (!inst.actions[action.key]) continue;
        const b = document.createElement('button');
        b.className = 'abtn';
        b.type = 'button';
        b.textContent = action.label;
        b.addEventListener('click', () => inst.actions[action.key]());
        bar.appendChild(b);
      }
      mid.appendChild(bar);
    }

    if (def.display === 'bars') {
      let dragging = false;
      const poke = (e) => {
        if (!inst.actions.poke) return;
        const r = display.getBoundingClientRect();
        const i = Math.max(0, Math.min(7, Math.floor(((e.clientX - r.left) / r.width) * 8)));
        const v = Math.max(-1, Math.min(1, 1 - ((e.clientY - r.top) / r.height) * 2));
        inst.actions.poke(i, v);
        engine.emit('change');
      };
      display.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        dragging = true;
        try { display.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
        poke(e);
      });
      display.addEventListener('pointermove', (e) => { if (dragging) poke(e); });
      const end = () => { dragging = false; };
      display.addEventListener('pointerup', end);
      display.addEventListener('pointercancel', end);
      display.addEventListener('lostpointercapture', end);
    }

    let drag = null;
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.organ-x')) return;
      e.preventDefault();
      el.style.zIndex = String(++z);
      cables.clearSelection();
      drag = { x: e.clientX, y: e.clientY, ox: inst.x, oy: inst.y };
      el.classList.add('dragging');
      el.style.willChange = 'left, top';
      try { el.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      const move = (ev) => {
        if (!drag) return;
        const nx = Math.max(0, Math.min(worldEl.offsetWidth - width, drag.ox + ev.clientX - drag.x));
        const ny = Math.max(0, Math.min(worldEl.offsetHeight - 60, drag.oy + ev.clientY - drag.y));
        inst.x = Math.round(nx / 8) * 8;
        inst.y = Math.round(ny / 8) * 8;
        el.style.left = `${inst.x}px`;
        el.style.top = `${inst.y}px`;
        cables.render();
      };
      const up = () => {
        drag = null;
        el.classList.remove('dragging');
        el.style.removeProperty('will-change');
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', cancel);
        window.removeEventListener('pointercancel', cancel);
        cables.render();
        engine.emit('change');
      };
      const cancel = () => up();
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', cancel);
      window.addEventListener('pointercancel', cancel);
    });

    el.addEventListener('pointerdown', () => {
      el.style.zIndex = String(++z);
    });

    close.addEventListener('click', (e) => {
      e.stopPropagation();
      remove(inst.id);
    });

    // A readout can depend on another control (WELL's TIME against SYNC, say),
    // so refresh every row when this organ's state changes. SYNC can be
    // switched on as soon as the CLOCK organ owns the CLK hole, even while RUN
    // is stopped; the clock only pulses when RUN goes.
    const refreshRows = () => {
      const syncReady = def.syncPort ? clockPatched(inst, engine) : syncActive(inst, engine);
      const reason = def.syncPort
        ? 'SYNC needs a clock: patch the CLOCK organ into CLK.'
        : 'SYNC needs a clock: start RUN.';
      for (const pdef of def.params || []) {
        const row = controls.get(pdef.key);
        if (!row) continue;
        row.set(inst.params[pdef.key]);
        if (pdef.key === 'sync') row.setEnabled(syncReady, reason);
      }
    };
    const offParam = engine.on('param', (e) => { if (e.id === inst.id) refreshRows(); });
    const offTransport = engine.on('transport', refreshRows);
    const offCables = engine.on('cables', refreshRows);
    refreshRows();

    // The glitch controller owns the spawn treatment, so GLITCH OFF really is
    // off and HIGH can add its extra split.
    engine.emit('spawn', inst);

    ui.set(inst.id, {
      el,
      controls,
      display,
      displayCtx: display ? display.getContext('2d') : null,
      glyph,
      glyphCtx: glyph.getContext('2d'),
      inst,
      offs: [offParam, offTransport, offCables],
      glyphDrawn: -1,
    });
    markCables();
    cables.render();
    return inst;
  }

  function remove(id) {
    const entry = ui.get(id);
    if (entry) {
      for (const off of entry.offs || []) off();
      for (const key of Object.keys(entry.inst.inputs || {})) jacks.delete(`${id}:in:${key}`);
      for (const key of Object.keys(entry.inst.outputs || {})) jacks.delete(`${id}:out:${key}`);
      for (const key of Object.keys(entry.inst.mods || {})) jacks.delete(`${id}:mod:${key}`);
      entry.el.remove();
      ui.delete(id);
    }
    if (engine.modules.has(id)) engine.removeModule(id);
    markCables();
    cables.render();
  }

  function sync(id) {
    const entry = ui.get(id);
    if (!entry) return;
    for (const [key, row] of entry.controls) row.set(entry.inst.params[key]);
  }

  /** Empty the room. Kept patches and settings live elsewhere and stay put. */
  function clear() {
    cables.clearSelection();
    cables.clearArm();
    engine.clear();
  }

  function centerOn(x, y) {
    rackEl.scrollLeft = Math.max(0, x - rackEl.clientWidth / 2);
    rackEl.scrollTop = Math.max(0, y - rackEl.clientHeight / 2);
  }

  /** Show the whole patch: centre it when it fits, otherwise pin it near the top left. */
  function frame() {
    const els = [...worldEl.querySelectorAll('.organ')];
    if (!els.length) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const el of els) {
      minX = Math.min(minX, el.offsetLeft);
      minY = Math.min(minY, el.offsetTop);
      maxX = Math.max(maxX, el.offsetLeft + el.offsetWidth);
      maxY = Math.max(maxY, el.offsetTop + el.offsetHeight);
    }
    const vw = rackEl.clientWidth;
    const vh = rackEl.clientHeight;
    const bw = maxX - minX;
    const bh = maxY - minY;
    const left = bw <= vw - 64 ? minX - (vw - bw) / 2 : minX - 24;
    const top = bh <= vh - 64 ? minY - (vh - bh) / 2 : minY - 18;
    rackEl.scrollLeft = Math.max(0, left);
    rackEl.scrollTop = Math.max(0, top);
  }

  function nearestFree(x, y, w) {
    const span = Math.max(PANEL_MIN, w || PANEL_MIN);
    let px = Math.max(24, Math.min(worldEl.offsetWidth - span - 24, x));
    let py = Math.max(24, Math.min(worldEl.offsetHeight - 80, y));
    let guard = 0;
    while (guard++ < 60) {
      let hit = false;
      for (const { inst, el } of ui.values()) {
        if (Math.abs(inst.x - px) < span - 8 && Math.abs(inst.y - py) < el.offsetHeight + 16) {
          hit = true;
          break;
        }
      }
      if (!hit) break;
      px += 28;
      py += 22;
    }
    return { x: px, y: py };
  }

  function viewCentre() {
    return {
      x: rackEl.scrollLeft + rackEl.clientWidth / 2,
      y: rackEl.scrollTop + rackEl.clientHeight / 2 - 40,
    };
  }

  rackEl.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.organ') || e.target.closest('.jack') || e.target.closest('.cable')) return;
    cables.clearSelection();
    cables.clearArm();
  });

  function loop(t) {
    rafId = requestAnimationFrame(loop);
    if (document.hidden) return;
    for (const [, entry] of ui) {
      if (entry.inst.render && entry.displayCtx) {
        try {
          entry.inst.render(entry.displayCtx, entry.display.width, entry.display.height, t / 1000);
        } catch (err) {
          console.error(err);
        }
      }
      // The glyph is a small canvas; skip it when the machine is busy.
      const level = entry.inst.level || 0;
      const bucket = Math.round(level * 8);
      if (bucket !== entry.glyphDrawn || level > 0.01) {
        try {
          drawGlyph(entry.glyphCtx, entry.inst.type, entry.glyph.width, entry.glyph.height, level, t / 1000);
          entry.glyphDrawn = bucket;
        } catch (err) {
          console.error(err);
        }
      }
    }
    if (onFrame) onFrame(t);
  }
  rafId = requestAnimationFrame(loop);

  return {
    graft,
    remove,
    clear,
    sync,
    centerOn,
    frame,
    nearestFree,
    viewCentre,
    cables,
    ui,
    world: worldEl,
    rack: rackEl,
  };
}
