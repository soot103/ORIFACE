// The machine's few preferences, persisted. Everything is functional: no
// description copy, just names and values.

const KEY = 'oriface.settings.v1';

export const DEFAULTS = Object.freeze({
  cableLight: 0.8,
  lightSpeed: 1,
  halo: true,
  glitch: 'low',
  backgroundMotion: true,
});

// The preferences, described once. SET and the dev page both build their
// controls from this list, so a name, a range or a format cannot drift between
// them.
export const FIELDS = Object.freeze([
  { key: 'cableLight', name: 'CABLE LIGHT', kind: 'slider', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
  { key: 'lightSpeed', name: 'LIGHT SPEED', kind: 'slider', min: 0.5, max: 2, step: 0.05, fmt: (v) => `${v.toFixed(2).replace(/0$/, '')}X` },
  { key: 'halo', name: 'HALO', kind: 'toggle' },
  { key: 'glitch', name: 'GLITCH', kind: 'segmented', options: ['off', 'low', 'high'] },
  { key: 'backgroundMotion', name: 'BACKGROUND MOTION', kind: 'toggle' },
]);

const GLITCH = new Set(['off', 'low', 'high']);
const store = new Map();

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

function valid(key, value) {
  switch (key) {
    case 'cableLight': return Number.isFinite(value) ? clamp(value, 0, 1) : null;
    case 'lightSpeed': return Number.isFinite(value) ? clamp(value, 0.5, 2) : null;
    case 'halo': return typeof value === 'boolean' ? value : null;
    case 'glitch': return GLITCH.has(value) ? value : null;
    case 'backgroundMotion': return typeof value === 'boolean' ? value : null;
    default: return null;
  }
}

function load() {
  for (const [key, value] of Object.entries(DEFAULTS)) store.set(key, value);
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return;
    for (const key of Object.keys(DEFAULTS)) {
      const v = valid(key, saved[key]);
      if (v !== null) store.set(key, v);
    }
  } catch { /* private mode, bad JSON: defaults are fine */ }
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(store)));
  } catch { /* private mode */ }
}

load();

const listeners = new Set();

export function getSettings() {
  return Object.fromEntries(store);
}

export function setSetting(key, value) {
  const v = valid(key, value);
  if (v === null || store.get(key) === v) return;
  store.set(key, v);
  save();
  const snap = getSettings();
  for (const fn of [...listeners]) {
    try { fn(snap, key); } catch (err) { console.error(err); }
  }
}

export function resetSettings() {
  for (const key of Object.keys(DEFAULTS)) store.set(key, DEFAULTS[key]);
  save();
  const snap = getSettings();
  for (const fn of [...listeners]) {
    try { fn(snap, 'reset'); } catch (err) { console.error(err); }
  }
}

export function onSettings(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// The dev page (and any other tab) writes the same key. A storage event means
// the stored values moved, so re-read them and tell every reader. It does not
// mean this tab wrote, so save() is skipped here.
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY && e.key !== null) return;
    load();
    const snap = getSettings();
    for (const fn of [...listeners]) {
      try { fn(snap, 'storage'); } catch (err) { console.error(err); }
    }
  });
}
