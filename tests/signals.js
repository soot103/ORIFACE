// Signal checks: every input changes something, every output reaches the
// mouth, and every knob-hole (mod) is actually live.
//
// Each test renders the real graph twice and compares the audio. A pass means
// the two renders are measurably different beyond the null-calibration floor.

import {
  addSource, assert, check, compare, distance, mod, patch, render, wire,
} from './harness.js';

const M = (id = 'm', params = {}) => mod(id, 'mouth', { volume: 0.8, face: 0, mute: 0, ...params });
const W = (id = 'w', params = {}) => mod(id, 'wheezer', { wave: 2, pitch: -12, fine: 0, warp: 0.2, ...params });
const L = (id = 'l', params = {}) => mod(id, 'lung', { rate: 0.3, shape: 0, depth: 1, sync: 0, ...params });
const SQ = (id = 'q', params = {}) => mod(id, 'lung', { rate: 0.5, shape: 3, depth: 1, sync: 0, ...params });
const DC = (id = 'dc') => mod(id, 'lung', { rate: 0, shape: 0, depth: 0, sync: 0 });
const ONE = (id = 'one') => mod(id, 'lung', { rate: 0, shape: 3, depth: 1, sync: 0 });

/** An organ routed to the mouth, with optional extra organs and cables. */
function voiced(type, params = {}, extras = [], cables = [], out = 'out', bpm = 120, mouthParams = {}) {
  return patch(
    [mod('o', type, params), M('m', mouthParams), ...extras],
    [wire('o', out, 'm', 'a'), ...cables],
    bpm,
  );
}

function modReader(stats, type, key) {
  return stats.modValues.some((m) => m.type === type && Math.abs(m.values[key] || 0) > 0.05);
}

async function inputTest(organ, port, base, source, sourceOut = 'out', o = {}) {
  const variant = addSource(base, source, sourceOut, 'o', port, o.depth ?? 1);
  return compare('input', `${organ} ◂ ${port}`, base, variant, {
    seconds: o.seconds ?? 2.0,
    opts: o.render || {},
    check: o.check,
    threshold: o.threshold,
  });
}

async function modTest(organ, key, base, source, sourceOut = 'uni', o = {}) {
  const variant = addSource(base, source, sourceOut, 'o', `#${key}`);
  return compare('mod', `${organ} #${key}`, base, variant, {
    seconds: o.seconds ?? 2.0,
    opts: o.render || {},
    check: (a, b) => {
      if (o.read) assert(modReader(b, organ, key), `the ${key} reader saw no signal`);
      if (o.check) o.check(a, b);
    },
    threshold: o.threshold,
  });
}

async function outputTest(name, p, o = {}) {
  await check('output', name, async () => {
    const s = await render(p, o.seconds ?? 2.0, o.render || {});
    assert(s.nan === 0, `${s.nan} non-finite samples`);
    assert(s.rms > (o.minRms ?? 0.0015), `silent (rms ${s.rms.toFixed(5)})`);
    assert(s.peak < 4, `peak ${s.peak.toFixed(2)}`);
    return `rms ${s.rms.toFixed(3)} · peak ${s.peak.toFixed(2)}`;
  });
}

// ------------------------------------------------------------------ inputs

