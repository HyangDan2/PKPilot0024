import { MAX_STEPS_PER_FRAME, STEP_SEC } from './constants';

export interface LoopStats {
  frames: number;
  steps: number;
  droppedSteps: number;
  lastFrameDt: number;
  maxFrameDt: number;
  /** Number of rendered frames that needed more than one physics step. */
  multiStepFrames: number;
}

/**
 * Fixed-timestep accumulator loop.
 *
 * The renderer and the audio scheduler may run at any rate; physics only ever
 * advances in whole STEP_SEC ticks. A slow frame simply runs several ticks,
 * which is why a 30 Hz run and a 120 Hz run of the same input replay produce
 * exactly the same trajectory.
 */
export class GameLoop {
  stepIndex = 0;
  accumulator = 0;
  /** Interpolation factor for the renderer (0..1). */
  alpha = 0;
  readonly stats: LoopStats = {
    frames: 0,
    steps: 0,
    droppedSteps: 0,
    lastFrameDt: 0,
    maxFrameDt: 0,
    multiStepFrames: 0,
  };

  constructor(
    readonly stepHz = 240,
    private readonly maxStepsPerFrame = MAX_STEPS_PER_FRAME,
  ) {}

  get simTime(): number {
    return this.stepIndex * STEP_SEC;
  }

  reset(): void {
    this.stepIndex = 0;
    this.accumulator = 0;
    this.alpha = 0;
    this.stats.frames = 0;
    this.stats.steps = 0;
    this.stats.droppedSteps = 0;
    this.stats.lastFrameDt = 0;
    this.stats.maxFrameDt = 0;
    this.stats.multiStepFrames = 0;
  }

  /**
   * Advance the simulation by a real-time delta.
   * Returns the number of fixed steps that were simulated.
   */
  advance(
    dtSeconds: number,
    onStep: (stepIndex: number) => boolean | void,
  ): number {
    const dt = Number.isFinite(dtSeconds) ? Math.max(0, dtSeconds) : 0;
    this.stats.frames += 1;
    this.stats.lastFrameDt = dt;
    this.stats.maxFrameDt = Math.max(this.stats.maxFrameDt, dt);

    this.accumulator += dt;

    let steps = 0;
    let halted = false;
    while (this.accumulator >= STEP_SEC && steps < this.maxStepsPerFrame) {
      const keepGoing = onStep(this.stepIndex);
      this.stepIndex += 1;
      this.accumulator -= STEP_SEC;
      steps += 1;
      if (keepGoing === false) {
        halted = true;
        break;
      }
    }
    if (steps > 1) this.stats.multiStepFrames += 1;
    if (halted) this.accumulator = 0;

    if (steps >= this.maxStepsPerFrame) {
      // Frame drop beyond the catch-up budget: drop the backlog instead of
      // spiralling. Physics stays deterministic; only time is skipped.
      const dropped = Math.floor(this.accumulator / STEP_SEC);
      this.stats.droppedSteps += Math.max(0, dropped);
      this.accumulator = 0;
    }

    if (this.accumulator < 0) this.accumulator = 0;
    this.alpha = this.accumulator / STEP_SEC;
    this.stats.steps += steps;
    return steps;
  }
}
