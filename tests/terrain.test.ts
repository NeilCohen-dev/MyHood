import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { MAP_LIMITS } from '../src/config/mapConfig.ts';
import { PLAYER } from '../src/config/gameConfig.ts';
import { groundHeight, groundNormal, pointOnHill } from '../src/map/terrain.ts';
import type { Hill } from '../src/map/types.ts';
import { validateMap } from '../src/map/validateMap.ts';
import { Simulation, type PlayerCommand } from '../src/sim/simulation.ts';

const DT = 1 / 60;
const demo = validateMap(JSON.parse(readFileSync('public/maps/demo.json', 'utf8')));
const hill: Hill = { at: [0, 0], radii: [20, 14], yaw: 0.4, height: 3 };
const field = {
  ...demo, halfSize: 200, boundary: [[-140, -140], [140, -140], [140, 140], [-140, 140]] as [number, number][], spawn: [0, 40] as [number, number],
  buildings: [], roads: [], areas: [], trees: [], barriers: [], powerLines: [], lamps: [], fixtures: [], shopfronts: [], hills: [hill],
  cars: [{ at: [3, 60] as [number, number], yaw: 0, kind: 'hatch' as const }],
};
const idle: PlayerCommand = { strafe: 0, forward: 0, yaw: 0, pitch: 0, jump: false, sprint: false, crouch: false, use: false };

test('a hill rises smoothly from level ground', () => {
  expect(groundHeight([hill], 0, 0)).toBeCloseTo(3);
  for (let a = 0; a < 6.3; a += 0.3) {
    const [x, z] = pointOnHill(hill, 1.001, a);
    expect(groundHeight([hill], x, z)).toBe(0);
    const [ix, iz] = pointOnHill(hill, 0.99, a);
    expect(groundHeight([hill], ix, iz)).toBeLessThan(0.01);
    for (let r = 0; r < 1; r += 0.05) {
      const [, up] = groundNormal([hill], ...pointOnHill(hill, r, a));
      expect(Math.sqrt(1 - up * up) / up).toBeLessThan(MAP_LIMITS.maxSlope);
    }
  }
  expect(groundNormal([], 5, 5)).toEqual([-0, 1, -0]);
});

test('running over a hill keeps the feet on the ground', () => {
  const sim = new Simulation(field);
  let top = 0;
  while (sim.player.z > -40) {
    sim.step({ ...idle, forward: 1, sprint: true }, DT);
    expect(sim.player.grounded).toBe(true);
    expect(sim.player.y).toBe(groundHeight(field.hills, sim.player.x, sim.player.z));
    top = Math.max(top, sim.player.y);
  }
  expect(top).toBeCloseTo(3, 1);
  expect(sim.player.y).toBe(0);
});

test('a jump on the slope starts and ends on the slope, uphill too', () => {
  for (const forward of [0, 1, -1]) {
    const sim = new Simulation({ ...field, spawn: [0, 8] });
    const start = sim.player.y;
    expect(start).toBeGreaterThan(0.5);
    sim.step({ ...idle, jump: true, forward, sprint: true }, DT);
    let air = 0;
    let top = 0;
    while (!sim.player.grounded && air < 200) {
      sim.step({ ...idle, forward, sprint: true }, DT);
      top = Math.max(top, sim.player.y);
      expect(sim.player.y).toBeGreaterThanOrEqual(groundHeight(field.hills, sim.player.x, sim.player.z) - 1e-9);
      air++;
    }
    expect(air).toBeGreaterThan(15);
    expect(top).toBeGreaterThan(start + 0.6);
    expect(sim.player.y).toBe(groundHeight(field.hills, sim.player.x, sim.player.z));
  }
});

test('a car drives over a hill and its driver gets out on the slope', () => {
  const sim = new Simulation({ ...field, spawn: [1.2, 60] });
  sim.step({ ...idle, use: true }, DT);
  expect(sim.driving).toBe(0);
  let top = 0;
  for (let i = 0; i < 1200 && sim.player.z > 5; i++) {
    sim.step({ ...idle, forward: 1 }, DT);
    top = Math.max(top, sim.player.y);
  }
  expect(top).toBeGreaterThan(1);
  for (let i = 0; i < 240; i++) sim.step({ ...idle, jump: true }, DT);
  sim.step({ ...idle, use: true }, DT);
  expect(sim.driving).toBe(null);
  expect(sim.player.y).toBe(groundHeight(field.hills, sim.player.x, sim.player.z));
});

test('crouching lowers the player over time, slows them, and prevents sprinting and jumping', () => {
  const sim = new Simulation({ ...field, hills: [] });
  sim.step({ ...idle, crouch: true }, DT);
  expect(sim.player.crouch).toBeGreaterThan(0);
  expect(sim.player.crouch).toBeLessThan(1);
  for (let i = 0; i < 60; i++) sim.step({ ...idle, crouch: true, forward: 1, sprint: true, jump: true }, DT);
  expect(sim.player.crouch).toBe(1);
  expect(sim.player.y).toBe(0);
  expect(Math.hypot(sim.player.vx, sim.player.vz)).toBeCloseTo(PLAYER.crouchSpeed);
  for (let i = 0; i < 60; i++) sim.step({ ...idle, forward: 1 }, DT);
  expect(sim.player.crouch).toBe(0);
  expect(Math.hypot(sim.player.vx, sim.player.vz)).toBeCloseTo(PLAYER.walkSpeed);
  sim.step({ ...idle, crouch: 'yes' } as unknown as PlayerCommand, DT);
  expect(sim.player.crouch).toBe(0);
});

test('hills that are too steep or under a house are refused', () => {
  const raw = JSON.parse(readFileSync('public/maps/demo.json', 'utf8'));
  expect(() => validateMap({ ...raw, hills: [{ at: [0, 0], radii: [4, 4], yaw: 0, height: 3 }] })).toThrow(/height/);
  expect(() => validateMap({ ...raw, hills: [{ at: [22, -22], radii: [30, 30], yaw: 0, height: 3 }] })).toThrow(/hill/);
  expect(() => validateMap({ ...raw, hills: undefined })).toThrow(/hills/);
  expect(validateMap({ ...raw, hills: [{ at: [0, 40], radii: [12, 12], yaw: 0, height: 2 }] }).hills).toHaveLength(1);
});
