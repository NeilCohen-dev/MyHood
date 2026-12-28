import * as THREE from 'three';
import { groundHeight, groundNormal } from '../map/terrain.ts';
import type { GameMap, Hill } from '../map/types.ts';
import type { Assets } from './assets.ts';
import { Fleet } from './cars.ts';
import { Cockpit } from './cockpit.ts';
import { buildFixtures, buildSurfaces } from './fixtures.ts';
import { Foliage } from './foliage.ts';
import { buildFurniture } from './furniture.ts';
import { buildGround } from './ground.ts';
import { liftOntoHills } from './hills.ts';
import { buildHouses } from './houses.ts';
import { buildPalms } from './palms.ts';
import { buildShops } from './shops.ts';
import { buildTerraces } from './terrace.ts';
import { showTiles, splitIntoTiles, type Tile } from './tiles.ts';

const REFRESH_DISTANCE = 5;

/** Everything drawn for one map, and the job of freeing it. */
export class MapView {
  readonly group = new THREE.Group();
  readonly fleet: Fleet;
  private readonly foliage: Foliage;
  private readonly details: THREE.Object3D[];
  private readonly detailDistance: number;
  private readonly tiles: Tile[];
  private last: { x: number; z: number } | null = null;
  private readonly assets: Assets;
  private readonly hills: readonly Hill[];
  private readonly shared: ReadonlySet<THREE.Texture>;

  constructor(map: GameMap, assets: Assets, options: { anisotropy: number; treeDetailDistance: number; smallDetailDistance: number; night: boolean }) {
    this.assets = assets;
    this.hills = map.hills;
    this.shared = new Set(Object.values(assets.textures).flatMap((t) => [t.color, t.normal, t.arm]));
    for (const texture of this.shared) {
      if (texture.anisotropy === options.anisotropy) continue;
      texture.anisotropy = options.anisotropy;
      texture.needsUpdate = true;
    }
    this.fleet = new Fleet(map, assets);
    this.foliage = new Foliage(map, assets, options.treeDetailDistance, options.night);
    const ground = buildGround(map, assets, options.anisotropy);
    const standing = [
      ...buildHouses(map, assets),
      ...buildFurniture(map, assets), ...buildFixtures(map), ...buildSurfaces(map), ...buildShops(map), ...buildTerraces(map), ...buildPalms(map, assets),
    ];
    liftOntoHills(standing, map.hills);
    const fixed = splitIntoTiles([...ground, ...standing]);
    this.tiles = fixed.tiles;
    this.group.add(...fixed.objects, ...this.fleet.objects, ...this.foliage.objects);
    // Lamps, windows and signs know how they light up.
    if (options.night) {
      const materials = new Set<THREE.Material>();
      this.group.traverse((o) => { if (o instanceof THREE.Mesh) for (const m of [o.material].flat()) materials.add(m); });
      for (const { userData } of materials) userData.night?.();
    }
    this.detailDistance = options.smallDetailDistance;
    this.details = this.group.children.filter((o) => o.userData.showNear);
  }

  update(x: number, z: number, seconds: number): void {
    this.foliage.update(x, z, seconds);
    if (this.last && Math.hypot(x - this.last.x, z - this.last.z) < REFRESH_DISTANCE) return;
    this.last = { x, z };
    showTiles(this.tiles, x, z);
    for (const { userData } of this.details) userData.showNear(x, z, this.detailDistance);
  }

  groundAt(x: number, z: number): number {
    return groundHeight(this.hills, x, z);
  }

  /** Which way is up where a car drives. */
  up(x: number, z: number): [number, number, number] {
    return groundNormal(this.hills, x, z);
  }

  /** One car seen from its driver's seat. */
  cockpit(index: number): Cockpit {
    const model = this.fleet.modelOf(index);
    return new Cockpit(model, this.assets, this.fleet.colorOf(index));
  }

  /** Shows, moves or (with null) hides one car. */
  placeCar(index: number, pose: { x: number; z: number; yaw: number } | null): void {
    this.fleet.place(index, pose);
    this.last = null; // small parts follow on the next frame
  }

  charCar(index: number): void {
    this.fleet.char(index);
    this.last = null;
  }

  /** GPU memory is not garbage collected. Photo textures are shared between maps and stay. */
  dispose(): void {
    const materials = new Set<THREE.Material>();
    this.group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
        o.geometry.dispose();
        for (const m of [o.material].flat()) materials.add(m);
        if (o.customDepthMaterial) materials.add(o.customDepthMaterial);
      }
    });
    for (const material of materials) {
      const { map, normalMap } = material as THREE.MeshStandardMaterial;
      for (const texture of [map, normalMap]) if (texture && !this.shared.has(texture)) texture.dispose();
      material.dispose();
    }
    this.group.removeFromParent();
  }
}
