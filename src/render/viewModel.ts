import * as THREE from 'three';
import { HANDS } from '../config/gameConfig.ts';
import { WEAPON_MODELS } from '../config/weaponModels.ts';
import { GUNS, WEAPON_IDS, type GunId, type WeaponId } from '../config/weapons.ts';
import type { HandState } from '../sim/arsenal.ts';
import { canvasTexture } from './canvasTextures.ts';
import { buildHands, type Hands } from './hands.ts';
import type { WeaponMeshes, WeaponPart } from './weaponModels.ts';

/** What the hands are doing, as the simulation sees it. */
export interface HandsPose {
  weapon: WeaponId | null;
  state: HandState;
  /** How far equipping, reloading or throwing has come, 0 to 1. */
  progress: number;
  /** 0 at the hip, 1 at the eye. */
  aim: number;
  /** Metres per second over the ground. */
  speed: number;
  running: boolean;
}
interface Held { root: THREE.Group; parts: Record<WeaponPart, THREE.Group> }

const { smoothstep: smooth, lerp } = THREE.MathUtils;
/** Fades a value towards a target at the same pace at any frame rate. */
const ease = (from: number, to: number, speed: number, dt: number) => to + (from - to) * Math.exp(-speed * dt);

/** The weapon and hands in front of the eye. Follows the simulation and never influences it. */
export class ViewModel {
  /** Takes the place of the camera; everything inside is measured from the eye. */
  readonly group = new THREE.Group();
  private readonly holder = new THREE.Group();
  private readonly held: Record<WeaponId, Held>;
  private readonly hands: Hands;
  private readonly flash = new THREE.Group();
  private flashLeft = 0;
  private kick = 0;
  private sinceShot = 10;
  private steps = 0;
  private pace = 0;
  private tilt = 0;
  private lowered = 0;
  private readonly sway = new THREE.Vector2();
  private readonly look = new THREE.Vector2();
  private shown: WeaponId | null = null;

  constructor(weapons: Record<WeaponId, WeaponMeshes>) {
    const near = new Map<THREE.Material, THREE.Material>();
    const closeMaterial = (m: THREE.Material) => {
      if (!near.has(m)) near.set(m, closeUp(m.clone()));
      return near.get(m)!;
    };
    this.held = Object.fromEntries(WEAPON_IDS.map((id) => {
      const root = new THREE.Group();
      const parts = { body: new THREE.Group(), magazine: new THREE.Group(), slide: new THREE.Group() };
      root.add(parts.body, parts.magazine, parts.slide);
      for (const { part, geometry, material } of weapons[id]) parts[part].add(new THREE.Mesh(geometry, closeMaterial(material)));
      root.visible = false;
      this.holder.add(root);
      return [id, { root, parts }];
    })) as Record<WeaponId, Held>;
    this.hands = buildHands();
    this.buildFlash();
    this.holder.add(this.hands.grip, this.hands.cradle, this.flash);
    for (const hand of [this.hands.grip, this.hands.cradle]) {
      hand.traverse((o) => { if (o instanceof THREE.Mesh) o.material = closeMaterial(o.material as THREE.Material); });
    }
    this.group.add(this.holder);
    this.group.matrixAutoUpdate = false;
    this.group.traverse((o) => {
      o.frustumCulled = false;
      if (!(o instanceof THREE.Mesh)) return;
      o.receiveShadow = !this.flash.children.includes(o);
      o.renderOrder = this.flash.children.includes(o) ? 20 : -10;
    });
  }

  /** Recoil and muzzle flash. */
  fire(gun: GunId): void {
    this.kick += GUNS[gun].recoil.up * HANDS.kick;
    this.sinceShot = 0;
    this.flashLeft = HANDS.flashSeconds;
    this.flash.rotation.z = Math.random() * Math.PI * 2;
    this.flash.scale.setScalar(0.8 + Math.random() * 0.5);
  }

  /** `hide` leaves the hands out, as when looking through a telescopic sight or driving. */
  update(camera: THREE.PerspectiveCamera, pose: HandsPose, hide: boolean, dt: number): void {
    const { weapon } = pose;
    this.group.visible = weapon !== null && !hide;
    this.sinceShot += dt;
    if (weapon !== this.shown) {
      if (this.shown) this.held[this.shown].root.visible = false;
      if (weapon) this.held[weapon].root.visible = true;
      this.shown = weapon;
      this.tilt = 0;
    }
    if (!weapon) return;
    const model = WEAPON_MODELS[weapon];
    const gun = weapon === 'grenade' ? null : GUNS[weapon];

    // Drawn as with a narrower lens, whatever the view of the world.
    const scale = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(HANDS.fov / 2));
    this.group.matrix.copy(camera.matrixWorld).scale(new THREE.Vector3(scale, scale, 1));
    this.group.matrixWorldNeedsUpdate = true;

