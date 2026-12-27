import { GRENADE, GUNS, PICKUP, type WeaponId } from '../config/weapons.ts';
import { groundHeight } from '../map/terrain.ts';
import type { GameMap } from '../map/types.ts';
import type { Arsenal } from './arsenal.ts';

/** A weapon lying in the world. */
export interface Pickup {
  readonly id: number;
  readonly weapon: WeaponId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  /** Rounds in the gun and beside it, or the number of grenades. */
  magazine: number;
  reserve: number;
  /** Seconds until it is back in its place; 0 while it lies there. */
  away: number;
  /** Seconds a weapon that was put down stays; null for the ones that belong to the map. */
  stays: number | null;
}

const full = (weapon: WeaponId) => (weapon === 'grenade' ? { magazine: 0, reserve: 2 } : { magazine: GUNS[weapon].magazine, reserve: GUNS[weapon].reserve });

export class Pickups {
  readonly all: Pickup[];
  private nextId: number;

  constructor(map: GameMap) {
    this.all = map.weapons.map(({ kind, at: [x, z], yaw, up }, id) =>
      ({ id, weapon: kind, x, y: groundHeight(map.hills, x, z) + up, z, yaw, ...full(kind), away: 0, stays: null }));
    this.nextId = this.all.length;
  }

  step(dt: number): void {
    for (let i = this.all.length - 1; i >= 0; i--) {
      const p = this.all[i]!;
      if (p.away > 0 && (p.away -= dt) <= 0) Object.assign(p, full(p.weapon), { away: 0 });
      if (p.stays !== null && (p.stays -= dt) <= 0) this.all.splice(i, 1);
    }
  }

  /** The closest weapon in reach that `visible` allows. */
  nearest(x: number, y: number, z: number, visible: (p: Pickup) => boolean): Pickup | null {
    let best: Pickup | null = null;
    let gap: number = PICKUP.reach;
    for (const p of this.all) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (p.away > 0 || d >= gap || Math.abs(p.y - y) > 2 || !visible(p)) continue;
      gap = d;
      best = p;
    }
    return best;
  }

  /** Moves a weapon from the world to the player. A gun that no longer fits is put down in its place. False when the player has no room for it. */
  take(p: Pickup, arsenal: Arsenal, at: { x: number; y: number; z: number; yaw: number }): boolean {
    if (p.weapon === 'grenade') {
      const taken = arsenal.addGrenades(p.reserve);
      if (taken === 0) return false;
      p.reserve -= taken;
      if (p.reserve === 0) this.remove(p);
      return true;
    }
    if (arsenal[GUNS[p.weapon].slot]?.gun === p.weapon) {
      if (arsenal.addRounds(p.weapon, p.magazine + p.reserve) === 0) return false;
      this.remove(p);
      return true;
    }
    const old = arsenal.take({ gun: p.weapon, magazine: p.magazine, reserve: p.reserve });
    this.remove(p);
    if (old) this.drop({ weapon: old.gun, magazine: old.magazine, reserve: old.reserve }, at);
    return true;
  }

  private drop(what: Pick<Pickup, 'weapon' | 'magazine' | 'reserve'>, { x, y, z, yaw }: { x: number; y: number; z: number; yaw: number }): void {
    const dropped = this.all.filter((p) => p.stays !== null);
    if (dropped.length >= PICKUP.maxDropped) this.all.splice(this.all.indexOf(dropped[0]!), 1);
    this.all.push({ ...what, id: this.nextId++, x, y, z, yaw: yaw + 1.2, away: 0, stays: PICKUP.dropStays });
  }

  private remove(p: Pickup): void {
    if (p.stays === null) p.away = PICKUP.returnAfter;
    else this.all.splice(this.all.indexOf(p), 1);
  }
}

/** Room for a weapon, so the screen can say why R does nothing. */
export function hasRoom(p: Pickup, arsenal: Arsenal): boolean {
  if (p.weapon === 'grenade') return arsenal.grenades < GRENADE.carry;
  const mine = arsenal[GUNS[p.weapon].slot];
  return mine?.gun !== p.weapon || mine.reserve < GUNS[p.weapon].maxReserve;
}
