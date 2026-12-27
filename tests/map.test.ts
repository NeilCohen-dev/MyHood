import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { osmToMap } from '../src/map/osmToMap.ts';
import { readPlace } from '../src/map/place.ts';
import { validateMap } from '../src/map/validateMap.ts';

const demo = () => JSON.parse(readFileSync('public/maps/demo.json', 'utf8'));

test('demo map is valid', () => {
  expect(validateMap(demo()).buildings).toHaveLength(3);
});

test.each<[string, (m: any) => void]>([
  ['old version', (m) => (m.version = 1)],
  ['non-finite number', (m) => (m.buildings[0].height = Infinity)],
  ['number as text', (m) => (m.spawn = ['0', 0])],
  ['point far outside', (m) => (m.trees = [[1e9, 0]])],
  ['too many items', (m) => (m.trees = Array.from({ length: 5001 }, () => [0, 0]))],
  ['unknown road kind', (m) => (m.roads[0].kind = 'constructor')],
  ['very long name', (m) => (m.name = 'x'.repeat(5000))],
  ['missing list', (m) => delete m.areas],
  ['spawn outside the boundary', (m) => (m.boundary = [[50, 50], [70, 50], [70, 70]])],
  ['unknown fixture', (m) => (m.fixtures = [{ kind: '__proto__', at: [0, 0], yaw: 0 }])],
  ['unknown shop kind', (m) => (m.shopfronts = [{ kind: 'casino', at: [0, 0], yaw: 0, width: 5, text: 'x' }])],
  ['endless shop name', (m) => (m.shopfronts = [{ kind: 'kiosk', at: [0, 0], yaw: 0, width: 5, text: 'x'.repeat(5000) }])],
])('rejects %s', (_name, damage) => {
  const map = demo();
  damage(map);
  expect(() => validateMap(map)).toThrow();
});

test('drops unknown fields and disguising characters', () => {
  const map = demo();
  map.extra = 'x';
  map.name = 'a\u202eb';
  const clean = validateMap(map);
  expect(clean).not.toHaveProperty('extra');
  expect(clean.name).toBe('ab');
});

const M = 1 / 111_195;
const way = (id: number, tags: object, points: number[][]) => ({
  type: 'way', id, tags, geometry: points.map(([x, z]) => ({ lat: -z! * M, lon: x! * M })),
});
const source = { name: 't', lat: 0, lon: 0, halfSize: 100 };

test('converts OSM ways to metres, with x east and z south', () => {
  const map = osmToMap({ elements: [
    way(1, { building: 'yes', 'building:levels': '5' }, [[20, -30], [40, -30], [40, -10], [20, -10], [20, -30]]),
    way(2, { building: 'yes' }, [[500, 0], [520, 0], [520, 20], [500, 0]]),
    way(3, { highway: 'residential', name: 'רחוב' }, [[-300, 0], [300, 0]]),
    { type: 'way', id: 4, tags: { highway: 'residential' }, geometry: [null, {}] },
  ] }, source);
  expect(map.buildings).toHaveLength(1);
  expect(map.buildings[0]!.height).toBe(15);
  expect(map.buildings[0]!.footprint).toContainEqual([20, -30]);
  expect(map.roads).toEqual([{ name: 'רחוב', kind: 'street', points: [[-100, 0], [100, 0]] }]);
  expect(() => validateMap(map)).not.toThrow();
});

test('a road that leaves the map and returns becomes two roads', () => {
  const map = osmToMap({ elements: [way(1, { highway: 'residential' }, [[0, 0], [150, 0], [150, 50], [0, 50]])] }, source);
  expect(map.roads.map((r) => r.points)).toEqual([[[0, 0], [100, 0]], [[100, 50], [0, 50]]]);
});

test('a place file sets the boundary, corrects buildings and closes cut roads', () => {
  const place = readPlace({
    boundary: [[-60, -60], [-60, 60], [40, 60], [40, -60]], spawn: [0, 5],
    known: [{ at: [-30, -30], style: 'shop', floors: 1, roof: 'tiled', parts: [[[-40, -40], [-30, -40], [-30, -20], [-40, -20]], [[-30, -40], [-20, -40], [-20, -20], [-30, -20]]] }],
    shopfronts: [{ kind: 'grocery', at: [-30, -20], yaw: 0, width: 5, text: 'מכולת' }],
  });
  const square = (id: number, x: number, z: number) => way(id, { building: 'yes' }, [[x, z], [x + 20, z], [x + 20, z + 20], [x, z + 20], [x, z]]);
  const map = validateMap(osmToMap({ elements: [square(1, -40, -40), square(2, 60, -40), way(3, { highway: 'residential' }, [[-100, 0], [100, 0]])] }, source, {}, [], place));
  expect(map.buildings.map((b) => [b.style, b.floors])).toEqual([['shop', 1], ['shop', 1]]);
  expect(map.backdrop).toHaveLength(1);
  expect(map.spawn).toEqual([0, 5]);
  const blocks = map.fixtures.filter((f) => f.kind === 'roadblock').map((f) => f.at[0]);
  expect(new Set(blocks)).toEqual(new Set([-60, 40]));
  expect(() => readPlace({ boundary: 'x', spawn: [0, 0] })).toThrow();
});

test('a known home gets its real fence, and generated fences give way to hand-made places', () => {
  const home = (id: number, x: number) => way(id, { building: 'house' }, [[x, 8], [x + 12, 8], [x + 12, 18], [x, 18], [x, 8]]);
  const osm = { elements: [home(1, -30), home(2, 10), way(3, { highway: 'residential' }, [[-90, 0], [90, 0]])] };
  const build = (extra: object) => osmToMap(osm, source, {}, [], readPlace({ boundary: [[-80, -60], [-80, 60], [80, 60], [80, -60]], spawn: [0, 0], ...extra }));
  const near = (map: ReturnType<typeof build>, x: number) => map.barriers.filter((b) => Math.abs((b.from[0] + b.to[0]) / 2 - x) < 8 && b.from[1] > 0 && b.from[1] < 9);
  const fenced = build({ known: [{ at: [-24, 13], fence: 'picket' }] });
  expect(near(fenced, -24).length).toBeGreaterThan(0);
  expect(near(fenced, -24).every((b) => b.kind === 'picket')).toBe(true);
  expect(near(fenced, 16).some((b) => b.kind === 'picket')).toBe(false);
  const paved = build({ areas: [{ kind: 'plaza', polygon: [[2, 3], [30, 3], [30, 25], [2, 25]] }] });
  expect(near(fenced, 16).length).toBeGreaterThan(0);
  expect(near(paved, 16)).toEqual([]);
});

test('roundabouts become single lanes', () => {
  const map = osmToMap({ elements: [way(1, { highway: 'tertiary', junction: 'roundabout' }, [[0, 0], [10, 0], [10, 10], [0, 0]])] }, source);
  expect(map.roads[0]!.kind).toBe('lane');
});

test('rejects a response without elements', () => {
  expect(() => osmToMap({ remark: 'timeout' }, source)).toThrow();
});
