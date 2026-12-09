// The body: saving, loading, and spitting patches out as JSON.

import { ORGAN_DEFS, sanitizeParams } from '../audio/organs/index.js';
import { LIMITS } from '../audio/engine.js';

const BODY = 'orifice.body.v1';
const KEPT = 'orifice.kept.v1';
const SEEN = 'orifice.seen.v1';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Primitive module data only; the spine's eight steps are the one array. */
function cleanData(type, raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const [k, v] of Object.entries(src)) {
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'string') out[k] = v.slice(0, 40);
    else if (typeof v === 'boolean') out[k] = v;
  }
  if (type === 'spine' && Array.isArray(src.steps)) {
    // A step is a semitone or a rest. A rest must survive the trip, or every
    // saved melody comes back as eight held notes.
    const steps = src.steps
      .slice(0, 8)
      .map((v) => (v === 'rest' ? 'rest' : Number.isFinite(Number(v)) ? clamp(Math.round(Number(v)), -12, 12) : 0));
    if (steps.length === 8) out.steps = steps;
  }
  return out;
}

export function normalize(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const modules = Array.isArray(raw.modules)
    ? raw.modules
        .filter((m) => m && typeof m.type === 'string' && ORGAN_DEFS[m.type])
        .slice(0, LIMITS.modules)
        .map((m, i) => ({
          id: typeof m.id === 'string' ? m.id.slice(0, 24) : `m${i + 1}`,
          type: m.type,
          x: Number.isFinite(m.x) ? clamp(m.x, 0, 2500) : 40,
          y: Number.isFinite(m.y) ? clamp(m.y, 0, 1540) : 40,
          params: sanitizeParams(ORGAN_DEFS[m.type], m.params),
          data: cleanData(m.type, m.data),
        }))
    : [];
  const ids = new Set(modules.map((m) => m.id));
  const cables = Array.isArray(raw.cables)
    ? raw.cables
        .filter((c) => c && ids.has(c.a) && ids.has(c.b))
        .slice(0, LIMITS.cables)
        .map((c) => ({
          a: c.a,
          pa: String(c.pa || 'out'),
          b: c.b,
          pb: String(c.pb || 'a'),
          depth: Number.isFinite(c.depth) ? clamp(c.depth, 0, 2) : 1,
        }))
    : [];
  return {
    v: 1,
    bpm: Number.isFinite(raw.bpm) ? clamp(Math.round(raw.bpm), 30, 220) : 96,
    modules,
    cables,
  };
}

function read(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const loadBody = () => normalize(read(BODY));
export const saveBody = (patch) => write(BODY, { ...patch, at: Date.now() });

export const hasSeen = () => {
  try { return localStorage.getItem(SEEN) === '1'; } catch { return false; }
};
export const markSeen = () => {
  try { localStorage.setItem(SEEN, '1'); } catch { /* private mode */ }
};

export const loadKept = () => {
  const list = read(KEPT);
  return Array.isArray(list) ? list.filter((k) => k && k.patch) : [];
};
export const saveKept = (list) => write(KEPT, list);

export function download(patch) {
  const blob = new Blob([JSON.stringify(patch, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `orifice-body-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function readPatchFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        resolve(normalize(JSON.parse(String(reader.result))));
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(new Error('could not read that file'));
    reader.readAsText(file);
  });
}
