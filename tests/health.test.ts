import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { PLAYER, VEHICLE } from '../src/config/gameConfig.ts';
import { BODY, CRASH, HEALTH } from '../src/config/health.ts';
import { GRENADE, GUN_IDS, GUNS } from '../src/config/weapons.ts';
import type { GameMap } from '../src/map/types.ts';
import { validateMap } from '../src/map/validateMap.ts';
import { bulletDamage, crashDamage, Health } from '../src/sim/health.ts';
import type { Vec3 } from '../src/sim/shotWorld.ts';
import { IDLE, Simulation, type PlayerCommand, type SimEvent } from '../src/sim/simulation.ts';

const DT = 1 / 60;
const demo = validateMap(JSON.parse(readFileSync('public/maps/demo.json', 'utf8')));
const field = (extra: Partial<GameMap> = {}): GameMap => validateMap({
  ...demo, halfSize: 200, boundary: [[-140, -140], [140, -140], [140, 140], [-140, 140]], spawn: [0, 100], roads: [], areas: [], fixtures: [], shopfronts: [],
  buildings: [], trees: [], barriers: [], cars: [], lamps: [], powerLines: [], weapons: [], hills: [], ...extra,
});
const wall = (z: number, half = 6) => ({ kind: 'plaster' as const, from: [-half, z] as [number, number], to: [half, z] as [number, number], height: 2.5 });
function run(sim: Simulation, seconds: number, command: Partial<PlayerCommand> = {}): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    sim.step({ ...IDLE, ...command }, DT);
    events.push(...sim.events);
  }
  return events;
}
const grenadeAt = (sim: Simulation, at: Vec3) => sim.grenades.push({ id: 99, at, velocity: [0, 0, 0], fuse: DT / 2, resting: true });
const at = (sim: Simulation, height: number, metres: number): [Vec3, Vec3] => [[sim.player.x, height, sim.player.z - metres], [0, 0, 1]];

describe('health', () => {
  test('starts full, never goes below nothing, and refuses nonsense', () => {
    const health = new Health();
    expect(health.value).toBe(100);
    for (const bad of [NaN, -20, 0]) expect(health.hurt(bad, 'crash')).toBe(0);
    expect(health.value).toBe(100);
    expect(health.killedBy).toBeNull();
    expect(health.hurt(1e9, 'blast')).toBe(100);
    expect([health.value, health.dead, health.killedBy]).toEqual([0, true, 'blast']);
    expect(health.hurt(5, 'bullet')).toBe(0);
    expect(health.killedBy).toBe('blast');
  });

  test('walking, running and jumping for a while costs nothing', () => {
    const sim = new Simulation(field({ barriers: [wall(90)] }));
    run(sim, 4, { forward: 1, sprint: true, jump: true });
    expect(sim.health.value).toBe(100);
  });
});

describe('bullets from others', () => {
  test('hurt by where they land, and miss beside and above', () => {
    const lost = (height: number, crouch = false) => {
      const sim = new Simulation(field());
      run(sim, 0.5, { crouch });
      const part = sim.takeBullet('pistol', ...at(sim, height, 10));
      return [part, +(100 - sim.health.value).toFixed(6)];
    };
    expect(lost(1.62)).toEqual(['head', GUNS.pistol.damage * BODY.factor.head]);
    expect(lost(1.2)).toEqual(['body', GUNS.pistol.damage]);
    expect(lost(0.4)).toEqual(['legs', +(GUNS.pistol.damage * BODY.factor.legs).toFixed(6)]);
    expect(lost(1.9)).toEqual([null, 0]);
    expect(lost(1.62, true)).toEqual([null, 0]); // over a crouching player
    const sim = new Simulation(field());
    expect(sim.takeBullet('pistol', [sim.player.x + 0.5, 1.2, sim.player.z - 10], [0, 0, 1])).toBeNull();
    expect(sim.takeBullet('pistol', [sim.player.x, 1.2, sim.player.z - 10], [0, 0, -1])).toBeNull(); // the other way
  });

  test('stop at a wall', () => {
    const sim = new Simulation(field({ barriers: [wall(95)] }));
    expect(sim.takeBullet('sniper', ...at(sim, 1.2, 10))).toBeNull();
    expect(sim.health.value).toBe(100);
  });

  test.each(GUN_IDS)('%s gets weaker with distance and never stronger', (gun) => {
    const { damage, range } = GUNS[gun];
    expect(bulletDamage(gun, 0)).toBe(damage);
    expect(bulletDamage(gun, range)).toBeCloseTo(damage / 2);
    for (let d = 0; d < range; d += range / 20) expect(bulletDamage(gun, d + range / 20)).toBeLessThanOrEqual(bulletDamage(gun, d));
  });

  test('enough of them kill once, and the dead do nothing', () => {
    const sim = new Simulation(field());
    sim.arsenal.take({ gun: 'm16', magazine: 30, reserve: 0 });
    for (let i = 0; i < 6; i++) sim.takeBullet('m16', ...at(sim, 1.2, 10));
    expect(sim.events.filter((e) => e.type === 'death')).toEqual([{ type: 'death', cause: 'bullet' }]);
    const { x, z } = sim.player;
    const later = run(sim, 2, { forward: 1, fire: true, jump: true, use: true, take: true });
    expect(later).toEqual([]);
    expect(Math.hypot(sim.player.x - x, sim.player.z - z)).toBeLessThan(0.05);
    expect(sim.deadFor).toBeCloseTo(2);
  });
});

