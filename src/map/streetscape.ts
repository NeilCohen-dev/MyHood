import { MAP_LIMITS, ROAD_WIDTH } from '../config/mapConfig.ts';
import { FALLBACK_STYLE, STREET_STYLES, STREETSCAPE, type BuildingStyle, type StreetStyle, type StyleName } from '../config/streetStyles.ts';
import { boundingBox, centroid, depthInside, distanceToPolyline, orientedBox, pointInPolygon, positionHash, signedArea } from './geometry.ts';
import { ANNEX_AREA, blockFloors, floorsFrom, isBlock } from './measured.ts';
import type { Area, Barrier, Building, Car, CarKind, Point, Road, Tree } from './types.ts';

export type ObservedStyles = Readonly<Record<string, StyleName>>;
/** Where street objects may stand. */
export interface Zone {
  half: number;
  boundary: readonly Point[];
  /** Places laid out by hand; nothing is scattered there. Parks do get trees. */
  areas: readonly Area[];
}
type Dressing = { trees: Tree[]; barriers: Barrier[]; cars: Car[]; powerLines: Point[][]; lamps: Point[] };

const CAR_MIX: readonly CarKind[] = ['hatch', 'suv', 'hatch', 'hatch', 'suv', 'van', 'hatch', 'suv', 'covered', 'hatch'];
/** The ground floor of a block stands on a raised base. */
export const BLOCK_PLINTH = 0.6;
const round = (v: number) => Math.round(v * 100) / 100;
const pick = <T>(list: readonly T[], hash: number): T => list[Math.min(list.length - 1, Math.floor(hash * list.length))]!;
const isDriven = (road: Road) => road.kind === 'main' || road.kind === 'street';

/**
 * Gives every road a look. Streets seen in photos keep theirs; any other street
 * copies the seen street that lies closest to it on average. Residential streets
 * never copy an avenue, even one that runs right beside them.
 */
export function assignStyles(roads: readonly Road[], observed: ObservedStyles): Map<Road, StyleName> {
  const seen = roads.filter((r) => Object.hasOwn(observed, r.name));
  const byStreet = Map.groupBy(roads, (r) => r.name || r);
  const styles = new Map<Road, StyleName>();
  for (const pieces of byStreet.values()) {
    const name = pieces[0]!.name;
    let style = Object.hasOwn(observed, name) ? observed[name]! : FALLBACK_STYLE;
    if (!Object.hasOwn(observed, name)) {
      const samples = pieces.flatMap((r) => r.points);
      let best = Infinity;
      const isMain = pieces.some((r) => r.kind === 'main');
      for (const street of new Set(seen.map((r) => r.name))) {
        if (!isMain && !STREET_STYLES[observed[street]!].buildings) continue;
        const parts = seen.filter((r) => r.name === street);
        const total = samples.reduce((sum, [x, z]) => sum + Math.min(...parts.map((r) => distanceToPolyline(x, z, r.points))), 0);
        if (total / samples.length < best) {
          best = total / samples.length;
          style = observed[street]!;
        }
      }
    }
    for (const piece of pieces) styles.set(piece, style);
  }
  return styles;
}

/**
 * Floors from the measured height, or from the size when nothing was measured.
 * Roof and wall come from the closest street that has a building style.
 */
export function describeBuilding(footprint: readonly Point[], measured: number | null, styles: ReadonlyMap<Road, StyleName>): Pick<Building, 'height' | 'floors' | 'roof' | 'wall' | 'style'> {
  const at = centroid(footprint);
  const area = Math.abs(signedArea(footprint));
  let best = Infinity;
  let look: BuildingStyle = STREET_STYLES[FALLBACK_STYLE].buildings;
  for (const [road, name] of styles) {
    const candidate: BuildingStyle | null = STREET_STYLES[name].buildings;
    if (!candidate || !isDriven(road)) continue;
    const d = distanceToPolyline(at[0], at[1], road.points);
    if (d < best) {
      best = d;
      look = candidate;
    }
  }
  const [x, z] = at;
  const guess = pick(look.floors.find((rule) => area < rule.upTo)!.options, positionHash(x, z));
  const block = isBlock(footprint, measured);
  const { floors, storey } = measured === null ? { floors: guess, storey: 3 } : block ? blockFloors(measured) : floorsFrom(measured, area);
  const height = round(floors * storey + (block ? BLOCK_PLINTH : 0.3));
  if (area < ANNEX_AREA) return { floors, height, roof: 'metal', wall: 'plaster', style: 'home' };
  if (block) return { floors, height, roof: 'flat', wall: 'plaster', style: 'block' };
  return {
    floors,
    height,
    // Tiles belong on homes; halls and blocks of flats have flat roofs.
    roof: floors <= 3 && area < STREETSCAPE.largestTiledHome && positionHash(z, x) < look.tiledRoofShare ? 'tiled' : 'flat',
    wall: positionHash(x + 3, z) < look.stoneShare ? 'stone' : 'plaster',
    style: 'home',
  };
}

