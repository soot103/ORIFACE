import '@fontsource/anton/400.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import './style.css';
import { Engine } from './audio/engine.js';
import { createRack } from './ui/rack.js';
import { createDrawer } from './ui/drawer.js';
import { ORGAN_DEFS } from './audio/organs/index.js';
import { playArrival } from './ui/boot.js';
import { createWhisper } from './ui/whisper.js';
import { createClearControl } from './ui/clear.js';
import { createPanels, useLoadPatch } from './ui/panels.js';
import * as model from './patch/model.js';
import { drawScope } from './ui/scope.js';
import { drawFace } from './ui/face.js';
import { renderOffline } from './audio/measure.js';
import { installDitherVars } from './fx/dither.js';
import { createLevels } from './fx/levels.js';
import { createOcean } from './fx/ocean.js';
import { createGlitch } from './fx/glitch.js';
import { quality } from './fx/quality.js';

installDitherVars();

const engine = new Engine();
// Displays are drawn by the UI layer; organs only produce the numbers.
engine.renderers = { scope: drawScope, face: drawFace };
const whisper = createWhisper();
const levels = createLevels(engine);

// The load gauge rides the rack's display tick instead of a sixth frame loop.
let paintLoadFrame = null;
const rack = createRack({ engine, onFrame: (now) => paintLoadFrame && paintLoadFrame(now) });
engine.on('change', () => scheduleSave());

// One async load for every patch source (a patch file, a kept patch, the dev page).
// `from` is the name of where the patch came from, and starts the clock when the
// patch asks for it, so a patch with a clocked organ runs on load.
async function loadPatch(patch, from) {
  try {
    // Loading is a gesture: wake the machine first, so a first click cannot
    // fail with "the machine is asleep".
    await engine.open();
    engine.load(patch);
    engine.setBpm(patch.bpm || 96);
    rack.frame();
    const needsClock = patch.modules.some((m) => ORGAN_DEFS[m.type] && ORGAN_DEFS[m.type].needsClock);
    if (needsClock) engine.play();
    return true;
  } catch (err) {
    console.error(err);
    whisper(`Could not load ${from}.`);
    return false;
  }
}
useLoadPatch(loadPatch);

const panels = createPanels({ engine, rack, whisper });

engine.mount = (type, x, y, params, data) => rack.graft(type, x, y, params, data);
engine.unmount = (id) => rack.remove(id);

createDrawer({
  onPick: (type) => {
    const centre = rack.viewCentre();
    const spot = rack.nearestFree(centre.x - 120, centre.y - 120, 248);
    rack.graft(type, spot.x, spot.y);
  },
});

const ocean = createOcean({
  canvas: document.getElementById('ocean'),
  levels,
  getScroll: () => ({ x: rack.rack.scrollLeft, y: rack.rack.scrollTop }),
});

const glitch = createGlitch({
  wordmark: document.querySelector('.brand-name'),
  ocean,
  isPlaying: () => engine.playing,
});
engine.on('connect', (cable) => {
  if (engine.loading) return;
  const a = engine.modules.get(cable.a);
  const b = engine.modules.get(cable.b);
  glitch.connect(a && a.el, b && b.el);
});
engine.on('clip', (inst) => glitch.clip(inst && inst.el));
engine.on('spawn', (inst) => glitch.spawn(inst && inst.el));
engine.on('clock', (c) => {
  if (engine.playing && c.tick % (c.ppqn * 4) === 0 && Math.random() < 0.15) glitch.tear();
});

// ------------------------------------------------------------------- saving

// How long a change waits before it is written. The dev page lowers it to see
// each step; the default is long enough that a drag writes once.
let saveDelay = 450;
let saveTimer = null;
function flushSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (engine.ctx) model.saveBody(engine.serialize());
}
function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, saveDelay);
}

// Background tabs throttle timers, so write the patch the moment we go away.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushSave();
});
window.addEventListener('pagehide', flushSave);

// ------------------------------------------------------------------- the bar

