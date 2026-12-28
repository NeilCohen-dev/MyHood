import * as THREE from 'three';
import { CAR_LEVELS, MODELS_FOR, type CarModelName, type CarPart } from '../config/carModels.ts';
import { PALETTE } from '../config/palette.ts';
import { positionHash } from '../map/geometry.ts';
import { groundHeight, groundNormal } from '../map/terrain.ts';
import type { GameMap } from '../map/types.ts';
import type { Assets } from './assets.ts';
import { canvasTexture } from './canvasTextures.ts';
import { detail, type Spot } from './meshBuilder.ts';

/** How far a parked car stays in view, in small-detail distances. */
const REACH = CAR_LEVELS.at(-1)!.until;

const CHARRED = 0x0b0a09;

/** Every parked car, drawn in batches per model and distance. A car that is driven leaves its batch and comes back where it is parked. */
export class Fleet {
  readonly objects: THREE.Object3D[] = [];
  private readonly places: { spots: Spot[]; slot: number; meshes: THREE.InstancedMesh[] }[] = [];
  private readonly colors: THREE.Color[] = [];
  private readonly models: CarModelName[] = [];
  private readonly standing: (x: number, z: number) => Pick<Spot, 'y' | 'up'>;

  constructor(map: GameMap, assets: Assets) {
    this.standing = (x, z) => ({ y: groundHeight(map.hills, x, z), up: groundNormal(map.hills, x, z) });
    const materials = carMaterials();
    const under = contactMaterial();
    const cars = map.cars.map((car, index) => {
      const choice = car.kind === 'covered' ? [] : MODELS_FOR[car.kind];
      return { ...car, index, model: choice[Math.floor(positionHash(car.at[1], car.at[0]) * choice.length)] ?? null };
    });
    for (const [model, list] of Map.groupBy(cars, (c) => c.model)) {
      const spots = list.map(({ at: [x, z], yaw }): Spot => ({ x, z, ...this.standing(x, z), yaw, color: PALETTE.cars[Math.floor(positionHash(x, z) * PALETTE.cars.length)]! }));
      // White changes nothing, but lets a burnt car turn black later.
      const plain = spots.map((s): Spot => ({ ...s, color: 0xffffff }));
      const meshes: THREE.InstancedMesh[] = [];
      // Shapes are copied, so clearing the map does not free the shared model.
      if (model === null) {
        for (const part of assets.coveredCar) meshes.push(detail(part.geometry.clone().applyMatrix4(part.matrixWorld), (part.material as THREE.Material).clone(), plain, REACH, true));
      } else {
        CAR_LEVELS.forEach(({ name, until }, i) => {
          for (const [part, shape] of Object.entries(assets.cars[model][name]) as [CarPart, THREE.BufferGeometry][]) {
            const material = part === 'glass' && i > 0 ? materials.farGlass : materials[part];
            meshes.push(detail(shape.clone(), material, part === 'paint' ? spots : plain, until, part === 'paint' || part === 'glass', CAR_LEVELS[i - 1]?.until));
          }
        });
      }
      const contact = detail(new THREE.PlaneGeometry(2.7, 5.4).rotateX(-Math.PI / 2).translate(0, 0.02, 0), under, plain);
      contact.receiveShadow = false;
      contact.renderOrder = 2;
      meshes.push(contact);
      this.objects.push(...meshes);
      list.forEach(({ index }, slot) => {
        this.places[index] = { spots: plain, slot, meshes };
        this.colors[index] = new THREE.Color(spots[slot]!.color);
        if (model) this.models[index] = model;
      });
    }
  }

  colorOf(index: number): THREE.Color {
    return this.colors[index]!;
  }

  modelOf(index: number): CarModelName {
    return this.models[index]!;
  }

  /** Leaves a burnt shell. */
  char(index: number): void {
    const { slot, meshes } = this.places[index]!;
    for (const mesh of meshes) (mesh.userData.spots as Spot[])[slot]!.color = CHARRED;
  }

  /** Puts a car somewhere else, or takes it out of the picture with null. */
  place(index: number, pose: { x: number; z: number; yaw: number } | null): void {
    const { slot, meshes, spots } = this.places[index]!;
    const change: Partial<Spot> = pose ? { ...pose, ...this.standing(pose.x, pose.z), scale: [1, 1, 1] } : { scale: [0, 0, 0] };
    Object.assign(spots[slot]!, change);
    for (const mesh of meshes) {
      // Every part redraws itself from its list as the player moves.
      Object.assign((mesh.userData.spots as Spot[])[slot]!, change);
    }
  }
}

/** One material per part; trim, shine and inside carry their own colours. */
export const carMaterials = (color: THREE.ColorRepresentation = 0xffffff) => ({
  paint: new THREE.MeshPhysicalMaterial({ color, roughness: 0.42, metalness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.08, side: THREE.DoubleSide }),
  trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }),
  shine: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.55, side: THREE.DoubleSide }),
  inside: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x0c1113, roughness: 0.04, transparent: true, opacity: 0.62, envMapIntensity: 1.2, depthWrite: false }),
  farGlass: new THREE.MeshPhysicalMaterial({ color: 0x12181b, roughness: 0.05, metalness: 0.1, envMapIntensity: 1.2, side: THREE.DoubleSide }),
});

/** Soft dark patch where a car keeps the daylight off the ground. */
function contactMaterial(): THREE.Material {
  const map = canvasTexture(128, (c) => {
    c.clearRect(0, 0, 128, 128);
    c.filter = 'blur(9px)';
    c.fillStyle = 'rgba(0,0,0,0.8)';
    c.fillRect(26, 18, 76, 92);
  });
  return new THREE.MeshBasicMaterial({ map, color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
}
