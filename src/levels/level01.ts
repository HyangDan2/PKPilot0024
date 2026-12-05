import type { LevelData } from '../engine/types';

/**
 * STAGE 01 - FIRST PULSE (Easy)
 * 100 beats @ 128 BPM = 46.88 s.
 *
 * Authoring rule of thumb (see docs/LEVEL_SCHEMA.md):
 * a jump needs ~0.6 beat of run-up and stays airborne for 1.25 beats, so the
 * next pattern starts at least 3 beats after the previous one. Every idea is
 * introduced alone before it is combined.
 */
export const level01: LevelData = {
  id: 'level01',
  name: 'STAGE 01',
  tagline: 'FIRST PULSE',
  difficulty: 'Easy',
  bpm: 128,
  durationBeats: 100,
  spikes: [
    { beat: 8, note: 'first spike - single' },
    { beat: 12 },
    { beat: 16, run: 2, spacing: 0.5, note: 'double' },
    { beat: 25.5 },
    { beat: 33.5 },
    { beat: 38, run: 3, spacing: 0.25, note: 'triple' },
    { beat: 48 },
    { beat: 52, run: 3, spacing: 0.25, note: '16th run' },
    { beat: 61.5, run: 2 },
    { beat: 70 },
    { beat: 74, run: 3, spacing: 0.25 },
    { beat: 88 },
    { beat: 92, run: 2 },
    { beat: 96, run: 3, spacing: 0.25 },
  ],
  blocks: [
    { beat: 21, widthBeats: 1.25, heightUnits: 1, note: 'step up' },
    { beat: 43, widthBeats: 1, heightUnits: 2, note: 'tall block' },
    { beat: 65.5, widthBeats: 1, heightUnits: 1 },
    { beat: 79, widthBeats: 1, heightUnits: 2 },
  ],
  pits: [
    { beat: 29, widthBeats: 0.5, note: 'small gap' },
    { beat: 57, widthBeats: 0.75, note: 'medium gap' },
    { beat: 84, widthBeats: 0.5 },
  ],
};
