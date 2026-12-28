import { CORPSE } from '../config/corpse.ts';
import type { CollisionWorld } from './collision.ts';
import type { Vec3 } from './shotWorld.ts';

/**
 * A body that no longer stands: a stick that falls, flies, bounces and comes to rest.
 * `tilt` is how far it leans back from upright; a quarter turn lies on its back, minus a quarter on its face.
 */
export interface Corpse {
  /** The middle of the body. */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Which way it faced. */
  yaw: number;
  /** Compared to an ordinary person. */
  size: number;
  tilt: number;
  spin: number;
  /** `topples` with the feet in place, is `loose`, or `rests`. */
  state: 'topples' | 'loose' | 'rests';
  time: number;
}

/** Someone standing at `feet` dies. */
export const fallDown = (feet: { x: number; y: number; z: number; yaw: number; size: number }): Corpse =>
  ({ x: feet.x, y: feet.y + CORPSE.middle * feet.size, z: feet.z, vx: 0, vy: 0, vz: 0, yaw: feet.yaw, size: feet.size, tilt: 0, spin: 0, state: 'topples', time: 0 });

/** From the feet towards the head. */
export const axisOf = ({ yaw, tilt }: Pick<Corpse, 'yaw' | 'tilt'>): Vec3 => [Math.sin(yaw) * Math.sin(tilt), Math.cos(tilt), Math.cos(yaw) * Math.sin(tilt)];

export function feetOf(c: Corpse): Vec3 {
  const [ax, ay, az] = axisOf(c);
  const half = CORPSE.middle * c.size;
  return [c.x - ax * half, c.y - ay * half, c.z - az * half];
}

export function throwBody(c: Corpse, vx: number, vy: number, vz: number, spin: number): void {
  c.state = 'loose';
  const hard = Math.max(1, Math.hypot(vx, vy, vz) / CORPSE.fastest);
  [c.vx, c.vy, c.vz] = [vx / hard, vy / hard, vz / hard];
  c.spin = spin;
}

/** A bullet lifts the body a little, most at the end where it lands. Pellets add up, but only so far. */
export function shootBody(c: Corpse, at: Vec3, dir: Vec3, damage: number): void {
  const { up, upByDamage, most, along, turn } = CORPSE.shot;
  const lift = Math.min(most, Math.max(0, c.vy) + up + damage * upByDamage) - Math.max(0, c.vy);
  const [ax, ay, az] = axisOf(c);
  const end = (at[0] - c.x) * ax + (at[1] - c.y) * ay + (at[2] - c.z) * az;
  const push = along * Math.min(1, damage / 30);
  throwBody(c, c.vx + dir[0] * push, Math.max(0, c.vy) + lift, c.vz + dir[2] * push, c.spin - Math.sin(c.tilt) * end * lift * turn);
}

/** Where a bullet meets the body (a stick with round ends), or null. */
export function hitCorpse(from: Vec3, dir: Vec3, c: Corpse, range: number): number | null {
  const axis = axisOf(c);
  const [half, thick] = [CORPSE.half * c.size, CORPSE.thick * c.size];
  // Closest approach of the ray to a few points along the body; cheap, and exact enough for something this thick.
  let best: number | null = null;
  for (let i = -4; i <= 4; i++) {
    const s = (i / 4) * (half - thick / 2);
    const to = [c.x + axis[0] * s - from[0], c.y + axis[1] * s - from[1], c.z + axis[2] * s - from[2]] as const;
    const along = to[0] * dir[0] + to[1] * dir[1] + to[2] * dir[2];
    const inside = thick ** 2 - (to[0] ** 2 + to[1] ** 2 + to[2] ** 2 - along ** 2);
    if (inside < 0) continue;
    const distance = along - Math.sqrt(inside);
    if (distance >= 0 && distance <= Math.min(range, best ?? Infinity)) best = distance;
  }
  return best;
}

/** One tick. Returns how hard the body met the ground, 0 for not at all. */
export function stepCorpse(c: Corpse, world: CollisionWorld, ground: (x: number, z: number) => number, dt: number): number {
  if (c.state === 'rests') return 0;
  const [middle, half, lies] = [CORPSE.middle * c.size, CORPSE.half * c.size, CORPSE.lies * c.size];
  if (c.state === 'topples') {
    const [fx, , fz] = feetOf(c);
    c.time += dt;
    const t = Math.min(1, c.time / CORPSE.topple);
    const before = c.tilt;
    c.tilt = (Math.PI / 2) * t * t * (3 - 2 * t);
    c.spin = (c.tilt - before) / dt;
    const [ax, ay, az] = axisOf(c);
    [c.x, c.z] = [fx + ax * middle, fz + az * middle];
    c.y = ground(c.x, c.z) + Math.max(lies, ay * middle);
    if (t < 1) return 0;
    c.spin = 0;
    // Whoever fell against a wall slides off it.
    c.state = world.isFree(c.x, c.z, CORPSE.thick) ? 'rests' : 'loose';
    return CORPSE.heard;
  }

  c.vy -= CORPSE.gravity * dt;
  const drag = Math.exp(-CORPSE.drag * dt);
  c.vx *= drag;
  c.vz *= drag;
  c.tilt += c.spin * dt;
  c.y += c.vy * dt;
  // Short steps, so that nobody flies through a wall.
  const steps = Math.max(1, Math.ceil((Math.hypot(c.vx, c.vz) * dt) / (CORPSE.thick * 0.6)));
  for (let i = 0; i < steps; i++) {
    const [wantX, wantZ] = [c.x + (c.vx * dt) / steps, c.z + (c.vz * dt) / steps];
    const [x, z] = world.resolve(wantX, wantZ, CORPSE.thick, [c.x, c.z]);
    const [nx, nz] = [x - wantX, z - wantZ];
    const pushed = Math.hypot(nx, nz);
    [c.x, c.z] = [x, z];
    if (pushed < 1e-6) continue;
    // Bounces off the wall a little.
    const into = Math.min(0, (c.vx * nx + c.vz * nz) / pushed);
    c.vx -= ((nx / pushed) * into) * 1.25;
    c.vz -= ((nz / pushed) * into) * 1.25;
  }

  const floor = ground(c.x, c.z) + lies + Math.abs(Math.cos(c.tilt)) * (half - lies);
  if (c.y > floor) return 0;
  const blow = Math.max(0, -c.vy);
  c.y = floor;
  if (blow > 0.9) {
    c.vy = blow * CORPSE.bounce;
    c.vx *= CORPSE.slide;
    c.vz *= CORPSE.slide;
    c.spin *= 0.6;
  } else c.vy = 0;
  const rub = Math.exp(-CORPSE.friction * dt);
  c.vx *= rub;
  c.vz *= rub;
  // The end that touches the ground turns the body until it lies flat.
  const flat = Math.PI / 2 + Math.round((c.tilt - Math.PI / 2) / Math.PI) * Math.PI;
  c.spin += ((flat - c.tilt) * CORPSE.settle - c.spin * CORPSE.calm) * dt;
  if (c.vy === 0 && Math.hypot(c.vx, c.vz) < 0.08 && Math.abs(c.spin) < 0.1 && Math.abs(flat - c.tilt) < 0.03) {
    [c.vx, c.vz, c.spin, c.tilt, c.state] = [0, 0, 0, flat, 'rests'];
    c.y = ground(c.x, c.z) + lies;
  }
  return blow;
}