/**
 * Many two-storey homes here have a smaller upper storey beside a roof terrace.
 * Splits such a home into a ground floor and a block standing on it.
 */
export function setBack(b: Building): Building[] {
  const area = signedArea(b.footprint);
  const { centre, axis, halfLength, halfWidth } = boundingBox(b.footprint);
  const hash = positionHash(centre[0] + 1, centre[1]);
  const isBoxy = area > halfLength * halfWidth * 4 * 0.9;
  if (b.style !== 'home' || b.floors !== 2 || area < 110 || area > 360 || !isBoxy || hash > STREETSCAPE.setBackShare) return [b];
  const storey = (b.height - 0.3) / 2;
  const half = halfLength * (0.56 + (hash / STREETSCAPE.setBackShare) * 0.15);
  const shift = (halfLength - half - 0.05) * (hash * 1000 % 1 < 0.5 ? -1 : 1);
  const upper = orientedBox([centre[0] + axis[0] * shift, centre[1] + axis[1] * shift], axis, half, halfWidth - 0.05)
    .map(([x, z]): Point => [round(x), round(z)]);
  const deck = round(storey + 0.3);
  return [{ ...b, height: deck, floors: 1, roof: 'flat' }, { ...b, id: `${b.id}/upper`, footprint: upper, base: deck, floors: 1 }];
}

