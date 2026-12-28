import { FIXTURES } from '../config/fixtures.ts';
import { CAR, POST_RADIUS, TREE } from '../config/gameConfig.ts';
import { STREETSCAPE } from '../config/streetStyles.ts';
import { SOLID } from '../config/weapons.ts';
import { boundingBox, depthInside, orientedBox, pointInPolygon, signedArea } from '../map/geometry.ts';
import { groundHeight, groundNormal } from '../map/terrain.ts';
import type { Building, GameMap, Point } from '../map/types.ts';
import type { CarState } from './vehicle.ts';

export type Vec3 = [x: number, y: number, z: number];
export type Surface = 'wall' | 'metal' | 'wood' | 'ground' | 'roof';
export interface RayHit {
  distance: number;
  point: Vec3;
  /** Unit vector out of the surface. */
  normal: Vec3;
  surface: Surface;
  /** Number of the car that was hit, if it was one. */
  car?: number;
}

interface Solid {
  shape: { ring: readonly Point[] } | { centre: Point; radius: number };
  bottom: number;
  top: number;
  surface: Surface;
  /** Tiles that climb from the edge of the outline towards its middle. */
  tiled?: boolean;
}
interface Best { distance: number; normal: Vec3; surface: Surface; car?: number }

const CELL = 16;
const EPSILON = 1e-9;

/** Everything a bullet or a grenade can meet, with heights. Walking uses the flat CollisionWorld instead. */
export class ShotWorld {
  private readonly cells = new Map<number, Solid[]>();
  private readonly map: GameMap;
  private readonly cars: readonly CarState[];

  /** `cars` are read live, so a car that was moved is hit where it stands now. */
  constructor(map: GameMap, cars: readonly CarState[]) {
    this.map = map;
    this.cars = cars;
    const at = ([x, z]: Point) => groundHeight(map.hills, x, z);
    for (const b of map.buildings) this.insert(buildingSolid(b));
    for (const b of map.backdrop) this.insert(buildingSolid(b));
    for (const { from, to, height, kind } of map.barriers) {
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
      const middle: Point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
      const ring = orientedBox(middle, [(to[0] - from[0]) / length, (to[1] - from[1]) / length], length / 2, STREETSCAPE.barrierThickness / 2);
      this.insert({ shape: { ring }, bottom: at(middle), top: at(middle) + height, surface: kind === 'fieldStone' || kind === 'plaster' ? 'wall' : kind === 'hedge' ? 'wood' : 'metal' });
    }
    const post = (centre: Point, radius: number, height: number, surface: Surface) =>
      this.insert({ shape: { centre, radius }, bottom: at(centre), top: at(centre) + height, surface });
    for (const t of map.trees) post(t.at, TREE.trunkRadius, t.height * SOLID.trunk, 'wood');
    for (const p of map.powerLines.flat()) post(p, POST_RADIUS, SOLID.pole, 'wood');
    for (const p of map.lamps) post(p, POST_RADIUS, SOLID.lamp, 'metal');
    for (const { kind, at: spot, yaw } of map.fixtures) {
      const { size: [width, depth], posts, height, surface = 'metal' } = FIXTURES[kind];
      const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
      if (posts) for (const [px, pz] of posts) post([spot[0] + cos * px + sin * pz, spot[1] - sin * px + cos * pz], POST_RADIUS, height, surface);
      else this.insert({ shape: { ring: orientedBox(spot, [cos, -sin], width / 2, depth / 2) }, bottom: at(spot), top: at(spot) + height, surface });
    }
  }

