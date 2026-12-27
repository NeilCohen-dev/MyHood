import * as THREE from 'three';
import { CANOPY, COURT_SHADE, FIXTURES } from '../config/fixtures.ts';
import { PALETTE } from '../config/palette.ts';
import { positionHash } from '../map/geometry.ts';
import type { FixtureKind, GameMap } from '../map/types.ts';
import { canvasTexture } from './canvasTextures.ts';
import { instanced, type Spot } from './meshBuilder.ts';
import { box, joined, piece, pipe } from './parts.ts';

const { sin, cos, PI } = Math;
const GREEN = 0x2f6b45;
const RED = 0x9c3f36;
const YELLOW = 0xc79c3c;
const BLUE = 0x3d668c;
const STEEL = 0x9ea3a4;

/** Bushes are drawn with the foliage, bay lines with the road paint terraces and porches in terrace.ts. */
const ELSEWHERE = ['bush', 'bayLine', 'terrace', 'porch', 'disabledBay', 'crossing'] as const;
type Elsewhere = (typeof ELSEWHERE)[number];
const isElsewhere = (kind: FixtureKind): kind is Elsewhere => (ELSEWHERE as readonly string[]).includes(kind);

/** Three chairs turned towards a table. */
const chairs = () => [0.4, 2.5, 4.6].flatMap((a) => {
  const put = (g: THREE.BufferGeometry, out: number, side: number, y: number) =>
    piece(g, 0x4a3628, [cos(a) * (0.78 + out) - sin(a) * side, y, sin(a) * (0.78 + out) + cos(a) * side], [0, -a, 0]);
  return [
    put(box(0.44, 0.05, 0.44), 0, 0, 0.44), put(box(0.035, 0.4, 0.44), 0.21, 0, 0.67),
    ...[-0.21, 0.21].flatMap((s) => [put(box(0.4, 0.03, 0.035), 0, s, 0.64), put(pipe(0.63, 0.014, 6), -0.18, s, 0.32), put(pipe(0.86, 0.014, 6), 0.19, s, 0.43)]),
  ];
});

/** Street railing of this town: two green arches between square posts, 1.6 m from post to post. */
export const archRailing = () => joined([
  ...[-0.8, 0.8].map((x) => piece(box(0.085, 1, 0.085), PALETTE.railing, [x, 0.5, 0])),
  ...[[0.42, 0.62], [0.1, 0.5]].map(([y, h]) => piece(new THREE.TorusGeometry(0.76, 0.03, 8, 26, PI).scale(1, h! / 0.76, 1), PALETTE.railing, [0, y!, 0])),
]);

/** Cloth between four corners, pulled tight there and sagging towards the middle. Two sides, a little apart, so neither flickers. */
const hungCloth = (w: number, d: number, y: number, sag: number, twist: number, color: number, x0 = 0): THREE.BufferGeometry[] => {
  const cloth = new THREE.PlaneGeometry(w * 2, d * 2, 14, 12).rotateX(-PI / 2);
  const p = cloth.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setY(i, y - sag * (1 - (p.getX(i) / w) ** 2) * (1 - (p.getZ(i) / d) ** 2) - twist * (p.getX(i) / w) * (p.getZ(i) / d));
  const under = cloth.clone().translate(0, -0.012, 0);
  const index = under.index!;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    index.setX(i, index.getX(i + 1));
    index.setX(i + 1, a);
  }
  return [cloth, under].map((g) => {
    g.computeVertexNormals();
    return piece(g, color, [x0, 0, 0]);
  });
};

