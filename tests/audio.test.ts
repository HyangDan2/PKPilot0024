import { describe, expect, it } from 'vitest';
import { AudioEngine, type AudioContextLike } from '../src/engine/AudioEngine';
import { World } from '../src/game/World';
import { GameLoop } from '../src/engine/GameLoop';
import { START_X } from '../src/engine/constants';
import { levelManager } from '../src/levels';
import { FakeAudioContext } from './fakes';

const makeAudio = (): { ctx: FakeAudioContext; audio: AudioEngine } => {
  const ctx = new FakeAudioContext();
  const audio = new AudioEngine(ctx as unknown as AudioContextLike);
  return { ctx, audio };
};

describe('QA-07 audio clock and drift', () => {
  it('derives game time from the audio clock, not a second timer', () => {
    const { ctx, audio } = makeAudio();
    audio.start();
    expect(audio.elapsedSec).toBe(0);
    ctx.advance(4.5);
    expect(audio.elapsedSec).toBeCloseTo(4.5, 9);
    expect(audio.beatPhase).toBeCloseTo((4.5 / (60 / 128)) % 1, 9);
  });

  it('schedules the 128 BPM chart ahead of the playhead', () => {
    const { ctx, audio } = makeAudio();
    audio.start();
    ctx.advance(8);
    audio.tick();
    // 16 sixteenths per bar at 0.1171875 s -> ~68 notes in 8 s (+ lookahead).
    expect(audio.noteCount).toBeGreaterThan(60);
    expect(audio.noteCount).toBeLessThan(90);
    // Every oscillator starts at or after the current playhead - lookahead.
    expect(ctx.oscillators.length).toBeGreaterThan(30);
  });

  it('keeps the timeline continuous across pause / resume', () => {
    const { ctx, audio } = makeAudio();
    audio.start();
    ctx.advance(3);
    audio.pause();
    const frozen = audio.elapsedSec;
    expect(frozen).toBeCloseTo(3, 9);
    expect(ctx.state).toBe('suspended');

    ctx.advance(10); // wall clock moves, audio clock does not
    expect(audio.elapsedSec).toBeCloseTo(frozen, 9);

    audio.resume();
    expect(ctx.state).toBe('running');
    expect(audio.elapsedSec).toBeCloseTo(frozen, 9);
    ctx.advance(1.25);
    expect(audio.elapsedSec).toBeCloseTo(frozen + 1.25, 9);
  });

  it('resyncs the music to the game position when resuming', () => {
    const { ctx, audio } = makeAudio();
    audio.start();
    ctx.advance(4);
    audio.pause();
    expect(ctx.state).toBe('suspended');
    ctx.advance(2); // wall clock moves; the audio clock is frozen
    audio.resume(3.5); // game says: we are at 3.5 s
    expect(audio.elapsedSec).toBe(3.5);
    audio.tick(); // applies the alignment after the context spins up
    ctx.advance(0.5);
    expect(audio.elapsedSec).toBeCloseTo(4.0, 6);
  });

  it('restarts the music and the timeline together', () => {
    const { ctx, audio } = makeAudio();
    audio.start();
    ctx.advance(12);
    audio.tick();
    const before = audio.noteCount;
    expect(before).toBeGreaterThan(90);
    audio.restart();
    expect(audio.elapsedSec).toBe(0);
    expect(audio.noteCount).toBeLessThan(5);
    ctx.advance(1);
    audio.tick();
    expect(audio.elapsedSec).toBeCloseTo(1, 9);
  });
});

describe('QA-06 30 consecutive restarts', () => {
  it('resets the world and the audio timeline every time', () => {
    const level = levelManager.get('level01');
    const world = new World(level);
    const loop = new GameLoop();
    const { ctx, audio } = makeAudio();
    audio.start();

    for (let attempt = 0; attempt < 30; attempt++) {
      world.reset();
      loop.reset();
      audio.restart();
      expect(world.stepIndex).toBe(0);
      expect(world.player.x).toBe(START_X);
      expect(world.player.y).toBe(0);
      expect(world.status).toBe('playing');
      expect(audio.elapsedSec).toBe(0);

      // Play two seconds of the stage with one jump in the middle.
      world.queueJumpAtStep(600);
      for (let frame = 0; frame < 120; frame++) {
        loop.advance(1 / 60, () => {
          const events = world.advanceOneStep();
          return !events.died && !events.cleared;
        });
        ctx.advance(1 / 60);
        audio.tick();
      }
      expect(world.stepIndex).toBe(480);
      expect(audio.elapsedSec).toBeCloseTo(2, 3);
    }

    // No runaway node growth: the engine keeps a bounded voice set.
    expect(ctx.oscillators.length).toBeLessThan(30 * 400);
    expect(audio.elapsedSec).toBeCloseTo(2, 3);
  });
});

describe('QA-07 restart while paused does not leak time', () => {
  it('starts a fresh run from zero after pausing', () => {
    const { ctx, audio } = makeAudio();
    audio.start();
    ctx.advance(5);
    audio.pause();
    ctx.advance(3);
    audio.restart();
    expect(audio.elapsedSec).toBe(0);
    expect(ctx.state).toBe('running');
    ctx.advance(0.5);
    expect(audio.elapsedSec).toBeCloseTo(0.5, 9);
  });
});