  /** The first thing on the way from `from` in the unit direction `dir`. `skipCar` is the one the shooter sits in. */
  raycast(from: Vec3, dir: Vec3, maxDistance: number, skipCar: number | null = null): RayHit | null {
    const best: Best = { distance: maxDistance, normal: [0, 1, 0], surface: 'ground' };
    let found = this.meetGround(from, dir, best);
    this.cars.forEach((car, i) => {
      const [dx, dz] = [car.x - from[0], car.z - from[2]];
      const along = dx * dir[0] + dz * dir[2];
      if (i === skipCar || along < -3 || Math.abs(dx * dir[2] - dz * dir[0]) > 3 || along - 3 > best.distance) return;
      for (const solid of carSolids(car, groundHeight(this.map.hills, car.x, car.z))) found = meet(solid, from, dir, best, i) || found;
    });

    // Walks the grid cell by cell and stops at the first cell that ends behind a hit.
    const flat = Math.hypot(dir[0], dir[2]);
    let [cx, cz] = [Math.floor(from[0] / CELL), Math.floor(from[2] / CELL)];
    const next = (origin: number, step: number, cell: number) => (Math.abs(step) < EPSILON ? Infinity : ((cell + (step > 0 ? 1 : 0)) * CELL - origin) / step);
    for (let guard = 0; guard < 4000; guard++) {
      for (const solid of this.cells.get(key(cx, cz)) ?? []) found = meet(solid, from, dir, best) || found;
      const [tx, tz] = [next(from[0], dir[0], cx), next(from[2], dir[2], cz)];
      if (flat < EPSILON || Math.min(tx, tz) >= best.distance) break;
      if (tx < tz) cx += Math.sign(dir[0]);
      else cz += Math.sign(dir[2]);
    }
    if (!found) return null;
    const d = best.distance;
    return { distance: d, point: [from[0] + dir[0] * d, from[1] + dir[1] * d, from[2] + dir[2] * d], normal: best.normal, surface: best.surface, ...(best.car !== undefined && { car: best.car }) };
  }

  private meetGround(from: Vec3, dir: Vec3, best: Best): boolean {
    let found = false;
    if (dir[1] < -EPSILON && -from[1] / dir[1] < best.distance) {
      best.distance = Math.max(0, -from[1] / dir[1]);
      best.normal = [0, 1, 0];
      best.surface = 'ground';
      found = true;
    }
    for (const hill of this.map.hills) {
      const span = throughCircle(from, dir, hill.at, Math.max(...hill.radii));
      if (!span) continue;
      const above = (t: number) => from[1] + dir[1] * t - groundHeight(this.map.hills, from[0] + dir[0] * t, from[2] + dir[2] * t);
      const end = Math.min(span[1], best.distance);
      for (let t = Math.max(0, span[0]); t < end; t += 0.5) {
        if (above(Math.min(end, t + 0.5)) >= 0) continue;
        let [low, high] = [t, Math.min(end, t + 0.5)];
        for (let i = 0; i < 12; i++) {
          const middle = (low + high) / 2;
          if (above(middle) >= 0) low = middle;
          else high = middle;
        }
        best.distance = low;
        best.normal = groundNormal(this.map.hills, from[0] + dir[0] * low, from[2] + dir[2] * low);
        best.surface = 'ground';
        found = true;
        break;
      }
    }
    return found;
  }

  private insert(solid: Solid): void {
    const [xs, zs] = 'ring' in solid.shape
      ? [solid.shape.ring.map((p) => p[0]), solid.shape.ring.map((p) => p[1])]
      : [[solid.shape.centre[0] - solid.shape.radius, solid.shape.centre[0] + solid.shape.radius], [solid.shape.centre[1] - solid.shape.radius, solid.shape.centre[1] + solid.shape.radius]];
    for (let cx = Math.floor(Math.min(...xs) / CELL); cx <= Math.floor(Math.max(...xs) / CELL); cx++) {
      for (let cz = Math.floor(Math.min(...zs) / CELL); cz <= Math.floor(Math.max(...zs) / CELL); cz++) {
        const cell = this.cells.get(key(cx, cz));
        if (cell) cell.push(solid);
        else this.cells.set(key(cx, cz), [solid]);
      }
    }
  }
}

const key = (cx: number, cz: number) => (cx + 4096) * 8192 + cz + 4096;

function buildingSolid(b: Building): Solid {
  const box = boundingBox(b.footprint);
  const tiled = (b.roof === 'tiled' || b.roof === 'slate') && signedArea(b.footprint) >= box.halfLength * box.halfWidth * 4 * SOLID.roof.minFill;
  return { shape: { ring: b.footprint }, bottom: b.base, top: b.height + (b.roof === 'flat' || (b.roof !== 'metal' && b.roof !== 'eaves' && !tiled) ? SOLID.parapet : 0), surface: 'wall', tiled };
}

