import {
  AudioEngine,
  SilentAudioEngine,
  type AudioContextLike,
  type GameAudio,
} from '../engine/AudioEngine';
import { GameLoop } from '../engine/GameLoop';
import { GameState } from '../engine/GameState';
import { InputController } from '../engine/InputController';
import { Renderer } from '../engine/Renderer';
import { STEP_MS } from '../engine/constants';
import type { GameStatus } from '../engine/types';
import { levelManager } from '../levels';
import { UI } from '../ui/UI';
import { World } from './World';

export interface TestSnapshot {
  version: string;
  status: GameStatus;
  stageId: string;
  stageName: string;
  progress: number;
  stepIndex: number;
  simTimeSec: number;
  audioTimeSec: number;
  driftMs: number;
  driftMaxMs: number;
  fps: number;
  frameAvgMs: number;
  frameMaxMs: number;
  attempts: number;
  stageAttempts: number;
  bestProgress: number;
  bestTimeSec: number | null;
  playerX: number;
  playerY: number;
  onGround: boolean;
  levelId: string;
  debugVisible: boolean;
  muted: boolean;
  loopSteps: number;
  droppedSteps: number;
  accumulatorMs: number;
  audioRunning: boolean;
  viewport: { width: number; height: number };
  dpr: number;
}

interface TestApi {
  getSnapshot(): TestSnapshot;
  start(stageId?: string, replayJumps?: number[]): void;
  restart(): void;
  pause(): void;
  resume(): void;
  menu(): void;
  press(): void;
  setDebug(visible: boolean): void;
  replay(levelId: string): Promise<number[]>;
  measureDrift(ms: number): Promise<{ max: number; min: number; avg: number; frames: number }>;
  measurePerformance(ms: number): Promise<{
    frames: number;
    elapsedMs: number;
    fps: number;
    avgMs: number;
    p95Ms: number;
    maxMs: number;
    droppedSteps: number;
    driftMs: number;
  }>;
}

declare global {
  interface Window {
    __RHYTHM_DASH__?: TestApi;
  }
}

/**
 * Wires simulation, audio, rendering, input and the DOM HUD together.
 *
 * Timeline model: the AudioContext clock is the master. Every animation frame
 * converts the music position into a real delta and feeds the fixed-step loop,
 * so the chart, the music and the visuals share one clock. Pausing suspends the
 * context; resuming re-anchors it; a restart resets both timelines together.
 */
export class Game {
  private readonly renderer: Renderer;
  private readonly loop = new GameLoop();
  private readonly input = new InputController();
  private readonly state: GameState;
  private readonly ui: UI;
  private audio: GameAudio;
  private world: World;
  private rafId = 0;
  private lastFramePerf = 0;
  private lastAudioSec = 0;
  private driftLast = 0;
  private driftMax = 0;
  private debugVisible = false;
  private autoPaused = false;
  private rotationPaused = false;
  private replayJumps: number[] | null = null;
  private stageOrder: string[];
  private frameLog: Array<{ t: number; dt: number }> = [];
  private lastDebugUpdate = 0;
  private lastFps = 0;
  private stepsPerFrameAvg = 0;

  constructor(private readonly root: HTMLElement) {
    this.renderer = new Renderer(root.querySelector('#stage') as HTMLCanvasElement);
    this.audio = new SilentAudioEngine();
    this.stageOrder = levelManager.all.map((l) => l.id);
    this.state = new GameState(window.localStorage, levelManager.all.map((l) => ({
      id: l.id,
      name: l.name,
      tagline: l.tagline,
      difficulty: l.difficulty,
      durationSec: l.durationSec,
    })));
    this.world = new World(levelManager.get(this.stageOrder[0]));
    this.previewCamera();
    this.ui = new UI(root.querySelector('#ui') as HTMLElement, {
      onStart: (id) => this.startStage(id),
      onResume: () => this.resume(),
      onRestart: () => this.restart(),
      onMenu: () => this.toMenu(),
      onNext: () => this.nextStage(),
      onPause: () => this.togglePause(),
      onToggleDebug: () => this.setDebug(!this.debugVisible),
      onToggleMute: () => this.toggleMute(),
    }, levelManager.all.map((l) => ({
      id: l.id,
      name: l.name,
      tagline: l.tagline,
      difficulty: l.difficulty,
      durationSec: l.durationSec,
    })));

    this.ui.setStage(this.currentStageInfo());
    this.ui.setStatus('menu');
    this.ui.setBest(this.state.bestProgress, this.state.bestTimeSec, this.state.record.clears);
    this.ui.setMuted(this.state.muted);
    this.ui.setDebugVisible(false);

    this.input.attach(
      document.querySelector('#stage') as HTMLElement,
      window,
      {
        onJump: () => {},
        onRestart: () => this.handleRestartKey(),
        onPauseToggle: () => this.togglePause(),
        onDebugToggle: () => this.setDebug(!this.debugVisible),
        onMuteToggle: () => this.toggleMute(),
      },
    );

    this.bindWindow();
    this.installTestApi();
  }

