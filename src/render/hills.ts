import * as THREE from 'three';
import { groundHeight, groundNormal, pointOnHill } from '../map/terrain.ts';
import type { Hill } from '../map/types.ts';
import type { Spot } from './meshBuilder.ts';

const RINGS = 28;
const AROUND = 72;

/** The surface of each hill, laid over the level ground and painted with the same material. */
export function buildHills(hills: readonly Hill[], ground: THREE.Material): THREE.Object3D[] {
  return hills.map((hill) => {
    const position: number[] = [];
    const normal: number[] = [];
    const index: number[] = [];
    for (let ring = 0; ring <= RINGS; ring++) {
      for (let i = 0; i < AROUND; i++) {
        const [x, z] = pointOnHill(hill, ring / RINGS, (i / AROUND) * Math.PI * 2);
        position.push(x, groundHeight(hills, x, z), z);
        normal.push(...groundNormal(hills, x, z));
        if (ring === RINGS) continue;
        const [a, b] = [ring * AROUND + i, ring * AROUND + ((i + 1) % AROUND)];
        index.push(a, b, a + AROUND, b, b + AROUND, a + AROUND);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, ground);
    mesh.receiveShadow = true;
    return mesh;
  });
}

/** Lifts everything that was laid out on level ground onto the hills. */
export function liftOntoHills(objects: readonly THREE.Object3D[], hills: readonly Hill[]): void {
  if (hills.length === 0) return;
  const lifted = new Set<Spot>();
  for (const o of objects) {
    if (o instanceof THREE.InstancedMesh) {
      // Small parts are placed again from their list as the player moves; several parts may share one list.
      for (const spot of (o.userData.spots as Spot[] | undefined) ?? []) {
        if (lifted.has(spot)) continue;
        lifted.add(spot);
        spot.y += groundHeight(hills, spot.x, spot.z);
      }
      const m = o.instanceMatrix.array;
      for (let i = 0; i < o.count * 16; i += 16) m[i + 13]! += groundHeight(hills, m[i + 12]!, m[i + 14]!);
    } else if (o instanceof THREE.Group || o.position.lengthSq() > 0) {
      o.position.y += groundHeight(hills, o.position.x, o.position.z);
    } else if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
      const p = (o.geometry as THREE.BufferGeometry).getAttribute('position');
      for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + groundHeight(hills, p.getX(i), p.getZ(i)));
    }
  }
}
