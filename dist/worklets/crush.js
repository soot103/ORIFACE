// ORIFACE — bit + rate reduction (sample and hold).
// rate is a fraction of full sample rate: 1 = transparent, 0.02 = gravel.
class CrushProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'bits', defaultValue: 16, minValue: 1, maxValue: 16, automationRate: 'k-rate' },
      { name: 'rate', defaultValue: 1, minValue: 0.001, maxValue: 1, automationRate: 'k-rate' },
      { name: 'drive', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    this.phase = 1;
    this.hold = 0;
  }

  process(inputs, outputs, params) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || !output.length) return true;
    const src = input && input[0];
    const bits = Math.max(1, Math.min(16, params.bits[0]));
    const rate = Math.max(0.001, Math.min(1, params.rate[0]));
    const drive = params.drive[0];
    // A proper 2^n-level quantiser: one bit is a square, not a gate that only
    // opens on peaks above half scale.
    const steps = Math.pow(2, bits) - 1;
    const norm = Math.tanh(1 + drive * 10) || 1;

    let phase = this.phase;
    let hold = this.hold;
    const out = output[0];
    for (let i = 0; i < out.length; i++) {
      phase += rate;
      if (phase >= 1) {
        phase -= 1;
        let x = src ? src[i] : 0;
        if (drive > 0.001) x = Math.tanh(x * (1 + drive * 10)) / norm;
        x = (Math.round((x + 1) * 0.5 * steps) / steps) * 2 - 1;
        hold = x;
      }
      out[i] = hold;
    }
    this.phase = phase;
    this.hold = hold;
    return true;
  }
}

registerProcessor('crush', CrushProcessor);
