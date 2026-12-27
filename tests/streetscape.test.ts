import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { ROAD_WIDTH } from '../src/config/mapConfig.ts';
import { STREET_STYLES } from '../src/config/streetStyles.ts';
import { boundingBox, distanceToPolyline, orientedBox, pointInPolygon, signedArea } from '../src/map/geometry.ts';
import { assignStyles, describeBuilding, dressStreets } from '../src/map/streetscape.ts';
import { squareBoundary } from '../src/map/place.ts';
import type { Building, Road } from '../src/map/types.ts';
import { validateMap } from '../src/map/validateMap.ts';

const road = (name: string, x: number): Road => ({ name, kind: 'street', points: [[x, -90], [x, 90]] });

test('a street without photos copies the closest street that has them', () => {
  const roads = [road('seen west', -60), road('unseen', 20), road('seen east', 50), road('', -50)];
  const styles = assignStyles(roads, { 'seen west': 'apartments', 'seen east': 'mixedHouses' });
  expect(roads.map((r) => styles.get(r))).toEqual(['apartments', 'mixedHouses', 'mixedHouses', 'apartments']);
});

test('all pieces of one street share a style, and no photos means the fallback', () => {
  const roads = [road('a', 0), road('long', 10), road('long', 400), road('b', 410)];
  const styles = assignStyles(roads, { a: 'leafyHouses', b: 'apartments' });
  expect(styles.get(roads[1]!)).toBe(styles.get(roads[2]!));
  expect(new Set(assignStyles(roads, {}).values())).toEqual(new Set(['leafyHouses']));
});

test('a residential street beside an avenue copies the next residential street', () => {
  const roads = [road('avenue', 0), road('homes', 80), road('side', 10), { ...road('wide', 12), kind: 'main' } satisfies Road];
  const styles = assignStyles(roads, { avenue: 'avenue', homes: 'mixedHouses' });
  expect(styles.get(roads[2]!)).toBe('mixedHouses');
  expect(styles.get(roads[3]!)).toBe('avenue');
});

test('the main street keeps its look to itself and parks cars in bays clear of posts and trees', () => {
  const main: Road = { ...road('main', 0), kind: 'main' };
  const roads = [main, road('side', 40), road('homes', 80)];
  const styles = assignStyles(roads, { main: 'mainStreet', homes: 'mixedHouses' });
  expect(styles.get(roads[1]!)).toBe('mixedHouses');
  const out = dressStreets([main], [], styles, { half: 100, boundary: squareBoundary(100), areas: [] });
  expect(out.cars.length).toBeGreaterThan(20);
  // Half on the road, half in the bay: more than half a road width away from the middle.
  for (const { at } of out.cars) expect(Math.abs(at[0])).toBeGreaterThan(ROAD_WIDTH.main / 2);
  for (const [x, z] of [...out.trees.map((t) => t.at), ...out.lamps, ...out.powerLines.flat()]) {
    for (const { at } of out.cars) expect(Math.abs(at[0] - x) > 1.1 || Math.abs(at[1] - z) > 2.3).toBe(true);
  }
});

test('street names that match object internals are not treated as photos', () => {
  const odd = road('constructor', 0);
  expect(assignStyles([odd], {}).get(odd)).toBe('leafyHouses');
});

test('buildings follow the nearest street that describes buildings', () => {
  const roads = [road('avenue', 0), road('towers', 30)];
  const styles = assignStyles(roads, { avenue: 'avenue', towers: 'apartments' });
  expect(describeBuilding(orientedBox([5, 0], [1, 0], 12.5, 10), null, styles).height).toBeGreaterThan(15);
  expect(describeBuilding(orientedBox([5, 0], [1, 0], 12.5, 10), null, styles).roof).toBe('flat');
});

