import { GROUND_SCREEN_RATIO, PIT_KILL_DEPTH, SEC_PER_BEAT } from './constants';
import { clamp, hash01 } from './geometry';
import type { CompiledLevel, PlayerState } from './types';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
  spin: number;
}

const COLORS = {
  cyan: '#38e8ff',
  cyanSoft: 'rgba(56, 232, 255, 0.55)',
  magenta: '#ff2d78',
  violet: '#8b5cff',
  lime: '#c6ff4a',
  warm: '#ffb35c',
  ink: '#05060d',
};

export interface DrawInput {
  level: CompiledLevel;
  player: PlayerState;
  status: 'menu' | 'playing' | 'paused' | 'dead' | 'clear';
  /** Music position in seconds (drives every pulse). */
  audioSec: number;
  progress: number;
  debug: boolean;
}

/**
 * Canvas 2D renderer: a dark neon stage with beat-driven pulses.
 * All motion is derived from the simulation + audio clock, so nothing here
 * feeds back into gameplay. No heavy bloom: we use thin glows and gradients.
 */
export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private particles: Particle[] = [];
  private trail: Array<{ x: number; y: number; rot: number; life: number }> = [];
  private shake = 0;
  private flash = 0;
  private time = 0;
  private skyGrad: CanvasGradient | null = null;
  private vignetteGrad: CanvasGradient | null = null;
  private scanPattern: CanvasPattern | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.resize();
  }

  resetEffects(): void {
    this.particles = [];
    this.trail = [];
    this.shake = 0;
    this.flash = 0;
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    this.dpr = dpr;
    this.width = width;
    this.height = height;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.skyGrad = null;
    this.vignetteGrad = null;
  }

  get viewport(): { width: number; height: number; dpr: number } {
    return { width: this.width, height: this.height, dpr: this.dpr };
  }

  /** World px -> screen px scale, tuned so ~4 beats are visible. */
  private get scale(): number {
    return clamp(this.height / 470, 0.72, 1.9);
  }

  private get groundY(): number {
    return Math.round(this.height * GROUND_SCREEN_RATIO);
  }

  emitJump(x: number, y: number): void {
    for (let i = 0; i < 8; i++) {
      const a = Math.PI + (i / 8) * Math.PI;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * (30 + hash01(i * 31) * 60),
        vy: Math.sin(a) * (20 + hash01(i * 17) * 40) - 20,
        life: 0.45,
        maxLife: 0.45,
        size: 2 + hash01(i * 7) * 3,
        color: i % 2 === 0 ? COLORS.cyan : COLORS.violet,
        gravity: 320,
        spin: 0,
      });
    }
  }

  emitLand(x: number, y: number): void {
    for (let i = 0; i < 12; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      this.particles.push({
        x,
        y: y + 2,
        vx: side * (30 + hash01(i * 13) * 120),
        vy: -(40 + hash01(i * 29) * 90),
        life: 0.5,
        maxLife: 0.5,
        size: 2 + hash01(i * 5) * 3,
        color: i % 3 === 0 ? COLORS.warm : COLORS.cyan,
        gravity: 620,
        spin: 0,
      });
    }
    this.shake = Math.max(this.shake, 0.35);
  }

  emitDeath(x: number, y: number): void {
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2 + hash01(i) * 0.4;
      const speed = 120 + hash01(i * 37) * 420;
      this.particles.push({
        x: x + 17,
        y: y - 17,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 90,
        life: 0.9,
        maxLife: 0.9,
        size: 3 + hash01(i * 11) * 5,
        color: [COLORS.cyan, COLORS.magenta, COLORS.violet, COLORS.warm][i % 4],
        gravity: 900,
        spin: (hash01(i * 3) - 0.5) * 12,
      });
    }
    this.shake = 1;
    this.flash = 1;
  }

  emitClear(): void {
    for (let i = 0; i < 46; i++) {
      const a = -Math.PI / 2 + (hash01(i * 61) - 0.5) * 1.8;
      const speed = 180 + hash01(i * 19) * 380;
      this.particles.push({
        x: this.width * 0.4,
        y: this.groundY - 60,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life: 1.4,
        maxLife: 1.4,
        size: 3 + hash01(i * 23) * 4,
        color: [COLORS.lime, COLORS.cyan, COLORS.violet, COLORS.magenta][i % 4],
        gravity: 380,
        spin: (hash01(i) - 0.5) * 10,
      });
    }
    this.flash = 0.7;
  }

  update(dt: number, player: PlayerState, status: string): void {
    this.time += dt;
    const capped = Math.min(dt, 0.05);
    for (const p of this.particles) {
      p.life -= capped;
      p.vy += p.gravity * capped;
      p.x += p.vx * capped;
      p.y += p.vy * capped;
      p.spin += p.spin * capped;
    }
    this.particles = this.particles.filter((p) => p.life > 0);

    this.shake = Math.max(0, this.shake - capped * 2.6);
    this.flash = Math.max(0, this.flash - capped * 3.2);

    if (status === 'playing') {
      this.trail.unshift({ x: player.x, y: player.y, life: 1, rot: player.rotation });
      if (this.trail.length > 9) this.trail.pop();
    }
    for (const t of this.trail) t.life -= capped * 3.2;
    this.trail = this.trail.filter((t) => t.life > 0);
  }

  draw(input: DrawInput): void {
    const ctx = this.ctx;
    const { width, height, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const beatPos = input.audioSec / SEC_PER_BEAT;
    const phase = beatPos - Math.floor(beatPos);
    const pulse = Math.pow(1 - phase, 3);
    const scale = this.scale;
    const groundY = this.groundY;
    const shakeX = (hash01(Math.floor(this.time * 90)) - 0.5) * this.shake * 16;
    const shakeY = (hash01(Math.floor(this.time * 77) + 5) - 0.5) * this.shake * 12;

    ctx.save();
    ctx.translate(shakeX, shakeY);

    this.drawSky(ctx, input.audioSec, pulse, beatPos);

    // Camera: the player sits at 30% of the screen width.
    const camX = input.player.x - (width * 0.3) / scale;
    const toScreenX = (wx: number): number => (wx - camX) * scale;
    const toScreenY = (wy: number): number => groundY + wy * scale;

    this.drawTowers(ctx, camX, scale, groundY, pulse);
    this.drawTrackGrid(ctx, camX, scale, groundY, input.level, pulse);
    this.drawGround(ctx, input.level, camX, scale, groundY, pulse);
    this.drawMotes(ctx, camX, scale, groundY);

    if (input.debug) {
      this.drawBeatRuler(ctx, camX, scale, groundY, input.level, pulse);
    }

    for (const block of input.level.blocks) {
      const sx = toScreenX(block.x);
      if (sx > width + 200 || sx + block.width * scale < -200) continue;
      this.drawBlock(ctx, sx, groundY, block.width * scale, block.height * scale, scale, pulse);
    }

    for (const spike of input.level.spikes) {
      const sx = toScreenX(spike.x);
      if (sx > width + 100 || sx + spike.width * scale < -100) continue;
      this.drawSpike(ctx, sx, groundY, spike.width * scale, scale, pulse);
    }

    for (const pit of input.level.pits) {
      const start = toScreenX(pit.beat * input.level.beatPx);
      const end = toScreenX((pit.beat + pit.widthBeats) * input.level.beatPx);
      if (end < -100 || start > width + 100) continue;
      this.drawPit(ctx, start, end, groundY, height, pulse);
    }

    this.drawFinish(ctx, toScreenX(input.level.endX), groundY, scale, pulse);

    this.drawParticles(ctx, camX, groundY, scale);

    if (input.status !== 'dead' || this.particles.length === 0) {
      this.drawTrail(ctx, camX, scale, groundY, input.player);
      this.drawPlayer(ctx, input.player, camX, scale, groundY, input.status, pulse);
    }

    this.drawScanlines(ctx, width, height);

    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255, 45, 120, ${this.flash * 0.15})`;
      ctx.fillRect(0, 0, width, height);
    }

    ctx.restore();
  }

  /* ------------------------------------------------------------------ */

  private drawSky(
    ctx: CanvasRenderingContext2D,
    audioSec: number,
    pulse: number,
    beatPos: number,
  ): void {
    const { width, height } = this;
    if (!this.skyGrad) {
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, '#04050b');
      grad.addColorStop(0.55, '#080c19');
      grad.addColorStop(1, '#05060d');
      this.skyGrad = grad;
    }
    ctx.fillStyle = this.skyGrad;
    ctx.fillRect(0, 0, width, height);

    // Slow beat-aligned horizon glow.
    const glow = ctx.createRadialGradient(
      width * 0.72,
      height * 0.32,
      0,
      width * 0.72,
      height * 0.32,
      Math.max(width, height) * 0.7,
    );
    const amount = 0.1 + pulse * 0.06;
    glow.addColorStop(0, `rgba(139, 92, 255, ${amount})`);
    glow.addColorStop(0.45, `rgba(56, 232, 255, ${amount * 0.35})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, Math.round(height * 0.8));

    // A ring that breathes with the beat.
    const cx = width * 0.74;
    const cy = height * 0.3;
    const r = Math.min(width, height) * (0.16 + pulse * 0.01);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255, 45, 120, ${0.14 + pulse * 0.12})`;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(56, 232, 255, ${0.08 + pulse * 0.1})`;
    ctx.stroke();

    // Stars.
    for (let i = 0; i < 80; i++) {
      const sx = hash01(i * 131 + 7) * width;
      const sy = hash01(i * 71 + 3) * height * 0.62;
      const twinkle =
        0.18 + 0.35 * Math.abs(Math.sin(audioSec * (0.6 + hash01(i) * 1.4) + i));
      ctx.fillStyle = `rgba(200, 230, 255, ${twinkle})`;
      ctx.fillRect(sx, sy, i % 9 === 0 ? 2 : 1, i % 9 === 0 ? 2 : 1);
    }

    // Beat strips along the top.
    const bar = Math.floor(beatPos) % 4;
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle =
        i === bar ? `rgba(56, 232, 255, ${0.25 + pulse * 0.5})` : 'rgba(255,255,255,0.06)';
      ctx.fillRect(18 + i * 26, 16, 18, 3);
    }
  }

  private drawTowers(
    ctx: CanvasRenderingContext2D,
    camX: number,
    scale: number,
    groundY: number,
    pulse: number,
  ): void {
    const { width, height } = this;
    const layers = [
      { parallax: 0.12, color: '#0a0f20', edge: 'rgba(56,232,255,0.10)', step: 190 },
      { parallax: 0.26, color: '#0c1327', edge: 'rgba(139,92,255,0.16)', step: 140 },
    ];
    for (let layer = 0; layer < layers.length; layer++) {
      const l = layers[layer];
      const offset = -camX * l.parallax * scale;
      const first = Math.floor((offset - 200) / l.step);
      const last = Math.ceil((offset + width + 200) / l.step);
      for (let i = first; i <= last; i++) {
        const h = (70 + hash01(i * 97 + layer * 31) * 210) * scale;
        const w = (60 + hash01(i * 41 + layer) * 90) * scale;
        const x = offset + i * l.step - w / 2;
        const top = groundY - h;
        ctx.fillStyle = l.color;
        ctx.fillRect(x, top, w, h);
        ctx.fillStyle = l.edge;
        ctx.fillRect(x, top, w, 1.5);
        // A few lit windows.
        const windows = Math.floor(hash01(i * 7) * 5);
        for (let wIdx = 0; wIdx < windows; wIdx++) {
          const lit = hash01(i * 13 + wIdx) > 0.55;
          if (!lit) continue;
          ctx.fillStyle =
            wIdx % 3 === 0
              ? `rgba(255, 179, 92, ${0.25 + pulse * 0.2})`
              : `rgba(56, 232, 255, ${0.18 + pulse * 0.18})`;
          ctx.fillRect(
            x + w * (0.2 + 0.2 * wIdx),
            top + h * (0.25 + 0.15 * ((wIdx * 3) % 4)),
            3,
            4,
          );
        }
      }
    }
    void height;
  }

  private drawGround(
    ctx: CanvasRenderingContext2D,
    level: CompiledLevel,
    camX: number,
    scale: number,
    groundY: number,
    pulse: number,
  ): void {
    const { width, height } = this;
    const toX = (wx: number): number => (wx - camX) * scale;
    const grad = ctx.createLinearGradient(0, groundY, 0, height);
    grad.addColorStop(0, '#10182c');
    grad.addColorStop(0.25, '#0a0e1a');
    grad.addColorStop(1, '#04050a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, groundY, width, height - groundY);

    // Floor line + beat ticks.
    ctx.fillStyle = `rgba(56, 232, 255, ${0.75 + pulse * 0.25})`;
    ctx.fillRect(0, groundY - 1, width, 2);
    ctx.fillStyle = `rgba(56, 232, 255, ${0.08 + pulse * 0.05})`;
    ctx.fillRect(0, groundY, width, 14);

    const beatPx = level.beatPx;
    const firstBeat = Math.floor((camX - 200) / beatPx);
    const lastBeat = Math.ceil((camX + width / scale + 200) / beatPx);
    for (let b = firstBeat; b <= lastBeat; b++) {
      const x = toX(b * beatPx);
      const strong = b % 4 === 0;
      ctx.fillStyle = strong
        ? `rgba(56, 232, 255, ${0.35 + pulse * 0.3})`
        : 'rgba(56, 232, 255, 0.12)';
      ctx.fillRect(x, groundY + 2, strong ? 2 : 1, strong ? 16 : 8);
    }

    // Diagonal motion lines on the floor.
    ctx.strokeStyle = 'rgba(56, 232, 255, 0.05)';
    ctx.lineWidth = 1;
    const spacing = 46 * scale;
    const shift = ((-camX * scale) % spacing + spacing) % spacing;
    for (let x = -spacing; x < width + spacing; x += spacing) {
      ctx.beginPath();
      ctx.moveTo(x + shift, groundY + 18);
      ctx.lineTo(x + shift - 22, height);
      ctx.stroke();
    }
  }

  /** Faint beat-aligned verticals + horizon glow: fills the sky, keeps the pulse. */
  private drawTrackGrid(
    ctx: CanvasRenderingContext2D,
    camX: number,
    scale: number,
    groundY: number,
    level: CompiledLevel,
    pulse: number,
  ): void {
    const { width } = this;
    const beatPx = level.beatPx;
    const from = Math.floor(camX / beatPx) - 1;
    const to = Math.ceil((camX + width / scale) / beatPx) + 1;
    for (let b = from; b <= to; b++) {
      const x = (b * beatPx - camX) * scale;
      const strong = b % 4 === 0;
      ctx.fillStyle = strong
        ? `rgba(56, 232, 255, ${0.05 + pulse * 0.035})`
        : 'rgba(56, 232, 255, 0.018)';
      ctx.fillRect(x, Math.max(0, groundY - 640 * scale), 1, 640 * scale);
    }

    const horizon = ctx.createLinearGradient(0, groundY - 90 * scale, 0, groundY);
    horizon.addColorStop(0, 'rgba(56, 232, 255, 0)');
    horizon.addColorStop(0.7, `rgba(56, 232, 255, ${0.035 + pulse * 0.03})`);
    horizon.addColorStop(1, `rgba(139, 92, 255, ${0.09 + pulse * 0.05})`);
    ctx.fillStyle = horizon;
    ctx.fillRect(0, groundY - 90 * scale, width, 90 * scale);
  }

  /** Slow drifting dust so the sky never looks frozen. */
  private drawMotes(
    ctx: CanvasRenderingContext2D,
    camX: number,
    scale: number,
    groundY: number,
  ): void {
    const drift = this.time * 12 + camX * 0.06;
    for (let i = 0; i < 26; i++) {
      const span = this.width + 200;
      const x = ((hash01(i * 17) * span - drift) % span + span) % span - 100;
      const y = 60 + hash01(i * 53) * (groundY - 120);
      const a = 0.1 + 0.18 * Math.abs(Math.sin(this.time * 0.7 + i));
      ctx.fillStyle = i % 4 === 0 ? `rgba(255,45,120,${a})` : `rgba(56,232,255,${a})`;
      const s = (i % 5 === 0 ? 2.2 : 1.2) * scale;
      ctx.fillRect(x, y, s, s);
    }
  }

  private drawBlock(
    ctx: CanvasRenderingContext2D,
    sx: number,
    groundY: number,
    w: number,
    h: number,
    scale: number,
    pulse: number,
  ): void {
    const top = groundY - h;
    const radius = Math.min(6 * scale, w / 4, h / 4);
    ctx.save();
    ctx.beginPath();
    this.roundRect(ctx, sx, top, w, h, radius);
    const fill = ctx.createLinearGradient(sx, top, sx, groundY);
    fill.addColorStop(0, '#16233d');
    fill.addColorStop(1, '#0a1222');
    ctx.fillStyle = fill;
    ctx.fill();

    ctx.strokeStyle = `rgba(56, 232, 255, ${0.55 + pulse * 0.35})`;
    ctx.lineWidth = Math.max(1.2, 1.6 * scale);
    ctx.stroke();

    // Top lip.
    ctx.fillStyle = `rgba(198, 255, 74, ${0.45 + pulse * 0.4})`;
    ctx.fillRect(sx + 4, top + 2, Math.max(0, w - 8), Math.max(1, 1.4 * scale));

    // Circuit lines.
    ctx.strokeStyle = 'rgba(139, 92, 255, 0.25)';
    ctx.lineWidth = 1;
    for (let i = 1; i * 16 * scale < h - 6; i++) {
      const y = top + i * 16 * scale;
      ctx.beginPath();
      ctx.moveTo(sx + 6, y);
      ctx.lineTo(sx + w - 6, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawSpike(
    ctx: CanvasRenderingContext2D,
    sx: number,
    groundY: number,
    w: number,
    scale: number,
    pulse: number,
  ): void {
    const h = 34 * scale;
    ctx.beginPath();
    ctx.moveTo(sx, groundY);
    ctx.lineTo(sx + w, groundY);
    ctx.lineTo(sx + w / 2, groundY - h);
    ctx.closePath();
    const grad = ctx.createLinearGradient(sx, groundY, sx, groundY - h);
    grad.addColorStop(0, '#ff2d78');
    grad.addColorStop(0.55, '#ff5b8a');
    grad.addColorStop(1, '#ffd7a1');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = `rgba(255, 215, 161, ${0.6 + pulse * 0.4})`;
    ctx.lineWidth = Math.max(1, 1.3 * scale);
    ctx.stroke();

    // Hot tip.
    ctx.beginPath();
    ctx.arc(sx + w / 2, groundY - h + 2, 2.2 * scale, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 255, 255, ${0.5 + pulse * 0.5})`;
    ctx.fill();
  }

  private drawPit(
    ctx: CanvasRenderingContext2D,
    sx: number,
    ex: number,
    groundY: number,
    height: number,
    pulse: number,
  ): void {
    const w = Math.max(2, ex - sx);
    const grad = ctx.createLinearGradient(0, groundY, 0, height);
    grad.addColorStop(0, '#03040a');
    grad.addColorStop(1, '#000000');
    ctx.fillStyle = grad;
    ctx.fillRect(sx, groundY - 1, w, height - groundY + 1);

    ctx.fillStyle = `rgba(255, 45, 120, ${0.6 + pulse * 0.3})`;
    ctx.fillRect(sx - 1, groundY - 1, 2, 12);
    ctx.fillRect(ex - 1, groundY - 1, 2, 12);

    // Warning hatching inside the first metres of the void.
    ctx.strokeStyle = `rgba(255, 45, 120, ${0.18 + pulse * 0.12})`;
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const y = groundY + 14 + i * 12;
      ctx.beginPath();
      ctx.moveTo(sx + 2, y);
      ctx.lineTo(ex - 2, y - 14);
      ctx.stroke();
    }
    void PIT_KILL_DEPTH;
  }

  private drawFinish(
    ctx: CanvasRenderingContext2D,
    sx: number,
    groundY: number,
    scale: number,
    pulse: number,
  ): void {
    if (sx < -120 || sx > this.width + 400) return;
    const gateH = 180 * scale;
    const top = groundY - gateH;
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = `rgba(198, 255, 74, ${0.12 + pulse * 0.1})`;
    ctx.fillRect(sx - 24 * scale, top, 48 * scale, gateH);
    ctx.strokeStyle = `rgba(198, 255, 74, ${0.7 + pulse * 0.3})`;
    ctx.lineWidth = 2;
    ctx.strokeRect(sx - 24 * scale, top, 48 * scale, gateH);

    // Checker pattern.
    const cell = 8 * scale;
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 3; col++) {
        if ((row + col) % 2 !== 0) continue;
        ctx.fillStyle = `rgba(198, 255, 74, ${0.35 + pulse * 0.2})`;
        ctx.fillRect(
          sx - 24 * scale + col * cell * 2,
          top + row * cell * 2,
          cell * 2,
          cell * 2,
        );
      }
    }

    ctx.fillStyle = '#eaffc0';
    ctx.font = `700 ${Math.round(12 * scale)}px 'Segoe UI', system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('FINISH', sx, top - 10 * scale);
    ctx.restore();
  }

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    player: PlayerState,
    camX: number,
    scale: number,
    groundY: number,
    status: string,
    pulse: number,
  ): void {
    const cx = (player.x + player.size / 2 - camX) * scale;
    const cy = groundY + (player.y - player.size / 2) * scale;
    const size = player.size * scale;
    const rot = ((player.rotation % 360) * Math.PI) / 180;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);

    // Glow.
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 1.4);
    glow.addColorStop(0, `rgba(56, 232, 255, ${0.28 + pulse * 0.15})`);
    glow.addColorStop(1, 'rgba(56, 232, 255, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(-size * 1.6, -size * 1.6, size * 3.2, size * 3.2);

    const body = ctx.createLinearGradient(-size / 2, -size / 2, size / 2, size / 2);
    body.addColorStop(0, '#f2ffff');
    body.addColorStop(0.35, '#38e8ff');
    body.addColorStop(0.75, '#8b5cff');
    body.addColorStop(1, '#5b2bd6');
    ctx.fillStyle = body;
    this.roundRect(ctx, -size / 2, -size / 2, size, size, size * 0.22);
    ctx.fill();

    ctx.strokeStyle = `rgba(240, 255, 255, ${0.8 + pulse * 0.2})`;
    ctx.lineWidth = Math.max(1, size * 0.05);
    ctx.stroke();

    // Core.
    ctx.fillStyle = 'rgba(5, 6, 13, 0.55)';
    this.roundRect(ctx, -size * 0.22, -size * 0.22, size * 0.44, size * 0.44, size * 0.1);
    ctx.fill();
    ctx.fillStyle = `rgba(198, 255, 74, ${0.65 + pulse * 0.35})`;
    this.roundRect(ctx, -size * 0.1, -size * 0.1, size * 0.2, size * 0.2, size * 0.04);
    ctx.fill();

    ctx.restore();
    void status;
  }

  private drawTrail(
    ctx: CanvasRenderingContext2D,
    camX: number,
    scale: number,
    groundY: number,
    player: PlayerState,
  ): void {
    for (let i = this.trail.length - 1; i >= 1; i--) {
      const t = this.trail[i];
      const alpha = Math.max(0, t.life) * 0.16;
      if (alpha <= 0.01) continue;
      const cx = (t.x + player.size / 2 - camX) * scale;
      const cy = groundY + (t.y - player.size / 2) * scale;
      const s = player.size * scale * (0.5 + 0.4 * (1 - i / this.trail.length));
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(((t.rot % 360) * Math.PI) / 180);
      ctx.fillStyle = `rgba(56, 232, 255, ${alpha})`;
      ctx.fillRect(-s / 2, -s / 2, s, s);
      ctx.restore();
    }
  }

  private drawParticles(
    ctx: CanvasRenderingContext2D,
    camX: number,
    groundY: number,
    scale: number,
  ): void {
    for (const p of this.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      const sx = (p.x - camX) * scale;
      const sy = groundY + p.y * scale;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(p.spin);
      ctx.fillRect((-p.size / 2) * scale, (-p.size / 2) * scale, p.size * scale, p.size * scale);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  private drawBeatRuler(
    ctx: CanvasRenderingContext2D,
    camX: number,
    scale: number,
    groundY: number,
    level: CompiledLevel,
    pulse: number,
  ): void {
    const beatPx = level.beatPx;
    const first = Math.floor(camX / beatPx) - 1;
    const last = Math.ceil((camX + this.width / scale) / beatPx) + 1;
    ctx.save();
    ctx.font = `600 ${Math.round(9 * scale)}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    for (let b = first; b <= last; b++) {
      const x = (b * beatPx - camX) * scale;
      const strong = b % 4 === 0;
      ctx.strokeStyle = strong
        ? `rgba(198, 255, 74, ${0.5 + pulse * 0.4})`
        : 'rgba(198, 255, 74, 0.16)';
      ctx.lineWidth = strong ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(x, 32);
      ctx.lineTo(x, groundY);
      ctx.stroke();
      if (strong) {
        ctx.fillStyle = 'rgba(198, 255, 74, 0.8)';
        ctx.fillText(String(b), x, 26);
      }
    }
    ctx.restore();
  }

  private drawScanlines(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
  ): void {
    if (!this.vignetteGrad) {
      const vignette = ctx.createRadialGradient(
        width / 2,
        height / 2,
        Math.min(width, height) * 0.35,
        width / 2,
        height / 2,
        Math.max(width, height) * 0.75,
      );
      vignette.addColorStop(0, 'rgba(0,0,0,0)');
      vignette.addColorStop(1, 'rgba(0,0,0,0.55)');
      this.vignetteGrad = vignette;
    }
    ctx.fillStyle = this.vignetteGrad;
    ctx.fillRect(0, 0, width, height);
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    const radius = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }
}
