import { FLOOR_HEIGHT, MAP_LIMITS, ROAD_WIDTH } from '../config/mapConfig.ts';
import { FIXTURES } from '../config/fixtures.ts';
import { centroid, crossing, distanceToPolyline, pointInPolygon, signedArea } from './geometry.ts';
import { mergeMeasured, type Measured } from './measured.ts';
import { knownAt, squareBoundary, type Place } from './place.ts';
import { assignStyles, BLOCK_PLINTH, describeBuilding, dressStreets, setBack, type ObservedStyles } from './streetscape.ts';
import { MAP_VERSION, type Area, type AreaKind, type Barrier, type BarrierKind, type Building, type Fixture, type GameMap, type Point, type Road, type RoadKind } from './types.ts';

export interface MapSource {
  name: string;
  lat: number;
  lon: number;
  halfSize: number;
}

const METRES_PER_DEGREE = 111_195;
const ATTRIBUTION = '© OpenStreetMap contributors';
const HEIGHTS_ATTRIBUTION = 'Building heights: GlobalBuildingAtlas, Microsoft';

const ROAD_KIND: Record<string, RoadKind> = {
  primary: 'main', secondary: 'main', secondary_link: 'main', tertiary: 'main', tertiary_link: 'main',
  residential: 'street', unclassified: 'street', living_street: 'street', road: 'street',
  service: 'service',
  footway: 'path', path: 'path', pedestrian: 'path', steps: 'path', cycleway: 'path',
};
const AREA_KIND: Record<string, AreaKind> = {
  park: 'park', garden: 'park', playground: 'park', dog_park: 'park', pitch: 'pitch', parking: 'parking',
};

interface Way {
  id: number;
  tags: Record<string, string>;
  points: Point[];
}

/** Converts an Overpass `out geom` response into a game map. Pure: same input, same map. */
export function osmToMap(raw: unknown, source: MapSource, observed: ObservedStyles = {}, measured: readonly Measured[] = [], place: Place | null = null): GameMap {
  const ways = readWays(raw, source);
  const outlines: { id: string; footprint: Point[]; tags: Record<string, string> }[] = [];
  const roads: Road[] = [];
  const areas: Area[] = [];

  for (const way of ways) {
    if (place?.omitWays.includes(way.id)) continue;
    const name = (way.tags['name:he'] ?? way.tags.name ?? '').slice(0, MAP_LIMITS.maxNameLength);
    if (way.tags.building && way.tags.building !== 'no') {
      const footprint = toRing(way.points);
      const area = footprint ? signedArea(footprint) : 0;
      if (footprint && area >= 8 && isInside(centroid(footprint), source.halfSize)) {
        outlines.push({ id: `way/${way.id}`, footprint, tags: way.tags });
      }
      continue;
    }
    const areaKind = AREA_KIND[way.tags.leisure ?? way.tags.amenity ?? ''];
    if (areaKind) {
      const ring = toRing(way.points);
      const polygon = ring && clipRing(ring, source.halfSize);
      if (polygon) areas.push({ name, kind: areaKind, polygon });
      continue;
    }
    const mappedKind = ROAD_KIND[way.tags.highway ?? ''];
    // Roundabouts and the split ends of small streets carry one lane; one-way avenues keep their width.
    const oneLane = way.tags.junction === 'roundabout' || (way.tags.oneway === 'yes' && /^(tertiary|residential)$/.test(way.tags.highway ?? ''));
    const roadKind = mappedKind && oneLane ? 'lane' : mappedKind;
    if (roadKind && way.tags.tunnel !== 'yes') {
      for (const points of clipLine(way.points, source.halfSize)) roads.push({ name, kind: roadKind, points });
    }
  }

  if (place) roads.push(...place.roads);

  // Buildings need the finished street styles, so they come last.
  const styles = assignStyles(roads, observed);
  const tags = new Map(outlines.map((o) => [o.id, o.tags]));
  const boundary = place?.boundary ?? squareBoundary(source.halfSize);
  const { inside: near, outside } = mergeMeasured(outlines, measured, roads, source.halfSize);
  // A building that reaches over the boundary is solid too.
  const isReachable = ({ footprint }: { footprint: Point[] }) =>
    footprint.some(([x, z]) => pointInPolygon(x, z, boundary) || distanceToPolyline(x, z, boundary, true) < 1);
  const inside = near.filter(isReachable);
  const build = ({ id, footprint, height }: (typeof inside)[number]): Building => {
    const look = describeBuilding(footprint, height, styles);
    const mapped = mappedHeight(tags.get(id) ?? {});
    return { id, footprint, base: 0, ...look, ...(mapped && { height: mapped, floors: Math.max(1, Math.round(mapped / FLOOR_HEIGHT)) }) };
  };
  /** What people know about a building replaces what was measured, storey heights included. */
  const correct = (b: Building): Building[] => {
    const known = place && knownAt(place.known, b.footprint);
    if (!known) return setBack(b);
    if (known.absent) return [];
    const { at: _, parts, roofs, fence: __, absent: ___, ...facts } = known;
    const style = facts.style ?? b.style;
    const floors = facts.floors ?? b.floors;
    const height = style === 'shop' ? 3.5 : round(floors * 2.9 + (style === 'block' ? BLOCK_PLINTH : 0.3));
    return (parts ?? [b.footprint]).map((ring, i) => ({ ...b, ...facts, ...(roofs?.[i] && { roof: roofs[i] }), id: parts ? `${b.id}/${i}` : b.id, footprint: signedArea(ring) < 0 ? [...ring].reverse() : ring, floors, height, style }));
  };
  const buildings = inside.map(build).flatMap(correct);
  const backdrop = [...near.filter((b) => !isReachable(b)), ...outside].filter((b) => !(place && knownAt(place.known, b.footprint)?.absent)).map(build);
  if (place) areas.push(...place.areas);
  const dressing = dressStreets(roads, buildings, styles, { half: source.halfSize, boundary, areas }, backdrop);

  return {
    version: MAP_VERSION,
    name: source.name,
    attribution: measured.length ? `${ATTRIBUTION} · ${HEIGHTS_ATTRIBUTION}` : ATTRIBUTION,
    halfSize: source.halfSize,
    boundary,
    spawn: place?.spawn ?? pickSpawn(roads, buildings),
    buildings,
    backdrop,
    roads,
    areas,
    ...dressing,
    trees: [...(place?.trees ?? []), ...dressing.trees.filter(({ at }) => clearOf(place, at))],
    barriers: [...(place?.barriers ?? []), ...dressing.barriers.filter((b) => !handmade(b, place)).map((b) => ({ ...b, kind: knownFence(b, place, buildings) ?? b.kind }))],
    cars: [...(place?.cars ?? []), ...dressing.cars],
    fixtures: [...(place?.fixtures ?? []), ...(place ? closeRoads(boundary, roads) : [])],
    shopfronts: place?.shopfronts ?? [],
    hills: place?.hills ?? [],
    weapons: place?.weapons ?? [],
  };
}

