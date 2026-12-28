import { CAR_HEALTH, VEHICLE } from '../config/gameConfig.ts';
import type { CarKind } from '../map/types.ts';
import type { CollisionWorld } from './collision.ts';

export interface CarState {
  readonly kind: CarKind;
  x: number;
  z: number;
  /** 0 faces north, positive turns left, like the player. */
  yaw: number;
  /** Metres per second along the car; negative in reverse. */
  speed: number;
  /** Angle of the front wheels, positive to the right. */
  steer: number;
  /** In percent. At 0 it burns, and then it is a wreck. */
  health: number;
  /** Seconds until a burning car blows up; null while it does not burn. */
  fire: number | null;
  wreck: boolean;
}

export const parked = (kind: CarKind, x: number, z: number, yaw: number): CarState => ({ kind, x, z, yaw, speed: 0, steer: 0, health: CAR_HEALTH.full, fire: null, wreck: false });

/** Returns whether this set it on fire. */
export function hurtCar(car: CarState, amount: number): boolean {
  if (car.wreck || car.fire !== null || !(amount > 0)) return false;
  car.health = Math.max(0, car.health - amount);
  if (car.health > 0) return false;
  car.fire = CAR_HEALTH.burns;
  return true;
}

/** What is left of the engine, 0 to 1. */
const power = (car: CarState): number => (car.fire !== null || car.wreck ? 0 : car.health < CAR_HEALTH.limps ? CAR_HEALTH.limpPower : 1);

export interface CarControls {
  /** -1..1, right is positive. */
  steer: number;
  /** -1..1; backwards brakes first and then reverses. */
  throttle: number;
  handbrake: boolean;
}

const approach = (value: number, target: number, step: number) => (value < target ? Math.min(target, value + step) : Math.max(target, value - step));

function nextSpeed(speed: number, { throttle, handbrake }: CarControls, engine: number, dt: number): number {
  const v = VEHICLE;
  if (handbrake) return approach(speed, 0, v.handbrake * dt);
  if (throttle === 0 || (speed * throttle >= 0 && (engine === 0 || speed > v.maxSpeed * engine))) return approach(speed, 0, v.coasting * dt);
  if (speed * throttle < 0) return approach(speed, 0, v.braking * Math.abs(throttle) * dt);
  // The engine pulls less the faster it goes.
  if (throttle > 0) return Math.min(v.maxSpeed, speed + v.acceleration * engine * throttle * (1 - 0.7 * (speed / v.maxSpeed)) * dt);
  return Math.max(-v.reverseSpeed, speed + v.reverseAcceleration * throttle * dt);
}

/** How deep the car sits in something solid; 0 when it is clear. */
function overlap(car: CarState, world: CollisionWorld): number {
  const [fx, fz] = [-Math.sin(car.yaw), -Math.cos(car.yaw)];
  return Math.max(...VEHICLE.hull.map((d) => world.depth(car.x + fx * d, car.z + fz * d, VEHICLE.hullRadius)));
}

/** Moves one car by one tick. Returns the speed lost in a collision. */
export function driveCar(car: CarState, controls: CarControls, world: CollisionWorld, dt: number): number {
  const v = VEHICLE;
  car.speed = nextSpeed(car.speed, controls, power(car), dt);
  // Tyres only hold so much: the faster the car, the wider it turns.
  const grip = Math.atan((v.sideGrip * v.wheelbase) / Math.max(1, car.speed ** 2));
  car.steer = approach(car.steer, controls.steer * Math.min(v.maxSteer, grip), v.steerRate * dt);
  if (car.speed === 0) return 0;

  const wanted = car.speed;
  const steps = Math.max(1, Math.ceil((Math.abs(wanted) * dt) / v.longestStep));
  for (let i = 0; i < steps && car.speed !== 0; i++) move(car, world, dt / steps);
  return Math.abs(wanted) - Math.abs(car.speed);
}

function move(car: CarState, world: CollisionWorld, dt: number): void {
  const v = VEHICLE;
  const { x, z, yaw } = car;
  const before = overlap(car, world);
  // The car turns about its rear axle, which only rolls straight ahead.
  const rearX = x + Math.sin(yaw) * v.rearAxle - Math.sin(yaw) * car.speed * dt;
  const rearZ = z + Math.cos(yaw) * v.rearAxle - Math.cos(yaw) * car.speed * dt;
  car.yaw = yaw - ((car.speed * Math.tan(car.steer)) / v.wheelbase) * dt;
  car.x = rearX - Math.sin(car.yaw) * v.rearAxle;
  car.z = rearZ - Math.cos(car.yaw) * v.rearAxle;
  const [freeX, freeZ] = [car.x, car.z];

  let touched = false;
  for (let pass = 0; pass < 4; pass++) {
    let clear = true;
    for (const d of v.hull) {
      const cx = car.x - Math.sin(car.yaw) * d;
      const cz = car.z - Math.cos(car.yaw) * d;
      const [px, pz] = world.resolve(cx, cz, v.hullRadius);
      const [dx, dz] = [px - cx, pz - cz];
      if (dx === 0 && dz === 0) continue;
      clear = false;
      touched = true;
      car.x += dx;
      car.z += dz;
      // A push away from the middle also swings the car round.
      car.yaw += ((dz * Math.sin(car.yaw) - dx * Math.cos(car.yaw)) * d * 0.5) / (d * d + 1.5);
    }
    if (clear) break;
  }
  if (!touched) {
    car.yaw %= Math.PI * 2;
    return;
  }
  // Wedged between two things: stay put. A car that was parked touching something may still pull away.
  if (overlap(car, world) > Math.max(0.03, before) || Math.hypot(car.x - freeX, car.z - freeZ) > 1) {
    Object.assign(car, { x, z, yaw, speed: 0 });
    return;
  }
  // Only the movement that really happened along the car stays as speed.
  const real = ((x - car.x) * Math.sin(yaw) + (z - car.z) * Math.cos(yaw)) / dt;
  car.speed = Math.sign(real) === Math.sign(car.speed) ? Math.sign(real) * Math.min(Math.abs(real), Math.abs(car.speed)) : 0;
  car.yaw %= Math.PI * 2;
}
