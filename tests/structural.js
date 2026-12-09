// Structural checks: every declared hole exists, every cable can be sewn,
// cycles knot, limits hold, and a body survives save/load.

import { Engine, LIMITS } from '../src/audio/engine.js';
import { ORGAN_LIST, ORGAN_DEFS } from '../src/audio/organs/index.js';
import { normalize } from '../src/patch/model.js';
import { portDeclared, portKind, portTone } from '../src/fx/signal.js';
import { assert, approx, check, mod, patch, render, wire } from './harness.js';

const keys = (arr) => (arr || []).map((p) => p.key).sort().join(',');

function shape(serialized) {
  const typeOf = Object.fromEntries(serialized.modules.map((m) => [m.id, m.type]));
  return {
    bpm: serialized.bpm,
    modules: serialized.modules
      .map((m) => ({ type: m.type, params: m.params, data: m.data }))
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    cables: serialized.cables
      .map((c) => `${typeOf[c.a]}:${c.pa}->${typeOf[c.b]}:${c.pb}@${Number(c.depth).toFixed(3)}`)
      .sort(),
  };
}

export async function structuralTests() {
  await check('structure', 'every output has a cable light kind and colour', async () => {
    const missing = [];
    let ports = 0;
    for (const def of ORGAN_LIST) {
      for (const out of def.outputs || []) {
        ports++;
        if (!portDeclared(def.type, out.key)) missing.push(`${def.type}.${out.key}`);
        const kind = portKind(def.type, out.key);
        const tone = portTone(def.type, out.key);
        if (kind !== 'event' && kind !== 'continuous') missing.push(`${def.type}.${out.key}: kind ${kind}`);
        if (tone !== 'audio' && tone !== 'cv' && tone !== 'gate' && tone !== 'seq') {
          missing.push(`${def.type}.${out.key}: tone ${tone}`);
        }
      }
    }
    assert(!missing.length, `unlit: ${missing.join(', ')}`);
    return `${ports} outputs`;
  });
  await check('structure', 'every organ declares and builds its exact ports', async () => {
    const off = await Engine.offline(0.4);
    const problems = [];
    for (const def of ORGAN_LIST) {
      let inst;
      try {
        inst = off.addModule(def.type, 0, 0, {});
      } catch (err) {
        problems.push(`${def.type}: build threw ${err.message}`);
        continue;
      }
      if (!inst) {
        problems.push(`${def.type}: addModule returned null`);
        continue;
      }
      if (keys(def.inputs) !== Object.keys(inst.inputs).sort().join(',')) {
        problems.push(`${def.type}: inputs ${keys(def.inputs)} != ${Object.keys(inst.inputs).sort().join(',')}`);
      }
      if (keys(def.outputs) !== Object.keys(inst.outputs).sort().join(',')) {
        problems.push(`${def.type}: outputs ${keys(def.outputs)} != ${Object.keys(inst.outputs).sort().join(',')}`);
      }
      if (keys(def.params) !== Object.keys(inst.params).sort().join(',')) {
        problems.push(`${def.type}: params ${keys(def.params)} != ${Object.keys(inst.params).sort().join(',')}`);
      }
      for (const [key, node] of Object.entries(inst.inputs)) {
        if (!node || typeof node.connect !== 'function') problems.push(`${def.type}.${key}: input is not a node`);
      }
      for (const [key, node] of Object.entries(inst.outputs)) {
        if (!node || typeof node.connect !== 'function') problems.push(`${def.type}.${key}: output is not a node`);
      }
      for (const [key, m] of Object.entries(inst.mods)) {
        if (!m || !m.bus || typeof m.bus.connect !== 'function') problems.push(`${def.type}#${key}: no mod bus`);
        if (!(def.params || []).some((p) => p.key === key)) {
          problems.push(`${def.type}#${key}: mod has no matching knob`);
        }
      }
      for (const p of def.params || []) {
        const v = inst.params[p.key];
        if (!Number.isFinite(v)) problems.push(`${def.type}.${p.key}: param default is ${v}`);
        if (p.kind === 'knob') {
          if (v < p.min || v > p.max) problems.push(`${def.type}.${p.key}: default ${v} outside ${p.min}..${p.max}`);
        } else if (p.kind === 'step') {
          if (!Number.isInteger(v) || v < 0 || v >= (p.options || []).length) {
            problems.push(`${def.type}.${p.key}: bad step default ${v}`);
          }
        } else if (p.kind === 'toggle') {
          if (v !== 0 && v !== 1) problems.push(`${def.type}.${p.key}: bad toggle default ${v}`);
        }
      }
      if (!(def.w > 0)) problems.push(`${def.type}: width ${def.w}`);
      off.removeModule(inst.id);
    }
    assert(!problems.length, problems.join(' | '));
    return `${ORGAN_LIST.length} organs`;
  });

  await check('structure', 'every output can reach every kind of hole', async () => {
    const problems = [];
    let tested = 0;
    for (const def of ORGAN_LIST) {
      for (const out of def.outputs || []) {
        const off = await Engine.offline(0.35);
        const src = off.addModule(def.type, 0, 0, {});
        const mouth = off.addModule('mouth', 0, 0, {});
        const spine = off.addModule('spine', 0, 0, {});
        const wheezer = off.addModule('wheezer', 0, 0, {});
        const targets = [
          ['mouth', mouth.id, 'a'],
          ['mouth#volume', mouth.id, '#volume'],
          ['spine', spine.id, 'clock'],
          ['wheezer#fine', wheezer.id, '#fine'],
        ];
        for (const [label, id, port] of targets) {
          const cable = off.connect(src.id, out.key, id, port, 1);
          if (!cable) problems.push(`${def.type}.${out.key} -> ${label}`);
          else {
            off.removeCable(cable.id);
            tested++;
          }
        }
      }
    }
    assert(!problems.length, `nowhere to go: ${problems.slice(0, 12).join('; ')}`);
    return `${tested} routes`;
  });

  await check('structure', 'invalid ports and unknown modules are refused', async () => {
    const off = await Engine.offline(0.35);
    const w = off.addModule('wheezer', 0, 0, {});
    const m = off.addModule('mouth', 0, 0, {});
    assert(!off.connect(w.id, 'nope', m.id, 'a'), 'bogus output accepted');
    assert(!off.connect(w.id, 'out', m.id, 'nope'), 'bogus input accepted');
    assert(!off.connect('ghost', 'out', m.id, 'a'), 'ghost source accepted');
    assert(!off.connect(w.id, 'out', 'ghost', 'a'), 'ghost target accepted');
    assert(off.cables.size === 0, `cables appeared: ${off.cables.size}`);
    return '4 refusals';
  });

  await check('structure', 'the same cable is not sewn twice', async () => {
    const off = await Engine.offline(0.35);
    const w = off.addModule('wheezer', 0, 0, {});
    const m = off.addModule('mouth', 0, 0, {});
    const a = off.connect(w.id, 'out', m.id, 'a', 1);
    const b = off.connect(w.id, 'out', m.id, 'a', 0.3);
    assert(a && b && a.id === b.id, 'duplicate was not the same cable');
    assert(off.cables.size === 1, `duplicate made ${off.cables.size} cables`);
    return 'one cable';
  });

  await check('structure', 'a loop is knotted once and unknotted on removal', async () => {
    const off = await Engine.offline(0.35);
    const h1 = off.addModule('hollowbox', 0, 0, {});
    const h2 = off.addModule('hollowbox', 0, 0, {});
    const c1 = off.connect(h1.id, 'out', h2.id, 'in');
    const c2 = off.connect(h2.id, 'out', h1.id, 'in');
    assert(c1 && c2, 'loop cable refused');
    assert(off.knots === 1, `expected 1 knot, got ${off.knots}`);
    assert(c2.knot, 'the closing cable was not the one knotted');
    off.removeCable(c2.id);
    assert(off.knots === 0, `knot survived removal: ${off.knots}`);
    return '1 knot';
  });

  await check('structure', 'an organ into itself is knotted', async () => {
    const off = await Engine.offline(0.35);
    const h = off.addModule('hollowbox', 0, 0, {});
    const c = off.connect(h.id, 'out', h.id, 'in');
    assert(c && c.knot && off.knots === 1, 'self-patch did not knot');
    return 'self knot';
  });

  await check('structure', `the room holds ${LIMITS.modules} modules and no more`, async () => {
    const off = await Engine.offline(0.35);
    for (let i = 0; i < LIMITS.modules; i++) {
      assert(off.addModule('mouth', 0, 0, {}), `module ${i + 1} was refused`);
    }
    assert(!off.addModule('mouth', 0, 0, {}), 'the 25th module was accepted');
    assert(off.modules.size === LIMITS.modules, `room has ${off.modules.size}`);
    return `${LIMITS.modules} max`;
  });

  await check('structure', `the loom holds ${LIMITS.cables} cables and no more`, async () => {
    const off = await Engine.offline(0.35);
    const w = off.addModule('wheezer', 0, 0, {});
    const bowls = [];
    for (let i = 0; i < 8; i++) bowls.push(off.addModule('bowl', 0, 0, {}));
    let sewn = 0;
    outer: for (const b of bowls) {
      for (const port of ['a', 'b', 'c', 'd', 'g1', 'g2', 'g3', 'g4']) {
        const target = port.startsWith('g') ? `#${port}` : port;
        const cable = off.connect(w.id, 'out', b.id, target);
        if (!cable) break outer;
        sewn++;
      }
    }
    assert(sewn === LIMITS.cables, `sewed ${sewn}, expected ${LIMITS.cables}`);
    assert(!off.connect(w.id, 'out', bowls[0].id, 'a'), 'the 65th cable was accepted');
    return `${LIMITS.cables} max`;
  });

  await check('structure', 'a body serializes, normalizes and reloads unchanged', async () => {
    const body = patch(
      [
        mod('w', 'wheezer', { wave: 2, pitch: -19, fine: 7, warp: 0.31 }),
        mod('h', 'hollowbox', { mode: 3, cutoff: 0.62, res: 0.4, comb: 0.2 }),
        mod('l', 'lung', { rate: 0.22, shape: 3, depth: 0.8, sync: 0 }),
        mod('m', 'mouth', { volume: 0.66, face: 2, mute: 0 }),
      ],
      [
        wire('w', 'out', 'h', 'in', 1),
        wire('h', 'out', 'm', 'a', 0.8),
        wire('l', 'uni', 'h', 'cutoff', 0.35),
        wire('l', 'bip', 'm', '#volume', 0.2),
      ],
      137,
    );
    const a = await Engine.offline(0.4);
    a.load(body);
    const saved = a.serialize();
    const b = await Engine.offline(0.4);
    b.load(normalize(saved));
    const loaded = b.serialize();
    assert(saved.modules.length === 4 && saved.cables.length === 4, 'body lost parts before reload');
    assert(loaded.modules.length === 4 && loaded.cables.length === 4, 'body lost parts after reload');
    assert(JSON.stringify(shape(saved)) === JSON.stringify(shape(loaded)), 'round-trip changed the body');
    approx(loaded.bpm, 137, 0, 'bpm');
    return '4 organs · 4 cables';
  });

  await check('structure', 'a bad body is refused and the old room survives', async () => {
    const off = await Engine.offline(0.4);
    off.load(patch(
      [mod('w', 'wheezer'), mod('m', 'mouth')],
      [wire('w', 'out', 'm', 'a')],
    ));
    const bad = patch(
      [mod('w', 'wheezer'), mod('m', 'mouth')],
      [wire('w', 'out', 'm', 'nowhere')],
    );
    let threw = false;
    try {
      off.load(bad);
    } catch {
      threw = true;
    }
    assert(threw, 'a cable to nowhere was accepted');
    assert(off.modules.size === 2, `room lost modules: ${off.modules.size}`);
    assert(off.cables.size === 1, `room lost cables: ${off.cables.size}`);
    assert([...off.modules.values()].some((m) => m.type === 'wheezer'), 'wheezer did not return');
    return 'reverted';
  });

  await check('structure', 'normalize clamps hostile input', async () => {
    const n = normalize({
      bpm: 999,
      modules: [
        { id: 'a', type: 'wheezer', params: { pitch: 999, wave: 99, fine: -999 } },
        { id: 'b', type: 'not-an-organ' },
        { id: 'c', type: 'mouth', params: { volume: -5, face: 88, mute: 9 } },
      ],
      cables: [
        { a: 'a', pa: 'out', b: 'c', pb: 'a', depth: 9 },
        { a: 'a', pa: 'out', b: 'ghost', pb: 'a' },
      ],
    });
    assert(n && n.modules.length === 2, `kept ${n && n.modules.length} modules`);
    assert(n.bpm === 220, `bpm ${n.bpm}`);
    assert(n.modules[0].params.pitch === 24 && n.modules[0].params.fine === -50, 'pitch/fine not clamped');
    assert(n.modules[0].params.wave === 5, `wave ${n.modules[0].params.wave}`);
    assert(n.modules[1].params.volume === 0 && n.modules[1].params.face === 3, 'mouth params not clamped');
    assert(n.modules[1].params.mute === 1, 'mute not coerced');
    assert(n.cables.length === 1, `kept ${n.cables.length} cables`);
    assert(n.cables[0].depth === 2, `depth ${n.cables[0].depth}`);
    assert(normalize(null) === null && normalize('nope') === null, 'non-patch normalized to something');
    return 'clamped';
  });

  await check('structure', 'removeModule takes its cables with it', async () => {
    const off = await Engine.offline(0.4);
    const w = off.addModule('wheezer', 0, 0, {});
    const h = off.addModule('hollowbox', 0, 0, {});
    const m = off.addModule('mouth', 0, 0, {});
    off.connect(w.id, 'out', h.id, 'in');
    off.connect(h.id, 'out', m.id, 'a');
    off.removeModule(h.id);
    assert(off.modules.size === 2, `modules ${off.modules.size}`);
    assert(off.cables.size === 0, `cables ${off.cables.size}`);
    off.clear();
    assert(off.modules.size === 0 && off.cables.size === 0, 'clear left something behind');
    return 'clean';
  });

  await check('structure', 'a cable knows its depth', async () => {
    const off = await Engine.offline(0.35);
    const w = off.addModule('wheezer', 0, 0, {});
    const m = off.addModule('mouth', 0, 0, {});
    const c = off.connect(w.id, 'out', m.id, 'a', 0.42);
    assert(c && Math.abs(c.depth - 0.42) < 1e-9, 'depth not stored');
    off.setDepth(c.id, 1.33);
    assert(Math.abs(c.depth - 1.33) < 1e-9, 'setDepth did not take');
    assert(off.isPatched(m.id, 'a'), 'isPatched missed a sewn hole');
    assert(!off.isPatched(m.id, 'b'), 'isPatched invented a cable');
    return 'depth ok';
  });

  await check('structure', 'bpm is clamped to 30..220', async () => {
    const off = await Engine.offline(0.35);
    off.setBpm(500);
    assert(off.bpm === 220, `high bpm ${off.bpm}`);
    off.setBpm(1);
    assert(off.bpm === 30, `low bpm ${off.bpm}`);
    off.setBpm(123.7);
    assert(off.bpm === 124, `round bpm ${off.bpm}`);
    return '30..220';
  });

  await check('structure', 'transport emits a real clock, step, start and stop', async () => {
    const clocks = [];
    const steps = [];
    let starts = 0;
    let stops = 0;
    const stats = await render(
      patch([mod('w', 'wheezer'), mod('m', 'mouth')], [wire('w', 'out', 'm', 'a')], 120),
      1.05,
      {
        play: true,
        onEngine(off) {
          off.on('clock', (c) => clocks.push(c));
          off.on('step', (s) => steps.push(s));
          off.on('start', () => starts++);
          off.on('stop', () => stops++);
        },
      },
    );
    assert(stats.nan === 0, `rendered ${stats.nan} NaN`);
    assert(starts === 1, `start fired ${starts} times`);
    assert(stops === 1, `stop fired ${stops} times`);
    assert(clocks.length >= 10, `only ${clocks.length} clock ticks`);
    assert(steps.length >= 2, `only ${steps.length} steps`);
    for (let i = 1; i < clocks.length; i++) {
      assert(clocks[i].tick === clocks[i - 1].tick + 1, 'clock ticks skipped');
      assert(clocks[i].time > clocks[i - 1].time, 'clock time did not advance');
    }
    for (let i = 1; i < steps.length; i++) {
      assert(steps[i].index === steps[i - 1].index + 1, 'step index skipped');
    }
    assert(clocks.every((c) => c.ppqn === 24), 'wrong PPQN');
    return `${clocks.length} ticks · ${steps.length} steps`;
  });
}
