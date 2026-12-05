import { describe, expect, it } from 'vitest';
import { PhysicsEngine, createPlayer } from '../src/engine/PhysicsEngine';
import { compileLevel } from '../src/engine/LevelManager';
import { aabbTriOverlap } from '../src/engine/geometry';
import {
  JUMP_HEIGHT,
  JUMP_VELOCITY,
  GRAVITY,
  START_X,
  STEP_SEC,
} from '../src/engine/constants';
import type { LevelData } from '../src/engine/types';

const base = (patch: Partial<LevelData>): LevelData => ({
  id: 'test',
  name: 'TEST',
  tagline: 'TEST',
  difficulty: 'Easy',
  bpm: 128,
  durationBeats: 100,
  spikes: [],
  blocks: [],
  pits: [],
  ...patch,
});

interface SimOptions {
  jumpWhen?: (player: { x: number; y: number; onGround: boolean }) => boolean;
  steps: number;
  groundStart?: number;
}

interface SimResult {
  died: boolean;
  landed: number;
  landingYs: number[];
  jumped: number;
  maxHeight: number;
  minY: number;
  finalX: number;
  finalY: number;
  trajectory: Array<{ x: number; y: number; vy: number }>;
}

function run(level: LevelData, options: SimOptions): SimResult {
  const compiled = compileLevel(level);
  const physics = new PhysicsEngine(compiled);
  const player = createPlayer();
  player.x = START_X;
  const out: SimResult = {
    died: false,
    landed: -1,
    landingYs: [],
    jumped: -1,
    maxHeight: 0,
    minY: 0,
    finalX: player.x,
    finalY: player.y,
    trajectory: [],
  };
  for (let i = 0; i < options.steps; i++) {
    const wantJump =
      player.onGround && (options.jumpWhen ? options.jumpWhen(player) : false);
    const events = physics.step(player, wantJump, STEP_SEC);
    if (events.jumped && out.jumped < 0) out.jumped = i;
    if (events.landed) {
      if (out.landed < 0) out.landed = i;
      out.landingYs.push(player.y);
    }
    out.maxHeight = Math.max(out.maxHeight, -player.y);
    out.minY = Math.min(out.minY, player.y);
    out.trajectory.push({ x: player.x, y: player.y, vy: player.vy });
    if (events.died) {
      out.died = true;
      break;
    }
  }
  out.finalX = player.x;
  out.finalY = player.y;
  return out;
}

const distAhead = (player: { x: number }, obstacleX: number): number =>
  obstacleX - (player.x + 34);

/** Jump at the first ground frame that matches, then never again. */
const once = (
  predicate: (player: { x: number; y: number; onGround: boolean }) => boolean,
): ((player: { x: number; y: number; onGround: boolean }) => boolean) => {
  let used = false;
  return (player) => {
    if (used) return false;
    if (player.onGround && predicate(player)) {
      used = true;
      return true;
    }
    return false;
  };
};

describe('QA-04 jump profile', () => {
  it('jumps to the analytic height and lands after ~1.25 beats', () => {
    const level = base({});
    const result = run(level, {
      steps: 600,
      jumpWhen: once(() => true),
    });
    expect(result.jumped).toBe(0);
    expect(result.maxHeight).toBeGreaterThan(JUMP_HEIGHT - 4);
    expect(result.maxHeight).toBeLessThan(JUMP_HEIGHT + 2);
    expect(result.landed).toBeGreaterThan(130);
    expect(result.landed).toBeLessThan(150);
    const airtime = result.landed * STEP_SEC;
    expect(airtime).toBeGreaterThan(0.56);
    expect(airtime).toBeLessThan(0.6);
    // Analytic cross-check of the constants.
    expect((2 * JUMP_VELOCITY) / GRAVITY).toBeCloseTo(0.588, 3);
  });

  it('does not jump while airborne (one-touch rule)', () => {
    const level = base({});
    const compiled = compileLevel(level);
    const physics = new PhysicsEngine(compiled);
    const player = createPlayer();
    player.x = START_X;
    physics.step(player, true, STEP_SEC);
    const jumped = physics.step(player, true, STEP_SEC);
    expect(jumped.jumped).toBe(false);
    expect(player.y).toBeLessThan(0);
  });
});