  start(): void {
    this.lastFramePerf = performance.now();
    this.lastAudioSec = 0;
    this.rafId = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    this.input.detach();
    this.audio.stop();
  }

  /* ------------------------------------------------------------- stages */

  /** In the menu the camera rests on the first obstacle instead of an empty start. */
  private previewCamera(): void {
    const level = this.world.level;
    this.world.player.x = Math.min(level.endX - 400, 7.2 * level.beatPx);
  }

  private currentStageInfo() {
    return this.state.stage;
  }

  private nextStageId(): string | null {
    const idx = this.stageOrder.indexOf(this.state.stageId);
    return idx >= 0 && idx + 1 < this.stageOrder.length
      ? this.stageOrder[idx + 1]
      : null;
  }

  private nextStage(): void {
    const next = this.nextStageId();
    if (next) this.startStage(next);
  }

  startStage(stageId: string, replayJumps?: number[]): void {
    const level = levelManager.get(stageId);
    this.ensureAudio();
    this.world = new World(level);
    this.loop.reset();
    this.state.loadStage(stageId);
    this.state.startAttempt();
    this.replayJumps = replayJumps ?? null;
    if (replayJumps) for (const s of replayJumps) this.world.queueJumpAtStep(s);

    this.renderer.resetEffects();
    this.audio.setMuted(this.state.muted);
    this.audio.start();
    this.lastAudioSec = 0;
    this.driftLast = 0;
    this.driftMax = 0;
    this.autoPaused = false;
    this.lastFramePerf = performance.now();

    this.ui.setStage(this.currentStageInfo());
    this.ui.setStatus('playing');
    this.ui.setProgress(0);
    this.ui.setBest(this.state.bestProgress, this.state.bestTimeSec, this.state.record.clears);
    this.ui.setNextVisible(this.nextStageId() !== null);
  }

  private restart(): void {
    if (this.state.status === 'menu') return;
    const level = levelManager.get(this.state.stageId);
    this.ensureAudio();
    this.world = new World(level);
    this.loop.reset();
    this.state.startAttempt();
    this.replayJumps = null;
    this.renderer.resetEffects();
    this.audio.restart();
    this.lastAudioSec = 0;
    this.driftLast = 0;
    this.driftMax = 0;
    this.autoPaused = false;
    this.lastFramePerf = performance.now();
    this.ui.setStatus('playing');
    this.ui.setProgress(0);
  }

  private toMenu(): void {
    this.audio.stop();
    this.world = new World(levelManager.get(this.state.stageId));
    this.previewCamera();
    this.loop.reset();
    this.state.setStatus('menu');
    this.replayJumps = null;
    this.renderer.resetEffects();
    this.ui.setStatus('menu');
    this.ui.setProgress(0);
    this.ui.setBest(this.state.bestProgress, this.state.bestTimeSec, this.state.record.clears);
  }

  /* -------------------------------------------------------------- status */

  private togglePause(): void {
    if (this.state.status === 'playing') this.pause(false);
    else if (this.state.status === 'paused') this.resume();
  }

  private pause(auto: boolean): void {
    if (this.state.status !== 'playing') return;
    this.autoPaused = auto;
    this.audio.pause();
    this.state.setStatus('paused');
    this.ui.setStatus('paused');
  }

