import { describe, expect, it, vi } from 'vitest';
import {
  InputController,
  type InputHandlers,
  type InputTarget,
} from '../src/engine/InputController';

class FakeTarget implements InputTarget {
  listeners = new Map<string, Array<{ handler: (e: unknown) => void; options?: unknown }>>();

  addEventListener(
    type: string,
    handler: (event: unknown) => void,
    options?: AddEventListenerOptions | boolean,
  ): void {
    const list = this.listeners.get(type) ?? [];
    list.push({ handler, options });
    this.listeners.set(type, list);
  }

  removeEventListener(
    type: string,
    handler: (event: unknown) => void,
    _options?: EventListenerOptions | boolean,
  ): void {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      list.filter((l) => l.handler !== handler),
    );
  }

  dispatch(type: string, event: unknown): void {
    for (const { handler } of this.listeners.get(type) ?? []) handler(event);
  }

  count(type: string): number {
    return (this.listeners.get(type) ?? []).length;
  }
}

const handlers = (): InputHandlers & Record<string, ReturnType<typeof vi.fn>> => {
  const h = {
    onJump: vi.fn(),
    onRestart: vi.fn(),
    onPauseToggle: vi.fn(),
    onDebugToggle: vi.fn(),
    onMuteToggle: vi.fn(),
    onAnyKey: vi.fn(),
  };
  return h as InputHandlers & Record<string, ReturnType<typeof vi.fn>>;
};

const key = (code: string, extra: Record<string, unknown> = {}) => ({
  code,
  key: code,
  repeat: false,
  prevented: false,
  preventDefault(this: { prevented: boolean }) {
    this.prevented = true;
  },
  ...extra,
});

describe('QA-09 input controller', () => {
  it('queues one jump per Space press and suppresses the browser default', () => {
    const canvas = new FakeTarget();
    const win = new FakeTarget();
    const h = handlers();
    const input = new InputController();
    input.attach(canvas, win, h);

    const event = key('Space');
    win.dispatch('keydown', event);
    expect(event.prevented).toBe(true);
    expect(input.drainPresses().length).toBe(1);
    expect(input.holding).toBe(true);
    expect(h.onAnyKey).toHaveBeenCalledTimes(1);

    win.dispatch('keyup', key('Space'));
    expect(input.holding).toBe(false);
    expect(input.drainPresses().length).toBe(0);
  });

  it('ignores auto-repeat, so holding Space does not spam requests', () => {
    const canvas = new FakeTarget();
    const win = new FakeTarget();
    const input = new InputController();
    input.attach(canvas, win, handlers());
    win.dispatch('keydown', key('Space'));
    win.dispatch('keydown', key('Space', { repeat: true }));
    expect(input.drainPresses().length).toBe(1);
    input.detach();
  });

  it('routes R / ESC / D / M without queueing jumps', () => {
    const canvas = new FakeTarget();
    const win = new FakeTarget();
    const h = handlers();
    const input = new InputController();
    input.attach(canvas, win, h);

    win.dispatch('keydown', key('KeyR'));
    win.dispatch('keydown', key('Escape'));
    win.dispatch('keydown', key('KeyD'));
    win.dispatch('keydown', key('KeyM'));
    expect(h.onRestart).toHaveBeenCalledTimes(1);
    expect(h.onPauseToggle).toHaveBeenCalledTimes(1);
    expect(h.onDebugToggle).toHaveBeenCalledTimes(1);
    expect(h.onMuteToggle).toHaveBeenCalledTimes(1);
    expect(input.drainPresses().length).toBe(0);
    input.detach();
  });

  it('takes pointer presses on the canvas only (left button)', () => {
    const canvas = new FakeTarget();
    const win = new FakeTarget();
    const input = new InputController();
    input.attach(canvas, win, handlers());

    const left = { button: 0, pointerType: 'touch', prevented: false, preventDefault() { this.prevented = true; } };
    canvas.dispatch('pointerdown', left);
    expect(left.prevented).toBe(true);
    expect(input.drainPresses().length).toBe(1);

    canvas.dispatch('pointerdown', { button: 2 });
    expect(input.drainPresses().length).toBe(0);
    canvas.dispatch('pointerup', {});
    expect(input.holding).toBe(false);
    input.detach();
  });

  it('registers non-passive touch guards to stop scrolling and zoom', () => {
    const canvas = new FakeTarget();
    const win = new FakeTarget();
    const input = new InputController();
    input.attach(canvas, win, handlers());
    const touchMove = canvas.listeners.get('touchmove') ?? [];
    expect(touchMove.length).toBe(1);
    expect(touchMove[0].options).toEqual({ passive: false });
    const touchStart = canvas.listeners.get('touchstart') ?? [];
    expect(touchStart[0].options).toEqual({ passive: false });
    input.detach();
  });

  it('removes every listener on detach (no leaking listeners after restarts)', () => {
    const canvas = new FakeTarget();
    const win = new FakeTarget();
    const input = new InputController();
    input.attach(canvas, win, handlers());
    expect(canvas.count('pointerdown')).toBe(1);
    input.detach();
    expect(canvas.count('pointerdown')).toBe(0);
    expect(win.count('keydown')).toBe(0);
    canvas.dispatch('pointerdown', { button: 0 });
    expect(input.drainPresses().length).toBe(0);
  });
});