const playBtn = document.getElementById('play');
const bpmVal = document.getElementById('bpm-val');
const loadEl = document.getElementById('load');
const loadBlocks = loadEl ? [...loadEl.children] : [];

function paintTransport() {
  playBtn.textContent = engine.playing ? 'STOP' : 'RUN';
  playBtn.classList.toggle('on', engine.playing);
  bpmVal.textContent = String(engine.bpm);
}
engine.on('transport', paintTransport);

// On the beat, only the RUN block and the CLOCK's output hole move.
engine.on('clock', (c) => {
  if (c.tick % c.ppqn !== 0) return;
  const ctx = engine.ctx;
  const delay = Math.max(0, (c.time - (ctx ? ctx.currentTime : 0)) * 1000);
  setTimeout(() => {
    if (!engine.playing) return;
    playBtn.classList.add('beat');
    setTimeout(() => playBtn.classList.remove('beat'), 110);
    const clock = [...engine.modules.values()].find((m) => m.type === 'clock');
    if (!clock || !clock.el) return;
    const jack = clock.el.querySelector('.jack[data-port="clk"]');
    if (!jack) return;
    jack.classList.add('beat');
    setTimeout(() => jack.classList.remove('beat'), 110);
  }, delay);
});

async function toggleTransport() {
  try {
    await engine.open();
    if (engine.playing) engine.stop();
    else engine.play();
  } catch (err) {
    console.error(err);
    whisper('Audio could not start. Try a click first.');
  }
}

playBtn.addEventListener('click', toggleTransport);

async function nudgeBpm(delta) {
  try {
    await engine.open();
    engine.setBpm(engine.bpm + delta);
  } catch (err) {
    console.error(err);
  }
}
document.getElementById('bpm-down').addEventListener('click', () => nudgeBpm(-4));
document.getElementById('bpm-up').addEventListener('click', () => nudgeBpm(4));

document.getElementById('btn-specimens').addEventListener('click', () => panels.patches());
document.getElementById('btn-help').addEventListener('click', () => panels.help());
document.getElementById('btn-set').addEventListener('click', () => panels.settings());

document.getElementById('btn-keep').addEventListener('click', () => {
  try {
    const list = model.loadKept();
    const name = `PATCH ${String(list.length + 1).padStart(2, '0')}`;
    list.unshift({ name, at: Date.now(), patch: engine.serialize() });
    const ok = model.saveKept(list.slice(0, 24));
    if (!ok) whisper('Could not save. Storage is full or blocked.');
  } catch (err) {
    console.error(err);
    whisper('Could not save that patch.');
  }
});

// CLEAR empties the room, so it takes two clicks: the first arms it for three
// seconds, the second excises everything. KEPT patches and settings stay.
createClearControl({
  button: document.getElementById('btn-clear'),
  status: document.getElementById('clear-status'),
  isRoomEmpty: () => engine.modules.size === 0,
  clear: () => rack.clear(),
  whisper,
});

// ------------------------------------------------------------- blocking messages

engine.on('limit', () => whisper('Room full. Excise an organ.'));
engine.on('loaded', paintTransport);

// --------------------------------------------------------------- the load gauge

let lastFrame = performance.now();
let smoothed = 16.7;
let lastLit = -1;
function paintLoad(now) {
  const dt = now - lastFrame;
  lastFrame = now;
  // A 60 Hz frame is the empty gauge; only time beyond the frame budget fills
  // it. This is the main thread's actual pressure, not a fixed idle offset.
  smoothed = smoothed * 0.9 + Math.min(50, Math.max(0, dt)) * 0.1;
  const load = Math.max(0, Math.min(1, (smoothed - 16.7) / 33.3));
  const lit = Math.round(load * loadBlocks.length);
  if (lit !== lastLit) {
    lastLit = lit;
    for (let i = 0; i < loadBlocks.length; i++) {
      loadBlocks[i].classList.toggle('on', i < lit);
    }
  }
}
paintLoadFrame = paintLoad;

