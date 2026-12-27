import { MAP_LIMITS, ROAD_WIDTH } from '../config/mapConfig.ts';
import { boundingBox, centroid, distanceToPolyline, pointInPolygon, signedArea } from './geometry.ts';
import type { Point, Road } from './types.ts';

/** A building outline with a height estimated from satellite images. */
export interface Measured {
  ring: Point[];
  height: number;
}
/** An outline that will become a building, with its measured height if there is one. */
export interface Outline {
  id: string;
  footprint: Point[];
  height: number | null;
}

/** Below this area (m²) a building is a shed, garage or roofed yard rather than a home. */
export const ANNEX_AREA = 45;
const HALL_AREA = 420;
const SAMPLE_STEP = 0.8;
/** Long narrow outlines are rows of flats built in the 1970s, not villas. */
const BLOCK = { length: 26, ratio: 2.1, tallHome: 7.4, tallArea: 180, storey: 2.9, blur: 1.3 };

/** Shared block of flats, by the shape and height of its outline. */
export function isBlock(footprint: readonly Point[], measured: number | null): boolean {
  const { halfLength, halfWidth } = boundingBox(footprint);
  const long = halfLength * 2 >= BLOCK.length && halfLength >= halfWidth * BLOCK.ratio;
  return (long && signedArea(footprint) > halfLength * halfWidth * 4 * 0.9) || (measured !== null && measured >= BLOCK.tallHome && signedArea(footprint) >= BLOCK.tallArea);
}
/** Flat roofs full of tanks blur more than tiled ones: three storeys read about 7 m. */
export function blockFloors(measured: number): { floors: number; storey: number } {
  return { floors: Math.max(2, Math.round((measured * BLOCK.blur) / 3)), storey: BLOCK.storey };
}

/**
 * Heights from space are blurred: roofs are averaged and high buildings come out low.
 * The limits were set by comparing them with street photos of the same houses, where
 * two-storey homes with a tiled roof read 5-6.5 m and single-storey ones 4-5 m.
 */
export function floorsFrom(measured: number, area: number): { floors: number; storey: number } {
  if (area < ANNEX_AREA) return { floors: 1, storey: between(measured, 2, 6, 2.3, 2.8) };
  if (area > HALL_AREA && measured < 5) return { floors: 1, storey: Math.max(3.6, measured) };
  if (measured < 4.9) return { floors: 1, storey: between(measured, 3, 4.9, 2.9, 3.3) };
  if (measured < 7.4) return { floors: 2, storey: between(measured, 4.9, 7.4, 2.8, 3.15) };
  if (measured < 9) return { floors: 3, storey: 2.95 };
  return { floors: Math.max(3, Math.round((measured * 1.12) / 3)), storey: 3 };
}

const between = (v: number, from: number, to: number, low: number, high: number) =>
  low + (high - low) * Math.min(1, Math.max(0, (v - from) / (to - from)));

/**
 * Gives each mapped outline the height measured for it and adds the buildings the map lacks.
 * An outline nobody measured takes the height of its closest measured neighbour.
 */
export function mergeMeasured(mapped: readonly { id: string; footprint: Point[] }[], measured: readonly Measured[], roads: readonly Road[], half: number): { inside: Outline[]; outside: Outline[] } {
  const inside: Outline[] = [];
  const homes = measured.filter((m) => signedArea(m.ring) >= ANNEX_AREA);
  const used = new Set<Measured>();
  for (const { id, footprint } of mapped) {
    let height: number | null = null;
    let most = 0;
    for (const m of measured) {
      if (!near(footprint, m.ring)) continue;
      const shared = overlap(m.ring, footprint);
      if (shared > 0.3) used.add(m);
      const covered = shared * signedArea(m.ring);
      if (covered > most) {
        most = covered;
        height = m.height;
      }
    }
    if (height === null && homes.length > 0) {
      const [x, z] = centroid(footprint);
      height = homes.reduce((a, b) => (distanceTo(a, x, z) <= distanceTo(b, x, z) ? a : b)).height;
    }
    inside.push({ id, footprint, height });
  }
  const outside: Outline[] = [];
  for (const m of measured) {
    const [x, z] = centroid(m.ring);
    const id = `measured/${Math.round(x * 10)}_${Math.round(z * 10)}`;
    if (Math.max(...m.ring.flat().map(Math.abs)) > half) {
      if (Math.min(...m.ring.map((p) => Math.max(Math.abs(p[0]), Math.abs(p[1])))) > half + 3) outside.push({ id, footprint: m.ring, height: m.height });
      continue;
    }
    if (used.has(m) || m.height < 1.8) continue;
    if (onRoad(m.ring, roads)) continue;
    if (inside.some((b) => near(b.footprint, m.ring) && overlap(m.ring, b.footprint) > 0.12)) continue;
    inside.push({ id, footprint: m.ring, height: m.height });
  }
  return { inside, outside };
}

const distanceTo = (m: Measured, x: number, z: number): number => {
  const [cx, cz] = centroid(m.ring);
  return Math.hypot(cx - x, cz - z);
};
const near = (a: readonly Point[], b: readonly Point[]) => Math.hypot(a[0]![0] - b[0]![0], a[0]![1] - b[0]![1]) < 120;

/** Share of `ring` that lies inside `other`. */
function overlap(ring: readonly Point[], other: readonly Point[]): number {
  let total = 0;
  let shared = 0;
  forSamples(ring, (x, z) => {
    total++;
    if (pointInPolygon(x, z, other)) shared++;
  });
  return total === 0 ? 0 : shared / total;
}

function onRoad(ring: readonly Point[], roads: readonly Road[]): boolean {
  let hit = false;
  const check = (x: number, z: number) => {
    hit ||= roads.some((r) => r.kind !== 'path' && distanceToPolyline(x, z, r.points) < ROAD_WIDTH[r.kind] / 2 + 0.6);
  };
  for (const [x, z] of ring) check(x, z);
  forSamples(ring, check);
  return hit;
}

function forSamples(ring: readonly Point[], visit: (x: number, z: number) => void): void {
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  for (let x = Math.min(...xs) + SAMPLE_STEP / 2; x < Math.max(...xs); x += SAMPLE_STEP) {
    for (let z = Math.min(...zs) + SAMPLE_STEP / 2; z < Math.max(...zs); z += SAMPLE_STEP) {
      if (pointInPolygon(x, z, ring)) visit(x, z);
    }
  }
}

/** Checks the private heights file and turns every ring the way the game expects. */
export function readMeasured(raw: unknown): Measured[] {
  const list = (raw as { buildings?: unknown } | null)?.buildings;
  if (!Array.isArray(list)) throw new Error('The heights file has no buildings list');
  return list.map((item, i): Measured => {
    const { ring, height } = (item ?? {}) as { ring?: unknown; height?: unknown };
    const isPoint = (p: unknown) => Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v));
    if (!Array.isArray(ring) || ring.length < 3 || ring.length > MAP_LIMITS.maxPointsPerShape || !ring.every(isPoint)) throw new Error(`Heights file: bad outline ${i}`);
    if (typeof height !== 'number' || !(height >= 0 && height <= MAP_LIMITS.maxHeight)) throw new Error(`Heights file: bad height ${i}`);
    const points = ring as Point[];
    return { ring: signedArea(points) < 0 ? [...points].reverse() : points, height };
  });
}

