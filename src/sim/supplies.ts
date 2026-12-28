import { SUPPLIES, type SupplyKind } from '../config/supplies.ts';
import { positionHash } from '../map/geometry.ts';
import type { GameMap } from '../map/types.ts';
import type { CollisionWorld } from './collision.ts';

/** Something on the ground that helps whoever walks over it. */
export interface Supply {
  readonly id: number;
  readonly kind: SupplyKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Seconds until it is back; 0 while it lies there. */
  away: number;
  /** Seconds it stays; null for what belongs to the map. */
  stays: number | null;
}

export class Supplies {
  readonly all: Supply[];
  private nextId: number;
  private readonly ground: (x: number, z: number) => number;

  constructor(map: GameMap, world: CollisionWorld, ground: (x: number, z: number) => number) {
    this.ground = ground;
    this.all = places(map, world).map(([x, z], id) => ({ id, kind: 'medkit', x, y: ground(x, z), z, away: 0, stays: null }));
    this.nextId = this.all.length;
  }

  step(dt: number): void {
    for (let i = this.all.length - 1; i >= 0; i--) {
      const s = this.all[i]!;
      if (s.away > 0) s.away = Math.max(0, s.away - dt);
      if (s.stays !== null && (s.stays -= dt) <= 0) this.all.splice(i, 1);
    }
  }

  drop(kind: SupplyKind, x: number, z: number): void {
    this.all.push({ id: this.nextId++, kind, x, y: this.ground(x, z), z, away: 0, stays: SUPPLIES.bonus.stays });
  }

  /** Takes everything in reach that `wants` agrees to. */
  collect(x: number, z: number, reach: number, wants: (kind: SupplyKind) => boolean): SupplyKind[] {
    const found = this.all.filter((s) => s.away === 0 && Math.hypot(s.x - x, s.z - z) < reach && wants(s.kind));
    for (const s of found) {
      if (s.stays === null) s.away = SUPPLIES.medkit.returnAfter;
      else this.all.splice(this.all.indexOf(s), 1);
    }
    return found.map((s) => s.kind);
  }
}

/** First-aid kits stand beside street lamps, well apart from each other. The first is near the start. */
function places(map: GameMap, world: CollisionWorld): [x: number, z: number][] {
  const { apart, most } = SUPPLIES.medkit;
  const chosen: [number, number][] = [];
  const near = ([x, z]: readonly [number, number]) => Math.hypot(x - map.spawn[0], z - map.spawn[1]);
  const lamps = [...map.lamps].sort((a, b) => positionHash(...a) - positionHash(...b));
  const first = lamps.filter((l) => near(l) > 12).sort((a, b) => near(a) - near(b))[0];
  for (const [x, z] of first ? [first, ...lamps] : lamps) {
    if (chosen.length === most) break;
    const spot = [[0.75, 0], [-0.75, 0], [0, 0.75], [0, -0.75]].map(([dx, dz]): [number, number] => [x + dx!, z + dz!]).find(([a, b]) => world.isFree(a, b, 0.45));
    if (spot && chosen.every(([a, b]) => Math.hypot(a - spot[0], b - spot[1]) > apart)) chosen.push(spot);
  }
  return chosen;
}
