/** Shared types for the RHYTHM DASH simulation. */

export type ObstacleKind = 'spike' | 'block' | 'pit';
export type Difficulty = 'Easy' | 'Normal';
export type RunStatus = 'playing' | 'dead' | 'clear';
export type GameStatus = 'menu' | 'playing' | 'paused' | 'dead' | 'clear';

/** Level authoring format: everything is placed on the beat grid. */
export interface LevelData {
  id: string;
  name: string;
  /** Short human label, e.g. "FIRST PULSE". */
  tagline: string;
  difficulty: Difficulty;
  bpm: number;
  /** Track length in beats (45-60 s at 128 BPM). */
  durationBeats: number;
  spikes: SpikeSpec[];
  blocks: BlockSpec[];
  pits: PitSpec[];
}

export interface SpikeSpec {
  /** Beat position of the spike's left edge. */
  beat: number;
  /** How many spikes are stacked in a row (each 0.5 beat apart) - authoring sugar. */
  run?: number;
  /** Spacing between spikes of a run, in beats. Default 0.5. */
  spacing?: number;
  /** Optional vertical stack (each unit is one spike height). Not used by PoC levels. */
  stack?: number;
  /** Free-form authoring note kept in the compiled level for docs/debug. */
  note?: string;
}

export interface BlockSpec {
  beat: number;
  /** Width in beats. */
  widthBeats: number;
  /** Height in block units (1 unit = 34 px). */
  heightUnits: number;
  note?: string;
}

export interface PitSpec {
  beat: number;
  widthBeats: number;
  note?: string;
}

/** Compiled, pixel-space obstacle. */
export interface Spike {
  x: number;
  width: number;
  height: number;
  kind: 'spike';
}

export interface Block {
  x: number;
  width: number;
  height: number;
  /** Top edge (negative y, above the floor line at 0). */
  top: number;
  kind: 'block';
}

export interface GroundSegment {
  /** Inclusive start x. */
  start: number;
  /** Exclusive end x. */
  end: number;
}

export interface CompiledLevel {
  id: string;
  name: string;
  tagline: string;
  difficulty: Difficulty;
  bpm: number;
  beatPx: number;
  durationBeats: number;
  durationSec: number;
  endX: number;
  spikes: Spike[];
  blocks: Block[];
  pits: PitSpec[];
  ground: GroundSegment[];
  /** Highest obstacle x, useful for docs and progress validation. */
  lastObstacleX: number;
}

export interface PlayerState {
  /** Left edge in world pixels. */
  x: number;
  /** Bottom edge in world pixels (0 = floor line). */
  y: number;
  vy: number;
  size: number;
  onGround: boolean;
  /** Once true the player left the floor for a jump (drives the spin animation). */
  airborne: boolean;
  rotation: number;
  alive: boolean;
}

export interface StepEvents {
  jumped: boolean;
  landed: boolean;
  died: boolean;
  cleared: boolean;
  deathX: number;
}

export interface RunResult {
  status: RunStatus;
  progress: number;
  timeSec: number;
  attempts: number;
  /** Farthest progress reached in this attempt (0..1). */
  bestProgress: number;
}
