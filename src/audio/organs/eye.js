import { gain, shaper, absCurve } from '../param.js';

export const eye = {
  type: 'eye',
  name: 'EYE',
  sub: 'SCOPE',
  w: 216,
  display: 'scope',
  displaySize: [176, 56],
  inputs: [
    { key: 'a', label: 'A' },
    { key: 'b', label: 'B' },
  ],
  outputs: [{ key: 'env', label: 'ENV' }],
  params: [{
    key: 'time', kind: 'knob', label: 'WINDOW', min: 0, max: 1, def: 0.35,
    // The display reads 2048 samples; say how much time that window is.
    paramText: (v, inst, engine) => {
      const sr = (engine && engine.ctx && engine.ctx.sampleRate) || 48000;
      const frames = Math.max(64, Math.floor(2048 * (0.04 + (1 - Math.max(0, Math.min(1, v))) * 0.9)));
      return `${Math.round((frames / sr) * 1000)}MS`;
    },
  }],
  build(ctx, api) {
    const p = api.inst.params;
    const sum = gain(ctx, 1);
    api.inst.inputs.a.connect(sum);
    api.inst.inputs.b.connect(sum);

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0;
    sum.connect(analyser);
    analyser.connect(api.engine.sink);

    const rect = shaper(ctx, absCurve());
    const follow = ctx.createBiquadFilter();
    follow.type = 'lowpass';
    follow.frequency.value = 9;
    const amp = gain(ctx, 2.2);
    const env = gain(ctx, 1);
    sum.connect(rect);
    rect.connect(follow);
    follow.connect(amp);
    amp.connect(env);

    const data = new Float32Array(analyser.fftSize);
    let stillKey = '';

    return {
      outputs: { env },
      render(g, w, h) {
        analyser.getFloatTimeDomainData(data);
        const draw = api.engine.renderers && api.engine.renderers.scope;
        if (!draw) return;
        let active = false;
        for (let i = 0; i < data.length; i++) {
          if (data[i] > 1e-4 || data[i] < -1e-4) {
            active = true;
            break;
          }
        }
        if (!active) {
          const key = `${w}x${h}:${p.time.toFixed(3)}`;
          if (key === stillKey) return;
          stillKey = key;
        } else {
          stillKey = '';
        }
        draw(g, w, h, data, p.time);
      },
    };
  },
};
