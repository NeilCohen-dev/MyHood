import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { PLAYER } from '../src/config/gameConfig.ts';
import { GRENADE, GUN_IDS, GUNS, PICKUP, type GunId } from '../src/config/weapons.ts';
import { groundHeight } from '../src/map/terrain.ts';
import type { GameMap } from '../src/map/types.ts';
import { validateMap } from '../src/map/validateMap.ts';
import { ShotWorld, type Vec3 } from '../src/sim/shotWorld.ts';
import { IDLE, Simulation, type PlayerCommand, type SimEvent } from '../src/sim/simulation.ts';

const DT = 1 / 60;
const demo = validateMap(JSON.parse(readFileSync('public/maps/demo.json', 'utf8')));
const LOCAL = 'public/maps/local/neighborhood.json';
const local = existsSync(LOCAL) ? validateMap(JSON.parse(readFileSync(LOCAL, 'utf8'))) : null;

/** Steps for some seconds and collects everything that happened. */
function run(sim: Simulation, command: Partial<PlayerCommand>, seconds: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    sim.step({ ...IDLE, ...command }, DT);
    events.push(...sim.events);
  }
  return events;
}
function armed(gun: GunId, map: GameMap = { ...demo, weapons: [] }): Simulation {
  const sim = new Simulation(map);
  sim.arsenal.take({ gun, magazine: GUNS[gun].magazine, reserve: GUNS[gun].reserve });
  run(sim, {}, GUNS[gun].equip + 0.05);
  return sim;
}
const count = (events: SimEvent[], type: SimEvent['type']) => events.filter((e) => e.type === type).length;

describe('guns', () => {
  test('nobody starts with a weapon, and empty hands do nothing', () => {
    const sim = new Simulation({ ...demo, weapons: [] });
    expect(run(sim, { fire: true, aim: true, take: true, slot: 1, cycle: 1 }, 1)).toEqual([]);
    expect(sim.arsenal.state).toBe('empty');
  });

  test.each(GUN_IDS)('%s fires at its own rate and stops when the magazine is empty', (gun) => {
    const sim = armed(gun);
    const spec = GUNS[gun];
    const events: SimEvent[] = [];
    // Holding fires an automatic; the others need a click each, however fast.
    for (let i = 0; i < 60 * 1.2; i++) events.push(...run(sim, { fire: spec.automatic || i % 2 === 0 }, DT));
    expect(count(events, 'shot')).toBeLessThanOrEqual(Math.floor((1.2 * spec.rate) / 60) + 1);
    expect(count(events, 'shot')).toBeGreaterThanOrEqual(Math.min(spec.magazine, Math.floor((1.2 * spec.rate) / 60) - 1));
    expect(sim.arsenal.gun!.magazine).toBe(spec.magazine - count(events, 'shot'));
  });

  test('a held trigger fires a pistol once', () => {
    expect(count(run(armed('pistol'), { fire: true }, 1), 'shot')).toBe(1);
  });

  test('no shot leaves while reloading, and no round is made up', () => {
    const sim = armed('m16');
    run(sim, { fire: true }, 0.5);
    const { magazine, reserve } = { ...sim.arsenal.gun! };
    expect(run(sim, { take: true }, DT).map((e) => e.type)).toEqual(['reload']);
    expect(count(run(sim, { fire: true }, GUNS.m16.reload - 0.1), 'shot')).toBe(0);
    run(sim, {}, 0.2);
    expect(sim.arsenal.gun).toMatchObject({ magazine: 30, reserve: reserve - (30 - magazine) });
  });

  test('a shotgun loads round by round and a shot interrupts it', () => {
    const sim = armed('shotgun');
    for (let i = 0; i < 5; i++) { run(sim, { fire: true }, DT); run(sim, {}, 1); }
    expect(sim.arsenal.gun!.magazine).toBe(1);
    run(sim, { take: true }, DT);
    run(sim, {}, GUNS.shotgun.reload * 2 + 0.05);
    expect(sim.arsenal.gun!.magazine).toBe(3);
    expect(count(run(sim, { fire: true }, 0.1), 'shot')).toBe(1);
    expect(sim.arsenal.state).toBe('ready');
  });

  test('the last click on an empty magazine reloads, and an empty gun only clicks', () => {
    const sim = armed('pistol');
    sim.arsenal.gun!.magazine = 0;
    expect(run(sim, { fire: true }, DT).map((e) => e.type)).toEqual(['dry', 'reload']);
    run(sim, {}, 2);
    Object.assign(sim.arsenal.gun!, { magazine: 0, reserve: 0 });
    expect(run(sim, { fire: true }, 1).map((e) => e.type)).toEqual(['dry']);
  });

  test('aiming tightens the cone and slows the walk; running and shooting do not mix', () => {
    const sim = armed('m16');
    const hip = sim.spread();
    run(sim, { aim: true }, 0.5);
    expect(sim.spread()).toBeLessThan(hip / 5);
    run(sim, { aim: true, forward: 1, sprint: true }, 0.5);
    expect(Math.hypot(sim.player.vx, sim.player.vz)).toBeLessThan(PLAYER.walkSpeed);
    run(sim, { fire: true, forward: 1, sprint: true }, 0.5);
    expect(Math.hypot(sim.player.vx, sim.player.vz)).toBeLessThanOrEqual(PLAYER.walkSpeed + 1e-6);
  });

  test('hostile commands never break the rules, and the same commands give the same shots', () => {
    const play = () => {
      const sim = armed('uzi');
      const hostile = { ...IDLE, fire: true, slot: 1e9, cycle: NaN, yaw: Infinity, pitch: 'x', take: 1 } as unknown as PlayerCommand;
      const events: SimEvent[] = [];
      for (let i = 0; i < 300; i++) {
        sim.step(i % 7 ? { ...IDLE, fire: true, yaw: i / 50, pitch: Math.sin(i) } : hostile, DT);
        events.push(...structuredClone(sim.events));
      }
      return events;
    };
    const events = play();
    expect(count(events, 'shot')).toBeLessThanOrEqual(GUNS.uzi.magazine * 3);
    expect(JSON.stringify(events)).not.toContain('null');
    expect(play()).toEqual(events);
  });
});

