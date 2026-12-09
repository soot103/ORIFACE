// The app itself, not a stand-in: the real index.html in an iframe, its real
// buttons clicked, its real engine read back. These are the only checks that
// prove the top bar, saving and specimen loading are wired to the machine.
//
// The frame lives under /tests/, so its "returning body" (the auto-loaded
// autosave) is ours alone and cannot disturb a patch kept by the real app.

import { assert, finish, state } from './harness.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const secs = (n) => new Promise((r) => wait(n * 1000));

/** Poll until fn returns something truthy, or the deadline passes. */
async function until(fn, ms = 8000, every = 40) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v) return v;
    } catch { /* not ready yet */ }
    await wait(every);
  }
  return null;
}

function record(group, name, ok, detail = '') {
  state.results.push({ group, name, ok, detail, at: Date.now() - state.started });
  if (ok) state.passed++;
  else state.failed++;
  const log = document.getElementById('log');
  if (log) {
    const line = document.createElement('div');
    line.className = ok ? 'p' : 'f';
    line.textContent = `${ok ? 'PASS' : 'FAIL'} [${group}] ${name}${detail ? ` — ${detail}` : ''}`;
    log.appendChild(line);
  }
  const summary = document.getElementById('summary');
  if (summary) summary.textContent = `${state.passed} passed · ${state.failed} failed · ${state.skipped} skipped`;
  return ok;
}

/** Run one check; a thrown error is a failure, and a thrown string is the detail. */
async function check(name, fn) {
  state.progress = name;
  try {
    const detail = await fn();
    return record('shell', name, true, typeof detail === 'string' ? detail : '');
  } catch (err) {
    return record('shell', name, false, err && err.message ? err.message : String(err));
  }
}

function mount() {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.className = 'app-under-test';
    // Off-screen, not hidden: a hidden frame gets no animation frames and its
    // timers are throttled, which would stall the arrival it is meant to drive.
    frame.style.cssText = 'position:fixed;left:-2000px;top:0;width:1280px;height:800px;border:0;pointer-events:none;';
    frame.title = 'the app under test';
    frame.addEventListener('load', () => resolve(frame), { once: true });
    frame.src = '/index.html';
    document.body.appendChild(frame);
  });
}

const win = (frame) => frame.contentWindow;
const doc = (frame) => frame.contentDocument;

/**
 * Press the page the way a visitor does. The arrival listens on the window,
 * so the press is dispatched on the overlay itself (the topmost thing on
 * screen) and has to bubble through the window to count.
 */
function touch(frame) {
  const w = win(frame);
  const host = doc(frame).getElementById('arrival');
  host.dispatchEvent(new (w.PointerEvent)('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse' }));
}

/** The arrival waits for a gesture; then the overlay must leave and the machine open. */
async function boot(frame) {
  return until(() => {
    const w = win(frame);
    if (!w.ORIFACE) return null;
    const arrival = doc(frame).getElementById('arrival');
    if (!arrival || arrival.hidden) return w.ORIFACE;
    if (!arrival.classList.contains('on')) return null;
    touch(frame);
    return null;
  }, 10000, 80);
}

/** A tap: the arrival needs a second press once its typing has finished. */
async function tap(frame) {
  const arrival = doc(frame).getElementById('arrival');
  if (arrival && !arrival.hidden) touch(frame);
  await secs(0.4);
  if (arrival && !arrival.hidden) touch(frame);
}

