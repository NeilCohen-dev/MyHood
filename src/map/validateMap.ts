import { MAP_LIMITS } from '../config/mapConfig.ts';
import { WEAPON_IDS } from '../config/weapons.ts';
import { pointInPolygon, signedArea } from './geometry.ts';
import { groundHeight, STEEPEST } from './terrain.ts';
import { AREA_KINDS, BARRIER_KINDS, BUILDING_STYLES, CAR_KINDS, FIXTURE_KINDS, SHOP_KINDS, MAP_VERSION, ROAD_KINDS, ROOF_KINDS, TREE_KINDS, type Building, type GameMap, type Hill, type Point } from './types.ts';

export class MapValidationError extends Error {
  override name = 'MapValidationError';
}

const fail = (path: string, why: string): never => {
  throw new MapValidationError(`${path}: ${why}`);
};

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return fail(path, 'expected an object');
  return value as Record<string, unknown>;
}
function list<T>(value: unknown, path: string, min: number, max: number, item: (v: unknown, p: string) => T): T[] {
  if (!Array.isArray(value)) return fail(path, 'expected a list');
  if (value.length < min || value.length > max) return fail(path, `expected ${min}-${max} items, got ${value.length}`);
  return value.map((v, i) => item(v, `${path}[${i}]`));
}
function number(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    return fail(path, `expected a number in ${min}..${max}`);
  }
  return value;
}
function text(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length > MAP_LIMITS.maxNameLength) return fail(path, 'expected a short string');
  // Control and bidi-override characters could disguise a name on screen.
  return value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '');
}
function oneOf<T extends string>(value: unknown, path: string, allowed: readonly T[]): T {
  return allowed.find((a) => a === value) ?? fail(path, `expected one of ${allowed.join(', ')}`);
}

/**
 * Checks untrusted JSON and rebuilds it field by field. Unknown fields are dropped,
 * so nothing unvalidated reaches the game.
 */
