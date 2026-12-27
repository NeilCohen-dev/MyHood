import * as THREE from 'three';
import type { CABIN_SOURCE } from '../config/cabin.ts';
import type { CarModelName } from '../config/carModels.ts';

/** Shapes are drawn one unit wide or high from the middle and scaled to metres. */
const DEPTH = 0.0035;

function raised(shapes: THREE.Shape[], scale: number): THREE.BufferGeometry {
  const bevel = 0.0009;
  return new THREE.ExtrudeGeometry(shapes, { depth: DEPTH / scale, bevelThickness: bevel / scale, bevelSize: bevel / scale, bevelSegments: 2, curveSegments: 40 }).scale(scale, scale, scale);
}

/** A leaning H whose legs curve into the oval ring around it. */
function hyundai(): THREE.BufferGeometry {
  const [w, h] = [1, 0.56];
  const ring = new THREE.Shape().absellipse(0, 0, w, h, 0, Math.PI * 2, false, 0);
  ring.holes.push(new THREE.Path().absellipse(0, 0, w - 0.085, h - 0.075, 0, Math.PI * 2, true, 0));
  const leg = (side: number) => new THREE.Shape()
    .moveTo(-0.5 * side, -0.44 * side)
    .quadraticCurveTo(-0.44 * side, -0.05 * side, -0.16 * side, 0.5 * side)
    .lineTo(-0.42 * side, 0.45 * side)
    .quadraticCurveTo(-0.68 * side, 0, -0.76 * side, -0.3 * side);
  const bar = new THREE.Shape().moveTo(-0.5, -0.13).quadraticCurveTo(0, -0.02, 0.4, -0.08).lineTo(0.5, 0.13).quadraticCurveTo(0, 0.02, -0.4, 0.08);
  return raised([ring, leg(1), leg(-1), bar], 0.031);
}

/** Emblems for cars that borrow the cabin of another; the Swift's own comes with its cabin. */
const BADGES: Record<Exclude<CarModelName, typeof CABIN_SOURCE>, () => THREE.BufferGeometry> = { tucson: hyundai };

export const buildBadge = (model: keyof typeof BADGES, material: THREE.Material): THREE.Mesh => new THREE.Mesh(BADGES[model](), material);
