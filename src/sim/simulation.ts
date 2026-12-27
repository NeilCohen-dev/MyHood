import { CAR_VIEW, PLAYER, VEHICLE } from '../config/gameConfig.ts';
import { BODY, CRASH } from '../config/health.ts';
import { COMBAT, GRENADE, GUNS, SLOTS, type GunId, type WeaponId } from '../config/weapons.ts';
import type { Mode } from '../config/modes.ts';
import { ZOMBIE } from '../config/modes.ts';
import { groundHeight } from '../map/terrain.ts';
import type { GameMap } from '../map/types.ts';
import { Arsenal, type ArsenalEvent } from './arsenal.ts';
import { CHASE } from '../config/chase.ts';
import { chaseView, closeness } from './chase.ts';
import { bodyPoints, eyeHeight, hitBody, type BodyPart, type Stance } from './body.ts';
import { CollisionWorld } from './collision.ts';
import { moveGrenade, type LiveGrenade } from './grenades.ts';
import { blastDamage, bulletDamage, crashDamage, Health, type HurtCause } from './health.ts';
import { Horde, type HordeEvent } from './horde.ts';
import { hasRoom, Pickups, type Pickup } from './pickups.ts';
import { ShotWorld, type RayHit, type Vec3 } from './shotWorld.ts';
import { driveCar, type CarState } from './vehicle.ts';

/** All a player may ask for in one tick. Online, this is the only thing a client sends. */
export interface PlayerCommand {
  /** -1..1, right is positive. */
  strafe: number;
  /** -1..1, forward is positive. */
  forward: number;
  /** Where the player looks. In a car it is measured from straight ahead. */
  yaw: number;
  pitch: number;
  /** In a car: the handbrake. */
  jump: boolean;
  sprint: boolean;
  /** Held to stay low. */
  crouch: boolean;
  /** Gets into the nearest car or out of it, once for every press. */
  use: boolean;
  fire: boolean;
  /** Held to raise the gun to the eye. */
  aim: boolean;
  /** Picks up the weapon in reach, once for every press; reloads when there is none. */
  take: boolean;
  /** Number of the slot to take in hand, from 1; 0 keeps the current one. */
  slot: number;
  /** -1 or 1 steps through the weapons. */
  cycle: number;
  /** Looks through the player's own eyes instead of from behind. */
  firstPerson: boolean;
}

/** Asks for nothing. */
export const IDLE: PlayerCommand = {
  strafe: 0, forward: 0, yaw: 0, pitch: 0, jump: false, sprint: false, crouch: false, use: false, fire: false, aim: false, take: false, slot: 0, cycle: 0, firstPerson: false,
};

/** A bullet that met somebody. */
export interface Wound { at: Vec3; dir: Vec3; id: number; part: BodyPart; killed: boolean }

/** What happened during one tick, for everything that shows or sounds. */
export type SimEvent =
  | Exclude<ArsenalEvent, { type: 'shot' | 'throw' }>
  | { type: 'shot'; gun: GunId; from: Vec3; hits: RayHit[]; /** Where bullets that met nothing were heading. */ misses: Vec3[]; flesh: Wound[] }
  | Exclude<HordeEvent, { type: 'maul' }>
  | { type: 'throw' }
  | { type: 'pickup'; weapon: WeaponId }
  | { type: 'bounce'; at: Vec3; speed: number }
  | { type: 'explosion'; at: Vec3 }
  /** The car struck something; `speed` is what it lost. */
  | { type: 'crash'; speed: number }
  /** `from` is where it came from, if from somewhere else. */
  | { type: 'hurt'; amount: number; cause: HurtCause; from: Vec3 | null }
  | { type: 'death'; cause: HurtCause };

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  grounded: boolean;
  /** 0 stands upright, 1 is all the way down. */
  crouch: number;
}