export function validateMap(input: unknown): GameMap {
  const raw = record(input, 'map');
  if (raw.version !== MAP_VERSION) fail('map.version', `expected ${MAP_VERSION}`);
  const halfSize = number(raw.halfSize, 'map.halfSize', MAP_LIMITS.minHalfSize, MAP_LIMITS.maxHalfSize);
  // Buildings on the edge may stick out a little.
  const reach = halfSize * 1.5;
  const pointWithin = (limit: number) => (v: unknown, p: string): Point => {
    const pair = list(v, p, 2, 2, (n, np) => number(n, np, -limit, limit));
    return [pair[0]!, pair[1]!];
  };
  const point = pointWithin(reach);
  const ring = (v: unknown, p: string): Point[] => {
    const points = list(v, p, 3, MAP_LIMITS.maxPointsPerShape, point);
    return signedArea(points) < 0 ? points.reverse() : points;
  };

  const building = (v: unknown, p: string): Building => {
    const b = record(v, p);
    const base = number(b.base, `${p}.base`, 0, MAP_LIMITS.maxHeight);
    return {
      id: text(b.id, `${p}.id`),
      footprint: ring(b.footprint, `${p}.footprint`),
      base,
      height: number(b.height, `${p}.height`, base + 1, MAP_LIMITS.maxHeight),
      floors: number(b.floors, `${p}.floors`, 1, 60),
      roof: oneOf(b.roof, `${p}.roof`, ROOF_KINDS),
      wall: oneOf(b.wall, `${p}.wall`, ['plaster', 'stone']),
      style: oneOf(b.style, `${p}.style`, BUILDING_STYLES),
    };
  };

  const boundary = list(raw.boundary, 'map.boundary', 3, MAP_LIMITS.maxPointsPerShape, pointWithin(halfSize));
  const spawn = pointWithin(halfSize)(raw.spawn, 'map.spawn');
  if (!pointInPolygon(spawn[0], spawn[1], boundary)) fail('map.spawn', 'must be inside the boundary');
  const angle = (v: unknown, p: string) => number(v, p, -10, 10);

  const hills = list(raw.hills, 'map.hills', 0, MAP_LIMITS.maxHills, (v, p): Hill => {
    const h = record(v, p);
    const radii = list(h.radii, `${p}.radii`, 2, 2, (n, np) => number(n, np, 2, 200));
    const steepest = (Math.min(...radii) * MAP_LIMITS.maxSlope) / STEEPEST;
    return { at: point(h.at, `${p}.at`), radii: [radii[0]!, radii[1]!], yaw: angle(h.yaw, `${p}.yaw`), height: number(h.height, `${p}.height`, 0.1, steepest) };
  });
  // Houses and shops are built on level ground.
  const level = (at: Point, p: string) => groundHeight(hills, at[0], at[1]) > 0.05 && fail(p, 'stands on a hill');

  const map: GameMap = {
    version: MAP_VERSION,
    name: text(raw.name, 'map.name'),
    attribution: text(raw.attribution, 'map.attribution'),
    halfSize,
    boundary: signedArea(boundary) < 0 ? boundary.reverse() : boundary,
    spawn,
    buildings: list(raw.buildings, 'map.buildings', 0, MAP_LIMITS.maxBuildings, building),
    backdrop: list(raw.backdrop, 'map.backdrop', 0, MAP_LIMITS.maxBuildings, building),
    roads: list(raw.roads, 'map.roads', 0, MAP_LIMITS.maxRoads, (v, p) => {
      const r = record(v, p);
      return {
        name: text(r.name, `${p}.name`),
        kind: oneOf(r.kind, `${p}.kind`, ROAD_KINDS),
        points: list(r.points, `${p}.points`, 2, MAP_LIMITS.maxPointsPerShape, point),
      };
    }),
    areas: list(raw.areas, 'map.areas', 0, MAP_LIMITS.maxAreas, (v, p) => {
      const a = record(v, p);
      return {
        name: text(a.name, `${p}.name`),
        kind: oneOf(a.kind, `${p}.kind`, AREA_KINDS),
        polygon: ring(a.polygon, `${p}.polygon`),
      };
    }),
    trees: list(raw.trees, 'map.trees', 0, MAP_LIMITS.maxProps, (v, p) => {
      const t = record(v, p);
      return { at: point(t.at, `${p}.at`), height: number(t.height, `${p}.height`, 1, 30), kind: oneOf(t.kind, `${p}.kind`, TREE_KINDS) };
    }),
    barriers: list(raw.barriers, 'map.barriers', 0, MAP_LIMITS.maxProps, (v, p) => {
      const b = record(v, p);
      return {
        from: point(b.from, `${p}.from`),
        to: point(b.to, `${p}.to`),
        height: number(b.height, `${p}.height`, 0.2, 5),
        kind: oneOf(b.kind, `${p}.kind`, BARRIER_KINDS),
      };
    }),
    cars: list(raw.cars, 'map.cars', 0, MAP_LIMITS.maxProps, (v, p) => {
      const c = record(v, p);
      return { at: point(c.at, `${p}.at`), yaw: angle(c.yaw, `${p}.yaw`), kind: oneOf(c.kind, `${p}.kind`, CAR_KINDS) };
    }),
    powerLines: list(raw.powerLines, 'map.powerLines', 0, MAP_LIMITS.maxPowerLines, (v, p) =>
      list(v, p, 2, MAP_LIMITS.maxPointsPerShape, point)),
    lamps: list(raw.lamps, 'map.lamps', 0, MAP_LIMITS.maxProps, point),
    fixtures: list(raw.fixtures, 'map.fixtures', 0, MAP_LIMITS.maxProps, (v, p) => {
      const f = record(v, p);
      return { kind: oneOf(f.kind, `${p}.kind`, FIXTURE_KINDS), at: point(f.at, `${p}.at`), yaw: angle(f.yaw, `${p}.yaw`) };
    }),
    shopfronts: list(raw.shopfronts, 'map.shopfronts', 0, MAP_LIMITS.maxShopfronts, (v, p) => {
      const s = record(v, p);
      return { kind: oneOf(s.kind, `${p}.kind`, SHOP_KINDS), at: point(s.at, `${p}.at`), yaw: angle(s.yaw, `${p}.yaw`), width: number(s.width, `${p}.width`, 2, 30), text: text(s.text, `${p}.text`) };
    }),
    hills,
    weapons: list(raw.weapons, 'map.weapons', 0, MAP_LIMITS.maxWeapons, (v, p) => {
      const w = record(v, p);
      const at = point(w.at, `${p}.at`);
      if (!pointInPolygon(at[0], at[1], boundary)) fail(`${p}.at`, 'must be inside the boundary');
      return { kind: oneOf(w.kind, `${p}.kind`, WEAPON_IDS), at, yaw: angle(w.yaw, `${p}.yaw`), up: number(w.up, `${p}.up`, 0, 2) };
    }),
  };
  map.buildings.forEach((b, i) => b.footprint.forEach((p) => level(p, `map.buildings[${i}]`)));
  map.shopfronts.forEach((s, i) => level(s.at, `map.shopfronts[${i}]`));
  return map;
}
