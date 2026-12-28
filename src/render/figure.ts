import * as THREE from 'three';
import { BONES, JOINTS, type BoneName, type Outfit } from '../config/people.ts';
import { melt, weave, type Limb, type P } from './melt.ts';

/** The shapes of one kind of person, shared by everyone who looks like that. */
export interface Figure {
  meshes: readonly { geometry: THREE.BufferGeometry; material: THREE.Material; /** Hidden while the hands hold something. */ hand?: 'right' | 'left' }[];
  dispose(): void;
}

const bone = (name: BoneName) => BONES.indexOf(name);
const J = JOINTS;
const mirror = ([x, y, z]: P): P => [-x, y, z];
const along = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const plus = ([x, y, z]: P, dx: number, dy: number, dz: number): P => [x + dx, y + dy, z + dz];
/** The same limbs on the other side of the body. */
const other = (limbs: readonly Limb[]): Limb[] => limbs.map(([a, b, r0, r1, n = 0]) => [mirror(a), mirror(b), r0, r1, BONES.indexOf(BONES[n]!.replace(/R$/, 'L') as BoneName)]);
const both = (limbs: readonly Limb[]): Limb[] => [...limbs, ...other(limbs)];

/** Smooth repeatable noise, about -1 to 1. */
const noise = (x: number, y: number, z: number) =>
  (Math.sin(x * 1.7 + Math.sin(y * 2.3 + z) * 1.3) + Math.sin(y * 1.9 - z * 1.4 + Math.sin(x * 2.1) * 1.1) + Math.sin(z * 2.2 + x * 0.7 + Math.sin(y * 1.3) * 1.7)) / 3;

const [CHEST, HEAD, PELVIS] = [bone('chest'), bone('head'), bone('pelvis')];

