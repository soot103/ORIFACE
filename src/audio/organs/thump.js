import { gain, shaper, tanhCurve, clamp, noteHz } from '../param.js';
import { noiseBuffer, loopSource } from './shared.js';

export const thump = {
  type: 'thump',
  name: 'THUMP',
  sub: 'DRUM',
  w: 196,
  inputs: [
    { key: 'trig', label: 'TRIG' },
    { key: 'pitch', label: 'PCH' },
  ],
  outputs: [
    { key: 'out', label: 'OUT' },
  ],
  params: [
    { key: 'pitch', kind: 'knob', label: 'PITCH', min: -36, max: 12, step: 1, def: -24, unit: 'ST' },
    { key: 'decay', kind: 'knob', label: 'DECAY', min: 0.02, max: 1.5, def: 0.28 },
    { key: 'tone', kind: 'knob', label: 'TONE', min: 0, max: 1, def: 0.6, fmt: 'pct' },
    { key: 'click', kind: 'knob', label: 'CLICK', min: 0, max: 1, def: 0.35, fmt: 'pct' },
    { key: 'drive', kind: 'knob', label: 'DRIVE', min: 0, max: 1, def: 0.15, fmt: 'pct' },
  ],
  build(ctx, api) {
    const p = api.inst.params;

    const bodyOsc = ctx.createOscillator();
    bodyOsc.type = 'sine';
    const bodyGain = gain(ctx, 0);
    const clickSrc = loopSource(ctx, noiseBuffer(ctx, 'white'));
    const clickHp = ctx.createBiquadFilter();
    clickHp.type = 'highpass';
    clickHp.frequency.value = 1800;
    const clickGain = gain(ctx, 0);

    const mix = gain(ctx, 1);
    const driveIn = gain(ctx, 1);
    const clip = shaper(ctx, tanhCurve(2048, 1.4));
    const driveWet = gain(ctx, 0);
    const driveDry = gain(ctx, 1);
    const out = gain(ctx, 0.9);

    bodyOsc.connect(bodyGain);
    bodyGain.connect(mix);
    clickSrc.connect(clickHp);
    clickHp.connect(clickGain);
    clickGain.connect(mix);

    mix.connect(driveIn);
    driveIn.connect(clip);
    clip.connect(driveWet);
    driveWet.connect(out);
    mix.connect(driveDry);
    driveDry.connect(out);

    // Pitch CV in (1V/oct = 1200 cents)
    const pitchScale = gain(ctx, 1200);
    api.inst.inputs.pitch.connect(pitchScale);
    pitchScale.connect(bodyOsc.detune);

    let pitchCv = 0;
    api.simple('pitch', (m) => { if (Number.isFinite(m.value)) pitchCv = m.value; });

    function baseHz() {
      return noteHz(p.pitch + pitchCv * 12);
    }

    function hit() {
      const t = ctx.currentTime;
      const hz = Math.max(25, baseHz());
      const decay = clamp(p.decay, 0.02, 1.5);
      const tone = clamp(p.tone, 0, 1);
      const click = clamp(p.click, 0, 1);

      // Pitch sweep: start higher, drop to base.
      const sweep = hz * (1.5 + tone * 3.5);
      bodyOsc.frequency.cancelScheduledValues(t);
      bodyOsc.frequency.setValueAtTime(sweep, t);
      bodyOsc.frequency.exponentialRampToValueAtTime(hz, t + Math.min(0.08, decay * 0.35));

      // Body amp envelope.
      bodyGain.gain.cancelScheduledValues(t);
      bodyGain.gain.setValueAtTime(0.0001, t);
      bodyGain.gain.linearRampToValueAtTime(0.9, t + 0.004);
      bodyGain.gain.exponentialRampToValueAtTime(0.0001, t + decay);

      // Click envelope.
      clickGain.gain.cancelScheduledValues(t);
      clickGain.gain.setValueAtTime(0.0001, t);
      clickGain.gain.linearRampToValueAtTime(click * 0.7, t + 0.002);
      clickGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.015 + click * 0.03);
    }

    api.gate('trig', (on) => { if (on) hit(); });

    function set(key, value) {
      const t = ctx.currentTime;
      if (key === 'pitch') {
        bodyOsc.frequency.setTargetAtTime(Math.max(25, baseHz()), t, 0.02);
      } else if (key === 'drive') {
        const d = clamp(value, 0, 1);
        driveWet.gain.setTargetAtTime(d, t, 0.02);
        driveDry.gain.setTargetAtTime(1 - d * 0.6, t, 0.02);
        driveIn.gain.setTargetAtTime(1 + d * 6, t, 0.02);
      }
    }

    bodyOsc.frequency.value = Math.max(25, noteHz(p.pitch));
    for (const k in p) set(k, p[k]);
    bodyOsc.start();

    return {
      outputs: { out },
      set,
      dispose() {
        try { bodyOsc.stop(); } catch { /* already stopped */ }
        try { bodyOsc.disconnect(); } catch { /* gone */ }
        try { clickSrc.stop(); } catch { /* already stopped */ }
      },
    };
  },
};
