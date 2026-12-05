/**
 * PKPilot0024 RHYTHM DASH - global simulation constants.
 *
 * Every gameplay number lives here so that the simulation stays
 * reproducible: the physics never reads wall-clock time, only fixed steps.
 *
 *  - BPM 128        -> one beat = 0.46875 s
 *  - Speed 440 px/s -> one beat = 206.25 px of track
 *  - Step rate 240 Hz -> one beat = 112.5 fixed steps (not an integer, on purpose:
 *    the beat grid is independent from the step grid, so nothing can hide in
 *    "one step == one beat" coincidences).
 */

export const BPM = 128;
export const SEC_PER_BEAT = 60 / BPM; // 0.46875
export const BEAT_PX = 440 * SEC_PER_BEAT; // 206.25 px per beat

export const STEP_HZ = 240;
export const STEP_SEC = 1 / STEP_HZ; // 0.0041666...
export const STEP_MS = 1000 / STEP_HZ;

/** Constant forward speed (px / s). The track scrolls, the player never slows. */
export const SPEED = 440;

/** Downward acceleration (px / s^2). */
export const GRAVITY = 3400;

/** Upward impulse speed (px / s). Airtime = 2*v/g = 0.588 s (1.25 beats). */
export const JUMP_VELOCITY = 1000;

/** Jump apex above the take-off point: v^2 / (2g) = 147.06 px. */
export const JUMP_HEIGHT = (JUMP_VELOCITY * JUMP_VELOCITY) / (2 * GRAVITY);

export const MAX_FALL_SPEED = 1500;

export const PLAYER_SIZE = 34;

/** Spike hit volume: a slightly forgiving triangle inside the 34px art. */
export const SPIKE_BASE = 34;
export const SPIKE_HIT_BASE = 30;
export const SPIKE_HIT_HEIGHT = 30;

/** One block unit is one player height. Blocks are solid from their top to the floor. */
export const UNIT = 34;

/** Falling this far below the floor line is a pit death. */
export const PIT_KILL_DEPTH = 320;

/** Physics catch-up cap per rendered frame (seconds of simulation). */
export const MAX_FRAME_CATCHUP = 0.5;

/** Fixed steps per rendered frame cap (same as MAX_FRAME_CATCHUP). */
export const MAX_STEPS_PER_FRAME = Math.round(MAX_FRAME_CATCHUP * STEP_HZ);

/** Where the player starts on the track. */
export const START_X = 100;

/** Ground line as a fraction of the viewport height. */
export const GROUND_SCREEN_RATIO = 0.8;

/** Extra floor drawn after the finish line (px). */
export const END_PADDING = 2000;

/** Local storage keys. */
export const STORAGE_KEY = 'pkpilot0024.v0_1_0';
export const STORAGE_BEST_PREFIX = 'pkpilot0024.best.';
