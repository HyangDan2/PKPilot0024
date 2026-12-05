import { BPM, END_PADDING, UNIT, START_X } from './constants';
import type {
  Block,
  CompiledLevel,
  GroundSegment,
  LevelData,
  PitSpec,
  Spike,
} from './types';

export interface LevelValidation {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Turns beat-based authoring data into a pixel-space level.
 *
 * Design rules enforced here:
 *  - no randomness: every obstacle is authored on the beat grid
 *  - all numbers are derived from the four constants (BPM, beat, unit, speed)
 *  - the result is immutable for the whole run, so replays stay valid
 */
export function compileLevel(data: LevelData): CompiledLevel {
  const beatPx = (440 * 60) / data.bpm;
  const durationSec = data.durationBeats * (60 / data.bpm);
  const endX = data.durationBeats * beatPx;

  const spikes: Spike[] = [];
  for (const spec of data.spikes) {
    const run = Math.max(1, spec.run ?? 1);
    const spacing = spec.spacing ?? 0.5;
    const stack = Math.max(0, spec.stack ?? 0);
    for (let i = 0; i < run; i++) {
      spikes.push({
        x: (spec.beat + i * spacing) * beatPx,
        width: 34,
        height: 34 + stack * UNIT,
        kind: 'spike',
      });
    }
  }
  spikes.sort((a, b) => a.x - b.x);

  const blocks: Block[] = data.blocks.map((spec) => {
    const height = spec.heightUnits * UNIT;
    return {
      x: spec.beat * beatPx,
      width: spec.widthBeats * beatPx,
      height,
      top: -height,
      kind: 'block' as const,
    };
  });
  blocks.sort((a, b) => a.x - b.x);

  const pits: PitSpec[] = [...data.pits]
    .map((p) => ({ ...p }))
    .sort((a, b) => a.beat - b.beat);

  const ground = buildGround(pits, beatPx, endX);

  const lastObstacleX = Math.max(
    START_X,
    ...spikes.map((s) => s.x + s.width),
    ...blocks.map((b) => b.x + b.width),
    ...pits.map((p) => (p.beat + p.widthBeats) * beatPx),
  );

  return {
    id: data.id,
    name: data.name,
    tagline: data.tagline,
    difficulty: data.difficulty,
    bpm: data.bpm,
    beatPx,
    durationBeats: data.durationBeats,
    durationSec,
    endX,
    spikes,
    blocks,
    pits,
    ground,
    lastObstacleX,
  };
}

function buildGround(
  pits: PitSpec[],
  beatPx: number,
  endX: number,
): GroundSegment[] {
  const segments: GroundSegment[] = [];
  let cursor = -2000;
  const trackEnd = endX + END_PADDING;
  for (const pit of pits) {
    const start = pit.beat * beatPx;
    const end = (pit.beat + pit.widthBeats) * beatPx;
    if (start > cursor) segments.push({ start: cursor, end: start });
    cursor = Math.max(cursor, end);
  }
  if (cursor < trackEnd) segments.push({ start: cursor, end: trackEnd });
  return segments;
}

export class LevelManager {
  private readonly compiled: CompiledLevel[] = [];
  private readonly validations = new Map<string, LevelValidation>();

  constructor(levels: LevelData[]) {
    for (const data of levels) {
      const compiled = compileLevel(data);
      this.compiled.push(compiled);
      this.validations.set(data.id, validateLevel(data, compiled));
    }
  }

  get all(): CompiledLevel[] {
    return this.compiled;
  }

  get(id: string): CompiledLevel {
    const found = this.compiled.find((l) => l.id === id);
    if (!found) throw new Error(`Unknown level: ${id}`);
    return found;
  }

  validation(id: string): LevelValidation {
    return this.validations.get(id) ?? { ok: false, errors: ['missing'], warnings: [] };
  }

  get validationsMap(): Map<string, LevelValidation> {
    return this.validations;
  }
}

/** Static checks that run at boot and in the unit tests. */
export function validateLevel(
  data: LevelData,
  compiled: CompiledLevel,
): LevelValidation {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (data.bpm !== BPM) {
    warnings.push(`BPM ${data.bpm} differs from the audio engine (${BPM}).`);
  }
  const durationSec = compiled.durationSec;
  if (durationSec < 45 || durationSec > 60) {
    errors.push(
      `Duration ${durationSec.toFixed(2)}s is outside the 45-60s requirement.`,
    );
  }
  if (data.durationBeats <= 0) errors.push('durationBeats must be positive.');

  const beatPx = compiled.beatPx;

  // pit overlaps
  const pits = [...data.pits].sort((a, b) => a.beat - b.beat);
  for (let i = 1; i < pits.length; i++) {
    const prev = pits[i - 1];
    if (prev.beat + prev.widthBeats > pits[i].beat + 1e-9) {
      errors.push(`Pits overlap at beat ${pits[i].beat}.`);
    }
  }

  // blocks must not sit inside pits
  for (const block of data.blocks) {
    const bEnd = block.beat + block.widthBeats;
    for (const pit of pits) {
      const pEnd = pit.beat + pit.widthBeats;
      if (block.beat < pEnd && bEnd > pit.beat) {
        errors.push(
          `Block at beat ${block.beat} intersects the pit at beat ${pit.beat}.`,
        );
      }
    }
    if (block.beat < 4) warnings.push(`Block at beat ${block.beat} is too early.`);
  }

  // obstacles inside the track
  for (const spike of data.spikes) {
    const run = Math.max(1, spike.run ?? 1);
    const spacing = spike.spacing ?? 0.5;
    const lastBeat = spike.beat + (run - 1) * spacing;
    if (spike.beat < 0 || lastBeat > data.durationBeats - 2) {
      errors.push(`Spike run at beat ${spike.beat} is outside the track.`);
    }
    if (spike.beat < 6) warnings.push(`Spike at beat ${spike.beat} is early.`);
  }

  // every obstacle must be inside the track with a run-out
  if (compiled.lastObstacleX > compiled.endX - 2 * beatPx) {
    errors.push('The track ends too soon after the last obstacle.');
  }

  // sanity: level must start with a clear runway
  const firstObstacle = Math.min(
    Infinity,
    ...compiled.spikes.map((s) => s.x),
    ...compiled.blocks.map((b) => b.x),
    ...compiled.pits.map((p) => p.beat * beatPx),
  );
  if (firstObstacle < START_X + 2 * beatPx) {
    errors.push('The first obstacle is too close to the spawn point.');
  }

  return { ok: errors.length === 0, errors, warnings };
}

/** Small helper used by authoring: beat -> px. */
export const beatsToPx = (beat: number, bpm = BPM): number =>
  beat * ((440 * 60) / bpm);

/** Duration of a beat in seconds. */
export const beatSeconds = (bpm = BPM): number => 60 / bpm;