// ------------------------------------------------------------------- keyboard

window.addEventListener('keydown', async (e) => {
  const tag = (document.activeElement && document.activeElement.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (e.key === 'Escape') {
    if (panels.isOpen()) panels.close();
    else rack.cables.clearSelection();
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    const sel = rack.cables.selected;
    if (sel) {
      rack.cables.drop(sel);
      e.preventDefault();
    }
    return;
  }
  if (e.key === ' ' && tag !== 'BUTTON') {
    e.preventDefault();
    await toggleTransport();
  }
});

// ------------------------------------------------------------------ the waking

window.addEventListener('pointerdown', async () => {
  if (!engine.ctx) return;
  if (engine.ctx.state === 'suspended') {
    try { await engine.ctx.resume(); } catch { /* ignored */ }
  }
});

// ---------------------------------------------------------------- the arrival

const saved = model.loadBody();
const seen = model.hasSeen();
const appEl = document.getElementById('app');
let booted = false;
let bootTask = null;

function showWorkspace() {
  appEl.classList.add('awake');
}

function bootBody() {
  if (booted) return Promise.resolve();
  if (bootTask) return bootTask;
  bootTask = (async () => {
    try {
      await engine.open();
    } catch (err) {
      console.error(err);
      whisper('Audio could not start. Try a recent Chrome, Firefox or Safari.', 12000);
      return;
    }
    booted = true;
    if (!seen) model.markSeen();
    if (saved && saved.modules.length) {
      try {
        engine.load(saved);
        engine.setBpm(saved.bpm || 96);
        rack.frame();
      } catch (err) {
        console.error(err);
        whisper('The saved patch could not be rebuilt.');
      }
    }
    paintTransport();
  })().finally(() => { bootTask = null; });
  return bootTask;
}

if (seen) {
  // A returning player goes straight to the room. The suspended context wakes
  // on the first gesture; the saved body is rebuilt as soon as worklets load.
  const arrival = document.getElementById('arrival');
  if (arrival) arrival.hidden = true;
  showWorkspace();
  bootBody();
  window.addEventListener('pointerdown', () => { if (!booted) bootBody(); }, { once: true });
  window.addEventListener('keydown', () => { if (!booted) bootBody(); }, { once: true });
} else {
  // The overlay's one job is a gesture for the AudioContext. Its audio attempt
  // gets a bounded wait so a slow context cannot hold the room hostage.
  let audioAttempt = null;
  playArrival({
    onFirstInput: () => {
      audioAttempt = engine.open();
      return audioAttempt;
    },
  }).then(async () => {
    showWorkspace();
    if (audioAttempt) {
      try {
        await Promise.race([
          audioAttempt,
          new Promise((_, reject) => setTimeout(() => reject(new Error('audio context did not open')), 8000)),
        ]);
      } catch (err) {
        console.error(err);
      }
    }
    bootBody();
  });
}

// A small, honest handle for the curious and for automated checks.
window.ORIFICE = {
  engine,
  rack,
  patch: () => engine.serialize(),
  loadPatch,
  panels,
  quality: () => ({ ...quality }),
  dev: {
    get saveDelay() { return saveDelay; },
    set saveDelay(ms) {
      const v = Number(ms);
      if (Number.isFinite(v)) saveDelay = Math.max(0, Math.min(5000, Math.round(v)));
    },
    get forcedReduced() { return quality.forced; },
    set forcedReduced(on) { quality.forced = !!on; },
  },
  transport: () => toggleTransport(),
  clear: () => {
    if (engine.modules.size) rack.clear();
  },
  async renderTest(patch, seconds = 2.4) {
    const off = await Engine.offline(seconds);
    off.load(patch || engine.serialize());
    return renderOffline(Engine, off, seconds);
  },
  help: () => console.info('ORIFICE: window.ORIFICE.patch() / .loadPatch(patch) / .transport() / .clear() / .renderTest() / .quality() / .flushSave() / .rack / .engine'),
  flushSave,
};
