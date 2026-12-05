import type {
  AudioBufferLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  BufferSourceLike,
  FilterLike,
  GainLike,
  OscillatorLike,
} from '../src/engine/AudioEngine';

/** Deterministic in-memory Web Audio doubles for the unit tests. */

export class FakeParam implements AudioParamLike {
  value = 0;
  calls = 0;

  setValueAtTime(value: number, _time: number): void {
    this.value = value;
    this.calls += 1;
  }

  linearRampToValueAtTime(value: number, _time: number): void {
    this.value = value;
    this.calls += 1;
  }

  exponentialRampToValueAtTime(value: number, _time: number): void {
    this.value = value;
    this.calls += 1;
  }

  setTargetAtTime(value: number, _time: number, _constant: number): void {
    this.value = value;
    this.calls += 1;
  }

  cancelScheduledValues(_time: number): void {
    this.calls += 1;
  }
}

export class FakeNode implements AudioNodeLike {
  connect(_destination: AudioNodeLike): unknown {
    return _destination;
  }

  disconnect(): void {}
}

export class FakeGain extends FakeNode implements GainLike {
  gain = new FakeParam();
}

export class FakeOscillator extends FakeNode implements OscillatorLike {
  type = 'sine';
  frequency = new FakeParam();
  detune = new FakeParam();
  onended: (() => void) | null = null;
  startedAt: number | null = null;
  stoppedAt: number | null = null;

  start(time?: number): void {
    this.startedAt = time ?? 0;
  }

  stop(time?: number): void {
    this.stoppedAt = time ?? 0;
    this.onended?.();
  }
}

export class FakeBufferSource extends FakeNode implements BufferSourceLike {
  buffer: unknown = null;
  playbackRate = new FakeParam();
  onended: (() => void) | null = null;
  startedAt: number | null = null;
  stoppedAt: number | null = null;

  start(time?: number): void {
    this.startedAt = time ?? 0;
  }

  stop(time?: number): void {
    this.stoppedAt = time ?? 0;
    this.onended?.();
  }
}

export class FakeFilter extends FakeNode implements FilterLike {
  type = 'lowpass';
  frequency = new FakeParam();
  Q = new FakeParam();
}

export class FakeAudioContext implements AudioContextLike {
  currentTime = 0;
  state = 'running';
  sampleRate = 48_000;
  destination: AudioNodeLike = new FakeNode();
  oscillators: FakeOscillator[] = [];
  sources: FakeBufferSource[] = [];
  suspendCalls = 0;
  resumeCalls = 0;

  createGain(): GainLike {
    return new FakeGain();
  }

  createOscillator(): OscillatorLike {
    const osc = new FakeOscillator();
    this.oscillators.push(osc);
    return osc;
  }

  createBufferSource(): BufferSourceLike {
    const src = new FakeBufferSource();
    this.sources.push(src);
    return src;
  }

  createBiquadFilter(): FilterLike {
    return new FakeFilter();
  }

  createBuffer(_channels: number, length: number, _rate: number): AudioBufferLike {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }

  suspend(): Promise<void> {
    this.state = 'suspended';
    this.suspendCalls += 1;
    return Promise.resolve();
  }

  resume(): Promise<void> {
    this.state = 'running';
    this.resumeCalls += 1;
    return Promise.resolve();
  }

  /** Simulates the audio clock advancing (frozen while suspended). */
  advance(seconds: number): void {
    if (this.state === 'running') this.currentTime += seconds;
  }
}