const TOP: readonly Limb[] = [
  ...both([
    [[0.07, 1.0, 0.004], [0.072, 1.13, 0], 0.112, 0.108, PELVIS],
    [[0.072, 1.15, 0], [0.098, 1.35, 0.002], 0.107, 0.116, CHEST],
    [[0.03, 1.4, 0.02], [0.165, 1.42, 0.014], 0.092, 0.07, CHEST],
    [plus(J.shoulder, -0.01, -0.012, 0), J.elbow, 0.069, 0.052, bone('upperArmR')],
    [J.elbow, along(J.elbow, J.wrist, 0.9), 0.052, 0.04, bone('foreArmR')],
    [along(J.elbow, J.wrist, 0.86), along(J.elbow, J.wrist, 0.93), 0.043, 0.041, bone('foreArmR')],
  ]),
  // The band at the bottom.
  ...both([[[0.055, 0.985, 0.004], [0.075, 0.985, 0.004], 0.114, 0.114, PELVIS]]),
  [[0, 1.44, 0.014], [0, 1.5, 0.01], 0.075, 0.066, CHEST],
];
const HOOD: readonly Limb[] = [
  ...both([
    [[0, 1.475, 0.098], [0.055, 1.488, 0.075], 0.043, 0.04, CHEST],
    [[0.055, 1.488, 0.075], [0.085, 1.498, 0.02], 0.038, 0.031, CHEST],
    [[0.085, 1.498, 0.02], [0.05, 1.462, -0.066], 0.028, 0.02, CHEST],
  ]),
  [[-0.035, 1.41, 0.108], [0.035, 1.41, 0.108], 0.036, 0.036, CHEST],
];
const LEGS: readonly Limb[] = both([
  [[0.03, 1.0, 0.002], [0.06, 0.95, 0.006], 0.104, 0.112, PELVIS],
  [[0.068, 0.9, 0.026], [0.072, 0.87, 0.024], 0.096, 0.09, PELVIS],
  [plus(J.hip, 0.004, -0.05, 0), J.knee, 0.09, 0.06, bone('thighR')],
  [J.knee, along(J.knee, J.ankle, 0.35), 0.06, 0.062, bone('shinR')],
  [along(J.knee, J.ankle, 0.35), along(J.knee, J.ankle, 0.92), 0.062, 0.054, bone('shinR')],
]);
const SHOES: readonly Limb[] = both([
  [plus(J.ankle, 0, -0.035, 0.028), plus(J.toe, 0, 0, 0), 0.044, 0.041, bone('footR')],
  [plus(J.ankle, 0, 0.008, 0), plus(J.toe, -0.004, 0.006, 0.05), 0.042, 0.036, bone('footR')],
  [plus(J.toe, 0.012, -0.002, 0.03), plus(J.toe, 0.006, -0.004, -0.012), 0.04, 0.034, bone('footR')],
]);
/** Right hand hanging loose, along the forearm. */
const HAND: readonly Limb[] = (() => {
  const n = bone('foreArmR');
  const [w, e] = [J.wrist, J.elbow];
  const l = Math.hypot(w[0] - e[0], w[1] - e[1]);
  const d: P = [(w[0] - e[0]) / l, (w[1] - e[1]) / l, 0];
  /** Down along the hand, forwards towards the thumb, and out to the back of the hand. */
  const at = (down: number, front: number, out = 0): P => [w[0] + d[0] * down - d[1] * out, w[1] + d[1] * down + d[0] * out, w[2] - front];
  return [
    [at(-0.03, 0), at(0.03, 0.002), 0.027, 0.03, n],
    [at(0.03, -0.018), at(0.075, -0.024), 0.021, 0.018, n],
    [at(0.03, 0.016), at(0.075, 0.022), 0.022, 0.018, n],
    ...[-0.03, -0.0105, 0.009, 0.028].flatMap((f, i): Limb[] => {
      const long = [0.03, 0.038, 0.042, 0.037][i]!;
      return [[at(0.078, f), at(0.078 + long, f, -0.012), 0.0108, 0.0098, n], [at(0.078 + long, f, -0.012), at(0.074 + long * 1.7, f, -0.034), 0.0098, 0.0085, n]];
    }),
    [at(0.012, 0.022), at(0.055, 0.046, -0.012), 0.016, 0.012, n],
    [at(0.055, 0.046, -0.012), at(0.088, 0.047, -0.024), 0.0115, 0.0095, n],
  ];
})();
const SKULL: readonly Limb[] = [
  [[0, 1.662, 0.024], [0, 1.67, -0.02], 0.087, 0.081, HEAD],
  [[0, 1.625, -0.02], [0, 1.603, -0.034], 0.07, 0.058, HEAD],
];
const FACE: readonly Limb[] = [
  ...SKULL,
  ...both([
    [[0.026, 1.592, -0.022], [0.012, 1.566, -0.062], 0.04, 0.026, HEAD],
    [[0.04, 1.628, -0.062], [0.045, 1.622, -0.04], 0.022, 0.024, HEAD],
    [[0.012, 1.668, -0.098], [0.042, 1.67, -0.078], 0.0105, 0.0105, HEAD],
    [[0.084, 1.648, 0.012], [0.09, 1.622, 0.006], 0.0125, 0.0085, HEAD],
  ]),
  [[0, 1.655, -0.098], [0, 1.618, -0.115], 0.0085, 0.0125, HEAD],
  ...both([[[0, 1.614, -0.104], [0.012, 1.614, -0.101], 0.009, 0.0085, HEAD]]),
  [[-0.016, 1.59, -0.086], [0.016, 1.59, -0.086], 0.0125, 0.0125, HEAD],
  [[0, 1.45, 0.018], [0, 1.58, 0.01], 0.058, 0.055, HEAD],
];