describe('bullets', () => {
  const world = new ShotWorld(demo, demo.cars.map((c) => ({ kind: c.kind, x: c.at[0], z: c.at[1], yaw: c.yaw, speed: 0, steer: 0 })));
  const ray = (from: Vec3, to: Vec3) => {
    const d = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    return world.raycast(from, [(to[0] - from[0]) / d, (to[1] - from[1]) / d, (to[2] - from[2]) / d], 300);
  };

  test('stop at the first wall and point out of it', () => {
    const hit = ray([22, 1.6, 0], [22, 1.6, -40])!;
    expect(hit.surface).toBe('wall');
    expect(hit.point[2]).toBeCloseTo(-14); // over the low fence at z = -7
    expect(hit.normal.map((v) => Math.round(v))).toEqual([0, 0, 1]);
    expect(ray([22, 0.8, 0], [22, 0.8, -40])!.point[2]).toBeCloseTo(-7, 0); // into the fence
  });
  test('land on the ground, and leave towards the sky', () => {
    expect(ray([0, 1.6, 0], [0, 0, 4])).toMatchObject({ surface: 'ground', normal: [0, 1, 0] });
    expect(ray([0, 1.6, 0], [0, 40, -1])).toBeNull();
  });
  test('hit a car where it stands, but pass above its bonnet', () => {
    expect(ray([20, 0.6, 8], [20, 0.6, 0])!.surface).toBe('metal');
    expect(ray([18.2, 1.3, 8], [18.2, 1.3, 0])?.surface).not.toBe('metal');
  });

  test.runIf(local)('every step of the grid agrees with a plain search on the real map', () => {
    const map = local!;
    const cars = map.cars.map((c) => ({ kind: c.kind, x: c.at[0], z: c.at[1], yaw: c.yaw, speed: 0, steer: 0 }));
    const w = new ShotWorld(map, cars);
    let hits = 0;
    for (let i = 0; i < 400; i++) {
      const [x, z] = map.weapons[i % map.weapons.length]!.at;
      const a = i * 2.399;
      const from: Vec3 = [x, groundHeight(map.hills, x, z) + 1.6, z];
      const dir: Vec3 = [Math.cos(a) * 0.999, 0.0447, Math.sin(a) * 0.999];
      const whole = w.raycast(from, dir, 200);
      // The same ray in short pieces must find the same place.
      let piece = null;
      for (let d = 0; d < 200 && !piece; d += 7) {
        const hit = w.raycast([from[0] + dir[0] * d, from[1] + dir[1] * d, from[2] + dir[2] * d], dir, 7);
        if (hit) piece = d + hit.distance;
      }
      if (whole) hits++;
      if (whole === null || piece === null) expect(piece).toBe(whole);
      else expect(piece).toBeCloseTo(whole.distance, 0);
    }
    expect(hits).toBeGreaterThan(200);
  });
});

