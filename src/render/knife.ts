import * as THREE from 'three';
import { box, joined, piece } from './parts.ts';

/** A field knife: the handle around the origin, the blade towards +y with its edge ahead. */
export function buildKnife(): THREE.Mesh {
  const blade = new THREE.Shape([[-0.014, 0], [0.012, 0], [0.013, 0.115], [0.002, 0.165], [-0.014, 0.13]].map(([x, y]) => new THREE.Vector2(x, y)));
  const steel = new THREE.ExtrudeGeometry(blade, { depth: 0.0016, bevelEnabled: true, bevelSize: 0.0014, bevelThickness: 0.0012, bevelSegments: 1 }).rotateY(Math.PI / 2).translate(0, 0.058, 0).toNonIndexed();
  const geometry = joined([
    piece(steel, 0xaeb4b8, [0, 0, 0]), piece(box(0.018, 0.008, 0.046), 0x2a2c2e, [0, 0.054, 0]), piece(box(0.019, 0.105, 0.028), 0x191a1b, [0, 0, 0]), piece(box(0.021, 0.012, 0.031), 0x2a2c2e, [0, -0.056, 0]),
  ]);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.5 }));
  mesh.castShadow = true;
  return mesh;
}
