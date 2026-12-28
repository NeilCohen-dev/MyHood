import type { Sound } from '../audio/sound.ts';
import { CAR_VIEW, PLAYER, SIM, VEHICLE } from '../config/gameConfig.ts';
import { CHASE } from '../config/chase.ts';
import type { Mode } from '../config/modes.ts';
import { BONUS_NAMES } from '../config/supplies.ts';
import { HEALTH, HURT_VIEW } from '../config/health.ts';
import { GRENADE, GUNS, MELEE } from '../config/weapons.ts';
import { FixedStepper } from '../core/fixedLoop.ts';
import type { KeyboardMouse } from '../input/keyboardMouse.ts';
import type { GameMap } from '../map/types.ts';
import type { Renderer } from '../render/renderer.ts';
import type { HandsPose } from '../render/person.ts';
import { eyeHeight } from '../sim/body.ts';
import { lookDirection } from '../sim/chase.ts';
import type { HurtCause } from '../sim/health.ts';
import type { Vec3 } from '../sim/shotWorld.ts';
import { Simulation, type PlayerCommand } from '../sim/simulation.ts';
import { Hud } from '../ui/hud.ts';
import { tension } from './tension.ts';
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
  /** How far the camera hangs behind the player now; walls push it in at once and let it go gently. */
  private back: number = CHASE.back;
  private lastRender = 0;
  private readonly kick = new ViewKick();
  private readonly sound: Sound;
  /** Where the player looked when dying; the mouse no longer turns the view. */
  private lastLook: { yaw: number; pitch: number } | null = null;

  /** The renderer must already show `map`. */
  constructor(renderer: Renderer, uiRoot: HTMLElement, map: GameMap, mode: Mode, input: KeyboardMouse, sound: Sound) {
    this.input = input;
    this.sound = sound;
    this.simulation = new Simulation(map, mode);
    this.previous = this.pose();
    this.input.yawLimit = null;
    this.input.shopping = false;
    this.renderer = renderer;
    renderer.use();
    this.hud = new Hud(uiRoot, map);
    this.render(1);
  }

  /** Starts the loop; the returned function stops it. `onDeath` is called once, when the end screen is due. */
  run(onDeath: (cause: HurtCause) => void): () => void {
    let last = performance.now();
    let running = true;
    let handle = requestAnimationFrame(function frame(this: GameSession, now: number) {
      const alpha = this.stepper.advance((now - last) / 1000, (dt) => this.tick(dt));
      this.sound.music(tension(this.simulation), Math.min(0.1, (now - last) / 1000));
      last = now;
      this.render(alpha);
      const { health, deadFor } = this.simulation;
      if (health.killedBy && deadFor >= HEALTH.deathSeconds) onDeath(health.killedBy);
      // The end screen has just stopped this loop.
      if (running) handle = requestAnimationFrame(frame.bind(this));
    }.bind(this));
    return () => {
      running = false;
      cancelAnimationFrame(handle);
    };
  }

  dispose(): void {
    this.sound.stopMusic();
    this.hud.dispose();
    this.input.zoom = 1;
    this.renderer.clearMap();
  }

  private tick(dt: number): void {
    const sim = this.simulation;
    const before = sim.driving;
    this.previous = this.pose();
    this.kick.step(dt);
    if (!sim.shopInReach()) this.input.shopping = false;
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
    const { events, player, arsenal, driving } = this.simulation;
    const gun = arsenal.gun && GUNS[arsenal.gun.gun];
    this.input.zoom = gun ? 1 + (gun.zoom - 1) * arsenal.aim : 1;
    for (const event of events) {
      if (event.type === 'shot') this.kick.shot(event.gun, player.crouch > 0.5);
      if (event.type === 'explosion') this.kick.explosion(Math.hypot(event.at[0] - player.x, event.at[1] - player.y, event.at[2] - player.z));
      if (event.type === 'hurt') {
        this.kick.hurt(event.amount / HEALTH.full);
        this.hud.hurt(event.amount, event.from, player);
      }
      if (event.type === 'shot') {
        const alive = event.flesh.filter((f) => !f.corpse);
        if (alive.length) this.hud.hit(alive.some((f) => f.part === 'head'), alive.some((f) => f.killed));
      }
      if (event.type === 'runOver') this.shake = Math.max(this.shake, Math.min(CAR_VIEW.maxShake, event.speed * CAR_VIEW.shakePerBody));
      if (event.type === 'wave') this.hud.announce(`WAVE ${event.number}`, `${event.count} zombies are coming`);
      if (event.type === 'cleared') this.hud.announce('WAVE CLEARED', `+${this.simulation.horde!.difficulty.heal}% health`);
      if (event.type === 'boss') this.hud.announce('THE BOSS', 'It eats cars. Aim for the head.');
      if (event.type === 'bought') this.hud.bought(event.item);
      if (event.type === 'supply' && event.kind !== 'medkit') this.hud.announce(...BONUS_NAMES[event.kind]);
      if (event.type === 'carFire' && event.index === driving) this.hud.announce('CAR ON FIRE', 'Get out before it blows up');
      if (event.type === 'stab') this.hud.hit(false, event.wound.killed);
      if (event.type === 'roar') this.kick.explosion(Math.hypot(event.at[0] - player.x, event.at[2] - player.z) + 12);
      if (event.type === 'death') this.lastLook = { yaw: this.input.yaw, pitch: this.input.pitch };
      this.renderer.play(event);
      this.sound.play(event, player);
    }
  }

  private hands(): HandsPose {
    const { arsenal, player: { vx, vz, grounded } } = this.simulation;
    const { state, timer, weapon, aim } = arsenal;
    const { sinceMelee } = this.simulation;
    const gun = arsenal.gun && GUNS[arsenal.gun.gun];
    const whole = state === 'reloading' ? gun?.reload : state === 'throwing' ? GRENADE.throwDelay : gun?.equip ?? GRENADE.equip;
    const speed = grounded ? Math.hypot(vx, vz) : 0;
    return { weapon: this.simulation.health.dead ? null : weapon, state, aim, speed, running: speed > PLAYER.walkSpeed * 1.15, progress: 1 - timer / (whole || 1), knife: sinceMelee < MELEE.seconds ? sinceMelee / MELEE.seconds : null };
  }

  /** The view from behind and a little above. It rises over the body when the player dies. */
  private fromBehind({ x, y, z }: { x: number; y: number; z: number }, upright: number, yaw: number, look: number) {
    const sim = this.simulation;
    const { player, deadFor } = sim;
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, now - this.lastRender);
    this.lastRender = now;
    const rise = Math.min(1, deadFor / HEALTH.deathSeconds) ** 0.6;
    const pitch = look + (CHASE.farewell.pitch - look) * rise;
    const eye: Vec3 = [x, y + upright + CHASE.farewell.up * rise, z];
    const { pivot, back } = sim.chase(eye, yaw, pitch);
    this.back = Math.min(back, back + (this.back - back) * Math.exp(-CHASE.settle * dt));
    const dir = lookDirection(yaw, pitch);
    const near = sim.closeness();
    const at = pivot.map((p, i) => {
      const behind = p - dir[i]! * this.back;
      return behind + (eye[i]! - behind) * near;
    }) as Vec3;
    const facing = this.lastLook ?? this.input;
    const person = {
      x, y, z, yaw: facing.yaw, pitch: facing.pitch, vx: player.vx, vz: player.vz, crouch: player.crouch, grounded: player.grounded, deadFor, hands: this.hands(),
    };
    const hide = near > 0.7 || (deadFor === 0 && Math.hypot(at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]) < CHASE.hide);
    return { yaw, pitch, chase: { person, at, hide } };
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
    const { yaw, pitch } = this.lastLook ?? this.input;
    const { deadFor } = this.simulation;
    const torch = this.input.torch && deadFor === 0;
    const { fall, slump } = HURT_VIEW;
    const down = Math.min(1, deadFor / fall.seconds) ** 2; // faster and faster, like anything that falls
    this.hud.updateHealth(this.simulation, Math.min(1, deadFor / HEALTH.deathSeconds));
    const { pickups, grenades, supplies } = this.simulation;
    const horde = this.simulation.horde ? { zombies: this.simulation.horde.zombies, behind: (1 - alpha) / SIM.tickRate } : undefined;
    const tremble = this.kick.tremble(performance.now() / 1000);
    if (driving === null) {
      const upright = eyeHeight(mix(this.previous.crouch, now.crouch));
      const eye = upright + (fall.eye - upright) * down;
      const [seenYaw, seenPitch] = [yaw + this.kick.yaw + tremble.yaw, pitch + (fall.pitch - pitch) * down + this.kick.pitch + tremble.pitch];
      const world = { x, y, z, torch, pickups, grenades, supplies, cars, horde };
      if (this.simulation.closeness() === 1) this.renderer.draw({ ...world, yaw: seenYaw, pitch: seenPitch, eye, roll: fall.roll * down, hands: this.hands() });
      else this.renderer.draw({ ...world, ...this.fromBehind(world, upright, yaw + this.kick.yaw + tremble.yaw, pitch + this.kick.pitch + tremble.pitch) });
      this.hud.update(x, z, yaw, null, this.simulation.carInReach() !== null);
      this.hud.updateHorde(this.simulation, this.input.shopping);
      this.hud.updateWeapon(this.simulation);
      return;
    }
    const car = cars[driving]!;
    const { steer, speed } = car;
    const turn = Math.atan2(Math.sin(now.yaw - this.previous.yaw), Math.cos(now.yaw - this.previous.yaw));
    const heading = this.previous.yaw + turn * alpha;
    this.renderer.draw({ x, y, z, yaw: heading, pitch: pitch + (slump.pitch - pitch) * down + tremble.pitch, roll: slump.roll * down, torch, pickups, grenades, supplies, cars, horde, car: { index: driving, steer, speed, headYaw: yaw, shake: this.shake } });
    this.hud.update(x, z, heading, car, deadFor === 0);
    this.hud.updateHorde(this.simulation, false);
    this.hud.updateWeapon(this.simulation);
  }
}
