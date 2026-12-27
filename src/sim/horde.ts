import { PLAYER, VEHICLE } from '../config/gameConfig.ts';
import { DIFFICULTIES, ZOMBIE, type Difficulty, type DifficultyId } from '../config/modes.ts';
import { hitBody, type BodyPart, type Stance } from './body.ts';
import type { CollisionWorld } from './collision.ts';
import type { Vec3 } from './shotWorld.ts';
import type { CarState } from './vehicle.ts';
import { Wayfinder } from './wayfinder.ts';

export interface Zombie extends Stance {
  readonly id: number;
  readonly speed: number;
  yaw: number;
  vx: number;
  vz: number;
  health: number;
  /** Seconds into a blow; null while not striking. */
  strike: number | null;
  /** Seconds since it fell; 0 while on its feet. */
  deadFor: number;
}
interface Mind { landed: boolean; stagger: number; lost: number; direct: boolean; think: number; groan: number; from: [number, number]; still: number }

export type HordeEvent =
  | { type: 'wave'; number: number; count: number }
  | { type: 'cleared'; number: number }
  | { type: 'groan'; at: Vec3 }
  | { type: 'swing'; at: Vec3 }
  /** A blow that reached the player. */
  | { type: 'maul'; at: Vec3; damage: number }
  | { type: 'runOver'; at: Vec3; speed: number; killed: boolean };

/** Whom they are after. */
export interface Prey { x: number; z: number; yaw: number; alive: boolean; car: CarState | null }

/** Waves of zombies that find their way to the player. Decides everything about them; no drawing, no clock. */
export class Horde {
  readonly zombies: Zombie[] = [];
  readonly difficulty: Difficulty;
  wave = 0;
  kills = 0;
  headshots = 0;
  score = 0;
  /** Still to come in this wave. */
  waiting = 0;
  /** Seconds until the next wave, while none is under way. */
  calm: number = ZOMBIE.calm;
  private readonly minds = new Map<number, Mind>();
  private readonly ways: Wayfinder;
  private readonly world: CollisionWorld;
  private readonly ground: (x: number, z: number) => number;
  private readonly random: () => number;
  private nextId = 1;
  private untilNext = 0;
  private untilSearch = 0;

  constructor(difficulty: DifficultyId, world: CollisionWorld, halfSize: number, ground: (x: number, z: number) => number, random: () => number) {
    this.difficulty = DIFFICULTIES[difficulty];
    this.world = world;
    this.ways = new Wayfinder(world, halfSize);
    this.ground = ground;
    this.random = random;
  }

  /** On their feet or still to come. */
  get left(): number {
    return this.waiting + this.zombies.reduce((n, z) => n + (z.deadFor === 0 ? 1 : 0), 0);
  }

  /** A parked car moved, so ways may have opened or closed. */
  carMoved(x: number, z: number): void {
    this.ways.forget(x, z);
  }

