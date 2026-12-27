import * as THREE from 'three';
import { melt, weave, type Limb, type P } from './melt.ts';


/** The right hand around a pistol grip that stands at the origin, first finger on the trigger. */
const GRIP: readonly Limb[] = [
  ...[1, 2, 3].flatMap((i): Limb[] => {
    const y = 0.034 - i * 0.0205;
    return [
      [[0.03, -0.01 - i * 0.009, 0.066], [0.033, y, -0.004], 0.0135, 0.0125],
      [[0.033, y, -0.004], [0.017, y - 0.001, -0.04], 0.0122, 0.0108],
      [[0.017, y - 0.001, -0.04], [-0.017, y - 0.002, -0.037], 0.0108, 0.0098],
      [[-0.017, y - 0.002, -0.037], [-0.025, y - 0.002, -0.015], 0.0098, 0.0088],
    ];
  }),
  [[0.029, -0.004, 0.06], [0.032, 0.034, -0.008], 0.0135, 0.0125],
  [[0.032, 0.034, -0.008], [0.026, 0.041, -0.046], 0.0118, 0.0105],
  [[0.026, 0.041, -0.046], [0.007, 0.041, -0.063], 0.0102, 0.0088],
  // Ball of the thumb, then the thumb along the left side.
  [[0.018, -0.022, 0.06], [-0.004, 0.016, 0.045], 0.019, 0.0155],
  [[-0.004, 0.016, 0.045], [-0.024, 0.034, 0.018], 0.0145, 0.0118],
  [[-0.024, 0.034, 0.018], [-0.027, 0.038, -0.016], 0.0115, 0.0095],
  // Heel of the hand and wrist.
  [[0.028, -0.036, 0.05], [0.024, -0.004, 0.05], 0.02, 0.018],
  [[0.027, -0.028, 0.07], [0.043, -0.062, 0.128], 0.0235, 0.026],
];
/** The left hand under a fore-end that runs along z through the origin. */
const CRADLE: readonly Limb[] = [
  ...[0, 1, 2, 3].flatMap((i): Limb[] => {
    const z = -0.034 + i * 0.0205;
    const short = i === 3 ? 0.004 : 0;
    return [
      [[-0.034, -0.05, 0.034 + i * 0.008], [0.008, -0.043, z], 0.0135, 0.0125],
      [[0.008, -0.043, z], [0.036, -0.026 - short, z - 0.001], 0.0122, 0.0108],
      [[0.036, -0.026 - short, z - 0.001], [0.038, 0.001 - short, z - 0.002], 0.0108, 0.0098],
      [[0.038, 0.001 - short, z - 0.002], [0.029, 0.018 - short, z - 0.002], 0.0098, 0.0086],
    ];
  }),
  [[-0.03, -0.046, 0.03], [-0.004, -0.043, 0.012], 0.019, 0.017],
  [[-0.036, -0.045, 0.035], [-0.039, -0.018, 0], 0.0185, 0.0138],
  [[-0.039, -0.018, 0], [-0.034, 0.006, -0.028], 0.0128, 0.0112],
  [[-0.034, 0.006, -0.028], [-0.029, 0.013, -0.044], 0.011, 0.0092],
  [[-0.038, -0.054, 0.05], [-0.066, -0.084, 0.112], 0.0235, 0.026],
];

/** Gloved hands with sleeves, made once and shared by every weapon. */
export interface Hands { grip: THREE.Group; cradle: THREE.Group }

export function buildHands(): Hands {
  const glove = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.82, bumpMap: weave(), bumpScale: 0.6 });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x4a4d42, roughness: 0.95, bumpMap: weave(), bumpScale: 1.2 });
  const make = (limbs: readonly Limb[], from: P, to: P) => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(melt(limbs), glove), new THREE.Mesh(sleeve(from, to), cloth));
    return group;
  };
  return {
    grip: make(GRIP, [0.041, -0.058, 0.118], [0.12, -0.22, 0.44]),
    cradle: make(CRADLE, [-0.064, -0.082, 0.104], [-0.2, -0.24, 0.42]),
  };
}

/** A sleeve with folds, from the wrist to the elbow. */
function sleeve(from: P, to: P): THREE.BufferGeometry {
  const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
  const length = a.distanceTo(b);
  const geometry = new THREE.CylinderGeometry(0.052, 0.034, length, 40, 60, true).translate(0, length / 2, 0);
  const p = geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const angle = Math.atan2(z, x);
    const fold = Math.sin(y * 95 + Math.sin(angle * 2) * 1.6) * Math.sin(angle * 1.5 + y * 21) * 0.0022 * Math.min(1, y * 25);
    const hem = y < 0.012 ? 0.0022 : 0;
    const s = 1 + (fold + hem) / Math.hypot(x, z);
    p.setXYZ(i, x * s, y, z * s);
  }
  geometry.computeVertexNormals();
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 8, uv.getY(i) * 10);
  return geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())).translate(a.x, a.y, a.z);
}
