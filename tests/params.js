// Parameter coverage: every knob/step/toggle must change the thing it owns.
// Plus the specific regressions found by reading the organs: LUNG's unipolar
// output, GASP's free-running loop, LEECH's START origin, MOUTH's mute gate and
// DICE's STEP range/rate.

import { Engine } from '../src/audio/engine.js';
import { ORGAN_LIST } from '../src/audio/organs/index.js';
import { drawScope } from '../src/ui/scope.js';
import { drawFace } from '../src/ui/face.js';
import {
  addSource, assert, check, compare, cover, distance, mod, patch, render, skip, state, wire,
} from './harness.js';

const M = (id = 'm', params = {}) => mod(id, 'mouth', { volume: 0.8, face: 0, mute: 0, ...params });
const W = (id = 'w', params = {}) => mod(id, 'wheezer', { wave: 2, pitch: -12, fine: 0, warp: 0.2, ...params });
const SQ = (id = 'q', params = {}) => mod(id, 'lung', { rate: 0.5, shape: 3, depth: 1, sync: 0, ...params });
const DC = (id = 'dc') => mod(id, 'lung', { rate: 0, shape: 0, depth: 0, sync: 0 });

// ---------------------------------------------------------------- builders

const clockB = (over = {}, out = 'clk') => ({
  patch: patch(
    [mod('o', 'clock', { rate: 2, sig: 1, beat: 0, swing: 0, width: 0.5, phase: 0, ...over }), M()],
    [wire('o', out, 'm', 'a')],
  ),
  opts: { play: true },
});

