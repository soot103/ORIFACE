// DEV — the instrument's own switches, in one page instead of a Console.
//
// The settings write with the instrument's own storage module, so this page
// and SET always agree. The instrument runs in a frame below, and every action
// goes through its window.ORIFICE handle, so no engine logic lives here.

import '@fontsource/anton/400.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import './dev.css';
import { download } from '../patch/model.js';
import { FIELDS, getSettings, setSetting, resetSettings } from '../fx/settings.js';
import { buildSettingsRows } from '../ui/settingsForm.js';

const $ = (id) => document.getElementById(id);
const frame = $('instrument');

// ------------------------------------------------------------------ messages

let outTimer = 0;
function say(text, tone = 'plain') {
  const el = $('dev-out');
  el.textContent = text;
  el.dataset.tone = tone;
  el.classList.add('on');
  clearTimeout(outTimer);
  outTimer = setTimeout(() => el.classList.remove('on'), 3600);
}

/** The instrument's handle, or null while the frame is still loading. */
const app = () => (frame.contentWindow && frame.contentWindow.ORIFICE) || null;

/** Run a callback with the frame's handle, with one message when it is not up. */
function withApp(fn) {
  const a = app();
  if (!a) {
    say('The instrument is not up yet. Wait for the frame to load.', 'bad');
    return false;
  }
  try {
    fn(a);
    return true;
  } catch (err) {
    console.error(err);
    say(`That failed: ${err && err.message ? err.message : err}`, 'bad');
    return false;
  }
}

// ------------------------------------------------------------------ settings

// The same builder the instrument's SET card uses, from the same field list.
const form = buildSettingsRows(FIELDS, getSettings(), (key, v) => setSetting(key, v));

function buildSettings() {
  $('dev-settings').appendChild(form.list);
}

function paintSettings() {
  form.paint(getSettings());
}

$('settings-reset').addEventListener('click', () => {
  resetSettings();
  paintSettings();
  say('Settings are back to their defaults.');
});

// ------------------------------------------------------------------ features

function paintFeatures() {
  const a = app();
  const delay = $('feat-delay');
  const label = $('feat-delay-val');
  const reduced = $('feat-reduced');
  if (!a) {
    label.textContent = '—';
    reduced.disabled = true;
    $('feat-frame').textContent = '—';
    return;
  }
  reduced.disabled = false;
  delay.value = String(a.dev.saveDelay);
  label.textContent = `${a.dev.saveDelay} MS`;
  const on = a.dev.forcedReduced;
  reduced.classList.toggle('on', on);
  reduced.textContent = on ? 'ON' : 'OFF';
  reduced.setAttribute('aria-pressed', String(on));
  $('feat-frame').textContent = `${a.quality().frameMs.toFixed(1)} MS`;
}

$('feat-delay').addEventListener('input', (e) => {
  withApp((a) => {
    a.dev.saveDelay = Number(e.target.value);
    paintFeatures();
  });
});

$('feat-reduced').addEventListener('click', () => {
  withApp((a) => {
    a.dev.forcedReduced = !a.dev.forcedReduced;
    paintFeatures();
    say(a.dev.forcedReduced ? 'Reduced drawing is forced on.' : 'Reduced drawing follows the frame again.');
  });
});

// --------------------------------------------------------------------- patch

function paintPatch() {
  const el = $('patch-out');
  const save = $('patch-save');
  const a = app();
  if (!a) {
    el.textContent = 'The instrument is not up yet.';
    save.disabled = true;
    return;
  }
  try {
    const patch = a.patch();
    const head = `${patch.modules.length} ORGANS · ${patch.cables.length} CABLES\n\n`;
    const text = head + JSON.stringify(patch, null, 2);
    // The slow tick reads this often; do not make the panel jump for nothing.
    if (el.textContent !== text) el.textContent = text;
    save.disabled = false;
  } catch (err) {
    el.textContent = `Could not read the room: ${err && err.message ? err.message : err}`;
    save.disabled = true;
  }
}

$('patch-save').addEventListener('click', () => {
  withApp((a) => {
    download(a.patch());
    say('A copy of the patch was saved as a JSON file.');
  });
});

$('patch-frame').addEventListener('click', () => {
  paintPatch();
  say('Read again.');
});

// ---------------------------------------------------------------------- test

function formatTest(m) {
  const ms = (v) => (v * 1000).toFixed(1).padStart(7);
  const lines = [
    `${m.modules} ORGANS · ${m.cables} CABLES · ${m.knots} KNOTS · ${m.seconds} S · ${m.channels} CH`,
    '',
    `RMS     ${ms(m.rms)} mFS`,
    `PEAK    ${ms(m.peak)} mFS`,
    `ZCR     ${String(Math.round(m.zcr)).padStart(7)} /s`,
    `LOW     ${ms(m.low)} mFS`,
    `MID     ${ms(m.mid)} mFS`,
    `HIGH    ${ms(m.high)} mFS`,
    `SIDE    ${ms(m.lr)} mFS`,
    `NaN     ${String(m.nan).padStart(7)}`,
  ];
  const verdict = [];
  if (m.nan > 0) verdict.push('BAD: non-finite samples in the output.');
  if (m.rms < 0.0001) verdict.push('SILENT: nothing reached THE MOUTH.');
  if (m.peak >= 0.999) verdict.push('HOT: the limiter is working hard.');
  if (!verdict.length) verdict.push('OK: the room makes sound and stays finite.');
  return `${lines.join('\n')}\n\n${verdict.join('\n')}`;
}

$('test-run').addEventListener('click', async () => {
  const button = $('test-run');
  const el = $('test-out');
  const a = app();
  if (!a) {
    el.textContent = 'The instrument is not up yet.';
    return;
  }
  const seconds = Math.min(8, Math.max(0.2, Number($('test-seconds').value) || 2.4));
  button.disabled = true;
  el.textContent = `Rendering ${seconds} s offline…`;
  try {
    const started = performance.now();
    const m = await a.renderTest(null, seconds);
    const took = Math.round(performance.now() - started);
    el.textContent = `${formatTest(m)}\n\nrendered in ${took} ms`;
  } catch (err) {
    console.error(err);
    el.textContent = `The render failed: ${err && err.message ? err.message : err}`;
  } finally {
    button.disabled = false;
  }
});

// ------------------------------------------------------------------ the frame

$('if-reload').addEventListener('click', () => {
  frame.src = '../';
  say('The instrument is reloading.');
});

frame.addEventListener('load', () => {
  paintPatch();
  paintSettings();
  paintFeatures();
});

// The frame is a real page that saves often. Read it on a slow tick; the page
// itself is not polled faster than a person can read.
setInterval(() => {
  paintPatch();
  paintFeatures();
}, 1000);

// Storage events come from the page that wrote the key; this page wrote the
// settings it changed here, so the event never reaches this tab for those. It
// does arrive for a write from the frame, which comes from a different window.
window.addEventListener('storage', (e) => {
  if (e.key === null || e.key === 'orifice.settings.v1') paintSettings();
});

// --------------------------------------------------------------------- start

buildSettings();
paintFeatures();
paintPatch();
