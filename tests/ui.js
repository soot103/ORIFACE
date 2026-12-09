// UI checks: the room itself. Jacks, click-to-sew, drag-to-knob, cable depth,
// knobs, steppers, toggles, excision, the graph limits and displays.

import { Engine } from '../src/audio/engine.js';
import { ORGAN_LIST } from '../src/audio/organs/index.js';
import { createRack } from '../src/ui/rack.js';
import { createClearControl } from '../src/ui/clear.js';
import { drawScope } from '../src/ui/scope.js';
import { drawFace } from '../src/ui/face.js';
import { DEFAULTS, getSettings, onSettings, resetSettings, setSetting } from '../src/fx/settings.js';
import { assert, check, mod, patch, wire } from './harness.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function uiTests() {
  const off = await Engine.offline(0.6);
  off.renderers = { scope: drawScope, face: drawFace };
  const rack = createRack({ engine: off });
  off.mount = (type, x, y, params, data) => rack.graft(type, x, y, params, data);
  off.unmount = (id) => rack.remove(id);
  const world = rack.world;

  const organByType = (type) => world.querySelector(`.organ[data-type="${type}"]`);
  const jack = (type, dir, port) => {
    const org = organByType(type);
    return org ? org.querySelector(`.jack[data-dir="${dir}"][data-port="${port}"]`) : null;
  };

  await check('ui', 'every organ grafts a complete front panel', async () => {
    const problems = [];
    for (const def of ORGAN_LIST) {
      const inst = rack.graft(def.type, 20, 20);
      if (!inst) {
        problems.push(`${def.type}: graft returned null`);
        continue;
      }
      const el = organByType(def.type);
      if (!el) {
        problems.push(`${def.type}: no DOM`);
        continue;
      }
      const jacks = el.querySelectorAll('.jack');
      const wantJacks = (def.inputs || []).length + (def.outputs || []).length;
      if (jacks.length !== wantJacks) problems.push(`${def.type}: ${jacks.length} jacks, want ${wantJacks}`);
      const rows = el.querySelectorAll('.prow');
      if (rows.length !== (def.params || []).length) {
        problems.push(`${def.type}: ${rows.length} rows, want ${(def.params || []).length}`);
      }
      const pips = el.querySelectorAll('.knob.modulatable');
      if (pips.length !== Object.keys(inst.mods).length) {
        problems.push(`${def.type}: ${pips.length} pips, want ${Object.keys(inst.mods).length}`);
      }
      for (const key of Object.keys(inst.mods)) {
        const knob = el.querySelector(`.knob[data-knob="${key}"]`);
        if (!knob) problems.push(`${def.type}: mod ${key} has no knob to drop onto`);
      }
      const declared = def.actions || [];
      for (const action of declared) {
        if (!inst.actions || typeof inst.actions[action.key] !== 'function') {
          problems.push(`${def.type}: declared action ${action.key} is missing`);
        }
      }
      const buttons = el.querySelectorAll('.abtn').length;
      if (buttons !== declared.length) problems.push(`${def.type}: ${buttons} actions, want ${declared.length}`);
      const canvases = el.querySelectorAll('canvas').length;
      if (canvases !== (def.display ? 1 : 0) + 1) problems.push(`${def.type}: ${canvases} canvases, want ${(def.display ? 1 : 0) + 1}`);
      rack.remove(inst.id);
    }
    assert(!problems.length, problems.slice(0, 10).join(' | '));
    return `${ORGAN_LIST.length} panels`;
  });

  await check('ui', 'hovering a module does not raise it over the cables', async () => {
    const w = rack.graft('wheezer', 40, 40);
    const el = organByType('wheezer');
    const r = el.getBoundingClientRect();
    window.dispatchEvent(new PointerEvent('pointermove', {
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2,
      bubbles: true,
    }));
    assert(!el.classList.contains('lift'), 'module lifted on a plain hover');
    assert(getComputedStyle(el).zIndex !== '6000', 'module z-index rose on a plain hover');
    const knob = el.querySelector('.knob');
    knob.focus();
    assert(getComputedStyle(el).zIndex !== '6000', 'module z-index rose from focus');

    // A real cable ending on a jack must still leave the panel below the cable.
    const m = rack.graft('mouth', 40, 300);
    off.connect(w.id, 'out', m.id, 'a');
    const path = world.querySelector('.cable');
    const wr = world.getBoundingClientRect();
    let covered = null;
    const len = path.getTotalLength();
    for (let t = 0.9; t <= 1; t += 0.01) {
      const p = path.getPointAtLength(len * t);
      const under = document.elementsFromPoint(wr.left + p.x, wr.top + p.y);
      if (under.some((node) => node.closest && node.closest('.jack')) &&
          under.some((node) => node.classList && node.classList.contains('cable'))) {
        covered = { x: wr.left + p.x, y: wr.top + p.y };
        break;
      }
    }
    assert(covered, 'could not find a cable covering a real jack');
    window.dispatchEvent(new PointerEvent('pointermove', { ...covered, bubbles: true }));
    assert(!organByType('mouth').classList.contains('lift'), 'covered jack lifted its panel');
    rack.remove(w.id);
    rack.remove(m.id);
    return 'body, focus and covered jack';
  });

  await check('ui', 'clicking one hole then another sews a cable', async () => {
    const w = rack.graft('wheezer', 40, 40);
    const m = rack.graft('mouth', 40, 300);
    jack('wheezer', 'out', 'out').click();
    assert(rack.cables.armed && rack.cables.armed.port === 'out', 'output was not armed');
    jack('mouth', 'in', 'a').click();
    assert(off.cables.size === 1, `click-sew made ${off.cables.size} cables`);
    const cable = [...off.cables.values()][0];
    assert(cable.a === w.id && cable.b === m.id && cable.pa === 'out' && cable.pb === 'a', 'wrong cable');
    assert(world.querySelectorAll('.cable').length === 1, 'cable did not draw');
    // the same pair again is not sewn twice
    jack('wheezer', 'out', 'out').click();
    jack('mouth', 'in', 'a').click();
    assert(off.cables.size === 1, `duplicate click made ${off.cables.size}`);
    // two inputs do not connect
    jack('mouth', 'in', 'b').click();
    jack('mouth', 'in', 'a').click();
    assert(off.cables.size === 1, 'input-to-input made a cable');
    rack.remove(w.id);
    rack.remove(m.id);
    assert(off.cables.size === 0, 'removal left a cable');
    return 'one cable';
  });

  await check('ui', 'dragging an output onto a knob makes a mod cable', async () => {
    const w = rack.graft('wheezer', 40, 40);
    const m = rack.graft('mouth', 40, 300);
    const from = jack('wheezer', 'out', 'out');
    const target = organByType('mouth');
    const knob = target.querySelector('.knob[data-knob="volume"]');
    const a = from.getBoundingClientRect();
    const b = knob.getBoundingClientRect();
    const opts = { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'mouse' };
    from.dispatchEvent(new PointerEvent('pointerdown', { ...opts, clientX: a.left + a.width / 2, clientY: a.top + a.height / 2 }));
    window.dispatchEvent(new PointerEvent('pointermove', { ...opts, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 }));
    assert(target.classList.contains('lift'), 'target panel did not rise during the drag');
    window.dispatchEvent(new PointerEvent('pointerup', { ...opts, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 }));
    assert(!target.classList.contains('lift'), 'target panel stayed lifted after the drop');
    assert(off.cables.size === 1, `drag made ${off.cables.size} cables`);
    const cable = [...off.cables.values()][0];
    assert(cable.pb === '#volume', `drag landed on ${cable.pb}`);
    assert(world.querySelectorAll('.cable').length === 1, 'mod cable did not draw');
    rack.remove(w.id);
    rack.remove(m.id);
    await sleep(240);
    return 'out → #volume';
  });

  await check('ui', 'a selected cable changes depth with the wheel', async () => {
    const w = rack.graft('wheezer', 40, 40);
    const m = rack.graft('mouth', 40, 300);
    const cable = off.connect(w.id, 'out', m.id, 'a', 1);
    rack.cables.select(cable.id);
    const path = world.querySelector('.cable');
    assert(path, 'no cable path to select');
    const ev = new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true });
    path.dispatchEvent(ev);
    assert(cable.depth > 1.0 && cable.depth <= 2, `wheel up depth ${cable.depth}`);
    for (let i = 0; i < 50; i++) {
      path.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
    }
    assert(cable.depth === 0, `wheel down clamp ${cable.depth}`);
    const hud = document.querySelector('.cable-hud');
    assert(hud && hud.textContent.includes('DEPTH'), 'depth HUD missing');
    rack.cables.clearSelection();
    rack.remove(w.id);
    rack.remove(m.id);
    return 'depth 0..2';
  });

  await check('ui', 'a covered jack is still reachable without a hover lift', async () => {
    const w = rack.graft('wheezer', 40, 40);
    const m = rack.graft('mouth', 40, 300);
    const target = jack('mouth', 'in', 'a');
    const r = target.getBoundingClientRect();
    const fake = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    fake.setAttribute('class', 'cable');
    fake.setAttribute('d', 'M 0 0');
    document.getElementById('wire-layer').appendChild(fake);
    const opts = { bubbles: true, cancelable: true, pointerId: 31, pointerType: 'mouse' };
    fake.dispatchEvent(new PointerEvent('pointerdown', { ...opts, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    window.dispatchEvent(new PointerEvent('pointerup', { ...opts, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    assert(rack.cables.armed && rack.cables.armed.mod === m.id && rack.cables.armed.port === 'a', 'covered jack did not arm');
    assert(!organByType('mouth').classList.contains('lift'), 'covered jack raised its panel on click');
    rack.cables.clearArm();
    fake.remove();
    rack.remove(w.id);
    rack.remove(m.id);
    return 'pointer routed to jack';
  });

  await check('ui', 'the cable canvas stays registered when the view moves', async () => {
    const w = rack.graft('wheezer', 40, 40);
    const m = rack.graft('mouth', 40, 300);
    off.connect(w.id, 'out', m.id, 'a');
    const rackEl = document.getElementById('rack');
    const canvas = document.getElementById('cable-canvas');
    const ctx = canvas.getContext('2d');
    const checkOrigin = (label) => {
      const origin = rack.cables.drawNow();
      const box = world.getBoundingClientRect();
      assert(Math.abs(origin.left - box.left) < 0.5, `${label}: origin x ${origin.left}, world ${box.left}`);
      assert(Math.abs(origin.top - box.top) < 0.5, `${label}: origin y ${origin.top}, world ${box.top}`);
      const matrix = ctx.getTransform();
      assert(Math.abs(matrix.e / matrix.a - origin.left) < 0.5, `${label}: canvas x ${matrix.e / matrix.a}, origin ${origin.left}`);
      assert(Math.abs(matrix.f / matrix.d - origin.top) < 0.5, `${label}: canvas y ${matrix.f / matrix.d}, origin ${origin.top}`);
    };

    checkOrigin('initial');
    const sx = rackEl.scrollLeft;
    const sy = rackEl.scrollTop;
    rackEl.scrollLeft = 37;
    rackEl.scrollTop = 29;
    assert(rackEl.scrollLeft !== sx || rackEl.scrollTop !== sy, 'rack did not scroll for the origin test');
    checkOrigin('scrolled');
    const transform = world.style.transform;
    world.style.transform = 'translate(17px, 23px)';
    checkOrigin('reflowed');
    world.style.transform = transform;
    rackEl.scrollLeft = sx;
    rackEl.scrollTop = sy;
    rack.cables.drawNow();
    rack.remove(w.id);
    rack.remove(m.id);
    return 'scroll + reflow';
  });

  await check('ui', 'knobs, steppers and toggles write the organ params', async () => {
    const w = rack.graft('wheezer', 40, 40);
    const el = organByType('wheezer');
    const pitch = el.querySelector('.knob[aria-label="PITCH"]');
    assert(pitch, 'no pitch knob');
    pitch.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    assert(w.params.pitch === -11, `ArrowUp pitch ${w.params.pitch}`);
    pitch.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }));
    assert(w.params.pitch === -10, `wheel pitch ${w.params.pitch}`);
    pitch.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    assert(w.params.pitch === -12, `dblclick did not reset pitch (${w.params.pitch})`);
    const waveLabel = () => el.querySelector('.prow[data-kind="step"] .spick').getAttribute('aria-label');
    assert(waveLabel() === 'SAW', `wave starts at ${waveLabel()}`);
    el.querySelector('.prow[data-kind="step"] .spick').click();
    assert(w.params.wave === 3 && waveLabel() === 'SQR', `stepper wave ${w.params.wave} / ${waveLabel()}`);
    // right-click reverses the selector
    el.querySelector('.prow[data-kind="step"] .spick').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    assert(w.params.wave === 2, `reverse stepper wave ${w.params.wave}`);
    const fine = el.querySelector('.knob[data-knob="fine"]');
    assert(fine && fine.classList.contains('modulatable'), 'fine knob is not a mod hole');
    assert(!pitch.dataset.knob, 'pitch knob should not be a mod hole');

    const m = rack.graft('mouth', 40, 300);
    const mel = organByType('mouth');
    const mute = mel.querySelector('.toggle');
    assert(mute, 'mouth has no mute toggle');
    mute.click();
    assert(m.params.mute === 1, `mute ${m.params.mute}`);
    mute.click();
    assert(m.params.mute === 0, `unmute ${m.params.mute}`);
    const vol = mel.querySelector('.knob[aria-label="VOLUME"]');
    vol.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    assert(m.params.volume === 0, `Home volume ${m.params.volume}`);
    vol.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    assert(m.params.volume === 1, `End volume ${m.params.volume}`);

    rack.remove(w.id);
    rack.remove(m.id);
    return 'pitch/wave/mute/volume';
  });

  await check('ui', 'SYNC waits for a clock and then reads in note divisions', async () => {
    const lung = rack.graft('lung', 40, 40);
    const lungEl = organByType('lung');
    const sync = lungEl.querySelector('.prow[data-kind="toggle"] .toggle');
    const rate = lungEl.querySelector('.prow[data-kind="knob"] .pvalue');
    const rateKnob = lungEl.querySelector('.prow[data-kind="knob"] .knob');
    assert(sync, 'LUNG has no SYNC toggle');
    assert(sync.disabled, 'SYNC was clickable with no clock');
    assert(sync.getAttribute('aria-label').includes('SYNC OFF'), 'gated SYNC has no button name');
    assert(sync.getAttribute('aria-label').includes('CLK'), 'gated SYNC does not name the clock hole');
    assert(rate.textContent.endsWith('HZ'), `free RATE reads ${rate.textContent}`);

    // A constant voltage in CLK is not a clock: only the CLOCK organ can open SYNC.
    const fixed = rack.graft('bowl', 40, 300);
    off.connect(fixed.id, 'out', lung.id, 'clock');
    assert(sync.disabled, 'SYNC opened on a cable that is not a clock');
    rack.remove(fixed.id);

    // The CLOCK cable alone opens the switch; RUN does not need to be on yet.
    const clock = rack.graft('clock', 40, 300);
    off.connect(clock.id, 'clk', lung.id, 'clock');
    assert(!sync.disabled, 'SYNC stayed disabled with only a clock cable');
    sync.click();
    assert(lung.params.sync === 1, 'SYNC did not set with a stopped clock');
    assert(rate.textContent.endsWith('HZ'), `stopped clock RATE reads ${rate.textContent}`);

    // RUN starts the clock: the switch was already on and now follows it.
    off.playing = true;
    off.emit('transport', { playing: true, bpm: off.bpm });
    assert(lung.params.sync === 1, 'SYNC dropped when RUN started');
    assert(/^\d+\/\d+$/.test(rate.textContent), `synced RATE reads ${rate.textContent}`);
    assert(rateKnob.getAttribute('aria-valuetext') === rate.textContent, 'synced RATE has a stale accessible value');
    assert(!sync.classList.contains('gated'), 'working SYNC still looks waiting');

    // Stop RUN while SYNC is still on: SYNC keeps working, but with no pulse the
    // LFO runs free and the readout is honest. The switch can still be cleared.
    off.playing = false;
    off.emit('transport', { playing: false, bpm: off.bpm });
    assert(!sync.disabled, 'ON SYNC was trapped after RUN stopped');
    assert(rate.textContent.endsWith('HZ'), `waiting RATE still reads ${rate.textContent}`);
    assert(rateKnob.getAttribute('aria-valuetext') === rate.textContent, 'waiting RATE has a stale accessible value');
    sync.click();
    assert(lung.params.sync === 0, 'SYNC did not clear after RUN stopped');
    assert(!sync.disabled, 'SYNC became unusable while stopped with a clock cable');
    sync.click();
    assert(lung.params.sync === 1, 'SYNC did not set again while stopped');
    rack.remove(clock.id);
    assert(!sync.disabled, 'SYNC lost the cable event');
    rack.remove(lung.id);

    const well = rack.graft('well', 40, 40);
    const wellEl = organByType('well');
    const wellSync = wellEl.querySelector('.prow[data-kind="toggle"] .toggle');
    const time = wellEl.querySelector('.prow[data-kind="knob"] .pvalue');
    assert(wellSync && wellSync.disabled, 'WELL SYNC was clickable while stopped');
    assert(wellSync.getAttribute('aria-label').includes('RUN'), 'WELL gate does not name RUN');
    assert(time.textContent.endsWith('MS'), `free TIME reads ${time.textContent}`);

    off.playing = true;
    off.emit('transport', { playing: true, bpm: off.bpm });
    assert(!wellSync.disabled, 'WELL SYNC stayed disabled while running');
    wellSync.click();
    assert(well.params.sync === 1, 'WELL SYNC did not set');
    assert(/^\d+\/\d+$/.test(time.textContent), `synced TIME reads ${time.textContent}`);

    off.playing = false;
    off.emit('transport', { playing: false, bpm: off.bpm });
    assert(!wellSync.disabled, 'WELL SYNC could not be turned off after the clock stopped');
    assert(time.textContent.endsWith('MS'), `waiting TIME still reads ${time.textContent}`);
    wellSync.click();
    assert(well.params.sync === 0, 'WELL SYNC did not clear');
    assert(wellSync.disabled, 'WELL SYNC became clickable again while stopped');
    rack.remove(well.id);
    return 'cable-gated LUNG · RUN-gated WELL · divisions';
  });

  await check('ui', 'dragging a knob and shift-dragging it both move the value', async () => {
    const w = rack.graft('wheezer', 40, 40);
    const el = organByType('wheezer');
    const pitch = el.querySelector('.knob[aria-label="PITCH"]');
    const r = pitch.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const opts = { bubbles: true, cancelable: true, pointerId: 11, pointerType: 'mouse' };
    pitch.dispatchEvent(new PointerEvent('pointerdown', { ...opts, clientX: x, clientY: y }));
    window.dispatchEvent(new PointerEvent('pointermove', { ...opts, clientX: x, clientY: y - 40 }));
    window.dispatchEvent(new PointerEvent('pointerup', { ...opts, clientX: x, clientY: y - 40 }));
    const coarse = w.params.pitch;
    assert(coarse !== -12, `drag did not move pitch (${coarse})`);
    pitch.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    assert(w.params.pitch === -12, 'dblclick did not reset pitch');
    pitch.dispatchEvent(new PointerEvent('pointerdown', { ...opts, clientX: x, clientY: y, shiftKey: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { ...opts, clientX: x, clientY: y - 40, shiftKey: true }));
    window.dispatchEvent(new PointerEvent('pointerup', { ...opts, clientX: x, clientY: y - 40, shiftKey: true }));
    const fine = w.params.pitch;
    assert(Math.abs(fine + 12) < Math.abs(coarse + 12), `shift-drag was not finer (${coarse} vs ${fine})`);
    rack.remove(w.id);
    return `coarse ${coarse} · fine ${fine}`;
  });

  await check('ui', 'poking the SPINE bars edits a step', async () => {
    const inst = rack.graft('spine', 40, 40);
    const canvas = organByType('spine').querySelector('canvas.editable');
    assert(canvas, 'spine bars are not marked editable');
    const before = inst.data.steps.slice();
    const r = canvas.getBoundingClientRect();
    const opts = { bubbles: true, cancelable: true, pointerId: 12, pointerType: 'mouse' };
    canvas.dispatchEvent(new PointerEvent('pointerdown', {
      ...opts, clientX: r.left + 8, clientY: r.top + 2,
    }));
    canvas.dispatchEvent(new PointerEvent('pointerup', {
      ...opts, clientX: r.left + 8, clientY: r.top + 2,
    }));
    assert(inst.data.steps[0] !== before[0], `step 0 stayed ${before[0]}`);
    assert(inst.data.steps[0] > 0.5, `top of the bar should be positive, got ${inst.data.steps[0]}`);
    rack.remove(inst.id);
    return `${before[0]} → ${inst.data.steps[0].toFixed(2)}`;
  });

  await check('ui', 'excising an organ removes its jacks and cables', async () => {
    const w = rack.graft('wheezer', 40, 40);
    const m = rack.graft('mouth', 40, 300);
    off.connect(w.id, 'out', m.id, 'a');
    assert(world.querySelectorAll('.cable').length === 1, 'setup cable missing');
    rack.remove(w.id);
    assert(off.modules.size === 1 && off.cables.size === 0, 'engine kept the excised organ');
    assert(!organByType('wheezer'), 'DOM kept the excised organ');
    assert(world.querySelectorAll('.cable').length === 0, 'DOM kept the cable');
    rack.remove(m.id);
    return 'removed';
  });

  await check('ui', 'CLEAR empties the room and its selection in one step', async () => {
    const w = rack.graft('wheezer', 40, 40);
    const m = rack.graft('mouth', 40, 300);
    const cable = off.connect(w.id, 'out', m.id, 'a');
    rack.cables.select(cable.id);
    assert(rack.cables.selected === cable.id, 'setup did not select the cable');
    // The click guard uses a short time window; retry once if another test
    // just ended a drag.
    rack.cables.clickJack(w.id, 'out', 'out');
    if (!rack.cables.armed) {
      await sleep(260);
      rack.cables.clickJack(w.id, 'out', 'out');
    }
    assert(rack.cables.armed, 'setup did not arm a jack');
    assert(off.modules.size === 2 && off.cables.size === 1, 'setup did not build the room');
    rack.clear();
    assert(off.modules.size === 0, `engine kept ${off.modules.size} organs`);
    assert(off.cables.size === 0, `engine kept ${off.cables.size} cables`);
    assert(rack.ui.size === 0, `rack kept ${rack.ui.size} panels`);
    assert(world.querySelectorAll('.organ').length === 0, 'DOM kept an organ');
    assert(world.querySelectorAll('.cable').length === 0, 'DOM kept a cable');
    assert(rack.cables.selected === null, 'a cable is still selected');
    assert(rack.cables.armed === null, 'a jack is still armed');
    rack.clear();
    return '2 organs + 1 cable → empty';
  });

  await check('ui', 'the CLEAR button arms, cancels, times out and clears on the second click', async () => {
    const button = document.createElement('button');
    button.type = 'button';
    const status = document.createElement('div');
    status.setAttribute('role', 'status');
    document.body.append(button, status);
    let clears = 0;
    let empty = false;
    let pending = null;
    let cancelled = 0;
    const said = [];
    const control = createClearControl({
      button,
      status,
      isRoomEmpty: () => empty,
      clear: () => { clears++; },
      whisper: (text) => said.push(text),
      setTimer: (fn, ms) => {
        pending = { fn, ms };
        return 7;
      },
      clearTimer: () => { cancelled++; pending = null; },
    });
    const nameHasLabel = () => button.getAttribute('aria-label').toLowerCase().includes(button.textContent.toLowerCase());

    assert(button.textContent === 'CLEAR' && !control.armed, 'button did not start idle');
    assert(nameHasLabel(), 'idle visible label is not in the accessible name');
    button.click();
    assert(control.armed && button.textContent === 'CLEAR ALL?', 'first click did not arm with a clear scope');
    assert(button.classList.contains('armed'), 'armed style was not applied');
    assert(nameHasLabel(), 'armed visible label is not in the accessible name');
    assert(status.textContent.includes('Click again'), 'arm was not announced');
    assert(pending && pending.ms === 3000, 'arm window is not three seconds');
    assert(clears === 0, 'first click cleared the room');

    button.click();
    assert(cancelled === 1, 'second click did not cancel the arm timer');
    assert(clears === 1, `two clicks cleared ${clears} times`);
    assert(!control.armed && button.textContent === 'CLEAR', 'button stayed armed after clearing');
    assert(nameHasLabel(), 'aria-label did not reset with the visible label');
    assert(said.some((t) => t.includes('Room cleared')), 'no clear confirmation was said');

    button.click();
    const arm = pending;
    assert(control.armed && arm, 'button did not re-arm');
    arm.fn();
    assert(!control.armed && button.textContent === 'CLEAR', 'timer expiry did not disarm');
    assert(status.textContent.includes('cancelled'), 'timeout was not announced');
    assert(clears === 1, 'timer expiry cleared the room');

    empty = true;
    button.click();
    assert(!control.armed, 'empty room armed the button');
    assert(clears === 1, 'empty room cleared again');
    assert(said.some((t) => t.includes('already empty')), 'empty room had no message');
    button.remove();
    status.remove();
    return 'arm → cancel → timeout → empty';
  });

  await check('ui', 'loading a patch rebuilds the room through the UI', async () => {
    const body = patch(
      [
        mod('w', 'wheezer', { pitch: -7 }),
        mod('h', 'hollowbox', { cutoff: 0.3 }),
        mod('m', 'mouth', { volume: 0.5 }),
      ],
      [
        wire('w', 'out', 'h', 'in'),
        wire('h', 'out', 'm', 'a', 0.7),
      ],
    );
    off.load(body);
    assert(off.modules.size === 3 && off.cables.size === 2, `loaded ${off.modules.size}/${off.cables.size}`);
    assert(world.querySelectorAll('.organ').length === 3, 'DOM did not rebuild three organs');
    assert(world.querySelectorAll('.cable').length === 2, 'DOM did not draw two cables');
    off.load(patch([mod('only', 'mouth')], []));
    assert(off.modules.size === 1 && off.cables.size === 0, 'second load did not clear the room');
    assert(world.querySelectorAll('.organ').length === 1, 'DOM kept the old organs');
    off.clear();
    return '3 → 1';
  });

  await check('ui', 'the room refuses a 25th organ', async () => {
    let limits = 0;
    const stop = off.on('limit', () => limits++);
    for (let i = 0; i < 24; i++) {
      assert(rack.graft('mouth', 20 + i * 4, 20), `graft ${i + 1} refused`);
    }
    const extra = rack.graft('mouth', 20, 20);
    stop();
    assert(extra === null, 'a 25th organ was grafted');
    assert(limits === 1, `limit event fired ${limits} times`);
    assert(off.modules.size === 24, `room has ${off.modules.size}`);
    off.clear();
    assert(world.querySelectorAll('.organ').length === 0, 'DOM did not clear');
    return '24 max';
  });

  await check('ui', 'every display draws without throwing', async () => {
    const types = ['eye', 'spine', 'clock', 'mouth'];
    const problems = [];
    for (const type of types) {
      const inst = rack.graft(type, 40, 40);
      if (!inst || !inst.render) {
        problems.push(`${type}: no renderer`);
        continue;
      }
      const el = organByType(type);
      const canvas = el.querySelector('canvas');
      if (!canvas) {
        problems.push(`${type}: no canvas`);
        continue;
      }
      try {
        inst.render(canvas.getContext('2d'), canvas.width, canvas.height, 0.7);
      } catch (err) {
        problems.push(`${type}: ${err.message}`);
      }
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let lit = 0;
      let bright = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 0) {
          lit++;
          // A renderer that only clears and fills the ink background would
          // pass an alpha check; this requires actual lit pixels.
          if (data[i] + data[i + 1] + data[i + 2] > 200) bright++;
        }
      }
      if (lit < 20) problems.push(`${type}: blank display`);
      if (bright < 20) problems.push(`${type}: display painted no content`);
      rack.remove(inst.id);
    }
    assert(!problems.length, problems.join(' | '));
    return `${types.length} displays`;
  });

  await check('ui', 'settings expose every default and can be changed and reset', async () => {
    resetSettings();
    const settings = getSettings();
    for (const [key, value] of Object.entries(DEFAULTS)) {
      assert(settings[key] === value, `${key} is ${settings[key]}, want ${value}`);
    }
    setSetting('cableLight', 0.25);
    assert(getSettings().cableLight === 0.25, 'cableLight did not change');
    setSetting('glitch', 'nope');
    assert(getSettings().glitch === 'low', 'invalid glitch was accepted');
    resetSettings();
    assert(getSettings().cableLight === DEFAULTS.cableLight, 'reset did not restore cableLight');
    return `${Object.keys(DEFAULTS).length} settings`;
  });

  await check('ui', 'a setting saved by another tab reaches this one', async () => {
    // The dev page writes the same key from its own window. The storage event
    // is what carries that change into a running instrument.
    resetSettings();
    let seen = null;
    const off = onSettings((snap) => { seen = snap; });
    window.dispatchEvent(new StorageEvent('storage', {
      key: 'orifice.settings.v1',
      newValue: JSON.stringify({ ...DEFAULTS, cableLight: 0.55, glitch: 'off' }),
    }));
    off();
    assert(seen, 'the storage event told no listener');
    assert(getSettings().cableLight === 0.55, `cableLight is ${getSettings().cableLight}, want 0.55`);
    assert(getSettings().glitch === 'off', `glitch is ${getSettings().glitch}, want off`);
    window.dispatchEvent(new StorageEvent('storage', { key: 'something.else', newValue: '1' }));
    assert(getSettings().cableLight === 0.55, 'a foreign key changed the settings');
    resetSettings();
    return 'reloaded from the event';
  });

  await check('ui', 'the rack frames and finds free space', async () => {
    const a = rack.graft('wheezer', 600, 400);
    const b = rack.graft('mouth', 600, 400);
    assert(a && b, 'graft failed');
    const spot = rack.nearestFree(600, 400, 200);
    assert(Number.isFinite(spot.x) && Number.isFinite(spot.y), 'nearestFree returned junk');
    rack.centerOn(600, 400);
    rack.frame();
    assert(Number.isFinite(rack.rack.scrollLeft), 'scrollLeft is not finite');
    const centre = rack.viewCentre();
    assert(Number.isFinite(centre.x) && Number.isFinite(centre.y), 'viewCentre returned junk');
    off.clear();
    return 'framed';
  });
}