function carSolids(car: CarState, ground: number): Solid[] {
  const { width, bonnet, roof, cabin } = SOLID.car;
  const ahead: Point = [-Math.sin(car.yaw), -Math.cos(car.yaw)];
  const box = (length: number, wide: number, back: number, bottom: number, top: number): Solid =>
    ({ shape: { ring: orientedBox([car.x - ahead[0] * back, car.z - ahead[1] * back], ahead, length / 2, wide / 2) }, bottom: ground + bottom, top: ground + top, surface: 'metal' });
  return [box(CAR.length * 0.93, CAR.width * width, 0, 0, bonnet), box(cabin.length, cabin.width, cabin.back, bonnet, roof)];
}

/** Where a ray crosses an upright cylinder of endless height: in and out. */
export function throughCircle(from: Vec3, dir: Vec3, [cx, cz]: Point, radius: number): [number, number] | null {
  const a = dir[0] * dir[0] + dir[2] * dir[2];
  const [ox, oz] = [from[0] - cx, from[2] - cz];
  const c = ox * ox + oz * oz - radius * radius;
  if (a < EPSILON) return c < 0 ? [0, Infinity] : null;
  const half = ox * dir[0] + oz * dir[2];
  const root = half * half - a * c;
  if (root < 0) return null;
  const s = Math.sqrt(root);
  return (-half + s) / a < 0 ? null : [(-half - s) / a, (-half + s) / a];
}

/** Shortens `best` if the ray meets this solid sooner; returns whether it did. */
function meet({ shape, bottom, top, surface, tiled }: Solid, from: Vec3, dir: Vec3, best: Best, car?: number): boolean {
  let found = false;
  const take = (t: number, normal: Vec3, what: Surface) => {
    if (t < 0 || t >= best.distance) return;
    best.distance = t;
    best.normal = normal;
    best.surface = what;
    if (car === undefined) delete best.car;
    else best.car = car;
    found = true;
  };
  const heightAt = (t: number) => from[1] + dir[1] * t;
  const lid = dir[1] < -EPSILON ? (top - from[1]) / dir[1] : -1;
  if (!('ring' in shape)) {
    const span = throughCircle(from, dir, shape.centre, shape.radius);
    if (!span) return false;
    const [t] = span;
    const y = heightAt(t);
    if (y >= bottom && y <= top) take(t, [(from[0] + dir[0] * t - shape.centre[0]) / shape.radius, 0, (from[2] + dir[2] * t - shape.centre[1]) / shape.radius], surface);
    if (lid >= span[0] && lid <= span[1]) take(lid, [0, 1, 0], surface);
    return found;
  }
  const { ring } = shape;
  let [first, last] = [Infinity, 0];
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i]!, ring[(i + 1) % ring.length]!];
    const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
    const cross = dir[0] * ez - dir[2] * ex;
    if (Math.abs(cross) < EPSILON) continue;
    const [ox, oz] = [a[0] - from[0], a[1] - from[2]];
    const t = (ox * ez - oz * ex) / cross;
    const u = (ox * dir[2] - oz * dir[0]) / cross;
    if (t < 0 || u < 0 || u > 1) continue;
    first = Math.min(first, t);
    last = Math.max(last, t);
    // Only from outside: the ring has positive area, so (ez, -ex) points out of it.
    if (dir[0] * ez - dir[2] * ex >= 0) continue;
    const y = heightAt(t);
    const length = Math.hypot(ex, ez);
    if (y >= bottom && y <= top) take(t, [ez / length, 0, -ex / length], surface);
  }
  if (!tiled) {
    if (lid >= 0 && lid < best.distance && pointInPolygon(from[0] + dir[0] * lid, from[2] + dir[2] * lid, ring)) take(lid, [0, 1, 0], surface);
    return found;
  }
  if (first === Infinity || heightAt(first) < top && heightAt(last) < top) return found;
  if (pointInPolygon(from[0], from[2], ring)) first = 0;
  const { pitch, maxRise } = SOLID.roof;
  for (let t = first; t < Math.min(last, best.distance); t += 0.25) {
    const [x, y, z] = [from[0] + dir[0] * t, heightAt(t), from[2] + dir[2] * t];
    if (y < top || y > top + Math.min(maxRise, Math.max(0, depthInside(x, z, ring)) * pitch)) continue;
    const n = Math.hypot(1, pitch);
    const flat = Math.hypot(dir[0], dir[2]) || 1;
    take(t, [(-dir[0] / flat) * (pitch / n), 1 / n, (-dir[2] / flat) * (pitch / n)], 'roof');
    break;
  }
  return found;
}
