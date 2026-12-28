import * as THREE from 'three';
import type { WeaponId } from '../config/weapons.ts';
import type { LiveGrenade } from '../sim/grenades.ts';
import type { Pickup } from '../sim/pickups.ts';
import { canvasTexture } from './canvasTextures.ts';
import type { WeaponMeshes } from './weaponModels.ts';

/** Farther away a weapon on the ground is a pixel or two. */
const SEEN_FROM = 85;

/** Weapons on the ground and grenades in the air. */
export class LyingWeapons {
  readonly group = new THREE.Group();
  private readonly weapons: Record<WeaponId, WeaponMeshes>;
  private readonly shown = new Map<number, THREE.Group>();
  private readonly thrown = new Map<number, THREE.Group>();
  private readonly glint: THREE.SpriteMaterial;

  constructor(weapons: Record<WeaponId, WeaponMeshes>) {
    this.weapons = weapons;
    this.glint = new THREE.SpriteMaterial({
      color: new THREE.Color(1.8, 1.6, 1.2),
      map: canvasTexture(64, (c) => {
        const glow = c.createRadialGradient(32, 32, 0, 32, 32, 32);
        glow.addColorStop(0, 'rgb(255 244 214 / 90%)');
        glow.addColorStop(0.25, 'rgb(255 226 160 / 32%)');
        glow.addColorStop(1, 'rgb(255 214 130 / 0%)');
        c.fillStyle = glow;
        c.fillRect(0, 0, 64, 64);
      }),
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    });
  }

  update(pickups: readonly Pickup[], grenades: readonly LiveGrenade[], x: number, z: number, seconds: number, dt: number): void {
    const gone = new Set(this.shown.keys());
    for (const p of pickups) {
      if (p.away > 0 || Math.hypot(p.x - x, p.z - z) > SEEN_FROM) continue;
      gone.delete(p.id);
      if (!this.shown.has(p.id)) this.shown.set(p.id, this.lay(p));
    }
    for (const id of gone) this.take(this.shown, id);
    // A slow, faint glint helps to find them without turning them into toys.
    this.glint.opacity = 0.62 + 0.3 * Math.sin(seconds * 2.4);

    const over = new Set(this.thrown.keys());
    for (const g of grenades) {
      over.delete(g.id);
      let model = this.thrown.get(g.id);
      if (!model) {
        this.thrown.set(g.id, model = this.build('grenade'));
        this.group.add(model);
      }
      model.position.set(...g.at);
      if (!g.resting) model.rotation.set(model.rotation.x - Math.hypot(...g.velocity) * dt * 1.1, model.rotation.y + dt * 2, 0);
    }
    for (const id of over) this.take(this.thrown, id);
  }

  /** At night the glint would glare: 1 is full brightness. */
  set light(light: number) {
    this.glint.color.multiplyScalar(light);
  }

  dispose(): void {
    this.glint.map?.dispose();
    this.glint.dispose();
    this.group.removeFromParent(); // shapes and materials belong to the loaded models
  }

  private lay(p: Pickup): THREE.Group {
    const group = new THREE.Group();
    const model = this.build(p.weapon);
    model.rotation.z = Math.PI / 2; // on its side
    const box = new THREE.Box3().setFromObject(model);
    model.position.y = -box.min.y + 0.004;
    model.position.z = -(box.min.z + box.max.z) / 2;
    const glint = new THREE.Sprite(this.glint);
    glint.position.y = 0.2;
    glint.scale.setScalar(0.75);
    group.add(model, glint);
    group.position.set(p.x, p.y, p.z);
    group.rotation.y = p.yaw;
    this.group.add(group);
    return group;
  }

  private build(weapon: WeaponId): THREE.Group {
    const group = new THREE.Group();
    for (const { geometry, material } of this.weapons[weapon]) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }

  private take(from: Map<number, THREE.Group>, id: number): void {
    from.get(id)?.removeFromParent();
    from.delete(id);
  }
}