  private resume(): void {
    if (this.state.status !== 'paused') return;
    // Re-anchor the music to the exact game position: suspending/resuming an
    // AudioContext lets its clock slip by a frame or two, which would otherwise
    // leave the game permanently behind the music after a tab switch.
    const sim = this.loop.simTime;
    this.audio.resume(sim);
    this.state.setStatus('playing');
    this.ui.setStatus('playing');
    this.lastAudioSec = sim;
    this.lastFramePerf = performance.now();
    this.autoPaused = false;
  }

  private handleRestartKey(): void {
    if (this.state.status === 'playing' || this.state.status === 'paused' || this.state.status === 'dead') {
      this.restart();
    }
  }

  private toggleMute(): void {
    this.state.muted = !this.state.muted;
    this.audio.setMuted(this.state.muted);
    this.ui.setMuted(this.state.muted);
  }

  private setDebug(visible: boolean): void {
    this.debugVisible = visible;
    this.ui.setDebugVisible(visible);
    this.lastDebugUpdate = 0;
  }

  /* ---------------------------------------------------------------- loop */

  private frame = (): void => {
    this.rafId = requestAnimationFrame(this.frame);
    const perfNow = performance.now();
    let dt = (perfNow - this.lastFramePerf) / 1000;
    this.lastFramePerf = perfNow;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    if (dt > 1) dt = 1;

    this.frameLog.push({ t: perfNow, dt });
    while (this.frameLog.length && perfNow - this.frameLog[0].t > 1000) {
      this.frameLog.shift();
    }

    const presses = this.input.drainPresses();
    if (this.state.status === 'playing') {
      this.handlePresses(presses);
      this.advance(dt);
    } else if (this.state.status === 'menu') {
      if (presses.length) this.startStage(this.state.stageId);
    } else if (this.state.status === 'dead') {
      if (presses.length) this.restart();
    }

    if (this.state.status === 'playing' || this.state.status === 'paused') {
      this.renderer.update(dt, this.world.player, this.state.status);
      this.ui.setProgress(this.world.progress);
    } else {
      this.renderer.update(dt, this.world.player, this.state.status);
    }

    this.renderer.draw({
      level: this.world.level,
      player: this.world.player,
      status: this.state.status,
      audioSec:
        this.state.status === 'menu'
          ? performance.now() / 1000
          : this.audio.elapsedSec,
      progress: this.world.progress,
      debug: this.debugVisible,
    });

    if (this.debugVisible && perfNow - this.lastDebugUpdate > 100) {
      this.lastDebugUpdate = perfNow;
      this.updateDebug();
    }
  };

  private handlePresses(presses: number[]): void {
    if (this.replayJumps) return; // replay controls the input completely
    this.world.holding = this.input.holding;
    if (!presses.length) return;
    const nowAudio = this.audio.running ? this.audio.elapsedSec : this.loop.simTime;
    const nowPerf = performance.now();
    for (const pressMs of presses) {
      const pressAudio = nowAudio - (nowPerf - pressMs) / 1000;
      const targetStep = Math.max(
        this.world.stepIndex,
        Math.round(pressAudio / (STEP_MS / 1000)),
      );
      this.world.queueJumpAtStep(targetStep);
    }
  }

  private advance(dt: number): void {
    const audioSec = this.audio.running ? this.audio.elapsedSec : this.loop.simTime;
    let stepDt = audioSec - this.lastAudioSec;
    if (!Number.isFinite(stepDt) || stepDt < 0) stepDt = 0;
    if (stepDt > 0.5) stepDt = 0.5;
    this.lastAudioSec = audioSec;

    const steps = this.loop.advance(stepDt, () => {
      const events = this.world.advanceOneStep();
      if (events.jumped) {
        this.renderer.emitJump(this.world.player.x + 17, this.world.player.y);
      }
      if (events.landed) {
        this.renderer.emitLand(this.world.player.x + 17, this.world.player.y);
      }
      if (events.died) {
        this.onDeath();
        return false;
      }
      if (events.cleared) {
        this.onClear();
        return false;
      }
      return true;
    });
    this.stepsPerFrameAvg = this.stepsPerFrameAvg * 0.9 + steps * 0.1;

    // Music scheduling + drift measurement (music clock is the master).
    this.audio.tick();
    if (this.audio.running) {
      this.driftLast = (this.audio.elapsedSec - this.loop.simTime) * 1000;
      if (Math.abs(this.driftLast) > Math.abs(this.driftMax)) {
        this.driftMax = this.driftLast;
      }
    }
    void dt;
  }