    const calm = 1 - pose.aim * 0.85;
    this.pace = ease(this.pace, Math.min(1.6, pose.speed / 5), 10, dt);
    this.steps += pose.speed * dt * HANDS.stride;
    this.lowered = ease(this.lowered, pose.running && pose.state !== 'reloading' ? 1 : 0, 9, dt);
    this.kick = ease(this.kick, 0, HANDS.settle, dt);
    this.swing(camera, dt);

    const { state, progress: p } = pose;
    const swap = state === 'equipping' ? (1 - p) ** 2 : 0;
    this.tilt = ease(this.tilt, state === 'reloading' && (gun?.oneByOne || p < 0.86) ? 1 : 0, 11, dt);
    const wind = state === 'throwing' ? smooth(p, 0, 0.55) - smooth(p, 0.6, 1) * 2.1 : 0;
    const aim = smooth(pose.aim, 0, 1);
    const [hx, hy, hz] = model.hip;
    const bobX = Math.sin(this.steps * Math.PI) * HANDS.bob * this.pace * calm;
    const bobY = -Math.abs(Math.cos(this.steps * Math.PI)) * HANDS.bob * this.pace * calm;
    const breath = Math.sin(performance.now() / 1100) * 0.0014 * calm;
    this.holder.position.set(
      lerp(hx, 0, aim) + bobX + this.sway.x * calm - this.lowered * 0.03,
      lerp(hy, -model.sight, aim) + bobY + breath + this.sway.y * calm - swap * 0.3 - this.lowered * 0.05 - this.tilt * 0.015 + Math.max(0, wind) * 0.12,
      lerp(hz, -model.aimDistance, aim) + this.kick * (1 - aim * 0.35) + Math.max(0, wind) * 0.1 + Math.min(0, wind) * 0.3 + this.tilt * 0.03,
    );
    this.holder.rotation.set(
      this.kick * 1.1 * (1 - aim * 0.7) - swap * 0.9 - this.lowered * 0.32 + this.tilt * 0.24 + wind * 0.7 + this.sway.y * 1.5 * calm,
      this.lowered * 0.5 - this.sway.x * 1.6 * calm + 0.02 * (1 - aim),
      -this.tilt * 0.3 + this.lowered * 0.12 - bobX * 1.2,
      'YXZ',
    );

    const { parts } = this.held[weapon];
    const loading = state === 'reloading' ? p : 0;
    const out = gun?.oneByOne ? 0 : loading < 0.5 ? smooth(loading, 0.14, 0.34) : 1 - smooth(loading, 0.52, 0.72);
    parts.magazine.position.set(0, -0.3 * out, 0.06 * out);
    parts.magazine.visible = out < 0.97;

    // A bolt is worked by hand after the shot; anything else jumps back by itself.
    const byHand = gun?.scope === true;
    const cycle = byHand ? smooth(this.sinceShot, 0.35, 0.6) - smooth(this.sinceShot, 0.7, 0.95) : Math.max(0, 1 - this.sinceShot / 0.07);
    const release = byHand || !gun || gun.oneByOne ? 0 : smooth(loading, 0.78, 0.86) - smooth(loading, 0.88, 0.92);
    parts.slide.position.z = (model.slide?.travel ?? 0) * Math.max(cycle, release);

    const { grip, cradle } = this.hands;
    grip.visible = true;
    grip.position.set(0, 0, 0);
    if (byHand && model.port) {
      const reach = smooth(this.sinceShot, 0.15, 0.35) - smooth(this.sinceShot, 0.95, 1.15);
      grip.position.set((model.port[0] + 0.02) * reach, model.port[1] * reach, model.port[2] * reach + parts.slide.position.z);
    }
    cradle.visible = model.support !== undefined;
    if (model.support && model.port) {
      const away = gun?.oneByOne ? (state === 'reloading' ? Math.sin(Math.PI * Math.min(1, p)) : 0) : smooth(loading, 0.02, 0.14) * (1 - smooth(loading, 0.76, 0.92));
      const [s, t] = [model.support, model.port];
      cradle.position.set(lerp(s[0], t[0], away), lerp(s[1], t[1], away) - 0.3 * out, lerp(s[2], t[2], away) + 0.06 * out);
    }

