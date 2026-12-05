/** Keyboard + pointer input with browser interference suppressed. */

export interface InputTarget {
  addEventListener(
    type: string,
    handler: (event: unknown) => void,
    options?: AddEventListenerOptions | boolean,
  ): void;
  removeEventListener(
    type: string,
    handler: (event: unknown) => void,
    options?: EventListenerOptions | boolean,
  ): void;
}

export interface InputHandlers {
  onJump(perfMs: number): void;
  onRestart(): void;
  onPauseToggle(): void;
  onDebugToggle(): void;
  onMuteToggle(): void;
  onAnyKey?(): void;
}

interface PointerLike {
  button?: number;
  pointerType?: string;
  clientX?: number;
  clientY?: number;
  preventDefault?(): void;
  stopPropagation?(): void;
}

interface KeyLike {
  code?: string;
  key?: string;
  repeat?: boolean;
  preventDefault?(): void;
}

const JUMP_KEYS = new Set(['Space', 'ArrowUp', 'KeyW']);
const PAUSE_KEYS = new Set(['Escape', 'KeyP']);

export class InputController {
  /** Timestamp (performance.now) of every jump request, oldest first. */
  private presses: number[] = [];
  private handlers: InputHandlers | null = null;
  private pointerTarget: InputTarget | null = null;
  private keyTarget: InputTarget | null = null;
  private touchMoveHandler: ((e: unknown) => void) | null = null;
  private boundKeyDown: ((e: unknown) => void) | null = null;
  private boundKeyUp: ((e: unknown) => void) | null = null;
  private boundPointerDown: ((e: unknown) => void) | null = null;
  private boundPointerUp: ((e: unknown) => void) | null = null;
  private boundContextMenu: ((e: unknown) => void) | null = null;
  holding = false;
  enabled = true;

  attach(
    pointerTarget: InputTarget,
    keyTarget: InputTarget,
    handlers: InputHandlers,
  ): void {
    this.detach();
    this.pointerTarget = pointerTarget;
    this.keyTarget = keyTarget;
    this.handlers = handlers;

    this.boundKeyDown = (event) => this.onKeyDown(event as KeyLike);
    this.boundKeyUp = (event) => this.onKeyUp(event as KeyLike);
    this.boundPointerDown = (event) => this.onPointerDown(event as PointerLike);
    this.boundPointerUp = () => {
      this.holding = false;
    };
    this.boundContextMenu = (event) => {
      (event as PointerLike).preventDefault?.();
    };
    this.touchMoveHandler = (event) => {
      (event as PointerLike).preventDefault?.();
    };

    keyTarget.addEventListener('keydown', this.boundKeyDown);
    keyTarget.addEventListener('keyup', this.boundKeyUp);
    keyTarget.addEventListener('blur', this.boundPointerUp);
    pointerTarget.addEventListener('pointerdown', this.boundPointerDown);
    pointerTarget.addEventListener('pointerup', this.boundPointerUp);
    pointerTarget.addEventListener('pointercancel', this.boundPointerUp);
    pointerTarget.addEventListener('pointerleave', this.boundPointerUp);
    pointerTarget.addEventListener('contextmenu', this.boundContextMenu);
    // Non-passive so preventDefault actually stops page scroll / pinch.
    pointerTarget.addEventListener('touchmove', this.touchMoveHandler, {
      passive: false,
    });
    pointerTarget.addEventListener('touchstart', this.touchMoveHandler, {
      passive: false,
    });
  }

  detach(): void {
    if (this.pointerTarget) {
      if (this.boundPointerDown) {
        this.pointerTarget.removeEventListener('pointerdown', this.boundPointerDown);
      }
      if (this.boundPointerUp) {
        this.pointerTarget.removeEventListener('pointerup', this.boundPointerUp);
        this.pointerTarget.removeEventListener(
          'pointercancel',
          this.boundPointerUp,
        );
        this.pointerTarget.removeEventListener(
          'pointerleave',
          this.boundPointerUp,
        );
      }
      if (this.boundContextMenu) {
        this.pointerTarget.removeEventListener(
          'contextmenu',
          this.boundContextMenu,
        );
      }
      if (this.touchMoveHandler) {
        this.pointerTarget.removeEventListener('touchmove', this.touchMoveHandler);
        this.pointerTarget.removeEventListener(
          'touchstart',
          this.touchMoveHandler,
        );
      }
    }
    if (this.keyTarget) {
      if (this.boundKeyDown) {
        this.keyTarget.removeEventListener('keydown', this.boundKeyDown);
      }
      if (this.boundKeyUp) {
        this.keyTarget.removeEventListener('keyup', this.boundKeyUp);
        this.keyTarget.removeEventListener('blur', this.boundPointerUp!);
      }
    }
    this.pointerTarget = null;
    this.keyTarget = null;
    this.handlers = null;
    this.holding = false;
    this.boundKeyDown = null;
    this.boundKeyUp = null;
    this.boundPointerDown = null;
    this.boundPointerUp = null;
    this.boundContextMenu = null;
    this.touchMoveHandler = null;
  }

  /** Jump requests collected since the last call (milliseconds, perf clock). */
  drainPresses(): number[] {
    const out = this.presses;
    this.presses = [];
    return out;
  }

  /** Used by automated tests / the attract mode. */
  pushPress(perfMs: number): void {
    this.presses.push(perfMs);
    if (this.presses.length > 64) this.presses.shift();
  }

  private onKeyDown(event: KeyLike): void {
    if (!this.enabled) return;
    const code = event.code ?? '';
    if (JUMP_KEYS.has(code)) {
      event.preventDefault?.();
      if (!event.repeat) {
        this.pushPress(performance.now());
        this.holding = true;
        this.handlers?.onAnyKey?.();
      }
      return;
    }
    if (code === 'KeyR') {
      event.preventDefault?.();
      this.handlers?.onRestart();
      return;
    }
    if (PAUSE_KEYS.has(code)) {
      event.preventDefault?.();
      this.handlers?.onPauseToggle();
      return;
    }
    if (code === 'KeyD' || code === 'F3') {
      event.preventDefault?.();
      this.handlers?.onDebugToggle();
      return;
    }
    if (code === 'KeyM') {
      event.preventDefault?.();
      this.handlers?.onMuteToggle();
    }
  }

  private onKeyUp(event: KeyLike): void {
    const code = event.code ?? '';
    if (JUMP_KEYS.has(code)) this.holding = false;
  }

  private onPointerDown(event: PointerLike): void {
    if (!this.enabled) return;
    if (typeof event.button === 'number' && event.button > 0) return;
    event.preventDefault?.();
    this.pushPress(performance.now());
    this.holding = true;
    this.handlers?.onAnyKey?.();
  }
}
