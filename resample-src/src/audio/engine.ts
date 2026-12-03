// Real-time audio engine: voices, master effects chain, transport/sequencer, recorder.
import { Channels, encodeWav, extract, nearestZeroCrossing, rms, timeStretch, toMono } from './dsp';
import * as synth from './synth';
import { Fx, FLAT_FX, Groove, lpfHz } from '../music/presets';
import { BASS, CHORD, Pattern, emptyPattern } from '../music/patterns';
import { PAD_INFO, PadSettings, defaultPad } from '../music/pads';

interface Voice {
  pad: number;
  src: AudioBufferSourceNode;
  gain: GainNode;
  loop: boolean;
  ended: boolean;
}

interface Rendered {
  key: string;
  buf: AudioBuffer;
  norm: number;
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];

export class Engine {
  readonly ctx: AudioContext;
  readonly sr: number;
  readonly analyser: AnalyserNode;
  readonly hasWorklet: boolean;

  // master chain
  private input: GainNode;
  private groups: GainNode[] = [];
  private wow: DelayNode;
  private wowDepth: GainNode;
  private fxNode: AudioWorkletNode | null = null;
  private shaper: WaveShaperNode;
  private driveComp: GainNode;
  private hp: BiquadFilterNode;
  private lofiLp: BiquadFilterNode;
  private lpf: BiquadFilterNode;
  private shelf: BiquadFilterNode;
  private dry: GainNode;
  private revSend: GainNode;
  private dlySend: GainNode;
  private dly: DelayNode;
  private dlyFb: GainNode;
  private vinylGain: GainNode;
  private recorder: AudioWorkletNode | null = null;
  private masterGain: GainNode;

  // content
  song: Channels | null = null;
  songMono: Float32Array | null = null;
  bpm = 90;
  keyRoot = 0;
  keyMinor = true;
  sliceRoots: (number | null)[] = new Array(8).fill(null);
  pads: PadSettings[] = PAD_INFO.map((_, i) => defaultPad(i));
  private padSrc: (Channels | null)[] = new Array(16).fill(null);
  private custom: (Channels | null)[] = new Array(16).fill(null);
  private rendered: (Rendered | null)[] = new Array(16).fill(null);
  private noteCache = new Map<string, AudioBuffer>();
  private renderTimer = 0;
  fx: Fx = { ...FLAT_FX };
  groove: Groove = { style: 'boombap', swing: 0, density: 0.5, seed: 1, halfTime: false };
  pattern: Pattern = emptyPattern();
  beatOn = false;
  assist = true;
  quantize = 1; // in 16ths
  private lastDrive = -1;

  // voices
  private voices: Voice[] = [];
  private loopVoices: (Voice | null)[] = new Array(16).fill(null);
  private lastLoopPad = -1;

  // transport
  running = false;
  private anchorTime = 0;
  private anchorTick = 0;
  private nextTick = 0;
  private timer = 0;

  onHit: (pad: number, time: number) => void = () => {};
  onTick: (tick: number, time: number) => void = () => {};
  onLoopChange: () => void = () => {};