export async function inputTests() {
  // CLOCK: both hands on the master.
  const clockBase = patch(
    [mod('o', 'clock', { rate: 2, sig: 1, beat: 0, swing: 0, width: 0.5, phase: 0 }), M()],
    [wire('o', 'clk', 'm', 'a')],
  );
  await inputTest('clock', 'reset', clockBase, SQ('s', { rate: 0.3 }), 'bip', {
    seconds: 2.4, render: { play: true },
  });
  await inputTest('clock', 'hold', clockBase, SQ('s', { rate: 0.3 }), 'bip', {
    seconds: 2.4, render: { play: true },
  });

  // WHEEZER: pitch must really move, not just wobble.
  const wheezerBase = voiced('wheezer', { pitch: -12, fine: 0, warp: 0.12 });
  await inputTest('wheezer', 'pitch', wheezerBase, DC('s'), 'uni', {
    check: (a, b) => assert(b.zcr > a.zcr * 1.2, `pitch did not rise: zcr ${a.zcr.toFixed(1)}→${b.zcr.toFixed(1)}`),
  });
  // A 0.5 DC in WARP lands on 14 * 0.5 of pre-gain: the fold is deeper, the
  // waveform it makes a little quieter. Both are real; the compare floor
  // decides whether it is audible.
  await inputTest('wheezer', 'warp', wheezerBase, W('s'), 'out');

  await inputTest('dust', 'rate', voiced('dust', { colour: 0.3, rate: 0.4 }), DC('s'), 'uni');

  await inputTest(
    'hollowbox', 'in',
    patch([mod('o', 'hollowbox', { mode: 0, cutoff: 0.5, res: 0.2, comb: 0.2 }), M()], [wire('o', 'out', 'm', 'a')]),
    W('s'), 'out',
  );
  const hollowBase = voiced(
    'hollowbox', { mode: 0, cutoff: 0.4, res: 0.15, comb: 0.2 },
    [W('w')], [wire('w', 'out', 'o', 'in')],
  );
  await inputTest('hollowbox', 'cutoff', hollowBase, DC('s'), 'uni', {
    check: (a, b) => assert(b.high > a.high * 1.1, `cutoff did not open: high ${a.high.toFixed(4)}→${b.high.toFixed(4)}`),
  });
  await inputTest('hollowbox', 'res', hollowBase, DC('s'), 'uni');

  await inputTest(
    'teeth', 'in',
    patch([mod('o', 'teeth', { bits: 0.5, rate: 0.3, drive: 0.2 }), M()], [wire('o', 'out', 'm', 'a')]),
    W('s'), 'out',
  );
  const teethBase = voiced(
    'teeth', { bits: 0.4, rate: 0.2, drive: 0.2 },
    [W('w')], [wire('w', 'out', 'o', 'in')],
  );
  await inputTest('teeth', 'rate', teethBase, DC('s'), 'uni');
  await inputTest('teeth', 'drive', teethBase, DC('s'), 'uni');

  // RING: A and B each do half the multiplication.
  const ringABase = patch(
    [mod('o', 'ring', { bias: 0.5, depth: 1 }), SQ('q', { rate: 0.4 }), M()],
    [wire('q', 'bip', 'o', 'b'), wire('o', 'out', 'm', 'a')],
  );
  await inputTest('ring', 'a', ringABase, W('s'), 'out');
  const ringBBase = patch(
    [mod('o', 'ring', { bias: 0.2, depth: 0.8 }), W('w'), M()],
    [wire('w', 'out', 'o', 'a'), wire('o', 'out', 'm', 'a')],
  );
  await inputTest('ring', 'b', ringBBase, SQ('s', { rate: 0.4 }), 'bip');

  await inputTest(
    'well', 'in',
    patch([mod('o', 'well', { time: 0.3, feedback: 0.4, tone: 0.5, mix: 0.6, sync: 0 }), M()], [wire('o', 'out', 'm', 'a')]),
    W('s'), 'out',
  );
  const wellBase = voiced(
    'well', { time: 0.2, feedback: 0.3, tone: 0.6, mix: 0.5, sync: 0 },
    [W('w')], [wire('w', 'out', 'o', 'in')],
  );
  await inputTest('well', 'time', wellBase, DC('s'), 'uni');
  await inputTest('well', 'fb', wellBase, DC('s'), 'uni');

  await inputTest(
    'cavern', 'in',
    patch([mod('o', 'cavern', { size: 0.4, damp: 0.4, mix: 0.6, freeze: 0 }), M()], [wire('o', 'out', 'm', 'a')]),
    W('s'), 'out',
  );
  const cavernBase = voiced(
    'cavern', { size: 0.2, damp: 0.4, mix: 0.7, freeze: 0 },
    [W('w')], [wire('w', 'out', 'o', 'in')],
  );
  await inputTest('cavern', 'size', cavernBase, DC('s'), 'uni');
  await inputTest('cavern', 'mix', cavernBase, DC('s'), 'uni');

  const bowlBase = patch(
    [mod('o', 'bowl', { g1: 0.7, g2: 0.7, g3: 0.7, g4: 0.7 }), M()],
    [wire('o', 'out', 'm', 'a')],
  );
  for (const port of ['a', 'b', 'c', 'd']) {
    await inputTest('bowl', port, bowlBase, W('s'), 'out');
  }

  const lungBase = patch(
    [mod('o', 'lung', { rate: 0.2, shape: 0, depth: 1, sync: 0 }), M()],
    [wire('o', 'bip', 'm', 'a')],
  );
  await inputTest('lung', 'rate', lungBase, DC('s'), 'uni', {
    check: (a, b) => assert(b.zcr > a.zcr * 1.2, `LFO rate did not rise: zcr ${a.zcr.toFixed(1)}→${b.zcr.toFixed(1)}`),
  });
  await inputTest('lung', 'clock', lungBase, SQ('s', { rate: 0.4 }), 'bip');
  await inputTest('lung', 'reset', lungBase, SQ('s', { rate: 0.4 }), 'bip');

  const gaspBase = patch(
    [mod('o', 'gasp', { attack: 0.01, decay: 0.15, sustain: 0.5, release: 0.1, div: 2, sync: 0, loop: 0 }), M()],
    [wire('o', 'out', 'm', 'a')],
  );
  await inputTest('gasp', 'trig', gaspBase, SQ('s', { rate: 0.3 }), 'bip');
  await inputTest('gasp', 'clock', gaspBase, SQ('s', { rate: 0.3 }), 'bip');

  const spineClockBase = patch(
    [mod('o', 'spine', { length: 8, division: 4, swing: 0, sync: 1 }), M()],
    [wire('o', 'gate', 'm', 'a')],
  );
  await inputTest('spine', 'clock', spineClockBase, SQ('s', { rate: 0.4 }), 'bip');

  const spineResetBase = patch(
    [
      mod('o', 'spine', { length: 8, division: 2, swing: 0, sync: 0 }),
      SQ('q', { rate: 0.4 }), W('w'), M(),
    ],
    [wire('q', 'bip', 'o', 'clock'), wire('o', 'cv', 'w', 'pitch'), wire('w', 'out', 'm', 'a')],
  );
  await inputTest('spine', 'reset', spineResetBase, SQ('s', { rate: 0.25 }), 'bip');

  const diceInBase = patch(
    [mod('o', 'dice', { mode: 0, rate: 0.5, range: 0.8, sync: 1 }), M()],
    [wire('o', 'out', 'm', 'a')],
  );
  await inputTest('dice', 'in', diceInBase, SQ('s', { rate: 0.5 }), 'bip');

  const diceRateBase = patch(
    [mod('o', 'dice', { mode: 1, rate: 0.2, range: 0.8, sync: 1 }), M()],
    [wire('o', 'out', 'm', 'a')],
  );
  await inputTest('dice', 'rate', diceRateBase, DC('s'), 'uni', {
    seconds: 2.4, render: { play: true },
  });

  const eyeBase = patch(
    [mod('o', 'eye', { time: 0.35 }), M()],
    [wire('o', 'env', 'm', 'a')],
  );
  await inputTest('eye', 'a', eyeBase, W('s'), 'out');
  await inputTest('eye', 'b', eyeBase, W('s'), 'out');

  const mouthBase = patch([M('o')], []);
  await inputTest('mouth', 'a', mouthBase, W('s'), 'out');
  await inputTest('mouth', 'b', mouthBase, W('s'), 'out');
}

