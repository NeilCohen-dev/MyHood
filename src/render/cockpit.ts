import * as THREE from 'three';
import { CABIN_EYE, CABIN_FINISHES, CABIN_FIT, CABIN_SOURCE, CABIN_SURFACES, type CabinFinish } from '../config/cabin.ts';
import type { CarModelName } from '../config/carModels.ts';
import { CAR_VIEW } from '../config/gameConfig.ts';
import type { Assets } from './assets.ts';
import { buildBadge } from './badges.ts';
import { carMaterials } from './cars.ts';
import { cabinStations, sample, SHAPES, type CarShape } from './carShape.ts';
import { Dials, homeScreen, pictureOn, planeOf } from './dials.ts';
import { lean, type Vec3 } from './meshBuilder.ts';

const { PI } = Math;

/** The driven car as its driver sees it: the bonnet and mirrors of the real car around a real cabin. Local -z is the nose. */
export class Cockpit {
  readonly group = new THREE.Group();
  private readonly wheel = new THREE.Group();
  private readonly dials: Dials;
  private readonly seat = new THREE.Vector3(...CABIN_EYE);
  private last: number | null = null;

  constructor(name: CarModelName, { cars, cabin, sky }: Assets, color: THREE.Color) {
    const s = SHAPES[name];
    const model = cars[name];
    const screenZ = (s.roof[0]![0] - 0.5) * s.length + 0.04;
    const sill = sample(s.belt, s.roof[0]![0]);

    const outside = carMaterials(color);
    for (const part of ['paint', 'trim', 'shine'] as const) this.add(outsideView(model.near[part]!, screenZ + 0.02, s.width / 2 + 0.01, sill + 0.35), outside[part]);
    // Some models keep the housing of the mirrors with the inside.
    if (model.near.inside) this.add(outsideView(model.near.inside, -Infinity, s.width / 2 + 0.01, 0), outside.inside);
    // The whole car still throws its shadow, without hiding the inside; kept off the linings, which would flicker.
    const hidden = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    this.add(model.mid.paint!.clone().translate(0, 0.05, 0), hidden).castShadow = true;
    const glass = new THREE.MeshPhysicalMaterial({ color: 0xcfdcd8, roughness: 0.03, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false });
    this.add(windscreen(s, screenZ, sill), glass);

    const { scale, offset } = CABIN_FIT[name];
    const fit = new THREE.Matrix4().makeScale(...scale).setPosition(...offset);
    this.seat.applyMatrix4(fit);
    const shape = (part: string) => cabin.get(part)!.clone().applyMatrix4(fit);

    // The steering wheel turns about the emblem in its middle, square to it.
    const emblem = shape('badge');
    const hub = planeOf(points(emblem), facing(emblem));
    const column = new THREE.Group();
    column.position.copy(hub.centre);
    column.quaternion.copy(hub.facing);
    column.add(this.wheel);
    const onWheel = new THREE.Matrix4().compose(hub.centre, hub.facing, new THREE.Vector3(1, 1, 1)).invert();
    this.group.add(column);

    for (const part of cabin.keys()) {
      const [where, finish] = part.split('-') as [string, CabinFinish | undefined];
      if (!finish) continue;
      const mesh = new THREE.Mesh(where === 'wheel' ? shape(part).applyMatrix4(onWheel) : shape(part), finished(finish, sky));
      mesh.receiveShadow = true;
      (where === 'wheel' ? this.wheel : this.group).add(mesh);
    }
    if (name === CABIN_SOURCE) {
      this.wheel.add(new THREE.Mesh(emblem.applyMatrix4(onWheel), chrome(sky)));
    } else {
      emblem.dispose();
      this.wheel.add(buildBadge(name, chrome(sky)));
    }

    const faces = shape('dials');
    const towards = facing(faces);
    const corners = points(faces);
    const middle = corners.reduce((sum, p) => sum + p.x, 0) / corners.length;
    this.dials = new Dials(planeOf(corners.filter((p) => p.x < middle), towards), planeOf(corners.filter((p) => p.x > middle), towards));
    const screen = shape('screen');
    this.group.add(this.dials.group, pictureOn(planeOf(points(screen), facing(screen)), homeScreen(), 0.7));
    faces.dispose();
    screen.dispose();
  }

  update([x, y, z]: Vec3, yaw: number, up: Vec3, steer: number, speed: number, seconds: number): void {
    this.group.position.set(x, y, z);
    this.group.rotation.set(0, yaw, 0);
    this.group.quaternion.premultiply(lean(up));
    this.wheel.rotation.z = -steer * CAR_VIEW.steeringRatio;
    this.dials.update(speed, this.last === null ? 0 : Math.max(0, seconds - this.last));
    this.last = seconds;
    this.group.updateMatrixWorld(true);
  }

