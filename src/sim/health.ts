import { CRASH, HEALTH } from '../config/health.ts';
import { GRENADE, GUNS, type GunId } from '../config/weapons.ts';

export type HurtCause = 'bullet' | 'blast' | 'crash' | 'maul' | 'burst' | 'fire';
/** How strong an explosion is where it goes off, and how far it reaches. */
export interface Blast { damage: number; radius: number }

/** What a player has left. Whoever is dead stays dead. */
export class Health {
  private left: number = HEALTH.full;
  private last: HurtCause | null = null;

  get value(): number {
    return this.left;
  }

  get dead(): boolean {
    return this.left <= 0;
  }

  /** What killed the player; null while alive. */
  get killedBy(): HurtCause | null {
    return this.dead ? this.last : null;
  }

  heal(amount: number): void {
    if (!this.dead && amount > 0) this.left = Math.min(HEALTH.full, this.left + amount);
  }

  /** Returns how much was really lost. */
  hurt(amount: number, cause: HurtCause): number {
    if (this.dead || !(amount > 0)) return 0; // also refuses NaN
    const lost = Math.min(this.left, amount);
    this.left -= lost;
    this.last = cause;
    return lost;
  }
}

export function crashDamage(speedLost: number): number {
  return Math.max(0, (speedLost - CRASH.safe) / (CRASH.fatal - CRASH.safe)) * HEALTH.full;
}

/** Strongest where it goes off, nothing at the edge. */
export function blastDamage(distance: number, { damage, radius }: Blast = GRENADE): number {
  return damage * Math.max(0, 1 - distance / radius);
}

/** Whole up to `fullDamage`, half at the end of the range. */
export function bulletDamage(gun: GunId, distance: number): number {
  const { damage, fullDamage, range } = GUNS[gun];
  return damage * (1 - 0.5 * Math.min(1, Math.max(0, (distance - fullDamage) / (range - fullDamage))));
}
