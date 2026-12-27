import { CAR, PLAYER, POST_RADIUS, TREE, VEHICLE } from '../config/gameConfig.ts';
import { STREETSCAPE } from '../config/streetStyles.ts';
import { FIXTURES } from '../config/fixtures.ts';
import { closestOnSegment, depthInside, distanceToPolyline, orientedBox, pointInPolygon } from '../map/geometry.ts';
import type { Car, GameMap, Point } from '../map/types.ts';

type Obstacle = { ring: readonly Point[] } | { centre: Point; radius: number };

const CELL = 16;
const PASSES = 4;
/** Leaves the player a hair outside the wall, so the next check is stable. */
const SKIN = 1e-4;

/** Static obstacles in a uniform grid, so each query only looks at nearby ones. */
export class CollisionWorld {
  private readonly cells = new Map<string, Obstacle[]>();
  private readonly boundary: readonly Point[];
  /** Parked cars by their number in the map; a car that is driven is taken out. */
  private readonly cars = new Map<number, { ring: readonly Point[] }>();

  constructor(map: GameMap) {
    this.boundary = map.boundary;
    const boxes = map.barriers.map(({ from, to }) => {
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
      const middle: Point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
      return orientedBox(middle, [(to[0] - from[0]) / length, (to[1] - from[1]) / length], length / 2, STREETSCAPE.barrierThickness / 2);
    });
    const posts: { at: Point; r: number }[] = [...map.powerLines.flat(), ...map.lamps].map((at) => ({ at, r: POST_RADIUS }));
    for (const { kind, at, yaw } of map.fixtures) {
      const { size: [width, depth], posts: thin } = FIXTURES[kind];
      // Same turn as the drawing: local x goes to (cos, -sin), local z to (sin, cos).
      const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
      if (thin) for (const [px, pz] of thin) posts.push({ at: [at[0] + cos * px + sin * pz, at[1] - sin * px + cos * pz], r: POST_RADIUS });
      else boxes.push(orientedBox(at, [cos, -sin], width / 2, depth / 2));
    }
    for (const footprint of [...map.buildings.filter((b) => b.base === 0).map((b) => b.footprint), ...boxes]) this.insertRing({ ring: footprint });
    map.cars.forEach((car, i) => this.parkCar(i, car));
    for (const { at: centre, r } of [...map.trees.map((t) => ({ at: t.at, r: TREE.trunkRadius })), ...posts]) {
      const [x, z] = centre;
      this.insert({ centre, radius: r }, x - r, z - r, x + r, z + r);
    }
  }

  parkCar(index: number, { at, yaw }: Pick<Car, 'at' | 'yaw'>): void {
    this.removeCar(index);
    const obstacle = { ring: orientedBox(at, [-Math.sin(yaw), -Math.cos(yaw)], CAR.length / 2, CAR.width / 2) };
    this.cars.set(index, obstacle);
    this.insertRing(obstacle);
  }

  removeCar(index: number): void {
    const obstacle = this.cars.get(index);
    if (!obstacle) return;
    this.cars.delete(index);
    for (const k of cellsOf(...bounds(obstacle.ring))) {
      const cell = this.cells.get(k)!;
      cell.splice(cell.indexOf(obstacle), 1);
    }
  }

  /** Metres between a point and a parked car; Infinity for a car that is being driven. */
  gapToCar(index: number, x: number, z: number): number {
    const car = this.cars.get(index);
    return car ? distanceToPolyline(x, z, car.ring, true) : Infinity;
  }

  /** How far a circle reaches into the nearest solid thing or past the boundary; 0 when free. */
  depth(x: number, z: number, radius: number): number {
    let deepest = Math.max(0, radius - depthInside(x, z, this.boundary));
    for (const o of this.near(x, z)) {
      const push = 'ring' in o ? pushFromRing(x, z, radius, o.ring) : pushFromCircle(x, z, radius, o);
      if (push) deepest = Math.max(deepest, Math.hypot(push[0] - x, push[1] - z));
    }
    return deepest;
  }