export async function shellTests() {
  state.groups = state.groups || {};

  let frame = null;
  try {
    frame = await Promise.race([mount(), secs(10).then(() => null)]);
  } catch (err) {
    record('shell', 'the app page loads', false, err.message);
    return;
  }
  if (!frame) {
    record('shell', 'the app page loads', false, 'the frame never loaded');
    return;
  }

  await check('the arrival opens the machine on the first touch', async () => {
    await tap(frame);
    const app = await boot(frame);
    assert(app, 'the arrival overlay never lifted');
    assert(app.engine.ctx, 'no AudioContext was opened');
    assert(doc(frame).getElementById('app').classList.contains('awake'), 'the app never woke');
    assert(doc(frame).getElementById('play').textContent === 'RUN', 'the transport did not start as RUN');
    return `${app.engine.ctx.state} · ${app.engine.ctx.sampleRate} Hz`;
  });

  await check('RUN and STOP drive the transport and the button says so', async () => {
    const app = win(frame).ORIFACE;
    const play = doc(frame).getElementById('play');
    let ticks = 0;
    const off = app.engine.on('clock', () => { ticks++; });
    play.click();
    assert(await until(() => app.engine.playing, 4000), 'RUN did not start the clock');
    assert(play.textContent === 'STOP', `button says ${play.textContent} while playing`);
    assert(play.classList.contains('on'), 'the running lamp is not lit');
    await secs(0.5);
    play.click();
    assert(await until(() => !app.engine.playing, 4000), 'STOP did not stop the clock');
    off();
    assert(play.textContent === 'RUN', `button says ${play.textContent} while stopped`);
    assert(!play.classList.contains('on'), 'the lamp stayed lit');
    assert(ticks > 0, 'the clock never ticked while running');
    return `${ticks} ticks`;
  });

  await check('the BPM buttons move the tempo and the readout', async () => {
    const app = win(frame).ORIFACE;
    const up = doc(frame).getElementById('bpm-up');
    const down = doc(frame).getElementById('bpm-down');
    const val = () => Number(doc(frame).getElementById('bpm-val').textContent);
    const start = val();
    up.click();
    assert(await until(() => val() !== start, 2000), 'the readout never moved');
    assert(val() === start + 4 && app.engine.bpm === start + 4, `+ gave ${val()} / ${app.engine.bpm}`);
    down.click();
    assert(await until(() => val() === start, 2000), `− left ${val()}, want ${start}`);
    for (let i = 0; i < 40; i++) down.click();
    assert(app.engine.bpm === 30, `BPM floor is ${app.engine.bpm}`);
    for (let i = 0; i < 80; i++) up.click();
    assert(app.engine.bpm === 220, `BPM ceiling is ${app.engine.bpm}`);
    for (let i = 0; i < 34; i++) down.click();
    return `30..220, back to ${app.engine.bpm}`;
  });

  await check('a graft from the drawer reaches the room and the autosave', async () => {
    const app = win(frame).ORIFACE;
    app.engine.clear();
    const pick = doc(frame).querySelector('.drawer-list .chip[data-type="wheezer"]');
    assert(pick, 'the drawer has no WHEEZER chip');
    pick.click();
    assert(await until(() => app.engine.modules.size === 1, 3000), 'the drawer pick grafted nothing');
    const grafted = [...app.engine.modules.values()][0];
    assert(grafted.type === 'wheezer', `grafted ${grafted.type}`);
    assert(doc(frame).querySelector('.organ[data-type="wheezer"]'), 'the grafted organ has no panel');
    // Saving is debounced; leaving the tab must flush it.
    app.flushSave();
    const saved = JSON.parse(win(frame).localStorage.getItem('oriface.body.v1') || 'null');
    assert(saved, 'nothing was saved');
    assert(saved.modules.length === 1 && saved.modules[0].type === 'wheezer', `saved ${JSON.stringify(saved.modules.map((m) => m.type))}`);
    return `wheezer · saved`;
  });

  await check('KEEP stores the body and PATCHES lists it', async () => {
    const app = win(frame).ORIFACE;
    doc(frame).getElementById('btn-keep').click();
    const kept = await until(() => {
      try { return JSON.parse(win(frame).localStorage.getItem('oriface.kept.v1')); } catch { return null; }
    }, 2000);
    assert(Array.isArray(kept) && kept.length === 1, `kept ${kept ? kept.length : 'nothing'}`);
    assert(kept[0].patch.modules.length === app.engine.modules.size, 'the kept body has the wrong organ count');
    doc(frame).getElementById('btn-specimens').click();
    const rows = await until(() => {
      const list = doc(frame).querySelectorAll('#modal .spec-pick');
      return list.length ? list : null;
    }, 3000);
    assert(rows, 'the patches dialog never opened');
    const text = doc(frame).getElementById('modal').textContent;
    assert(text.includes('KEPT PATCHES'), 'the kept patch is not listed');
    assert(text.includes(kept[0].name), `"${kept[0].name}" is not listed`);
    return `${rows.length} rows`;
  });

  await check('a kept patch loads through the real dialog', async () => {
    const app = win(frame).ORIFACE;
    const modal = doc(frame).getElementById('modal');
    const rows = [...modal.querySelectorAll('.spec-pick')];
    assert(rows.length === 1, `${rows.length} rows, want the one kept patch`);
    const pick = rows[0];
    const name = pick.querySelector('.spec-name').textContent;
    const kept = JSON.parse(win(frame).localStorage.getItem('oriface.kept.v1'))[0];
    assert(name === kept.name, `the dialog listed "${name}", not "${kept.name}"`);
    pick.click();
    assert(await until(() => app.engine.modules.size === kept.patch.modules.length, 4000), `loaded ${app.engine.modules.size} organs, kept patch has ${kept.patch.modules.length}`);
    assert(app.engine.cables.size === kept.patch.cables.length, `loaded ${app.engine.cables.size} cables, want ${kept.patch.cables.length}`);
    assert(doc(frame).querySelectorAll('.organ').length === kept.patch.modules.length, 'panels do not match the loaded body');
    return `${name}: ${kept.patch.modules.length} organs, ${kept.patch.cables.length} cables`;
  });

  await check('reloading the page brings the body back', async () => {
    const w = win(frame);
    const app = w.ORIFACE;
    app.engine.setBpm(84);
    app.flushSave();
    const want = app.engine.serialize();
    assert(want.modules.length > 0, 'nothing to bring back');
    w.localStorage.setItem('oriface.seen.v1', '1');

    const loaded = new Promise((resolve) => {
      frame.addEventListener('load', () => resolve(true), { once: true });
      setTimeout(() => resolve(false), 9000);
    });
    w.location.reload();
    assert(await loaded, 'the page did not reload within 9s');
    await secs(1);

    await tap(frame);
    const again = await boot(frame);
    assert(again, 'the reloaded page never opened');
    assert(await until(() => again.engine.modules.size === want.modules.length, 4000), `came back with ${again.engine.modules.size} of ${want.modules.length} organs`);
    const got = again.engine.serialize();
    assert(got.cables.length === want.cables.length, `came back with ${got.cables.length} of ${want.cables.length} cables`);
    assert(got.bpm === 84, `came back at ${got.bpm} bpm`);
    assert(Number(doc(frame).getElementById('bpm-val').textContent) === 84, 'the BPM readout did not follow');
    assert(doc(frame).querySelectorAll('.organ').length === want.modules.length, 'panels did not rebuild');
    return `${got.modules.length} organs · ${got.cables.length} cables · ${got.bpm} bpm`;
  });

  await check('the ? button opens the reference, Escape closes it', async () => {
    doc(frame).getElementById('btn-help').click();
    assert(await until(() => doc(frame).getElementById('modal').classList.contains('on'), 3000), 'the help dialog did not open');
    assert(doc(frame).querySelector('#modal .modal-title').textContent.includes('REFERENCE'), 'wrong dialog');
    doc(frame).dispatchEvent(new (win(frame).KeyboardEvent)('keydown', { key: 'Escape', bubbles: true }));
    assert(await until(() => !doc(frame).getElementById('modal').classList.contains('on'), 3000), 'Escape did not close it');
    return 'opened and closed';
  });

  await check('the console handle measures what the patch really does', async () => {
    const next = await Promise.race([mount(), secs(10).then(() => null)]);
    if (!next) throw new Error('the second page never loaded');
    try {
      await tap(next);
      const app = await boot(next);
      assert(app, 'the second page never opened');
      const silent = app.renderTest({ v: 1, bpm: 96, modules: [{ id: 'm1', type: 'mouth', x: 0, y: 0, params: {}, data: {} }], cables: [] }, 0.6);
      const gauge = app.renderTest({
        v: 1,
        bpm: 96,
        modules: [
          { id: 'm1', type: 'wheezer', x: 0, y: 0, params: { wave: 2, pitch: 0, warp: 0.3 }, data: {} },
          { id: 'm2', type: 'mouth', x: 0, y: 0, params: { volume: 0.7 }, data: {} },
        ],
        cables: [{ a: 'm1', pa: 'out', b: 'm2', pb: 'a', depth: 1 }],
      }, 0.6);
      const [quiet, loud] = await Promise.all([silent, gauge]);
      assert(quiet.rms < 1e-4, `an empty room measured ${quiet.rms}`);
      assert(loud.rms > 0.01, `a wired room measured ${loud.rms}`);
      assert(loud.nan === 0, `${loud.nan} NaN samples`);
      for (const key of ['peak', 'zcr', 'low', 'mid', 'high', 'segments', 'features', 'lr']) {
        assert(loud[key] !== undefined, `renderTest does not report ${key}`);
      }
      assert(loud.segments.length === 4, `renderTest reports ${loud.segments.length} segments`);
      return `silent ${quiet.rms.toFixed(5)} · wired ${loud.rms.toFixed(3)}`;
    } finally {
      next.remove();
    }
  });

  frame.remove();
}

// One page, one run, one summary — the same shape as the host audit.
window.SHELL_RUN = () => shellTests().finally(() => {
  finish();
  window.AUDIT = state;
  const summary = document.getElementById('summary');
  if (summary) summary.textContent += `\n${state.failed ? 'FAILED' : 'NO FAILURES.'}`;
  const tail = document.getElementById('log');
  if (tail) {
    const d = document.createElement('div');
    d.className = state.failed ? 'f' : 'p';
    d.textContent = `\n${state.passed} passed, ${state.failed} failed. ${state.failed ? 'SEE ABOVE.' : 'NO FAILURES.'}`;
    tail.appendChild(d);
  }
  return state;
});

shellTests().finally(() => {
  finish();
  window.AUDIT = state;
  const tail = document.getElementById('log');
  if (tail) {
    const d = document.createElement('div');
    d.className = state.failed ? 'f' : 'p';
    d.textContent = `\n${state.passed} passed, ${state.failed} failed. ${state.failed ? 'SEE ABOVE.' : 'NO FAILURES.'}`;
    tail.appendChild(d);
  }
});
