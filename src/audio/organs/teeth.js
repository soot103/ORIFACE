import { gain, shaper, softClipCurve, clamp } from '../param.js';

export const teeth = {
  type: 'teeth',
  name: 'TEETH',
  sub: 'CRUSH',
  w: 184,
  inputs: [
    { key: 'in', label: 'IN' },
    { key: 'rate', label: 'RATE' },
    { key: 'drive', label: 'DRV' },
  ],
  outputs: [{ key: 'out', label: 'OUT' }],
  params: [
    { key: 'bits', kind: 'knob', label: 'BITS', min: 0, max: 1, def: 0.22, fmt: 'bits' },
    { key: 'rate', kind: 'knob', label: 'RATE', min: 0, max: 1, def: 0.2, fmt: 'pct' },
    { key: 'drive', kind: 'knob', label: 'DRIVE', min: 0, max: 1, def: 0.15, fmt: 'pct' },
  ],
  build(ctx, api) {
    const p = api.inst.params;

    const cr = new AudioWorkletNode(ctx, 'crush', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    const bitsP = cr.parameters.get('bits');
    const rateP = cr.parameters.get('rate');

    // One drive stage, before the quantiser, so pushing DRIVE spends bits on
    // harmonics rather than just making everything louder.
    const pre = gain(ctx, 1);
    // Unity below the knee, but a high ceiling: the quantiser still needs
    // peaks to cross zero at one bit, or extreme reduction just gates.
    const fold = shaper(ctx, softClipCurve(2048, 0.5));
    const dc = ctx.createBiquadFilter();
    dc.type = 'highpass';
    dc.frequency.value = 26;
    dc.Q.value = 0.5;
    const clip = shaper(ctx, softClipCurve(2048, 0.8));
    const out = gain(ctx, 1);

    api.inst.inputs.in.connect(pre);
    pre.connect(fold);
    fold.connect(cr);
    cr.connect(dc);
    dc.connect(clip);
    clip.connect(out);

    api.inst.inputs.rate.connect(rateP);
    const driveScale = gain(ctx, 2.2);
    api.inst.inputs.drive.connect(driveScale);
    driveScale.connect(pre.gain);

    function apply(t) {
      const drive = clamp(p.drive, 0, 1);
      const shown = 16 - clamp(p.bits, 0, 1) * 15;
      // One or two bits turn any input into a full-scale square, so the last
      // step of BITS needs its own trim; above ~3 bits it is transparent.
      const harsh = clamp((3 - shown) / 2, 0, 1);
      // Unity slope at zero plus a trim that follows the drive: DRIVE should
      // dirty the sound, not turn it up.
      pre.gain.setTargetAtTime(1 + drive * 3.6, t, 0.02);
      out.gain.setTargetAtTime(Math.min(1 / (1 + drive * 2.85), 1 - harsh * 0.79), t, 0.02);
      bitsP.setTargetAtTime(16 - clamp(p.bits, 0, 1) * 15, t, 0.02);
      rateP.setTargetAtTime(1 - clamp(p.rate, 0, 1) * 0.985, t, 0.02);
    }

    function set(key, value) {
      apply(ctx.currentTime);
    }

    for (const k in p) set(k, p[k]);

    return {
      outputs: { out },
      mods: { bits: { read: (m) => bitsP.setTargetAtTime(16 - clamp(p.bits + m.value * 0.5, 0, 1) * 15, ctx.currentTime, 0.02) } },
      set,
    };
  },
};
