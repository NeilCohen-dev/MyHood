import * as THREE from 'three';
import { PLAYER, VIEW } from '../config/gameConfig.ts';
import { PALETTE } from '../config/palette.ts';
import { DEFAULT_QUALITY, QUALITY, type QualityName } from '../config/quality.ts';
import { PLAYER_OUTFIT } from '../config/people.ts';
import { GUNS } from '../config/weapons.ts';
import type { GameMap } from '../map/types.ts';
import type { LiveGrenade } from '../sim/grenades.ts';
import type { Pickup } from '../sim/pickups.ts';
import type { SimEvent } from '../sim/simulation.ts';
import { loadAssets, type Assets } from './assets.ts';
import type { Cockpit } from './cockpit.ts';
import { buildZombies, Crowd, type HordePose } from './crowd.ts';
import { Effects } from './effects.ts';
import { LyingWeapons } from './lyingWeapons.ts';
import { MapView } from './mapView.ts';
import { lean } from './meshBuilder.ts';
import { Post } from './post.ts';
import { buildFigure, type Figure } from './figure.ts';
import { Person, type HandsPose, type PersonPose } from './person.ts';
import { ViewModel } from './viewModel.ts';

export interface CameraPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** Height of the eyes above the feet; standing upright when left out. */
  eye?: number;
  /** The head tipping sideways, radians. */
  roll?: number;
  /** Set while driving: x, z and yaw are the car's, and the head turns inside it. */
  car?: { index: number; steer: number; speed: number; headYaw: number; shake: number };
  /** What the player's own eyes see in their hands. */
  hands?: HandsPose;
  /** The player seen from outside, and where the camera hangs; x, y and z stay the player's. */
  chase?: { person: PersonPose; at: readonly [number, number, number]; hide: boolean };
  pickups?: readonly Pickup[];
  grenades?: readonly LiveGrenade[];
  horde?: HordePose;
}

async function breath(signal: AbortSignal): Promise<void> {
  await new Promise((done) => { setTimeout(done, 0); });
  signal.throwIfAborted();
}

/** The weapons of one match and everything they leave behind. */
interface Combat { hands: ViewModel; person: Person; crowd: Crowd; effects: Effects; lying: LyingWeapons }

/**
 * Draws the world. Reads poses and never changes game state.
 * Lives as long as the app: a second WebGLRenderer on the same canvas would inherit stale GL state.
 */