// ----------------------------------------------------------------- outputs

export async function outputTests() {
  const clockPlay = { play: true };
  await outputTest('clock.clk', patch(
    [mod('o', 'clock', { rate: 2, sig: 1, beat: 0, swing: 0, width: 0.5, phase: 0 }), M()],
    [wire('o', 'clk', 'm', 'a')],
  ), { seconds: 1.8, render: clockPlay });
  await outputTest('clock.bar', patch(
    [mod('o', 'clock', { rate: 2, sig: 1, beat: 0, swing: 0, width: 0.5, phase: 0 }), M()],
    [wire('o', 'bar', 'm', 'a')],
  ), { seconds: 1.8, render: clockPlay });
  await outputTest('clock.ramp', patch(
    [mod('o', 'clock', { rate: 2, sig: 1, beat: 0, swing: 0, width: 0.5, phase: 0 }), M()],
    [wire('o', 'ramp', 'm', 'a')],
  ), { seconds: 1.8, render: clockPlay });

  await outputTest('wheezer.out', voiced('wheezer'));
  await outputTest('wheezer.sqr', voiced('wheezer', {}, [], [], 'sqr'));
  await outputTest('dust.out', voiced('dust'));
  await outputTest('hollowbox.out', voiced(
    'hollowbox', { mode: 0, cutoff: 0.5, res: 0.2, comb: 0.2 },
    [W('w')], [wire('w', 'out', 'o', 'in')],
  ));
  await outputTest('teeth.out', voiced(
    'teeth', {}, [W('w')], [wire('w', 'out', 'o', 'in')],
  ));
  await outputTest('ring.out', voiced(
    'ring', { bias: 0.35, depth: 1 },
    [W('w'), SQ('q', { rate: 0.4 })],
    [wire('w', 'out', 'o', 'a'), wire('q', 'bip', 'o', 'b')],
  ));
  await outputTest('well.out', voiced(
    'well', { time: 0.3, feedback: 0.4, tone: 0.5, mix: 0.6, sync: 0 },
    [W('w')], [wire('w', 'out', 'o', 'in')],
  ));
  await outputTest('cavern.out', voiced(
    'cavern', { size: 0.4, damp: 0.4, mix: 0.7, freeze: 0 },
    [W('w')], [wire('w', 'out', 'o', 'in')],
  ));
  await outputTest('bowl.out', voiced('bowl', {}, [W('w')], [wire('w', 'out', 'o', 'a')]));
  await outputTest('lung.bip', patch(
    [mod('o', 'lung', { rate: 0.3, shape: 0, depth: 1, sync: 0 }), M()],
    [wire('o', 'bip', 'm', 'a')],
  ));
  await outputTest('lung.uni', patch(
    [mod('o', 'lung', { rate: 0.2, shape: 0, depth: 1, sync: 0 }), M()],
    [wire('o', 'uni', 'm', 'a')],
  ), { minRms: 0.05 });

  const envBase = (out) => patch(
    [mod('o', 'gasp', { attack: 0.01, decay: 0.15, sustain: 0.5, release: 0.1, div: 2, sync: 0, loop: 0 }),
      SQ('q', { rate: 0.35 }), M()],
    [wire('q', 'bip', 'o', 'trig'), wire('o', out, 'm', 'a')],
  );
  await outputTest('gasp.out', envBase('out'));
  await outputTest('gasp.inv', envBase('inv'), { minRms: 0.05 });

  await outputTest('spine.cv', patch(
    [mod('o', 'spine', { length: 8, division: 4, swing: 0, sync: 1 }), M()],
    [wire('o', 'cv', 'm', 'a')],
  ), { seconds: 1.8, render: clockPlay });
  await outputTest('spine.gate', patch(
    [mod('o', 'spine', { length: 8, division: 4, swing: 0, sync: 1 }), M()],
    [wire('o', 'gate', 'm', 'a')],
  ), { seconds: 1.8, render: clockPlay });
  await outputTest('dice.out', patch(
    [mod('o', 'dice', { mode: 0, rate: 0.5, range: 0.8, sync: 1 }), M()],
    [wire('o', 'out', 'm', 'a')],
  ), { seconds: 1.8, render: clockPlay });
  await outputTest('eye.env', patch(
    [mod('o', 'eye', { time: 0.35 }), W('w'), M()],
    [wire('w', 'out', 'o', 'a'), wire('o', 'env', 'm', 'a')],
  ), { minRms: 0.01 });
}