describe('blasts', () => {
  const lost = (sim: Simulation, metres: number) => {
    grenadeAt(sim, [sim.player.x, 0.05, sim.player.z - metres]);
    run(sim, DT);
    return 100 - sim.health.value;
  };

  test('kill close by, hurt less further off, and spare whoever is out of reach', () => {
    expect(lost(new Simulation(field()), 1)).toBe(100);
    const [near, far] = [lost(new Simulation(field()), 4), lost(new Simulation(field()), 7)];
    expect(near).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(0);
    expect(lost(new Simulation(field()), GRENADE.radius + 0.5)).toBe(0);
  });

  test('a wall in between protects', () => {
    expect(lost(new Simulation(field({ barriers: [wall(98)] })), 3)).toBe(0);
  });

  test('a grenade thrown at the ground in front costs the thrower most of it', () => {
    const sim = new Simulation(field());
    sim.arsenal.grenades = 1;
    run(sim, 0.8, { slot: 3 });
    run(sim, 0.5, { fire: true, pitch: -PLAYER.maxPitch });
    run(sim, 4);
    expect(sim.health.value).toBeLessThan(25);
  });
});

describe('crashes', () => {
  const car = { at: [1.6, 100] as [number, number], yaw: 0, kind: 'hatch' as const };
  const crash = (speed: number, barriers = [wall(80, 12)], carYaw = 0) => {
    const sim = new Simulation(field({ cars: [{ ...car, yaw: carYaw }], barriers }));
    sim.step({ ...IDLE, use: true }, DT);
    sim.step(IDLE, DT);
    expect(sim.driving).toBe(0);
    sim.cars[0]!.speed = speed;
    const events = run(sim, 3);
    return { sim, events };
  };

  test('a bump is harmless, a hard one hurts and full speed kills', () => {
    expect(crash(5).sim.health.value).toBe(100);
    const hard = crash(15);
    expect(hard.events.filter((e) => e.type === 'crash')).toHaveLength(1);
    expect(hard.sim.health.value).toBeGreaterThan(20);
    expect(hard.sim.health.value).toBeLessThan(90);
    const { sim, events } = crash(VEHICLE.maxSpeed);
    expect(sim.health.killedBy).toBe('crash');
    expect(events.filter((e) => e.type === 'death')).toHaveLength(1);
  });

  test('the same crash hurts the same wherever the tick falls', () => {
    const left = Array.from({ length: 8 }, (_, i) => crash(15, [wall(80 + i * 0.03, 12)]).sim.health.value);
    expect(Math.max(...left) - Math.min(...left)).toBeLessThan(3);
  });

  test('scraping along a wall does not kill', () => {
    const { sim, events } = crash(15, [{ kind: 'plaster', from: [-2, 90], to: [-2, 10], height: 2.5 }], 0.12);
    expect(events.length + sim.health.value).toBeGreaterThan(0);
    expect(sim.health.value).toBe(100);
  });

  test('the scale runs from harmless to deadly', () => {
    expect(crashDamage(CRASH.safe)).toBe(0);
    expect(crashDamage(CRASH.fatal)).toBe(HEALTH.full);
  });

  test('the car of a dead driver rolls to a stop and nobody gets out', () => {
    const { sim } = crash(0);
    sim.cars[0]!.speed = 6;
    for (let i = 0; i < 20; i++) sim.takeBullet('sniper', ...at(sim, 1.2, 10));
    expect(sim.health.dead).toBe(true);
    run(sim, 4, { forward: 1, use: true });
    expect(sim.cars[0]!.speed).toBe(0);
    expect(sim.driving).toBe(0);
  });
});
