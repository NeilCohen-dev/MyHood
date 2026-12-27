import type { Sound } from '../audio/sound.ts';
import { CAR_VIEW, PLAYER, SIM, VEHICLE } from '../config/gameConfig.ts';
import { GRENADE, GUNS } from '../config/weapons.ts';
import { FixedStepper } from '../core/fixedLoop.ts';
import type { KeyboardMouse } from '../input/keyboardMouse.ts';
import type { GameMap } from '../map/types.ts';
import type { Renderer } from '../render/renderer.ts';
import type { HandsPose } from '../render/viewModel.ts';
import { Simulation, type PlayerCommand } from '../sim/simulation.ts';
import { Hud } from '../ui/hud.ts';
import { ViewKick } from './viewKick.ts';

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
  private readonly kick = new ViewKick();
  private readonly sound: Sound;

  /** The renderer must already show `map`. */
  constructor(renderer: Renderer, uiRoot: HTMLElement, map: GameMap, input: KeyboardMouse, sound: Sound) {
    this.input = input;
    this.sound = sound;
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
    this.input.zoom = 1;
    this.renderer.clearMap();
  }

  private tick(dt: number): void {
    const sim = this.simulation;
    const before = sim.driving;
    this.previous = this.pose();
    this.kick.step(dt);
    sim.step(this.command(), dt);
    this.show();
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

  /** Recoil moves the aim itself, so bullets go where the crosshair is. */
  private command(): PlayerCommand {
    const command = this.input.command();
    if (this.simulation.driving !== null) return command;
    return { ...command, yaw: command.yaw + this.kick.yaw, pitch: command.pitch + this.kick.pitch };
  }

  /** Hands what just happened to everything that draws, sounds or shakes. */
  private show(): void {
    const { events, player, arsenal } = this.simulation;
    const gun = arsenal.gun && GUNS[arsenal.gun.gun];
    this.input.zoom = gun ? 1 + (gun.zoom - 1) * arsenal.aim : 1;
    for (const event of events) {
      if (event.type === 'shot') this.kick.shot(event.gun, player.crouch > 0.5);
      if (event.type === 'explosion') this.kick.explosion(Math.hypot(event.at[0] - player.x, event.at[1] - player.y, event.at[2] - player.z));
      this.renderer.play(event);
      this.sound.play(event, player);
    }
  }

  private hands(): HandsPose {
    const { arsenal, player: { vx, vz, grounded } } = this.simulation;
    const { state, timer, weapon, aim } = arsenal;
    const gun = arsenal.gun && GUNS[arsenal.gun.gun];
    const whole = state === 'reloading' ? gun?.reload : state === 'throwing' ? GRENADE.throwDelay : gun?.equip ?? GRENADE.equip;
    const speed = grounded ? Math.hypot(vx, vz) : 0;
    return { weapon, state, aim, speed, running: speed > PLAYER.walkSpeed * 1.15, progress: 1 - timer / (whole || 1) };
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
    const { pickups, grenades } = this.simulation;
    const tremble = this.kick.tremble(performance.now() / 1000);
    if (driving === null) {
      const eye = PLAYER.eyeHeight + (PLAYER.crouchEyeHeight - PLAYER.eyeHeight) * mix(this.previous.crouch, now.crouch);
      const [seenYaw, seenPitch] = [yaw + this.kick.yaw + tremble.yaw, pitch + this.kick.pitch + tremble.pitch];
      this.renderer.draw({ x, y, z, yaw: seenYaw, pitch: seenPitch, eye, hands: this.hands(), pickups, grenades });
      this.hud.update(x, z, yaw, null, this.simulation.carInReach() !== null);
      this.hud.updateWeapon(this.simulation);
      return;
    }
    const { steer, speed } = cars[driving]!;
    const turn = Math.atan2(Math.sin(now.yaw - this.previous.yaw), Math.cos(now.yaw - this.previous.yaw));
    const heading = this.previous.yaw + turn * alpha;
    this.renderer.draw({ x, y, z, yaw: heading, pitch: pitch + tremble.pitch, pickups, grenades, car: { index: driving, steer, speed, headYaw: yaw, shake: this.shake } });
    this.hud.update(x, z, heading, speed, Math.abs(speed) <= VEHICLE.exitSpeed);
    this.hud.updateWeapon(this.simulation);
  }
}