/** One model per kind, facing south (+z). Collision sizes are in config/fixtures.ts. */
const MODELS: Record<Exclude<FixtureKind, Elsewhere>, () => THREE.BufferGeometry> = {
  slide: () => joined([
    ...[-0.75, 0.75].flatMap((x) => [-2.1, -0.75].map((z) => piece(box(0.1, 2.9, 0.1), GREEN, [x, 1.45, z]))),
    piece(box(1.6, 0.08, 1.45), 0x8a6b45, [0, 1.4, -1.42]),
    ...[-0.75, 0.75].map((x) => piece(box(0.05, 0.6, 1.3), YELLOW, [x, 1.8, -1.42])),
    piece(new THREE.ConeGeometry(1.35, 0.75, 4), RED, [0, 3.2, -1.42], [0, PI / 4, 0]),
    // The chute, its rims and the ladder.
    piece(box(0.62, 0.05, 3), YELLOW, [0, 0.82, 0.62], [0.46, 0, 0]),
    ...[-0.32, 0.32].map((x) => piece(box(0.05, 0.22, 3), YELLOW, [x, 0.9, 0.62], [0.46, 0, 0])),
    piece(box(0.62, 0.05, 0.5), YELLOW, [0, 0.16, 2.15]),
    ...[0.3, 0.6, 0.9, 1.2].map((y) => piece(box(0.7, 0.05, 0.1), STEEL, [0, y, -2.2])),
  ]),
  swings: () => joined([
    piece(pipe(3.9, 0.05), BLUE, [0, 2.35, 0], [0, 0, PI / 2]),
    ...[-1.9, 1.9].flatMap((x) => [-1, 1].map((s) => piece(pipe(2.5, 0.045), BLUE, [x, 1.18, s * 0.43], [-s * 0.35, 0, 0]))),
    ...[-0.85, 0.85].flatMap((x) => [
      ...[-0.22, 0.22].map((s) => piece(pipe(1.8, 0.012, 5), STEEL, [x + s, 1.45, 0])),
      piece(box(0.5, 0.05, 0.2), 0x222426, [x, 0.55, 0]),
    ]),
  ]),
  climber: () => {
    const bars: THREE.BufferGeometry[] = [];
    for (const a of [-1.1, 0, 1.1]) {
      for (const b of [-1.1, 0, 1.1]) bars.push(piece(pipe(2.1, 0.03, 6), RED, [a, 1.05, b]));
      for (const y of [0.55, 1.1, 1.65, 2.1]) {
        bars.push(piece(pipe(2.2, 0.03, 6), y > 1.2 ? YELLOW : BLUE, [0, y, a], [0, 0, PI / 2]));
        bars.push(piece(pipe(2.2, 0.03, 6), y > 1.2 ? YELLOW : BLUE, [a, y, 0], [PI / 2, 0, 0]));
      }
    }
    return joined(bars);
  },
  seesaw: () => joined([
    piece(box(0.22, 0.07, 2.8), YELLOW, [0, 0.62, 0], [0.12, 0, 0]),
    piece(new THREE.ConeGeometry(0.25, 0.6, 10), GREEN, [0, 0.3, 0]),
    ...[-1, 1].map((s) => piece(pipe(0.45, 0.02, 6), STEEL, [0, 0.8 - s * 0.12, s * 1], [0, 0, PI / 2])),
  ]),
  spring: () => joined([
    piece(new THREE.CylinderGeometry(0.11, 0.13, 0.38, 10), 0x2b2d2e, [0, 0.2, 0]),
    piece(box(0.09, 0.42, 0.75), BLUE, [0, 0.62, 0]),
    piece(box(0.09, 0.3, 0.26), BLUE, [0, 0.95, 0.32], [-0.3, 0, 0]),
    piece(box(0.3, 0.05, 0.3), YELLOW, [0, 0.85, -0.12]),
    piece(pipe(0.42, 0.018, 6), STEEL, [0, 0.92, 0.18], [0, 0, PI / 2]),
  ]),
  shade: () => {
    const [w, d] = [4.4, 3.9];
    return joined([
      ...hungCloth(w, d, 3.75, 0.75, 0.25, 0x1d2733),
      ...[-w, w].flatMap((x) => [-d, d].map((z) => piece(pipe(4.1, 0.07), GREEN, [x, 2.05, z]))),
    ]);
  },
  courtShade: () => {
    const { size: [length, width], bays, height } = COURT_SHADE;
    const bay = length / bays;
    return joined(Array.from({ length: bays + 1 }, (_, i) => (i - bays / 2) * bay).flatMap((x, i) => [
      ...(i < bays ? hungCloth(bay / 2 - 0.15, width / 2 - 0.2, height - 0.3, 0.9, 0, 0x1d7f86, x + bay / 2) : []),
      ...[-1, 1].map((s) => piece(pipe(height, 0.11, 10), STEEL, [x, height / 2, (s * width) / 2])),
      piece(pipe(width, 0.07, 8), STEEL, [x, height - 0.1, 0], [PI / 2, 0, 0]),
    ]));
  },
  sail: () => joined([
    ...hungCloth(5.9, 4.4, 3.7, 0.8, 0.35, 0x2166b0),
    ...[-5.9, 5.9].flatMap((x) => [-4.4, 4.4].map((z) => piece(pipe(4.1, 0.08), STEEL, [x, 2.05, z]))),
  ]),
  reservoir: () => joined([
    piece(new THREE.CylinderGeometry(17, 17, 6, 56), 0xc9bda3, [0, 3, 0]),
    piece(new THREE.CylinderGeometry(17.25, 17.25, 0.35, 56), 0xb3a88f, [0, 6.1, 0]),
    piece(new THREE.CylinderGeometry(0.9, 0.9, 0.5, 14), 0x9a917d, [4, 6.5, 3]),
  ]),
  canopy: () => {
    const { radius, sails, rim, top } = CANOPY;
    const step = (2 * PI) / sails;
    const parts = [piece(pipe(top + 0.3, 0.13, 14), GREEN, [0, (top + 0.3) / 2, 0]), piece(new THREE.CylinderGeometry(0.55, 0.55, 0.06, 20), GREEN, [0, top - 0.05, 0])];
    for (let k = 0; k < sails; k++) {
      const a = k * step;
      parts.push(piece(pipe(rim + 0.35, 0.085, 12), GREEN, [cos(a) * radius, (rim + 0.35) / 2, sin(a) * radius], [0, 0, 0]));
      // One wedge: narrow at the mast, wide between two poles, all four edges pulled into curves by the cable.
      const [AROUND, OUT] = [10, 14];
      const at = (i: number, j: number): [number, number, number] => {
        const [u, v] = [(i / AROUND) * 2 - 1, j / OUT];
        const spread = (step / 2) * (0.99 - 0.2 * Math.sin(PI * v)) * u;
        const r = 0.6 + (radius - 0.75) * v - 1.5 * v * v * (1 - u * u);
        const sag = 0.55 * Math.sin(PI * v) * (1 - 0.5 * u * u);
        return [cos(a + step / 2 + spread) * r, top - 0.1 + (rim + 0.2 - top) * v - sag, sin(a + step / 2 + spread) * r];
      };
      const position: number[] = [];
      for (let i = 0; i < AROUND; i++) for (let j = 0; j < OUT; j++) {
        const [p, q, r, s] = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
        const under = ([x, y, z]: [number, number, number]) => [x, y - 0.05, z];
        // Cloth has two sides; a gap between them keeps the lower one from flickering in its own shadow.
        position.push(...p, ...q, ...r, ...p, ...r, ...s, ...under(p), ...under(r), ...under(q), ...under(p), ...under(s), ...under(r));
      }
      const cloth = new THREE.BufferGeometry();
      cloth.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      cloth.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((position.length / 3) * 2), 2));
      cloth.computeVertexNormals();
      parts.push(piece(cloth, k % 2 ? 0x2468a0 : 0xd9bf52, [0, 0, 0]));
    }
    return joined(parts);
  },
  // Wooden house on posts with a tube slide on one side and a ladder on the other.
  playhouse: () => {
    const WOOD = 0x8a5f3c;
    const bend = new THREE.CatmullRomCurve3([[0, 1.75, 0.8], [0, 1.65, 1.5], [0.3, 1.2, 2.3], [0.8, 0.65, 2.9], [1.1, 0.42, 3.6]].map((p) => new THREE.Vector3(...p)));
    const tube = new THREE.TubeGeometry(bend, 24, 0.38, 14);
    const inner = new THREE.TubeGeometry(bend, 24, 0.36, 14).scale(1, 1, 1);
    const order = inner.index!;
    for (let i = 0; i < order.count; i += 3) {
      const first = order.getX(i);
      order.setX(i, order.getX(i + 1));
      order.setX(i + 1, first);
    }
    return joined([
      ...[-0.9, 0.9].flatMap((x) => [-0.9, 0.9].map((z) => piece(box(0.13, 2.9, 0.13), WOOD, [x, 1.45, z]))),
      piece(box(1.95, 0.09, 1.95), WOOD, [0, 1.3, 0]),
      ...[-0.9, 0.9].flatMap((x) => [1.5, 1.7, 1.9, 2.1].map((y) => piece(box(0.05, 0.16, 1.7), RED, [x, y, 0]))),
      ...[-0.68, 0.68].flatMap((x) => [1.5, 1.7, 1.9, 2.1].map((y) => piece(box(0.42, 0.16, 0.05), RED, [x, y, 0.9]))),
      ...[-1, 1].map((s) => piece(box(2.3, 0.07, 1.45), 0x3a6f4a, [0, 3.15, s * 0.57], [s * 0.62, 0, 0])),
      piece(tube, YELLOW, [0, 0, 0]), piece(inner, 0x8f6d24, [0, 0, 0]),
      ...[-0.3, 0.3].map((x) => piece(box(0.06, 1.75, 0.06), WOOD, [x, 0.78, -1.2], [0.35, 0, 0])), ...[0.3, 0.6, 0.9, 1.2].map((y) => piece(box(0.62, 0.06, 0.09), WOOD, [0, y, -1.38 + y * 0.36])),
    ]);
  },
  // White corrugated roof on thin posts, over a store, a bin yard or a parked car.
  awning: () => joined([
    ...[-2, 2].flatMap((x) => [-1.6, 1.6].map((z) => piece(box(0.07, 2.5, 0.07), 0xc9c8c1, [x, 1.25, z]))),
    ...Array.from({ length: 14 }, (_, i) => piece(box(0.29, 0.035, 3.5), i % 2 ? 0xe6e5df : 0xd3d2cb, [-1.95 + i * 0.3, 2.53 + (i % 2) * 0.02, 0], [0.05, 0, 0])),
    ...[-1.6, 1.6].map((z) => piece(box(4.2, 0.09, 0.05), 0xc9c8c1, [0, 2.47 - z * 0.05, z])),
  ]),
  // The plant itself is drawn with the foliage.
  planter: () => joined([
    piece(box(0.56, 0.5, 0.56), 0x7d5440, [0, 0.27, 0]), ...[0.12, 0.28, 0.44].map((y) => piece(box(0.59, 0.02, 0.59), 0x553528, [0, y, 0])),
    piece(box(0.62, 0.05, 0.62), 0x6b4737, [0, 0.53, 0]), piece(box(0.48, 0.02, 0.48), 0x3a2c20, [0, 0.55, 0]), piece(pipe(0.5, 0.022, 6), 0x5b4835, [0, 0.75, 0]),
  ]),
  jar: () => joined([piece(new THREE.LatheGeometry([[0, 0], [0.2, 0], [0.36, 0.35], [0.4, 0.62], [0.33, 0.92], [0.2, 1.05], [0.25, 1.14], [0.2, 1.13], [0.15, 1.02]].map(([x, y]) => new THREE.Vector2(x, y)), 24), 0x7f5a45, [0, 0, 0])]),
  picnic: () => joined([
    ...[-0.28, 0, 0.28].map((z) => piece(box(1.8, 0.05, 0.25), 0x6d4a30, [0, 0.75, z])), ...[-0.68, 0.68].map((z) => piece(box(1.8, 0.05, 0.27), 0x6d4a30, [0, 0.44, z])),
    ...[-0.65, 0.65].flatMap((x) => [piece(box(0.08, 0.06, 1.5), 0x573a25, [x, 0.4, 0]), ...[-1, 1].map((s) => piece(box(0.08, 0.86, 0.09), 0x573a25, [x, 0.37, s * 0.42], [s * 0.5, 0, 0]))]),
  ]),
  bench: () => joined([
    ...[-0.16, 0, 0.16].map((z) => piece(box(1.7, 0.05, 0.13), GREEN, [0, 0.45, z])),
    ...[0.62, 0.78, 0.94].map((y) => piece(box(1.7, 0.12, 0.04), GREEN, [0, y, -0.26 - (y - 0.6) * 0.15], [-0.15, 0, 0])),
    ...[-0.7, 0.7].flatMap((x) => [piece(box(0.06, 0.45, 0.45), 0x24382c, [x, 0.22, 0]), piece(box(0.06, 0.6, 0.05), 0x24382c, [x, 0.75, -0.3], [-0.15, 0, 0])]),
  ]),
  parasolTable: () => joined([
    piece(new THREE.CylinderGeometry(0.45, 0.45, 0.04, 16), 0xa89d8a, [0, 0.73, 0]),
    piece(pipe(2.5, 0.03), 0xd8d5cc, [0, 1.25, 0]),
    piece(new THREE.ConeGeometry(1.45, 0.42, 8), 0x8f2a24, [0, 2.45, 0]),
    piece(new THREE.ConeGeometry(1.44, 0.42, 8).scale(-1, 1, 1), 0x7a1a14, [0, 2.44, 0]),
    piece(new THREE.CylinderGeometry(0.25, 0.28, 0.07, 16), 0x4c4b47, [0, 0.035, 0]),
    ...chairs(),
  ]),
  fountain: () => joined([
    piece(box(0.38, 0.9, 0.38), 0xcfc4ae, [0, 0.45, 0]), piece(box(0.48, 0.08, 0.48), 0xb7ab93, [0, 0.93, 0]),
    piece(pipe(0.14, 0.02), STEEL, [0, 1.02, 0.1]),
  ]),
  boulder: () => {
    const rock = new THREE.IcosahedronGeometry(0.62, 2);
    const p = rock.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const bump = 1 + 0.1 * sin(p.getX(i) * 5 + 1) * cos(p.getZ(i) * 4) + 0.05 * sin(p.getY(i) * 9);
      p.setXYZ(i, p.getX(i) * bump * 1.05, p.getY(i) * bump * 0.8, p.getZ(i) * bump * 0.8);
    }
    rock.computeVertexNormals();
    return joined([piece(rock, 0xd0b48a, [0, 0.4, 0])]);
  },
  board: () => joined([
    ...[-0.62, 0.62].map((x) => piece(box(0.09, 2.5, 0.09), 0x3c4a40, [x, 1.25, 0])),
    piece(box(1.2, 1.15, 0.08), 0x42574b, [0, 1.6, 0]), piece(box(1.05, 1, 0.02), 0xe9e3cf, [0, 1.6, 0.05]),
    ...[[-0.3, 1.85, 0xf2c14e], [0.2, 1.8, 0xf7f4ea], [-0.15, 1.38, 0xb8d3de], [0.32, 1.35, 0xf0a98a]].map(([x, y, c]) => piece(box(0.32, 0.4, 0.01), c!, [x!, y!, 0.065])),
    ...[-1, 1].map((s) => piece(box(1.5, 0.05, 0.36), 0xb4643c, [0, 2.55, s * 0.16], [s * 0.45, 0, 0])),
  ]),
  cabinet: () => joined([
    piece(box(1, 1.25, 0.42), 0xd5d6d0, [0, 0.68, 0]), piece(box(1.04, 0.06, 0.46), 0xbfc0ba, [0, 1.32, 0]),
    piece(box(0.02, 1.1, 0.01), 0x8b8d88, [0, 0.68, 0.215]), piece(box(1.06, 0.1, 0.48), 0x8f8d86, [0, 0.05, 0]),
  ]),
  bin: () => joined([
    piece(new THREE.CylinderGeometry(0.27, 0.24, 0.72, 14), 0x2f7d58, [0, 0.55, 0]), piece(new THREE.TorusGeometry(0.27, 0.025, 6, 16), 0x24603f, [0, 0.91, 0], [PI / 2, 0, 0]),
    piece(pipe(0.25, 0.04), 0x2b2d2e, [0, 0.12, 0]),
  ]),
  pylon: () => {
    const H = 13.5;
    const half = (y: number) => 0.45 - (0.27 * y) / H;
    const steel: THREE.BufferGeometry[] = [];
    const strut = (a: THREE.Vector3, b: THREE.Vector3, r: number, color = STEEL) => {
      const g = box(r, a.distanceTo(b), r);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
      const m = a.clone().add(b).multiplyScalar(0.5);
      steel.push(piece(g, color, [m.x, m.y, m.z]));
    };
    const corner = (k: number, y: number) => new THREE.Vector3([-1, 1, 1, -1][k % 4]! * half(y), y, [-1, -1, 1, 1][k % 4]! * half(y));
    for (let k = 0; k < 4; k++) {
      strut(corner(k, 0), corner(k, H), 0.09);
      for (let i = 0; i < 12; i++) {
        const [y0, y1] = [(i * H) / 12, ((i + 1) * H) / 12];
        strut(corner(k + (i % 2), y0), corner(k + 1 - (i % 2), y1), 0.045);
      }
    }
    for (const [y, w] of [[12.9, 2.6], [11.6, 2.2], [8.2, 1.8]] as const) {
      steel.push(piece(box(w, 0.12, 0.12), STEEL, [0, y, 0.2]));
      for (const x of [-w / 2 + 0.1, 0, w / 2 - 0.1]) steel.push(piece(new THREE.CylinderGeometry(0.06, 0.07, 0.4, 8), 0x5c3a2c, [x, y + 0.26, 0.2]));
    }
    steel.push(piece(box(0.95, 1.15, 0.75), 0x7f8a88, [0, 8.9, 0.75]), piece(box(1.3, 0.1, 1.2), STEEL, [0, 8.28, 0.6]));
    for (const x of [-0.12, 0, 0.12]) steel.push(piece(pipe(7.6, 0.03, 6), 0x2f7d58, [x, 4.2, 0.36]));
    return joined(steel);
  },
  monument: () => {
    // A rough standing stone on a paved step, with a plate left blank.
    const block = new THREE.BoxGeometry(1.15, 1.9, 0.5, 6, 9, 3);
    const p = block.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      const top = (y + 0.95) / 1.9;
      const bump = (positionHash(Math.round(x * 50), Math.round(y * 50) + Math.round(z * 50) * 7) - 0.5) * 0.09;
      p.setXYZ(i, x * (1 - 0.34 * top ** 3) + bump, y - 0.45 * top * (x + 0.5) ** 2 + bump * 0.6, z * (1 - 0.3 * top) + bump);
    }
    const stone = block.toNonIndexed();
    stone.computeVertexNormals(); // hewn faces, not a smooth lump
    return joined([
      piece(box(3.1, 0.1, 3.1), 0xb7ab94, [0, 0.05, 0]), piece(box(1.9, 0.18, 1.3), 0x9d927e, [0, 0.13, 0]), piece(stone, 0xa8977c, [0, 1.08, 0]),
      piece(box(0.56, 0.38, 0.03), 0x34302b, [0, 1.12, 0.27], [-0.05, 0, 0]),
      ...[0, 1, 2, 3].map((i) => piece(box(0.38 - (i % 2) * 0.1, 0.014, 0.008), 0xb59d63, [0, 1.23 - i * 0.07, 0.289 - i * 0.003], [-0.05, 0, 0])),
    ]);
  },
  arch: archRailing,
  cafeTable: () => joined([
    piece(box(0.8, 0.035, 0.8), 0x6a4c35, [0, 0.74, 0]), piece(pipe(0.72, 0.035), 0x2d2e2e, [0, 0.37, 0]), piece(box(0.46, 0.03, 0.46), 0x2d2e2e, [0, 0.03, 0]),
    piece(new THREE.CylinderGeometry(0.035, 0.03, 0.1, 10), 0xd9d3c4, [0.12, 0.8, 0.1]), piece(box(0.1, 0.11, 0.05), 0x9c3f36, [-0.1, 0.81, 0]), ...chairs(),
  ]),
  roundaboutSign: () => joined([
    piece(pipe(2.9, 0.035), 0x5f7a70, [0, 1.45, 0]), piece(new THREE.CylinderGeometry(0.3, 0.3, 0.025, 28), 0x1f58a6, [0, 2.65, 0.05], [PI / 2, 0, 0]),
    piece(new THREE.CylinderGeometry(0.3, 0.3, 0.01, 28), 0x9a9e9d, [0, 2.65, 0.03], [PI / 2, 0, 0]),
    // Three white arrows chasing each other.
    ...[0, 1, 2].flatMap((k) => {
      const a = (k * 2 * PI) / 3;
      return [piece(new THREE.TorusGeometry(0.17, 0.02, 4, 12, 1.35).rotateZ(a), 0xf2f2ee, [0, 2.65, 0.065]), piece(new THREE.ConeGeometry(0.055, 0.1, 3).rotateZ(a - PI), 0xf2f2ee, [cos(a - 0.12) * 0.17, 2.65 + sin(a - 0.12) * 0.17, 0.07])];
    }),
  ]),
  busStop: () => joined([
    piece(pipe(3.1, 0.035), 0x4d6a5f, [0, 1.55, 0]), piece(box(0.52, 0.42, 0.03), 0xe3c033, [0, 2.86, 0.03]), piece(box(0.44, 0.1, 0.005), 0x2b2b28, [0, 2.95, 0.048]),
    piece(box(0.3, 0.42, 0.02), 0xe9e8e2, [0, 1.6, 0.04]), ...[0, 1, 2, 3].map((i) => piece(box(0.22, 0.02, 0.004), 0x77776f, [0, 1.73 - i * 0.08, 0.052])),
  ]),
  busShelter: () => joined([
    ...[-1.75, 1.75].flatMap((x) => [piece(box(0.08, 2.5, 0.08), 0x6f7674, [x, 1.25, -0.2]), piece(box(0.05, 0.05, 1.5), 0x6f7674, [x, 2.42, 0.5])]),
    piece(box(3.8, 0.07, 1.8), 0x8b908d, [0, 2.52, 0.55], [-0.06, 0, 0]), piece(box(3.8, 0.16, 0.05), 0x596360, [0, 2.5, 1.45]),
    piece(box(3.4, 1.7, 0.03), 0x9fb0b2, [0, 1.25, -0.22]), piece(box(3.4, 0.06, 0.05), 0x6f7674, [0, 0.4, -0.21]), piece(box(3.4, 0.06, 0.05), 0x6f7674, [0, 2.1, -0.21]),
    piece(box(0.9, 1.4, 0.05), 0xd8d6cb, [-1.1, 1.3, -0.18]), piece(box(1.9, 0.05, 0.36), 0x59605c, [0.6, 0.48, 0.05]), ...[-0.2, 1.4].map((x) => piece(box(0.05, 0.48, 0.3), 0x59605c, [x, 0.24, 0.05])),
  ]),
  booth: () => {
    const [w, d] = FIXTURES.booth.size;
    const h = 2.6;
    const blue = (k: number) => new THREE.Color(PALETTE.booth).multiplyScalar(k);
    // Pressed sheet metal: a shallow rib every hand's width, each panel faded a little differently.
    const ribs = (length: number, place: (along: number) => [number, number, number], turn: number) =>
      Array.from({ length: Math.round(length / 0.16) - 1 }, (_, i) => piece(box(0.05, h - 0.3, 0.03), blue(0.88 + positionHash(i, turn + 2) * 0.2), place((i + 1) * 0.16 - length / 2), [0, turn, 0]));
    return joined([
      piece(box(w - 0.02, h - 0.12, d - 0.02), blue(0.92), [0, 0.12 + (h - 0.12) / 2, 0]), piece(box(w + 0.06, 0.14, d + 0.06), 0x77756d, [0, 0.07, 0]),
      ...ribs(w, (a) => [a, h / 2 + 0.05, -d / 2], 0), ...ribs(d, (a) => [w / 2, h / 2 + 0.05, a], PI / 2),
      ...[-1, 1].flatMap((x) => [-1, 1].map((z) => piece(box(0.09, h, 0.09), blue(0.7), [(x * w) / 2, h / 2, (z * d) / 2]))),
      // Pale roof that sheds the rain backwards, with a gutter.
      piece(box(w + 0.36, 0.09, d + 0.4), 0xdfe0db, [0, h + 0.1, 0], [-0.035, 0, 0]), piece(box(w + 0.36, 0.1, 0.06), 0x9fa4a4, [0, h + 0.02, -d / 2 - 0.2]),
      // Awning over the counter and the arms that hold it up.
      piece(box(w - 0.3, 0.035, 1.35), blue(1.15), [-0.05, h - 0.2, d / 2 + 0.62], [0.17, 0, 0]), piece(box(w - 0.3, 0.17, 0.02), 0xe8e6dc, [-0.05, h - 0.4, d / 2 + 1.28]),
      ...[-1.9, 1.8].map((x) => piece(pipe(1.3, 0.018, 6), 0x8f979b, [x, h - 0.52, d / 2 + 0.58], [PI / 2 - 0.38, 0, 0])),
      // Door on the side, air conditioner and gas bottles behind.
      piece(box(0.04, 2, 0.82), blue(0.72), [-w / 2 - 0.01, 1.14, -0.3]), piece(box(0.05, 0.05, 0.14), 0xb9bdbd, [-w / 2 - 0.05, 1.1, 0]),
      piece(box(0.8, 0.55, 0.3), 0xcfcdc3, [1.1, 1.9, -d / 2 - 0.16]), piece(new THREE.CylinderGeometry(0.21, 0.21, 0.02, 18), 0x34383a, [1.02, 1.9, -d / 2 - 0.32], [PI / 2, 0, 0]),
      ...[-1.5, -1.08].flatMap((x) => [piece(new THREE.CylinderGeometry(0.17, 0.17, 1.1, 14), 0x8d9290, [x, 0.7, -d / 2 - 0.22]), piece(new THREE.SphereGeometry(0.17, 14, 6, 0, PI * 2, 0, PI / 2), 0x8d9290, [x, 1.25, -d / 2 - 0.22]), piece(pipe(0.12, 0.05), 0x5c6060, [x, 1.46, -d / 2 - 0.22])]),
      // Kitchen flue.
      piece(pipe(0.9, 0.1, 12), 0xa7abab, [1.3, h + 0.5, -0.5]), piece(new THREE.ConeGeometry(0.18, 0.14, 12), 0x8d9191, [1.3, h + 1, -0.5]),
    ]);
  },
  roadblock: () => {
    const profile = new THREE.Shape([[-0.3, 0], [0.3, 0], [0.3, 0.1], [0.12, 0.35], [0.08, 0.85], [-0.08, 0.85], [-0.12, 0.35], [-0.3, 0.1]].map(([x, y]) => new THREE.Vector2(x, y)));
    const body = new THREE.ExtrudeGeometry(profile, { depth: 2, bevelEnabled: false }).translate(0, 0, -1).rotateY(PI / 2);
    return joined([piece(body, 0xd6d2c8, [0, 0, 0]), ...[-0.65, 0, 0.65].map((x) => piece(box(0.3, 0.16, 0.2), RED, [x, 0.72, 0]))]);
  },
};

