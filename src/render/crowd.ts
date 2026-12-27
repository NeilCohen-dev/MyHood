import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ZOMBIE } from '../config/modes.ts';
import { ZOMBIE_OUTFITS } from '../config/people.ts';
import type { Zombie } from '../sim/horde.ts';
import { buildFigure, type Figure } from './figure.ts';
import { Person } from './person.ts';

/** Zombies as the simulation has them, and how many seconds the picture is behind its last tick. */
export interface HordePose { zombies: readonly Zombie[]; behind: number }

/** The looks zombies come in. Everything on one is a single mesh, so each costs one draw call. */
export function buildZombies(): Figure[] {
  return ZOMBIE_OUTFITS.map((outfit) => {
    const parts = buildFigure(outfit);
    const geometry = mergeGeometries(parts.meshes.map((m) => m.geometry));
    parts.dispose();
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, envMapIntensity: 0.8 });
    return {
      meshes: [{ geometry, material }],
      dispose() {
        geometry.dispose();
        material.dispose();
      },
    };
  });
}

interface Body { person: Person; look: number; used: boolean }

/** Draws the horde with a stock of bodies that are used again and again. */
export class Crowd {
  readonly group = new THREE.Group();
  private readonly figures: readonly Figure[];
  private readonly active = new Map<number, Body>();
  private readonly free: Body[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), 3);

  constructor(figures: readonly Figure[]) {
    this.figures = figures;
  }

  /** The camera's matrices must be up to date. */
  update(pose: HordePose | undefined, camera: THREE.PerspectiveCamera, dt: number): void {
    this.frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const body of this.active.values()) body.used = false;
    for (const z of pose?.zombies ?? []) {
      const body = this.active.get(z.id) ?? this.take(z.id);
      body.used = true;
      const [x, at] = [z.x - z.vx * pose!.behind, z.z - z.vz * pose!.behind];
      // The dead sink away at the very end instead of vanishing.
      const sunk = Math.max(0, z.deadFor - ZOMBIE.lies + 1.5) * 0.35;
      this.sphere.center.set(x, z.y + 1, at);
      const { person } = body;
      person.group.visible = this.frustum.intersectsSphere(this.sphere);
      if (!person.group.visible) continue;
      person.update({
        x, y: z.y - sunk, z: at, yaw: z.yaw, pitch: 0, vx: z.vx, vz: z.vz, crouch: 0, grounded: true, deadFor: z.deadFor,
        prowl: { strike: z.strike === null ? 0 : z.strike / ZOMBIE.blow, seed: z.id * 2.4 },
      }, dt);
    }
    for (const [id, body] of this.active) {
      if (body.used) continue;
      body.person.group.visible = false;
      this.active.delete(id);
      this.free.push(body);
    }
  }

  hit(id: number): void {
    this.active.get(id)?.person.hit();
  }

  private take(id: number): Body {
    const look = id % this.figures.length;
    const at = this.free.findIndex((b) => b.look === look);
    const body = at >= 0 ? this.free.splice(at, 1)[0]! : { person: new Person(this.figures[look]!), look, used: true };
    if (at < 0) this.group.add(body.person.group);
    body.person.reset();
    this.active.set(id, body);
    return body;
  }

  /** The figures are shared between matches and stay. */
  dispose(): void {
    for (const { person } of [...this.active.values(), ...this.free]) person.dispose();
    this.group.removeFromParent();
  }
}