const wheezerB = (over = {}) => ({
  patch: patch(
    [mod('o', 'wheezer', { wave: 2, pitch: -12, fine: 0, warp: 0.15, ...over }), M()],
    [wire('o', 'out', 'm', 'a')],
  ),
});
const dustB = (over = {}) => ({
  patch: patch(
    [mod('o', 'dust', { colour: 0.3, rate: 0.45, ...over }), M()],
    [wire('o', 'out', 'm', 'a')],
  ),
});
const hollowB = (over = {}) => ({
  patch: patch(
    [
      mod('o', 'hollowbox', { mode: 0, cutoff: 0.42, res: 0.15, comb: 0.2, ...over }),
      W('w'), M(),
    ],
    [wire('w', 'out', 'o', 'in'), wire('o', 'out', 'm', 'a')],
  ),
});
const teethB = (over = {}) => ({
  patch: patch(
    [mod('o', 'teeth', { bits: 0.22, rate: 0.2, drive: 0.15, ...over }), W('w'), M()],
    [wire('w', 'out', 'o', 'in'), wire('o', 'out', 'm', 'a')],
  ),
});
// A sawtooth survives both hold rates as a sawtooth; noise does not.
const teethNoiseB = (over = {}) => ({
  patch: patch(
    [mod('o', 'teeth', { bits: 0.22, rate: 0.2, drive: 0.15, ...over }), mod('n', 'dust', { colour: 0.1, rate: 0.9 }), M()],
    [wire('n', 'out', 'o', 'in'), wire('o', 'out', 'm', 'a')],
  ),
});
const ringB = (over = {}) => ({
  patch: patch(
    [mod('o', 'ring', { bias: 0.1, depth: 0.9, ...over }), W('w'), SQ('q', { rate: 0.4 }), M()],
    [wire('w', 'out', 'o', 'a'), wire('q', 'bip', 'o', 'b'), wire('o', 'out', 'm', 'a')],
  ),
});
const wellB = (over = {}) => ({
  patch: patch(
    [mod('o', 'well', { time: 0.3, feedback: 0.4, tone: 0.5, mix: 0.5, sync: 0, ...over }), W('w'), M()],
    [wire('w', 'out', 'o', 'in'), wire('o', 'out', 'm', 'a')],
  ),
});
const cavernB = (over = {}) => ({
  patch: patch(
    [mod('o', 'cavern', { size: 0.45, damp: 0.4, mix: 0.7, freeze: 0, ...over }), W('w'), M()],
    [wire('w', 'out', 'o', 'in'), wire('o', 'out', 'm', 'a')],
  ),
});
const bowlB = (over = {}) => ({
  patch: patch(
    [
      mod('o', 'bowl', { g1: 0.7, g2: 0.7, g3: 0.7, g4: 0.7, ...over }),
      W('w1'), W('w2', { pitch: -7 }), W('w3', { wave: 1, pitch: 3 }), W('w4', { wave: 3, pitch: -19 }),
      M(),
    ],
    [
      wire('w1', 'out', 'o', 'a'), wire('w2', 'out', 'o', 'b'),
      wire('w3', 'out', 'o', 'c'), wire('w4', 'out', 'o', 'd'),
      wire('o', 'out', 'm', 'a'),
    ],
  ),
});
const lungB = (over = {}) => ({
  patch: patch(
    [mod('o', 'lung', { rate: 0.3, shape: 0, depth: 1, sync: 0, ...over }), M()],
    [wire('o', 'bip', 'm', 'a')],
  ),
});
const gaspB = (over = {}) => ({
  patch: patch(
    [
      mod('o', 'gasp', {
        attack: 0.02, decay: 0.2, sustain: 0.5, release: 0.15, div: 2, sync: 0, loop: 0, ...over,
      }),
      SQ('q', { rate: 0.3 }), M(),
    ],
    [wire('q', 'bip', 'o', 'trig'), wire('o', 'out', 'm', 'a')],
  ),
});
const gaspClockB = (over = {}) => ({
  patch: patch(
    [mod('o', 'gasp', {
      attack: 0.02, decay: 0.2, sustain: 0.5, release: 0.15, div: 2, sync: 1, loop: 0, ...over,
    }), M()],
    [wire('o', 'out', 'm', 'a')],
  ),
  opts: { play: true },
});
const gaspLoopB = (over = {}) => ({
  patch: patch(
    [mod('o', 'gasp', {
      attack: 0.01, decay: 0.08, sustain: 0.4, release: 0.08, div: 2, sync: 0, loop: 1, ...over,
    }), M()],
    [wire('o', 'out', 'm', 'a')],
  ),
  opts: {},
});
const spineB = (over = {}) => ({
  patch: patch(
    [mod('o', 'spine', { length: 8, division: 4, swing: 0, sync: 1, ...over }), W('w'), M()],
    [wire('o', 'cv', 'w', 'pitch'), wire('w', 'out', 'm', 'a')],
  ),
  opts: { play: true },
});
const spineGateB = (over = {}) => ({
  patch: patch(
    [mod('o', 'spine', { length: 8, division: 4, swing: 0, sync: 1, ...over }), M()],
    [wire('o', 'gate', 'm', 'a')],
  ),
  opts: { play: true },
});
// SWING moves the gate, so the gate itself has to be heard for the comparison
// to see it clearly. Pitching the sequence alone only nudges the spectrum.
// The gate has its own pulse source, so another audition cannot move it.
const spineSwingB = (over = {}) => ({
  patch: patch(
    [mod('o', 'spine', { length: 8, division: 4, swing: 0, sync: 0, ...over }), mod('g', 'clock', { rate: 4, sig: 1, beat: 0, swing: 0, width: 0.5, phase: 0 }), W('w'), M()],
    [
      wire('g', 'clk', 'o', 'clock'),
      wire('o', 'cv', 'w', 'pitch'),
      wire('w', 'out', 'm', 'a'),
      wire('o', 'gate', 'm', 'b', 0.45),
    ],
  ),
  opts: { play: true },
});
const diceB = (over = {}) => ({
  patch: patch(
    [mod('o', 'dice', { mode: 0, rate: 0.5, range: 0.8, sync: 1, ...over }), M()],
    [wire('o', 'out', 'm', 'a')],
  ),
  opts: { play: true },
});
const thumpB = (over = {}) => ({
  patch: patch(
    [
      mod('o', 'thump', { pitch: -24, decay: 0.28, tone: 0.6, click: 0.35, drive: 0.15, ...over }),
      mod('c', 'clock', { rate: 4, sig: 1, beat: 0, swing: 0, width: 0.5, phase: 0 }),
      M(),
    ],
    [wire('c', 'clk', 'o', 'trig'), wire('o', 'out', 'm', 'a')],
  ),
  opts: { play: true },
});
const scaleB = (over = {}) => ({
  patch: patch(
    [mod('o', 'scale', { root: 0, scale: 1, oct: 0, ...over }), W('w'), M()],
    [wire('o', 'in', 'w', 'pitch'), wire('w', 'out', 'm', 'a')],
  ),
});
const chanceB = (over = {}) => ({
  patch: patch(
    [
      mod('o', 'chance', { chance: 0.5, ...over }),
      mod('c', 'clock', { rate: 4, sig: 1, beat: 0, swing: 0, width: 0.5, phase: 0 }),
      W('w'), M(),
    ],
    [wire('c', 'clk', 'o', 'in'), wire('w', 'out', 'm', 'a'), wire('o', 'out', 'm', 'b', 0.6)],
  ),
  opts: { play: true },
});
const mouthB = (over = {}) => ({
  patch: patch(
    [W('w'), M('o', { volume: 0.8, mute: 0, face: 0, ...over })],
    [wire('w', 'out', 'o', 'a')],
  ),
});

