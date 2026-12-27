import * as THREE from 'three';
import type { Spot } from './meshBuilder.ts';

/** Side of a square of the world, in metres. Squares out of sight are skipped as a whole. */
const TILE = 170;
/** A part is dropped once it is this many times its own radius away: about three pixels on screen. */
const REACH = 260;

const tileOf = (x: number, z: number) => `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;

/** Sorts spots into squares, so that each square can be drawn or skipped on its own. */
export const byTile = (spots: readonly Spot[]): Spot[][] => [...Map.groupBy(spots, (s) => tileOf(s.x, s.z)).values()];

export interface Tile {
  mesh: THREE.InstancedMesh;
  reach: number;
}

/** Cuts batches that never change into one batch per square. Everything else is passed through as it is. */
export function splitIntoTiles(objects: readonly THREE.Object3D[]): { objects: THREE.Object3D[]; tiles: Tile[] } {
  const out: THREE.Object3D[] = [];
  const tiles: Tile[] = [];
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  for (const o of objects) {
    if (!(o instanceof THREE.InstancedMesh) || !o.frustumCulled || o.count === 0) {
      out.push(o);
      continue;
    }
    const squares = new Map<string, number[]>();
    for (let i = 0; i < o.count; i++) {
      const at = i * 16;
      const key = tileOf(o.instanceMatrix.array[at + 12]!, o.instanceMatrix.array[at + 14]!);
      const list = squares.get(key);
      if (list) list.push(i);
      else squares.set(key, [i]);
    }
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    for (const list of squares.values()) {
      const mesh = new THREE.InstancedMesh(o.geometry, o.material, list.length);
      let scale = 0;
      list.forEach((from, to) => {
        o.getMatrixAt(from, matrix);
        mesh.setMatrixAt(to, matrix);
        scale = Math.max(scale, matrix.getMaxScaleOnAxis());
        if (!o.instanceColor) return;
        o.getColorAt(from, color);
        mesh.setColorAt(to, color);
      });
      mesh.castShadow = o.castShadow;
      mesh.receiveShadow = o.receiveShadow;
      mesh.renderOrder = o.renderOrder;
      if (o.customDepthMaterial) mesh.customDepthMaterial = o.customDepthMaterial;
      mesh.computeBoundingSphere();
      out.push(mesh);
      tiles.push({ mesh, reach: o.geometry.boundingSphere!.radius * scale * REACH });
    }
    o.dispose();
  }
  return { objects: out, tiles };
}

/** Hides squares whose parts would be too small to see from here. */
export function showTiles(tiles: readonly Tile[], x: number, z: number): void {
  for (const { mesh, reach } of tiles) {
    const { center, radius } = mesh.boundingSphere!;
    mesh.visible = Math.hypot(center.x - x, center.z - z) - radius < reach;
  }
}
