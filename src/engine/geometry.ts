/** Small, dependency-free geometry helpers used by the hit detection. */

export interface Aabb {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface Tri {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  cx: number;
  cy: number;
}

const EPS = 1e-7;

function projectAabb(rect: Aabb, nx: number, ny: number): [number, number] {
  const cx = (rect.left + rect.right) / 2;
  const cy = (rect.top + rect.bottom) / 2;
  const hx = (rect.right - rect.left) / 2;
  const hy = (rect.bottom - rect.top) / 2;
  const center = cx * nx + cy * ny;
  const radius = Math.abs(nx) * hx + Math.abs(ny) * hy;
  return [center - radius, center + radius];
}

function projectTri(tri: Tri, nx: number, ny: number): [number, number] {
  const a = tri.ax * nx + tri.ay * ny;
  const b = tri.bx * nx + tri.by * ny;
  const c = tri.cx * nx + tri.cy * ny;
  return [Math.min(a, b, c), Math.max(a, b, c)];
}

function separated(a: [number, number], b: [number, number]): boolean {
  return a[1] < b[0] - EPS || b[1] < a[0] - EPS;
}

function edgeNormal(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): [number, number] {
  // Edge direction -> outward normal (sign does not matter for SAT).
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  return [-dy / len, dx / len];
}

/**
 * Separating Axis Theorem test between an axis-aligned box and a triangle.
 * Axes: the two box axes plus the two slanted triangle edges.
 */
export function aabbTriOverlap(rect: Aabb, tri: Tri): boolean {
  const axes: Array<[number, number]> = [
    [1, 0],
    [0, 1],
    edgeNormal(tri.ax, tri.ay, tri.bx, tri.by),
    edgeNormal(tri.bx, tri.by, tri.cx, tri.cy),
    edgeNormal(tri.cx, tri.cy, tri.ax, tri.ay),
  ];
  for (const [nx, ny] of axes) {
    if (separated(projectAabb(rect, nx, ny), projectTri(tri, nx, ny))) {
      return false;
    }
  }
  return true;
}

export function rectsOverlap(a: Aabb, b: Aabb): boolean {
  return (
    a.right > b.left + EPS &&
    a.left < b.right - EPS &&
    a.bottom > b.top + EPS &&
    a.top < b.bottom - EPS
  );
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Deterministic pseudo-random in [0,1) from an integer seed (visuals only). */
export function hash01(seed: number): number {
  let x = seed | 0;
  x = (x ^ 61) ^ (x >>> 16);
  x = x + (x << 3);
  x = x ^ (x >>> 4);
  x = Math.imul(x, 0x27d4eb2d);
  x = x ^ (x >>> 15);
  return ((x >>> 0) % 100000) / 100000;
}
