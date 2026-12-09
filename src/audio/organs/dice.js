import { gain, constant, clamp } from '../param.js';
import { noiseBuffer, loopSource } from './shared.js';

export const dice = {
  type: 'dice',
  name: 'DICE',
  sub: 'RANDOM',
  needsClock: true,
  syncPort: 'in',
  w: 184,
  inputs: [
    { key: 'in', label: 'CLK' },
    { key: 'rate', label: 'RATE' },
  ],
  outputs: [{ key: 'out', label: 'OUT' }],
  params: [
    { key: 'mode', kind: 'step', label: 'MODE', options: ['STEP', 'DRIFT', 'SMOOTH'], def: 0 },
    { key: 'rate', kind: 'knob', label: 'RATE', min: 0, max: 1, def: 0.5, fmt: 'pct' },
    { key: 'range', kind: 'knob', label: 'RANGE', min: 0, max: 1, def: 0.8, fmt: 'pct' },
    { key: 'sync', kind: 'toggle', label: 'SYNC', def: 1 },
  ],
  build(ctx, api) {
    const p = api.inst.params;
    const out = gain(ctx, 1);

    const stepSrc = constant(ctx, 0);
    const stepGain = gain(ctx, 1);

    const src = loopSource(ctx, noiseBuffer(ctx, 'white'));
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    const driftGain = gain(ctx, 0);
    const driftAmp = gain(ctx, 0);

    src.connect(lp);
    lp.connect(driftAmp);
    driftAmp.connect(driftGain);
    driftGain.connect(out);
    stepSrc.connect(stepGain);
    stepGain.connect(out);

    const rateScale = gain(ctx, 40);
    api.inst.inputs.rate.connect(rateScale);
    rateScale.connect(lp.frequency);

    let rateCv = 0;
    let rangeCv = 0;
    api.simple('rate', (m) => { rateCv = m.value; });
    const rateNow = () => clamp(p.rate + rateCv * 0.5, 0, 1);
    const rangeNow = () => clamp(p.range + rangeCv, 0, 1);
    // In STEP mode RATE sets how many clock pulses pass between new values.
    // 0.5 (the default) keeps the old every-other-step feel.
    const stepEvery = () => clamp(Math.round(2 + (0.5 - rateNow()) * 8), 1, 8);

    let lastRandom = 0;
    const randomise = (t) => {
      lastRandom = Math.random() * 2 - 1;
      stepSrc.offset.setValueAtTime(lastRandom * rangeNow(), t);
    };

    api.gate('in', (on) => { if (on) randomise(ctx.currentTime + 0.003); });
    const offStep = api.engine.on('step', ({ time, index }) => {
      // SYNC off means only a cable in CLK can roll the dice.
      if (p.sync < 0.5) return;
      if (index % stepEvery() !== 0) return;
      if (api.engine.isPatched(api.inst.id, 'in')) return;
      randomise(time);
    });

    function set(key, value) {
      const t = ctx.currentTime;
      if (key === 'mode') {
        const m = Math.round(value);
        stepGain.gain.setTargetAtTime(m === 0 ? 1 : 0, t, 0.02);
        driftGain.gain.setTargetAtTime(m === 0 ? 0 : 1, t, 0.02);
        lp.frequency.setTargetAtTime(m === 2 ? 0.8 + p.rate * 5 : 3 + p.rate * 26, t, 0.05);
      } else if (key === 'rate') {
        if (Math.round(p.mode) !== 0) {
          lp.frequency.setTargetAtTime(Math.round(p.mode) === 2 ? 0.8 + value * 5 : 3 + value * 26, t, 0.05);
        }
        // STEP mode reads rateNow() on the next pulse; nothing to schedule.
      } else if (key === 'range') {
        driftAmp.gain.setTargetAtTime(rangeNow() * 2.4, t, 0.02);
        stepSrc.offset.setValueAtTime(lastRandom * rangeNow(), t);
      }
    }

    for (const k in p) set(k, p[k]);

    return {
      outputs: { out },
      mods: {
        range: {
          read: (m) => {
            rangeCv = m.value;
            const t = ctx.currentTime;
            driftAmp.gain.setTargetAtTime(rangeNow() * 2.4, t, 0.02);
            stepSrc.offset.setValueAtTime(lastRandom * rangeNow(), t);
          },
        },
      },
      set,
      dispose() {
        offStep && offStep();
        try { src.stop(); } catch { /* gone */ }
      },
    };
  },
};
