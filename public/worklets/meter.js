// ORIFACE — meter / gate detector.
// Reports peak, rms and last sample to the main thread, and posts gate edges.
// A gate input is any signal at all: audio into a gate just triggers on threshold.
class MeterProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'threshold', defaultValue: 0.5, minValue: 0, maxValue: 4, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    this.on = false;
    this.blocks = 0;
    this.peak = 0;
    this.sum = 0;
    this.value = 0;
    this.env = 0;
  }

  process(inputs, outputs, params) {
    const ch = inputs[0] && inputs[0][0];
    const th = params.threshold[0];

    if (ch) {
      let peak = 0;
      let sum = 0;
      let hi = -1;
      for (let i = 0; i < ch.length; i++) {
        const x = ch[i];
        const a = x < 0 ? -x : x;
        if (a > peak) peak = a;
        if (x > hi) hi = x;
        sum += x * x;
      }
      const last = ch[ch.length - 1];
      this.value = last;
      if (peak > this.peak) this.peak = peak;
      this.sum += sum;

      // Envelope follower on the signed peak, not an instant comparator:
      // clocks still produce clean edges, but a 200 Hz tone holds the gate
      // open instead of machine-gunning an envelope two hundred times a second.
      this.env = hi > this.env * 0.75 ? hi : this.env * 0.75;
      const now = this.env > th ? true : this.on ? this.env > th * 0.6 : false;
      if (now !== this.on) {
        this.on = now;
        this.port.postMessage({ type: 'gate', on: now });
      }
    }

    this.blocks++;
    if (this.blocks >= 4) {
      // Idle buses stay silent: only post when there is something to report.
      // (A rack full of unpatched holes would otherwise flood the main thread.)
      if (this.peak > 1e-6) {
        this.port.postMessage({
          type: 'meter',
          peak: this.peak,
          rms: Math.sqrt(this.sum / (128 * 4)),
          value: this.value,
        });
      }
      this.blocks = 0;
      this.peak = 0;
      this.sum = 0;
    }

    // silence out; the node is kept alive by its connection to the silent sink
    const out = outputs[0];
    if (out) for (let c = 0; c < out.length; c++) out[c].fill(0);
    return true;
  }
}

registerProcessor('meter', MeterProcessor);
