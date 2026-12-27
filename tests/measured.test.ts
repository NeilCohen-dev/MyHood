import { expect, test } from 'vitest';
import { orientedBox, pointInPolygon, signedArea } from '../src/map/geometry.ts';
import { blockFloors, floorsFrom, isBlock, mergeMeasured, readMeasured } from '../src/map/measured.ts';
import { setBack } from '../src/map/streetscape.ts';
import type { Building, Point, Road } from '../src/map/types.ts';

const box = (x: number, z: number, l = 7, w = 6): Point[] => orientedBox([x, z], [1, 0], l, w);
const road: Road = { name: 'a', kind: 'street', points: [[0, -100], [0, 100]] };

test.each([
  [3.5, 20, 1], [4.4, 150, 1], [4.7, 800, 1], [5.8, 200, 2], [6.9, 300, 2], [8.2, 137, 3], [14.8, 1200, 6], [18.2, 1350, 7],
])('a building measured at %s m over %s m² has %s floors', (height, area, floors) => {
  const look = floorsFrom(height, area);
  expect(look.floors).toBe(floors);
  expect(look.storey).toBeGreaterThan(2.2);
  if (area < 420) expect(look.storey).toBeLessThan(3.4);
});

test('long rows are shared blocks and villas are not', () => {
  expect(isBlock(box(0, 0, 17, 5.5), 6.6)).toBe(true);
  expect(isBlock(box(0, 0, 10, 8), 5.8)).toBe(false);
  expect(isBlock(box(0, 0, 10, 9), 9.1)).toBe(true);
  expect([5.7, 6.6, 7, 9.1].map((h) => blockFloors(h).floors)).toEqual([2, 3, 3, 4]);
});

test('a higher measurement never gives a lower building', () => {
  let last = 0;
  for (let h = 2; h < 30; h += 0.1) {
    const { floors, storey } = floorsFrom(h, 200);
    expect(floors * storey).toBeGreaterThanOrEqual(last - 1e-9);
    last = floors * storey;
  }
});

test('measured heights reach the right outlines and missing buildings are added', () => {
  const mapped = [{ id: 'a', footprint: box(20, 0) }, { id: 'lonely', footprint: box(22, 40) }];
  const measured = [
    { ring: box(21, 1), height: 6 }, // same house, slightly shifted
    { ring: box(50, 0), height: 4 }, // missing from the map
    { ring: box(0, 50), height: 5 }, // on the road
    { ring: box(33, 0), height: 5 }, // half inside house a's neighbour space, touching nothing
    { ring: box(140, 0), height: 18 }, // beyond the edge
  ];
  const { inside, outside } = mergeMeasured(mapped, measured, [road], 100);
  expect(inside.map((b) => [b.footprint[0]![0], b.height])).toEqual([[13, 6], [15, 5], [43, 4], [26, 5]]);
  expect(outside.map((b) => b.height)).toEqual([18]);
});

test('without measurements the map stays as it was', () => {
  const mapped = [{ id: 'a', footprint: box(20, 0) }];
  expect(mergeMeasured(mapped, [], [road], 100)).toEqual({ inside: [{ ...mapped[0], height: null }], outside: [] });
});

test('an upper storey stands on the ground floor and stays inside it', () => {
  let split = 0;
  for (let x = 0; x < 120; x++) {
    const home: Building = { id: 'h', footprint: box(x * 3, x, 8, 6), base: 0, height: 6.3, floors: 2, roof: 'tiled', wall: 'plaster', style: 'home' };
    const parts = setBack(home);
    if (parts.length === 1) continue;
    split++;
    const [ground, upper] = parts as [Building, Building];
    expect(upper.base).toBe(ground.height);
    expect(upper.height).toBe(home.height);
    expect(signedArea(upper.footprint)).toBeLessThan(signedArea(ground.footprint));
    for (const [px, pz] of upper.footprint) expect(pointInPolygon(px, pz, ground.footprint)).toBe(true);
  }
  expect(split).toBeGreaterThan(5);
});

test.each([[null], [{}], [{ buildings: [{ ring: [[0, 0]], height: 3 }] }], [{ buildings: [{ ring: box(0, 0), height: 'x' }] }], [{ buildings: [{ ring: box(0, 0), height: 900 }] }]])('rejects a damaged heights file %#', (raw) => {
  expect(() => readMeasured(raw)).toThrow();
});