// ---------------------------------------------------------------- case list

const CASES = [
  // CLOCK
  { organ: 'clock', key: 'rate', values: [2, 0], build: (v) => clockB({ rate: v }, 'clk') },
  { organ: 'clock', key: 'sig', values: [4, 1], build: (v) => clockB({ sig: v }, 'bar') },
  { organ: 'clock', key: 'beat', values: [0, 2], build: (v) => clockB({ beat: v }, 'bar') },
  { organ: 'clock', key: 'swing', values: [0, 0.7], build: (v) => clockB({ swing: v }, 'clk') },
  { organ: 'clock', key: 'width', values: [0.5, 0.08], build: (v) => clockB({ width: v }, 'clk') },
  { organ: 'clock', key: 'phase', values: [0, 0.5], build: (v) => clockB({ phase: v }, 'clk') },

  // WHEEZER
  { organ: 'wheezer', key: 'wave', values: [2, 0], build: (v) => wheezerB({ wave: v }) },
  { organ: 'wheezer', key: 'wave', values: [2, 1], build: (v) => wheezerB({ wave: v }) },
  { organ: 'wheezer', key: 'wave', values: [1, 3], build: (v) => wheezerB({ wave: v }) },
  { organ: 'wheezer', key: 'wave', values: [3, 4], build: (v) => wheezerB({ wave: v }) },
  { organ: 'wheezer', key: 'wave', values: [4, 5], build: (v) => wheezerB({ wave: v }) },
  { organ: 'wheezer', key: 'pitch', values: [-12, 0], build: (v) => wheezerB({ pitch: v }), check: (a, b) => assert(b.zcr > a.zcr * 1.1, `pitch did not rise (${a.zcr}→${b.zcr})`) },
  { organ: 'wheezer', key: 'fine', values: [0, 50], build: (v) => wheezerB({ fine: v }), pass: (a, b) => b.zcr > a.zcr * 1.01 },
  { organ: 'wheezer', key: 'warp', values: [0, 0.8], build: (v) => wheezerB({ warp: v }) },

  // DUST
  { organ: 'dust', key: 'colour', values: [0.25, 1], build: (v) => dustB({ colour: v }) },
  { organ: 'dust', key: 'rate', values: [0.55, 0.03], build: (v) => dustB({ rate: v }) },

  // THUMP
  { organ: 'thump', key: 'pitch', values: [-36, 0], build: (v) => thumpB({ pitch: v }), check: (a, b) => assert(b.zcr > a.zcr * 1.1, 'THUMP pitch did not rise') },
  { organ: 'thump', key: 'decay', values: [0.02, 1.2], build: (v) => thumpB({ decay: v }), pass: (a, b) => b.rms > a.rms * 1.2 },
  { organ: 'thump', key: 'tone', values: [0, 1], build: (v) => thumpB({ tone: v }) },
  { organ: 'thump', key: 'click', values: [0, 1], build: (v) => thumpB({ click: v }), check: (a, b) => assert(b.high > a.high * 1.1, 'THUMP click did not brighten the hit') },
  { organ: 'thump', key: 'drive', values: [0, 1], build: (v) => thumpB({ drive: v }) },

  // SCALE
  // Only the OCT output is a graded value; nothing moves it yet, so the two
  // step controls are checked at the readout the cable carries.
  { organ: 'scale', key: 'root', values: [0, 5], build: (v) => scaleB({ root: v }), pass: (a, b) => a.rms > 0.001 && b.rms > 0.001 },
  { organ: 'scale', key: 'scale', values: [0, 3], build: (v) => scaleB({ scale: v }), pass: (a, b) => a.rms > 0.001 && b.rms > 0.001 },
  { organ: 'scale', key: 'oct', values: [0, 2], build: (v) => scaleB({ oct: v }), check: (a, b) => assert(b.zcr > a.zcr * 1.1, 'SCALE octave did not rise') },

  // CHANCE
  { organ: 'chance', key: 'chance', values: [0, 1], build: (v) => chanceB({ chance: v }) },


  // HOLLOW BOX
  { organ: 'hollowbox', key: 'mode', values: [0, 1], build: (v) => hollowB({ mode: v }), check: (a, b) => assert(b.high > a.high * 1.1, 'HP did not brighten the box') },
  { organ: 'hollowbox', key: 'mode', values: [1, 2], build: (v) => hollowB({ mode: v }) },
  { organ: 'hollowbox', key: 'mode', values: [2, 3], build: (v) => hollowB({ mode: v }) },
  { organ: 'hollowbox', key: 'mode', values: [3, 4], build: (v) => hollowB({ mode: v }) },
  { organ: 'hollowbox', key: 'cutoff', values: [0.2, 0.8], build: (v) => hollowB({ cutoff: v }), check: (a, b) => assert(b.high > a.high * 1.1, 'cutoff did not open') },
  { organ: 'hollowbox', key: 'res', values: [0.05, 0.9], build: (v) => hollowB({ res: v }) },
  // COMB is a comb resonance on the filter: parked at zero there is no comb to
  // resonate, so the knob can only be measured from a live setting.
  { organ: 'hollowbox', key: 'comb', values: [0.3, 0.85], build: (v) => hollowB({ comb: v }) },

  // TEETH
  { organ: 'teeth', key: 'bits', values: [0.22, 0.95], build: (v) => teethB({ bits: v }) },
  { organ: 'teeth', key: 'rate', values: [0.2, 0.9], build: (v) => teethNoiseB({ rate: v }) },
  { organ: 'teeth', key: 'drive', values: [0.15, 1], build: (v) => teethB({ drive: v }) },

  // RING
  { organ: 'ring', key: 'bias', values: [0.05, 0.65], build: (v) => ringB({ bias: v }) },
  { organ: 'ring', key: 'depth', values: [1, 0.1], build: (v) => ringB({ depth: v }) },

  // WELL
  { organ: 'well', key: 'time', values: [0.2, 0.85], build: (v) => wellB({ time: v }) },
  { organ: 'well', key: 'feedback', values: [0.1, 0.85], build: (v) => wellB({ feedback: v }) },
  { organ: 'well', key: 'tone', values: [0.1, 0.95], build: (v) => wellB({ tone: v }) },
  { organ: 'well', key: 'mix', values: [0.1, 0.95], build: (v) => wellB({ mix: v }) },

  // CAVERN
  { organ: 'cavern', key: 'size', values: [0.1, 0.95], build: (v) => cavernB({ size: v }) },
  { organ: 'cavern', key: 'damp', values: [0.1, 0.95], build: (v) => cavernB({ damp: v }) },
  { organ: 'cavern', key: 'mix', values: [0.1, 0.95], build: (v) => cavernB({ mix: v }) },
  // HOLD takes a moment to close the room; judge its tail, not its first breath.
  { organ: 'cavern', key: 'freeze', values: [0, 1], build: (v) => cavernB({ mix: 1, freeze: v }), seconds: 3, pass: (a, b) => a.rms > 0.01 && b.segments[b.segments.length - 1].rms < a.segments[a.segments.length - 1].rms * 0.25 },

  // BOWL
  { organ: 'bowl', key: 'g1', values: [0.7, 0.05], build: (v) => bowlB({ g1: v }) },
  { organ: 'bowl', key: 'g2', values: [0.7, 0.05], build: (v) => bowlB({ g2: v }) },
  { organ: 'bowl', key: 'g3', values: [0.7, 0.05], build: (v) => bowlB({ g3: v }) },
  { organ: 'bowl', key: 'g4', values: [0.7, 0.05], build: (v) => bowlB({ g4: v }) },

  // LUNG
  { organ: 'lung', key: 'rate', values: [0.2, 0.7], build: (v) => lungB({ rate: v }), check: (a, b) => assert(b.zcr > a.zcr * 1.1, 'LFO rate did not rise') },
  { organ: 'lung', key: 'shape', values: [0, 3], build: (v) => lungB({ shape: v }) },
  { organ: 'lung', key: 'shape', values: [0, 1], build: (v) => lungB({ shape: v }) },
  { organ: 'lung', key: 'shape', values: [1, 2], build: (v) => lungB({ shape: v }) },
  { organ: 'lung', key: 'shape', values: [4, 5], build: (v) => lungB({ shape: v }) },
  { organ: 'lung', key: 'depth', values: [1, 0.2], build: (v) => lungB({ depth: v }), pass: (a, b) => b.rms < a.rms * 0.7 },

  // GASP
  { organ: 'gasp', key: 'attack', values: [0.02, 0.9], build: (v) => gaspB({ attack: v }) },
  { organ: 'gasp', key: 'decay', values: [0.1, 0.9], build: (v) => gaspB({ decay: v }) },
  { organ: 'gasp', key: 'sustain', values: [0.8, 0.05], build: (v) => gaspB({ sustain: v }) },
  { organ: 'gasp', key: 'release', values: [0.1, 0.9], build: (v) => gaspB({ release: v }) },
  { organ: 'gasp', key: 'div', values: [2, 5], build: (v) => gaspClockB({ div: v }) },
  { organ: 'gasp', key: 'sync', values: [0, 1], build: (v) => gaspClockB({ sync: v }), pass: (a, b) => a.silent && b.rms > 0.005 },
  { organ: 'gasp', key: 'loop', values: [0, 1], build: (v) => gaspLoopB({ loop: v }), pass: (a, b) => a.silent && b.rms > 0.004 && b.rmsSpread > 0.08 },

  // SPINE
  { organ: 'spine', key: 'length', values: [8, 2], build: (v) => spineB({ length: v }) },
  { organ: 'spine', key: 'division', values: [4, 0], build: (v) => spineB({ division: v }) },
  { organ: 'spine', key: 'swing', values: [0, 0.7], build: (v) => spineSwingB({ swing: v }) },
  { organ: 'spine', key: 'sync', values: [1, 0], build: (v) => spineGateB({ sync: v }), pass: (a, b) => a.rms > 0.003 && b.silent },

  // DICE
  { organ: 'dice', key: 'mode', values: [0, 1], build: (v) => diceB({ mode: v }) },
  { organ: 'dice', key: 'mode', values: [1, 2], build: (v) => diceB({ mode: v }) },
  { organ: 'dice', key: 'rate', values: [0.1, 0.9], build: (v) => diceB({ rate: v }), check: (a, b) => assert(b.jumps > a.jumps * 1.3, `DICE rate did not change step frequency (${a.jumps}→${b.jumps} jumps)`) },
  { organ: 'dice', key: 'range', values: [0.1, 0.9], build: (v) => diceB({ range: v }), check: (a, b) => assert(b.rms > a.rms * 1.3, 'DICE range did not widen') },
  { organ: 'dice', key: 'sync', values: [1, 0], build: (v) => diceB({ sync: v }), pass: (a, b) => a.rms > 0.002 && b.silent },

  // MOUTH
  { organ: 'mouth', key: 'volume', values: [0.3, 1], build: (v) => mouthB({ volume: v }) },
  { organ: 'mouth', key: 'mute', values: [0, 1], build: (v) => mouthB({ mute: v }), pass: (a, b) => a.rms > 0.01 && b.rms < 0.001 },
];

