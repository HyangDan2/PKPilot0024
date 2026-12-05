import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameLoop } from '../src/engine/GameLoop';
import { STEP_SEC } from '../src/engine/constants';
import type { CompiledLevel } from '../src/engine/types';
import { World } from '../src/game/World';
import { levelManager } from '../src/levels';

interface ReplayFixture {
  levelId: string;
  stepHz: number;
  jumps: number[];
  expected: { clear: boolean; steps: number; timeSec: number; progress: number };
}

function loadFixture(id: string): ReplayFixture {
  const url = new URL(`./fixtures/replay-${id}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as ReplayFixture;
}

interface RunResult {
  status: string;
  samples: number[];
  steps: number;
  timeSec: number;
  progress: number;
  dropped: number;
  frames: number;
}

/**
 * Play a replay through the real fixed-step loop, drawing at `hz`.
 * Every simulated step is sampled so runs can be compared tick by tick.
 */
function runAt(level: CompiledLevel, jumps: number[], hz: number): RunResult {
  const world = new World(level);
  for (const j of jumps) world.queueJumpAtStep(j);
  const loop = new GameLoop();
  const samples: number[] = [];
  const frameDt = 1 / hz;
  let frames = 0;
  let guard = 0;
  while (world.status === 'playing' && guard < 120_000) {
    guard += 1;
    frames += 1;
    loop.advance(frameDt, () => {
      const p = world.player;
      samples.push(p.x, p.y, p.vy);
      const events = world.advanceOneStep();
      return !events.died && !events.cleared;
    });
  }
  return {
    status: world.status,
    samples,
    steps: world.stepIndex,
    timeSec: world.timeSec,
    progress: world.progress,
    dropped: loop.stats.droppedSteps,
    frames,
  };
}

describe('QA-05 deterministic replay clears both stages', () => {
  for (const levelId of ['level01', 'level02']) {
    it(`${levelId} clears exactly as planned`, () => {
      const fixture = loadFixture(levelId);
      const level = levelManager.get(levelId);
      expect(fixture.levelId).toBe(levelId);
      expect(fixture.stepHz).toBe(240);
      expect(fixture.expected.clear).toBe(true);
      expect(fixture.jumps.length).toBeGreaterThan(5);
      // Jumps are strictly increasing step indices.
      for (let i = 1; i < fixture.jumps.length; i++) {
        expect(fixture.jumps[i]).toBeGreaterThan(fixture.jumps[i - 1]);
      }

      const run = runAt(level, fixture.jumps, 60);
      expect(run.status).toBe('clear');
      expect(run.progress).toBe(1);
      expect(run.steps).toBe(fixture.expected.steps);
      expect(run.timeSec).toBeCloseTo(fixture.expected.timeSec, 6);
      expect(run.timeSec).toBeGreaterThanOrEqual(45);
      expect(run.timeSec).toBeLessThanOrEqual(60);
    });
  }

  it('never leaves the ground contact without a reason (no random deaths)', () => {
    // Same replay twice -> identical samples.
    const level = levelManager.get('level01');
    const jumps = loadFixture('level01').jumps;
    const a = runAt(level, jumps, 60);
    const b = runAt(level, jumps, 60);
    expect(a.samples).toEqual(b.samples);
  });
});

describe('QA-03 frame-rate independence', () => {
  const level = levelManager.get('level01');
  const jumps = loadFixture('level01').jumps;

  const runs: Record<number, RunResult> = {
    30: runAt(level, jumps, 30),
    60: runAt(level, jumps, 60),
    120: runAt(level, jumps, 120),
  };

  for (const hz of [30, 60, 120]) {
    it(`${hz} Hz produces the same per-step physics`, () => {
      const run = runs[hz];
      expect(run.status).toBe('clear');
      expect(run.samples.length).toBe(runs[60].samples.length);
      expect(run.samples).toEqual(runs[60].samples);
    });
  }

  it('runs the same number of fixed steps at every frame rate', () => {
    expect(runs[30].steps).toBe(runs[60].steps);
    expect(runs[120].steps).toBe(runs[60].steps);
  });

  it('drops frames without dropping physics (10 fps)', () => {
    const slow = runAt(level, jumps, 10);
    expect(slow.status).toBe('clear');
    expect(slow.samples).toEqual(runs[60].samples);
  });

  it('keeps the fixed step rate at 240 Hz', () => {
    expect(1 / STEP_SEC).toBe(240);
  });
});
