import type { GameStatus } from '../engine/types';
import type { StageInfo } from '../engine/GameState';

export interface UIHandlers {
  onStart(stageId: string): void;
  onResume(): void;
  onRestart(): void;
  onMenu(): void;
  onNext(): void;
  onPause(): void;
  onToggleDebug(): void;
  onToggleMute(): void;
}

export interface DebugValues {
  status: string;
  stage: string;
  fps: number;
  frameMs: number;
  frameMaxMs: number;
  stepsPerFrame: number;
  simSec: number;
  audioSec: number;
  driftMs: number;
  driftMaxMs: number;
  stepIndex: number;
  progress: number;
  playerX: number;
  onGround: boolean;
  beat: number;
  notes: number;
  dropped: number;
  dpr: number;
  size: string;
}

const q = <T extends HTMLElement>(root: ParentNode, sel: string): T => {
  const el = root.querySelector(sel);
  if (!el) throw new Error(`Missing UI element: ${sel}`);
  return el as T;
};

/**
 * All DOM chrome: HUD, menus, debug overlay, rotate notice.
 * The canvas only draws the world; text stays crisp in the DOM.
 */
export class UI {
  private readonly screens: Record<string, HTMLElement>;
  private readonly progressFill: HTMLElement;
  private readonly progressLabel: HTMLElement;
  private readonly hudStage: HTMLElement;
  private readonly hudDiff: HTMLElement;
  private readonly hudBest: HTMLElement;
  private readonly startBest: HTMLElement;
  private readonly stageList: HTMLElement;
  private readonly debugPanel: HTMLElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly debugBtn: HTMLButtonElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly deadLine: HTMLElement;
  private readonly clearTime: HTMLElement;
  private readonly clearBest: HTMLElement;
  private selectedStage: string;

  constructor(
    private readonly root: HTMLElement,
    private readonly handlers: UIHandlers,
    private readonly stages: StageInfo[],
  ) {
    this.selectedStage = stages[0]?.id ?? 'level01';
    this.screens = {
      start: q(root, '#screen-start'),
      pause: q(root, '#screen-pause'),
      dead: q(root, '#screen-dead'),
      clear: q(root, '#screen-clear'),
    };
    this.progressFill = q(root, '#progress-fill');
    this.progressLabel = q(root, '#progress-label');
    this.hudStage = q(root, '#hud-stage');
    this.hudDiff = q(root, '#hud-diff');
    this.hudBest = q(root, '#hud-best');
    this.startBest = q(root, '#start-best');
    this.stageList = q(root, '#stage-list');
    this.debugPanel = q(root, '#debug-panel');
    this.muteBtn = q<HTMLButtonElement>(root, '#btn-mute');
    this.debugBtn = q<HTMLButtonElement>(root, '#btn-debug');
    this.pauseBtn = q<HTMLButtonElement>(root, '#btn-pause');
    this.deadLine = q(root, '#dead-line');
    this.clearTime = q(root, '#clear-time');
    this.clearBest = q(root, '#clear-best');

    this.renderStages();
    this.bind();
  }

