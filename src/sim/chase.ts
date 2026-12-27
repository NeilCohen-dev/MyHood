import { CHASE } from '../config/chase.ts';
import type { Vec3 } from './shotWorld.ts';

/** How far a ray gets before it meets something, at most `max`. */
type Reach = (from: Vec3, dir: Vec3, max: number) => number;

export const lookDirection = (yaw: number, pitch: number): Vec3 => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];

/**
 * Where the view hangs when it is not in the player's eyes: `pivot` beside the head, and `camera` straight behind it.
 * The crosshair lies on the line from one through the other, however close a wall pushes the camera.
 */
export function chaseView(eye: Vec3, yaw: number, pitch: number, aim: number, reach: Reach): { pivot: Vec3; camera: Vec3; back: number } {
  const mix = (a: number, b: number) => a + (b - a) * aim;
  const [side, up, back] = [mix(CHASE.side, CHASE.aiming.side), mix(CHASE.up, CHASE.aiming.up), mix(CHASE.back, CHASE.aiming.back)];
  const pivot = go(eye, [Math.cos(yaw) * side, up, -Math.sin(yaw) * side], reach);
  const [dx, dy, dz] = lookDirection(yaw, pitch);
  const camera = go(pivot, [-dx * back, -dy * back, -dz * back], reach);
  return { pivot, camera, back: Math.hypot(camera[0] - pivot[0], camera[1] - pivot[1], camera[2] - pivot[2]) };
}

/** Moves a point by `by`, or up to a short gap before whatever is in the way. */
function go(from: Vec3, by: Vec3, reach: Reach): Vec3 {
  const length = Math.hypot(...by);
  const dir: Vec3 = [by[0] / length, by[1] / length, by[2] / length];
  const free = Math.min(length, Math.max(0, reach(from, dir, length + CHASE.gap) - CHASE.gap));
  return [from[0] + dir[0] * free, from[1] + dir[1] * free, from[2] + dir[2] * free];
}

/** How far the view has moved into the player's eye: 0 is outside, 1 is inside. */
export function closeness(firstPerson: boolean, scope: boolean, aim: number): number {
  if (firstPerson) return 1;
  if (!scope) return 0;
  const [from, to] = CHASE.scope;
  const t = Math.min(1, Math.max(0, (aim - from) / (to - from)));
  return t * t * (3 - 2 * t);
}
