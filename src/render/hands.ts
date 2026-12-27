import * as THREE from 'three';

type P = readonly [x: number, y: number, z: number];
/** A limb between two points that gets thinner or thicker on the way. */
type Limb = readonly [from: P, to: P, r0: number, r1: number];

/** How softly limbs melt into each other, metres. */
const MELT = 0.009;
const STEP = 0.003;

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
    group.add(new THREE.Mesh(skin(limbs), glove), new THREE.Mesh(sleeve(from, to), cloth));
    return group;
  };
  return {
    grip: make(GRIP, [0.041, -0.058, 0.118], [0.12, -0.22, 0.44]),
    cradle: make(CRADLE, [-0.064, -0.082, 0.104], [-0.2, -0.24, 0.42]),
  };
}

function distanceTo([a, b, r0, r1]: Limb, x: number, y: number, z: number): number {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz)));
  return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t, z - a[2] - dz * t) - (r0 + (r1 - r0) * t);
}

/** Melts all limbs into one smooth surface (surface nets over their distance field). */
function skin(limbs: readonly Limb[]): THREE.BufferGeometry {
  const field = (x: number, y: number, z: number) => {
    let d = 1;
    for (const limb of limbs) {
      const e = distanceTo(limb, x, y, z);
      const h = Math.max(MELT - Math.abs(d - e), 0) / MELT;
      d = Math.min(d, e) - h * h * MELT * 0.25;
    }
    return d;
  };
  const box = new THREE.Box3();
  for (const [a, b, r0, r1] of limbs) for (const [p, r] of [[a, r0], [b, r1]] as const) box.expandByPoint(new THREE.Vector3(...p).addScalar(r + STEP * 3)).expandByPoint(new THREE.Vector3(...p).addScalar(-r - STEP * 3));
  const [nx, ny, nz] = box.getSize(new THREE.Vector3()).divideScalar(STEP).ceil().toArray() as [number, number, number];
  const { x: ox, y: oy, z: oz } = box.min;
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const values = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) values[at(i, j, k)] = field(ox + i * STEP, oy + j * STEP, oz + k * STEP);

  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const ids = new Int32Array(values.length).fill(-1);
  const n = new THREE.Vector3();
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    // One point per cell the surface runs through, in the middle of its crossings.
    let [count, x, y, z] = [0, 0, 0, 0];
    for (let e = 0; e < 12; e++) {
      const axis = Math.floor(e / 4);
      const [p, q] = [e & 1, (e >> 1) & 1];
      const c = axis === 0 ? [0, p, q] : axis === 1 ? [p, 0, q] : [p, q, 0];
      const d = [axis === 0 ? 1 : c[0]!, axis === 1 ? 1 : c[1]!, axis === 2 ? 1 : c[2]!];
      const [v0, v1] = [values[at(i + c[0]!, j + c[1]!, k + c[2]!)]!, values[at(i + d[0]!, j + d[1]!, k + d[2]!)]!];
      if (v0 < 0 === v1 < 0) continue;
      const t = v0 / (v0 - v1);
      count++;
      x += c[0]! + (axis === 0 ? t : 0);
      y += c[1]! + (axis === 1 ? t : 0);
      z += c[2]! + (axis === 2 ? t : 0);
    }
    if (count === 0) continue;
    const [px, py, pz] = [ox + (i + x / count) * STEP, oy + (j + y / count) * STEP, oz + (k + z / count) * STEP];
    ids[at(i, j, k)] = position.length / 3;
    position.push(px, py, pz);
    const s = 0.001;
    n.set(field(px + s, py, pz) - field(px - s, py, pz), field(px, py + s, pz) - field(px, py - s, pz), field(px, py, pz + s) - field(px, py, pz - s)).normalize();
    normal.push(n.x, n.y, n.z);
    uv.push((px + py) * 30, (pz + py * 0.5) * 30);
  }
  const quad = (inside: boolean, a: number, b: number, c: number, d: number) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (inside) index.push(a, b, c, a, c, d);
    else index.push(a, c, b, a, d, c);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v = values[at(i, j, k)]! < 0;
    const id = (a: number, b: number, c: number) => ids[at(i - a, j - b, k - c)]!;
    if (v !== values[at(i + 1, j, k)]! < 0) quad(v, id(0, 1, 1), id(0, 0, 1), id(0, 0, 0), id(0, 1, 0));
    if (v !== values[at(i, j + 1, k)]! < 0) quad(v, id(1, 0, 1), id(1, 0, 0), id(0, 0, 0), id(0, 0, 1));
    if (v !== values[at(i, j, k + 1)]! < 0) quad(v, id(1, 1, 0), id(0, 1, 0), id(0, 0, 0), id(1, 0, 0));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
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

let threads: THREE.Texture | null = null;
/** The threads of a woven cloth. */
function weave(): THREE.Texture {
  if (threads) return threads;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const over = (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0;
    const v = 90 + Math.sin(((over ? y : x) % 4) / 4 * Math.PI) * 130;
    data.fill(v, (y * size + x) * 4, (y * size + x) * 4 + 4);
  }
  threads = new THREE.DataTexture(data, size, size);
  threads.wrapS = threads.wrapT = THREE.RepeatWrapping;
  threads.magFilter = THREE.LinearFilter;
  threads.minFilter = THREE.LinearMipmapLinearFilter;
  threads.generateMipmaps = true;
  threads.needsUpdate = true;
  return threads;
}
