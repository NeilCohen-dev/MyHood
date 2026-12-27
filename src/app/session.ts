import { CAR_VIEW, PLAYER, SIM, VEHICLE } from '../config/gameConfig.ts';
import { FixedStepper } from '../core/fixedLoop.ts';
import type { KeyboardMouse } from '../input/keyboardMouse.ts';
import type { GameMap } from '../map/types.ts';
import type { Renderer } from '../render/renderer.ts';
import { Simulation } from '../sim/simulation.ts';
import { Hud } from '../ui/hud.ts';

/** Where the player stands or sits, and how far down they crouch. */
type Pose = { x: number; y: number; z: number; yaw: number; crouch: number };

/** One match: owns the simulation and its views, and runs the frame loop while not paused. */
export class GameSession {
  readonly simulation: Simulation;
  private readonly renderer: Renderer;
  private readonly hud: Hud;
  private readonly input: KeyboardMouse;
  private readonly stepper = new FixedStepper(SIM.tickRate, SIM.maxFrameSeconds);
  private previous: Pose;
  /** The camera's nod after a crash, radians. */
  private shake = 0;

  /** The renderer must already show `map`. */
  constructor(renderer: Renderer, uiRoot: HTMLElement, map: GameMap, input: KeyboardMouse) {
    this.input = input;
    this.simulation = new Simulation(map);
    this.previous = this.pose();
    this.input.yawLimit = null;
    this.renderer = renderer;
    this.hud = new Hud(uiRoot, map);
    this.render(1);
  }

  /** Starts the loop; the returned function stops it. */
  run(): () => void {
    let last = performance.now();
    let handle = requestAnimationFrame(function frame(this: GameSession, now: number) {
      const alpha = this.stepper.advance((now - last) / 1000, (dt) => this.tick(dt));
      last = now;
      this.render(alpha);
      handle = requestAnimationFrame(frame.bind(this));
    }.bind(this));
    return () => cancelAnimationFrame(handle);
  }

  dispose(): void {
    this.hud.dispose();
    this.renderer.clearMap();
  }

  private tick(dt: number): void {
    const sim = this.simulation;
    const before = sim.driving;
    this.previous = this.pose();
    sim.step(this.input.command(), dt);
    this.shake = Math.max(this.shake * Math.exp(-CAR_VIEW.shakeFade * dt), Math.min(CAR_VIEW.maxShake, sim.impact * CAR_VIEW.shakePerSpeed));
    if (sim.driving === before) return;
    // The seat changed: no gliding between the two places, and the view starts straight ahead.
    this.previous = this.pose();
    this.shake = 0;
    if (before !== null) this.renderer.parkCar(before, sim.cars[before]!);
    this.input.yawLimit = sim.driving === null ? null : VEHICLE.headTurn;
    this.input.yaw = sim.driving === null ? sim.player.yaw : 0;
    this.input.pitch = 0;
  }

  private pose(): Pose {
    const { player: { x, y, z, yaw, crouch }, driving, cars } = this.simulation;
    return { x, y, z, crouch, yaw: driving === null ? yaw : cars[driving]!.yaw };
  }

  private render(alpha: number): void {
    const { driving, cars } = this.simulation;
    const now = this.pose();
    const mix = (a: number, b: number) => a + (b - a) * alpha;
    const x = mix(this.previous.x, now.x);
    const y = mix(this.previous.y, now.y);
    const z = mix(this.previous.z, now.z);
    // Look direction comes straight from the mouse, so aiming has no added delay.
    const { yaw, pitch } = this.input;
    if (driving === null) {
      const eye = PLAYER.eyeHeight + (PLAYER.crouchEyeHeight - PLAYER.eyeHeight) * mix(this.previous.crouch, now.crouch);
      this.renderer.draw({ x, y, z, yaw, pitch, eye });
      this.hud.update(x, z, yaw, null, this.simulation.carInReach() !== null);
      return;
    }
    const { steer, speed } = cars[driving]!;
    const turn = Math.atan2(Math.sin(now.yaw - this.previous.yaw), Math.cos(now.yaw - this.previous.yaw));
    const heading = this.previous.yaw + turn * alpha;
    this.renderer.draw({ x, y, z, yaw: heading, pitch, car: { index: driving, steer, speed, headYaw: yaw, shake: this.shake } });
    this.hud.update(x, z, heading, speed, Math.abs(speed) <= VEHICLE.exitSpeed);
  }
}
