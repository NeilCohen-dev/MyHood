import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { BOMBER, BOSS, BREEDS, type BreedId } from '../src/config/breeds.ts';
import { CASH, SHOP, type ItemId } from '../src/config/economy.ts';
import { CAR_HEALTH, PLAYER } from '../src/config/gameConfig.ts';
import { DIFFICULTIES, ZOMBIE } from '../src/config/modes.ts';
import { SUPPLIES, type SupplyKind } from '../src/config/supplies.ts';
import { GUNS, MELEE } from '../src/config/weapons.ts';
import type { GameMap } from '../src/map/types.ts';
import { validateMap } from '../src/map/validateMap.ts';
import type { Zombie } from '../src/sim/horde.ts';
import { IDLE, sanitizeCommand, Simulation, type PlayerCommand, type SimEvent } from '../src/sim/simulation.ts';
import type { Supplies } from '../src/sim/supplies.ts';

const DT = 1 / 60;
const LOCAL = 'public/maps/local/neighborhood.json';
const demo = validateMap(JSON.parse(readFileSync('public/maps/demo.json', 'utf8')));
const local = existsSync(LOCAL) ? validateMap(JSON.parse(readFileSync(LOCAL, 'utf8'))) : null;
const field = (extra: Partial<GameMap> = {}): GameMap => validateMap({
  ...demo, halfSize: 200, boundary: [[-140, -140], [140, -140], [140, 140], [-140, 140]], spawn: [0, 0], roads: [], areas: [], fixtures: [], shopfronts: [],
  buildings: [], trees: [], barriers: [], cars: [], lamps: [], powerLines: [], weapons: [], hills: [], ...extra,
});
const start = (map = field()) => new Simulation(map, { kind: 'zombies', difficulty: 'normal' });
function run(sim: Simulation, seconds: number, command: Partial<PlayerCommand> = {}, each?: () => void): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    sim.step({ ...IDLE, ...command }, DT);
    events.push(...sim.events);
    each?.();
  }
  return events;
}
const of = <T extends SimEvent['type']>(events: SimEvent[], type: T) => events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

/** Plays until one of this kind arrives, and leaves it alone with the player. */
function meet(sim: Simulation, breed: BreedId): Zombie {
  const horde = sim.horde!;
  horde.wave = Math.max(BREEDS[breed].from, 1) - 1;
  for (let i = 0; i < 60 * 400; i++) {
    sim.step(IDLE, DT);
    sim.health.heal(100);
    const found = horde.zombies.find((z) => z.breed === breed);
    if (found) {
      horde.zombies.splice(0, Infinity, found);
      horde.waiting = 0;
      return found;
    }
    // Others make room, without ending the wave.
    if (horde.zombies.length > 6) horde.zombies.splice(0, 5);
  }
  throw new Error(`No ${breed} came`);
}
const put = (z: Zombie, x: number, at: number) => Object.assign(z, { x, z: at, vx: 0, vz: 0 });

