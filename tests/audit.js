// The host-side audit. Boots the real engine in an OfflineAudioContext, learns
// how much a repeated render drifts, then drives every structural, signal,
// parameter and UI check. Results live on window.AUDIT.
//
// The app shell is checked separately, by tests/shell.html: it loads the real
// index.html, and a page opened on /tests/ keeps its autosave under /tests/,
// so the room the author actually uses is never touched.

import { calibrateNull, check, finish, note, patch, record, render, reset, state, mod, wire } from './harness.js';
import { structuralTests } from './structural.js';
import { inputTests, modTests, outputTests } from './signals.js';
import { paramTests } from './params.js';
import { uiTests } from './ui.js';

const NULL_PATCH = patch(
  [
    mod('w', 'wheezer', { wave: 2, pitch: -12, fine: 0, warp: 0.2 }),
    mod('t', 'teeth', { bits: 0.35, rate: 0.4, drive: 0.4 }),
    mod('d', 'well', { time: 0.3, feedback: 0.4, tone: 0.5, mix: 0.4, sync: 0 }),
    mod('c', 'cavern', { size: 0.5, damp: 0.4, mix: 0.6, freeze: 0 }),
    mod('l', 'lung', { rate: 0.3, shape: 0, depth: 0.8, sync: 0 }),
    mod('m', 'mouth', { volume: 0.7 }),
  ],
  [
    wire('w', 'out', 't', 'in'),
    wire('t', 'out', 'd', 'in'),
    wire('d', 'out', 'c', 'in'),
    wire('c', 'out', 'm', 'a'),
    wire('l', 'bip', 'w', 'pitch', 0.5),
    wire('l', 'uni', 'd', 'time', 0.3),
  ],
);

async function suite(name, fn) {
  note(name);
  try {
    await fn();
  } catch (err) {
    record('suite', name, false, err && err.stack ? err.stack.split('\n')[0] : String(err));
    console.error(`audit suite ${name} crashed`, err);
  }
}

export async function runAudit() {
  reset();
  try {
    note('calibrating the null');
    const d1 = await calibrateNull('timbral', NULL_PATCH, 1.6);
    const d2 = await calibrateNull('paced', NULL_PATCH, 1.6, {});
    const worst = Math.max(d1, d2);
    state.threshold = Math.max(0.08, worst * 3 + 0.02);
    note(`threshold ${state.threshold.toFixed(3)}`);

    await suite('structure', structuralTests);
    await suite('inputs', inputTests);
    await suite('outputs', outputTests);
    await suite('mods', modTests);
    await suite('params', paramTests);
    await suite('ui', uiTests);

  } catch (err) {
    state.error = err && err.stack ? err.stack : String(err);
    record('audit', 'catastrophe', false, state.error.split('\n')[0]);
    console.error('audit crashed', err);
  } finally {
    finish();
    window.AUDIT = state;
    if (state.failed) {
      console.warn(`${state.failed} audit failures`, state.results.filter((r) => r.ok === false));
    }
  }
  return state;
}

// The console handle: the whole audit on demand.
window.AUDIT_RUN = runAudit;

runAudit();
