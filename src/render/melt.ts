import * as THREE from 'three';

export type P = readonly [x: number, y: number, z: number];
/** A limb between two points that gets thinner or thicker on the way, and the bone that carries it. */
export type Limb = readonly [from: P, to: P, r0: number, r1: number, bone?: number];

function distanceTo([a, b, r0, r1]: Limb, x: number, y: number, z: number): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const px = x - a[0], py = y - a[1], pz = z - a[2];
  const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)));
  const ex = px - dx * t, ey = py - dy * t, ez = pz - dz * t;
  // Called millions of times: Math.hypot would take several times as long.
  return Math.sqrt(ex * ex + ey * ey + ez * ez) - (r0 + (r1 - r0) * t);
}

/** The bones that move a point: those of the closest limbs, the nearer the stronger. */
function pulls(limbs: readonly Limb[], x: number, y: number, z: number, bend: number): [bone: number, weight: number][] {
  const near = new Map<number, number>();
  for (const limb of limbs) near.set(limb[4] ?? 0, Math.min(near.get(limb[4] ?? 0) ?? Infinity, distanceTo(limb, x, y, z)));
  const closest = Math.min(...near.values());
  const all = [...near].map(([bone, d]): [number, number] => [bone, Math.exp(-(d - closest) / bend)]).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = all.reduce((total, [, w]) => total + w, 0);
  return all.map(([bone, w]) => [bone, w / sum]);
}

export interface MeltOptions {
  /** Size of the grid the surface is found on, metres: smaller shows more and costs more. */
  step?: number;
  /** How softly limbs flow into each other, metres. */
  soft?: number;
  /** Changes the distance to the surface: cuts, folds, dents. */
  shape?: (d: number, x: number, y: number, z: number) => number;
  /** Colour of each point, linear. */
  paint?: (x: number, y: number, z: number) => P;
  /** Lets the surface follow a skeleton; the width in metres over which a joint bends. */
  bend?: number;
}

/** Melts all limbs into one smooth surface (surface nets over their distance field). */
export function melt(limbs: readonly Limb[], { step: STEP = 0.003, soft: MELT = 0.009, shape, paint, bend }: MeltOptions = {}): THREE.BufferGeometry {
  const field = (x: number, y: number, z: number) => {
    let d = 1;
    for (const limb of limbs) {
      const e = distanceTo(limb, x, y, z);
      const h = Math.max(MELT - Math.abs(d - e), 0) / MELT;
      d = Math.min(d, e) - h * h * MELT * 0.25;
    }
    return shape ? shape(d, x, y, z) : d;
  };
  const box = new THREE.Box3();
  for (const [a, b, r0, r1] of limbs) for (const [p, r] of [[a, r0], [b, r1]] as const) box.expandByPoint(new THREE.Vector3(...p).addScalar(r + STEP * 3)).expandByPoint(new THREE.Vector3(...p).addScalar(-r - STEP * 3));
  const [nx, ny, nz] = box.getSize(new THREE.Vector3()).divideScalar(STEP).ceil().toArray() as [number, number, number];
  const { x: ox, y: oy, z: oz } = box.min;
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const values = new Float32Array(nx * ny * nz);
  // Blocks whose middle is far from the surface cannot contain it, which spares most of the work.
  const BLOCK = 5;
  const far = BLOCK * STEP * 0.87 + MELT + 0.012;
  for (let k0 = 0; k0 < nz; k0 += BLOCK) for (let j0 = 0; j0 < ny; j0 += BLOCK) for (let i0 = 0; i0 < nx; i0 += BLOCK) {
    const half = (BLOCK - 1) / 2;
    const middle = field(ox + (i0 + half) * STEP, oy + (j0 + half) * STEP, oz + (k0 + half) * STEP);
    const skip = Math.abs(middle) > far;
    for (let k = k0; k < Math.min(nz, k0 + BLOCK); k++) for (let j = j0; j < Math.min(ny, j0 + BLOCK); j++) for (let i = i0; i < Math.min(nx, i0 + BLOCK); i++) {
      values[at(i, j, k)] = skip ? middle : field(ox + i * STEP, oy + j * STEP, oz + k * STEP);
    }
  }

  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const bones: number[] = [];
  const weights: number[] = [];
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
    if (paint) color.push(...paint(px, py, pz));
    if (bend) {
      const pull = pulls(limbs, px, py, pz, bend);
      for (let b = 0; b < 4; b++) {
        bones.push(pull[b]?.[0] ?? 0);
        weights.push(pull[b]?.[1] ?? 0);
      }
    }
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
  if (paint) geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  if (bend) {
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  }
  geometry.setIndex(index);
  return geometry;
}

let threads: THREE.Texture | null = null;
/** The threads of a woven cloth. */
export function weave(): THREE.Texture {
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
