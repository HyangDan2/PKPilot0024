import { STORAGE_BEST_PREFIX } from './constants';
import type { Difficulty, GameStatus } from './types';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface StageRecord {
  attempts: number;
  clears: number;
  bestProgress: number;
  bestTimeSec: number | null;
}

export interface StageInfo {
  id: string;
  name: string;
  tagline: string;
  difficulty: Difficulty;
  durationSec: number;
}

const emptyRecord = (): StageRecord => ({
  attempts: 0,
  clears: 0,
  bestProgress: 0,
  bestTimeSec: null,
});

/**
 * Session state + persistent best records.
 * Storage is injected so the tests can run without a DOM.
 */
export class GameState {
  status: GameStatus = 'menu';
  stageId = 'level01';
  attempts = 0;
  progress = 0;
  timeSec = 0;
  record: StageRecord = emptyRecord();
  muted = false;

  constructor(
    private readonly storage: StorageLike | null,
    private readonly stages: StageInfo[],
  ) {
    this.loadStage(this.stages[0]?.id ?? 'level01');
  }

  get stage(): StageInfo {
    return (
      this.stages.find((s) => s.id === this.stageId) ?? this.stages[0]
    );
  }

  loadStage(id: string): void {
    this.stageId = id;
    this.attempts = 0;
    this.progress = 0;
    this.timeSec = 0;
    this.record = this.readRecord(id);
  }

  setStatus(status: GameStatus): void {
    this.status = status;
  }

  startAttempt(): void {
    this.attempts += 1;
    this.progress = 0;
    this.timeSec = 0;
    this.status = 'playing';
  }

  /** Called on death or clear; keeps best progress/time. */
  finishAttempt(progress: number, timeSec: number, cleared: boolean): void {
    this.progress = progress;
    this.timeSec = timeSec;
    const rec = this.record;
    rec.attempts += 1;
    rec.bestProgress = Math.max(rec.bestProgress, Math.min(1, progress));
    if (cleared) {
      rec.clears += 1;
      rec.bestTimeSec =
        rec.bestTimeSec === null ? timeSec : Math.min(rec.bestTimeSec, timeSec);
    }
    this.writeRecord(this.stageId, rec);
  }

  get bestProgress(): number {
    return this.record.bestProgress;
  }

  get bestTimeSec(): number | null {
    return this.record.bestTimeSec;
  }

  private readRecord(id: string): StageRecord {
    if (!this.storage) return emptyRecord();
    try {
      const raw = this.storage.getItem(STORAGE_BEST_PREFIX + id);
      if (!raw) return emptyRecord();
      const parsed = JSON.parse(raw) as Partial<StageRecord>;
      return {
        attempts: Number(parsed.attempts) || 0,
        clears: Number(parsed.clears) || 0,
        bestProgress: Math.min(1, Math.max(0, Number(parsed.bestProgress) || 0)),
        bestTimeSec:
          typeof parsed.bestTimeSec === 'number' ? parsed.bestTimeSec : null,
      };
    } catch {
      return emptyRecord();
    }
  }

  private writeRecord(id: string, record: StageRecord): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(STORAGE_BEST_PREFIX + id, JSON.stringify(record));
    } catch {
      /* storage full / disabled: ignore */
    }
  }
}
