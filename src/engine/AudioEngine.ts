import { BPM, SEC_PER_BEAT } from './constants';

/* ------------------------------------------------------------------ *
 * Minimal structural Web Audio interfaces.
 * The engine only depends on this surface, which lets the unit tests
 * drive a deterministic fake clock without a real audio device.
 * ------------------------------------------------------------------ */

export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, time: number): void;
  linearRampToValueAtTime(value: number, time: number): void;
  exponentialRampToValueAtTime(value: number, time: number): void;
  setTargetAtTime(value: number, time: number, constant: number): void;
  cancelScheduledValues(time: number): void;
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike): unknown;
  disconnect(): void;
}

export interface GainLike extends AudioNodeLike {
  gain: AudioParamLike;
}

export interface OscillatorLike extends AudioNodeLike {
  type: string;
  frequency: AudioParamLike;
  detune: AudioParamLike;
  start(time?: number): void;
  stop(time?: number): void;
  onended: (() => void) | null;
}

export interface BufferSourceLike extends AudioNodeLike {
  buffer: unknown;
  playbackRate: AudioParamLike;
  start(time?: number): void;
  stop(time?: number): void;
  onended: (() => void) | null;
}

export interface FilterLike extends AudioNodeLike {
  type: string;
  frequency: AudioParamLike;
  Q: AudioParamLike;
}

export interface AudioBufferLike {
  getChannelData(channel: number): Float32Array;
}

export interface AudioContextLike {
  currentTime: number;
  state: string;
  sampleRate: number;
  destination: AudioNodeLike;
  createGain(): GainLike;
  createOscillator(): OscillatorLike;
  createBufferSource(): BufferSourceLike;
  createBiquadFilter(): FilterLike;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
  suspend(): Promise<void>;
  resume(): Promise<void>;
}

export interface GameAudio {
  readonly elapsedSec: number;
  readonly beatPhase: number;
  readonly muted: boolean;
  readonly running: boolean;
  start(fromBeat?: number): void;
  tick(): void;
  pause(): void;
  /** Resume and (optionally) re-anchor the music timeline to the game clock. */
  resume(atSec?: number): void;
  restart(): void;
  stop(): void;
  setMuted(muted: boolean): void;
  playClear(): void;
  playDeath(): void;
}

const SIXTEENTH = SEC_PER_BEAT / 4; // 0.1171875 s
const LOOKAHEAD = 0.22;

/** A minor-ish four bar loop: A minor, F major, C major, G major. */
const BASS_ROOTS = [55.0, 43.65, 65.41, 49.0];
const LEAD_CHORDS: number[][] = [
  [440.0, 523.25, 659.25, 880.0],
  [349.23, 440.0, 523.25, 698.46],
  [523.25, 659.25, 783.99, 1046.5],
  [392.0, 493.88, 587.33, 783.99],
];

const KICKS = new Set([0, 4, 8, 12]);
const SNARES = new Set([4, 12]);

/**
 * Web Audio synthesised 128 BPM track + master clock.
 *
 * The audio clock is the master timeline: `elapsedSec` comes straight from
 * AudioContext.currentTime, so the game and the music cannot drift apart the
 * way two independent timers would. Pausing suspends the context (freezing the
 * clock) and resuming re-anchors it, so no time is lost in either direction.
 */
export class AudioEngine implements GameAudio {
  private readonly master: GainLike;
  private readonly drums: GainLike;
  private readonly bassBus: GainLike;
  private readonly leadBus: GainLike;
  private anchor = 0;
  private elapsedAtPause = 0;
  private nextNote = 0;
  private started = false;
  private paused = false;
  private pendingAlign: number | null = null;
  private mutedFlag = false;
  private noise: AudioBufferLike | null = null;
  private active = new Set<{ stop(time?: number): void }>();

  /** Diagnostics for the debug overlay. */
  noteCount = 0;

  constructor(
    private readonly ctx: AudioContextLike,
    private readonly bpm = BPM,
  ) {
    this.master = ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(ctx.destination);

    this.drums = ctx.createGain();
    this.drums.gain.value = 0.9;
    this.drums.connect(this.master);

    this.bassBus = ctx.createGain();
    this.bassBus.gain.value = 0.55;
    this.bassBus.connect(this.master);

    this.leadBus = ctx.createGain();
    this.leadBus.gain.value = 0.4;
    this.leadBus.connect(this.master);
  }

  get running(): boolean {
    return this.started && !this.paused;
  }

  get muted(): boolean {
    return this.mutedFlag;
  }

