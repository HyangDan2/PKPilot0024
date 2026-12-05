import { STEP_SEC, START_X } from '../engine/constants';
import { PhysicsEngine, createPlayer } from '../engine/PhysicsEngine';
import type {
  CompiledLevel,
  PlayerState,
  RunStatus,
  StepEvents,
} from '../engine/types';

/**
 * One attempt at a level: pure simulation, no DOM, no audio, no timers.
 * `advanceOneStep()` is the only way time moves, which makes replays exact.
 */
export class World {
  readonly physics: PhysicsEngine;
  player: PlayerState;
  status: RunStatus = 'playing';
  stepIndex = 0;
  deathStep = -1;
  deathX = -1;
  holding = false;
  /** Step indices at which a jump request must be applied. */
  private pendingJumps: number[] = [];

  constructor(readonly level: CompiledLevel) {
    this.physics = new PhysicsEngine(level);
    this.player = this.spawn();
  }

  private spawn(): PlayerState {
    const player = createPlayer();
    player.x = START_X;
    player.y = 0;
    return player;
  }

  reset(): void {
    this.player = this.spawn();
    this.status = 'playing';
    this.stepIndex = 0;
    this.deathStep = -1;
    this.deathX = -1;
    this.holding = false;
    this.pendingJumps = [];
  }

  queueJumpAtStep(step: number): void {
    const s = Math.max(this.stepIndex, Math.floor(step));
    this.pendingJumps.push(s);
    if (this.pendingJumps.length > 32) this.pendingJumps.shift();
  }

  clearPendingJumps(): void {
    this.pendingJumps = [];
  }

  advanceOneStep(): StepEvents {
    const empty: StepEvents = {
      jumped: false,
      landed: false,
      died: false,
      cleared: false,
      deathX: 0,
    };
    if (this.status !== 'playing') return empty;

    const queued = this.pendingJumps.indexOf(this.stepIndex);
    if (queued >= 0) this.pendingJumps.splice(0, queued + 1);
    if (this.pendingJumps.length && this.pendingJumps[0] < this.stepIndex) {
      this.pendingJumps = this.pendingJumps.filter((s) => s >= this.stepIndex);
    }

    const wantJump = queued >= 0 || (this.holding && this.player.onGround);
    const events = this.physics.step(this.player, wantJump, STEP_SEC);
    this.stepIndex += 1;

    if (events.cleared) {
      this.status = 'clear';
    } else if (events.died) {
      this.status = 'dead';
      this.deathStep = this.stepIndex;
      this.deathX = events.deathX;
    }
    return events;
  }

  get progress(): number {
    const span = this.level.endX - START_X;
    return Math.min(1, Math.max(0, (this.player.x - START_X) / span));
  }

  get timeSec(): number {
    return this.stepIndex * STEP_SEC;
  }

  get isDone(): boolean {
    return this.status !== 'playing';
  }
}
