/**
 * Offline replay generator / completability verifier.
 *
 * It plays each authored stage with a deterministic greedy bot, records the
 * exact fixed-step indices of every jump, and writes the replay fixtures used
 * by the Vitest suite (QA-05). It also prints where a stage would kill a player
 * so the level author can fix the layout.
 *
 * Run with:  npm run solve
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PhysicsEngine } from '../src/engine/PhysicsEngine';
import { STEP_SEC } from '../src/engine/constants';
import { levelManager } from '../src/levels';
import { World } from '../src/game/World';
import type { CompiledLevel, PlayerState } from '../src/engine/types';

interface RolloutResult {
  alive: boolean;
  cleared: boolean;
  x: number;
  y: number;
  steps: number;
}

const HORIZON_STEPS = 420; // 1.75 s
const LOOKAHEAD_PX = 560;
const DECISION_INTERVAL = 4; // consider jumps every 4 physics steps (16.7 ms)

const physicsByLevel = new Map<string, PhysicsEngine>();

function physicsFor(level: CompiledLevel): PhysicsEngine {
  let engine = physicsByLevel.get(level.id);
  if (!engine) {
    engine = new PhysicsEngine(level);
    physicsByLevel.set(level.id, engine);
  }
  return engine;
}

function snapshot(player: PlayerState): PlayerState {
  return { ...player };
}

function rollout(
  level: CompiledLevel,
  from: PlayerState,
  jumpNow: boolean,
  steps: number,
): RolloutResult {
  const engine = physicsFor(level);
  const player = snapshot(from);
  player.alive = true;
  let cleared = false;
  let i = 0;
  for (; i < steps; i++) {
    const events = engine.step(player, jumpNow && i === 0, STEP_SEC);
    if (events.cleared) {
      cleared = true;
      break;
    }
    if (events.died) break;
    if (player.x > level.endX) {
      cleared = true;
      break;
    }
  }
  return {
    alive: player.alive && !cleared,
    cleared,
    x: player.x,
    y: player.y,
    steps: i,
  };
}

interface Hazard {
  kind: 'spike' | 'block' | 'pit';
  x: number;
}

function nextHazard(level: CompiledLevel, frontX: number): Hazard | null {
  let best: Hazard | null = null;
  const consider = (h: Hazard): void => {
    if (h.x < frontX - 1) return;
    if (!best || h.x < best.x) best = h;
  };
  for (const s of level.spikes) consider({ kind: 'spike', x: s.x });
  for (const b of level.blocks) consider({ kind: 'block', x: b.x });
  for (const p of level.pits) {
    consider({ kind: 'pit', x: p.beat * level.beatPx });
  }
  return best;
}

function pitStartAhead(level: CompiledLevel, frontX: number): number | null {
  let best: number | null = null;
  for (const p of level.pits) {
    const x = p.beat * level.beatPx;
    if (x < frontX - 1) continue;
    if (best === null || x < best) best = x;
  }
  return best;
}

interface PlanResult {
  jumps: number[];
  cleared: boolean;
  steps: number;
  timeSec: number;
  deathX?: number;
  deathBeat?: number;
  attempts: number;
  fallbacks: number;
}

function plan(level: CompiledLevel): PlanResult {
  const world = new World(level);
  const jumps: number[] = [];
  let decisions = 0;
  let fallbacks = 0;

  while (world.status === 'playing' && world.stepIndex < 200_000) {
    const p = world.player;
    if (p.onGround && world.stepIndex % DECISION_INTERVAL === 0) {
      const front = p.x + p.size;
      const hazard = nextHazard(level, front);
      if (hazard && hazard.x - front <= LOOKAHEAD_PX) {
        const dist = hazard.x - front;
        if (hazard.kind === 'pit') {
          const pitX = pitStartAhead(level, front);
          if (pitX !== null && pitX - front <= 48 && pitX - front >= -1) {
            world.queueJumpAtStep(world.stepIndex);
            jumps.push(world.stepIndex);
            decisions += 1;
          }
        } else {
          decisions += 1;
          const noJump = rollout(level, p, false, HORIZON_STEPS);
          if (!noJump.alive && !noJump.cleared) {
            const withJump = rollout(level, p, true, HORIZON_STEPS);
            if (withJump.cleared || withJump.alive) {
              world.queueJumpAtStep(world.stepIndex);
              jumps.push(world.stepIndex);
            }
          }
        }
      }
    }
    world.advanceOneStep();
  }

  return {
    jumps,
    cleared: world.status === 'clear',
    steps: world.stepIndex,
    timeSec: world.timeSec,
    deathX: world.status === 'dead' ? world.deathX : undefined,
    deathBeat:
      world.status === 'dead' ? world.deathX / level.beatPx : undefined,
    attempts: decisions,
    fallbacks,
  };
}

function replay(level: CompiledLevel, jumps: number[]): PlanResult {
  const world = new World(level);
  for (const j of jumps) world.queueJumpAtStep(j);
  while (world.status === 'playing' && world.stepIndex < 200_000) {
    world.advanceOneStep();
  }
  return {
    jumps,
    cleared: world.status === 'clear',
    steps: world.stepIndex,
    timeSec: world.timeSec,
    deathX: world.status === 'dead' ? world.deathX : undefined,
    deathBeat:
      world.status === 'dead' ? world.deathX / level.beatPx : undefined,
    attempts: 0,
    fallbacks: 0,
  };
}

const outDir = join(process.cwd(), 'tests', 'fixtures');
mkdirSync(outDir, { recursive: true });

let failed = false;

for (const level of levelManager.all) {
  const validation = levelManager.validation(level.id);
  if (!validation.ok) {
    failed = true;
    console.error(`[${level.id}] INVALID:`, validation.errors);
    continue;
  }
  const planned = plan(level);
  const verified = planned.cleared ? replay(level, planned.jumps) : planned;
  const ok = planned.cleared && verified.cleared;
  if (!ok) failed = true;

  const fixture = {
    levelId: level.id,
    stepHz: 240,
    bpm: level.bpm,
    generatedBy: 'scripts/generate-replays.ts (deterministic greedy planner)',
    jumps: planned.jumps,
    expected: {
      clear: ok,
      steps: verified.steps,
      timeSec: Number(verified.timeSec.toFixed(4)),
      progress: 1,
    },
  };
  writeFileSync(
    join(outDir, `replay-${level.id}.json`),
    JSON.stringify(fixture, null, 2) + '\n',
  );

  console.log(
    `[${level.id}] ${level.difficulty} ${level.durationSec.toFixed(2)}s ` +
      `jumps=${planned.jumps.length} decisions=${planned.attempts} fallbacks=${planned.fallbacks} ` +
      `clear=${ok}${ok ? ` time=${verified.timeSec.toFixed(2)}s` : ''}` +
      (planned.deathX !== undefined
        ? ` deathX=${planned.deathX.toFixed(1)} beat=${planned.deathBeat?.toFixed(2)}`
        : ''),
  );
  if (!ok) {
    console.error(
      `  -> cannot complete ${level.id}: death at beat ${planned.deathBeat?.toFixed(2)} (x=${planned.deathX?.toFixed(1)})`,
    );
  }
}

if (failed) {
  console.error('Some stages are not completable with the current layout.');
  process.exit(1);
}
console.log('All stages completable. Replay fixtures written to tests/fixtures/.');