  private constructor(ctx: AudioContext, hasWorklet: boolean) {
    this.ctx = ctx;
    this.sr = ctx.sampleRate;
    this.hasWorklet = hasWorklet;
    const c = ctx;
    this.input = c.createGain();
    for (let g = 0; g < 5; g++) {
      const n = c.createGain();
      n.gain.value = [0.8, 0.9, 0.7, 0.5, 0.6][g];
      n.connect(this.input);
      this.groups.push(n);
    }
    // tape wow (lo-fi): modulated short delay
    this.wow = c.createDelay(0.05);
    this.wow.delayTime.value = 0.004;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.55;
    this.wowDepth = c.createGain();
    this.wowDepth.gain.value = 0;
    lfo.connect(this.wowDepth).connect(this.wow.delayTime);
    lfo.start();
    this.input.connect(this.wow);
    let node: AudioNode = this.wow;
    if (hasWorklet) {
      this.fxNode = new AudioWorkletNode(c, 'resample-fx', { outputChannelCount: [2] });
      node.connect(this.fxNode);
      node = this.fxNode;
    }
    this.shaper = c.createWaveShaper();
    this.shaper.oversample = '2x';
    this.driveComp = c.createGain();
    this.hp = c.createBiquadFilter();
    this.hp.type = 'highpass';
    this.hp.frequency.value = 20;
    this.lofiLp = c.createBiquadFilter();
    this.lofiLp.type = 'lowpass';
    this.lofiLp.frequency.value = 20000;
    this.lpf = c.createBiquadFilter();
    this.lpf.type = 'lowpass';
    this.lpf.frequency.value = 20000;
    this.lpf.Q.value = 0.9;
    this.shelf = c.createBiquadFilter();
    this.shelf.type = 'lowshelf';
    this.shelf.frequency.value = 110;
    node.connect(this.shaper).connect(this.driveComp).connect(this.hp);
    this.hp.connect(this.lofiLp).connect(this.lpf).connect(this.shelf);

    // vinyl surface noise joins before the lo-fi filters
    const vn = synth.vinylNoise(this.sr);
    const vb = this.toBuffer(vn);
    const vs = c.createBufferSource();
    vs.buffer = vb;
    vs.loop = true;
    this.vinylGain = c.createGain();
    this.vinylGain.gain.value = 0;
    vs.connect(this.vinylGain).connect(this.hp);
    vs.start();

    const bus = c.createGain();
    this.dry = c.createGain();
    this.shelf.connect(this.dry).connect(bus);
    // reverb
    const conv = c.createConvolver();
    conv.buffer = this.toBuffer(synth.reverbIR(this.sr));
    this.revSend = c.createGain();
    this.revSend.gain.value = 0;
    this.shelf.connect(this.revSend).connect(conv).connect(bus);
    // tempo-synced delay with darkening feedback
    this.dly = c.createDelay(2);
    this.dlyFb = c.createGain();
    const dlyLp = c.createBiquadFilter();
    dlyLp.type = 'lowpass';
    dlyLp.frequency.value = 3200;
    this.dlySend = c.createGain();
    this.dlySend.gain.value = 0;
    this.shelf.connect(this.dlySend).connect(this.dly);
    this.dly.connect(dlyLp).connect(this.dlyFb).connect(this.dly);
    dlyLp.connect(bus);

    // safety: glue compressor -> limiter -> soft clipper
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    comp.knee.value = 10;
    comp.attack.value = 0.005;
    comp.release.value = 0.2;
    const makeup = c.createGain();
    makeup.gain.value = 1.5;
    const lim = c.createDynamicsCompressor();
    lim.threshold.value = -2;
    lim.knee.value = 0;
    lim.ratio.value = 20;
    lim.attack.value = 0.001;
    lim.release.value = 0.08;
    const clip = c.createWaveShaper();
    const curve = new Float32Array(2049);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / 1024 - 1) * 1.5;
      curve[i] = Math.tanh(x) * 0.97;
    }
    clip.curve = curve;
    const pre = c.createGain();
    pre.gain.value = 1 / 1.5;
    this.masterGain = c.createGain();
    this.masterGain.gain.value = 0.9;
    this.analyser = c.createAnalyser();
    this.analyser.fftSize = 1024;
    bus.connect(comp).connect(makeup).connect(lim).connect(pre).connect(clip).connect(this.masterGain);
    this.masterGain.connect(this.analyser).connect(c.destination);
    if (hasWorklet) {
      this.recorder = new AudioWorkletNode(c, 'resample-recorder', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCount: 2,
        channelCountMode: 'explicit',
      });
      const silent = c.createGain();
      silent.gain.value = 0;
      this.masterGain.connect(this.recorder).connect(silent).connect(c.destination);
    }

    // built-in instruments
    this.padSrc[8] = synth.kick(this.sr);
    this.padSrc[9] = synth.snare(this.sr);
    this.padSrc[10] = synth.hat(this.sr);
    this.padSrc[11] = synth.clap(this.sr);
    this.padSrc[14] = synth.sweep(this.sr);
    this.refreshVoicePad();
    for (const i of [8, 9, 10, 11, 14, 15]) this.pads[i] = { ...defaultPad(i, this.padSrc[i]![0].length / this.sr) };
    this.setFx(this.fx, this.groove);
  }

  static async create(): Promise<Engine> {
    const AC: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new AC({ latencyHint: 'interactive' });
    // iOS: let audio play even with the ring/silent switch on (Safari 17+).
    const nav = navigator as any;
    if (nav.audioSession) {
      try {
        nav.audioSession.type = 'playback';
      } catch {
        /* ignore */
      }
    }
    let ok = false;
    if (ctx.audioWorklet) {
      try {
        await ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}worklets.js`);
        ok = true;
      } catch (e) {
        console.warn('AudioWorklet unavailable', e);
      }
    }
    if (ctx.state !== 'running') await ctx.resume().catch(() => {});
    return new Engine(ctx, ok);
  }

  toBuffer(ch: Channels): AudioBuffer {
    const b = this.ctx.createBuffer(ch.length, ch[0].length, this.sr);
    ch.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i));
    return b;
  }

  // ---------- content ----------

  setSong(ch: Channels, bpm: number, keyRoot: number, keyMinor: boolean) {
    this.song = ch;
    this.songMono = toMono(ch);
    this.bpm = bpm;
    this.keyRoot = keyRoot;
    this.keyMinor = keyMinor;
    for (let i = 0; i < 8; i++) this.padSrc[i] = this.custom[i] || ch;
    this.noteCache.clear();
    this.refreshVoicePad();
    this.rendered.fill(null);
    this.stopAll();
  }

  setKey(root: number, minor: boolean) {
    this.keyRoot = root;
    this.keyMinor = minor;
    this.noteCache.clear();
    this.refreshVoicePad();
  }

  setSliceRoots(r: (number | null)[]) {
    this.sliceRoots = r;
  }

  private refreshVoicePad() {
    if (this.custom[15]) {
      this.padSrc[15] = this.custom[15];
    } else {
      const midi = 60 + ((this.keyRoot + 12) % 12);
      this.padSrc[15] = synth.voice(this.sr, midi > 66 ? midi - 12 : midi);
    }
    this.rendered[15] = null;
  }

  setCustom(i: number, ch: Channels | null) {
    this.custom[i] = ch;
    if (i === 15) this.refreshVoicePad();
    else if (i < 8) this.padSrc[i] = ch || this.song;
    else if (ch) this.padSrc[i] = ch;
    this.rendered[i] = null;
  }

  getCustom(i: number) {
    return this.custom[i];
  }

  padSource(i: number): Channels | null {
    if (i === BASS || i === CHORD) return null;
    return this.padSrc[i];
  }

  padDuration(i: number): number {
    const s = this.padSource(i);
    return s ? s[0].length / this.sr : 0;
  }

  setPads(p: PadSettings[]) {
    const changedLoops: number[] = [];
    p.forEach((s, i) => {
      const old = this.pads[i];
      if (this.loopVoices[i] && (old.start !== s.start || old.end !== s.end || old.reverse !== s.reverse || old.semis !== s.semis))
        changedLoops.push(i);
      if (this.loopVoices[i] && !s.loop) this.stopPad(i);
    });
    this.pads = p.map((s) => ({ ...s }));
    this.scheduleRender(changedLoops);
  }

  // ---------- rendering (slice extraction + time stretch) ----------

  private harmonic(i: number): number {
    const tape = this.fx.keepPitch ? 1 : this.fx.speed;
    return Math.pow(2, (this.fx.pitch + this.pads[i].semis) / 12) * tape;
  }

  private rate(i: number): number {
    const kind = PAD_INFO[i].kind;
    if (kind === 'drum') return Math.pow(2, this.pads[i].semis / 12);
    return this.harmonic(i);
  }

  private renderKey(i: number): string {
    const p = this.pads[i];
    const rev = PAD_INFO[i].kind === 'slice' ? p.reverse !== this.fx.reverse : p.reverse;
    const stretch = PAD_INFO[i].kind === 'slice' ? this.harmonic(i) / this.fx.speed : 1;
    const src = this.padSrc[i];
    return `${p.start.toFixed(4)}|${p.end.toFixed(4)}|${rev}|${stretch.toFixed(3)}|${p.loop}|${src ? src[0].length : 0}|${this.custom[i] ? 'c' : ''}`;
  }

  private render(i: number): Rendered | null {
    const src = this.padSrc[i];
    if (!src || i === BASS || i === CHORD) return null;
    const key = this.renderKey(i);
    const cur = this.rendered[i];
    if (cur && cur.key === key) return cur;
    const p = this.pads[i];
    const kind = PAD_INFO[i].kind;
    const rev = kind === 'slice' ? p.reverse !== this.fx.reverse : p.reverse;
    const mono = src === this.song && this.songMono ? this.songMono : src[0];
    let a = p.start * this.sr;
    let b = p.end * this.sr;
    if (kind === 'slice') {
      const rad = Math.floor(this.sr * 0.004);
      a = nearestZeroCrossing(mono, a, rad);
      if (!p.loop) b = nearestZeroCrossing(mono, b, rad);
    }
    const fadeIn = p.loop ? 64 : 32;
    const fadeOut = Math.floor(this.sr * (p.loop ? 0.003 : 0.008));
    let ch = extract(src, a, b, fadeIn, fadeOut, rev);
    if (kind === 'slice') {
      const stretch = this.harmonic(i) / this.fx.speed;
      if (Math.abs(stretch - 1) > 0.005) ch = timeStretch(ch, stretch, this.sr);
    }
    // auto level: bring every sample to a similar loudness
    let norm = 1;
    if (kind === 'slice' || this.custom[i]) {
      const r = rms(toMono(ch));
      norm = r > 1e-4 ? Math.max(0.3, Math.min(3, 0.14 / r)) : 1;
    }
    const out = { key, buf: this.toBuffer(ch), norm };
    this.rendered[i] = out;
    return out;
  }

  private scheduleRender(restartLoops: number[] = []) {
    clearTimeout(this.renderTimer);
    const pending = new Set(restartLoops);
    this.renderTimer = window.setTimeout(() => {
      let i = 0;
      const step = () => {
        // render one pad per task to keep the UI responsive
        while (i < 16 && (!this.padSrc[i] || i === BASS || i === CHORD || this.rendered[i]?.key === this.renderKey(i))) i++;
        if (i >= 16) {
          for (const p of pending) if (this.loopVoices[p]) this.relaunchLoop(p);
          // loops whose stretch changed (speed / pitch) also re-sync
          return;
        }
        const wasLoop = !!this.loopVoices[i];
        this.render(i);
        if (wasLoop) pending.add(i);
        i++;
        window.setTimeout(step, 0);
      };
      step();
    }, 80);
  }

  private noteBuffer(i: number): AudioBuffer {
    const root = this.currentRoot();
    if (i === BASS) {
      const midi = 33 + ((root - 9 + 12) % 12);
      const k = `b${midi}`;
      if (!this.noteCache.has(k)) this.noteCache.set(k, this.toBuffer(synth.bass(this.sr, midi)));
      return this.noteCache.get(k)!;
    }
    const notes = this.chordNotes(root);
    const k = `c${notes.join(',')}`;
    if (!this.noteCache.has(k)) this.noteCache.set(k, this.toBuffer(synth.chord(this.sr, notes)));
    return this.noteCache.get(k)!;
  }

  /** Harmonic root: the bass note of the loop that is playing, else the song key. */
  currentRoot(): number {
    const lp = this.lastLoopPad;
    if (lp >= 0 && this.loopVoices[lp] && this.sliceRoots[lp] != null) return this.sliceRoots[lp]!;
    return this.keyRoot;
  }

  private chordNotes(root: number): number[] {
    const scale = (this.keyMinor ? MINOR : MAJOR).map((d) => (d + this.keyRoot) % 12);
    const deg = scale.indexOf(root);
    let pcs: number[];
    if (deg >= 0) pcs = [0, 2, 4, 6].map((o) => scale[(deg + o) % 7]);
    else pcs = [root, (root + (this.keyMinor ? 3 : 4)) % 12, (root + 7) % 12];
    return pcs.map((pc) => {
      let m = 48 + pc;
      if (m < 53) m += 12;
      return m;
    }).sort((a, b) => a - b);
  }

  // ---------- effects ----------

  setFx(fx: Fx, groove: Groove) {
    const prevStretchKey = `${this.fx.speed}|${this.fx.pitch}|${this.fx.keepPitch}|${this.fx.reverse}`;
    const tempoChanged = this.fx.speed !== fx.speed;
    if (this.running && tempoChanged) this.reanchor();
    this.fx = { ...fx };
    this.groove = { ...groove };
    const t = this.ctx.currentTime;
    const ramp = (p: AudioParam, v: number) => p.setTargetAtTime(v, t, 0.03);
    ramp(this.wowDepth.gain, fx.lofi * 0.0022);
    ramp(this.hp.frequency, 20 + fx.lofi * 230);
    ramp(this.lofiLp.frequency, 20000 * Math.pow(0.15, fx.lofi));
    ramp(this.lpf.frequency, lpfHz(fx.lpf));
    ramp(this.shelf.gain, fx.heavy * 10);
    ramp(this.dry.gain, 1 - fx.reverb * 0.35);
    ramp(this.revSend.gain, fx.reverb * 0.9);
    ramp(this.dlySend.gain, fx.delay * 0.6);
    ramp(this.dlyFb.gain, 0.3 + fx.delay * 0.3);
    ramp(this.dly.delayTime, Math.min(1.9, this.beatDur() * 0.75));
    ramp(this.vinylGain.gain, this.running ? fx.vinyl * 0.3 : 0);
    if (Math.abs(fx.drive - this.lastDrive) > 0.005) {
      this.lastDrive = fx.drive;
      const k = 1 + fx.drive * 14;
      const curve = new Float32Array(1025);
      for (let i = 0; i < curve.length; i++) {
        const x = i / 512 - 1;
        curve[i] = fx.drive < 0.01 ? x : Math.tanh(k * x) / Math.tanh(k);
      }
      this.shaper.curve = curve;
      ramp(this.driveComp.gain, 1 / (1 + fx.drive * 1.2));
    }
    if (this.fxNode) {
      const bits = Math.min(16 - fx.crush * 11, 16 - fx.lofi * 4);
      const ds = Math.max(1 + Math.round(fx.crush * fx.crush * 10), 1 + Math.round(fx.lofi * 2));
      this.fxNode.parameters.get('bits')!.setValueAtTime(bits, t);
      this.fxNode.parameters.get('downsample')!.setValueAtTime(ds, t);
      this.fxNode.parameters.get('stutterLen')!.setValueAtTime(this.tickDur() * fx.stutterRate, t);
    }
    const newKey = `${fx.speed}|${fx.pitch}|${fx.keepPitch}|${fx.reverse}`;
    if (newKey !== prevStretchKey) {
      this.scheduleRender();
      // tape-style voices follow immediately; stretched buffers arrive shortly
    }
  }

  stutter(on: boolean) {
    if (!this.fxNode) return;
    const t = this.ctx.currentTime;
    let at = t;
    if (on && this.running && this.assist) {
      // start the repeat on the grid so it locks to the beat
      const s = this.tickAt(t);
      const q = this.fx.stutterRate;
      const g = Math.ceil(s / q) * q;
      at = this.tickTime(g);
      if (at - t > 0.12) at = t;
    }
    this.fxNode.parameters.get('stutter')!.setValueAtTime(on ? 1 : 0, at);
  }

  setGroupGain(g: number, v: number) {
    this.groups[g].gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  setMaster(v: number) {
    this.masterGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  // ---------- transport ----------

  tempo() {
    return this.bpm * this.fx.speed;
  }
  beatDur() {
    return 60 / this.tempo();
  }
  tickDur() {
    return this.beatDur() / 4;
  }
  private tickTime(tick: number) {
    return this.anchorTime + (tick - this.anchorTick) * this.tickDur();
  }
  private tickAt(time: number) {
    return (time - this.anchorTime) / this.tickDur() + this.anchorTick;
  }
  private reanchor() {
    // keep the grid continuous when the tempo changes
    this.anchorTime = this.tickTime(this.nextTick);
    this.anchorTick = this.nextTick;
  }

  start(at = this.ctx.currentTime + 0.01) {
    this.anchorTime = at;
    this.anchorTick = 0;
    this.nextTick = 0;
    if (!this.running) {
      this.running = true;
      this.vinylGain.gain.setTargetAtTime(this.fx.vinyl * 0.3, at, 0.1);
      this.timer = window.setInterval(() => this.schedule(), 25);
    }
    this.schedule();
  }

  stop() {
    this.running = false;
    clearInterval(this.timer);
    this.vinylGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    this.stutter(false);
    this.stopAll();
  }

  /** Nothing audible: the next hit may re-define the grid. */
  private idle(): boolean {
    const now = this.ctx.currentTime;
    if (this.beatOn) return false;
    if (this.loopVoices.some((v) => v)) return false;
    return !this.voices.some((v) => !v.ended && v.src.buffer && (v as any).endAt > now - 0.05);
  }

  setBeat(on: boolean) {
    const idle = this.idle();
    this.beatOn = on;
    if (on && (!this.running || idle)) this.start();
  }

  private schedule() {
    if (!this.running) return;
    const horizon = this.ctx.currentTime + 0.12;
    while (this.tickTime(this.nextTick) < horizon) {
      const tick = this.nextTick;
      const base = this.tickTime(tick);
      this.nextTick++;
      const ht = this.groove.halfTime;
      if (ht && tick % 2) continue;
      const step = (ht ? tick / 2 : tick) % 16;
      const stepDur = this.tickDur() * (ht ? 2 : 1);
      const swing = step % 2 ? this.groove.swing * 0.3 * stepDur : 0;
      const time = Math.max(this.ctx.currentTime, base + swing);
      this.onTick(tick, base);
      if (!this.beatOn) continue;
      for (let pad = 0; pad < 16; pad++) {
        const v = this.pattern.grid[pad][step];
        if (v > 0) {
          const semis = pad === BASS ? this.pattern.bassNote[step] : 0;
          this.play(pad, time, 0, v, semis, true);
        }
      }
    }
  }

  // ---------- playing ----------

  isLooping(i: number) {
    return !!this.loopVoices[i];
  }

  /** User pad hit: applies rhythm assist (quantize) and loop sync. */
  trigger(i: number, vel = 1): void {
    if (this.ctx.state !== 'running') this.ctx.resume();
    const now = this.ctx.currentTime;
    const p = this.pads[i];
    const isLoop = p.loop && PAD_INFO[i].kind === 'slice';
    if (isLoop && this.loopVoices[i]) {
      this.stopPad(i);
      return;
    }
    if (!this.running || this.idle()) {
      // first sound defines the grid: zero latency, perfectly "on beat"
      this.start(now);
      this.play(i, now, 0, vel, 0, false);
      return;
    }
    let T = now;
    let offset = 0;
    if (this.assist) {
      const s = this.tickAt(now);
      const q = isLoop ? 4 : this.quantize;
      const g = Math.floor(s / q) * q;
      const late = (s - g) * this.tickDur();
      const tol = isLoop ? Math.min(0.06, this.tickDur()) : Math.min(0.05, 0.4 * q * this.tickDur());
      T = late <= tol ? now : this.tickTime(g + q);
    }
    if (isLoop) {
      // join the loop in phase with the bar grid so everything stays aligned
      const r = this.rendered[i] || this.render(i);
      if (r) {
        const rate = this.rate(i);
        const loopWall = r.buf.duration / rate;
        const elapsed = (this.tickAt(T) - Math.floor(this.tickAt(T) / 16) * 16) * this.tickDur();
        offset = this.assist ? ((elapsed % loopWall) + loopWall) % loopWall * rate : 0;
      }
    }
    this.play(i, T, offset, vel, 0, false);
  }

  private relaunchLoop(i: number) {
    const old = this.loopVoices[i];
    if (!old || !this.running) return;
    const now = this.ctx.currentTime + 0.02;
    const r = this.render(i);
    if (!r) return;
    const rate = this.rate(i);
    const loopWall = r.buf.duration / rate;
    const s = this.tickAt(now);
    const elapsed = (s - Math.floor(s / 16) * 16) * this.tickDur();
    const offset = ((elapsed % loopWall) + loopWall) % loopWall * rate;
    this.fadeVoice(old, now, 0.03);
    this.loopVoices[i] = null;
    this.play(i, now, offset, 1, 0, false);
  }

  private play(i: number, T: number, offset: number, vel: number, semis: number, fromSeq: boolean) {
    const p = this.pads[i];
    const info = PAD_INFO[i];
    let buf: AudioBuffer;
    let norm = 1;
    if (i === BASS || i === CHORD) {
      buf = this.noteBuffer(i);
    } else {
      const r = this.rendered[i] || this.render(i);
      if (!r) return;
      buf = r.buf;
      norm = r.norm;
    }
    let rate = this.rate(i) * Math.pow(2, semis / 12);
    if (info.kind === 'slice' && this.rendered[i] && this.rendered[i]!.key !== this.renderKey(i)) {
      // stretched buffer still rendering: fall back to tape-style rate for now
      rate = this.fx.speed;
    }
    const isLoop = p.loop && info.kind === 'slice' && !fromSeq;
    // choke the previous one-shot of the same pad
    for (const v of this.voices) if (v.pad === i && !v.loop && !v.ended) this.fadeVoice(v, T, 0.012);
    if (this.voices.length > 28) this.fadeVoice(this.voices[0], T, 0.02);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    if (isLoop) src.loop = true;
    const g = this.ctx.createGain();
    const level = Math.min(2.5, p.gain * norm * vel);
    g.gain.setValueAtTime(0, T);
    g.gain.linearRampToValueAtTime(level, T + 0.002);
    src.connect(g).connect(this.groups[info.group]);
    const off = Math.max(0, Math.min(buf.duration - 0.001, offset));
    src.start(T, off);
    const voice: Voice = { pad: i, src, gain: g, loop: isLoop, ended: false };
    (voice as any).endAt = isLoop ? Infinity : T + (buf.duration - off) / rate;
    src.onended = () => {
      voice.ended = true;
      this.voices = this.voices.filter((v) => v !== voice);
      if (this.loopVoices[i] === voice) {
        this.loopVoices[i] = null;
        this.onLoopChange();
      }
    };
    this.voices.push(voice);
    if (isLoop) {
      this.loopVoices[i] = voice;
      this.lastLoopPad = i;
      this.onLoopChange();
    }
    this.onHit(i, T);
  }

  private fadeVoice(v: Voice, at: number, dur: number) {
    if (v.ended) return;
    const t = Math.max(at, this.ctx.currentTime);
    try {
      v.gain.gain.cancelScheduledValues(t);
      v.gain.gain.setTargetAtTime(0, t, dur / 3);
      v.src.stop(t + dur * 2);
    } catch {
      /* already stopped */
    }
    v.ended = true;
  }

  stopPad(i: number) {
    const v = this.loopVoices[i];
    if (v) {
      this.fadeVoice(v, this.ctx.currentTime, 0.03);
      this.loopVoices[i] = null;
      this.onLoopChange();
    }
  }

  stopAll() {
    for (const v of this.voices) this.fadeVoice(v, this.ctx.currentTime, 0.03);
    this.loopVoices.fill(null);
    this.onLoopChange();
  }

  /** Preview a pad without assist (used in the editor). */
  audition(i: number) {
    this.play(i, this.ctx.currentTime, 0, 1, 0, true);
  }

  // ---------- recording ----------

  private recChunks: { l: Float32Array[]; r: Float32Array[] } = { l: [], r: [] };

  get canRecord() {
    return !!this.recorder;
  }

  startRecording() {
    if (!this.recorder) return;
    this.recChunks = { l: [], r: [] };
    this.recorder.port.onmessage = (e) => {
      if (e.data.l) {
        this.recChunks.l.push(...e.data.l);
        this.recChunks.r.push(...e.data.r);
      }
    };
    this.recorder.port.postMessage('start');
  }

  stopRecording(): Promise<{ wav: Blob; seconds: number } | null> {
    const rec = this.recorder;
    if (!rec) return Promise.resolve(null);
    return new Promise((resolve) => {
      rec.port.onmessage = (e) => {
        if (e.data.l) {
          this.recChunks.l.push(...e.data.l);
          this.recChunks.r.push(...e.data.r);
        }
        if (e.data.done) {
          const ch = [concat(this.recChunks.l), concat(this.recChunks.r)];
          // add a short tail fade so the take never ends with a click
          const fade = Math.min(ch[0].length, Math.floor(this.sr * 0.02));
          for (const c of ch) for (let i = 0; i < fade; i++) c[c.length - 1 - i] *= i / fade;
          const seconds = ch[0].length / this.sr;
          resolve(seconds > 0.05 ? { wav: new Blob([encodeWav(ch, this.sr)], { type: 'audio/wav' }), seconds } : null);
        }
      };
      rec.port.postMessage('stop');
    });
  }

  /** Record from the microphone into a pad (max `max` seconds). Returns a stop function. */
  async recordMic(max = 4): Promise<() => Promise<Channels | null>> {
    if (!this.hasWorklet) throw new Error('worklet');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } });
    const src = this.ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(this.ctx, 'resample-recorder', { outputChannelCount: [1] });
    const silent = this.ctx.createGain();
    silent.gain.value = 0;
    src.connect(node).connect(silent).connect(this.ctx.destination);
    const chunks: Float32Array[] = [];
    node.port.postMessage('start');
    let resolveDone: (v: Channels | null) => void = () => {};
    const done = new Promise<Channels | null>((r) => (resolveDone = r));
    node.port.onmessage = (e) => {
      if (e.data.l) chunks.push(...e.data.l);
      if (e.data.done) {
        stream.getTracks().forEach((t) => t.stop());
        src.disconnect();
        node.disconnect();
        let x = concat(chunks);
        // trim leading silence
        let a = 0;
        while (a < x.length && Math.abs(x[a]) < 0.02) a++;
        x = x.slice(Math.max(0, a - 200), Math.max(a, x.length));
        resolveDone(x.length > this.sr * 0.05 ? [x, x.slice()] : null);
      }
    };
    const timer = window.setTimeout(() => node.port.postMessage('stop'), max * 1000);
    return () => {
      clearTimeout(timer);
      node.port.postMessage('stop');
      return done;
    };
  }
}

function concat(parts: Float32Array[]): Float32Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const o = new Float32Array(n);
  let k = 0;
  for (const p of parts) {
    o.set(p, k);
    k += p.length;
  }
  return o;
}