    this.flashLeft -= dt;
    this.flash.visible = this.flashLeft > 0;
    this.flash.position.set(...model.muzzle);
    this.group.updateMatrixWorld(true);
  }

  dispose(): void {
    const materials = new Set<THREE.Material>();
    const hands = [this.hands.grip, this.hands.cradle, this.flash];
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) materials.add(o.material as THREE.Material); });
    // Weapon shapes and pictures belong to the loaded models and are used again.
    for (const own of hands) own.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    for (const m of this.flash.children) ((m as THREE.Mesh).material as THREE.MeshBasicMaterial).map?.dispose();
    for (const m of materials) m.dispose();
    this.group.removeFromParent();
  }

  /** Places in the world, for tracers and empty cases. */
  muzzle(): THREE.Vector3 {
    return this.holder.localToWorld(new THREE.Vector3(...(this.shown ? WEAPON_MODELS[this.shown].muzzle : [0, 0, 0] as const)));
  }

  ejector(): THREE.Vector3 | null {
    const at = this.shown && WEAPON_MODELS[this.shown].eject;
    return at ? this.holder.localToWorld(new THREE.Vector3(...at)) : null;
  }

  /** The weapon lags a little behind the turning head. */
  private swing(camera: THREE.Camera, dt: number): void {
    const { y: yaw, x: pitch } = camera.rotation;
    const turn = Math.atan2(Math.sin(yaw - this.look.x), Math.cos(yaw - this.look.x));
    const max = HANDS.maxSway;
    const pull = dt > 0 ? HANDS.sway / dt : 0;
    this.sway.x = ease(this.sway.x, THREE.MathUtils.clamp(turn * pull, -max, max), 9, dt);
    this.sway.y = ease(this.sway.y, THREE.MathUtils.clamp(-(pitch - this.look.y) * pull, -max, max), 9, dt);
    this.look.set(yaw, pitch);
  }

  private buildFlash(): void {
    // Burning gas: many soft tongues laid over each other, without a hard edge anywhere.
    const tongue = (c: CanvasRenderingContext2D, x: number, y: number, angle: number, length: number, width: number, strength: number) => {
      c.save();
      c.translate(x, y);
      c.rotate(angle);
      c.scale(length, width);
      const glow = c.createRadialGradient(0.35, 0, 0, 0.5, 0, 0.5);
      glow.addColorStop(0, `rgb(255 214 150 / ${strength}%)`);
      glow.addColorStop(0.35, `rgb(226 128 50 / ${strength * 0.5}%)`);
      glow.addColorStop(1, 'rgb(90 30 5 / 0%)');
      c.fillStyle = glow;
      c.fillRect(0, -0.5, 1, 1);
      c.restore();
    };
    const star = canvasTexture(128, (c) => {
      c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 9; i++) tongue(c, 64, 64, i * 2.4 + Math.sin(i * 5) * 0.4, 34 + ((i * 41) % 28), 13 + ((i * 17) % 9), 46);
      for (const [r, a] of [[46, 34], [24, 80]] as const) {
        const core = c.createRadialGradient(64, 64, 0, 64, 64, r);
        core.addColorStop(0, `rgb(255 236 196 / ${a}%)`);
        core.addColorStop(1, 'rgb(160 70 20 / 0%)');
        c.fillStyle = core;
        c.fillRect(0, 0, 128, 128);
      }
    });
    const jet = canvasTexture(128, (c) => {
      c.globalCompositeOperation = 'lighter';
      for (const [off, length, width, strength] of [[0, 126, 46, 70], [-5, 96, 30, 60], [6, 104, 26, 55], [0, 60, 34, 90]] as const) tongue(c, 64 + off, 126, -Math.PI / 2, length, width, strength);
    });
    const material = (map: THREE.Texture) => closeUp(new THREE.MeshBasicMaterial({ map, color: new THREE.Color(7, 5.6, 4.4), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    const [front, side] = [material(star), material(jet)];
    this.flash.add(new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), front));
    for (const turn of [0, Math.PI / 3, (Math.PI * 2) / 3]) {
      this.flash.add(new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.2).translate(0, 0.1, 0).rotateX(-Math.PI / 2).rotateZ(turn), side));
    }
    this.flash.visible = false;
  }
}

/**
 * Keeps things in the hand in front of the whole world, so a gun never disappears into a wall, and draws them closer than the camera's
 * near plane allows. They share the thinnest slice of the depth range; post.ts leaves that slice out of its contact shadows.
 */
const [NEAREST, FARTHEST, SLICE] = [0.02, 6, 0.04];
function closeUp<T extends THREE.Material>(material: T): T {
  const b = SLICE / (1 / NEAREST - 1 / FARTHEST);
  const a = -1 + b / NEAREST;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n  gl_Position.z = gl_Position.w * ${a.toFixed(8)} - ${b.toFixed(8)};`);
  };
  return material;
}
