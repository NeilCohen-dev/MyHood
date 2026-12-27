import { PLAYER, VEHICLE } from '../config/gameConfig.ts';
import { groundHeight } from '../map/terrain.ts';
import type { GameMap } from '../map/types.ts';
import { CollisionWorld } from './collision.ts';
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
}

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
  private useHeld = false;
  private readonly ground: (x: number, z: number) => number;

  constructor(map: GameMap) {
    this.world = new CollisionWorld(map);
    const [x, z] = this.world.resolve(map.spawn[0], map.spawn[1], PLAYER.radius);
    this.ground = (x, z) => groundHeight(map.hills, x, z);
    this.player = { x, y: this.ground(x, z), z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, grounded: true, crouch: 0 };
    this.cars = map.cars.map(({ at, yaw, kind }) => ({ kind, x: at[0], z: at[1], yaw, speed: 0, steer: 0 }));
  }

  step(raw: PlayerCommand, dt: number): void {
    const command = sanitizeCommand(raw);
    this.impact = 0;
    const pressed = command.use && !this.useHeld;
    this.useHeld = command.use;
    if (pressed && (this.driving === null ? this.getIn() : this.getOut(command.yaw))) return;
    if (this.driving === null) this.walk(command, dt);
    else this.drive(this.cars[this.driving]!, command, dt);
  }

  /** The car the player could get into from here. */
  carInReach(): number | null {
    const { x, z, grounded } = this.player;
    if (this.driving !== null || !grounded) return null;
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
  }

  private walk(command: PlayerCommand, dt: number): void {
    const p = this.player;
    p.yaw = command.yaw;
    p.pitch = command.pitch;

    const step = dt / PLAYER.crouchTime;
    p.crouch = command.crouch ? Math.min(1, p.crouch + step) : Math.max(0, p.crouch - step);

    const speed = command.crouch ? PLAYER.crouchSpeed : command.sprint && command.forward > 0 ? PLAYER.sprintSpeed : PLAYER.walkSpeed;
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
