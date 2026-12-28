import { PLAYER, VEHICLE } from '../config/gameConfig.ts';
import { DIFFICULTIES, ZOMBIE, type Difficulty, type DifficultyId } from '../config/modes.ts';
import { BOMBER, BOSS, BREED_IDS, BREEDS, type BreedId } from '../config/breeds.ts';
import { CORPSE } from '../config/corpse.ts';
import { fallDown, feetOf, hitCorpse, shootBody, stepCorpse, throwBody, type Corpse } from './corpse.ts';
import { hitBody, type BodyPart, type Stance } from './body.ts';
import type { CollisionWorld } from './collision.ts';
import type { Vec3 } from './shotWorld.ts';
import type { CarState } from './vehicle.ts';
import { Wayfinder } from './wayfinder.ts';

export interface Zombie extends Stance {
  readonly id: number;
  readonly breed: BreedId;
  readonly size: number;
  readonly speed: number;
  yaw: number;
  vx: number;
  vz: number;
  health: number;
  readonly fullHealth: number;
  /** Seconds until a bomber bursts; null while it only runs. */
  fuse: number | null;
  /** Seconds into a blow; null while not striking. */
  strike: number | null;
  /** Seconds since it fell; 0 while on its feet. */
  deadFor: number;
  /** Its body once it is dead; x, y and z then follow the feet. */
  corpse: Corpse | null;
}
interface Mind { landed: boolean; stagger: number; lost: number; direct: boolean; think: number; groan: number; from: [number, number]; still: number; charge: number; bumped: number }