/** Whether a generated fence would run along a place or a wall laid out by hand. */
function handmade({ from, to }: Barrier, place: Place | null): boolean {
  return [0.1, 0.5, 0.9].some((t) => {
    const [x, z] = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
    return !!place && (place.barriers.some((b) => distanceToPolyline(x, z, [b.from, b.to]) < 1.6)
      || place.areas.some((a) => pointInPolygon(x, z, a.polygon) || distanceToPolyline(x, z, a.polygon, true) < 1.6));
  });
}

/** Fences whose closest home is one somebody described. */
function knownFence({ from, to }: Barrier, place: Place | null, buildings: readonly Building[]): BarrierKind | undefined {
  const middle: Point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  const gap = (b: Building) => distanceToPolyline(middle[0], middle[1], b.footprint, true);
  for (const known of place?.known ?? []) {
    if (!known.fence || Math.hypot(known.at[0] - middle[0], known.at[1] - middle[1]) > 35) continue;
    const closest = buildings.reduce((best, b) => (gap(b) < gap(best) ? b : best));
    if (pointInPolygon(known.at[0], known.at[1], closest.footprint)) return known.fence;
  }
  return undefined;
}

/** Scattered trees keep away from everything placed by hand. */
function clearOf(place: Place | null, [x, z]: Point): boolean {
  if (!place) return true;
  const near = (at: Point, d: number) => Math.hypot(at[0] - x, at[1] - z) < d;
  if (place.roads.some((r) => distanceToPolyline(x, z, r.points) < ROAD_WIDTH[r.kind] / 2 + 0.8)) return false;
  return !place.trees.some((t) => near(t.at, t.kind === 'palm' ? 8 : 4)) && !place.fixtures.some((f) => near(f.at, Math.max(...FIXTURES[f.kind].size) / 2 + 1.5)) && !place.shopfronts.some((s) => near(s.at, 7));
}

/** Concrete roadblocks where the boundary cuts a road. */
function closeRoads(boundary: readonly Point[], roads: readonly Road[]): Fixture[] {
  const blocks: Fixture[] = [];
  boundary.forEach((a, i) => {
    const b = boundary[(i + 1) % boundary.length]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const u: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    for (const road of roads) {
      if (road.kind === 'path') continue;
      for (let k = 0; k + 1 < road.points.length; k++) {
        const hit = crossing(a, b, road.points[k]!, road.points[k + 1]!);
        if (!hit) continue;
        const step = FIXTURES.roadblock.size[0] + 0.15;
        // A slanted cut through the road needs a longer row.
        const [p, q] = [road.points[k]!, road.points[k + 1]!];
        const slant = Math.abs((u[0] * (q[1] - p[1]) - u[1] * (q[0] - p[0])) / Math.hypot(q[0] - p[0], q[1] - p[1]));
        const count = Math.min(9, Math.ceil(ROAD_WIDTH[road.kind] / Math.max(0.35, slant) / step));
        for (let n = 0; n < count; n++) {
          const d = (n - (count - 1) / 2) * step;
          const at: Point = [round(hit[0] + u[0] * d), round(hit[1] + u[1] * d)];
          if (!blocks.some((o) => Math.hypot(o.at[0] - at[0], o.at[1] - at[1]) < step * 0.8)) blocks.push({ kind: 'roadblock', at, yaw: round(Math.atan2(-u[1], u[0])) });
        }
      }
    }
  });
  return blocks;
}