describe('kinds of zombies', () => {
  test('the first wave has only walkers, and a boss comes with every fifth', () => {
    const sim = start();
    run(sim, ZOMBIE.calm + 6);
    expect(sim.horde!.zombies.every((z) => z.breed === 'walker')).toBe(true);
    const other = start();
    other.horde!.wave = BOSS.every - 1;
    const events = run(other, ZOMBIE.calm + 5);
    expect(of(events, 'boss')).toHaveLength(1);
    expect(of(events, 'wave')[0]!.count).toBe(DIFFICULTIES.normal.first + DIFFICULTIES.normal.more * (BOSS.every - 1) + 1);
    expect(other.horde!.boss!.health).toBeGreaterThan(DIFFICULTIES.normal.health * 10);
  });

  test('nobody is faster than a running player, and a runner beats a walker', () => {
    const sim = start();
    const runner = meet(sim, 'runner');
    expect(runner.speed).toBeGreaterThan(DIFFICULTIES.normal.speed[0] * 1.3);
    expect(ZOMBIE.fastest).toBeLessThan(PLAYER.sprintSpeed);
  });

  test('a bomber bursts beside the player and hurts them, but not from afar', () => {
    const sim = start();
    const z = meet(sim, 'bomber');
    put(z, 0, -3);
    const events = run(sim, 3);
    expect(of(events, 'hiss')).toHaveLength(1);
    expect(of(events, 'explosion')).toMatchObject([{ of: 'bomber' }]);
    expect(of(events, 'hurt').some((e) => e.cause === 'burst' && e.amount > 10)).toBe(true);
    const safe = start();
    const far = meet(safe, 'bomber');
    put(far, 0, -BOMBER.blast.radius - 6);
    safe.horde!.hurt(far, 1e6);
    const after = run(safe, 0.2);
    expect(of(after, 'explosion')).toHaveLength(1);
    expect(of(after, 'hurt')).toHaveLength(0);
  });

  test('a big one is hit where it is big', () => {
    const sim = start();
    const z = meet(sim, 'boss');
    put(z, 0, -10);
    const top = 1.6 * z.size;
    expect(sim.horde!.meet([0, top, 0], [0, 0, -1], 50)?.part).toBe('head');
    expect(sim.horde!.meet([0, 1.65, 0], [0, 0, -1], 50)?.part).toBe('body');
  });

  test('a boss survives a car, which stops; others do not', () => {
    const map = field({ cars: [{ at: [1.6, 0], yaw: 0, kind: 'hatch' }] });
    const sim = start(map);
    const z = meet(sim, 'boss');
    sim.step({ ...IDLE, use: true }, DT);
    expect(sim.driving).toBe(0);
    const car = sim.cars[0]!;
    put(z, car.x, car.z - 3.5);
    car.speed = 15;
    const events = run(sim, 0.4);
    expect(of(events, 'runOver')).toMatchObject([{ killed: false }]);
    expect(z.health).toBeLessThan(z.fullHealth);
    expect(z.deadFor).toBe(0);
    expect(car.speed).toBeLessThan(3);
    expect(car.health).toBeLessThan(CAR_HEALTH.full - 20);
  });
});

describe('knife', () => {
  test('hurts and pushes back whoever is in front, and nobody behind', () => {
    const sim = start();
    const z = meet(sim, 'walker');
    put(z, 0, -1.5);
    const before = z.health;
    const events = run(sim, MELEE.lands + 0.1, { melee: true });
    expect(of(events, 'melee')).toHaveLength(1);
    expect(of(events, 'stab')).toHaveLength(1);
    expect(z.health).toBeCloseTo(before - MELEE.damage);
    run(sim, 0.2);
    expect(z.z).toBeLessThan(-1.7);
    run(sim, MELEE.again);
    put(z, 0, 1.5);
    expect(of(run(sim, MELEE.again - 0.05, { melee: true }), 'stab')).toHaveLength(0);
  });

  test('holding the key does not beat its rate, and no shot falls during a blow', () => {
    const sim = start();
    run(sim, 1);
    const events = run(sim, 3, { melee: true, fire: true });
    expect(of(events, 'melee').length).toBeLessThanOrEqual(Math.ceil(3 / MELEE.again));
    expect(of(run(sim, 0.3, { melee: true, fire: true }), 'shot').length).toBeLessThanOrEqual(1);
  });
});

