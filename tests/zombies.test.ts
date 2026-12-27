import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { PLAYER } from '../src/config/gameConfig.ts';
import { DIFFICULTIES, DIFFICULTY_IDS, ZOMBIE, type DifficultyId } from '../src/config/modes.ts';
import { GUNS } from '../src/config/weapons.ts';
import type { GameMap } from '../src/map/types.ts';
import { validateMap } from '../src/map/validateMap.ts';
import type { Zombie } from '../src/sim/horde.ts';
import { IDLE, Simulation, type PlayerCommand, type SimEvent } from '../src/sim/simulation.ts';

const DT = 1 / 60;
const LOCAL = 'public/maps/local/neighborhood.json';
const demo = validateMap(JSON.parse(readFileSync('public/maps/demo.json', 'utf8')));
const local = existsSync(LOCAL) ? validateMap(JSON.parse(readFileSync(LOCAL, 'utf8'))) : null;
const field = (extra: Partial<GameMap> = {}): GameMap => validateMap({
  ...demo, halfSize: 200, boundary: [[-140, -140], [140, -140], [140, 140], [-140, 140]], spawn: [0, 0], roads: [], areas: [], fixtures: [], shopfronts: [],
  buildings: [], trees: [], barriers: [], cars: [], lamps: [], powerLines: [], weapons: [], hills: [], ...extra,
});
const start = (map = field(), difficulty: DifficultyId = 'normal') => new Simulation(map, { kind: 'zombies', difficulty });
function run(sim: Simulation, seconds: number, command: Partial<PlayerCommand> = {}, each?: () => void): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    sim.step({ ...IDLE, ...command }, DT);
    events.push(...sim.events);
    each?.();
  }
  return events;
}
const alive = (sim: Simulation) => sim.horde!.zombies.filter((z) => z.deadFor === 0);
/** Holds one zombie on a spot in front of the gun. */
const hold = (z: Zombie, x: number, at: number) => Object.assign(z, { x, z: at, vx: 0, vz: 0 });

describe('waves', () => {
  test('other modes have none', () => {
    const sim = new Simulation(field());
    run(sim, ZOMBIE.calm + 5);
    expect(sim.horde).toBeNull();
    expect(sim.arsenal.gun).toBeNull();
  });

  test('begin after a calm, arrive a little at a time, and never crowd beyond the limit', () => {
    const sim = start(field(), 'nightmare');
    expect(sim.arsenal.gun?.gun).toBe('pistol');
    expect(run(sim, ZOMBIE.calm - 0.2).filter((e) => e.type === 'wave')).toHaveLength(0);
    const events = run(sim, 0.5);
    expect(events).toContainEqual({ type: 'wave', number: 1, count: DIFFICULTIES.nightmare.first });
    let most = 0;
    run(sim, 20, {}, () => (most = Math.max(most, alive(sim).length)));
    expect(most).toBeGreaterThan(3);
    expect(most).toBeLessThanOrEqual(DIFFICULTIES.nightmare.crowd);
  });

  test('a cleared wave gives health back and brings a bigger one', () => {
    const sim = start();
    run(sim, ZOMBIE.calm + 0.1);
    sim.health.hurt(60, 'crash');
    const events: SimEvent[] = [];
    for (let i = 0; i < 60 && !events.some((e) => e.type === 'cleared'); i++) {
      events.push(...run(sim, 1));
      for (const z of alive(sim)) sim.horde!.hurt(z, 1e6);
      sim.health.heal(0);
    }
    expect(events.filter((e) => e.type === 'cleared')).toHaveLength(1);
    expect(sim.horde!.kills).toBe(DIFFICULTIES.normal.first);
    expect(sim.health.value).toBeGreaterThan(40);
    const next = run(sim, ZOMBIE.pause + 1).find((e) => e.type === 'wave');
    expect(next).toEqual({ type: 'wave', number: 2, count: DIFFICULTIES.normal.first + DIFFICULTIES.normal.more });
  });

  test('every step up is harder', () => {
    for (let i = 1; i < DIFFICULTY_IDS.length; i++) {
      const [a, b] = [DIFFICULTIES[DIFFICULTY_IDS[i - 1]!], DIFFICULTIES[DIFFICULTY_IDS[i]!]];
      for (const key of ['first', 'more', 'crowd', 'health', 'damage', 'score'] as const) expect(b[key]).toBeGreaterThan(a[key]);
      expect(b.every).toBeLessThan(a.every);
      expect(b.speed[2]).toBeGreaterThan(a.speed[2]);
    }
    // A runner always gets away.
    expect(DIFFICULTIES.nightmare.speed[2]).toBeLessThan(PLAYER.sprintSpeed);
  });

  test('the same commands always give the same zombies', () => {
    const [a, b] = [start(), start()];
    for (const sim of [a, b]) run(sim, 15, { forward: 1 });
    expect(a.horde!.zombies).toEqual(b.horde!.zombies);
  });
});