export class Renderer {
  private readonly gl: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(VIEW.fov, 1, VIEW.near, VIEW.far);
  private readonly sun = new THREE.DirectionalLight(PALETTE.sun, VIEW.sunIntensity);
  private readonly canvas: HTMLCanvasElement;
  private readonly fog = new THREE.FogExp2(0xffffff, VIEW.fogDensity);
  private assets: Promise<Assets> | null = null;
  private sunDirection = new THREE.Vector3(0, 1, 0);
  private readonly post = new Post();
  private view: MapView | null = null;
  private cockpit: { index: number; model: Cockpit } | null = null;
  private quality: QualityName = DEFAULT_QUALITY;
  private combat: Combat | null = null;
  private figure: Figure | null = null;
  private zombies: Figure[] | null = null;
  private outside = false;
  /** What the current view was built from; null once a match has changed it. */
  private untouched: { map: GameMap; quality: QualityName } | null = null;
  private lastDraw = 0;
  private width = 0;
  private height = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.gl.shadowMap.enabled = true;
    this.gl.toneMapping = THREE.AgXToneMapping;
    this.gl.toneMappingExposure = VIEW.exposure;
    this.scene.fog = this.fog;
    this.scene.environmentIntensity = VIEW.skyLight;
    this.scene.backgroundIntensity = VIEW.skyBrightness;
    this.camera.rotation.order = 'YXZ';
    this.sun.castShadow = true;
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.bias = -0.0003;
    const bounce = new THREE.HemisphereLight(PALETTE.haze, PALETTE.groundBounce, VIEW.groundBounce);
    this.scene.add(this.sun, this.sun.target, bounce);
  }

  setQuality(quality: QualityName): void {
    this.quality = quality;
  }

  /** Builds the view of a map. One that was only looked at is kept as it is. */
  async showMap(map: GameMap, signal: AbortSignal): Promise<void> {
    if (this.untouched?.map === map && this.untouched.quality === this.quality) return;
    // A failed download may be tried again; a finished one is kept for the next match.
    this.assets ??= loadAssets().catch((cause: unknown) => {
      this.assets = null;
      throw cause;
    });
    const assets = await this.assets;
    // One heavy piece at a time, so the page can answer clicks in between.
    await breath(signal);
    this.figure ??= buildFigure(PLAYER_OUTFIT);
    await breath(signal);
    this.zombies ??= buildZombies();
    await breath(signal);

    this.clearMap();
    const quality = QUALITY[this.quality];
    this.scene.background = assets.sky;
    this.scene.environment = assets.sky;
    this.sunDirection = assets.sunDirection;
    this.fog.color.copy(assets.horizon).multiplyScalar(VIEW.skyBrightness * 0.8);
    const r = quality.shadowRange;
    Object.assign(this.sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 320 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.mapSize.setScalar(quality.shadowMapSize);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.post.occlude = quality.occlusion;
    this.view = new MapView(map, assets, quality);
    this.scene.add(this.view.group);
    this.combat = { person: new Person(this.figure, assets), crowd: new Crowd(this.zombies), hands: new ViewModel(assets.weapons), effects: new Effects(), lying: new LyingWeapons(assets.weapons) };
    for (const { group } of Object.values(this.combat)) this.scene.add(group);
    this.width = 0; // apply the pixel ratio on the next draw
    this.untouched = { map, quality: this.quality };
    // Shaders are prepared in the background; without this the first picture would freeze the page.
    await this.gl.compileAsync(this.scene, this.camera);
    signal.throwIfAborted();
  }

  clearMap(): void {
    this.leaveCar();
    for (const part of Object.values(this.combat ?? {})) part.dispose();
    this.combat = null;
    this.untouched = null;
    this.view?.dispose();
    this.view = null;
  }

  draw(pose: CameraPose): void {
    this.fitToWindow();
    if (pose.car) this.sitIn(pose, pose.car);
    else {
      this.leaveCar();
      if (pose.chase) this.camera.position.set(...pose.chase.at);
      else this.camera.position.set(pose.x, pose.y + (pose.eye ?? PLAYER.eyeHeight), pose.z);
      this.camera.rotation.set(pose.pitch, pose.yaw, pose.roll ?? 0);
    }
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, Math.max(0, now - this.lastDraw));
    this.lastDraw = now;
    this.view?.update(pose.x, pose.z, now);
    this.drawCombat(pose, now, dt);
    // The shadow box sits ahead of the player and follows in whole steps, so shadow edges do not shimmer.
    const ahead = QUALITY[this.quality].shadowRange * 0.55;
    const x = Math.round((pose.x - Math.sin(pose.yaw) * ahead) / 6) * 6;
    const z = Math.round((pose.z - Math.cos(pose.yaw) * ahead) / 6) * 6;
    this.sun.target.position.set(x, 0, z);
    this.sun.position.set(x, 0, z).addScaledVector(this.sunDirection, 160);
    this.post.render(this.gl, this.scene, this.camera);
  }

  /** Shows what a shot or an explosion does. */
  play(event: SimEvent): void {
    if (!this.combat || !this.view) return;
    const { effects } = this.combat;
    const hands = this.outside ? this.combat.person : this.combat.hands;
    if (event.type === 'explosion') return effects.explosion(event.at, this.view.groundAt(event.at[0], event.at[2]));
    if (event.type === 'runOver') return effects.blood(event.at, [0, 0.3, 0], 2);
    if (event.type !== 'shot') return;
    hands.fire(event.gun);
    const { pellets, scope } = GUNS[event.gun];
    const muzzle = hands.muzzle();
    for (const hit of event.hits) effects.impact(hit, pellets > 1 ? 0.45 : 1);
    for (const { at, dir, id, part } of event.flesh) {
      effects.blood(at, dir, (pellets > 1 ? 0.35 : 1) * (part === 'head' ? 1.6 : 1));
      this.combat.crowd.hit(id);
    }
    for (const end of [...event.flesh.map((f) => f.at), ...event.hits.map((h) => h.point), ...event.misses].slice(0, 3)) effects.tracer(muzzle, end);
    effects.smoke(muzzle, this.camera.getWorldDirection(new THREE.Vector3()));
    const ejector = scope ? null : hands.ejector();
    if (ejector) effects.eject(ejector, new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion), this.view.groundAt(ejector.x, ejector.z));
  }

  private drawCombat(pose: CameraPose, now: number, dt: number): void {
    if (!this.combat) return;
    const { hands, person, crowd, effects, lying } = this.combat;
    const { chase } = pose;
    this.outside = chase !== undefined;
    const held = pose.hands ?? chase?.person.hands;
    const gun = held?.weapon && held.weapon !== 'grenade' ? GUNS[held.weapon] : null;
    // The picture grows by the same factor all the way, so raising the gun looks even.
    const zoom = gun ? gun.zoom ** THREE.MathUtils.smoothstep(held!.aim, gun.scope ? 0.6 : 0, 1) : 1;
    const fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(VIEW.fov / 2)) / zoom));
    if (Math.abs(fov - this.camera.fov) > 1e-3) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
    person.group.visible = !!chase && !chase.hide;
    if (chase) person.update(chase.person, dt);
    if (pose.hands && held) hands.update(this.camera, held, !!pose.car || (!!gun?.scope && held.aim > 0.75), dt);
    else hands.group.visible = false;
    crowd.update(pose.horde, this.camera, dt);
    lying.update(pose.pickups ?? [], pose.grenades ?? [], pose.x, pose.z, now, dt);
    effects.update(dt);
  }

  /** Tells that a match begins in this view, so the next one needs a new one. */
  use(): void {
    this.untouched = null;
  }

  /** Draws a car parked where the simulation left it. */
  parkCar(index: number, at: { x: number; z: number; yaw: number }): void {
    this.leaveCar();
    this.view?.placeCar(index, { x: at.x, z: at.z, yaw: at.yaw });
  }

  private sitIn({ x, y, z, yaw, pitch, roll = 0 }: CameraPose, car: NonNullable<CameraPose['car']>): void {
    if (!this.view) return;
    if (this.cockpit?.index !== car.index) {
      this.leaveCar();
      this.view.placeCar(car.index, null);
      this.cockpit = { index: car.index, model: this.view.cockpit(car.index) };
      this.scene.add(this.cockpit.model.group);
    }
    const up = this.view.up(x, z);
    this.cockpit!.model.update([x, y, z], yaw, up, car.steer, car.speed, performance.now() / 1000);
    this.cockpit!.model.eye(this.camera.position);
    this.camera.rotation.set(pitch - car.shake, yaw + car.headYaw, roll);
    this.camera.quaternion.premultiply(lean(up)); // the driver leans with the car
  }

  private leaveCar(): void {
    this.cockpit?.model.dispose();
    this.cockpit = null;
  }

  dispose(): void {
    this.clearMap();
    this.figure?.dispose();
    for (const figure of this.zombies ?? []) figure.dispose();
    this.sun.dispose();
    this.post.dispose();
    this.gl.dispose();
  }

  private fitToWindow(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY[this.quality].pixelRatio));
    this.gl.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }
}