  /** The driver's eyes in the world. */
  eye(target: THREE.Vector3): void {
    this.group.localToWorld(target.copy(this.seat));
  }

  dispose(): void {
    const materials = new Set<THREE.Material>();
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      materials.add(o.material as THREE.Material);
    });
    // Pictures drawn for this car go with it; the sky is shared and stays.
    for (const m of materials) {
      (m as THREE.MeshStandardMaterial).map?.dispose();
      m.dispose();
    }
    this.group.removeFromParent();
  }

  /** The linings mirror the day sky; at night only a trace of it is left. */
  dim(share: number): void {
    const linings = new Set<THREE.MeshStandardMaterial>();
    this.group.traverse((o) => { if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial && o.material.envMap) linings.add(o.material); });
    for (const material of linings) material.envMapIntensity *= share;
  }

  private add(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    this.group.add(mesh);
    return mesh;
  }
}

const points = (g: THREE.BufferGeometry): THREE.Vector3[] => {
  const p = g.getAttribute('position');
  return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i));
};

/** The way a piece looks on the whole, towards the driver. */
function facing(g: THREE.BufferGeometry): THREE.Vector3 {
  const [index, p] = [g.index!, g.getAttribute('position')];
  const sum = new THREE.Vector3();
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < index.count; i += 3) {
    [a, b, c].forEach((v, k) => v.fromBufferAttribute(p, index.getX(i + k)));
    // Its length is the size of the face, so large faces count for more than rims.
    const face = b.sub(a).cross(c.sub(a));
    if (face.z > 0.3 * face.length()) sum.add(face);
  }
  return sum.normalize();
}

const chrome = (sky: THREE.Texture) => new THREE.MeshStandardMaterial({ color: 0xe6e8ea, roughness: 0.2, metalness: 0.7, envMap: sky, envMapIntensity: 1.2, side: THREE.DoubleSide });

/** Less of the sky reaches the inside of a car, so its surfaces take only part of it. */
function finished(finish: CabinFinish, sky: THREE.Texture): THREE.Material {
  const { surface, color } = CABIN_FINISHES[finish];
  const { env, ...look } = CABIN_SURFACES[surface];
  const material = new THREE.MeshStandardMaterial({ color, ...look, envMap: sky, envMapIntensity: env, side: THREE.DoubleSide });
  if (surface !== 'cloth' && surface !== 'matte') return material;
  // Woven cloth, or the fine grain pressed into soft plastic.
  const [fine, strength] = surface === 'cloth' ? [900, 0.3] : [420, 0.16];
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vAt;
        float grain(vec3 p) { return fract(sin(dot(floor(p), vec3(41.3, 289.1, 97.7))) * 43758.5); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Fades out before the grain gets smaller than a pixel.
        float grainFade = 1.0 - smoothstep(0.3, 1.0, length(fwidth(vAt)) * ${fine.toFixed(1)});
        diffuseColor.rgb *= 1.0 + ${strength.toFixed(2)} * grainFade * (grain(vAt * ${fine.toFixed(1)}) - 0.5);`);
  };
  material.customProgramCacheKey = () => `cabin-${surface}`;
  return material;
}

/** What the driver sees of the outside: everything ahead of `front`, and whatever sticks out beside the doors. */
function outsideView(shell: THREE.BufferGeometry, front: number, side: number, top: number): THREE.BufferGeometry {
  const g = shell.clone();
  const index = g.index!;
  const p = g.getAttribute('position');
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const face = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (face.every((v) => p.getY(v) < top && p.getZ(v) < front) || face.some((v) => Math.abs(p.getX(v)) > side)) kept.push(...face);
  }
  g.setIndex(kept);
  return g;
}

/** Curved a little, like the real pane, so reflections of the sky slide over it. */
function windscreen(s: CarShape, screenZ: number, sill: number): THREE.BufferGeometry {
  const edge = cabinStations(s, 0.03).find(({ t }) => t >= s.roof[1]![0] - 0.01)!;
  const g = new THREE.PlaneGeometry(1, 1, 12, 6);
  const p = g.getAttribute('position');
  const foot = (s.width / 2) * 0.84;
  for (let i = 0; i < p.count; i++) {
    const [u, v] = [p.getX(i) * 2, p.getY(i) + 0.5];
    p.setXYZ(i, u * (foot + (edge.head - foot) * v), sill + (edge.top - 0.05 - sill) * v, screenZ + (edge.z - screenZ) * v - 0.07 * (1 - u * u) - 0.03 * Math.sin(PI * v));
  }
  g.computeVertexNormals();
  return g;
}
