// CLOCK — the heart. It does not make sound: it makes time.
//
// The transport is the master; this organ turns it into a patchable grid with
// its own rate, signature, beat unit, swing, pulse width and phase. Its CLK
// output is a gate every pulse, BAR a gate on the downbeat, and RAMP a 0..1
// saw over one bar, so anything can follow the whole cycle, not just the beat.

import { constant, clamp } from '../param.js';
import { noteTicks, tickSeconds } from '../time.js';
import { ink, lime, hot, dim } from '../../palette.js';

const RATES = ['1/1', '1/2', '1/4', '1/8', '1/16', '1/32'];
const BEATS = ['1/4', '1/8', '1/16'];

const mod = (n, m) => ((n % m) + m) % m;

export const clock = {
  type: 'clock',
  name: 'CLOCK',
  sub: 'MASTER',
  needsClock: true,
  w: 244,
  display: 'clock',
  displaySize: [212, 46],
  inputs: [
    { key: 'reset', label: 'RST' },
    { key: 'hold', label: 'HOLD' },
  ],
  outputs: [
    { key: 'clk', label: 'CLK' },
    { key: 'bar', label: 'BAR' },
    { key: 'ramp', label: 'RAMP' },
  ],
  params: [
    { key: 'rate', kind: 'step', label: 'RATE', options: RATES, def: 2 },
    { key: 'sig', kind: 'knob', label: 'SIG', min: 1, max: 16, step: 1, def: 4, fmt: 'int' },
    { key: 'beat', kind: 'step', label: 'BEAT', options: BEATS, def: 0 },
    { key: 'swing', kind: 'knob', label: 'SWING', min: 0, max: 1, def: 0, fmt: 'pct' },
    { key: 'width', kind: 'knob', label: 'WIDTH', min: 0.02, max: 1, def: 0.5, fmt: 'pct' },
    { key: 'phase', kind: 'knob', label: 'PHASE', min: 0, max: 1, def: 0, fmt: 'pct' },
  ],
  data: { count: 0, bar: 0, beat: 0, local: 0, ramp: 0 },
  build(ctx, api) {
    const p = api.inst.params;
    const clk = constant(ctx, 0);
    const bar = constant(ctx, 0);
    const ramp = constant(ctx, 0);

    let local = -1; // ticks since the transport started; HOLD only mutes the outputs
    let held = false;

    const rateTicks = () => noteTicks(RATES[clamp(Math.round(p.rate), 0, RATES.length - 1)]);
    const beatNow = () => noteTicks(BEATS[clamp(Math.round(p.beat), 0, BEATS.length - 1)]);
    const sigNow = () => clamp(Math.round(p.sig), 1, 16);
    const phaseTicks = () => Math.round(clamp(p.phase, 0, 1) * rateTicks());

    function onTick(c) {
      // HOLD mutes the outputs but keeps counting underneath, so on release the
      // clock is still on the transport's grid instead of permanently shifted.
      local += 1;
      api.inst.data.local = local;
      if (held) return;
      const rt = rateTicks();
      const bt = beatNow();
      const barT = Math.max(1, sigNow() * bt);
      const pos = local - phaseTicks();
      const tickLen = tickSeconds(c.bpm);
      const pulseLen = rt * tickLen;
      const pulseIndex = Math.floor(pos / rt);

      if (mod(pos, rt) === 0) {
        let t = c.time;
        if (mod(pulseIndex, 2) !== 0 && p.swing > 0.01) t += pulseLen * clamp(p.swing, 0, 1) * 0.5;
        // A real minimum: a few-millisecond gate can fall between meter
        // reports, and then the CLK wire looks dead.
        const dur = Math.max(0.025, pulseLen * clamp(p.width, 0.02, 1));
        clk.offset.setValueAtTime(1, t);
        clk.offset.setValueAtTime(0, t + dur);
        api.inst.data.count += 1;
      }

      if (mod(pos, barT) === 0) {
        bar.offset.setValueAtTime(1, c.time);
        bar.offset.setValueAtTime(0, c.time + Math.max(0.008, pulseLen * 0.5));
        try { ramp.offset.cancelScheduledValues(c.time); } catch { /* already clear */ }
        ramp.offset.setValueAtTime(0, c.time);
        ramp.offset.linearRampToValueAtTime(1, c.time + barT * tickLen);
        api.inst.data.bar += 1;
        api.inst.data.beat = 0;
      } else if (mod(pos, bt) === 0) {
        api.inst.data.beat = mod(Math.floor(pos / bt), sigNow());
      }

      api.inst.data.ramp = mod(pos, barT) / barT;
    }

    api.gate('reset', (on) => {
      if (!on) return;
      local = -1;
      api.inst.data.beat = 0;
      api.inst.data.ramp = 0;
    });

    api.gate('hold', (on) => {
      held = !!on;
    });

    function silence() {
      const t = ctx.currentTime;
      for (const src of [clk, bar, ramp]) {
        try { src.offset.cancelScheduledValues(t); } catch { /* nothing scheduled */ }
        src.offset.setValueAtTime(0, t);
      }
    }

    const offs = [
      api.engine.on('clock', onTick),
      api.engine.on('start', () => {
        local = -1;
        api.inst.data.count = 0;
        api.inst.data.bar = 0;
        api.inst.data.beat = 0;
        api.inst.data.ramp = 0;
      }),
      api.engine.on('stop', () => {
        silence();
        local = -1;
      }),
    ];

    return {
      outputs: { clk, bar, ramp },
      dispose() {
        for (const off of offs) off();
      },
      render(g, w, h) {
        g.clearRect(0, 0, w, h);
        g.fillStyle = ink();
        g.fillRect(0, 0, w, h);

        const sig = sigNow();
        const cell = Math.max(3, Math.floor(w / sig));
        const beat = clamp(api.inst.data.beat | 0, 0, sig - 1);
        const live = api.engine.playing;

        for (let i = 0; i < sig; i++) {
          const x = i * cell;
          const cw = Math.max(2, cell - 2);
          if (live && i === beat) {
            g.fillStyle = hot();
            g.fillRect(x, 3, cw, 16);
          } else {
            g.fillStyle = dim();
            g.fillRect(x, 3, cw, 16);
            g.fillStyle = ink();
            g.fillRect(x + 1, 4, Math.max(1, cw - 2), 14);
          }
          g.fillStyle = i === 0 ? lime() : dim();
          g.fillRect(x, 1, 1, 3);
        }

        // The bar ramp: where the whole cycle is, not just the beat.
        const y = h - 5;
        g.fillStyle = dim();
        g.fillRect(0, y, w, 1);
        const px = Math.round(clamp(api.inst.data.ramp || 0, 0, 1) * (w - 2));
        g.fillStyle = lime();
        g.fillRect(px, y - 3, 2, 4);
        g.fillStyle = dim();
        g.fillRect(0, h - 2, w, 1);
      },
    };
  },
};
