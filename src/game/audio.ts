// Adaptive music and sound effects, fully synthesized with the Web Audio API.
// No samples, no licenses to track: every sound is generated in code.
// A 60 s loop is exactly 32 bars at 128 BPM; every echo brings one more instrument layer.
import { profile } from './save';

const BPM = 128;
const BEAT = 60 / BPM;
const STEP = BEAT / 4; // 16th note

// A minor-ish progression (Am – F – C – G), in semitones from A2
const CHORDS = [
  [0, 3, 7],
  [-4, 0, 3],
  [3, 7, 10],
  [-2, 2, 5],
];
const freq = (semi: number, base = 110) => base * Math.pow(2, semi / 12);

export class Audio {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private filter!: BiquadFilterNode;
  private noiseBuf!: AudioBuffer;
  private distortion!: WaveShaperNode;
  private alarmBus!: GainNode;
  layers = 1; // 1..5
  alarm = false;
  playing = false;
  private nextStep = 0;
  private stepIdx = 0;
  private timer = 0;
  private lastSfx = new Map<string, number>();

  init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 18000;
    this.musicBus = ctx.createGain();
    this.musicBus.connect(this.filter).connect(this.master);
    this.sfxBus = ctx.createGain();
    this.sfxBus.connect(this.master);
    this.alarmBus = ctx.createGain();
    this.alarmBus.gain.value = 0;
    this.distortion = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i / 128) - 1;
      curve[i] = Math.tanh(x * 4);
    }
    this.distortion.curve = curve;
    this.alarmBus.connect(this.distortion).connect(this.musicBus);
    const len = ctx.sampleRate * 1;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    let seed = 1234567;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      d[i] = (seed / 0x7fffffff) * 2 - 1;
    }
    this.applyVolumes();
  }

  applyVolumes(): void {
    if (!this.ctx) return;
    this.musicBus.gain.value = (profile.settings.music / 100) * 0.55;
    this.sfxBus.gain.value = (profile.settings.sfx / 100) * 0.8;
  }

  // --- music ---------------------------------------------------------------
  startMusic(layers: number): void {
    if (!this.ctx) return;
    this.layers = layers;
    this.playing = true;
    this.stepIdx = 0;
    this.nextStep = this.ctx.currentTime + 0.05;
    this.alarm = false;
    this.alarmBus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    this.setFracture(false);
    if (!this.timer) this.timer = window.setInterval(() => this.schedule(), 25);
  }
  stopMusic(): void {
    this.playing = false;
  }
  setAlarm(on: boolean): void {
    if (!this.ctx || on === this.alarm) return;
    this.alarm = on;
    this.alarmBus.gain.setTargetAtTime(on ? 0.35 : 0, this.ctx.currentTime, 0.1);
  }
  setFracture(on: boolean): void {
    if (!this.ctx) return;
    this.filter.frequency.setTargetAtTime(on ? 700 : 18000, this.ctx.currentTime, 0.08);
  }
  suspend(): void {
    void this.ctx?.suspend();
  }
  resume(): void {
    void this.ctx?.resume();
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || !this.playing) return;
    while (this.nextStep < ctx.currentTime + 0.12) {
      this.playStep(this.stepIdx, this.nextStep);
      this.nextStep += STEP;
      this.stepIdx++;
    }
  }

  private playStep(i: number, t: number): void {
    const bar = Math.floor(i / 16);
    const s = i % 16;
    const chord = CHORDS[Math.floor(bar / 2) % 4];
    const L = this.layers;
    const riser = bar >= 28 && bar < 32;
    // layer 1: drums and bass
    if (s % 4 === 0) this.kick(t);
    if (s === 4 || s === 12) this.snare(t);
    if (s % 2 === 1) this.hat(t, s % 4 === 3 ? 0.05 : 0.025);
    if (s % 2 === 0) this.bass(t, freq(chord[0] - 12 + (s === 6 || s === 14 ? 12 : 0)), STEP * 1.6);
    // layer 2: arpeggiated synth
    if (L >= 2) {
      const n = chord[[0, 1, 2, 1][s % 4]] + (s >= 8 ? 12 : 0);
      this.pluck(t, freq(n, 440), 0.06);
    }
    // layer 3: counter-melody
    if (L >= 3 && (s === 0 || s === 6 || s === 10)) {
      const mel = [7, 5, 3, 0, 3, 5, 7, 10][(bar + s) % 8];
      this.lead(t, freq(chord[0] + mel, 220), STEP * 3, 0.05, 'triangle');
    }
    // layer 4: lead synth and choir pad
    if (L >= 4) {
      if (s === 0) this.pad(t, chord.map((c) => freq(c, 220)), BEAT * 4);
      if (s === 2 || s === 8 || s === 11) this.lead(t, freq(chord[(s >> 2) % 3] + 12, 440), STEP * 2, 0.045, 'sawtooth');
    }
    if (L >= 5 && s % 4 === 2) this.pluck(t, freq(chord[2] + 24, 440), 0.03);
    // alarm: distorted bass and siren motif at the start of each bar
    if (this.alarm && s === 0) this.siren(t);
    // last 4 bars: riser
    if (riser && s === 0 && bar === 28) this.riserFx(t, BEAT * 16);
  }

  private env(g: GainNode, t: number, a: number, peak: number, dec: number): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }
  private osc(type: OscillatorType, f: number, t: number, dur: number, peak: number, dest: AudioNode, a = 0.005): OscillatorNode {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    const g = ctx.createGain();
    this.env(g, t, a, peak, dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + a + dur + 0.05);
    return o;
  }
  private noise(t: number, dur: number, peak: number, dest: AudioNode, hp = 0, lp = 20000): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f1 = ctx.createBiquadFilter();
    f1.type = 'highpass';
    f1.frequency.value = hp;
    const f2 = ctx.createBiquadFilter();
    f2.type = 'lowpass';
    f2.frequency.value = lp;
    const g = ctx.createGain();
    this.env(g, t, 0.002, peak, dur);
    src.connect(f1).connect(f2).connect(g).connect(dest);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }
  private kick(t: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = ctx.createGain();
    this.env(g, t, 0.002, 0.7, 0.22);
    o.connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + 0.3);
  }
  private snare(t: number): void {
    this.noise(t, 0.14, 0.25, this.musicBus, 1200, 9000);
    this.osc('triangle', 190, t, 0.08, 0.15, this.musicBus);
  }
  private hat(t: number, v: number): void {
    this.noise(t, 0.04, v, this.musicBus, 7000);
  }
  private bass(t: number, f: number, dur: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(180, t + dur);
    const g = ctx.createGain();
    this.env(g, t, 0.005, 0.28, dur);
    o.connect(lp).connect(g);
    g.connect(this.musicBus);
    g.connect(this.alarmBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  private pluck(t: number, f: number, v: number): void {
    this.osc('square', f, t, 0.12, v, this.musicBus);
  }
  private lead(t: number, f: number, dur: number, v: number, type: OscillatorType): void {
    this.osc(type, f, t, dur, v, this.musicBus, 0.02);
  }
  private pad(t: number, fs: number[], dur: number): void {
    for (const f of fs) {
      this.osc('sine', f, t, dur, 0.04, this.musicBus, 0.4);
      this.osc('triangle', f * 1.005, t, dur, 0.02, this.musicBus, 0.5);
    }
  }
  private siren(t: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(520, t);
    o.frequency.linearRampToValueAtTime(880, t + BEAT * 2);
    o.frequency.linearRampToValueAtTime(520, t + BEAT * 4);
    const g = ctx.createGain();
    this.env(g, t, 0.05, 0.05, BEAT * 3.8);
    o.connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + BEAT * 4);
  }
  private riserFx(t: number, dur: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 4;
    bp.frequency.setValueAtTime(300, t);
    bp.frequency.exponentialRampToValueAtTime(6000, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + dur);
    src.connect(bp).connect(g).connect(this.musicBus);
    src.start(t);
    src.stop(t + dur);
  }

  // --- sound effects ---------------------------------------------------------
  private gate(id: string, ms: number): boolean {
    const now = performance.now();
    const last = this.lastSfx.get(id) ?? 0;
    if (now - last < ms) return false;
    this.lastSfx.set(id, now);
    return true;
  }

  sfx(kind: string, vol = 1, pitch = 1): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.005;
    const out = this.sfxBus;
    switch (kind) {
      case 'shot':
        if (!this.gate('shot', 28)) return;
        this.noise(t, 0.07, 0.22 * vol, out, 900, 6000);
        this.osc('square', 140 * pitch, t, 0.05, 0.08 * vol, out);
        break;
      case 'shotSilent':
        if (!this.gate('shotS', 35)) return;
        this.noise(t, 0.04, 0.08 * vol, out, 2500, 8000);
        break;
      case 'shotgun':
        this.noise(t, 0.18, 0.35 * vol, out, 300, 5000);
        this.osc('square', 80, t, 0.12, 0.12 * vol, out);
        break;
      case 'arc':
        if (!this.gate('arc', 40)) return;
        this.osc('sawtooth', 900, t, 0.08, 0.06 * vol, out);
        this.noise(t, 0.08, 0.1 * vol, out, 3000);
        break;
      case 'enemyShot':
        if (!this.gate('eshot', 45)) return;
        this.noise(t, 0.06, 0.12 * vol, out, 600, 4000);
        break;
      case 'sniper':
        this.noise(t, 0.3, 0.4 * vol, out, 200, 3000);
        this.osc('sine', 60, t, 0.3, 0.3 * vol, out);
        break;
      case 'laser': {
        if (!this.gate('laser', 1000)) return;
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(300, t);
        o.frequency.linearRampToValueAtTime(1400, t + 1.2);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.05 * vol, t);
        g.gain.linearRampToValueAtTime(0.0001, t + 1.25);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 1.3);
        break;
      }
      case 'hit':
        if (!this.gate('hit', 30)) return;
        this.osc('triangle', 600, t, 0.04, 0.06 * vol, out);
        break;
      case 'kill':
        this.osc('square', 220, t, 0.08, 0.12 * vol, out);
        this.osc('square', 330, t + 0.05, 0.1, 0.1 * vol, out);
        break;
      case 'hurt':
        if (!this.gate('hurt', 80)) return;
        this.osc('sawtooth', 110, t, 0.12, 0.15 * vol, out);
        break;
      case 'explosion':
        this.noise(t, 0.9, 0.7 * vol, out, 30, 1800);
        this.osc('sine', 55, t, 0.6, 0.5 * vol, out);
        break;
      case 'pickup':
        this.osc('sine', 880, t, 0.08, 0.1 * vol, out);
        this.osc('sine', 1320, t + 0.06, 0.12, 0.08 * vol, out);
        break;
      case 'extract':
        // cash register and a suction whoosh
        this.osc('triangle', 1568, t, 0.1, 0.12 * vol, out);
        this.osc('triangle', 2093, t + 0.08, 0.3, 0.12 * vol, out);
        this.noise(t, 0.5, 0.12 * vol, out, 500, 3000);
        break;
      case 'echoStart': {
        // rising tone on the echo's own pitch (I: C, II: E, III: G)
        const base = [261.6, 329.6, 392, 523.3, 659.3][Math.min(4, Math.round(pitch))];
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.setValueAtTime(base * 0.75, t);
        o.frequency.exponentialRampToValueAtTime(base, t + 0.18);
        const g = ctx.createGain();
        this.env(g, t, 0.01, 0.12 * vol, 0.3);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.4);
        break;
      }
      case 'echoDeath': {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(700, t);
        o.frequency.exponentialRampToValueAtTime(60, t + 0.4);
        const g = ctx.createGain();
        this.env(g, t, 0.005, 0.12 * vol, 0.4);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.45);
        this.noise(t, 0.3, 0.1 * vol, out, 2000);
        break;
      }
      case 'selfsave': {
        // reverse cymbal and a choir hit
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 5000;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.25 * vol, t + 0.45);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
        src.connect(hp).connect(g).connect(out);
        src.start(t);
        src.stop(t + 0.55);
        for (const f of [440, 554, 659, 880]) this.osc('sawtooth', f, t + 0.45, 0.6, 0.04 * vol, out, 0.01);
        break;
      }
      case 'alarm':
        for (let i = 0; i < 2; i++) {
          const o = ctx.createOscillator();
          o.type = 'square';
          o.frequency.setValueAtTime(620, t + i * 0.7);
          o.frequency.linearRampToValueAtTime(960, t + i * 0.7 + 0.35);
          o.frequency.linearRampToValueAtTime(620, t + i * 0.7 + 0.7);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.08 * vol, t + i * 0.7);
          g.gain.linearRampToValueAtTime(0.0001, t + i * 0.7 + 0.7);
          o.connect(g).connect(out);
          o.start(t + i * 0.7);
          o.stop(t + i * 0.7 + 0.72);
        }
        break;
      case 'door':
        // metallic slam
        this.noise(t, 0.4, 0.35 * vol, out, 200, 2500);
        this.osc('square', 90, t, 0.25, 0.15 * vol, out);
        this.osc('square', 133, t, 0.2, 0.08 * vol, out);
        break;
      case 'tick':
        this.osc('square', 1800, t, 0.02, 0.06 * vol, out);
        break;
      case 'dodge':
        this.noise(t, 0.12, 0.08 * vol, out, 800, 4000);
        break;
      case 'ui':
        this.osc('sine', 660, t, 0.05, 0.06 * vol, out);
        break;
      case 'uiBack':
        this.osc('sine', 440, t, 0.05, 0.05 * vol, out);
        break;
      case 'glass':
        this.noise(t, 0.35, 0.2 * vol, out, 3000);
        for (let i = 0; i < 4; i++) this.osc('sine', 2000 + i * 700, t + i * 0.03, 0.15, 0.03 * vol, out);
        break;
      case 'hack':
        for (let i = 0; i < 4; i++) this.osc('square', 1200 + (i % 2) * 400, t + i * 0.05, 0.04, 0.05 * vol, out);
        break;
      case 'fracture': {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(200, t);
        o.frequency.exponentialRampToValueAtTime(60, t + 0.6);
        const g = ctx.createGain();
        this.env(g, t, 0.01, 0.25 * vol, 0.6);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.7);
        break;
      }
      case 'rewind': {
        // the tape spins backwards for 1.2 s
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(900, t);
        o.frequency.exponentialRampToValueAtTime(80, t + 1.2);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.08 * vol, t);
        g.gain.linearRampToValueAtTime(0.0001, t + 1.2);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 1.25);
        this.noise(t, 1.2, 0.12 * vol, out, 1500, 7000);
        break;
      }
      case 'charge':
        this.osc('square', 1000, t, 0.05, 0.05 * vol, out);
        break;
    }
  }
}

export const audio = new Audio();

/** Haptics: optional, three strengths. */
export function vibrate(pattern: number | number[]): void {
  const s = profile.settings.haptics;
  if (!s || !navigator.vibrate) return;
  // browsers reject vibration before the first user gesture
  if ((navigator as any).userActivation && !(navigator as any).userActivation.hasBeenActive) return;
  const k = [0, 0.6, 1, 1.5][s];
  const p = Array.isArray(pattern) ? pattern.map((x, i) => (i % 2 === 0 ? Math.round(x * k) : x)) : Math.round(pattern * k);
  try {
    navigator.vibrate(p);
  } catch {
    /* ignored */
  }
}