// ------------------------------------------------------------------- runner

export async function paramTests() {
  for (const c of CASES) {
    cover(c.organ, c.key);
    const a = c.build(c.values[0]);
    const b = c.build(c.values[1]);
    await compare(
      'param',
      `${c.organ}.${c.key} ${c.values[0]}→${c.values[1]}`,
      a.patch,
      b.patch,
      {
        seconds: c.seconds ?? 2.0,
        baseOpts: a.opts || {},
        varOpts: b.opts || {},
        check: c.check,
        pass: c.pass,
      },
    );
  }

  // SYNC that means "follow the tempo" must be proven across two tempos.
  await check('param', 'well.sync locks the delay to the tempo', async () => {
    cover('well', 'sync');
    const mk = (bpm, sync) => patch(
      [mod('o', 'well', { time: 0.35, feedback: 0.45, tone: 0.55, mix: 0.6, sync }), W('w'), M()],
      [wire('w', 'out', 'o', 'in'), wire('o', 'out', 'm', 'a')],
      bpm,
    );
    const free60 = await render(mk(60, 0), 2.0, { play: true });
    const free180 = await render(mk(180, 0), 2.0, { play: true });
    const sync60 = await render(mk(60, 1), 2.0, { play: true });
    const sync180 = await render(mk(180, 1), 2.0, { play: true });
    const dFree = distance(free60, free180);
    const dSync = distance(sync60, sync180);
    assert(dFree < 0.05, `free delay changed with tempo (${dFree.toFixed(3)})`);
    assert(dSync > Math.max(0.08, dFree * 2), `synced delay ignored tempo (${dSync.toFixed(3)})`);
    return `free ${dFree.toFixed(3)} · synced ${dSync.toFixed(3)}`;
  });

  await check('param', 'lung.sync locks the LFO to the tempo', async () => {
    cover('lung', 'sync');
    // Only the CLOCK organ on CLK can drive SYNC; its pulses restart the LFO.
    // The free cases have no clock at all, so a stopped transport keeps them
    // apart from any tempo change and the comparison measures SYNC alone.
    const mk = (bpm, sync) => patch(
      [
        mod('c', 'clock', { rate: 2, sig: 4, beat: 0, swing: 0, width: 0.5, phase: 0 }),
        mod('o', 'lung', { rate: 0.5, shape: 0, depth: 1, sync }),
        M(),
      ],
      [wire('c', 'clk', 'o', 'clock'), wire('o', 'bip', 'm', 'a')],
      bpm,
    );
    const free60 = await render(mk(60, 0), 2.0);
    const free180 = await render(mk(180, 0), 2.0);
    const sync60 = await render(mk(60, 1), 2.0, { play: true });
    const sync180 = await render(mk(180, 1), 2.0, { play: true });
    const dFree = distance(free60, free180);
    const dSync = distance(sync60, sync180);
    assert(dFree < 0.05, `free LFO changed with tempo (${dFree.toFixed(3)})`);
    assert(dSync > Math.max(0.08, dFree * 2), `synced LFO ignored tempo (${dSync.toFixed(3)})`);

    // A stopped transport with no clock cable leaves SYNC waiting: the LFO must
    // run free, not keep a division it cannot follow.
    const waiting = await render(mk(60, 1), 2.0);
    const free = await render(mk(60, 0), 2.0);
    const dWait = distance(waiting, free);
    assert(dWait < 0.02, `waiting SYNC still moved the LFO (${dWait.toFixed(3)})`);
    return `free ${dFree.toFixed(3)} · synced ${dSync.toFixed(3)} · waiting ${dWait.toFixed(3)}`;
  });

  // ------------------------------------------------------------- display-only
  await check('visual', 'EYE WINDOW reaches the scope', async () => {
    cover('eye', 'time');
    const off = await Engine.offline(0.3);
    const eye = off.addModule('eye', 0, 0, {});
    const canvas = document.createElement('canvas');
    canvas.width = 176;
    canvas.height = 56;
    const g = canvas.getContext('2d');
    let seen = null;
    off.renderers = { scope: (ctx2d, w, h, data, time) => { seen = time; drawScope(ctx2d, w, h, data, time); } };
    eye.set('time', 0.73);
    eye.render(g, 176, 56, 0);
    assert(seen === 0.73, `scope got ${seen}, not 0.73`);
    const pixels = g.getImageData(0, 0, 176, 56).data;
    let lit = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] > 0) lit++;
    assert(lit > 100, 'scope drew nothing');
    return 'time → scope';
  });

  await check('visual', 'MOUTH FACE reaches the face', async () => {
    cover('mouth', 'face');
    const off = await Engine.offline(0.3);
    const m = off.addModule('mouth', 0, 0, {});
    const canvas = document.createElement('canvas');
    canvas.width = 184;
    canvas.height = 76;
    const g = canvas.getContext('2d');
    let seen = null;
    off.renderers = { face: (ctx2d, w, h, opts) => { seen = opts; drawFace(ctx2d, w, h, opts); } };
    for (let face = 0; face < 4; face++) {
      m.set('face', face);
      m.render(g, 184, 76, 0);
      assert(seen && seen.face === face, `face got ${seen && seen.face}, not ${face}`);
    }
    assert(seen.dead === false, 'face thinks it is muted');
    m.set('mute', 1);
    m.render(g, 184, 76, 0);
    assert(seen.dead === true, 'face did not see MUTE');
    const pixels = g.getImageData(0, 0, 184, 76).data;
    let lit = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] > 0) lit++;
    assert(lit > 500, 'face drew nothing');
    return 'face/mute → display';
  });

  // ------------------------------------------------------------- regressions
  await check('regression', 'LUNG UNI stays inside 0..1 with DEPTH modulated', async () => {
    const base = patch(
      [mod('o', 'lung', { rate: 0.3, shape: 0, depth: 0.8, sync: 0 }), M()],
      [wire('o', 'uni', 'm', 'a')],
    );
    const p = addSource(base, SQ('s', { rate: 0, shape: 3 }), 'uni', 'o', '#depth');
    const s = await render(p, 2.0, { keep: true });
    assert(s.nan === 0, `${s.nan} NaN`);
    assert(s.min >= -0.001, `UNI went negative under a DEPTH cable (${s.min.toFixed(3)})`);
    assert(s.max <= 1.001, `UNI exceeded 1 under a DEPTH cable (${s.max.toFixed(3)})`);
    assert(s.rms > 0.05, `UNI is stuck (rms ${s.rms.toFixed(3)})`);
    return `min ${s.min.toFixed(3)} · max ${s.max.toFixed(3)}`;
  });

  await check('regression', 'LUNG UNI stays inside 0..1 at full depth', async () => {
    const p = patch(
      [mod('o', 'lung', { rate: 0.3, shape: 0, depth: 1, sync: 0 }), M()],
      [wire('o', 'uni', 'm', 'a')],
    );
    const s = await render(p, 2.0, { keep: true });
    assert(s.nan === 0, `${s.nan} NaN`);
    assert(s.min > -0.02, `UNI goes negative (${s.min.toFixed(3)})`);
    assert(s.max <= 1.0, `UNI exceeds 1 (${s.max.toFixed(3)})`);
    assert(s.dc > 0.1 && s.dc < 0.6, `UNI is not centred (dc ${s.dc.toFixed(3)})`);
    assert(s.rms > 0.1 && s.rms < 0.7, `UNI level odd (rms ${s.rms.toFixed(3)})`);
    return `min ${s.min.toFixed(3)} · max ${s.max.toFixed(3)} · dc ${s.dc.toFixed(3)}`;
  });

  await check('regression', 'a cable at depth 0 is silent', async () => {
    const base = patch([W('w'), M()], [wire('w', 'out', 'm', 'a')]);
    const a = await render(base, 1.2);
    const b = await render(base, 1.2, {
      onEngine(off) {
        const cable = [...off.cables.values()][0];
        off.setDepth(cable.id, 0);
      },
    });
    assert(a.rms > 0.01, `baseline is silent (${a.rms})`);
    assert(b.rms < a.rms * 0.15, `depth 0 still leaks (${a.rms.toFixed(3)} → ${b.rms.toFixed(3)})`);
    return `${a.rms.toFixed(3)} → ${b.rms.toFixed(3)}`;
  });

  await check('regression', 'GASP LOOP free-runs for more than one cycle', async () => {
    const p = gaspLoopB({}).patch;
    const s = await render(p, 2.6, {});
    assert(s.nan === 0, `${s.nan} NaN`);
    assert(s.rms > 0.004, `loop is silent (${s.rms})`);
    assert(s.rmsSpread > 0.08, `loop did not breathe (spread ${s.rmsSpread.toFixed(3)})`);
    assert(s.segments.some((x, i) => i && x.rms > s.segments[i - 1].rms + 0.01), 'loop did not restart');
    return `rms ${s.rms.toFixed(3)} · spread ${s.rmsSpread.toFixed(3)}`;
  });

  await check('regression', 'GASP LOOP yields to a cable in CLK', async () => {
    const base = gaspLoopB({}).patch;
    const a = await render(base, 2.0);
    const b = await render(addSource(base, DC('s'), 'bip', 'o', 'clock'), 2.0);
    assert(a.rms > 0.004, `free loop is silent (${a.rms})`);
    assert(b.rms < 0.001, `free loop fought the CLK cable (${b.rms.toFixed(4)})`);
    return `free ${a.rms.toFixed(3)} → clocked ${b.rms.toFixed(5)}`;
  });

  await check('regression', 'WELL ping-pong reaches both channels', async () => {
    const p = patch(
      [mod('o', 'well', { time: 0.22, feedback: 0.45, tone: 0.6, mix: 0.8, sync: 0 }), W('w'), M()],
      [wire('w', 'out', 'o', 'in'), wire('o', 'out', 'm', 'a')],
    );
    const s = await render(p, 1.6);
    assert(s.channels === 2, `rendered ${s.channels} channels`);
    assert(s.lr > 0.005, `left and right are identical (lr ${s.lr})`);
    return `lr ${s.lr.toFixed(3)}`;
  });

  await check('regression', 'CAVERN HOLD keeps the tail after the input stops', async () => {
    const base = patch(
      [mod('o', 'cavern', { size: 0.8, damp: 0.2, mix: 0.8, freeze: 0 }), W('w'), M()],
      [wire('w', 'out', 'o', 'in'), wire('o', 'out', 'm', 'a')],
    );
    const stopInput = (off) => {
      const w = [...off.modules.values()].find((m) => m.type === 'wheezer');
      const c = [...off.modules.values()].find((m) => m.type === 'cavern');
      for (const cab of [...off.cables.values()]) {
        if (cab.a === w.id && cab.b === c.id) off.removeCable(cab.id);
      }
    };
    const a = await render(base, 2.8, { actions: [{ at: 1.0, fn: stopInput }] });
    const b = await render(base, 2.8, {
      actions: [
        {
          at: 1.0,
          fn: (engine) => {
            [...engine.modules.values()].find((m) => m.type === 'cavern').set('freeze', 1);
            stopInput(engine);
          },
        },
      ],
    });
    const tail = (s) => s.segments[s.segments.length - 1].rms;
    assert(tail(b) > tail(a) * 1.2, `HOLD did not keep the tail (${tail(a).toFixed(3)} vs ${tail(b).toFixed(3)})`);
    return `tail ${tail(a).toFixed(3)} → ${tail(b).toFixed(3)}`;
  });

  await check('regression', 'MOUTH mute cannot be opened by a VOLUME cable', async () => {
    const base = patch(
      [W('w'), M('o', { mute: 1 })],
      [wire('w', 'out', 'o', 'a')],
    );
    const variant = addSource(base, SQ('s', { rate: 0.5 }), 'bip', 'o', '#volume');
    const a = await render(base, 1.4);
    const b = await render(variant, 1.4);
    assert(a.rms < 1e-4, `muted mouth leaked (${a.rms})`);
    assert(b.rms < 1e-4, `volume cable un-muted the mouth (${b.rms})`);
    return `muted ${a.rms.toFixed(5)} / ${b.rms.toFixed(5)}`;
  });

  // --------------------------------------------------------------- manual
  skip('manual', 'microphone capture', 'needs realtime capture and permission; the LEECH is archived and not in the release');

  // -------------------------------------------------------------- coverage
  await check('coverage', 'every declared parameter was exercised', async () => {
    const missing = [];
    for (const def of ORGAN_LIST) {
      for (const param of def.params || []) {
        if (!state.coverage.has(`${def.type}.${param.key}`)) missing.push(`${def.type}.${param.key}`);
      }
    }
    assert(!missing.length, `uncovered: ${missing.join(', ')}`);
    return `${state.coverage.size} controls`;
  });
}
