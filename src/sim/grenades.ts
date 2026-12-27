import { GRENADE } from '../config/weapons.ts';
import type { ShotWorld, Vec3 } from './shotWorld.ts';

export interface LiveGrenade {
  readonly id: number;
  at: Vec3;
  velocity: Vec3;
  /** Seconds until it goes off. */
  fuse: number;
  resting: boolean;
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Moves a grenade for one tick along its real path, so it cannot pass through a thin fence. Returns the speed of the hardest bounce. */
export function moveGrenade(g: LiveGrenade, world: ShotWorld, dt: number): number {
  g.fuse -= dt;
  if (g.resting) return 0;
  g.velocity[1] -= GRENADE.gravity * dt;
  let left = dt;
  let hardest = 0;
  for (let bounce = 0; bounce < 4 && left > 0; bounce++) {
    const speed = Math.hypot(...g.velocity);
    if (speed < 1e-6) break;
    const dir: Vec3 = [g.velocity[0] / speed, g.velocity[1] / speed, g.velocity[2] / speed];
    const hit = world.raycast(g.at, dir, speed * left + GRENADE.size);
    const travel = hit ? Math.max(0, hit.distance - GRENADE.size) : speed * left;
    for (let i = 0; i < 3; i++) g.at[i]! += dir[i]! * travel;
    if (!hit) break;
    left -= travel / speed;
    // The part of the speed into the surface turns around, the part along it is slowed by rubbing.
    const into = dot(g.velocity, hit.normal);
    hardest = Math.max(hardest, -into);
    for (let i = 0; i < 3; i++) {
      const straight = into * hit.normal[i]!;
      g.velocity[i] = (g.velocity[i]! - straight) * GRENADE.slide - straight * GRENADE.bounce;
      g.at[i]! += hit.normal[i]! * 1e-3;
    }
    if (hit.normal[1] > 0.7 && Math.hypot(...g.velocity) < GRENADE.rest) {
      g.velocity = [0, 0, 0];
      g.resting = true;
      break;
    }
  }
  return hardest;
}
