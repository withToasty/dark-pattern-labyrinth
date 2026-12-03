// AudioWorklet processors for RE:SAMPLE.
// - resample-fx: stutter (beat repeat) + bitcrusher (bit depth / sample-rate reduction)
// - resample-recorder: captures the master output while recording

class FxProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'bits', defaultValue: 16, minValue: 1, maxValue: 16, automationRate: 'k-rate' },
      { name: 'downsample', defaultValue: 1, minValue: 1, maxValue: 64, automationRate: 'k-rate' },
      { name: 'stutter', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'stutterLen', defaultValue: 0.1, minValue: 0.01, maxValue: 2, automationRate: 'k-rate' },
    ];
  }
  constructor() {
    super();
    this.buf = [new Float32Array(sampleRate * 2), new Float32Array(sampleRate * 2)];
    this.state = 0; // 0 pass, 1 capturing, 2 looping
    this.len = 0;
    this.pos = 0;
    this.mix = 0; // 0 = dry, 1 = stutter
    this.hold = [0, 0];
    this.holdCount = 0;
  }
  process(inputs, outputs, params) {
    const input = inputs[0];
    const output = outputs[0];
    const bits = params.bits[0];
    const ds = Math.max(1, Math.round(params.downsample[0]));
    const st = params.stutter[0] > 0.5;
    const n = output[0].length;
    if (st && this.state === 0) {
      this.state = 1;
      this.len = Math.max(64, Math.min(this.buf[0].length, Math.round(params.stutterLen[0] * sampleRate)));
      this.pos = 0;
    } else if (!st && this.state !== 0) {
      this.state = 0;
    }
    const step = bits < 16 ? Math.pow(2, bits - 1) : 0;
    const fade = 96;
    for (let i = 0; i < n; i++) {
      // crossfade target between dry and stutter to avoid clicks
      const target = this.state === 2 ? 1 : 0;
      this.mix += (target - this.mix) * 0.01;
      let doHold = false;
      if (ds > 1) {
        if (this.holdCount <= 0) {
          this.holdCount = ds;
          doHold = true;
        }
        this.holdCount--;
      }
      for (let c = 0; c < output.length; c++) {
        const inCh = input[c] || input[0];
        const x = inCh ? inCh[i] : 0;
        const b = this.buf[c] || this.buf[0];
        if (this.state === 1) b[this.pos] = x;
        let y = x;
        if (this.mix > 0.0005) {
          let s = b[this.pos];
          // fade the loop edges
          const p = this.pos;
          if (p < fade) s *= p / fade;
          else if (p > this.len - fade) s *= (this.len - p) / fade;
          y = x * (1 - this.mix) + s * this.mix;
        }
        if (step) y = Math.round(y * step) / step;
        if (ds > 1) {
          if (doHold) this.hold[c] = y;
          y = this.hold[c];
        }
        output[c][i] = y;
      }
      if (this.state === 1) {
        this.pos++;
        if (this.pos >= this.len) {
          this.state = 2;
          this.pos = 0;
        }
      } else if (this.state === 2) {
        this.pos = (this.pos + 1) % this.len;
      }
    }
    return true;
  }
}
registerProcessor('resample-fx', FxProcessor);

class RecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.rec = false;
    this.chunkL = [];
    this.chunkR = [];
    this.count = 0;
    this.port.onmessage = (e) => {
      if (e.data === 'start') {
        this.rec = true;
      } else if (e.data === 'stop') {
        this.flush();
        this.rec = false;
        this.port.postMessage({ done: true });
      }
    };
  }
  flush() {
    if (!this.chunkL.length) return;
    this.port.postMessage({ l: this.chunkL, r: this.chunkR });
    this.chunkL = [];
    this.chunkR = [];
    this.count = 0;
  }
  process(inputs) {
    if (this.rec) {
      const inp = inputs[0];
      if (inp && inp.length) {
        this.chunkL.push(inp[0].slice());
        this.chunkR.push((inp[1] || inp[0]).slice());
      } else {
        this.chunkL.push(new Float32Array(128));
        this.chunkR.push(new Float32Array(128));
      }
      if (++this.count >= 64) this.flush();
    }
    return true;
  }
}
registerProcessor('resample-recorder', RecorderProcessor);
