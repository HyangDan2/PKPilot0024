import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { levelManager } from '../src/levels';
import { BPM, SEC_PER_BEAT, STEP_HZ } from '../src/engine/constants';

const fixture = (id: string): { jumps: number[] } =>
  JSON.parse(
    readFileSync(new URL(`./fixtures/replay-${id}.json`, import.meta.url), 'utf8'),
  ) as { jumps: number[] };

describe('QA-05 level schema and validation', () => {
  it('ships two stages (Easy -> Normal) at 128 BPM', () => {
    const levels = levelManager.all;
    expect(levels.length).toBe(2);
    expect(levels[0].difficulty).toBe('Easy');
    expect(levels[1].difficulty).toBe('Normal');
    for (const level of levels) {
      expect(level.bpm).toBe(BPM);
      expect(level.durationSec).toBeGreaterThanOrEqual(45);
      expect(level.durationSec).toBeLessThanOrEqual(60);
      expect(level.durationBeats * SEC_PER_BEAT).toBeCloseTo(level.durationSec, 6);
      expect(level.endX).toBeCloseTo(level.durationBeats * level.beatPx, 6);
    }
  });

  it('has no validation errors', () => {
    for (const level of levelManager.all) {
      const validation = levelManager.validation(level.id);
      expect(validation.errors).toEqual([]);
      expect(validation.ok).toBe(true);
      // Warnings are allowed but should be reported for the QA docs.
      expect(Array.isArray(validation.warnings)).toBe(true);
    }
  });

  it('places every obstacle on the beat grid and inside the track', () => {
    const beatPx = (440 * 60) / BPM;
    for (const level of levelManager.all) {
      for (const spike of level.spikes) {
        const beats = spike.x / beatPx;
        expect(Math.abs(beats * 8 - Math.round(beats * 8))).toBeLessThan(1e-6);
        expect(spike.x).toBeGreaterThan(0);
        expect(spike.x + spike.width).toBeLessThan(level.endX);
      }
      for (const block of level.blocks) {
        const beats = block.x / beatPx;
        expect(Math.abs(beats * 4 - Math.round(beats * 4))).toBeLessThan(1e-6);
        expect(block.top).toBe(-block.height);
      }
      for (const pit of level.pits) {
        expect(pit.beat).toBeGreaterThan(0);
        expect((pit.beat + pit.widthBeats) * beatPx).toBeLessThan(level.endX);
      }
      expect(level.lastObstacleX).toBeLessThan(level.endX - beatPx);
    }
  });

  it('keeps the last obstacle at least two beats before the finish', () => {
    for (const level of levelManager.all) {
      expect(level.lastObstacleX).toBeLessThanOrEqual(level.endX - 2 * level.beatPx + 1e-6);
    }
  });

  it('has replay fixtures generated at 240 Hz covering the whole stage', () => {
    for (const level of levelManager.all) {
      const data = fixture(level.id);
      expect(data.jumps.length).toBeGreaterThan(5);
      expect(STEP_HZ).toBe(240);
      const lastJumpBeat = data.jumps[data.jumps.length - 1] / 240 / SEC_PER_BEAT;
      expect(lastJumpBeat).toBeGreaterThan(level.durationBeats * 0.6);
    }
  });
});