const round = (v: number) => Math.round(v * 100) / 100;
const isInside = (p: Point, half: number) => Math.abs(p[0]) <= half && Math.abs(p[1]) <= half;

function readWays(raw: unknown, source: MapSource): Way[] {
  const elements = (raw as { elements?: unknown } | null)?.elements;
  if (!Array.isArray(elements)) throw new Error('Unexpected Overpass response: no elements list');
  const lonScale = METRES_PER_DEGREE * Math.cos((source.lat * Math.PI) / 180);
  const ways: Way[] = [];
  for (const element of elements) {
    if (element?.type !== 'way' || !Number.isSafeInteger(element.id) || !Array.isArray(element.geometry)) continue;
    const tags: Record<string, string> = {};
    for (const [k, v] of Object.entries(element.tags ?? {})) if (typeof v === 'string') tags[k] = v;
    const points: Point[] = [];
    for (const node of element.geometry) {
      if (!Number.isFinite(node?.lat) || !Number.isFinite(node?.lon)) continue;
      const p: Point = [round((node.lon - source.lon) * lonScale), round((source.lat - node.lat) * METRES_PER_DEGREE)];
      const last = points.at(-1);
      if (!last || last[0] !== p[0] || last[1] !== p[1]) points.push(p);
    }
    if (points.length >= 2 && points.length <= MAP_LIMITS.maxPointsPerShape) ways.push({ id: element.id, tags, points });
  }
  return ways;
}

function toRing(points: readonly Point[]): Point[] | null {
  const first = points[0]!;
  const last = points.at(-1)!;
  if (points.length < 4 || first[0] !== last[0] || first[1] !== last[1]) return null;
  const ring = points.slice(0, -1);
  return signedArea(ring) < 0 ? ring.reverse() : ring;
}

/** Height from the map itself, when somebody recorded it. */
function mappedHeight(tags: Record<string, string>): number | null {
  const height = Number.parseFloat(tags.height ?? '');
  const levels = Number.parseFloat(tags['building:levels'] ?? '');
  const metres = height > 0 ? height : levels * FLOOR_HEIGHT;
  return metres > 0 ? Math.min(MAP_LIMITS.maxHeight, Math.max(2.5, metres)) : null;
}

/** Liang-Barsky clip of each segment; a line that leaves and returns becomes several lines. */
function clipLine(points: readonly Point[], half: number): Point[][] {
  const lines: Point[][] = [];
  let current: Point[] = [];
  const flush = () => {
    if (current.length >= 2) lines.push(current);
    current = [];
  };
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    let t0 = 0;
    let t1 = 1;
    for (const [p, q] of [[-dx, a[0] + half], [dx, half - a[0]], [-dz, a[1] + half], [dz, half - a[1]]] as const) {
      if (p === 0) {
        if (q < 0) t1 = -1;
      } else if (p < 0) t0 = Math.max(t0, q / p);
      else t1 = Math.min(t1, q / p);
    }
    if (t0 >= t1) {
      flush();
      continue;
    }
    if (t0 > 0) flush();
    if (current.length === 0) current.push([round(a[0] + dx * t0), round(a[1] + dz * t0)]);
    current.push([round(a[0] + dx * t1), round(a[1] + dz * t1)]);
    if (t1 < 1) flush();
  }
  flush();
  return lines;
}

/** Sutherland-Hodgman clip against the map square. */
function clipRing(ring: readonly Point[], half: number): Point[] | null {
  let output: Point[] = [...ring];
  for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [1, -1]] as const) {
    const input = output;
    output = [];
    input.forEach((b, i) => {
      const a = input.at(i - 1)!;
      const da = half - a[axis] * sign;
      const db = half - b[axis] * sign;
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        output.push([round(a[0] + (b[0] - a[0]) * t), round(a[1] + (b[1] - a[1]) * t)]);
      }
      if (db >= 0) output.push(b);
    });
  }
  return output.length >= 3 && Math.abs(signedArea(output)) > 1 ? output : null;
}

/** The road vertex or midpoint closest to the centre that is not inside a building. */
function pickSpawn(roads: readonly Road[], buildings: readonly Building[]): Point {
  let best: Point = [0, 0];
  let bestDistance = Infinity;
  for (const road of roads) {
    if (road.kind === 'path') continue;
    road.points.forEach((a, i) => {
      const b = road.points[i + 1] ?? a;
      const p: Point = [round((a[0] + b[0]) / 2), round((a[1] + b[1]) / 2)];
      const d = Math.hypot(p[0], p[1]);
      if (d < bestDistance && !buildings.some((x) => pointInPolygon(p[0], p[1], x.footprint))) {
        best = p;
        bestDistance = d;
      }
    });
  }
  return best;
}
