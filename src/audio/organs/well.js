import { gain, clamp } from '../param.js';
import { highpass, lowpass, mono, sat, setMix, wetTrim } from '../effects.js';
import { syncActive, syncDivision, syncSeconds } from '../sync.js';

const freeDelay = (v) => 0.02 + clamp(v, 0, 1) * 0.88;

/** The delay the machine will use: free-running, or snapped when SYNC has a clock. */
const delaySeconds = (v, synced, bpm) => {
  const free = freeDelay(v);
  return synced ? Math.min(2, syncSeconds(free, bpm || 96)) : free;
};

export const well = {
  type: 'well',
  name: 'WELL',
  sub: 'DELAY',
  w: 196,
  inputs: [
    { key: 'in', label: 'IN' },
    { key: 'time', label: 'TIME' },
    { key: 'fb', label: 'FB' },
  ],
  outputs: [{ key: 'out', label: 'OUT' }],
  params: [
    {
      key: 'time', kind: 'knob', label: 'TIME', min: 0, max: 1, def: 0.35,
      // SYNC snaps this knob to the BPM when it has a clock. Then the readout
      // is the musical division; otherwise it is the real delay in ms.
      paramText: (v, inst, engine) => {
        if (inst && inst.params.sync >= 0.5 && syncActive(inst, engine)) return syncDivision(freeDelay(v), engine && engine.bpm);
        return `${Math.round(freeDelay(v) * 1000)}MS`;
      },
    },
    { key: 'feedback', kind: 'knob', label: 'FEED', min: 0, max: 1, def: 0.55, fmt: 'pct' },
    { key: 'tone', kind: 'knob', label: 'TONE', min: 0, max: 1, def: 0.55, fmt: 'pct' },
    { key: 'mix', kind: 'knob', label: 'MIX', min: 0, max: 1, def: 0.4, fmt: 'pct' },
    { key: 'sync', kind: 'toggle', label: 'SYNC', def: 0 },
  ],
  // WELL has no CLK hole: its SYNC follows the running tempo, not a cable.
  syncPort: null,
  build(ctx, api) {
    const p = api.inst.params;

    const input = mono(ctx);
    api.inst.inputs.in.connect(input);

    const send = highpass(ctx, 110, 0.6);
    const delayL = ctx.createDelay(2);
    const delayR = ctx.createDelay(2);
    const toneL = lowpass(ctx, 8000, 0.5);
    const toneR = lowpass(ctx, 8000, 0.5);
    const fold = sat(ctx, 1.4);
    const loop = highpass(ctx, 90, 0.6);
    const fb = gain(ctx, 0.5);

    // Ping-pong: the first repeat lands left, the next right, and the right
    // tap feeds back only into the left delay, so the repeats alternate. Only
    // the right tap is heard; the left one is the other half of the loop and
    // listening to both ends would blur the bounce back to the middle.
    input.connect(send);
    send.connect(delayL);
    delayL.connect(toneL);
    toneL.connect(delayR);
    delayR.connect(toneR);
    toneR.connect(loop);
    loop.connect(fold);
    fold.connect(fb);
    fb.connect(delayL);

    const dry = gain(ctx, 1);
    const wet = gain(ctx, 0);
    const merger = ctx.createChannelMerger(2);
    const out = gain(ctx, 1);

    input.connect(dry);
    dry.connect(out);
    // Left carries the first round, right the second: alternate taps arrive
    // half a repeat apart, so the delay reads as a bounce, not a smear.
    toneL.connect(merger, 0, 0);
    toneR.connect(merger, 0, 1);
    merger.connect(wet);
    wet.connect(out);

    const timeScale = gain(ctx, 0.88);
    api.inst.inputs.time.connect(timeScale);
    timeScale.connect(delayL.delayTime);
    timeScale.connect(delayR.delayTime);
    const fbScale = gain(ctx, 0.9);
    api.inst.inputs.fb.connect(fbScale);
    fbScale.connect(fb.gain);

    let lastTone = -1;

    function apply(t, tau = 0.02) {
      // A delay needs a tempo, not a tick: with SYNC on, TIME snaps to the
      // nearest note value and follows the top-bar BPM.
      const secs = delaySeconds(p.time, p.sync >= 0.5 && syncActive(api.inst, api.engine), api.engine.bpm);
      const amount = clamp(p.feedback, 0, 1) * 0.92;
      const hz = 350 * Math.pow(2, clamp(p.tone, 0, 1) * 5.6);

      delayL.delayTime.setTargetAtTime(secs, t, 0.06);
      delayR.delayTime.setTargetAtTime(secs, t, 0.06);
      fb.gain.setTargetAtTime(amount, t, tau);
      if (Math.abs(hz - lastTone) > 1) {
        lastTone = hz;
        toneL.frequency.setTargetAtTime(hz, t, 0.03);
        toneR.frequency.setTargetAtTime(hz, t, 0.03);
      }
      // A delay at 100% wet stacks every repeat into the level. Normalise the
      // wet path against the feedback so MIX moves the balance, not the volume.
      setMix(dry, wet, p.mix, t, wetTrim(amount, 0.35, 1.38));
    }

    function set(key, value) {
      apply(ctx.currentTime, key === 'time' ? 0.05 : 0.02);
    }

    for (const k in p) set(k, p[k]);

    const offTransport = api.engine.on('transport', () => {
      if (p.sync >= 0.5) apply(ctx.currentTime, 0.03);
    });

    let lastMix = p.mix;

    return {
      outputs: { out },
      mods: {
        tone: {
          read: (m) => {
            const hz = 350 * Math.pow(2, clamp(p.tone + m.value, 0, 1) * 5.6);
            lastTone = hz;
            toneL.frequency.setTargetAtTime(hz, ctx.currentTime, 0.03);
            toneR.frequency.setTargetAtTime(hz, ctx.currentTime, 0.03);
          },
        },
        mix: {
          read: (m) => {
            const value = p.mix + m.value;
            if (Math.abs(value - lastMix) < 0.002) return;
            lastMix = value;
            setMix(dry, wet, value, ctx.currentTime, wetTrim(clamp(p.feedback, 0, 1) * 0.92, 0.35, 1.38));
          },
        },
      },
      set,
      dispose() {
        offTransport();
        try { merger.disconnect(); } catch { /* gone */ }
      },
    };
  },
};