  private renderStages(): void {
    this.stageList.innerHTML = '';
    for (const stage of this.stages) {
      const btn = document.createElement('button');
      btn.className = 'stage-card';
      btn.dataset.stage = stage.id;
      btn.type = 'button';
      btn.innerHTML = `
        <span class="stage-no">${stage.name.replace('STAGE ', '')}</span>
        <span class="stage-name">${stage.tagline}</span>
        <span class="stage-meta">${stage.difficulty} · ${stage.durationSec.toFixed(1)}s</span>
      `;
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        this.selectedStage = stage.id;
        this.markSelected(stage.id);
        this.handlers.onStart(stage.id);
      });
      this.stageList.append(btn);
    }
    this.markSelected(this.selectedStage);
  }

  private markSelected(id: string): void {
    for (const el of Array.from(this.stageList.querySelectorAll('.stage-card'))) {
      el.classList.toggle('selected', (el as HTMLElement).dataset.stage === id);
    }
  }

  private bind(): void {
    q(this.root, '#btn-start').addEventListener('click', (event) => {
      event.stopPropagation();
      this.handlers.onStart(this.selectedStage);
    });
    q(this.root, '#btn-resume').addEventListener('click', (event) => {
      event.stopPropagation();
      this.handlers.onResume();
    });
    q(this.root, '#btn-restart').addEventListener('click', (event) => {
      event.stopPropagation();
      this.handlers.onRestart();
    });
    q(this.root, '#btn-menu').addEventListener('click', (event) => {
      event.stopPropagation();
      this.handlers.onMenu();
    });
    q(this.root, '#btn-retry').addEventListener('click', (event) => {
      event.stopPropagation();
      this.handlers.onRestart();
    });
    q(this.root, '#btn-dead-menu').addEventListener('click', (event) => {
      event.stopPropagation();
      this.handlers.onMenu();
    });
    q(this.root, '#btn-next').addEventListener('click', (event) => {
      event.stopPropagation();
      this.handlers.onNext();
    });
    q(this.root, '#btn-clear-retry').addEventListener('click', (event) => {
      event.stopPropagation();
      this.handlers.onRestart();
    });
    q(this.root, '#btn-clear-menu').addEventListener('click', (event) => {
      event.stopPropagation();
      this.handlers.onMenu();
    });
    this.pauseBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      this.handlers.onPause();
    });
    this.debugBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      this.handlers.onToggleDebug();
    });
    const floatRestart = this.root.querySelector('#btn-float-restart');
    floatRestart?.addEventListener('click', (event) => {
      event.stopPropagation();
      this.handlers.onRestart();
    });
    this.muteBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      this.handlers.onToggleMute();
    });

    // Tapping the start / dead / pause backdrop also acts.
    this.screens.start.addEventListener('pointerdown', (event) => {
      const target = event.target as HTMLElement;
      if (target.closest('button')) return;
      this.handlers.onStart(this.selectedStage);
    });
    this.screens.dead.addEventListener('pointerdown', (event) => {
      const target = event.target as HTMLElement;
      if (target.closest('button')) return;
      this.handlers.onRestart();
    });
  }

  setStatus(status: GameStatus): void {
    this.screens.start.classList.toggle('hidden', status !== 'menu');
    this.screens.pause.classList.toggle('hidden', status !== 'paused');
    this.screens.dead.classList.toggle('hidden', status !== 'dead');
    this.screens.clear.classList.toggle('hidden', status !== 'clear');
    this.root.dataset.status = status;
    document.documentElement.dataset.status = status;
    this.progressFill.style.opacity = status === 'menu' ? '0.25' : '1';
  }

  setStage(stage: StageInfo): void {
    this.selectedStage = stage.id;
    this.hudStage.textContent = stage.name;
    this.hudDiff.textContent = stage.difficulty.toUpperCase();
    this.hudDiff.dataset.diff = stage.difficulty.toLowerCase();
    this.markSelected(stage.id);
  }

  setProgress(progress: number): void {
    const pct = Math.max(0, Math.min(1, progress)) * 100;
    this.progressFill.style.width = `${pct.toFixed(1)}%`;
    this.progressLabel.textContent = `${Math.floor(pct)}%`;
  }

  setBest(bestProgress: number, bestTime: number | null, clears = 0): void {
    const pct = Math.floor(Math.max(0, Math.min(1, bestProgress)) * 100);
    this.hudBest.textContent = `BEST ${pct}%`;
    const timeText =
      bestTime === null ? '—' : `${bestTime.toFixed(2)}s`;
    this.startBest.textContent = `최고 기록 ${pct}% · 최고 완주 ${timeText} · 클리어 ${clears}회`;
  }

  setDead(progress: number, bestProgress: number): void {
    this.deadLine.textContent = `진행률 ${Math.floor(progress * 100)}% · 최고 ${Math.floor(
      bestProgress * 100,
    )}%`;
  }

  setClear(timeSec: number, bestTime: number | null, isNewBest: boolean): void {
    this.clearTime.textContent = `${timeSec.toFixed(2)}s`;
    this.clearBest.textContent = isNewBest
      ? '새 최고 기록입니다!'
      : `최고 완주 ${bestTime === null ? '—' : `${bestTime.toFixed(2)}s`}`;
  }

  setNextVisible(visible: boolean): void {
    const btn = q(this.root, '#btn-next');
    btn.classList.toggle('hidden', !visible);
  }

  setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? '🔇' : '🔊';
    this.muteBtn.dataset.muted = String(muted);
    this.muteBtn.setAttribute('aria-pressed', String(muted));
  }

  setDebugVisible(visible: boolean): void {
    this.debugPanel.classList.toggle('hidden', !visible);
    this.debugBtn.dataset.active = String(visible);
  }

  setDebug(values: DebugValues): void {
    this.debugPanel.innerHTML = `
      <div class="debug-head"><span>DEBUG</span><span>${values.status.toUpperCase()}</span></div>
      <dl>
        <dt>FPS</dt><dd>${values.fps.toFixed(1)} <em>frame ${values.frameMs.toFixed(2)}ms / max ${values.frameMaxMs.toFixed(1)}ms</em></dd>
        <dt>Steps</dt><dd>${values.stepIndex} <em>${values.stepsPerFrame.toFixed(2)}/frame</em></dd>
        <dt>Game</dt><dd>${values.simSec.toFixed(3)}s</dd>
        <dt>Audio</dt><dd>${values.audioSec.toFixed(3)}s</dd>
        <dt>Drift</dt><dd class="drift ${Math.abs(values.driftMs) > 20 ? 'bad' : 'good'}">${values.driftMs >= 0 ? '+' : ''}${values.driftMs.toFixed(2)}ms <em>max ${values.driftMaxMs.toFixed(1)}ms</em></dd>
        <dt>Beat</dt><dd>${values.beat.toFixed(2)} <em>notes ${values.notes}</em></dd>
        <dt>Player</dt><dd>x ${values.playerX.toFixed(1)} · ${values.onGround ? 'ground' : 'air'}</dd>
        <dt>Stage</dt><dd>${values.stage} · ${(values.progress * 100).toFixed(1)}%</dd>
        <dt>Dropped</dt><dd>${values.dropped} steps · dpr ${values.dpr} · ${values.size}</dd>
      </dl>
    `;
  }
}