/** Places trees, garden walls, parked cars, power lines and lamps along the streets. */
export function dressStreets(
  roads: readonly Road[], buildings: readonly Building[], styles: ReadonlyMap<Road, StyleName>, zone: Zone, backdrop: readonly Building[] = [],
): Dressing {
  const out: Dressing = { trees: [], barriers: [], cars: [], powerLines: [], lamps: [] };
  const solid = [...buildings, ...backdrop];
  const homes = solid.filter((b) => !b.base && signedArea(b.footprint) >= ANNEX_AREA);
  const reserved = zone.areas.filter((a) => a.kind !== 'park').map((a) => a.polygon);
  /** The streets stay furnished a little past the boundary, so the world does not visibly end there. */
  const inside = (x: number, z: number, margin: number) => {
    if (Math.abs(x) > zone.half - margin || Math.abs(z) > zone.half - margin) return false;
    const depth = depthInside(x, z, zone.boundary);
    return Math.abs(depth) > margin && depth > -STREETSCAPE.backdropDepth && !reserved.some((ring) => pointInPolygon(x, z, ring));
  };
  const buildingGap = (x: number, z: number) => {
    let gap = Infinity;
    for (const { footprint } of solid) {
      const [bx, bz] = footprint[0]!;
      if (Math.hypot(bx - x, bz - z) > 90) continue;
      if (pointInPolygon(x, z, footprint)) return 0;
      gap = Math.min(gap, distanceToPolyline(x, z, footprint, true));
    }
    return gap;
  };
  /** Distance from the kerb of the nearest road; negative on the road. */
  const kerbGap = (x: number, z: number, skip?: Road) =>
    Math.min(...roads.map((r) => (r === skip || (skip?.name && r.name === skip.name) ? Infinity : distanceToPolyline(x, z, r.points) - ROAD_WIDTH[r.kind] / 2)));
  const farFrom = (points: Iterable<Point>, x: number, z: number, d: number) => {
    for (const p of points) if (Math.hypot(p[0] - x, p[1] - z) < d) return false;
    return true;
  };

  for (const road of roads) {
    if (!isDriven(road)) continue;
    const style: StreetStyle = STREET_STYLES[styles.get(road) ?? FALLBACK_STYLE];
    const kerb = ROAD_WIDTH[road.kind] / 2;
    const isMain = road.kind === 'main';
    const verge = isMain ? STREETSCAPE.behindBays : 0.45;

    if (style.powerLines) {
      const line: Point[] = [];
      walk(road, -1, kerb + verge, STREETSCAPE.poleSpacing, 6, (x, z) => {
        if (inside(x, z, 2) && kerbGap(x, z) > 0.2 && buildingGap(x, z) > 0.8) line.push([x, z]);
      });
      if (line.length >= 2) out.powerLines.push(line);
    }
    if (style.lampSpacing > 0) {
      walk(road, 1, kerb + verge, style.lampSpacing, 9, (x, z) => {
        if (inside(x, z, 2) && kerbGap(x, z) > 0.2 && buildingGap(x, z) > 0.8 && farFrom(out.lamps, x, z, 12)) out.lamps.push([x, z]);
      });
    }
    ([1, -1] as const).forEach((side, i) => {
      walk(road, side, isMain ? kerb + STREETSCAPE.bayOffset : kerb - 1.05, STREETSCAPE.carSlot, 8, (x, z, dx, dz) => {
        const hash = positionHash(x, z);
        if (hash >= style.parked[i]! || !inside(x, z, 4) || kerbGap(x, z, road) < STREETSCAPE.junctionClearance) return;
        if (reserved.some((ring) => distanceToPolyline(x, z, ring, true) < STREETSCAPE.reservedClearance)) return;
        if (buildingGap(x, z) < 2 || !farFrom(out.cars.map((c) => c.at), x, z, 5.3)) return;
        // Most cars face the traffic on their side.
        const flip = side === 1 || positionHash(z, x) < 0.2 ? 0 : Math.PI;
        out.cars.push({ at: [x, z], yaw: round(Math.atan2(-dx, -dz) + flip), kind: pick(CAR_MIX, positionHash(x + 1, z)) });
      });
      layBarriers(road, side, kerb + STREETSCAPE.sidewalkWidth + 0.15, style);
      if (style.hedgedBlocks) hedgeBlocks(road, side, kerb + STREETSCAPE.sidewalkWidth + 0.5);
    });
    const posts = () => [...out.powerLines.flat(), ...out.lamps];
    for (const side of [1, -1] as const) {
      walk(road, side, isMain ? kerb + verge : kerb + 0.8, style.treeSpacing, style.treeSpacing / 2, (x, z) => {
        const hash = positionHash(x, z);
        if (hash > 0.88 || !inside(x, z, 2) || kerbGap(x, z) < 0.5 || buildingGap(x, z) < 1.6) return;
        if (!farFrom(posts(), x, z, 2) || !farFrom(out.trees.map((t) => t.at), x, z, 4.5)) return;
        out.trees.push(tree(x, z, pick(style.treeKinds, positionHash(z, x)), style.treeSize));
      });
    }
  }
  plantOrchards();
  plantGardens();
  for (const list of [out.trees, out.barriers, out.cars] as const) {
    if (list.length > MAP_LIMITS.maxProps) throw new Error('Too many street objects for one map');
  }
  return out;

  /** Closes the yard of every private home along this side of the road. Blocks of flats stand on open lawns. */
  function layBarriers(road: Road, side: 1 | -1, offset: number, style: StreetStyle): void {
    if (style.barriers.length === 0) return;
    type Sample = { p: Point; n: Point; owner: Building | null };
    const lots: { owner: Building | null; samples: Sample[] }[] = [];
    walk(road, side, offset, 1, 0, (x, z, dx, dz) => {
      const n: Point = [-dz * side, dx * side];
      const owner = ownerOf(x + n[0] * 4, z + n[1] * 4);
      const current = lots.at(-1);
      if (current && current.owner === owner) current.samples.push({ p: [x, z], n, owner });
      else lots.push({ owner, samples: [{ p: [x, z], n, owner }] });
    });
    for (const { owner, samples } of lots) {
      if (!owner || samples.length < STREETSCAPE.shortestLot) continue;
      const [cx, cz] = centroid(owner.footprint);
      const hash = positionHash(cx, cz);
      const kind = pick(style.barriers, hash);
      const depth = yardDepth(samples[samples.length >> 1]!, owner);
      const gate = 1 + Math.floor(positionHash(cz, cx) * Math.max(0, samples.length - STREETSCAPE.gateWidth - 2));
      const isFree = ([x, z]: Point) => inside(x, z, 1) && buildingGap(x, z) > 0.35;
      lay(samples.map((s, i) => (i >= gate && i < gate + STREETSCAPE.gateWidth) || kerbGap(...s.p) < STREETSCAPE.sidewalkWidth - 0.1 || !isFree(s.p) ? null : s.p), kind);
      const own = out.barriers.length;
      for (const end of [samples[0]!, samples.at(-1)!]) {
        const line: (Point | null)[] = [];
        for (let d = 0; d <= depth; d += 0.5) {
          const p: Point = [round(end.p[0] + end.n[0] * d), round(end.p[1] + end.n[1] * d)];
          line.push(isFree(p) && kerbGap(...p) > STREETSCAPE.sidewalkWidth - 0.1 && (d < 1 || clearOfBarriers(p, own)) ? p : null);
        }
        lay(line, kind);
      }
      const back = samples.map((s): Point => [round(s.p[0] + s.n[0] * depth), round(s.p[1] + s.n[1] * depth)]);
      lay(back.map((p) => (isFree(p) && kerbGap(...p) > STREETSCAPE.sidewalkWidth && clearOfBarriers(p, own) ? p : null)), 'plaster');
    }
  }

  /** A hedge in front of shared blocks, open every few metres for the paths to the entrances. */
  function hedgeBlocks(road: Road, side: 1 | -1, offset: number): void {
    const points: (Point | null)[] = [];
    walk(road, side, offset, 1, 0, (x, z, _dx, _dz, along) => {
      const gap = Math.min(...homes.filter((b) => b.style === 'block').map((b) => distanceToPolyline(x, z, b.footprint, true)));
      const free = along % 17 > 3.5 && gap < STREETSCAPE.yardReach && buildingGap(x, z) > 1 && inside(x, z, 1) && kerbGap(x, z) >= STREETSCAPE.sidewalkWidth - 0.1;
      points.push(free && clearOfBarriers([x, z], out.barriers.length) ? [x, z] : null);
    });
    lay(points, 'hedge');
  }

  /** Draws walls through runs of free points, in short pieces that follow bends. */
  function lay(points: readonly (Point | null)[], kind: Barrier['kind']): void {
    let start: Point | null = null;
    let last: Point | null = null;
    const close = () => {
      if (start && last && Math.hypot(last[0] - start[0], last[1] - start[1]) > 0.9) {
        out.barriers.push({ from: start, to: last, kind, height: STREETSCAPE.barrierHeight[kind] });
      }
      start = last = null;
    };
    for (const p of points) {
      if (!p) {
        close();
        continue;
      }
      last = p;
      start ??= p;
      if (Math.hypot(p[0] - start[0], p[1] - start[1]) >= 5) {
        close();
        start = last = p;
      }
    }
    close();
  }

  /** The private home whose yard a point beside the road belongs to. */
  function ownerOf(x: number, z: number): Building | null {
    let best: Building | null = null;
    let gap: number = STREETSCAPE.yardReach;
    for (const b of homes) {
      const [bx, bz] = b.footprint[0]!;
      if (Math.hypot(bx - x, bz - z) > 70) continue;
      const d = pointInPolygon(x, z, b.footprint) ? 0 : distanceToPolyline(x, z, b.footprint, true);
      if (d < gap) {
        gap = d;
        best = b;
      }
    }
    return best?.style === 'home' ? best : null;
  }

  /** Halfway to the neighbour behind, or a few metres past the house when nobody lives there. */
  function yardDepth({ p, n }: { p: Point; n: Point }, owner: Building): number {
    let passed = 0;
    for (let d = 1; d <= STREETSCAPE.lotDepth; d += 0.5) {
      const [x, z] = [p[0] + n[0] * d, p[1] + n[1] * d];
      if (pointInPolygon(x, z, owner.footprint)) passed = d;
      else if (passed && (ownerOf(x, z) !== owner || d - passed > STREETSCAPE.yardReach / 2)) return d;
    }
    return passed ? passed + 2 : STREETSCAPE.lotDepth / 2;
  }

  /** Whether no earlier wall runs along here; `until` leaves out the lot being closed now. */
  function clearOfBarriers([x, z]: Point, until: number): boolean {
    for (let i = 0; i < until; i++) {
      const { from, to } = out.barriers[i]!;
      if (Math.abs(from[0] - x) < 8 && Math.abs(from[1] - z) < 8 && distanceToPolyline(x, z, [from, to]) < 1.3) return false;
    }
    return true;
  }

  /** Straight rows of low trees, only as deep as anybody can see from inside. */
  function plantOrchards(): void {
    const { row, step, depth, height } = STREETSCAPE.orchard;
    for (const { kind, polygon } of zone.areas) {
      if (kind !== 'orchard') continue;
      const xs = polygon.map((p) => p[0]);
      const zs = polygon.map((p) => p[1]);
      for (let z0 = Math.min(...zs); z0 < Math.max(...zs); z0 += row) {
        for (let x0 = Math.min(...xs); x0 < Math.max(...xs); x0 += step) {
          const [x, z] = [round(x0 + positionHash(x0, z0) * 0.7), round(z0 + positionHash(z0, x0) * 0.5)];
          if (positionHash(x, z) < 0.06 || !pointInPolygon(x, z, polygon)) continue;
          const inner = depthInside(x, z, zone.boundary);
          if (inner > -2.5 || inner < -depth || buildingGap(x, z) < 3 || kerbGap(x, z) < 2) continue;
          out.trees.push(tree(x, z, 'leafy', height));
        }
      }
    }
  }

  function plantGardens(): void {
    const { gardenGrid: g, gardenTreeChance, backdropDepth } = STREETSCAPE;
    // Trees go on past the edge, so the world does not end in an empty plain.
    const xs = zone.boundary.map((p) => p[0]);
    const zs = zone.boundary.map((p) => p[1]);
    for (let gx = Math.min(...xs) - backdropDepth; gx < Math.max(...xs) + backdropDepth; gx += g) {
      for (let gz = Math.min(...zs) - backdropDepth; gz < Math.max(...zs) + backdropDepth; gz += g) {
        const x = round(gx + (positionHash(gx, gz) - 0.5) * g * 0.8);
        const z = round(gz + (positionHash(gz, gx) - 0.5) * g * 0.8);
        if (positionHash(x, z + 5) > gardenTreeChance) continue;
        const depth = depthInside(x, z, zone.boundary);
        if (Math.abs(depth) < 2 || depth < -backdropDepth) continue; // clear of the hedge on the boundary
        if (reserved.some((ring) => pointInPolygon(x, z, ring) || distanceToPolyline(x, z, ring, true) < 1)) continue;
        if (!farFrom(out.barriers.flatMap((b) => [b.from, b.to, [(b.from[0] + b.to[0]) / 2, (b.from[1] + b.to[1]) / 2] as const]), x, z, 1)) continue;
        const gap = buildingGap(x, z);
        if (gap < 2.2 || gap > 40 || kerbGap(x, z) < STREETSCAPE.sidewalkWidth + 1.5) continue;
        if (!farFrom(out.trees.map((t) => t.at), x, z, 5)) continue;
        out.trees.push(tree(x, z, pick(['leafy', 'leafy', 'cypress', 'sparse', 'leafy'], positionHash(x, z)), [4, 9]));
      }
    }
  }
}

function tree(x: number, z: number, kind: Tree['kind'], [min, max]: readonly [number, number]): Tree {
  return { at: [x, z], kind, height: round(min + positionHash(x + 7, z) * (max - min)) };
}

/** Steps along a line parallel to the road. `side` 1 is the right of its direction. */
function walk(
  road: Road, side: 1 | -1, offset: number, step: number, first: number,
  visit: (x: number, z: number, dx: number, dz: number, along: number) => void,
): void {
  let travelled = 0;
  let next = first;
  for (let i = 0; i + 1 < road.points.length; i++) {
    const a = road.points[i]!;
    const b = road.points[i + 1]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length === 0) continue;
    const dx = (b[0] - a[0]) / length;
    const dz = (b[1] - a[1]) / length;
    for (; next <= travelled + length; next += step) {
      const t = next - travelled;
      visit(round(a[0] + dx * t - dz * offset * side), round(a[1] + dz * t + dx * offset * side), dx, dz, next);
    }
    travelled += length;
  }
}