describe('shop', () => {
  const map = field({ shopfronts: [{ kind: 'kiosk', at: [0, -4], yaw: 0, width: 5, text: 'Test' }, { kind: 'grocery', at: [40, 0], yaw: 0, width: 5, text: 'Other' }] });
  const number = (id: ItemId) => SHOP.items.findIndex((i) => i.id === id) + 1;

  test('sells only at the kiosk, only for money, and never twice for one press of nothing', () => {
    const sim = start(map);
    expect(sim.shopInReach()).toBe(true);
    expect(of(run(sim, 0.1, { buy: number('m16') }), 'bought')).toHaveLength(0);
    sim.shop!.cash = 1500;
    expect(of(run(sim, 0.2, { buy: number('m16') }), 'bought')).toEqual([{ type: 'bought', item: 'm16' }]);
    expect(sim.shop!.cash).toBe(100);
    expect(sim.arsenal.long).toEqual({ gun: 'm16', magazine: GUNS.m16.magazine, reserve: GUNS.m16.maxReserve });
    sim.shop!.cash = 1e6;
    Object.assign(sim.player, { x: 40, z: 2 });
    expect(sim.shopInReach()).toBe(false);
    expect(of(run(sim, 0.1, { buy: number('uzi') }), 'bought')).toHaveLength(0);
  });

  test('refuses what would be wasted, and upgrades grow dearer until the last level', () => {
    const sim = start(map);
    sim.shop!.cash = 1e6;
    expect(sim.shop!.buy(number('medkit'))).toBeNull();
    expect(sim.shop!.buy(number('ammo'))).toBeNull();
    const steps = SHOP.items.find((i) => i.id === 'armour')!.steps!;
    const prices = Array.from({ length: steps }, () => {
      const before = sim.shop!.cash;
      expect(sim.shop!.buy(number('armour'))).toBe('armour');
      return before - sim.shop!.cash;
    });
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    expect(sim.shop!.buy(number('armour'))).toBeNull();
    expect(SHOP.armour * steps).toBeLessThan(1);
  });

  test('armour and hollow points do what they say', () => {
    const [plain, better] = [start(map), start(map)];
    better.shop!.armour = 2;
    better.shop!.power = 1;
    for (const sim of [plain, better]) sim.takeBullet('m16', [0, 1.2, 8], [0, 0, -1]);
    expect(100 - better.health.value).toBeCloseTo((100 - plain.health.value) * (1 - 2 * SHOP.armour));
  });

  test('commands from outside are cut to what exists', () => {
    for (const buy of [-3, NaN, 1e9, 2.7, '4' as unknown as number]) {
      const clean = sanitizeCommand({ ...IDLE, buy }).buy;
      expect(Number.isInteger(clean) && clean >= 0 && clean <= SHOP.items.length).toBe(true);
    }
  });

  test('killing, clearing and calling the next wave early pay', () => {
    const sim = start(map);
    const z = meet(sim, 'walker');
    const before = sim.shop!.cash;
    sim.horde!.hurt(z, 1e6, true);
    run(sim, 0.1);
    expect(sim.shop!.cash).toBe(before + CASH.kill + CASH.head + CASH.wave + CASH.moreByWave * sim.horde!.wave);
    const events = run(sim, 0.1, { ready: true });
    expect(of(events, 'wave')).toHaveLength(1);
    expect(sim.shop!.cash).toBe(before + CASH.kill + CASH.head + CASH.wave + CASH.moreByWave * (sim.horde!.wave - 1) + CASH.early);
    // Nothing to gain while a wave is on.
    const now = sim.shop!.cash;
    run(sim, 0.5, { ready: true });
    expect(sim.shop!.cash).toBe(now);
  });
});

describe('supplies', () => {
  const drop = (sim: Simulation, kind: SupplyKind) => (sim as unknown as { things: Supplies }).things.drop(kind, 0, 0);

  test('first aid heals only the wounded and comes back later', () => {
    const sim = new Simulation(field({ lamps: [[20, 0]] }));
    const kit = sim.supplies[0]!;
    expect(kit.kind).toBe('medkit');
    Object.assign(sim.player, { x: kit.x, z: kit.z });
    expect(of(run(sim, 0.1), 'supply')).toHaveLength(0);
    sim.health.hurt(80, 'crash');
    expect(of(run(sim, 0.1), 'supply')).toHaveLength(1);
    expect(sim.health.value).toBe(20 + SUPPLIES.medkit.heal);
    expect(kit.away).toBeGreaterThan(0);
    run(sim, SUPPLIES.medkit.returnAfter + 0.2);
    expect(sim.health.value).toBe(20 + SUPPLIES.medkit.heal * 2 > 100 ? 100 : 20 + SUPPLIES.medkit.heal * 2);
  });

  test('double damage doubles for a while, the bomb clears the street but not a boss, and forgotten ones vanish', () => {
    const sim = start();
    drop(sim, 'double');
    expect(of(run(sim, DT), 'supply')).toEqual([{ type: 'supply', kind: 'double' }]);
    expect(sim.double).toBe(SUPPLIES.bonus.double);
    const z = meet(sim, 'boss');
    put(z, 30, 0);
    const before = z.health;
    drop(sim, 'nuke');
    run(sim, DT * 2);
    expect(before - z.health).toBeCloseTo(z.fullHealth * SUPPLIES.bonus.boss);
    Object.assign(sim.player, { x: 60 });
    drop(sim, 'ammo');
    run(sim, SUPPLIES.bonus.stays + 0.5, {}, () => sim.health.heal(100));
    expect(sim.supplies.filter((s) => s.stays !== null && s.x === 0)).toHaveLength(0);
  });
});

