import * as THREE from 'three';
import { NIGHT } from '../config/times.ts';
import { groundHeight } from '../map/terrain.ts';
import type { GameMap } from '../map/types.ts';
import { lampSpots } from './furniture.ts';
import { canvasTexture } from './canvasTextures.ts';
import type { CameraPose } from './renderer.ts';

interface Source { at: THREE.Vector3; ground: number; color: THREE.Color; intensity: number }
interface Bulb { light: THREE.PointLight; source: Source | null; power: number }

/** Lamps, torch, headlights and the light of shots. A fixed number of real lights moves to where the player is; the rest is painted glow. */
export class NightLights {
  readonly group = new THREE.Group();
  private readonly sources: Source[];
  private readonly bulbs: Bulb[];
  private readonly beam: THREE.SpotLight;
  private readonly flash = new THREE.PointLight(NIGHT.flash.color, 0, NIGHT.flash.reach, 2);
  private readonly pools: THREE.InstancedMesh;
  private readonly halos: THREE.Points;
  private flashLeft = 0;
  private checked = { x: Infinity, z: Infinity };

  constructor(map: GameMap, count: number) {
    const { lamp, shop, torch } = NIGHT;
    const warm = new THREE.Color(lamp.color);
    this.sources = [
      ...lampSpots(map).map((post) => {
        const [x, z] = [post.x + Math.sin(post.yaw ?? 0) * lamp.arm, post.z + Math.cos(post.yaw ?? 0) * lamp.arm];
        const base = groundHeight(map.hills, post.x, post.z);
        return { at: new THREE.Vector3(x, base + lamp.height, z), ground: groundHeight(map.hills, x, z), color: warm, intensity: lamp.intensity as number };
      }),
      ...map.shopfronts.map(({ at: [x, z], yaw }) => {
        const [sx, sz] = [x + Math.sin(yaw) * shop.ahead, z + Math.cos(yaw) * shop.ahead];
        return { at: new THREE.Vector3(sx, groundHeight(map.hills, sx, sz) + shop.height, sz), ground: groundHeight(map.hills, sx, sz), color: new THREE.Color(shop.color), intensity: shop.intensity };
      }),
    ];
    this.bulbs = Array.from({ length: count }, () => ({ light: new THREE.PointLight(lamp.color, 0, lamp.reach, 2), source: null, power: 0 }));
    this.beam = new THREE.SpotLight(torch.color, 0, torch.reach, torch.angle, torch.soft, 1.6);

    const glow = canvasTexture(128, (c) => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      for (const [at, a] of [[0, 1], [0.2, 0.62], [0.5, 0.2], [0.8, 0.04], [1, 0]] as const) g.addColorStop(at, `rgb(255 255 255 / ${a * 100}%)`);
      c.fillStyle = g;
      c.fillRect(0, 0, 128, 128);
    });
    const add = { map: glow, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false };
    this.pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(26, 26).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ ...add, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }), Math.max(1, this.sources.length));
    this.pools.count = this.sources.length;
    this.pools.frustumCulled = false;
    this.pools.renderOrder = 3;
    this.sources.forEach((s, i) => {
      const size = s.intensity / lamp.intensity;
      this.pools.setMatrixAt(i, new THREE.Matrix4().makeScale(size ** 0.5, 1, size ** 0.5).setPosition(s.at.x, s.ground + 0.04, s.at.z));
      this.pools.setColorAt(i, new THREE.Color(0, 0, 0));
    });
    const lamps = this.sources.slice(0, map.lamps.length);
    const heads = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lamps.flatMap((s) => [s.at.x, s.at.y + 0.25, s.at.z]), 3));
    this.halos = new THREE.Points(heads, new THREE.PointsMaterial({ ...add, color: warm.clone().multiplyScalar(1.1), size: 2.6 }));
    this.halos.frustumCulled = false;
    this.halos.renderOrder = 9;
    this.group.add(...this.bulbs.map((b) => b.light), this.beam, this.beam.target, this.flash, this.pools, this.halos);
  }

  /** A shot or an explosion lights up the street for a moment. */
  fire(at: THREE.Vector3, power = 1): void {
    this.flash.position.copy(at);
    this.flash.intensity = NIGHT.flash.intensity * power;
    this.flashLeft = NIGHT.flash.seconds * Math.max(1, Math.sqrt(power));
  }

  update(pose: CameraPose, torch: boolean, dt: number): void {
    if ((this.flashLeft -= dt) <= 0) this.flash.intensity = 0;
    this.lead(pose);
    for (const bulb of this.bulbs) {
      // Dims before it jumps to another post, so nothing pops.
      const wanted = bulb.source ? 1 : 0;
      bulb.power += (wanted - bulb.power) * Math.min(1, dt * 7);
      if (bulb.source) bulb.light.intensity = bulb.source.intensity * bulb.power;
      else bulb.light.intensity *= 1 - Math.min(1, dt * 7);
    }
    const { beam } = this;
    const look = NIGHT[pose.car ? 'headlights' : 'torch'];
    beam.color.set(look.color);
    Object.assign(beam, { intensity: pose.car || torch ? look.intensity : 0, distance: look.reach, angle: look.angle, penumbra: look.soft, decay: look.decay });
    const { yaw, pitch } = pose.car ? { yaw: pose.yaw, pitch: -0.07 } : pose;
    const ahead = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    beam.position.set(pose.x, pose.y + look.height, pose.z).addScaledVector(ahead, look.ahead);
    beam.target.position.copy(beam.position).addScaledVector(ahead, 10);
  }

  /** Hands the real lights to the closest posts, a little ahead of the player. */
  private lead(pose: CameraPose): void {
    const [x, z] = [pose.x - Math.sin(pose.yaw) * 7, pose.z - Math.cos(pose.yaw) * 7];
    if (Math.hypot(x - this.checked.x, z - this.checked.z) < 2) return;
    this.checked = { x, z };
    const far = (s: Source) => Math.hypot(s.at.x - x, s.at.z - z);
    const nearest = [...this.sources].sort((a, b) => far(a) - far(b)).slice(0, this.bulbs.length);
    for (const bulb of this.bulbs) if (bulb.source && !nearest.includes(bulb.source)) bulb.source = null;
    for (const source of nearest) {
      if (this.bulbs.some((b) => b.source === source)) continue;
      const free = this.bulbs.find((b) => b.source === null)!;
      Object.assign(free, { source, power: 0 });
      free.light.position.copy(source.at);
      free.light.color.copy(source.color);
    }
    const dim = new THREE.Color();
    this.sources.forEach((s, i) => this.pools.setColorAt(i, dim.copy(s.color).multiplyScalar(nearest.includes(s) ? 0 : 0.1)));
    this.pools.instanceColor!.needsUpdate = true;
  }

  dispose(): void {
    const { map } = this.pools.material as THREE.MeshBasicMaterial;
    map?.dispose();
    for (const o of [this.pools, this.halos]) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
    this.pools.dispose();
    this.group.removeFromParent();
  }
}
