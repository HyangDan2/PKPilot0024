import {
  GRAVITY,
  JUMP_VELOCITY,
  MAX_FALL_SPEED,
  PIT_KILL_DEPTH,
  PLAYER_SIZE,
  SPEED,
  SPIKE_HIT_BASE,
  SPIKE_HIT_HEIGHT,
} from './constants';
import { aabbTriOverlap, clamp } from './geometry';
import type {
  Block,
  CompiledLevel,
  PlayerState,
  Spike,
  StepEvents,
} from './types';

const ROTATION_SPEED = 620; // deg / s while airborne (visual only)

export function createPlayer(): PlayerState {
  return {
    x: 0,
    y: 0,
    vy: 0,
    size: PLAYER_SIZE,
    onGround: true,
    airborne: false,
    rotation: 0,
    alive: true,
  };
}

/**
 * Fixed-step physics for the one-button runner.
 *
 * The engine is a pure function of (player, level, wantJump) - it never looks at
 * wall-clock time, frame rate or rendering. Because the integrator always runs
 * with the same STEP_SEC, a run is bit-for-bit identical no matter how often
 * frames are drawn, and a 0.5 s frame drop produces the same trajectory as
 * 120 fps (no tunnelling, no teleporting).
 */
export class PhysicsEngine {
  constructor(private readonly level: CompiledLevel) {}

  step(player: PlayerState, wantJump: boolean, dt: number): StepEvents {
    const events: StepEvents = {
      jumped: false,
      landed: false,
      died: false,
      cleared: false,
      deathX: 0,
    };
    if (!player.alive) return events;

    const prevX = player.x;
    const prevY = player.y;
    const prevTop = prevY - player.size;

    // --- horizontal (constant speed) -------------------------------------
    player.x += SPEED * dt;

    // --- jump impulse -----------------------------------------------------
    if (wantJump && player.onGround) {
      player.vy = -JUMP_VELOCITY;
      player.onGround = false;
      player.airborne = true;
      events.jumped = true;
    }

    // --- gravity ----------------------------------------------------------
    player.vy = Math.min(player.vy + GRAVITY * dt, MAX_FALL_SPEED);
    player.y += player.vy * dt;
    player.onGround = false;

    const left = player.x;
    const right = player.x + player.size;
    const bottom = player.y;
    const top = player.y - player.size;

    // --- blocks (solid) ---------------------------------------------------
    for (const block of this.nearbyBlocks(left, right)) {
      if (right <= block.x || left >= block.x + block.width) continue;
      const overlapsVertically = top < -1e-6 && bottom > block.top + 1e-6;
      if (!overlapsVertically) continue;

      const cameFromAbove = prevY <= block.top + 0.5;
      const hitUnderside = player.vy < 0 && prevTop >= block.top;

      if (player.vy >= 0 && cameFromAbove) {
        // Land on top of the block.
        player.y = block.top;
        player.vy = 0;
        player.onGround = true;
        if (player.airborne) events.landed = true;
        player.airborne = false;
        player.rotation = Math.round(player.rotation / 90) * 90;
      } else if (hitUnderside) {
        // Bump the head, do not die (levels have no overhangs, kept for safety).
        player.y = block.top + player.size;
        player.vy = 0;
      } else {
        return this.kill(player, events);
      }
    }

    // --- floor / pits -----------------------------------------------------
    const centerX = player.x + player.size / 2;
    const overFloor = this.isOverGround(centerX);
    if (overFloor && player.y > 0 && prevY <= 0 + 1e-6) {
      player.y = 0;
      player.vy = 0;
      player.onGround = true;
      if (player.airborne) events.landed = true;
      player.airborne = false;
      player.rotation = Math.round(player.rotation / 90) * 90;
    } else if (overFloor && player.y >= 0 && player.y <= 1e-6) {
      player.y = 0;
      player.vy = 0;
      player.onGround = true;
      player.airborne = false;
    }

    if (player.y > PIT_KILL_DEPTH) {
      return this.kill(player, events);
    }

    // --- spikes -----------------------------------------------------------
    const rect = { left, right, top, bottom };
    for (const spike of this.nearbySpikes(left, right)) {
      const hitX = spike.x + (spike.width - SPIKE_HIT_BASE) / 2;
      const tri = {
        ax: hitX,
        ay: 0,
        bx: hitX + SPIKE_HIT_BASE,
        by: 0,
        cx: hitX + SPIKE_HIT_BASE / 2,
        cy: -SPIKE_HIT_HEIGHT,
      };
      if (aabbTriOverlap(rect, tri)) {
        return this.kill(player, events);
      }
    }

    // --- spin animation (does not feed back into physics) -----------------
    if (!player.onGround) {
      player.rotation = clamp(player.rotation + ROTATION_SPEED * dt, 0, 1e9);
    }

    // --- finish line ------------------------------------------------------
    if (player.x >= this.level.endX) {
      events.cleared = true;
    }

    void prevX;
    return events;
  }

  private kill(player: PlayerState, events: StepEvents): StepEvents {
    player.alive = false;
    player.vy = 0;
    events.died = true;
    events.deathX = player.x;
    return events;
  }

  private isOverGround(centerX: number): boolean {
    for (const seg of this.level.ground) {
      if (centerX >= seg.start && centerX < seg.end) return true;
    }
    return false;
  }

  private nearbyBlocks(left: number, right: number): Block[] {
    return this.level.blocks.filter(
      (b) => b.x < right + 120 && b.x + b.width > left - 120,
    );
  }

  private nearbySpikes(left: number, right: number): Spike[] {
    return this.level.spikes.filter(
      (s) => s.x < right + 120 && s.x + s.width > left - 120,
    );
  }
}
