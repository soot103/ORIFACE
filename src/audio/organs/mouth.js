import { gain, clamp } from '../param.js';

export const mouth = {
  type: 'mouth',
  name: 'THE MOUTH',
  sub: 'OUT',
  w: 216,
  display: 'face',
  displaySize: [184, 76],
  inputs: [
    { key: 'a', label: 'A' },
    { key: 'b', label: 'B' },
  ],
  outputs: [],
  params: [
    { key: 'volume', kind: 'knob', label: 'VOLUME', min: 0, max: 1, def: 0.8, fmt: 'pct' },
    { key: 'face', kind: 'step', label: 'FACE', options: ['CALM', 'WIDE', 'TEETH', 'SLEEP'], def: 0 },
    { key: 'mute', kind: 'toggle', label: 'MUTE', def: 0 },
  ],
  build(ctx, api) {
    const p = api.inst.params;
    const sum = gain(ctx, 1);
    const swell = gain(ctx, 1);
    const vol = gain(ctx, Math.pow(clamp(p.volume, 0, 1), 1.4) * 0.95);
    // MUTE is its own gate after the volume stage, so a cable into VOLUME
    // cannot silently un-mute the mouth. A patch that loads already muted
    // starts closed instead of leaking the first ramp.
    const muteGain = gain(ctx, p.mute >= 0.5 ? 0 : 1);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.35;

    api.inst.inputs.a.connect(sum);
    api.inst.inputs.b.connect(sum);
    sum.connect(swell);
    swell.connect(vol);
    vol.connect(muteGain);
    muteGain.connect(api.engine.mouthBus);
    vol.connect(analyser);
    analyser.connect(api.engine.sink);

    const data = new Float32Array(analyser.fftSize);
    let lastKey = '';

    function set(key, value) {
      const t = ctx.currentTime;
      if (key === 'volume') {
        const v = clamp(value, 0, 1);
        vol.gain.setTargetAtTime(Math.pow(v, 1.4) * 0.95, t, 0.02);
      } else if (key === 'mute') {
        muteGain.gain.setTargetAtTime(value >= 0.5 ? 0 : 1, t, 0.03);
      }
    }

    for (const k in p) set(k, p[k]);

    return {
      outputs: {},
      mods: { volume: { param: vol.gain, scale: 0.9 } },
      set,
      /** used once, by the arrival, to let the first sound bloom instead of click */
      swellIn(seconds = 1.6) {
        const t = ctx.currentTime;
        swell.gain.cancelScheduledValues(t);
        swell.gain.setValueAtTime(0, t);
        swell.gain.linearRampToValueAtTime(1, t + seconds);
      },
      render(g, w, h) {
        analyser.getFloatTimeDomainData(data);
        let peak = 0;
        for (let i = 0; i < data.length; i++) {
          const a = Math.abs(data[i]);
          if (a > peak) peak = a;
        }
        const draw = api.engine.renderers && api.engine.renderers.face;
        if (!draw) return;
        const level = clamp(peak * 2.4, 0, 1);
        const wired = [...api.engine.cables.values()].some((c) => c.b === api.inst.id);
        const key = `${Math.round(level * 64)}:${Math.round(p.face)}:${p.mute >= 0.5}:${wired}:${w}x${h}`;
        if (key === lastKey) return;
        lastKey = key;
        draw(g, w, h, {
          level,
          face: Math.round(p.face),
          dead: p.mute >= 0.5,
          eyes: wired,
        });
      },
    };
  },
};
