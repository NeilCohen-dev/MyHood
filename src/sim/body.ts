import { BODY } from '../config/health.ts';
import { PLAYER } from '../config/gameConfig.ts';
import { throughCircle, type Vec3 } from './shotWorld.ts';

export type BodyPart = keyof typeof BODY.factor;
/** Feet, how far down the person crouches (0 to 1), and their size compared to an ordinary one. */
export interface Stance { x: number; y: number; z: number; crouch: number; size?: number }

export const eyeHeight = (crouch: number) => PLAYER.eyeHeight + (PLAYER.crouchEyeHeight - PLAYER.eyeHeight) * crouch;
const heightOf = (crouch: number) => eyeHeight(crouch) + BODY.crown;

/** Where a bullet meets a person, or null. */
export function hitBody(from: Vec3, dir: Vec3, at: Stance, range: number): { distance: number; part: BodyPart } | null {
  const { size = 1 } = at;
  const height = heightOf(at.crouch) * size;
  const [headRadius, radius] = [BODY.headRadius * size, BODY.radius * size];
  let best: { distance: number; part: BodyPart } | null = null;
  const take = (distance: number, part: BodyPart) => {
    if (distance >= 0 && distance <= range && (!best || distance < best.distance)) best = { distance, part };
  };

  const head: Vec3 = [at.x - from[0], at.y + height - headRadius - from[1], at.z - from[2]];
  const along = head[0] * dir[0] + head[1] * dir[1] + head[2] * dir[2];
  const inside = headRadius ** 2 - (head[0] ** 2 + head[1] ** 2 + head[2] ** 2 - along ** 2);
  if (inside >= 0) take(along - Math.sqrt(inside), 'head');

  const neck = at.y + height - headRadius * 2;
  const span = throughCircle(from, dir, [at.x, at.z], radius);
  if (span) {
    // The part of the ray that is between the feet and the neck.
    const reach = (y: number) => (y - from[1]) / dir[1];
    const level = Math.abs(dir[1]) < 1e-9;
    if (level && (from[1] < at.y || from[1] > neck)) return best;
    const [low, high] = level ? [-Infinity, Infinity] : [Math.min(reach(at.y), reach(neck)), Math.max(reach(at.y), reach(neck))];
    const [enter, leave] = [Math.max(0, span[0], low), Math.min(span[1], high)];
    if (enter <= leave) take(enter, from[1] + dir[1] * enter < at.y + height * BODY.legs ? 'legs' : 'body');
  }
  return best;
}

/** Points a blast has to see: head, chest and shins. */
export function bodyPoints({ x, y, z, crouch, size = 1 }: Stance): Vec3[] {
  const height = heightOf(crouch) * size;
  return [0.92, 0.6, 0.2].map((share) => [x, y + height * share, z]);
}
