import type { LevelData } from '../engine/types';

/**
 * STAGE 02 - OVERDRIVE (Normal)
 * 120 beats @ 128 BPM = 56.25 s.
 *
 * Same vocabulary as stage 01, phrased tighter: gaps lead into spike runs,
 * blocks are followed by a single decision, and 16th runs come in pairs.
 */
export const level02: LevelData = {
  id: 'level02',
  name: 'STAGE 02',
  tagline: 'OVERDRIVE',
  difficulty: 'Normal',
  bpm: 128,
  durationBeats: 120,
  spikes: [
    { beat: 8 },
    { beat: 11, run: 2 },
    { beat: 15, run: 3, spacing: 0.25 },
    { beat: 27.5 },
    { beat: 31, run: 2 },
    { beat: 43, run: 3, spacing: 0.25 },
    { beat: 47 },
    { beat: 58.5, run: 2 },
    { beat: 67, run: 3, spacing: 0.25 },
    { beat: 74.5 },
    { beat: 78, run: 2 },
    { beat: 90, run: 3, spacing: 0.25 },
    { beat: 94 },
    { beat: 105.5, run: 2 },
    { beat: 109, run: 3, spacing: 0.25 },
    { beat: 113 },
    { beat: 116, run: 2 },
  ],
  blocks: [
    { beat: 19.5, widthBeats: 1, heightUnits: 1 },
    { beat: 35, widthBeats: 1, heightUnits: 2 },
    { beat: 50.5, widthBeats: 1.25, heightUnits: 1 },
    { beat: 62.5, widthBeats: 1, heightUnits: 2 },
    { beat: 82, widthBeats: 1.5, heightUnits: 1 },
    { beat: 97.5, widthBeats: 1, heightUnits: 2 },
  ],
  pits: [
    { beat: 24, widthBeats: 0.5 },
    { beat: 39, widthBeats: 0.75 },
    { beat: 55, widthBeats: 0.5 },
    { beat: 71, widthBeats: 0.75 },
    { beat: 86, widthBeats: 0.5 },
    { beat: 102, widthBeats: 0.75 },
  ],
};