  get elapsedSec(): number {
    if (!this.started) return 0;
    if (this.paused) return this.elapsedAtPause;
    // While a resume resync is pending, report the aligned position so the
    // game loop never consumes the audio-clock jump caused by suspend/resume.
    if (this.pendingAlign !== null) return this.pendingAlign;
    return Math.max(0, this.ctx.currentTime - this.anchor);
  }

  get beatPhase(): number {
    const t = this.elapsedSec / SEC_PER_BEAT;
    return t - Math.floor(t);
  }

  start(fromBeat = 0): void {
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    this.anchor = this.ctx.currentTime;
    this.nextNote = Math.round(fromBeat * 4);
    this.started = true;
    this.paused = false;
    this.noteCount = 0;
    this.tick();
  }

  /** Schedule every note that is due inside the lookahead window. */
  tick(): void {
    if (!this.started || this.paused) return;
    if (this.pendingAlign !== null) {
      this.anchor = this.ctx.currentTime - this.pendingAlign;
      this.elapsedAtPause = this.pendingAlign;
      this.pendingAlign = null;
    }
    const horizon = this.elapsedSec + LOOKAHEAD;
    let guard = 0;
    while (this.nextNote * SIXTEENTH < horizon && guard < 128) {
      const when = this.anchor + this.nextNote * SIXTEENTH;
      this.scheduleNote(this.nextNote, Math.max(when, this.ctx.currentTime));
      this.nextNote += 1;
      this.noteCount += 1;
      guard += 1;
    }
  }

  pause(): void {
    if (!this.started || this.paused) return;
    this.elapsedAtPause = this.elapsedSec;
    this.paused = true;
    void this.ctx.suspend();
  }

  resume(atSec?: number): void {
    if (!this.started || !this.paused) return;
    this.paused = false;
    if (atSec !== undefined) this.elapsedAtPause = atSec;
    this.anchor = this.ctx.currentTime - this.elapsedAtPause;
    this.pendingAlign = atSec === undefined ? null : atSec;
    void this.ctx.resume();
  }

  restart(): void {
    this.stopVoices();
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    this.pendingAlign = null;
    this.anchor = this.ctx.currentTime;
    this.elapsedAtPause = 0;
    this.nextNote = 0;
    this.noteCount = 0;
    this.started = true;
    this.paused = false;
    this.tick();
  }

  stop(): void {
    this.stopVoices();
    this.started = false;
    this.paused = false;
    this.elapsedAtPause = 0;
    this.nextNote = 0;
  }

  setMuted(muted: boolean): void {
    this.mutedFlag = muted;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(muted ? 0 : 0.7, now, 0.02);
  }

  playClear(): void {
    if (!this.started || this.mutedFlag) return;
    const t = this.ctx.currentTime + 0.01;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((freq, i) => {
      this.tone(this.leadBus, 'triangle', freq, t + i * 0.09, 0.35, 0.14);
    });
  }

  playDeath(): void {
    if (!this.started || this.mutedFlag) return;
    const t = this.ctx.currentTime + 0.005;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(320, t);
    osc.frequency.exponentialRampToValueAtTime(70, t + 0.28);
    gain.gain.setValueAtTime(0.12, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.32);
    this.track(osc);
  }

  /* ------------------------------------------------------------------ */

  private scheduleNote(index: number, when: number): void {
    const bar = Math.floor(index / 16);
    const step = index % 16;
    const chord = bar % 4;

    if (KICKS.has(step)) this.kick(when);
    if (SNARES.has(step)) this.snare(when);
    if (step % 2 === 0) this.hat(when, step === 14);
    if (step % 4 === 1) this.hat(when + 0.001, false, 0.03);

    const bassPattern = [0, 3, 6, 8, 11, 14];
    if (bassPattern.includes(step)) {
      const root = BASS_ROOTS[chord];
      const octave = step >= 8 ? 2 : 1;
      this.bass(when, root * octave);
    }

    // Lead arpeggio in bars 2 and 4 (call and response feel).
    if (chord === 1 || chord === 3) {
      const notes = LEAD_CHORDS[chord];
      this.tone(
        this.leadBus,
        'triangle',
        notes[step % notes.length],
        when,
        0.1,
        0.09,
      );
    }

    if (chord === 2 && step === 0) {
      // Short pad on the C bar for a sense of lift.
      this.tone(this.leadBus, 'sine', 523.25, when, 0.45, 0.05);
    }
  }