/** Folds bunch up where cloth bends: elbows, waist, knees and ankles. */
function folds(places: readonly P[], strength: number) {
  return (x: number, y: number, z: number) => {
    let near = 0.18;
    for (const [px, py, pz] of places) near = Math.max(near, Math.exp(-((Math.abs(x) - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2) / 0.012));
    return Math.sin(y * 105 + Math.sin(x * 26 + z * 19) * 2.4 + Math.sin(y * 13) * 3) * Math.sin(x * 21 + z * 27 + y * 9) * strength * near;
  };
}

export function buildFigure(outfit: Outfit): Figure {
  const { detail, rotten } = outfit;
  const blood = new THREE.Color(0x3a0504);
  /** Paints one colour with wear, and with stains on the rotten. */
  const paint = (hex: number, wear: number, worn?: (x: number, y: number, z: number) => number) => {
    const base = new THREE.Color(hex);
    const c = new THREE.Color();
    return (x: number, y: number, z: number): P => {
      const shade = 1 + noise(x * 9, y * 9, z * 9) * wear + (worn?.(x, y, z) ?? 0);
      c.copy(base).multiplyScalar(Math.max(0.15, shade));
      if (rotten) {
        const stain = noise(x * 11 + 4, y * 8, z * 11) + noise(x * 31, y * 27, z * 30) * 0.35;
        c.lerp(blood, THREE.MathUtils.smoothstep(stain, 0.32, 0.55) * 0.85).multiplyScalar(0.8 + 0.2 * noise(x * 22, y * 19, z * 25));
      }
      return [c.r, c.g, c.b];
    };
  };
  const cloth = (roughness: number, bumpScale: number) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness, bumpMap: weave(), bumpScale, envMapIntensity: 0.8 });
  const bend = 0.022;

  const bulk = outfit.bulk ?? 0;
  const belly: readonly Limb[] = outfit.belly ? [[[0, 1.08, -0.055], [0, 1.2, -0.045], outfit.belly, outfit.belly * 0.85, CHEST]] : [];
  const topFolds = folds([J.elbow, [0.1, 1.06, 0], [0.18, 1.36, 0], J.wrist], 0.0052);
  const holes = (x: number, y: number, z: number) => (rotten ? Math.max(0, noise(x * 16, y * 13 + 7, z * 15) - 0.52) * 0.05 : 0);
  const top = melt([...TOP, ...(outfit.hood ? HOOD : []), ...belly], {
    step: detail, soft: 0.034 + (belly.length ? 0.04 : 0), bend,
    shape: (d, x, y, z) => Math.max(d - bulk * Math.min(1, Math.max(0.35, (1.5 - y) * 8)) * (1 - 0.72 * THREE.MathUtils.smoothstep(Math.abs(x), 0.2, 0.34)) + topFolds(x, y, z) + holes(x, y, z), 0.95 - y, y - (outfit.hood ? 2 : 1.515)),
    paint: paint(outfit.top, 0.1, (x, y) => (y < 1.0 && Math.abs(x) < 0.25 ? -0.16 : 0)),
  });
  const legFolds = folds([J.knee, [0.1, 0.14, 0], [0.05, 0.88, -0.08]], 0.0055);
  const legs = melt(LEGS, {
    step: detail, soft: 0.03, bend,
    shape: (d, x, y, z) => Math.max(d - bulk * 0.75 + legFolds(x, y, z) + holes(x, y, z), 0.085 - y),
    // Denim fades on the front of the thighs and stays dark along the seams.
    paint: paint(outfit.legs, 0.13, (x, y, z) => (z < -0.02 ? 0.32 * Math.exp(-((y - 0.7) ** 2) / 0.03) : 0) - (Math.abs(z) < 0.007 && Math.abs(x) > 0.13 ? 0.3 : 0)),
  });
  const shoes = melt(SHOES, { step: Math.max(0.0075, detail * 0.55), soft: 0.016, bend, shape: (d, _x, y) => Math.max(d, 0.022 - y), paint: paint(outfit.shoes, 0.08) });
  const soles = melt(SHOES, { step: Math.max(0.0085, detail * 0.55), soft: 0.02, bend, shape: (d, _x, y) => Math.max(d - 0.0045, y - 0.026, 0.001 - y), paint: paint(outfit.soles, 0.12) });

  const skinPaint = paint(outfit.skin, 0.05);
  const headStep = Math.max(0.0058, detail * 0.48);
  const face = melt(FACE, {
    step: headStep, soft: 0.018, bend: 0.03,
    // Hollows for the eyes, deeper once rotten.
    shape: (d, x, y, z) => d + Math.exp(-(((Math.abs(x) - 0.031) ** 2) / 0.00022 + ((y - 1.647) ** 2) / 0.00012 + ((z + 0.09) ** 2) / 0.0012)) * (rotten ? 0.017 : 0.009),
    paint: (x, y, z) => {
      const [r, g, b] = skinPaint(x, y, z);
      if (z > -0.05) return [r, g, b];
      const eye = Math.hypot((Math.abs(x) - 0.031) / 0.0155, (y - 1.647) / (rotten ? 0.0095 : 0.0068));
      const iris = Math.hypot(Math.abs(x) - 0.031, y - 1.647);
      if (eye < 1) return iris < 0.0055 && !rotten ? [0.02, 0.013, 0.01] : rotten ? [0.62, 0.58, 0.42] : [0.6, 0.56, 0.52];
      if (Math.abs(x) < (rotten ? 0.026 : 0.022) && Math.abs(y - 1.588) < (rotten ? 0.0095 : 0.0028)) return rotten ? [0.035, 0.004, 0.004] : [r * 0.4, g * 0.26, b * 0.25];
      const brow = Math.abs(x) > 0.014 && Math.abs(x) < 0.048 && Math.abs(y - 1.668 - (0.03 - Math.abs(Math.abs(x) - 0.03)) * 0.1) < 0.0055;
      const shade = brow && !rotten ? 0.18 : 1 - (rotten ? 0.75 : 0.3) * Math.exp(-(((eye - 1) * 1.3) ** 2));
      const beard = !rotten && y < 1.612 ? 0.72 : 1;
      return [r * shade * beard, g * shade * beard, b * shade * beard];
    },
  });
  const hair = melt(SKULL, {
    step: headStep, soft: 0.02, bend: 0.03,
    shape: (d, x, y, z) => {
      const thick = 0.0085 + Math.max(0, y - 1.7) * 0.09;
      const strands = noise(x * 95, y * 40, z * 95) * 0.0042 + noise(x * 30, y * 20, z * 34) * 0.0035;
      // Forehead above, then down in front of the ears and round to the nape.
      const front = y > 1.7 ? -0.078 : y > 1.655 ? -0.078 + ((1.7 - y) / 0.045) * 0.052 : -0.026 + ((1.655 - y) / 0.07) * 0.075;
      const line = Math.max(front + noise(x * 70, y * 50, 0) * 0.004 - z, 1.578 + noise(x * 60, 0, z * 60) * 0.004 - y);
      return Math.max(d - thick - strands, line, rotten ? noise(x * 28 + 2, y * 24, z * 28) * 0.03 - 0.006 : -1);
    },
    paint: (x, y, z) => {
      const c = new THREE.Color(outfit.hair).multiplyScalar(0.75 + 0.5 * Math.abs(noise(x * 120, y * 30, z * 120)));
      return [c.r, c.g, c.b];
    },
  });
  const handPaint = paint(outfit.gloves ?? outfit.skin, 0.06);
  const handOptions = { step: Math.max(0.0042, detail * 0.4), soft: 0.01, bend, paint: handPaint };
  const bare = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rotten ? 0.72 : 0.62, envMapIntensity: 0.8 });
  const [fabric, denim, leather] = [cloth(0.94, 1.3), cloth(0.9, 1.6), cloth(0.7, 0.4)];
  const meshes: Figure['meshes'] = [
    { geometry: top, material: fabric },
    { geometry: legs, material: denim },
    { geometry: shoes, material: leather },
    { geometry: soles, material: leather },
    { geometry: face, material: bare },
    { geometry: hair, material: leather },
    { geometry: melt(HAND, handOptions), material: outfit.gloves === null ? bare : fabric, hand: 'right' },
    { geometry: melt(other(HAND), handOptions), material: outfit.gloves === null ? bare : fabric, hand: 'left' },
  ];
  return {
    meshes,
    dispose() {
      for (const { geometry, material } of meshes) {
        geometry.dispose();
        material.dispose();
      }
    },
  };
}
