// One analysis tick for the whole machine: organ levels, the master, and the
// signal each cable carries. Nothing else in the UI reads an analyser.

import { portKind, moduleTint } from './signal.js';

const dbLevel = (peak) => {
  if (!(peak > 1e-6)) return 0;
  const db = 20 * Math.log10(peak);
  return db > -50 ? Math.min(1, 1 + db / 50) : 0;
};

const approach = (current, target, dt, attack, release) => {
  const rate = target > current ? attack : release;
  return current + (target - current) * (1 - Math.exp(-dt / rate));
};

export function createLevels(engine) {
  const taps = new Map(); // `${mod}:${port}` -> { tap, peak, at }
  const cableState = new Map(); // cable id -> { activity, pulses, prev, lastPulse }
  let master = 0;
  let masterData = null;
  let raf = 0;
  let last = performance.now();

  function ensureTap(cable) {
    const key = `${cable.a}:${cable.pa}`;
    const found = taps.get(key);
    if (found) return found;
    const inst = engine.modules.get(cable.a);
    if (!inst) return null;
    let slot = null;
    const tap = engine.tapOutput(inst, cable.pa, (m) => {
      if (!slot) return;
      slot.peak = Math.max(slot.peak, m.peak || 0);
      slot.at = performance.now();
    });
    if (!tap) return null;
    slot = { tap, peak: 0, at: 0 };
    taps.set(key, slot);
    return slot;
  }

  function prune() {
    const wanted = new Set();
    for (const cable of engine.cables.values()) wanted.add(`${cable.a}:${cable.pa}`);
    for (const [key, slot] of taps) {
      if (wanted.has(key)) continue;
      slot.tap.dispose();
      taps.delete(key);
    }
    for (const [id] of cableState) {
      if (!engine.cables.has(id)) cableState.delete(id);
    }
  }

  const offCables = engine.on('cables', prune);

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (document.hidden) return;

    // Master: drives the ocean and clipping damage.
    const an = engine.analyser;
    if (an) {
      if (!masterData || masterData.length !== an.fftSize) masterData = new Float32Array(an.fftSize);
      an.getFloatTimeDomainData(masterData);
      let sum = 0;
      let peak = 0;
      for (let i = 0; i < masterData.length; i++) {
        const v = masterData[i];
        sum += v * v;
        const a = v < 0 ? -v : v;
        if (a > peak) peak = a;
      }
      master = approach(master, dbLevel(Math.sqrt(sum / masterData.length)), dt, 0.01, 0.12);
    }
    // Organs: one level each, written once on the module root.
    for (const inst of engine.modules.values()) {
      const node = inst.analyser;
      if (!node) continue;
      node.getFloatTimeDomainData(inst.levelData);
      const n = inst.levelData.length;
      // Measure the AC part only: a held CV is not a signal and must stay dark.
      let mean = 0;
      let peak = 0;
      for (let i = 0; i < n; i++) {
        mean += inst.levelData[i];
        const a = inst.levelData[i] < 0 ? -inst.levelData[i] : inst.levelData[i];
        if (a > peak) peak = a;
      }
      mean /= n;
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const v = inst.levelData[i] - mean;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / n);
      const acPeak = Math.max(0, peak - Math.abs(mean));
      inst.level = approach(inst.level || 0, dbLevel(acPeak > rms ? acPeak : rms), dt, 0.01, 0.12);
      if (inst.el) inst.el.style.setProperty('--level', inst.level.toFixed(3));
      // Only an audio organ can clip. A full-scale CV or gate is doing its job.
      if (moduleTint(inst.type) === 'audio' && peak > 0.98 && now - (inst.clipAt || 0) > 600) {
        inst.clipAt = now;
        engine.emit('clip', inst);
      }
    }

    // Cables: continuous light follows the level; event ports get pulses.
    for (const cable of engine.cables.values()) {
      const slot = ensureTap(cable);
      let st = cableState.get(cable.id);
      if (!st) {
        st = { activity: 0, pulses: [], prev: 0, lastPulse: 0 };
        cableState.set(cable.id, st);
      }
      const source = engine.modules.get(cable.a);
      cable.kind = portKind(source && source.type, cable.pa);

      let raw = 0;
      if (slot) {
        const age = now - slot.at;
        raw = age > 120 ? slot.peak * Math.exp(-(age - 120) / 150) : slot.peak;
        // Bleed the held peak so a single spike cannot look continuous.
        slot.peak *= Math.exp(-dt / 0.05);
      }

      if (cable.kind === 'event') {
        st.activity = 0;
        if (raw > 0.06 && st.prev < 0.03 && now - st.lastPulse > 40) {
          st.pulses.push(now);
          st.lastPulse = now;
        }
        st.prev = raw;
        if (st.pulses.length && now - st.pulses[0] > 5000) {
          st.pulses = st.pulses.filter((p) => now - p < 5000);
        }
      } else {
        st.pulses.length = 0;
        st.activity = approach(st.activity, dbLevel(raw), dt, 0.01, 0.12);
      }
      cable.activity = st.activity;
      cable.pulses = st.pulses;

      // A modulation ring wobbles only while CV is actually moving. A held
      // offset is a setting, not an animation.
      if (cable.pb.charAt(0) === '#') {
        if (!st.knob) {
          const target = engine.modules.get(cable.b);
          st.knob = (target && target.el && target.el.querySelector(`.knob[data-knob="${cable.pb.slice(1)}"]`)) || null;
        }
        if (st.knob) {
          const live = cable.kind === 'event'
            ? now - st.lastPulse < 320
            : st.activity > 0.04;
          if (live !== st.cvLive) {
            st.cvLive = live;
            st.knob.classList.toggle('cv-live', live);
          }
        }
      }
    }
  }

  raf = requestAnimationFrame(frame);

  return {
    get master() { return master; },
    stop() {
      cancelAnimationFrame(raf);
      offCables();
      for (const slot of taps.values()) slot.tap.dispose();
      taps.clear();
      cableState.clear();
    },
  };
}
