import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CAR, PLAYER, VEHICLE } from '../src/config/gameConfig.ts';
import { depthInside, orientedBox, pointInPolygon } from '../src/map/geometry.ts';
import type { Car, GameMap, Point } from '../src/map/types.ts';
import { validateMap } from '../src/map/validateMap.ts';
import { Simulation, type PlayerCommand } from '../src/sim/simulation.ts';

const DT = 1 / 60;
const LOCAL = 'public/maps/local/neighborhood.json';
const demo = validateMap(JSON.parse(readFileSync('public/maps/demo.json', 'utf8')));
const idle: PlayerCommand = { strafe: 0, forward: 0, yaw: 0, pitch: 0, jump: false, sprint: false, crouch: false, use: false };
const field = (extra: Partial<GameMap> = {}): GameMap => validateMap({
  ...demo, halfSize: 200, boundary: [[-140, -140], [140, -140], [140, 140], [-140, 140]], spawn: [-1.6, 100], roads: [], areas: [], fixtures: [], shopfronts: [],
  buildings: [], trees: [], barriers: [], cars: [{ at: [0, 100], yaw: 0, kind: 'hatch' } satisfies Car], lamps: [], powerLines: [], ...extra,
});
const run = (sim: Simulation, seconds: number, command: Partial<PlayerCommand>) => {
  for (let i = 0; i < seconds / DT; i++) sim.step({ ...idle, ...command }, DT);
};
const seated = (map: GameMap) => {
  const sim = new Simulation(map);
  sim.step({ ...idle, use: true }, DT);
  sim.step(idle, DT);
  expect(sim.driving).toBe(0);
  return sim;
};
const boxOf = (car: { x: number; z: number; yaw: number }) => orientedBox([car.x, car.z], [-Math.sin(car.yaw), -Math.cos(car.yaw)], CAR.length / 2, CAR.width / 2);

test('top speed is two and a half times running, and no command goes faster', () => {
  expect(VEHICLE.maxSpeed).toBeCloseTo(PLAYER.sprintSpeed * 2.5);
  const sim = seated(field());
  let top = 0;
  for (let i = 0; i < 480; i++) {
    sim.step({ ...idle, forward: 1e9, sprint: true }, DT);
    top = Math.max(top, sim.cars[0]!.speed);
  }
  expect(top).toBeCloseTo(VEHICLE.maxSpeed);
  expect(sim.player.x).toBeCloseTo(0);
  expect(sim.player.z).toBeLessThan(0);
});

test('one press gets in, holding the key does not get out again, and a moving car keeps its driver', () => {
  const sim = new Simulation(field());
  expect(sim.carInReach()).toBe(0);
  run(sim, 1, { use: true });
  expect(sim.driving).toBe(0);
  run(sim, 1, { forward: 1 });
  sim.step({ ...idle, use: true }, DT);
  expect(sim.driving).toBe(0);
  run(sim, 2, { jump: true });
  sim.step({ ...idle, use: true }, DT);
  expect(sim.driving).toBeNull();
  expect(sim.player.x).toBeLessThan(sim.cars[0]!.x - CAR.width / 2 - PLAYER.radius + 0.01); // out by the left door
  // The car is solid where it was left, and free where it stood.
  const { x, z } = sim.cars[0]!;
  run(sim, 2, { forward: 1, yaw: -Math.PI / 2 });
  expect(pointInPolygon(sim.player.x, sim.player.z, boxOf({ x, z, yaw: sim.cars[0]!.yaw }))).toBe(false);
});

test('right turns right, reverse is slow and covered cars stay locked', () => {
  const sim = seated(field());
  run(sim, 1.5, { forward: 1, strafe: 1 });
  expect(sim.cars[0]!.x).toBeGreaterThan(0.5);
  expect(sim.cars[0]!.yaw).toBeLessThan(0);
  const back = seated(field());
  run(back, 5, { forward: -1 });
  expect(back.cars[0]!.speed).toBeCloseTo(-VEHICLE.reverseSpeed);
  expect(new Simulation(field({ cars: [{ at: [0, 100], yaw: 0, kind: 'covered' }] })).carInReach()).toBeNull();
});

test('a thin wall stops a car at full speed', () => {
  const sim = seated(field({ barriers: [{ from: [-60, 0], to: [60, 0], height: 1, kind: 'panel' }] }));
  let crash = 0;
  for (let i = 0; i < 600; i++) {
    sim.step({ ...idle, forward: 1 }, DT);
    crash = Math.max(crash, sim.impact);
    expect(sim.cars[0]!.z).toBeGreaterThan(CAR.length / 2);
  }
  expect(crash).toBeGreaterThan(10);
});

test('nobody gets in through a fence, or out into a wall', () => {
  const fence: Point[][] = [[[-1.15, 80], [-1.15, 120]]];
  const wall = (list: Point[][]) => list.map(([from, to]) => ({ from: from!, to: to!, height: 2, kind: 'plaster' as const }));
  const outside = new Simulation(field({ spawn: [-1.75, 100], barriers: wall(fence) }));
  outside.step({ ...idle, use: true }, DT);
  expect(outside.driving).toBeNull();
  const inside = new Simulation(field({ spawn: [1.6, 100], barriers: wall(fence) }));
  inside.step({ ...idle, use: true }, DT);
  inside.step(idle, DT);
  expect(inside.driving).toBe(0);
  inside.step({ ...idle, use: true }, DT);
  expect(inside.driving).toBeNull();
  expect(inside.player.x).toBeGreaterThan(1); // the left door is blocked
});

test('wild driving around the local map never enters a building or leaves the map, and repeats exactly', () => {
  if (!existsSync(LOCAL)) return; // private file, absent in a fresh clone
  const map = validateMap(JSON.parse(readFileSync(LOCAL, 'utf8')));
  const start = map.cars.filter((c) => c.kind !== 'covered' && depthInside(c.at[0], c.at[1], map.boundary) > 10).slice(0, 12);
  const drive = (car: Car) => {
    const sim = new Simulation({ ...map, spawn: [car.at[0] - Math.cos(car.yaw) * 1.6, car.at[1] + Math.sin(car.yaw) * 1.6] });
    sim.step({ ...idle, use: true }, DT);
    let seed = 11;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    let command = idle;
    let bad = 0;
    let far = 0;
    for (let i = 0; i < 3000 && sim.driving !== null; i++) {
      if (i % 50 === 0) command = { ...idle, forward: random() < 0.75 ? 1 : -1, strafe: random() * 2 - 1 };
      sim.step(command, DT);
      const { x, z, yaw } = sim.cars[sim.driving]!;
      far = Math.max(far, Math.hypot(x - car.at[0], z - car.at[1]));
      for (const d of VEHICLE.hull) {
        const [px, pz] = [x - Math.sin(yaw) * d, z - Math.cos(yaw) * d];
        if (depthInside(px, pz, map.boundary) < 0) bad++;
        for (const b of map.buildings) if (b.base === 0 && Math.abs(b.footprint[0]![0] - px) < 60 && pointInPolygon(px, pz, b.footprint)) bad++;
      }
    }
    return { drove: sim.driving !== null, bad, far, player: { ...sim.player } };
  };
  const runs = start.map(drive);
  expect(runs.reduce((sum, r) => sum + r.bad, 0)).toBe(0);
  const drove = runs.filter((r) => r.drove);
  expect(drove.length).toBeGreaterThan(start.length / 2);
  expect(drove.filter((r) => r.far > 8).length).toBeGreaterThan(drove.length * 0.7);
  expect(drive(start[0]!)).toEqual(runs[0]);
});