describe('car damage', () => {
  const map = field({ cars: [{ at: [1.6, 0], yaw: 0, kind: 'hatch' }, { at: [6, 0], yaw: 0, kind: 'hatch' }, { at: [60, 0], yaw: 0, kind: 'hatch' }] });

  test('a car that is shot long enough burns, blows up, sets off its neighbour and is gone for good', () => {
    const sim = new Simulation(map);
    sim.arsenal.take({ gun: 'm16', magazine: 30, reserve: 90 });
    sim.player.x = 1.6;
    sim.player.z = 14;
    run(sim, 1, { firstPerson: true });
    const events = run(sim, 4, { firstPerson: true, fire: true, aim: true, pitch: -0.07 });
    expect(of(events, 'carFire')).toEqual([{ type: 'carFire', index: 0 }]);
    const later = run(sim, CAR_HEALTH.burns * 2 + 1);
    expect(of(later, 'carGone').map((e) => e.index)).toEqual([0, 1]);
    expect(sim.cars.map((c) => c.wreck)).toEqual([true, true, false]);
    Object.assign(sim.player, { x: 0.2, z: 0 });
    expect(sim.carInReach()).toBeNull();
    expect(sim.health.dead).toBe(false);
  });

  test('a driver has time to jump out, and dies if they do not', () => {
    for (const leaves of [true, false]) {
      const sim = new Simulation(map);
      sim.step({ ...IDLE, use: true }, DT);
      expect(sim.driving).toBe(0);
      sim.cars[0]!.health = 1;
      sim.takeBullet('m16', [0, 1, 0], [1, 0, 0]);
      (sim as unknown as { harmCar(i: number, n: number): void }).harmCar(0, 5);
      sim.step(IDLE, DT);
      if (leaves) {
        sim.step({ ...IDLE, use: true }, DT);
        expect(sim.driving).toBeNull();
        run(sim, 3, { forward: 1, sprint: true });
      }
      run(sim, CAR_HEALTH.burns);
      expect(sim.health.dead).toBe(!leaves);
      if (!leaves) expect(sim.health.killedBy).toBe('fire');
    }
  });

  test('a damaged engine pulls less', () => {
    const speed = (health: number) => {
      const sim = new Simulation(field({ cars: [{ at: [1.6, 100], yaw: 0, kind: 'hatch' }], spawn: [0, 100] }));
      sim.step({ ...IDLE, use: true }, DT);
      sim.cars[0]!.health = health;
      run(sim, 6, { forward: 1 });
      return sim.cars[0]!.speed;
    };
    expect(speed(CAR_HEALTH.limps - 5)).toBeLessThan(speed(100) * 0.65);
  });
});

describe.skipIf(!local)('in the real neighborhood', () => {
  test('the kiosk sells, its counter can be reached, and first aid is spread over the streets', () => {
    const sim = new Simulation(local!, { kind: 'zombies', difficulty: 'normal' });
    const [x, z] = sim.shop!.counter!;
    const kiosk = local!.shopfronts.find((s) => s.kind === 'kiosk')!;
    expect(Math.hypot(kiosk.at[0] - x, kiosk.at[1] - z)).toBeCloseTo(SHOP.counter);
    const free = [0, 0.5, 1, 1.5, 2].some((d) => (sim as unknown as { world: { isFree(x: number, z: number, r: number): boolean } }).world.isFree(x + Math.sin(kiosk.yaw) * d, z + Math.cos(kiosk.yaw) * d, PLAYER.radius));
    expect(free).toBe(true);
    expect(sim.supplies.length).toBeGreaterThan(6);
  });
});