export function buildFixtures(map: GameMap): THREE.Object3D[] {
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05 });
  const byKind = Map.groupBy(map.fixtures, (f) => f.kind);
  return [...byKind].flatMap(([kind, list]) => isElsewhere(kind) ? [] :
    instanced(MODELS[kind](), paint, list.map(({ at: [x, z], yaw }): Spot => ({ x, y: 0, z, yaw }))));
}

/** Rubber safety floor of playgrounds and raised kerbs around traffic islands. */
export function buildSurfaces(map: GameMap): THREE.Object3D[] {
  const objects: THREE.Object3D[] = [];
  const flecks = canvasTexture(256, (c) => {
    c.fillStyle = '#fff';
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) {
      const tone = 150 + Math.floor(positionHash(i, 3) * 105);
      c.fillStyle = `rgb(${tone} ${tone} ${tone})`;
      c.fillRect(positionHash(i, 1) * 256, positionHash(i, 2) * 256, 1.6, 1.6);
    }
  });
  flecks.wrapS = flecks.wrapT = THREE.RepeatWrapping;
  flecks.repeat.set(0.5, 0.5);
  const rubber = new THREE.MeshStandardMaterial({ color: PALETTE.rubber, roughness: 0.95, map: flecks });
  for (const area of map.areas) {
    if (area.kind !== 'playground') continue;
    const shape = new THREE.Shape(area.polygon.map(([x, z]) => new THREE.Vector2(x, -z)));
    const floor = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-PI / 2).translate(0, 0.02, 0), rubber);
    floor.receiveShadow = true;
    objects.push(floor);
  }
  return objects;
}
