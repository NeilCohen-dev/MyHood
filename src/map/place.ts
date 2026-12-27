import { MAP_LIMITS } from '../config/mapConfig.ts';
import { pointInPolygon, signedArea } from './geometry.ts';
import type { Area, Barrier, BarrierKind, Building, Car, Fixture, Hill, Point, Road, RoofKind, Shopfront, Tree, WeaponSpot } from './types.ts';

/** What somebody who knows a building says about it; wins over anything measured or guessed. */
export interface KnownBuilding extends Partial<Pick<Building, 'floors' | 'roof' | 'wall' | 'style'>> {
  /** Any point inside the building's outline. */
  at: Point;
  /** Splits one outline into several simpler parts. */
  parts?: Point[][];
  /** Roof of each part, where they differ. */
  roofs?: RoofKind[];
  /** Look of the fence between this home and the street. */
  fence?: BarrierKind;
  /** Mapped or measured as a building, but there is none. */
  absent?: boolean;
}

/** Hand-made knowledge about one real place. Private: it never goes into the code. */
export interface Place {
  boundary: Point[];
  spawn: Point;
  known: KnownBuilding[];
  /** OpenStreetMap ids of roads drawn better by hand in `roads`. */
  omitWays: number[];
  roads: Road[];
  areas: Area[];
  trees: Tree[];
  barriers: Barrier[];
  cars: Car[];
  fixtures: Fixture[];
  shopfronts: Shopfront[];
  hills: Hill[];
  weapons: WeaponSpot[];
}

/** Reads the parts the importer works with. Everything that ends up in the map is checked again by validateMap. */
export function readPlace(raw: unknown): Place {
  const p = (raw ?? {}) as Record<string, unknown>;
  const isPoint = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(n));
  const isRing = (v: unknown): v is Point[] => Array.isArray(v) && v.length >= 3 && v.length <= MAP_LIMITS.maxPointsPerShape && v.every(isPoint);
  const list = <T>(key: string): T[] => {
    const value = p[key] ?? [];
    if (!Array.isArray(value)) throw new Error(`Place file: ${key} must be a list`);
    return value as T[];
  };
  if (!isRing(p.boundary)) throw new Error('Place file: boundary must be a ring of points');
  if (!isPoint(p.spawn)) throw new Error('Place file: spawn must be a point');
  const known = list<KnownBuilding>('known');
  known.forEach((k, i) => {
    if (!isPoint(k?.at) || (k.parts && !(Array.isArray(k.parts) && k.parts.every(isRing)))) throw new Error(`Place file: bad known building ${i}`);
  });
  return {
    boundary: signedArea(p.boundary) < 0 ? [...p.boundary].reverse() : p.boundary,
    spawn: p.spawn,
    known,
    omitWays: list('omitWays'), roads: list('roads'),
    areas: list('areas'), trees: list('trees'), barriers: list('barriers'), cars: list('cars'), fixtures: list('fixtures'), shopfronts: list('shopfronts'), hills: list('hills'), weapons: list('weapons'),
  };
}

export const knownAt = (known: readonly KnownBuilding[], footprint: readonly Point[]): KnownBuilding | undefined =>
  known.find((k) => pointInPolygon(k.at[0], k.at[1], footprint));

/** Square used when a place has no hand-drawn boundary. */
export const squareBoundary = (half: number): Point[] => [[-half, -half], [half, -half], [half, half], [-half, half]];
