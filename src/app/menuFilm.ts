import { MENU_FILM } from '../config/menu.ts';
import { depthInside, positionHash } from '../map/geometry.ts';
import { groundHeight } from '../map/terrain.ts';
import type { GameMap, Point } from '../map/types.ts';
import { CollisionWorld } from '../sim/collision.ts';
import type { Zombie } from '../sim/horde.ts';

interface Shot { from: Point; yaw: number; zombies: Zombie[] }
export interface FilmFrame { x: number; y: number; z: number; yaw: number; pitch: number; zombies: readonly Zombie[]; /** 0 is black. */ light: number }

/** Whether the camera can ride there without going through a parked car or a tree. */
function clear(world: CollisionWorld, from: Point, to: Point): boolean {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  for (let d = 0; d <= MENU_FILM.ride * MENU_FILM.seconds; d += 0.8) {
    if (!world.isFree(from[0] + ((to[0] - from[0]) / length) * d, from[1] + ((to[1] - from[1]) / length) * d, 0.75)) return false;
  }
  return true;
}

/** Plans rides along the longest straight streets of any map, and tells what each moment looks like. */
export class MenuFilm {
  private readonly shots: Shot[];
  private readonly map: GameMap;

  constructor(map: GameMap) {
    this.map = map;
    const world = new CollisionWorld(map);
    const need = MENU_FILM.ahead[1];
    const rides = map.roads.filter((r) => r.kind !== 'path').flatMap((road) => road.points.slice(1).flatMap((b, i) => {
      const a = road.points[i]!;
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [[a, b], [b, a]].map(([from, to]) => ({ from: from!, to: to!, length }));
    })).filter(({ from, to }) => depthInside(...from, map.boundary) > 4 && depthInside(...to, map.boundary) > 4)
      .sort((a, b) => Math.min(b.length, need) - Math.min(a.length, need) || positionHash(...a.from) - positionHash(...b.from));
    const chosen: typeof rides = [];
    for (const ride of rides) {
      if (chosen.length === MENU_FILM.shots) break;
      // Not the same place twice.
      if (!clear(world, ride.from, ride.to)) continue;
      if (chosen.every((c) => Math.hypot(c.from[0] - ride.from[0], c.from[1] - ride.from[1]) > 45)) chosen.push(ride);
    }
    this.shots = (chosen.length ? chosen : [{ from: map.spawn, to: [map.spawn[0], map.spawn[1] - 1] as Point, length: 1 }]).map(({ from, to }, n) => {
      const yaw = Math.atan2(from[0] - to[0], from[1] - to[1]);
      return { from, yaw, zombies: this.place(world, from, yaw, n) };
    });
  }

  at(seconds: number): FilmFrame {
    const { shots } = this;
    const n = Math.floor(seconds / MENU_FILM.seconds) % shots.length;
    const t = seconds % MENU_FILM.seconds;
    const { from, yaw, zombies } = shots[n]!;
    const x = from[0] - Math.sin(yaw) * MENU_FILM.ride * t;
    const z = from[1] - Math.cos(yaw) * MENU_FILM.ride * t;
    const [low, high] = n % 2 ? [MENU_FILM.height[1], MENU_FILM.height[0]] : MENU_FILM.height;
    return {
      x, z, y: groundHeight(this.map.hills, x, z) + low + (high - low) * (t / MENU_FILM.seconds),
      yaw: yaw + Math.sin(seconds * 0.21) * 0.07, pitch: MENU_FILM.pitch,
      zombies: zombies.map((o) => {
        const [zx, zz] = [o.x + o.vx * t, o.z + o.vz * t];
        return { ...o, x: zx, z: zz, y: groundHeight(this.map.hills, zx, zz) };
      }),
      light: Math.min(1, t / MENU_FILM.fade, (MENU_FILM.seconds - t) / MENU_FILM.fade),
    };
  }

  /** Zombies on the street ahead, all walking towards the camera. */
  private place(world: CollisionWorld, from: Point, yaw: number, shot: number): Zombie[] {
    const found: Zombie[] = [];
    for (let i = 0; found.length < MENU_FILM.zombies && i < MENU_FILM.zombies * 6; i++) {
      const [a, b, c] = [positionHash(i * 3.1 + shot, 7), positionHash(i * 5.7, shot + 11), positionHash(shot + 5, i * 2.3)];
      const ahead = MENU_FILM.ahead[0] + (MENU_FILM.ahead[1] - MENU_FILM.ahead[0]) * a;
      const aside = (b * 2 - 1) * MENU_FILM.aside;
      const x = from[0] - Math.sin(yaw) * ahead + Math.cos(yaw) * aside;
      const z = from[1] - Math.cos(yaw) * ahead - Math.sin(yaw) * aside;
      if (!world.isFree(x, z, 0.5) || found.some((o) => Math.hypot(o.x - x, o.z - z) < 1.1)) continue;
      const speed = MENU_FILM.walk[0] + (MENU_FILM.walk[1] - MENU_FILM.walk[0]) * c;
      found.push({
        id: shot * 100 + i, x, y: 0, z, yaw: yaw + Math.PI + (c - 0.5) * 0.4, vx: Math.sin(yaw) * speed, vz: Math.cos(yaw) * speed, speed, crouch: 0, health: 1, strike: null, deadFor: 0, corpse: null, breed: 'walker', size: 1, fullHealth: 1, fuse: null,
      });
    }
    return found;
  }
}
