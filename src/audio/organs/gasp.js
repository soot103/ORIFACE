import { constant, gain, clamp } from '../param.js';
import { clockPulses, createClockScheduler, divisionOptions, divisionTicks } from '../sync.js';

// One scale per stage, shared by the label and the scheduler so they cannot
// drift apart again.
const attackSec = (v) => 0.004 + Math.max(0, v) * 1.6;
const decaySec = (v) => 0.01 + Math.max(0, v) * 1.8;
const releaseSec = (v) => 0.01 + Math.max(0, v) * 3;

function hold(param, t) {
  try {
    if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(t);
    else param.cancelScheduledValues(t);
  } catch {
    param.cancelScheduledValues(t);
  }
  // Anchor the value after cancelling. A release at time zero can otherwise
  // leave the attack ramp scheduled in the same render quantum in force.
  param.setValueAtTime(param.value, t);
}

export const gasp = {
  type: 'gasp',
  name: 'GASP',
  sub: 'ENV',
  syncPort: 'clock',
  w: 196,
  inputs: [
    { key: 'trig', label: 'TRIG' },
    { key: 'clock', label: 'CLK' },
  ],
  outputs: [
    { key: 'out', label: 'ENV' },
    { key: 'inv', label: 'INV' },
  ],
  params: [
    { key: 'attack', kind: 'knob', label: 'ATTACK', min: 0, max: 1, def: 0.05, paramText: (v) => `${attackSec(v).toFixed(2)}S` },
    { key: 'decay', kind: 'knob', label: 'DECAY', min: 0, max: 1, def: 0.35, paramText: (v) => `${decaySec(v).toFixed(2)}S` },
    { key: 'sustain', kind: 'knob', label: 'SUSTAIN', min: 0, max: 1, def: 0.6, fmt: 'pct' },
    { key: 'release', kind: 'knob', label: 'RELEASE', min: 0, max: 1, def: 0.4, paramText: (v) => `${releaseSec(v).toFixed(2)}S` },
    { key: 'div', kind: 'step', label: 'DIV', options: divisionOptions(), def: 2 },
    { key: 'sync', kind: 'toggle', label: 'SYNC', def: 0 },
    { key: 'loop', kind: 'toggle', label: 'LOOP', def: 0 },
  ],
  build(ctx, api) {
    const p = api.inst.params;
    const env = constant(ctx, 0);
    const invAmp = gain(ctx, -1);
    const invSum = gain(ctx, 1);
    const one = constant(ctx, 1);
    env.connect(invAmp);
    invAmp.connect(invSum);
    one.connect(invSum);

    let timer = null; // the next free-running loop cycle
    let holdTimer = null; // when the current loop cycle releases
    let gateHeld = false; // a cable is holding the gate open
    let cycling = false; // a free-running LOOP cycle is in progress
    let open = false; // the envelope is above zero right now
    const sched = createClockScheduler(ctx);
    let cva = 0;
    let cvd = 0;
    let cvs = 0;
    let cvr = 0;
    const releaseNow = () => releaseSec(p.release + cvr * 0.5);
    // SYNC hands the clock to the grid (or to a cable in CLK); the free-running
    // loop timer must not fight either of them.
    const syncedNow = () => p.sync >= 0.5;
    const clockCable = () => api.engine.isPatched(api.inst.id, 'clock');
    const freeRun = () => p.loop >= 0.5 && !syncedNow() && !clockCable();

    const times = () => ({
      a: attackSec(p.attack + cva * 0.5),
      d: decaySec(p.decay + cvd * 0.5),
      r: releaseNow(),
      s: clamp(p.sustain + cvs * 0.5, 0, 1),
    });

    function on() {
      open = true;
      const t = ctx.currentTime;
      const { a, d, s } = times();
      hold(env.offset, t);
      env.offset.linearRampToValueAtTime(1, t + a);
      env.offset.linearRampToValueAtTime(s, t + a + d);
    }

    function release() {
      open = false;
      const t = ctx.currentTime;
      const { r } = times();
      hold(env.offset, t);
      env.offset.linearRampToValueAtTime(0, t + r);
    }

    function off() {
      release();
      if (freeRun()) arm(ctx.currentTime + releaseNow() + 0.05);
    }

    // One loop cycle: hold, then release. off() arms the next cycle when LOOP
    // is still on, so the envelope breathes for as long as the switch is lit.
    function cycle() {
      if (!freeRun() || gateHeld || cycling) return;
      cycling = true;
      const { a, d } = times();
      on();
      if (holdTimer) clearTimeout(holdTimer);
      holdTimer = setTimeout(() => {
        holdTimer = null;
        cycling = false;
        if (!freeRun() || gateHeld) return;
        release();
        arm(ctx.currentTime + releaseNow() + 0.04);
      }, Math.max(40, (a + d + 0.12) * 1000));
    }

    function arm(when) {
      if (timer) clearTimeout(timer);
      const delay = Math.max(0.05, when - ctx.currentTime);
      timer = setTimeout(() => {
        timer = null;
        if (freeRun() && !gateHeld && !cycling) cycle();
      }, delay * 1000);
    }

    api.gate('trig', (onEdge) => {
      gateHeld = onEdge;
      if (onEdge) on();
      else off();
    });
    api.gate('clock', (onEdge) => (onEdge ? on() : off()));

    // With SYNC on and nothing in CLK, the transport fires the envelope on its
    // own grid: a clocked envelope with no sequencer required.
    const offClock = clockPulses(api, {
      port: 'clock',
      every: () => divisionTicks(p.div),
      sync: syncedNow,
      onPulse: ({ time }) => {
        sched.at(time, () => {
          if (!syncedNow()) return;
          on();
          const { a, d, r } = times();
          // Let this release land even if SYNC is switched off first: a
          // release before the next pulse is harmless, a stranded one is not.
          sched.at(time + a + d + r * 0.55, () => release());
        });
      },
    });

    // STOP owns a synced envelope: let it go instead of hanging at sustain.
    const offStop = api.engine.on('stop', () => {
      if (syncedNow() && !gateHeld) release();
    });

    // A body loads its organs before it sews the cables, so a LOOP that was lit
    // at build can get one head start. Watch the CLK hole: when a cable lands,
    // stop the free timer; when it leaves, free running may resume.
    let lastClock = clockCable();
    const offCables = api.engine.on('cables', () => {
      const now = clockCable();
      if (now === lastClock) return;
      lastClock = now;
      if (now) {
        if (timer) { clearTimeout(timer); timer = null; }
        if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
        if (cycling) {
          cycling = false;
          if (!gateHeld) release();
        }
      } else if (freeRun() && !gateHeld && !cycling) {
        arm(ctx.currentTime + releaseNow() + 0.06);
      }
    });

    function set(key, value) {
      if (key === 'loop') {
        if (value >= 0.5) {
          // A body is built before its cables are sewn. Defer the first breath
          // one microtask so a CLK cable is already visible; otherwise LOOP
          // starts for a moment and then has to be released at time zero.
          if (!gateHeld && !cycling && !timer) {
            queueMicrotask(() => {
              if (!gateHeld && !cycling && freeRun()) cycle();
            });
          }
        } else {
          if (timer) {
            clearTimeout(timer);
            timer = null;
          }
          if (holdTimer) {
            clearTimeout(holdTimer);
            holdTimer = null;
          }
          if (cycling) {
            cycling = false;
            release();
          }
        }
      } else if (key === 'sync') {
        // Crossing between the grid and free running: drop the timers the old
        // mode owned, and never leave an envelope hanging open across the seam.
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (holdTimer) {
          clearTimeout(holdTimer);
          holdTimer = null;
        }
        cycling = false;
        if (open && !gateHeld) release();
        // Back to free running with LOOP lit: pick the breath up again, unless
        // a cable owns the CLK hole.
        if (value < 0.5 && p.loop >= 0.5 && !gateHeld && !clockCable()) arm(ctx.currentTime + releaseNow() + 0.06);
      }
    }

    for (const k in p) set(k, p[k]);

    return {
      outputs: { out: env, inv: invSum },
      mods: {
        attack: { read: (m) => { cva = m.value; } },
        decay: { read: (m) => { cvd = m.value; } },
        sustain: { read: (m) => { cvs = m.value; } },
        release: { read: (m) => { cvr = m.value; } },
      },
      set,
      dispose() {
        offClock();
        offStop();
        offCables();
        sched.dispose();
        if (timer) clearTimeout(timer);
        if (holdTimer) clearTimeout(holdTimer);
      },
    };
  },
};