describe('QA-04 spike collision', () => {
  const spikeLevel = base({ spikes: [{ beat: 8 }] });
  const spikeX = 8 * ((440 * 60) / 128);

  it('kills a runner that never jumps', () => {
    const result = run(spikeLevel, { steps: 1000 });
    expect(result.died).toBe(true);
    expect(result.finalX + 34).toBeGreaterThan(spikeX);
  });

  it('survives when jumping in the safe window', () => {
    const result = run(spikeLevel, {
      steps: 1000,
      jumpWhen: once((p) => distAhead(p, spikeX) <= 60),
    });
    expect(result.died).toBe(false);
    expect(result.finalX).toBeGreaterThan(spikeX + 100);
  });

  it('dies when jumping far too early (lands before the spike)', () => {
    const result = run(spikeLevel, {
      steps: 1200,
      jumpWhen: once((p) => distAhead(p, spikeX) <= 320),
    });
    expect(result.died).toBe(true);
  });

  it('uses a triangle hit volume, not the full box', () => {
    const tri = { ax: 0, ay: 0, bx: 30, by: 0, cx: 15, cy: -30 };
    expect(
      aabbTriOverlap({ left: 0, right: 34, top: -60, bottom: -40 }, tri),
    ).toBe(false);
    expect(
      aabbTriOverlap({ left: 0, right: 34, top: -60, bottom: -10 }, tri),
    ).toBe(true);
    expect(
      aabbTriOverlap({ left: 40, right: 74, top: -60, bottom: 0 }, tri),
    ).toBe(false);
  });
});

describe('QA-04 blocks and pits', () => {
  it('lands on a 1-unit block and kills on a side hit', () => {
    const level = base({ blocks: [{ beat: 8, widthBeats: 1.25, heightUnits: 1 }] });
    const blockX = 8 * ((440 * 60) / 128);
    const land = run(level, {
      steps: 1200,
      jumpWhen: once((p) => distAhead(p, blockX) <= 60),
    });
    expect(land.died).toBe(false);
    expect(land.landingYs.some((y) => Math.abs(y + 34) < 1e-6)).toBe(true);
    expect(land.landed).toBeGreaterThan(0);

    const side = run(level, { steps: 1200 });
    expect(side.died).toBe(true);
  });

  it('lands on a 2-unit block (jump apex clears it)', () => {
    const level = base({ blocks: [{ beat: 8, widthBeats: 1, heightUnits: 2 }] });
    const blockX = 8 * ((440 * 60) / 128);
    const result = run(level, {
      steps: 1200,
      jumpWhen: once((p) => distAhead(p, blockX) <= 70),
    });
    expect(result.died).toBe(false);
    expect(result.landingYs.some((y) => Math.abs(y + 68) < 1e-6)).toBe(true);
  });

  it('falls into a gap and dies, clears it with a timely jump', () => {
    const level = base({ pits: [{ beat: 8, widthBeats: 0.5 }] });
    const pitX = 8 * ((440 * 60) / 128);
    const fall = run(level, { steps: 1200 });
    expect(fall.died).toBe(true);

    const cleared = run(level, {
      steps: 1200,
      jumpWhen: once((p) => distAhead(p, pitX) <= 48),
    });
    expect(cleared.died).toBe(false);
    expect(cleared.finalX).toBeGreaterThan(pitX + 0.5 * ((440 * 60) / 128));
  });
});

describe('QA-04 frame-drop safety', () => {
  it('produces the same trajectory at 120 fps and at 2 fps (no tunnelling)', () => {
    const level = base({ spikes: [{ beat: 8 }] });
    // A jump inside the safe window, expressed in fixed steps.
    const jumpStep = 790;

    const sample = (frameDt: number): number[][] => {
      const compiled = compileLevel(level);
      const physics = new PhysicsEngine(compiled);
      const player = createPlayer();
      player.x = START_X;
      const out: number[][] = [];
      let step = 0;
      let acc = 0;
      while (step < 900) {
        acc += frameDt;
        while (acc >= STEP_SEC && step < 900) {
          physics.step(player, step === jumpStep, STEP_SEC);
          out.push([player.x, player.y, player.vy]);
          step += 1;
          acc -= STEP_SEC;
        }
      }
      return out;
    };

    const fast = sample(1 / 120);
    const slow = sample(0.5);
    expect(fast.length).toBe(slow.length);
    expect(fast.length).toBe(900);
    for (let i = 0; i < fast.length; i++) {
      expect(slow[i][0]).toBe(fast[i][0]);
      expect(slow[i][1]).toBe(fast[i][1]);
      expect(slow[i][2]).toBe(fast[i][2]);
    }
  });
});