  step(prey: Prey, dt: number): HordeEvent[] {
    const events: HordeEvent[] = [];
    if ((this.untilSearch -= dt) <= 0) {
      this.untilSearch = 0.35;
      this.ways.search(prey.x, prey.z);
    }
    if (prey.alive) this.runWaves(prey, events, dt);
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i]!;
      if (z.deadFor > 0) {
        z.vx = z.vz = 0;
        if ((z.deadFor += dt) > ZOMBIE.lies) this.remove(i);
      } else if (!this.live(z, this.minds.get(z.id)!, prey, events, dt)) {
        this.remove(i);
        this.waiting++;
      }
    }
    if (prey.car) this.runOver(prey.car, events);
    return events;
  }

  /** The first zombie on the way of a bullet. */
  meet(from: Vec3, dir: Vec3, range: number): { zombie: Zombie; distance: number; part: BodyPart } | null {
    let best: { zombie: Zombie; distance: number; part: BodyPart } | null = null;
    for (const zombie of this.zombies) {
      if (zombie.deadFor > 0) continue;
      const hit = hitBody(from, dir, zombie, best?.distance ?? range);
      if (hit) best = { zombie, ...hit };
    }
    return best;
  }

  /** Returns whether it fell. */
  hurt(zombie: Zombie, amount: number, head = false): boolean {
    if (zombie.deadFor > 0 || !(amount > 0)) return false;
    zombie.health -= amount;
    this.minds.get(zombie.id)!.stagger = ZOMBIE.stagger.seconds;
    if (zombie.health > 0) return false;
    zombie.health = 0;
    zombie.deadFor = Number.EPSILON;
    zombie.strike = null;
    this.kills++;
    if (head) this.headshots++;
    this.reward(ZOMBIE.points.kill + (head ? ZOMBIE.points.head : 0));
    return true;
  }

  private reward(points: number): void {
    this.score += Math.round(points * this.difficulty.score);
  }

  private runWaves(prey: Prey, events: HordeEvent[], dt: number): void {
    const { first, more, crowd, every } = this.difficulty;
    if (this.calm > 0) {
      if ((this.calm -= dt) > 0) return;
      this.calm = 0;
      this.wave++;
      this.waiting = first + more * (this.wave - 1);
      this.untilNext = 0;
      events.push({ type: 'wave', number: this.wave, count: this.waiting });
    }
    if (this.left === 0) {
      this.calm = ZOMBIE.pause;
      this.reward(ZOMBIE.points.wave * this.wave);
      events.push({ type: 'cleared', number: this.wave });
      return;
    }
    if ((this.untilNext -= dt) > 0 || this.waiting === 0 || this.left - this.waiting >= crowd) return;
    this.untilNext = every * (0.6 + this.random() * 0.8);
    if (this.arrive(prey)) this.waiting--;
  }

  /** Puts one on the street, out of the player's sight if there is such a place. */
  private arrive(prey: Prey): boolean {
    const [near, far] = ZOMBIE.arrive;
    let spot: readonly [number, number] | null = null;
    for (let i = 0; i < 24; i++) {
      const [x, z] = this.ways.pick(0.15 + this.random() * 0.85);
      const walk = this.ways.distance(x, z);
      const straight = Math.hypot(x - prey.x, z - prey.z);
      if (walk < near || straight < near * 0.7 || walk > far * 1.6 || straight > far) continue;
      spot = [x, z];
      const ahead = (-Math.sin(prey.yaw) * (x - prey.x) - Math.cos(prey.yaw) * (z - prey.z)) / straight;
      if (ahead < 0.35 || !this.world.isClearLine([prey.x, prey.z], [x, z])) break;
    }
    if (!spot) return false;
    const [x, z] = spot;
    const { speed: [slowest, fastest, limit], health } = this.difficulty;
    const grown = this.wave - 1;
    const id = this.nextId++;
    this.zombies.push({
      id, x, y: this.ground(x, z), z, crouch: 0, yaw: Math.atan2(x - prey.x, z - prey.z), vx: 0, vz: 0, strike: null, deadFor: 0,
      speed: Math.min(limit, slowest + (fastest - slowest) * this.random() ** 1.5 + ZOMBIE.faster * grown), health: health * (1 + ZOMBIE.tougher * grown),
    });
    this.minds.set(id, { landed: false, stagger: 0, lost: 0, direct: false, think: this.random() * 0.25, groan: this.random() * ZOMBIE.groanEvery, from: [x, z], still: 0 });
    return true;
  }

  /** One tick of a zombie on its feet; false when it has lost its way for good. */
  private live(z: Zombie, mind: Mind, prey: Prey, events: HordeEvent[], dt: number): boolean {
    const [dx, dz] = [prey.x - z.x, prey.z - z.z];
    const gap = Math.hypot(dx, dz);
    const reach = prey.car ? ZOMBIE.carReach : ZOMBIE.reach;
    mind.stagger = Math.max(0, mind.stagger - dt);
    if ((mind.groan -= dt) <= 0) {
      mind.groan = ZOMBIE.groanEvery * (0.6 + this.random());
      events.push({ type: 'groan', at: [z.x, z.y + 1.5, z.z] });
    }
    if ((mind.think -= dt) <= 0) {
      mind.think = 0.25;
      mind.direct = gap < 9 && this.world.isClearLine([z.x, z.z], [prey.x, prey.z]);
    }

    if (z.strike !== null) {
      z.strike += dt;
      if (!mind.landed && z.strike >= ZOMBIE.lands) {
        mind.landed = true;
        if (prey.alive && gap < reach + 0.3 && mind.direct) events.push({ type: 'maul', at: [z.x, z.y + 1.3, z.z], damage: this.difficulty.damage });
      }
      if (z.strike >= ZOMBIE.blow) z.strike = null;
    } else if (prey.alive && gap < reach && mind.direct) {
      z.strike = 0;
      mind.landed = false;
      events.push({ type: 'swing', at: [z.x, z.y + 1.4, z.z] });
    }

    const to = mind.direct ? [prey.x, prey.z] as const : this.ways.next(z.x, z.z);
    const stay = !prey.alive || (gap < reach * 0.8 && mind.direct);
    if (to === null && !stay) mind.lost += dt;
    else mind.lost = 0;
    let [wx, wz] = [0, 0];
    if (to && !stay) {
      const far = Math.hypot(to[0] - z.x, to[1] - z.z) || 1;
      const pace = z.speed * (z.strike === null ? 1 : 0.35) * (mind.stagger > 0 ? ZOMBIE.stagger.share : 1);
      [wx, wz] = [((to[0] - z.x) / far) * pace, ((to[1] - z.z) / far) * pace];
    }
    const quick = Math.min(1, dt * 8);
    z.vx += (wx - z.vx) * quick;
    z.vz += (wz - z.vz) * quick;
    const look = Math.hypot(z.vx, z.vz) > 0.4 && !mind.direct ? Math.atan2(-z.vx, -z.vz) : Math.atan2(-dx, -dz);
    const turn = Math.atan2(Math.sin(look - z.yaw), Math.cos(look - z.yaw));
    z.yaw += Math.sign(turn) * Math.min(Math.abs(turn), ZOMBIE.turn * dt);

    let [x, zz] = [z.x + z.vx * dt, z.z + z.vz * dt];
    // They keep each other, and the player, at arm's length.
    const push = (ox: number, oz: number, room: number) => {
      const [ax, az] = [x - ox, zz - oz];
      const d = Math.hypot(ax, az);
      if (d >= room || d < 1e-6) return;
      const by = (room - d) * Math.min(1, dt * 10);
      x += (ax / d) * by;
      zz += (az / d) * by;
    };
    for (const other of this.zombies) if (other !== z && other.deadFor === 0) push(other.x, other.z, ZOMBIE.radius * 2);
    if (!prey.car) push(prey.x, prey.z, ZOMBIE.radius + PLAYER.radius);
    [z.x, z.z] = this.world.resolve(x, zz, ZOMBIE.radius, [z.x, z.z]);
    z.y = this.ground(z.x, z.z);

    // Walking on the spot against a corner counts as lost, too.
    if ((mind.still += dt) > 2.5) {
      if (!stay && z.strike === null && mind.stagger === 0 && Math.hypot(z.x - mind.from[0], z.z - mind.from[1]) < 0.4) mind.lost += ZOMBIE.lost / 2;
      mind.still = 0;
      mind.from = [z.x, z.z];
    }
    return mind.lost < ZOMBIE.lost;
  }

  private runOver(car: CarState, events: HordeEvent[]): void {
    const [fx, fz] = [-Math.sin(car.yaw), -Math.cos(car.yaw)];
    for (const z of this.zombies) {
      if (z.deadFor > 0) continue;
      for (const d of VEHICLE.hull) {
        const [ax, az] = [z.x - car.x - fx * d, z.z - car.z - fz * d];
        const gap = Math.hypot(ax, az) || 1e-6;
        const room = VEHICLE.hullRadius + ZOMBIE.radius;
        if (gap >= room) continue;
        const speed = Math.abs(car.speed);
        if (speed >= ZOMBIE.car.from) {
          const killed = this.hurt(z, speed * ZOMBIE.car.damage);
          events.push({ type: 'runOver', at: [z.x, z.y + 0.9, z.z], speed, killed });
          car.speed *= 1 - ZOMBIE.car.slows;
        }
        [z.x, z.z] = this.world.resolve(z.x + (ax / gap) * (room - gap), z.z + (az / gap) * (room - gap), ZOMBIE.radius, [z.x, z.z]);
        break;
      }
    }
  }

  private remove(index: number): void {
    this.minds.delete(this.zombies[index]!.id);
    this.zombies.splice(index, 1);
  }
}
