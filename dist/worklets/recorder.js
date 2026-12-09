// ORIFICE — float32 capture. Used by LEECH to swallow four seconds of the world.
const MAX_SAMPLES = 48000 * 8;

class RecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.active = false;
    this.chunks = [];
    this.total = 0;
    this.port.onmessage = (e) => {
      if (e.data === 'start') {
        this.chunks = [];
        this.total = 0;
        this.active = true;
      } else if (e.data === 'stop') {
        this.active = false;
        const n = this.total;
        const out = new Float32Array(n);
        let at = 0;
        for (const c of this.chunks) {
          out.set(c, at);
          at += c.length;
        }
        this.chunks = [];
        this.port.postMessage({ type: 'done', data: out }, [out.buffer]);
      }
    };
  }

  process(inputs, outputs) {
    if (this.active) {
      const ch = inputs[0] && inputs[0][0];
      const block = new Float32Array(ch ? ch : 128);
      if (this.total + block.length <= MAX_SAMPLES) {
        this.chunks.push(block);
        this.total += block.length;
      } else {
        this.active = false;
      }
    }
    const out = outputs[0];
    if (out) for (let c = 0; c < out.length; c++) out[c].fill(0);
    return true;
  }
}

registerProcessor('recorder', RecorderProcessor);
