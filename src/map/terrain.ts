import type { Hill, Point } from './types.ts';

/** Steepest rise of the profile below, for a hill one metre high and one metre in radius. */
export const STEEPEST = 1.54;

/** How far a point lies from the middle of a hill; 1 on its foot. */
function reachOn({ at, radii, yaw }: Hill, x: number, z: number): number {
  const [dx, dz] = [x - at[0], z - at[1]];
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
  return Math.hypot((dx * cos - dz * sin) / radii[0], (dx * sin + dz * cos) / radii[1]);
}

/** Height of the ground. The one answer for walking, driving and drawing; 0 away from hills. */
export function groundHeight(hills: readonly Hill[], x: number, z: number): number {
  let height = 0;
  for (const hill of hills) {
    const r = reachOn(hill, x, z);
    // Round on top and level at the foot, so there is no edge to stumble over.
    if (r < 1) height += hill.height * (1 - r * r) ** 2;
  }
  return height;
}

/** Which way is up on the slope, as a unit vector. */
export function groundNormal(hills: readonly Hill[], x: number, z: number): [x: number, y: number, z: number] {
  const e = 0.05;
  const dx = (groundHeight(hills, x + e, z) - groundHeight(hills, x - e, z)) / (2 * e);
  const dz = (groundHeight(hills, x, z + e) - groundHeight(hills, x, z - e)) / (2 * e);
  const length = Math.hypot(dx, 1, dz);
  return [-dx / length, 1 / length, -dz / length];
}

/** The point of a hill at `r` radii from its middle, in the direction `angle`. */
export function pointOnHill({ at, radii, yaw }: Hill, r: number, angle: number): Point {
  const [u, w] = [Math.cos(angle) * radii[0] * r, Math.sin(angle) * radii[1] * r];
  return [at[0] + u * Math.cos(yaw) + w * Math.sin(yaw), at[1] - u * Math.sin(yaw) + w * Math.cos(yaw)];
}