  /** Whether nothing solid stands on the straight line between two points. */
  isClearLine(from: Point, to: Point): boolean {
    const steps = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 0.1);
    for (let i = 0; i <= steps; i++) {
      const k = i / Math.max(1, steps);
      if (!this.isFree(from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k, 0.08)) return false;
    }
    return true;
  }

  /** Nearest free position for a circle at (x, z); `from`, a known free spot, is the answer when it is wedged in. */
  resolve(x: number, z: number, radius: number, from?: Point): Point {
    for (let pass = 0; pass < PASSES; pass++) {
      let moved = false;
      for (const obstacle of this.near(x, z)) {
        const push = 'ring' in obstacle ? pushFromRing(x, z, radius, obstacle.ring) : pushFromCircle(x, z, radius, obstacle);
        if (push) {
          [x, z] = push;
          moved = true;
        }
      }
      const back = this.pushInside(x, z, radius);
      if (back) {
        [x, z] = back;
        moved = true;
      }
      if (!moved) return [x, z];
    }
    return from && !this.isFree(x, z, radius) ? from : [x, z];
  }

  isFree(x: number, z: number, radius: number): boolean {
    const slack = radius - 0.01;
    return depthInside(x, z, this.boundary) >= slack
      && !this.near(x, z).some((o) => ('ring' in o ? pushFromRing(x, z, slack, o.ring) : pushFromCircle(x, z, slack, o)));
  }

  private pushInside(x: number, z: number, radius: number): Point | null {
    if (depthInside(x, z, this.boundary) >= radius) return null;
    let best = Infinity;
    let result: Point = [x, z];
    this.boundary.forEach((a, i) => {
      const b = this.boundary[(i + 1) % this.boundary.length]!;
      const c = closestOnSegment(x, z, a, b);
      const d = Math.hypot(x - c[0], z - c[1]);
      if (d >= best) return;
      best = d;
      // The ring has positive area, so its inside lies to the left of each edge in x, z.
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const reach = radius + SKIN;
      result = [c[0] - ((b[1] - a[1]) / length) * reach, c[1] + ((b[0] - a[0]) / length) * reach];
    });
    return result;
  }

  private near(x: number, z: number): readonly Obstacle[] {
    return this.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? [];
  }

  private insertRing(obstacle: { ring: readonly Point[] }): void {
    this.insert(obstacle, ...bounds(obstacle.ring));
  }

  private insert(obstacle: Obstacle, ...box: Box): void {
    for (const k of cellsOf(...box)) {
      const cell = this.cells.get(k);
      if (cell) cell.push(obstacle);
      else this.cells.set(k, [obstacle]);
    }
  }
}

type Box = [minX: number, minZ: number, maxX: number, maxZ: number];
/** The largest circle ever tested, with some room, so one cell always holds everything it can touch. */
const PAD = Math.max(PLAYER.radius, VEHICLE.hullRadius) + 0.5;

function bounds(ring: readonly Point[]): Box {
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

function* cellsOf(...[minX, minZ, maxX, maxZ]: Box): Generator<string> {
  for (let cx = Math.floor((minX - PAD) / CELL); cx <= Math.floor((maxX + PAD) / CELL); cx++) {
    for (let cz = Math.floor((minZ - PAD) / CELL); cz <= Math.floor((maxZ + PAD) / CELL); cz++) yield key(cx, cz);
  }
}

const key = (cx: number, cz: number) => `${cx},${cz}`;

function pushFromCircle(x: number, z: number, radius: number, o: { centre: Point; radius: number }): Point | null {
  const reach = radius + o.radius;
  const dx = x - o.centre[0];
  const dz = z - o.centre[1];
  const d = Math.hypot(dx, dz);
  if (d >= reach) return null;
  if (d === 0) return [x + reach + SKIN, z];
  const scale = (reach + SKIN) / d;
  return [o.centre[0] + dx * scale, o.centre[1] + dz * scale];
}

function pushFromRing(x: number, z: number, radius: number, ring: readonly Point[]): Point | null {
  let best = Infinity;
  let nearest: Point = [x, z];
  let edge = 0;
  for (let i = 0; i < ring.length; i++) {
    const c = closestOnSegment(x, z, ring[i]!, ring[(i + 1) % ring.length]!);
    const d = Math.hypot(x - c[0], z - c[1]);
    if (d < best) {
      best = d;
      nearest = c;
      edge = i;
    }
  }
  const inside = pointInPolygon(x, z, ring);
  if (!inside && best >= radius) return null;

  let nx = (x - nearest[0]) / best;
  let nz = (z - nearest[1]) / best;
  if (inside) {
    nx = -nx;
    nz = -nz;
  }
  if (best < 1e-9) {
    // Exactly on the wall: use the edge's outward normal.
    const a = ring[edge]!;
    const b = ring[(edge + 1) % ring.length]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    nx = (b[1] - a[1]) / length;
    nz = -(b[0] - a[0]) / length;
  }
  return [nearest[0] + nx * (radius + SKIN), nearest[1] + nz * (radius + SKIN)];
}