describe('grenades', () => {
  const holding = () => {
    const sim = new Simulation({ ...demo, weapons: [] });
    sim.arsenal.addGrenades(2);
    run(sim, {}, 1);
    return sim;
  };

  test('fly, bounce, stop and go off once', () => {
    const sim = holding();
    const events = run(sim, { fire: true }, 5);
    expect(count(events, 'throw')).toBe(1);
    expect(count(events, 'bounce')).toBeGreaterThan(0);
    const blast = events.find((e) => e.type === 'explosion')!;
    expect(count(events, 'explosion')).toBe(1);
    expect(Math.hypot(blast.at[0], blast.at[2])).toBeGreaterThan(8);
    expect(sim.grenades).toEqual([]);
    expect(sim.arsenal.grenades).toBe(1);
  });

  test('never pass through a thin fence', () => {
    for (let yaw = -2.2; yaw < -1; yaw += 0.05) {
      const sim = holding();
      Object.assign(sim.player, { x: -21, z: -5.2 });
      run(sim, { fire: true, yaw: yaw + 1.6, pitch: -0.3 }, 0.4);
      for (let i = 0; i < 130; i++) {
        sim.step(IDLE, DT);
        for (const g of sim.grenades) if (g.at[0] > -30 && g.at[0] < -12) expect(g.at[2]).toBeGreaterThan(-6.95);
      }
    }
  });

  test('cannot be thrown without having any, nor through the wall in front', () => {
    const sim = holding();
    Object.assign(sim.player, { x: 21, z: -13.55 });
    for (let i = 0; i < 3; i++) { run(sim, { fire: true, yaw: 0 }, 0.5); run(sim, { yaw: 0 }, 1); }
    expect(sim.arsenal).toMatchObject({ grenades: 0, active: null, state: 'empty' });
    for (const g of sim.grenades) expect(g.at[2]).toBeGreaterThan(-14);
  });
});

describe('picking up', () => {
  test('R takes the weapon in reach only, and it comes back later', () => {
    const sim = new Simulation({ ...demo, spawn: [0, 5] });
    expect(run(sim, { take: true }, DT)).toEqual([]);
    Object.assign(sim.player, { x: 0, z: -2 });
    expect(sim.pickupInReach()!.pickup.weapon).toBe('m16');
    run(sim, {}, DT);
    expect(run(sim, { take: true }, 0.5)).toEqual([{ type: 'pickup', weapon: 'm16' }]);
    expect(sim.arsenal.long).toMatchObject({ gun: 'm16', magazine: 30 });
    expect(sim.pickupInReach()).toBeNull();
    run(sim, {}, PICKUP.returnAfter);
    expect(sim.pickupInReach()!.pickup.weapon).toBe('m16');
  });

  test('a second long gun takes the place of the first, which can be taken back with its rounds', () => {
    const sim = armed('uzi', { ...demo, weapons: demo.weapons.filter((w) => w.kind === 'm16') });
    run(sim, { fire: true }, 0.5);
    const left = sim.arsenal.long!.magazine;
    Object.assign(sim.player, { x: 0, z: -3 });
    run(sim, { take: true }, DT);
    expect(sim.arsenal.long!.gun).toBe('m16');
    run(sim, {}, DT);
    run(sim, { take: true }, DT);
    expect(sim.arsenal.long).toMatchObject({ gun: 'uzi', magazine: left });
  });

  test('nothing is taken through a wall, from a car, or past the limits', () => {
    const behind = { ...demo, weapons: [{ kind: 'pistol' as const, at: [-21, -7.6] as const, yaw: 0, up: 0 }] };
    const sim = new Simulation(behind);
    Object.assign(sim.player, { x: -21, z: -6.4 }); // on the other side of the hedge
    expect(sim.pickupInReach()).toBeNull();
    const rich = new Simulation(demo);
    Object.assign(rich.player, { x: -3, z: 1 });
    for (let i = 0; i < 10; i++) { run(rich, { take: true }, DT); run(rich, {}, PICKUP.returnAfter + 1); }
    expect(rich.arsenal.grenades).toBe(GRENADE.carry);
    expect(rich.pickupInReach()!.room).toBe(false);
  });

  test.runIf(local)('every weapon on the real map can be reached and picked up', () => {
    for (const spot of local!.weapons) {
      const reachable = Array.from({ length: 16 }, (_, i) => i / 16 * Math.PI * 2).some((a) => {
        const sim = new Simulation({ ...local!, spawn: [spot.at[0] + Math.cos(a) * 1.3, spot.at[1] + Math.sin(a) * 1.3] });
        return sim.pickupInReach()?.pickup.weapon === spot.kind;
      });
      expect(reachable, `${spot.kind} at ${spot.at}`).toBe(true);
    }
  });
});