  private onDeath(): void {
    if (this.state.status !== 'playing') return;
    const progress = this.world.progress;
    this.state.setStatus('dead');
    this.state.finishAttempt(progress, this.world.timeSec, false);
    this.audio.playDeath();
    this.audio.pause();
    this.renderer.emitDeath(this.world.player.x, this.world.player.y);
    this.ui.setStatus('dead');
    this.ui.setProgress(progress);
    this.ui.setDead(progress, this.state.bestProgress);
    this.ui.setBest(this.state.bestProgress, this.state.bestTimeSec, this.state.record.clears);
  }

  private onClear(): void {
    if (this.state.status !== 'playing') return;
    const time = this.world.timeSec;
    const previousBest = this.state.bestTimeSec;
    this.state.setStatus('clear');
    this.state.finishAttempt(1, time, true);
    this.audio.playClear();
    this.renderer.emitClear();
    this.ui.setStatus('clear');
    this.ui.setProgress(1);
    this.ui.setNextVisible(this.nextStageId() !== null);
    this.ui.setClear(time, this.state.bestTimeSec, previousBest === null || time < previousBest);
    this.ui.setBest(this.state.bestProgress, this.state.bestTimeSec, this.state.record.clears);
  }

  /* -------------------------------------------------------------- window */

  private bindWindow(): void {
    window.addEventListener('resize', () => this.renderer.resize());
    window.addEventListener('orientationchange', () =>
      window.setTimeout(() => this.renderer.resize(), 120),
    );

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.state.status === 'playing') this.pause(true);
      } else if (this.state.status === 'paused' && this.autoPaused) {
        this.resume();
      }
    });

    const portrait = window.matchMedia('(orientation: portrait)');
    const onOrientation = (): void => {
      if (portrait.matches) {
        if (this.state.status === 'playing') {
          this.rotationPaused = true;
          this.pause(true);
        }
      } else if (this.rotationPaused && this.state.status === 'paused') {
        this.rotationPaused = false;
        this.resume();
      }
    };
    portrait.addEventListener?.('change', onOrientation);
    onOrientation();
  }

  private ensureAudio(): void {
    if (this.audio instanceof AudioEngine) return;
    try {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctor) throw new Error('no Web Audio');
      const ctx = new Ctor({ latencyHint: 'interactive' });
      this.audio = new AudioEngine(ctx as unknown as AudioContextLike);
    } catch {
      this.audio = new SilentAudioEngine();
    }
  }

  private updateDebug(): void {
    const now = performance.now();
    const recent = this.frameLog.filter((f) => now - f.t <= 1000);
    const fps = recent.length;
    const avg = recent.length
      ? recent.reduce((sum, f) => sum + f.dt, 0) / recent.length
      : 0;
    const max = recent.length ? Math.max(...recent.map((f) => f.dt)) : 0;
    this.lastFps = fps;
    const { width, height, dpr } = this.renderer.viewport;
    this.ui.setDebug({
      status: this.state.status,
      stage: this.state.stageId,
      fps,
      frameMs: avg * 1000,
      frameMaxMs: max * 1000,
      stepsPerFrame: this.stepsPerFrameAvg,
      simSec: this.loop.simTime,
      audioSec: this.audio.elapsedSec,
      driftMs: this.driftLast,
      driftMaxMs: this.driftMax,
      stepIndex: this.world.stepIndex,
      progress: this.world.progress,
      playerX: this.world.player.x,
      onGround: this.world.player.onGround,
      beat: this.audio.elapsedSec / (60 / 128),
      notes: this.audio instanceof AudioEngine ? this.audio.noteCount : 0,
      dropped: this.loop.stats.droppedSteps,
      dpr,
      size: `${width}x${height}`,
    });
  }

  /* ------------------------------------------------------------- test api */

  private installTestApi(): void {
    const api: TestApi = {
      getSnapshot: () => {
        const recent = this.frameLog.filter(
          (f) => performance.now() - f.t <= 1000,
        );
        const avg = recent.length
          ? recent.reduce((s, f) => s + f.dt, 0) / recent.length
          : 0;
        const max = recent.length ? Math.max(...recent.map((f) => f.dt)) : 0;
        return {
          version: '0.1.0-poc',
          status: this.state.status,
          stageId: this.state.stageId,
          stageName: this.state.stage.name,
          progress: this.world.progress,
          stepIndex: this.world.stepIndex,
          simTimeSec: this.loop.simTime,
          audioTimeSec: this.audio.elapsedSec,
          driftMs: this.driftLast,
          driftMaxMs: this.driftMax,
          fps: recent.length,
          frameAvgMs: avg * 1000,
          frameMaxMs: max * 1000,
          attempts: this.state.attempts,
          stageAttempts: this.state.record.attempts,
          bestProgress: this.state.bestProgress,
          bestTimeSec: this.state.bestTimeSec,
          playerX: this.world.player.x,
          playerY: this.world.player.y,
          onGround: this.world.player.onGround,
          levelId: this.world.level.id,
          debugVisible: this.debugVisible,
          muted: this.state.muted,
          loopSteps: this.loop.stepIndex,
          droppedSteps: this.loop.stats.droppedSteps,
          accumulatorMs: this.loop.accumulator * 1000,
          audioRunning: this.audio.running,
          viewport: {
            width: this.renderer.viewport.width,
            height: this.renderer.viewport.height,
          },
          dpr: this.renderer.viewport.dpr,
        };
      },
      start: (stageId?: string, replayJumps?: number[]) => {
        this.startStage(stageId ?? this.state.stageId, replayJumps);
      },
      restart: () => this.restart(),
      pause: () => this.pause(false),
      resume: () => this.resume(),
      menu: () => this.toMenu(),
      press: () => this.input.pushPress(performance.now()),
      setDebug: (visible: boolean) => this.setDebug(visible),
      measureDrift: (ms: number) =>
        new Promise((resolve) => {
          const samples: number[] = [];
          const started = performance.now();
          const tick = (): void => {
            if (this.state.status === 'playing') samples.push(this.driftLast);
            if (performance.now() - started < ms) {
              requestAnimationFrame(tick);
            } else {
              const max = samples.length ? Math.max(...samples.map(Math.abs)) : 0;
              const min = samples.length ? Math.min(...samples) : 0;
              const avg = samples.length
                ? samples.reduce((s, v) => s + v, 0) / samples.length
                : 0;
              resolve({ max, min, avg, frames: samples.length });
            }
          };
          requestAnimationFrame(tick);
        }),
      measurePerformance: (ms: number) =>
        new Promise((resolve) => {
          const deltas: number[] = [];
          const started = performance.now();
          let last = started;
          const tick = (now: number): void => {
            deltas.push(now - last);
            last = now;
            if (now - started < ms) {
              requestAnimationFrame(tick);
              return;
            }
            const elapsed = now - started;
            const sorted = [...deltas].sort((a, b) => a - b);
            const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
            resolve({
              frames: deltas.length,
              elapsedMs: elapsed,
              fps: (deltas.length / elapsed) * 1000,
              avgMs: deltas.reduce((s, d) => s + d, 0) / Math.max(1, deltas.length),
              p95Ms: p95,
              maxMs: sorted[sorted.length - 1] ?? 0,
              droppedSteps: this.loop.stats.droppedSteps,
              driftMs: this.driftLast,
            });
          };
          requestAnimationFrame(tick);
        }),
      replay: async (levelId: string) => {
        const res = await fetch(`./replays/replay-${levelId}.json`);
        const data = (await res.json()) as { jumps: number[] };
        this.startStage(levelId, data.jumps);
        return data.jumps;
      },
    };
    window.__RHYTHM_DASH__ = api;
    void this.lastFps;
  }
}