// -------------------------------------------------------------------- mods

export async function modTests() {
  await modTest('wheezer', 'fine', voiced('wheezer', { fine: 0, warp: 0.15 }), L('s', { rate: 0.3 }), 'bip', {
    check: (a, b) => assert(b.zcrSpread > a.zcrSpread + 0.02, 'fine did not add vibrato'),
  });
  await modTest('dust', 'colour', voiced('dust', { colour: 0.2, rate: 0.5 }), DC('s'), 'uni', { read: true });

  const box = (comb) => voiced(
    'hollowbox', { mode: 0, cutoff: 0.42, res: 0.15, comb },
    [W('w')], [wire('w', 'out', 'o', 'in')],
  );
  await modTest('hollowbox', 'comb', box(0.4), DC('s'), 'uni');

  const teeth = voiced(
    'teeth', { bits: 0.75, rate: 0.3, drive: 0.15 },
    [W('w')], [wire('w', 'out', 'o', 'in')],
  );
  await modTest('teeth', 'bits', teeth, ONE('s'), 'uni', { read: true });

  const ring = (bias, depth) => voiced(
    'ring', { bias, depth },
    [W('w'), SQ('q', { rate: 0.4 })],
    [wire('w', 'out', 'o', 'a'), wire('q', 'bip', 'o', 'b')],
  );
  await modTest('ring', 'bias', ring(0, 1), DC('s'), 'uni');
  await modTest('ring', 'depth', ring(0.2, 0.2), DC('s'), 'uni');

  const well = (mix) => voiced(
    'well', { time: 0.25, feedback: 0.3, tone: 0.45, mix, sync: 0 },
    [W('w')], [wire('w', 'out', 'o', 'in')],
  );
  await modTest('well', 'tone', well(0.5), DC('s'), 'uni', { read: true });
  await modTest('well', 'mix', well(0.2), DC('s'), 'uni', { read: true });

  const cave = (size, damp, mix) => voiced(
    'cavern', { size, damp, mix, freeze: 0 },
    [W('w')], [wire('w', 'out', 'o', 'in')],
  );
  await modTest('cavern', 'size', cave(0.3, 0.4, 0.7), DC('s'), 'uni', { read: true });
  await modTest('cavern', 'damp', cave(0.5, 0.3, 0.7), DC('s'), 'uni', { read: true });
  await modTest('cavern', 'mix', cave(0.5, 0.4, 0.2), DC('s'), 'uni', { read: true });

  const bowl = patch(
    [
      mod('o', 'bowl', { g1: 0.7, g2: 0.7, g3: 0.7, g4: 0.7 }),
      W('w1'), W('w2', { pitch: -7 }), W('w3', { wave: 1, pitch: 3 }), W('w4', { wave: 3, pitch: -19 }),
      M(),
    ],
    [
      wire('w1', 'out', 'o', 'a'), wire('w2', 'out', 'o', 'b'),
      wire('w3', 'out', 'o', 'c'), wire('w4', 'out', 'o', 'd'),
      wire('o', 'out', 'm', 'a'),
    ],
  );
  for (const key of ['g1', 'g2', 'g3', 'g4']) {
    await modTest('bowl', key, bowl, DC('s'), 'uni');
  }

  await modTest('lung', 'depth', patch(
    [mod('o', 'lung', { rate: 0.3, shape: 0, depth: 1, sync: 0 }), M()],
    [wire('o', 'bip', 'm', 'a')],
  ), DC('s'), 'uni', {
    check: (a, b) => assert(b.rms > a.rms * 1.1, `depth did not scale the LFO: ${a.rms.toFixed(3)}→${b.rms.toFixed(3)}`),
  });

  const gasp = (params) => patch(
    [mod('o', 'gasp', {
      attack: 0.02, decay: 0.2, sustain: 0.5, release: 0.15, div: 2, sync: 0, loop: 0, ...params,
    }), SQ('q', { rate: 0.3 }), M()],
    [wire('q', 'bip', 'o', 'trig'), wire('o', 'out', 'm', 'a')],
  );
  for (const key of ['attack', 'decay', 'sustain', 'release']) {
    await modTest('gasp', key, gasp({}), DC('s'), 'uni', { read: true });
  }

  await modTest('spine', 'length', patch(
    [mod('o', 'spine', { length: 3, division: 4, swing: 0, sync: 1 }), W('w'), M()],
    [wire('o', 'cv', 'w', 'pitch'), wire('w', 'out', 'm', 'a')],
  ), DC('s'), 'uni', {
    read: true, seconds: 2.2, render: { play: true },
  });
  await modTest('spine', 'swing', patch(
    [mod('o', 'spine', { length: 8, division: 2, swing: 0, sync: 0 }), SQ('q', { rate: 0.5 }), W('w'), M()],
    [wire('q', 'bip', 'o', 'clock'), wire('o', 'cv', 'w', 'pitch'), wire('w', 'out', 'm', 'a')],
  ), DC('s'), 'uni', { read: true, seconds: 2.2 });

  await modTest('dice', 'range', patch(
    [mod('o', 'dice', { mode: 0, rate: 0.5, range: 0, sync: 0 }), SQ('q', { rate: 0.5 }), M()],
    [wire('q', 'bip', 'o', 'in'), wire('o', 'out', 'm', 'a')],
  ), DC('s'), 'uni', {
    read: true,
    check: (a, b) => {
      assert(a.rms < 0.001, `STEP with RANGE 0 should be silent, got ${a.rms}`);
      assert(b.rms > 0.01, `RANGE cable did not produce steps, rms ${b.rms}`);
    },
  });

  await modTest('mouth', 'volume', patch(
    [W('w'), M('o')], [wire('w', 'out', 'o', 'a')],
  ), DC('s'), 'uni');
}