export type HordeEvent =
  | { type: 'wave'; number: number; count: number }
  | { type: 'cleared'; number: number }
  | { type: 'groan'; at: Vec3 }
  | { type: 'swing'; at: Vec3 }
  /** A blow that reached the player. */
  | { type: 'maul'; at: Vec3; damage: number }
  | { type: 'runOver'; at: Vec3; /** Velocity of the car. */ velocity: Vec3; speed: number; killed: boolean; mass: number }
  /** A body that lands. */
  | { type: 'thump'; at: Vec3; speed: number }
  /** One was brought down. `quiet` ones do not burst. */
  | { type: 'fell'; at: Vec3; breed: BreedId; head: boolean; quiet: boolean }
  | { type: 'boss' }
  /** A boss begins to charge, or a bomber to swell. */
  | { type: 'roar' | 'hiss'; at: Vec3 };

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
  private bossDue = false;
  /** What happened between two ticks. */
  private readonly since: HordeEvent[] = [];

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

  /** The boss on its feet, if there is one. */
  get boss(): Zombie | null {
    return this.zombies.find((z) => z.breed === 'boss' && z.deadFor === 0) ?? null;
  }

  /** The player does not want to wait for the next wave. False while one is under way. */
  hurry(): boolean {
    if (this.calm <= 0 || this.wave === 0) return false;
    this.calm = Number.EPSILON;
    return true;
  }

  /** A parked car moved, so ways may have opened or closed. */
  carMoved(x: number, z: number): void {
    this.ways.forget(x, z);
  }

  step(prey: Prey, dt: number): HordeEvent[] {
    const events: HordeEvent[] = this.since.splice(0);
    if ((this.untilSearch -= dt) <= 0) {
      this.untilSearch = 0.35;
      this.ways.search(prey.x, prey.z);
    }
    if (prey.alive) this.runWaves(prey, events, dt);
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i]!;
      if (z.deadFor > 0) {
        const blow = stepCorpse(z.corpse!, this.world, this.ground, dt);
        if (blow >= CORPSE.heard) events.push({ type: 'thump', at: [z.corpse!.x, z.corpse!.y, z.corpse!.z], speed: blow });
        [z.x, z.y, z.z] = feetOf(z.corpse!);
        if ((z.deadFor += dt) > ZOMBIE.lies) this.remove(i);
      } else if (!this.live(z, this.minds.get(z.id)!, prey, events, dt)) {
        // A boss keeps its wounds and comes from another side.
        if (z.breed === 'boss') this.moveElsewhere(z, prey);
        else {
          this.remove(i);
          this.waiting++;
        }
      }
    }
    if (prey.car) this.runOver(prey.car, events);
    return events;
  }

  /** The first zombie on the way of a bullet, standing or lying. */
  meet(from: Vec3, dir: Vec3, range: number): { zombie: Zombie; distance: number; part: BodyPart } | null {
    let best: { zombie: Zombie; distance: number; part: BodyPart } | null = null;
    for (const zombie of this.zombies) {
      if (zombie.corpse) {
        const distance = hitCorpse(from, dir, zombie.corpse, best?.distance ?? range);
        if (distance !== null) best = { zombie, distance, part: 'body' };
        continue;
      }
      const hit = hitBody(from, dir, zombie, best?.distance ?? range);
      if (hit) best = { zombie, ...hit };
    }
    return best;
  }

  /** Returns whether it fell. */
  hurt(zombie: Zombie, amount: number, head = false, quiet = false): boolean {
    if (zombie.deadFor > 0 || !(amount > 0)) return false;
    zombie.health -= amount;
    const mind = this.minds.get(zombie.id)!;
    mind.stagger = Math.max(mind.stagger, ZOMBIE.stagger.seconds);
    if (zombie.health > 0) return false;
    zombie.health = 0;
    zombie.deadFor = Number.EPSILON;
    zombie.strike = null;
    zombie.vx = zombie.vz = 0;
    zombie.corpse = fallDown(zombie);
    this.kills++;
    if (head) this.headshots++;
    this.reward(ZOMBIE.points.kill * BREEDS[zombie.breed].worth + (head ? ZOMBIE.points.head : 0));
    this.since.push({ type: 'fell', at: [zombie.x, zombie.y + 1, zombie.z], breed: zombie.breed, head, quiet });
    return true;
  }

  /** Pushes one back and dazes it; the heavy hardly notice. */
  shove(zombie: Zombie, [dx, , dz]: Vec3, speed: number, seconds: number): void {
    const { mass, stagger } = BREEDS[zombie.breed];
    if (zombie.corpse) return throwBody(zombie.corpse, (dx * speed) / mass / 3, 1.4, (dz * speed) / mass / 3, 2);
    zombie.vx += (dx * speed) / mass;
    zombie.vz += (dz * speed) / mass;
    if (stagger > 0.5) {
      zombie.strike = null;
      this.minds.get(zombie.id)!.stagger = seconds;
    }
  }

  /** Brings down everyone on the street; a boss only loses `share` of its health. */
  wipe(share: number): void {
    for (const z of this.zombies) {
      if (z.corpse) continue;
      this.hurt(z, z.breed === 'boss' ? z.fullHealth * share : z.health, false, true);
      if (z.corpse) throwBody(z.corpse, (this.random() - 0.5) * 3, 3 + this.random() * 2, (this.random() - 0.5) * 3, (this.random() - 0.5) * 8);
    }
  }

  /** A bullet in someone who is already dead. */
  shootCorpse(zombie: Zombie, at: Vec3, dir: Vec3, damage: number): void {
    if (zombie.corpse) shootBody(zombie.corpse, at, dir, damage);
  }

  /** An explosion: hurts those who stand and throws the dead. `damageTo` tells how much of it reaches a zombie. */
  blast(at: Vec3, damageTo: (zombie: Zombie) => number): void {
    for (const zombie of this.zombies) {
      const damage = damageTo(zombie);
      this.hurt(zombie, damage);
      const c = zombie.corpse;
      if (!c || damage <= 0) continue;
      const [ax, az] = [c.x - at[0], c.z - at[2]];
      const far = Math.hypot(ax, az) || 1;
      const force = damage * CORPSE.blast;
      throwBody(c, (ax / far) * force * 0.7, force * 0.6, (az / far) * force * 0.7, (this.random() - 0.5) * force * 2);
    }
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
      this.bossDue = this.wave % BOSS.every === 0;
      this.waiting = first + more * (this.wave - 1) + (this.bossDue ? 1 : 0);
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
    if (this.arrive(prey, events)) this.waiting--;
  }

  /** A place on the streets, out of the player's sight if there is one. */
  private spot(prey: Prey): readonly [number, number] | null {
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
    return spot;
  }

  private moveElsewhere(z: Zombie, prey: Prey): void {
    const spot = this.spot(prey);
    if (!spot) return;
    [z.x, z.z] = spot;
    Object.assign(this.minds.get(z.id)!, { lost: 0, still: 0, from: [...spot], direct: false });
  }

  /** The boss first, then whoever this wave brings. */
  private pickBreed(): BreedId {
    if (this.bossDue) return 'boss';
    const here = BREED_IDS.filter((id) => BREEDS[id].from <= this.wave);
    let left = this.random() * here.reduce((sum, id) => sum + BREEDS[id].share, 0);
    return here.find((id) => (left -= BREEDS[id].share) < 0) ?? 'walker';
  }

  private arrive(prey: Prey, events: HordeEvent[]): boolean {
    const spot = this.spot(prey);
    if (!spot) return false;
    const [x, z] = spot;
    const breed = this.pickBreed();
    const kind = BREEDS[breed];
    if (breed === 'boss') {
      this.bossDue = false;
      events.push({ type: 'boss' });
    }
    const { speed: [slowest, fastest, limit] } = this.difficulty;
    const grown = this.wave - 1;
    const id = this.nextId++;
    const health = this.difficulty.health * (1 + ZOMBIE.tougher * grown) * kind.health;
    this.zombies.push({
      id, breed, size: kind.size, x, y: this.ground(x, z), z, crouch: 0, yaw: Math.atan2(x - prey.x, z - prey.z), vx: 0, vz: 0, strike: null, deadFor: 0, corpse: null, fuse: null, health, fullHealth: health,
      speed: Math.min(ZOMBIE.fastest, kind.speed * Math.min(limit, slowest + (fastest - slowest) * this.random() ** 1.5 + ZOMBIE.faster * grown)),
    });
    this.minds.set(id, { landed: false, stagger: 0, lost: 0, direct: false, think: this.random() * 0.25, groan: this.random() * ZOMBIE.groanEvery, from: [x, z], still: 0, charge: BOSS.charge.every, bumped: 0 });
    return true;
  }

  /** One tick of a zombie on its feet; false when it has lost its way for good. */
  private live(z: Zombie, mind: Mind, prey: Prey, events: HordeEvent[], dt: number): boolean {
    const [dx, dz] = [prey.x - z.x, prey.z - z.z];
    const gap = Math.hypot(dx, dz);
    const kind = BREEDS[z.breed];
    const reach = (prey.car ? ZOMBIE.carReach : ZOMBIE.reach) + (z.breed === 'boss' ? BOSS.reach : 0);
    mind.bumped = Math.max(0, mind.bumped - dt);
    mind.stagger = Math.max(0, mind.stagger - dt);
    if ((mind.groan -= dt) <= 0) {
      mind.groan = ZOMBIE.groanEvery * (0.6 + this.random());
      events.push({ type: 'groan', at: [z.x, z.y + 1.5, z.z] });
    }
    if ((mind.think -= dt) <= 0) {
      mind.think = 0.25;
      mind.direct = gap < 9 && this.world.isClearLine([z.x, z.z], [prey.x, prey.z]);
    }

    if (z.fuse !== null) {
      if ((z.fuse -= dt) <= 0) {
        this.hurt(z, z.health);
        return true;
      }
    } else if (z.breed === 'bomber') {
      if (prey.alive && gap < BOMBER.trigger + (prey.car ? ZOMBIE.carReach - ZOMBIE.reach : 0) && mind.direct) {
        z.fuse = BOMBER.fuse;
        events.push({ type: 'hiss', at: [z.x, z.y + 1.3, z.z] });
      }
    } else if (z.strike !== null) {
      z.strike += dt;
      if (!mind.landed && z.strike >= ZOMBIE.lands) {
        mind.landed = true;
        if (prey.alive && gap < reach + 0.3 && mind.direct) events.push({ type: 'maul', at: [z.x, z.y + 1.3, z.z], damage: this.difficulty.damage * kind.damage });
      }
      if (z.strike >= ZOMBIE.blow) z.strike = null;
    } else if (prey.alive && gap < reach && mind.direct) {
      z.strike = 0;
      mind.landed = false;
      events.push({ type: 'swing', at: [z.x, z.y + 1.4, z.z] });
    }

    const to = mind.direct ? [prey.x, prey.z] as const : this.ways.next(z.x, z.z);
    let rush = 1;
    if (z.breed === 'boss') {
      const { every, seconds, speed } = BOSS.charge;
      const before = mind.charge;
      if ((mind.charge -= dt) < -seconds) mind.charge = every;
      if (mind.charge <= 0) rush = speed;
      if (before > 0 && mind.charge <= 0) events.push({ type: 'roar', at: [z.x, z.y + 2, z.z] });
    }
    const stay = !prey.alive || (gap < reach * 0.8 && mind.direct);
    if (to === null && !stay) mind.lost += dt;
    else mind.lost = 0;
    let [wx, wz] = [0, 0];
    if (to && !stay) {
      const far = Math.hypot(to[0] - z.x, to[1] - z.z) || 1;
      const slowed = mind.stagger > 0 ? 1 - (1 - ZOMBIE.stagger.share) * kind.stagger : 1;
      const pace = Math.min(ZOMBIE.fastest, z.speed * rush) * (z.strike === null && z.fuse === null ? 1 : 0.35) * slowed;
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
    for (const other of this.zombies) if (other !== z && other.deadFor === 0) push(other.x, other.z, ZOMBIE.radius * (z.size + other.size));
    if (!prey.car) push(prey.x, prey.z, ZOMBIE.radius * z.size + PLAYER.radius);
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

  /** Whoever a moving car meets dies and flies ahead of it; a standing car only pushes them aside. */
  private runOver(car: CarState, events: HordeEvent[]): void {
    const [fx, fz] = [-Math.sin(car.yaw), -Math.cos(car.yaw)];
    const speed = Math.abs(car.speed);
    const way = Math.sign(car.speed) || 1;
    for (const z of this.zombies) {
      const body = z.corpse;
      // Bodies in the air or still sliding have had their blow.
      if (body && (body.state !== 'rests' || speed < ZOMBIE.car.from)) continue;
      const [bx, bz] = body ? [body.x, body.z] : [z.x, z.z];
      for (const d of VEHICLE.hull) {
        const [ax, az] = [bx - car.x - fx * d, bz - car.z - fz * d];
        const gap = Math.hypot(ax, az) || 1e-6;
        const room = VEHICLE.hullRadius + ZOMBIE.radius;
        if (gap >= room) continue;
        if (body) {
          const { share, up } = CORPSE.bumped;
          throwBody(body, fx * car.speed * share, up, fz * car.speed * share, (this.random() - 0.5) * 2);
          events.push({ type: 'thump', at: [body.x, body.y, body.z], speed: CORPSE.heard * 2 });
        } else if (speed >= ZOMBIE.car.from && z.breed === 'boss') {
          // It stands like a wall, and the car stops.
          const mind = this.minds.get(z.id)!;
          if (mind.bumped === 0) {
            mind.bumped = BOSS.car.again;
            this.hurt(z, speed * BOSS.car.damage);
            events.push({ type: 'runOver', at: [z.x, z.y + 1.1, z.z], velocity: [0, 0, 0], speed, killed: z.deadFor > 0, mass: BREEDS.boss.mass });
          }
          car.speed *= 0.2;
        } else if (speed >= ZOMBIE.car.from) {
          this.hurt(z, z.health);
          this.throwAhead(z.corpse!, [fx * way, fz * way], speed, (way * (ax * -fz + az * fx)) / room);
          events.push({ type: 'runOver', at: [z.x, z.y + 0.9, z.z], velocity: [fx * way * speed, 0, fz * way * speed], speed, killed: true, mass: BREEDS[z.breed].mass });
          car.speed *= 1 - Math.min(0.6, ZOMBIE.car.slows * BREEDS[z.breed].mass);
        } else [z.x, z.z] = this.world.resolve(z.x + (ax / gap) * (room - gap), z.z + (az / gap) * (room - gap), ZOMBIE.radius, [z.x, z.z]);
        break;
      }
    }
  }

  /** The bumper takes the legs away, so the head swings back towards the car while the body flies ahead and up. `side` runs from -1 to 1. */
  private throwAhead(body: Corpse, [dx, dz]: readonly [number, number], speed: number, side: number): void {
    const { share, up, upBySpeed, aside, spin, spinBySpeed } = CORPSE.thrown;
    const out = side * aside * Math.min(1, speed / 8);
    const back = Math.sin(body.yaw) * dx + Math.cos(body.yaw) * dz > 0 ? 1 : -1;
    throwBody(body, dx * speed * share - dz * out, up + speed * upBySpeed, dz * speed * share + dx * out, -back * (spin + speed * spinBySpeed) * (0.8 + this.random() * 0.4));
  }

  private remove(index: number): void {
    this.minds.delete(this.zombies[index]!.id);
    this.zombies.splice(index, 1);
  }
}
