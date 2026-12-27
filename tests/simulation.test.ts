import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CAR, PLAYER } from '../src/config/gameConfig.ts';
import { FIXTURES } from '../src/config/fixtures.ts';
import { depthInside, distanceToPolyline, orientedBox, pointInPolygon } from '../src/map/geometry.ts';
import { validateMap } from '../src/map/validateMap.ts';
import { Simulation, type PlayerCommand } from '../src/sim/simulation.ts';

const DT = 1 / 60;
const LOCAL = 'public/maps/local/neighborhood.json';
const load = (path: string) => validateMap(JSON.parse(readFileSync(path, 'utf8')));
const demo = load('public/maps/demo.json');
const idle: PlayerCommand = { strafe: 0, forward: 0, yaw: 0, pitch: 0, jump: false, sprint: false, crouch: false, use: false };

test('yaw 0 walks north at walking speed', () => {
  const sim = new Simulation(demo);
  for (let i = 0; i < 120; i++) sim.step({ ...idle, forward: 1 }, DT);
  expect(sim.player.x).toBeCloseTo(0);
  expect(sim.player.z).toBeLessThan(-9);
  expect(Math.hypot(sim.player.vx, sim.player.vz)).toBeCloseTo(PLAYER.walkSpeed);
});

test('hostile commands cannot exceed sprint speed or corrupt the state', () => {
  const sim = new Simulation(demo);
  const hostile = [
    { ...idle, forward: 1e9, strafe: 1e9, sprint: true },
    { ...idle, forward: NaN, yaw: Infinity, pitch: -Infinity },
    { forward: '1', strafe: {}, yaw: null, jump: 'yes' } as unknown as PlayerCommand,
  ];
  for (let i = 0; i < 600; i++) {
    sim.step(hostile[i % 3]!, DT);
    expect(Math.hypot(sim.player.vx, sim.player.vz)).toBeLessThanOrEqual(PLAYER.sprintSpeed + 1e-6);
  }
  expect(Object.values(sim.player).filter((v) => typeof v === 'number').every(Number.isFinite)).toBe(true);
});

test('jump rises, lands, and cannot be repeated in the air', () => {
  const sim = new Simulation(demo);
  let top = 0;
  for (let i = 0; i < 30; i++) {
    sim.step({ ...idle, jump: true }, DT);
    top = Math.max(top, sim.player.y);
  }
  expect(top).toBeGreaterThan(0.7);
  expect(top).toBeLessThan(1);
  for (let i = 0; i < 60; i++) sim.step(idle, DT);
  expect(sim.player.y).toBe(0);
});

test.each([['demo', 'public/maps/demo.json'], ['local', LOCAL]])(
  'random running on the %s map never enters a building or car or leaves the map, and repeats exactly',
  (name, path) => {
    if (name === 'local' && !existsSync(path)) return; // private file, absent in a fresh clone
    const map = load(path);
    const run = () => {
      const sim = new Simulation(map);
      let seed = 7;
      const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
      const solids = [
        ...map.buildings.map((b) => b.footprint),
        ...map.cars.map((c) => orientedBox(c.at, [-Math.sin(c.yaw), -Math.cos(c.yaw)], CAR.length / 2, CAR.width / 2)),
      ];
      let yaw = 0;
      let bad = 0;
      for (let i = 0; i < 12_000; i++) {
        if (i % 45 === 0) yaw = random() * Math.PI * 2;
        sim.step({ ...idle, forward: 1, sprint: true, yaw }, DT);
        const { x, z } = sim.player;
        if (depthInside(x, z, map.boundary) < PLAYER.radius - 0.02) bad++;
        for (const ring of solids) {
          const [bx, bz] = ring[0]!;
          if (Math.hypot(bx - x, bz - z) < 120 && pointInPolygon(x, z, ring) && distanceToPolyline(x, z, ring, true) > 0.05) bad++;
        }
      }
      return { bad, player: { ...sim.player } };
    };
    const first = run();
    expect(first.bad).toBe(0);
    expect(run()).toEqual(first);
  },
);

test('a boundary with an inner corner holds the player on every side', () => {
  const boundary: [number, number][] = [[-20, -20], [20, -20], [20, 20], [0, 20], [0, 0], [-20, 0]];
  const map = validateMap({ ...demo, boundary, spawn: [10, -10], buildings: [], trees: [], barriers: [], cars: [], lamps: [], powerLines: [] });
  for (let turn = 0; turn < 16; turn++) {
    const sim = new Simulation(map);
    for (let i = 0; i < 400; i++) {
      sim.step({ ...idle, forward: 1, sprint: true, yaw: (turn * Math.PI) / 8 + Math.floor(i / 100) * 0.9 }, DT);
      expect(depthInside(sim.player.x, sim.player.z, map.boundary)).toBeGreaterThan(PLAYER.radius - 0.02);
    }
  }
});

test('players bump into playground equipment but walk under a shade sail', () => {
  const walk = (kind: string, yaw: number) => {
    const map = validateMap({ ...demo, buildings: [], trees: [], barriers: [], cars: [], lamps: [], powerLines: [], fixtures: [{ kind, at: [0, -8], yaw }] });
    const sim = new Simulation(map);
    for (let i = 0; i < 240; i++) sim.step({ ...idle, forward: 1 }, DT);
    return sim.player.z;
  };
  expect(walk('shade', 0)).toBeLessThan(-15);
  expect(walk('slide', 0)).toBeCloseTo(-8 + FIXTURES.slide.size[1] / 2 + PLAYER.radius, 1);
  expect(walk('slide', Math.PI / 2)).toBeCloseTo(-8 + FIXTURES.slide.size[0] / 2 + PLAYER.radius, 1);
});

test('a railing stops players, painted lines do not', () => {
  const walk = (extra: object) => {
    const sim = new Simulation(validateMap({ ...demo, buildings: [], trees: [], barriers: [], cars: [], lamps: [], powerLines: [], fixtures: [], ...extra }));
    for (let i = 0; i < 240; i++) sim.step({ ...idle, forward: 1 }, DT);
    return sim.player.z;
  };
  expect(walk({ barriers: [{ kind: 'railing', from: [-5, -8], to: [5, -8], height: 0.95 }] })).toBeGreaterThan(-8);
  expect(walk({ fixtures: [{ kind: 'bayLine', at: [0, -8], yaw: Math.PI / 2 }] })).toBeLessThan(-15);
});

test('the covered terrace is entered through its opening only', () => {
  const walk = (x: number) => {
    const map = validateMap({ ...demo, buildings: [], trees: [], barriers: [], cars: [], lamps: [], powerLines: [], fixtures: [{ kind: 'terrace', at: [x, -8], yaw: 0 }] });
    const sim = new Simulation(map);
    for (let i = 0; i < 240; i++) sim.step({ ...idle, forward: 1 }, DT);
    return sim.player.z;
  };
  const front = -8 + FIXTURES.terrace.size[1] / 2;
  expect(walk(0)).toBeLessThan(-8);
  expect(walk(2.5)).toBeGreaterThan(front);
  expect(walk(-3.4)).toBeGreaterThan(front);
});

test('core, map and sim stay free of rendering, UI and input imports', () => {
  for (const dir of ['core', 'map', 'sim', 'config']) {
    for (const file of readdirSync(`src/${dir}`)) {
      const code = readFileSync(`src/${dir}/${file}`, 'utf8');
      expect(code, `${dir}/${file}`).not.toMatch(/from '(three|\.\.\/(render|ui|input|app)\/)/);
    }
  }
});
