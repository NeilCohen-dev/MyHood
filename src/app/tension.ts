import { HEALTH } from '../config/health.ts';
import { TENSION } from '../config/music.ts';
import type { Simulation } from '../sim/simulation.ts';

/** How frightening things are now, 0 to 1. Silent before the first wave and after death. */
export function tension({ horde, player, health, deadFor }: Pick<Simulation, 'horde' | 'player' | 'health' | 'deadFor'>): number {
  if (!horde || horde.wave === 0 || deadFor > 0) return 0;
  if (horde.calm > 0) return TENSION.calm;
  const near = horde.zombies.filter((z) => z.deadFor === 0 && Math.hypot(z.x - player.x, z.z - player.z) < TENSION.near).length;
  const sum = TENSION.wave + TENSION.later * Math.min(1, horde.wave / TENSION.waves) + TENSION.close * Math.min(1, near / TENSION.crowd) + TENSION.wounded * (1 - health.value / HEALTH.full);
  return Math.min(1, horde.boss ? Math.max(TENSION.boss, sum) : sum);
}