test('street objects keep clear of roads and buildings', () => {
  const roads = [road('a', 0), { name: 'b', kind: 'street', points: [[-90, 0], [90, 0]] } satisfies Road];
  const buildings = [12, 40, -28, -60].flatMap((x) => [14, 44, -32, -64].map((z): Building => ({
    id: `${x},${z}`, footprint: orientedBox([x + 7, z + 7], [1, 0], 7, 6), base: 0, height: 6, floors: 2, roof: 'flat', wall: 'plaster', style: 'home',
  })));
  const styles = assignStyles(roads, { a: 'leafyHouses', b: 'mixedHouses' });
  const zone = { half: 100, boundary: squareBoundary(100), areas: [] };
  const out = dressStreets(roads, buildings, styles, zone);
  for (const list of [out.trees, out.barriers, out.cars, out.powerLines, out.lamps]) expect(list.length).toBeGreaterThan(0);
  const solid = [...out.trees.map((t) => t.at), ...out.lamps, ...out.powerLines.flat(), ...out.barriers.flatMap((b) => [b.from, b.to])];
  for (const [x, z] of solid) {
    for (const r of roads) expect(distanceToPolyline(x, z, r.points)).toBeGreaterThan(ROAD_WIDTH[r.kind] / 2);
    expect(buildings.some((b) => pointInPolygon(x, z, b.footprint))).toBe(false);
  }
  for (const car of out.cars) expect(Math.min(Math.abs(car.at[0]), Math.abs(car.at[1]))).toBeLessThan(ROAD_WIDTH.street / 2);
  expect(dressStreets(roads, buildings, styles, zone)).toEqual(out);
});

test('every private home gets a front wall with a gate, and blocks of flats none', () => {
  const roads = [road('a', 0)];
  const at = (x: number, z: number, style: Building['style']): Building => ({ id: `${x},${z}`, footprint: orientedBox([x, z], [1, 0], 6, 5), base: 0, height: 6, floors: 2, roof: 'flat', wall: 'plaster', style });
  const zone = { half: 100, boundary: squareBoundary(100), areas: [] };
  const buildings = [-50, -25, 0, 25, 50].flatMap((z) => [at(18, z, 'home'), at(-18, z, 'block')]);
  const { barriers } = dressStreets(roads, buildings, assignStyles(roads, { a: 'leafyHouses' }), zone);
  expect(barriers.every((b) => b.from[0] > 0)).toBe(true);
  for (const z of [-25, 0, 25]) {
    const front = barriers.filter((b) => Math.abs(b.from[0] - b.to[0]) < 0.1 && b.from[0] < 10 && Math.abs((b.from[1] + b.to[1]) / 2 - z) < 12.5);
    const length = front.reduce((sum, b) => sum + Math.abs(b.to[1] - b.from[1]), 0);
    expect(length).toBeGreaterThan(14);
    expect(length).toBeLessThan(23);
  }
});

test('boxes round-trip through the smallest rectangle', () => {
  const ring = orientedBox([3, -4], [0.6, 0.8], 9, 4);
  expect(signedArea(ring)).toBeCloseTo(4 * 9 * 4);
  const box = boundingBox(ring);
  expect(box.halfLength).toBeCloseTo(9);
  expect(box.halfWidth).toBeCloseTo(4);
  expect(box.centre[0]).toBeCloseTo(3);
  expect(box.centre[1]).toBeCloseTo(-4);
});

test('the real map uses only known styles and passes validation', () => {
  const [styles, map] = ['private/street-styles.json', 'public/maps/local/neighborhood.json'];
  if (!existsSync(styles) || !existsSync(map)) return; // private files, absent in a fresh clone
  for (const style of Object.values(JSON.parse(readFileSync(styles, 'utf8')))) expect(STREET_STYLES).toHaveProperty(style as string);
  expect(() => validateMap(JSON.parse(readFileSync(map, 'utf8')))).not.toThrow();
});

test('an orchard is planted in rows outside the boundary only, and nothing else is scattered in it', () => {
  const polygon: [number, number][] = [[-10, -60], [90, -60], [90, 60], [-10, 60]];
  const boundary = squareBoundary(40);
  const out = dressStreets([], [], new Map(), { half: 150, boundary, areas: [{ name: '', kind: 'orchard', polygon }] });
  const inOrchard = out.trees.filter(({ at }) => pointInPolygon(at[0], at[1], polygon));
  expect(inOrchard.length).toBeGreaterThan(50);
  for (const { at, height } of inOrchard) {
    expect(pointInPolygon(at[0], at[1], boundary)).toBe(false);
    expect(height).toBeLessThan(4);
  }
});
