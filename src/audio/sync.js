// Shared clock following for the organs.
//
// A cable into an organ's clock hole always wins: whatever is sewn in clocks
// it. When SYNC is on and the hole is empty, the transport's own grid clocks
// the organ instead, so the machine keeps time with nothing patched.

import { TICKS_PER_16TH, noteTicks } from './time.js';

export const DIVISIONS = ['1/1', '1/2', '1/4', '1/8', '1/16', '1/32'];

/** A copy of the division labels, ready for a step param. */
export const divisionOptions = () => DIVISIONS.slice();

/**
 * Does a clock module drive this organ's clock hole? The cable must start at a
 * CLOCK's CLK output; a fixed voltage into the hole is not a clock.
 */
export function clockPatched(inst, engine) {
  const port = inst && inst.def && inst.def.syncPort;
  if (!port || !engine) return false;
  for (const c of engine.cables.values()) {
    if (c.b === inst.id && c.pb === port && c.pa === 'clk') {
      const src = engine.modules.get(c.a);
      if (src && src.def && src.def.type === 'clock') return true;
    }
  }
  return false;
}

/**
 * Is SYNC actually working right now? Only a clock module on the organ's clock
 * hole drives it, and the transport must run for that clock to pulse. The
 * switch can be set while stopped, but with no pulse the organ runs free.
 */
export function syncActive(inst, engine) {
  if (!inst || !engine) return false;
  const port = inst.def && inst.def.syncPort;
  if (port) return Boolean(engine.playing && clockPatched(inst, engine));
  // No clock hole (WELL): SYNC follows the running tempo alone.
  return Boolean(engine.playing);
}

/** Ticks between pulses for a division index. */
export const divisionTicks = (index) =>
  noteTicks(DIVISIONS[Math.max(0, Math.min(DIVISIONS.length - 1, Math.round(index)))]);

/**
 * Subscribe an organ to the transport grid.
 *   api      – the organ's build api
 *   port     – input key carrying an external clock (null = not patchable)
 *   every    – ticks between pulses: a number, or a function read on every
 *              tick so a DIV/RATE control changes the grid live (0 disables)
 *   sync     – () => boolean, true when the organ should follow the transport
 *   onPulse({ time, sixteenth, pulse }) – called once per grid pulse
 * Returns an unsubscribe function.
 */
export function clockPulses(api, { port = null, every = 0, sync = () => true, onPulse }) {
  return api.engine.on('clock', (c) => {
    if (!onPulse) return;
    const step = typeof every === 'function' ? every() : every;
    if (!step || step <= 0) return;
    if (!sync()) return;
    if (port && clockPatched(api.inst, api.engine)) return;
    const m = ((c.tick % step) + step) % step;
    if (m !== 0) return;
    onPulse({
      time: c.time,
      sixteenth: step / TICKS_PER_16TH,
      pulse: Math.floor(c.tick / step),
    });
  });
}

/**
 * Timers that land on the audio clock: schedule a callback for a time the
 * transport has already scheduled, without drift piling up. Dispose clears
 * everything still waiting.
 */
export function createClockScheduler(ctx) {
  const pending = new Set();
  function at(time, fn) {
    const ms = Math.max(0, (time - ctx.currentTime) * 1000);
    if (ms < 4) {
      fn();
      return;
    }
    const id = setTimeout(() => {
      pending.delete(id);
      fn();
    }, ms);
    pending.add(id);
  }
  function dispose() {
    for (const id of pending) clearTimeout(id);
    pending.clear();
  }
  return { at, dispose };
}

// Fractions of a whole note: 32nd through 1, with the dotted in-betweens.
const NOTE_CHOICES = [
  ['1/32', 1 / 32],
  ['1/16', 1 / 16],
  ['1/8', 1 / 8],
  ['3/16', 3 / 16],
  ['1/4', 1 / 4],
  ['3/8', 3 / 8],
  ['1/2', 1 / 2],
  ['3/4', 3 / 4],
  ['1/1', 1],
];

/** The nearest note value at this tempo, as its label and real seconds. */
export function syncChoice(seconds, bpm) {
  const q = 60 / Math.max(20, bpm || 96);
  let best = NOTE_CHOICES[0];
  let bestD = Infinity;
  const aim = Math.max(0.001, seconds);
  for (const choice of NOTE_CHOICES) {
    const d = Math.abs(Math.log(aim / (choice[1] * 4 * q)));
    if (d < bestD) {
      bestD = d;
      best = choice;
    }
  }
  return { label: best[0], seconds: best[1] * 4 * q };
}

/** Nearest musical delay time at this tempo, for a tempo-synced delay. */
export function syncSeconds(seconds, bpm) {
  return syncChoice(seconds, bpm).seconds;
}

/** Nearest musical division at this tempo, for a synced readout. */
export function syncDivision(seconds, bpm) {
  return syncChoice(seconds, bpm).label;
}
