import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CHASE } from '../src/config/chase.ts';
import { GUNS } from '../src/config/weapons.ts';
import type { GameMap } from '../src/map/types.ts';
import { validateMap } from '../src/map/validateMap.ts';
import { lookDirection } from '../src/sim/chase.ts';
import type { Vec3 } from '../src/sim/shotWorld.ts';
import { IDLE, Simulation, type PlayerCommand, type SimEvent } from '../src/sim/simulation.ts';

const DT = 1 / 60;
const demo = validateMap(JSON.parse(readFileSync('public/maps/demo.json', 'utf8')));
const wall = (z: number) => ({ kind: 'plaster' as const, from: [-60, z] as [number, number], to: [60, z] as [number, number], height: 5 });
const field = (extra: Partial<GameMap> = {}): GameMap => validateMap({
  ...demo, halfSize: 200, boundary: [[-140, -140], [140, -140], [140, 140], [-140, 140]], spawn: [0, 100], roads: [], areas: [], fixtures: [], shopfronts: [],
  buildings: [], trees: [], barriers: [], cars: [], lamps: [], powerLines: [], weapons: [], hills: [], ...extra,
});
function run(sim: Simulation, seconds: number, command: Partial<PlayerCommand> = {}): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    sim.step({ ...IDLE, ...command }, DT);
    events.push(...sim.events);
  }
  return events;
}
const EYE: Vec3 = [0, 1.65, 100];
/** Distance of a point from the line the crosshair looks along. */
function offLine(p: Vec3, from: Vec3, dir: Vec3): number {
  const to = p.map((v, i) => v - from[i]!) as Vec3;
  const along = to[0] * dir[0] + to[1] * dir[1] + to[2] * dir[2];
  return Math.hypot(...to.map((v, i) => v - dir[i]! * along));
}

test.each([[0, 0], [0.4, 0.03], [-0.3, -0.01]])('bullets go where the crosshair is, at yaw %f and pitch %f', (yaw, pitch) => {
  for (const distance of [6, 20, 70]) {
    const sim = new Simulation(field({ barriers: [wall(100 - distance)] }));
    sim.arsenal.take({ gun: 'm16', magazine: 30, reserve: 0 });
    run(sim, 1, { yaw, pitch, aim: true });
    const shot = run(sim, DT * 2, { yaw, pitch, aim: true, fire: true }).find((e) => e.type === 'shot')!;
    const { pivot } = sim.chase(EYE, yaw, pitch);
    const hit = shot.hits[0]!;
    expect(offLine(hit.point, pivot, lookDirection(yaw, pitch))).toBeLessThan(Math.tan(GUNS.m16.spread.aim * 2) * hit.distance + 0.02);
  }
});

test('the camera hangs behind and above, and never on the other side of a wall', () => {
  const open = new Simulation(field()).chase(EYE, 0, 0);
  expect(open.camera[2] - EYE[2]).toBeCloseTo(CHASE.back);
  expect(open.camera[1]).toBeGreaterThan(EYE[1]);
  expect(open.back).toBeCloseTo(CHASE.back);
  const tight = new Simulation(field({ barriers: [wall(101)] })).chase(EYE, 0, 0);
  expect(tight.camera[2]).toBeLessThan(101);
  expect(tight.back).toBeLessThan(1);
  // Looking up lowers the camera, but not into the ground.
  expect(new Simulation(field()).chase(EYE, 0, 1.2).camera[1]).toBeGreaterThan(0);
});

test('a wall in front of the crosshair does not turn the gun sideways, and own eyes shoot straight', () => {
  const near = new Simulation(field({ barriers: [wall(99)] }));
  near.arsenal.take({ gun: 'pistol', magazine: 15, reserve: 0 });
  run(near, 1);
  const hit = run(near, DT * 2, { fire: true }).find((e) => e.type === 'shot')!.hits[0]!;
  expect(Math.abs(hit.point[0])).toBeLessThan(0.35);
  const eyes = new Simulation(field({ barriers: [wall(60)] }));
  eyes.arsenal.take({ gun: 'sniper', magazine: 5, reserve: 0 });
  run(eyes, 2, { firstPerson: true, aim: true });
  const straight = run(eyes, DT * 2, { firstPerson: true, aim: true, fire: true }).find((e) => e.type === 'shot')!.hits[0]!;
  expect(Math.hypot(straight.point[0], straight.point[1] - 1.65)).toBeLessThan(0.03);
});