  private kick(when: number): void {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165, when);
    osc.frequency.exponentialRampToValueAtTime(46, when + 0.13);
    gain.gain.setValueAtTime(0.95, when);
    gain.gain.exponentialRampToValueAtTime(0.001, when + 0.26);
    osc.connect(gain);
    gain.connect(this.drums);
    osc.start(when);
    osc.stop(when + 0.28);
    this.track(osc);
  }

  private snare(when: number): void {
    const src = this.noiseSource(when, 0.2);
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1800, when);
    filter.Q.setValueAtTime(0.9, when);
    gain.gain.setValueAtTime(0.32, when);
    gain.gain.exponentialRampToValueAtTime(0.001, when + 0.17);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.drums);
    src.start(when);
    src.stop(when + 0.2);
    this.track(src);
  }

  private hat(when: number, open: boolean, level = 0.075): void {
    const src = this.noiseSource(when, open ? 0.18 : 0.06);
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(7600, when);
    filter.Q.setValueAtTime(0.7, when);
    const decay = open ? 0.15 : 0.045;
    gain.gain.setValueAtTime(level, when);
    gain.gain.exponentialRampToValueAtTime(0.001, when + decay);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.drums);
    src.start(when);
    src.stop(when + decay + 0.02);
    this.track(src);
  }

  private bass(when: number, freq: number): void {
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, when);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, when);
    filter.frequency.exponentialRampToValueAtTime(180, when + 0.2);
    filter.Q.setValueAtTime(5, when);
    gain.gain.setValueAtTime(0.3, when);
    gain.gain.exponentialRampToValueAtTime(0.001, when + 0.23);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.bassBus);
    osc.start(when);
    osc.stop(when + 0.25);
    this.track(osc);
  }

  private tone(
    bus: GainLike,
    type: string,
    freq: number,
    when: number,
    duration: number,
    level: number,
  ): void {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, when);
    gain.gain.setValueAtTime(level, when);
    gain.gain.exponentialRampToValueAtTime(0.001, when + duration);
    osc.connect(gain);
    gain.connect(bus);
    osc.start(when);
    osc.stop(when + duration + 0.02);
    this.track(osc);
  }

  private noiseSource(when: number, duration: number): BufferSourceLike {
    void when;
    void duration;
    const src = this.ctx.createBufferSource();
    src.buffer = this.getNoise();
    return src;
  }

  private getNoise(): AudioBufferLike {
    if (this.noise) return this.noise;
    const length = Math.floor(this.ctx.sampleRate * 0.4);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x1234abcd;
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      data[i] = (seed / 0x7fffffff) * 0.9;
    }
    this.noise = buffer;
    return buffer;
  }

  private track(node: { stop(time?: number): void }): void {
    this.active.add(node);
    const onEnded = (): void => {
      this.active.delete(node);
    };
    (node as unknown as { onended: (() => void) | null }).onended = onEnded;
    // Safety net: drop finished nodes even if onended is not delivered.
    if (this.active.size > 96) {
      const first = this.active.values().next().value;
      if (first) this.active.delete(first);
    }
  }

  private stopVoices(): void {
    const now = this.ctx.currentTime;
    for (const node of this.active) {
      try {
        node.stop(now);
      } catch {
        /* already stopped */
      }
    }
    this.active.clear();
  }
}

/** Used when Web Audio is unavailable - keeps the game clock running. */
export class SilentAudioEngine implements GameAudio {
  private anchor = 0;
  private pausedAt = 0;
  private paused = false;
  private started = false;
  muted = false;

  get running(): boolean {
    return this.started && !this.paused;
  }

  get elapsedSec(): number {
    if (!this.started) return 0;
    if (this.paused) return this.pausedAt;
    return Math.max(0, (performance.now() - this.anchor) / 1000);
  }

  get beatPhase(): number {
    const t = this.elapsedSec / SEC_PER_BEAT;
    return t - Math.floor(t);
  }

  start(): void {
    this.anchor = performance.now();
    this.started = true;
    this.paused = false;
  }

  tick(): void {}

  pause(): void {
    if (!this.started || this.paused) return;
    this.pausedAt = this.elapsedSec;
    this.paused = true;
  }

  resume(atSec?: number): void {
    if (!this.started || !this.paused) return;
    this.paused = false;
    if (atSec !== undefined) this.pausedAt = atSec;
    this.anchor = performance.now() - this.pausedAt * 1000;
  }

  restart(): void {
    this.anchor = performance.now();
    this.pausedAt = 0;
    this.paused = false;
    this.started = true;
  }

  stop(): void {
    this.started = false;
    this.paused = false;
    this.pausedAt = 0;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  playClear(): void {}
  playDeath(): void {}
}