describe('zombies', () => {
  test('kill a player who stands still, and then leave them alone', () => {
    const sim = start(field(), 'hard');
    const events = run(sim, 60);
    expect(events.filter((e) => e.type === 'death')).toEqual([{ type: 'death', cause: 'maul' }]);
    expect(events.filter((e) => e.type === 'hurt').every((e) => e.type === 'hurt' && e.from !== null)).toBe(true);
  });

  test('walk around a wall instead of into it', () => {
    const sim = start(field({ barriers: [{ kind: 'plaster', from: [-15, -8], to: [15, -8], height: 2.5 }] }), 'easy');
    run(sim, ZOMBIE.calm + 0.1);
    while (alive(sim).length === 0) run(sim, DT);
    const z = alive(sim)[0]!;
    hold(z, 0, -14);
    let closest = Infinity;
    run(sim, 25, {}, () => {
      closest = Math.min(closest, Math.hypot(z.x, z.z));
      expect(Math.abs(z.x) > 14.5 || Math.abs(z.z + 8) > 0.3).toBe(true);
    });
    expect(closest).toBeLessThan(2);
  });

  test('bullets stop at walls, hurt bodies, and hurt heads more', () => {
    const shoot = (height: number, wall = false) => {
      const sim = start(wall ? field({ barriers: [{ kind: 'plaster', from: [-20, -5], to: [20, -5], height: 2.5 }] }) : field(), 'easy');
      run(sim, ZOMBIE.calm + 0.1);
      while (alive(sim).length === 0) run(sim, DT);
      const z = alive(sim)[0]!;
      const full = z.health;
      const pitch = Math.atan2(height - PLAYER.eyeHeight, 8);
      const command = { aim: true, pitch, firstPerson: true };
      run(sim, 0.5, command, () => hold(z, 0, -8));
      const wounds = run(sim, DT * 2, { ...command, fire: true }, () => hold(z, 0, -8)).flatMap((e) => (e.type === 'shot' ? e.flesh : []));
      return { lost: full - z.health, wounds, sim };
    };
    const body = shoot(1.15);
    expect(body.wounds).toHaveLength(1);
    expect(body.lost).toBeCloseTo(GUNS.pistol.damage);
    const head = shoot(1.63);
    expect(head.wounds[0]).toMatchObject({ part: 'head', killed: true });
    expect(head.sim.horde!.headshots).toBe(1);
    expect(head.sim.horde!.score).toBe(ZOMBIE.points.kill + ZOMBIE.points.head);
    expect(shoot(1.15, true).wounds).toHaveLength(0);
  });

  test('a grenade clears a group, and the dead are carried off after a while', () => {
    const sim = start(field(), 'nightmare');
    run(sim, ZOMBIE.calm + 6);
    const group = alive(sim).slice(0, 4);
    group.forEach((z, i) => hold(z, 30 + i * 0.8, -30));
    sim.grenades.push({ id: 1, at: [31, 0.1, -29], velocity: [0, 0, 0], fuse: DT / 2, resting: true });
    run(sim, DT * 2);
    expect(group.every((z) => z.deadFor > 0)).toBe(true);
    const ids = group.map((z) => z.id);
    run(sim, ZOMBIE.lies + 0.5);
    expect(sim.horde!.zombies.some((z) => ids.includes(z.id))).toBe(false);
  });

  test('a fast car runs them over', () => {
    const sim = start(field({ cars: [{ at: [1.6, 0], yaw: 0, kind: 'hatch' }] }), 'easy');
    run(sim, ZOMBIE.calm + 0.1);
    while (alive(sim).length === 0) run(sim, DT);
    sim.step({ ...IDLE, use: true }, DT);
    expect(sim.driving).toBe(0);
    const z = alive(sim)[0]!;
    hold(z, sim.cars[0]!.x, sim.cars[0]!.z - 6);
    sim.cars[0]!.speed = 14;
    const events = run(sim, 0.6, { forward: 1 });
    expect(events).toContainEqual(expect.objectContaining({ type: 'runOver', killed: true }));
    expect(z.deadFor).toBeGreaterThan(0);
  });
});

describe.skipIf(!local)('in the real neighborhood', () => {
  test('reach the player from everywhere, never stand inside anything, and leave the frame rate alone', () => {
    for (const at of [local!.spawn, [174, 229], [-137, -45], [-247, -340]] as const) {
      const sim = start({ ...local!, spawn: [at[0], at[1]] }, 'hard');
      const slowest: number[] = [];
      let mauled = 0;
      for (let i = 0; i < 60 * 45; i++) {
        const t = performance.now();
        sim.step(IDLE, DT);
        slowest.push(performance.now() - t);
        mauled += sim.events.filter((e) => e.type === 'hurt').length;
        sim.health.heal(100);
      }
      expect(mauled).toBeGreaterThan(20);
      slowest.sort((a, b) => b - a);
      // The first search looks at every square for the first time; that happens before the first wave.
      expect(slowest[3]).toBeLessThan(8);
      expect(slowest.reduce((a, b) => a + b) / slowest.length).toBeLessThan(1);
    }
  });
});