const finite = (value: unknown, limit: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(limit, Math.max(-limit, value)) : 0;

/** Clamps an untrusted command, so no input can move a player faster than the rules allow. */
export function sanitizeCommand(raw: PlayerCommand): PlayerCommand {
  return {
    strafe: finite(raw.strafe, 1),
    forward: finite(raw.forward, 1),
    yaw: finite(raw.yaw, 1e6) % (Math.PI * 2),
    pitch: finite(raw.pitch, PLAYER.maxPitch),
    jump: raw.jump === true,
    sprint: raw.sprint === true,
    crouch: raw.crouch === true,
    use: raw.use === true,
    fire: raw.fire === true,
    aim: raw.aim === true,
    take: raw.take === true,
    slot: Math.trunc(finite(raw.slot, SLOTS.length)),
    cycle: Math.trunc(finite(raw.cycle, 1)),
    firstPerson: raw.firstPerson === true,
  };
}

/** Authoritative game rules. No rendering, DOM, clock or randomness: same commands, same result. */
export class Simulation {
  private readonly world: CollisionWorld;
  readonly player: PlayerState;
  readonly cars: readonly CarState[];
  /** Number of the car the player drives. */
  driving: number | null = null;
  /** Speed lost in a crash during the last tick, metres per second. */
  impact = 0;
  readonly arsenal = new Arsenal();
  readonly health = new Health();
  /** Seconds since the player died. */
  deadFor = 0;
  firstPerson = false;
  readonly grenades: LiveGrenade[] = [];
  /** Cleared at the start of every tick. */
  readonly events: SimEvent[] = [];
  /** The zombies; null in other modes. */
  readonly horde: Horde | null = null;
  private readonly shots: ShotWorld;
  private readonly floor: Pickups;
  /** The blow that is happening to the car: speed lost so far, and for how many ticks. */
  private blow = { lost: 0, ticks: 0 };
  private useHeld = false;
  private takeHeld = false;
  private grenadeId = 0;
  private randomState = 0x2f6e2b1;
  private readonly ground: (x: number, z: number) => number;

  constructor(map: GameMap, mode: Mode = { kind: 'roam' }) {
    this.world = new CollisionWorld(map);
    const [x, z] = this.world.resolve(map.spawn[0], map.spawn[1], PLAYER.radius);
    this.ground = (x, z) => groundHeight(map.hills, x, z);
    this.player = { x, y: this.ground(x, z), z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, grounded: true, crouch: 0 };
    this.cars = map.cars.map(({ at, yaw, kind }) => ({ kind, x: at[0], z: at[1], yaw, speed: 0, steer: 0 }));
    this.shots = new ShotWorld(map, this.cars);
    this.floor = new Pickups(map);
    if (mode.kind !== 'zombies') return;
    this.horde = new Horde(mode.difficulty, this.world, map.halfSize, this.ground, () => this.random());
    // Nobody meets them with bare hands.
    this.arsenal.take({ gun: 'pistol', magazine: GUNS.pistol.magazine, reserve: GUNS.pistol.maxReserve });
  }

  step(raw: PlayerCommand, dt: number): void {
    // The dead ask for nothing: they fall where they are, and their car rolls to a stop.
    const command = this.health.dead ? { ...IDLE, yaw: this.player.yaw, pitch: this.player.pitch } : sanitizeCommand(raw);
    if (this.health.dead) this.deadFor += dt;
    else this.firstPerson = command.firstPerson;
    this.impact = 0;
    this.events.length = 0;
    this.moveGrenades(dt);
    this.floor.step(dt);
    this.stepHorde(dt);
    const pressed = command.use && !this.useHeld;
    this.useHeld = command.use;
    if (pressed && (this.driving === null ? this.getIn() : this.getOut(command.yaw))) return;
    const taking = command.take && !this.takeHeld;
    this.takeHeld = command.take;
    if (this.driving !== null) return this.drive(this.cars[this.driving]!, command, dt);
    this.walk(command, dt);
    if (!this.health.dead) this.fight(command, taking, dt);
  }

  /**
   * Someone else's bullet: hurts the player unless something solid stands in between.
   * Characters shoot through this. Returns the part that was hit.
   */
  takeBullet(gun: GunId, from: Vec3, dir: Vec3): BodyPart | null {
    const hit = hitBody(from, dir, this.player, GUNS[gun].range);
    if (!hit || this.health.dead || this.shots.raycast(from, dir, hit.distance, this.driving)) return null;
    this.hurt(bulletDamage(gun, hit.distance) * BODY.factor[hit.part] * this.shelter, 'bullet', from);
    return hit.part;
  }

  private get shelter(): number {
    return this.driving === null ? 1 : BODY.inCar;
  }

  /** What walls hide is spared: each part of the body that sees the blast takes its share. */
  private feelBlast(at: Vec3): void {
    this.hurt(this.blastOn(this.player, at) * this.shelter, 'blast', at);
    for (const zombie of this.horde?.zombies ?? []) this.horde!.hurt(zombie, this.blastOn(zombie, at) * ZOMBIE.blast);
  }

  private blastOn(body: Stance, at: Vec3): number {
    const from: Vec3 = [at[0], at[1] + 0.05, at[2]];
    const points = bodyPoints(body);
    let total = 0;
    for (const p of points) {
      const to: Vec3 = [p[0] - from[0], p[1] - from[1], p[2] - from[2]];
      const d = Math.hypot(...to);
      if (d < 1e-6 || !this.shots.raycast(from, [to[0] / d, to[1] / d, to[2] / d], d, this.driving)) total += blastDamage(d);
    }
    return total / points.length;
  }

  private feelBlow(): void {
    const { blow } = this;
    if (this.impact < 0.3 && blow.ticks === 0) return;
    blow.lost += this.impact;
    if (++blow.ticks < CRASH.ticks) return;
    const { lost } = blow;
    blow.lost = blow.ticks = 0;
    if (lost < CAR_VIEW.crashSpeed) return;
    this.events.push({ type: 'crash', speed: lost });
    this.hurt(crashDamage(lost), 'crash', null);
  }

  private stepHorde(dt: number): void {
    if (!this.horde) return;
    const { x, z, yaw } = this.player;
    for (const event of this.horde.step({ x, z, yaw, alive: !this.health.dead, car: this.driving === null ? null : this.cars[this.driving]! }, dt)) {
      if (event.type === 'maul') {
        this.hurt(event.damage * this.shelter, 'maul', event.at);
        continue;
      }
      if (event.type === 'cleared') this.health.heal(this.horde.difficulty.heal);
      this.events.push(event);
    }
  }

  private hurt(amount: number, cause: HurtCause, from: Vec3 | null): void {
    const lost = this.health.hurt(amount, cause);
    if (lost === 0) return;
    this.events.push({ type: 'hurt', amount: lost, cause, from });
    if (this.health.dead) this.events.push({ type: 'death', cause });
  }

  get pickups(): readonly Pickup[] {
    return this.floor.all;
  }

  /** The weapon R would pick up from here, and whether the player has room for it. */
  pickupInReach(): { pickup: Pickup; room: boolean } | null {
    if (this.driving !== null || this.health.dead) return null;
    const { x, y, z } = this.player;
    const eye = this.eye();
    const pickup = this.floor.nearest(x, y, z, (p) => {
      const to: Vec3 = [p.x - eye[0], p.y + 0.12 - eye[1], p.z - eye[2]];
      const d = Math.hypot(...to);
      return d < 1e-6 || !this.shots.raycast(eye, [to[0] / d, to[1] / d, to[2] / d], d);
    });
    return pickup && { pickup, room: hasRoom(pickup, this.arsenal) };
  }

  /** Half-angle of the cone the next bullet may land in. */
  spread(): number {
    const { vx, vz, grounded } = this.player;
    return this.arsenal.spread(grounded ? Math.min(1, Math.hypot(vx, vz) / PLAYER.walkSpeed) : 1.6);
  }

  /** 1 while the player looks through their own eyes or a telescopic sight, 0 from behind. */
  closeness(): number {
    const gun = this.arsenal.gun;
    return closeness(this.firstPerson, !!gun && GUNS[gun.gun].scope === true, this.arsenal.aim);
  }

  /** Where the view from behind hangs, for eyes at `eye` that look this way. */
  chase(eye: Vec3, yaw: number, pitch: number) {
    return chaseView(eye, yaw, pitch, this.arsenal.gun ? this.arsenal.aim : 0, (from, dir, max) => this.shots.raycast(from, dir, max)?.distance ?? max);
  }

  /** Where the crosshair points, seen from the player's eyes. The view hangs beside the head, so the two differ a little. */
  private line(range: number): { yaw: number; pitch: number } {
    const { yaw, pitch } = this.player;
    if (this.closeness() === 1) return { yaw, pitch };
    const eye = this.eye();
    const { pivot } = this.chase(eye, yaw, pitch);
    const dir = this.direction(0, 0);
    const wall = this.shots.raycast(pivot, dir, range)?.distance ?? range;
    const far = Math.max(CHASE.nearest, this.horde?.meet(pivot, dir, wall)?.distance ?? wall);
    const [x, y, z] = [pivot[0] + dir[0] * far - eye[0], pivot[1] + dir[1] * far - eye[1], pivot[2] + dir[2] * far - eye[2]];
    return { yaw: Math.atan2(-x, -z), pitch: Math.atan2(y, Math.hypot(x, z)) };
  }

  private eye(): Vec3 {
    const { x, y, z, crouch } = this.player;
    return [x, y + eyeHeight(crouch), z];
  }

  private fight(command: PlayerCommand, taking: boolean, dt: number): void {
    const found = taking ? this.pickupInReach() : null;
    if (found?.room && this.arsenal.state !== 'throwing' && this.floor.take(found.pickup, this.arsenal, this.player)) {
      this.events.push({ type: 'pickup', weapon: found.pickup.weapon });
    }
    const slot = SLOTS[command.slot - 1] ?? null;
    for (const event of this.arsenal.step({ fire: command.fire, aim: command.aim, reload: taking && !found?.room, slot, cycle: command.cycle }, dt)) {
      if (event.type === 'shot') this.shoot(event.gun);
      else if (event.type === 'throw') this.throwGrenade();
      else this.events.push(event);
    }
  }

  private shoot(gun: GunId): void {
    const { pellets, range } = GUNS[gun];
    const from = this.eye();
    const cone = this.spread();
    const line = this.line(range);
    const hits: RayHit[] = [];
    const misses: Vec3[] = [];
    const flesh: Wound[] = [];
    for (let i = 0; i < pellets; i++) {
      // Even over the disc, so shots do not gather in the middle.
      const off = Math.sqrt(this.random()) * cone;
      const dir = this.direction(this.random() * Math.PI * 2, off, line);
      const hit = this.shots.raycast(from, dir, range);
      const met = this.horde?.meet(from, dir, hit?.distance ?? range);
      if (met) {
        const head = met.part === 'head';
        const killed = this.horde!.hurt(met.zombie, bulletDamage(gun, met.distance) * (head ? ZOMBIE.head : BODY.factor[met.part]), head);
        flesh.push({ at: [from[0] + dir[0] * met.distance, from[1] + dir[1] * met.distance, from[2] + dir[2] * met.distance], dir, id: met.zombie.id, part: met.part, killed });
      } else if (hit) hits.push(hit);
      else misses.push([from[0] + dir[0] * range, from[1] + dir[1] * range, from[2] + dir[2] * range]);
    }
    this.events.push({ type: 'shot', gun, from, hits, misses, flesh });
  }

  private throwGrenade(): void {
    this.events.push({ type: 'throw' });
    if (this.grenades.length >= GRENADE.maxLive) return;
    const dir = this.direction(Math.PI / 2, GRENADE.lift);
    const from = this.eye();
    // The hand is in front of the eye, but never on the other side of a wall.
    const wall = this.shots.raycast(from, dir, 0.5);
    const reach = wall ? Math.max(0, wall.distance - GRENADE.size * 2) : 0.5;
    const { vx, vz } = this.player;
    this.grenades.push({
      id: this.grenadeId++, at: [from[0] + dir[0] * reach, from[1] + dir[1] * reach, from[2] + dir[2] * reach],
      velocity: [dir[0] * GRENADE.speed + vx, dir[1] * GRENADE.speed, dir[2] * GRENADE.speed + vz], fuse: GRENADE.fuse, resting: false,
    });
  }

  private moveGrenades(dt: number): void {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i]!;
      const speed = moveGrenade(g, this.shots, dt);
      if (speed > 0.8) this.events.push({ type: 'bounce', at: [...g.at], speed });
      if (g.fuse > 0) continue;
      this.grenades.splice(i, 1);
      this.events.push({ type: 'explosion', at: [...g.at] });
      this.feelBlast(g.at);
    }
  }

  /** Where the player looks, turned by `off` towards `around` (0 is right, a quarter turn is up). */
  private direction(around: number, off: number, { yaw, pitch }: { yaw: number; pitch: number } = this.player): Vec3 {
    const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
    const [right, up, ahead] = [Math.cos(around) * Math.sin(off), Math.sin(around) * Math.sin(off), Math.cos(off)];
    return [cy * right + sy * sp * up - sy * cp * ahead, cp * up + sp * ahead, -sy * right + cy * sp * up - cy * cp * ahead];
  }

  /** Repeatable 0..1 numbers (mulberry32), so the same commands always give the same shots. */
  private random(): number {
    this.randomState = (this.randomState + 0x6d2b79f5) | 0;
    let t = Math.imul(this.randomState ^ (this.randomState >>> 15), 1 | this.randomState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** The car the player could get into from here. */
  carInReach(): number | null {
    const { x, z, grounded } = this.player;
    if (this.driving !== null || !grounded || this.health.dead) return null;
    let best: number | null = null;
    let gap: number = VEHICLE.reach;
    this.cars.forEach((car, i) => {
      if (car.kind === 'covered' || Math.abs(car.x - x) > 6 || Math.abs(car.z - z) > 6) return;
      const d = this.world.gapToCar(i, x, z);
      if (d < gap) {
        gap = d;
        best = i;
      }
    });
    return best;
  }

  private getIn(): boolean {
    const index = this.carInReach();
    if (index === null) return false;
    const car = this.cars[index]!;
    const p = this.player;
    this.world.removeCar(index);
    // Not through a fence.
    if (!this.world.isClearLine([p.x, p.z], [car.x, car.z])) {
      this.world.parkCar(index, { at: [car.x, car.z], yaw: car.yaw });
      return false;
    }
    this.driving = index;
    this.horde?.carMoved(car.x, car.z);
    this.arsenal.putAway();
    Object.assign(p, { x: car.x, y: this.ground(car.x, car.z), z: car.z, vx: 0, vy: 0, vz: 0, yaw: car.yaw, pitch: 0, crouch: 0 });
    return true;
  }

  private getOut(look: number): boolean {
    const index = this.driving!;
    const car = this.cars[index]!;
    if (Math.abs(car.speed) > VEHICLE.exitSpeed) return false;
    const [sin, cos] = [Math.sin(car.yaw), Math.cos(car.yaw)];
    const at = [car.x, car.z] as const;
    const spots = VEHICLE.exits.map(([right, ahead]) => [car.x + cos * right - sin * ahead, car.z - sin * right - cos * ahead] as const)
      .filter((spot) => this.world.isClearLine(at, spot));
    this.world.parkCar(index, { at, yaw: car.yaw });
    const spot = spots.find(([x, z]) => this.world.isFree(x, z, PLAYER.radius));
    if (!spot) {
      this.world.removeCar(index); // no room for a door on any side
      return false;
    }
    this.driving = null;
    this.horde?.carMoved(car.x, car.z);
    car.speed = car.steer = 0;
    Object.assign(this.player, { x: spot[0], y: this.ground(...spot), z: spot[1], vx: 0, vy: 0, vz: 0, yaw: car.yaw + look, grounded: true });
    return true;
  }

  private drive(car: CarState, command: PlayerCommand, dt: number): void {
    this.impact = driveCar(car, { steer: command.strafe, throttle: command.forward, handbrake: command.jump }, this.world, dt);
    const p = this.player;
    p.x = car.x;
    p.y = this.ground(car.x, car.z);
    p.z = car.z;
    p.vx = -Math.sin(car.yaw) * car.speed;
    p.vz = -Math.cos(car.yaw) * car.speed;
    p.yaw = car.yaw + Math.min(VEHICLE.headTurn, Math.max(-VEHICLE.headTurn, command.yaw));
    p.pitch = command.pitch;
    this.feelBlow();
  }

  private walk(command: PlayerCommand, dt: number): void {
    const p = this.player;
    p.yaw = command.yaw;
    p.pitch = command.pitch;

    const step = dt / PLAYER.crouchTime;
    p.crouch = command.crouch ? Math.min(1, p.crouch + step) : Math.max(0, p.crouch - step);

    // Nobody shoots or aims while running.
    const armed = this.arsenal.gun !== null;
    const speed = command.crouch ? PLAYER.crouchSpeed
      : command.aim && armed ? COMBAT.aimWalkSpeed
      : command.sprint && command.forward > 0 && !(command.fire && armed) ? PLAYER.sprintSpeed : PLAYER.walkSpeed;
    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    // Walking diagonally is not faster than walking straight.
    const pace = speed / Math.max(1, Math.hypot(command.strafe, command.forward));
    const targetX = (command.strafe * cos - command.forward * sin) * pace;
    const targetZ = (-command.strafe * sin - command.forward * cos) * pace;
    const maxChange = (p.grounded ? PLAYER.acceleration : PLAYER.airAcceleration) * dt;
    const dvx = targetX - p.vx;
    const dvz = targetZ - p.vz;
    const change = Math.hypot(dvx, dvz);
    const scale = change > maxChange ? maxChange / change : 1;
    p.vx += dvx * scale;
    p.vz += dvz * scale;

    if (command.jump && p.grounded && !command.crouch) {
      p.vy = PLAYER.jumpSpeed;
      p.grounded = false;
    }
    if (!p.grounded) {
      p.vy -= PLAYER.gravity * dt;
      p.y += p.vy * dt;
    }

    const wantedX = p.x + p.vx * dt;
    const wantedZ = p.z + p.vz * dt;
    const [x, z] = this.world.resolve(wantedX, wantedZ, PLAYER.radius, [p.x, p.z]);
    // Walls cancel the blocked part of the velocity but never add any.
    if (x !== wantedX || z !== wantedZ) {
      const realX = (x - p.x) / dt;
      const realZ = (z - p.z) / dt;
      const real = Math.hypot(realX, realZ);
      const cap = Math.hypot(p.vx, p.vz);
      const limit = real > cap && real > 0 ? cap / real : 1;
      p.vx = realX * limit;
      p.vz = realZ * limit;
    }
    p.x = x;
    p.z = z;
    // Feet follow the slope; a jump ends where it meets the ground.
    const floor = this.ground(x, z);
    if (p.grounded || p.y <= floor) {
      p.y = floor;
      p.vy = 0;
      p.grounded = true;
    }
  }
}
