import * as THREE from 'three';
import { FIXTURES } from '../config/fixtures.ts';
import { positionHash } from '../map/geometry.ts';
import type { GameMap, Shopfront, ShopKind } from '../map/types.ts';
import { canvasTexture } from './canvasTextures.ts';
import { box, joined, piece, pipe } from './parts.ts';
import { signTexture } from './textTexture.ts';

const { PI } = Math;
const BROWN = 0x3f2c1f;
const STEEL = 0x8f979b;

interface Opening { x: number; y: number; w: number; h: number }
interface Front {
  solids: THREE.BufferGeometry[];
  /** Panes that show the inside of the shop behind the glass. */
  panes: Opening[];
  sign: { x: number; y: number; z?: number; w: number; h: number; ground: string; ink: string };
}

/** Frame around an opening, standing slightly proud of the wall, with a dark reveal and a sill. */
function frame({ x, y, w, h }: Opening, color: number, mullions = 1, sill = true): THREE.BufferGeometry[] {
  const t = 0.07;
  const parts = [
    piece(box(w + t * 2, t, 0.1), color, [x, y + h / 2 + t / 2, 0.05]), piece(box(w + t * 2, t, 0.1), color, [x, y - h / 2 - t / 2, 0.05]),
    ...[-1, 1].map((s) => piece(box(t, h, 0.1), color, [x + s * (w / 2 + t / 2), y, 0.05])),
  ];
  for (let i = 1; i <= mullions; i++) parts.push(piece(box(0.045, h, 0.07), color, [x - w / 2 + (w * i) / (mullions + 1), y, 0.045]));
  if (sill) parts.push(piece(box(w + 0.3, 0.05, 0.2), 0xb9b2a2, [x, y - h / 2 - t - 0.02, 0.1]));
  return parts;
}

const bars = ({ x, y, w, h }: Opening, color: number, gap = 0.11): THREE.BufferGeometry[] => [
  ...Array.from({ length: Math.round(w / gap) - 1 }, (_, i) => piece(box(0.014, h, 0.014), color, [x - w / 2 + (i + 1) * (w / Math.round(w / gap)), y, 0.11])),
  ...[-0.42, 0, 0.42].map((k) => piece(box(w, 0.02, 0.02), color, [x, y + k * h, 0.11])),
];
const posters = (x: number, y: number, list: readonly (readonly [number, number, number, number, number])[]) =>
  list.map(([dx, dy, w, h, c]) => piece(box(w, h, 0.006), c, [x + dx, y + dy, 0.075]));
const crate = (x: number, y: number, z: number, color: number, fill: number, turn = 0) => {
  const wall = (dx: number, dz: number, w: number, d: number) => {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    return [0.03, 0.115, 0.2].map((dy) => piece(box(w, 0.05, d), color, [x + dx * c + dz * s, y + dy + 0.02, z - dx * s + dz * c], [0, turn, 0]));
  };
  const goods = Array.from({ length: 24 }, (_, i) => {
    const [a, b] = [((i % 6) / 5 - 0.5) * 0.44, (Math.floor(i / 6) / 3 - 0.5) * 0.24];
    const tone = new THREE.Color(fill).multiplyScalar(0.75 + positionHash(x + i, z) * 0.5);
    return piece(new THREE.SphereGeometry(0.048, 7, 5), tone, [x + a * Math.cos(turn) + b * Math.sin(turn), y + 0.2 + positionHash(i, x) * 0.035, z - a * Math.sin(turn) + b * Math.cos(turn)]);
  });
  return [...wall(0, 0.18, 0.56, 0.02), ...wall(0, -0.18, 0.56, 0.02), ...wall(0.28, 0, 0.02, 0.36), ...wall(-0.28, 0, 0.02, 0.36), piece(box(0.54, 0.02, 0.34), color, [x, y + 0.02, z], [0, turn, 0]), ...goods];
};
const table = (x: number, z: number, w = 1.5) => [
  piece(box(w, 0.05, 0.62), 0x51392a, [x, 0.74, z]),
  ...[-1, 1].flatMap((s) => [-0.22, 0.22].map((d) => piece(box(0.06, 0.72, 0.06), 0x33251c, [x + s * (w / 2 - 0.1), 0.36, z + d]))),
];
const seat = (x: number, z: number, turn: number, color: number) => {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const put = (g: THREE.BufferGeometry, dx: number, y: number, dz: number, tilt = 0) => piece(g, color, [x + dx * c + dz * s, y, z - dx * s + dz * c], [tilt, turn, 0]);
  return [
    put(box(0.42, 0.03, 0.42), 0, 0.44, 0), put(box(0.42, 0.42, 0.025), 0, 0.7, -0.21),
    ...[-0.18, 0.18].flatMap((a) => [-0.18, 0.18].map((b) => put(pipe(0.44, 0.014, 6), a, 0.22, b))),
  ];
};
const cooler = (x: number, y: number) => [
  piece(box(0.86, 0.6, 0.32), 0xc9c6bb, [x, y, 0.22]), piece(new THREE.CylinderGeometry(0.24, 0.24, 0.02, 20), 0x2b2e2f, [x - 0.12, y, 0.385], [PI / 2, 0, 0]),
  ...[0.07, 0.14, 0.21].map((r) => piece(new THREE.TorusGeometry(r, 0.006, 4, 20), 0xaeaca3, [x - 0.12, y, 0.4])),
  piece(pipe(2.2, 0.018, 6), 0xbab6a8, [x + 0.36, y - 1.1, 0.03]),
  ...[-0.3, 0.3].map((d) => piece(box(0.04, 0.05, 0.4), 0x77756c, [x + d, y - 0.33, 0.2])),
];

/** Three real-looking fronts. Distances are metres on the wall; x runs to the right as seen from the street. */
const FRONTS: Record<ShopKind, (w: number) => Front> = {
  // White rendered wall with separate brown windows, a barred steel door and a glass door, after the street photos.
  grocery: () => {
    const wins: Opening[] = [{ x: -4.2, y: 1.5, w: 1.45, h: 1.35 }, { x: -1.3, y: 1.45, w: 1.5, h: 1.45 }, { x: 3.3, y: 1.4, w: 2, h: 1.55 }];
    const steel: Opening = { x: 0.15, y: 1.08, w: 0.92, h: 2.1 };
    const glass: Opening = { x: 1.62, y: 1.08, w: 0.9, h: 2.1 };
    return {
      panes: [...wins, steel, glass],
      sign: { x: -0.1, y: 2.72, w: 3.5, h: 0.62, ground: '#f4f3ec', ink: '#1c6b3a' },
      solids: [
        ...wins.flatMap((o) => frame(o, BROWN)), ...bars(wins[1]!, 0x4a4038), ...bars(wins[0]!, 0x4a4038),
        ...frame(steel, 0x6f8390, 0, false), ...bars(steel, 0x7f929e, 0.1), piece(box(0.92, 0.75, 0.03), 0x6f8390, [0.15, 0.42, 0.09]),
        ...frame(glass, 0x23282b, 0, false), piece(box(0.03, 0.5, 0.05), STEEL, [1.28, 1.1, 0.12]),
        ...posters(3.3, 1.4, [[-0.7, 0.35, 0.42, 0.58, 0x8d2f2b], [-0.2, 0.42, 0.4, 0.5, 0xc7b45c], [0.62, 0.3, 0.55, 0.7, 0x9c4a35], [0.05, -0.4, 0.3, 0.4, 0xd9d5c6]]),
        ...posters(1.62, 1.35, [[-0.15, 0.3, 0.26, 0.36, 0xd8d4c4], [0.17, 0.05, 0.22, 0.3, 0x3c6d8c], [-0.1, -0.2, 0.24, 0.2, 0xc7a43c]]),
        // The signboard's red ends, its box and two lamps above it.
        piece(box(3.6, 0.68, 0.12), 0xd3d0c6, [-0.1, 2.72, 0.08]), ...[-1, 1].map((s) => piece(box(0.82, 0.62, 0.01), 0x9c211d, [-0.1 + s * 1.34, 2.72, 0.146])),
        ...table(-4, 0.75, 1.7), piece(box(1.7, 0.05, 0.28), 0x51392a, [-4, 0.45, 1.35]), ...[-0.7, 0.7].map((d) => piece(box(0.06, 0.43, 0.24), 0x33251c, [-4 + d, 0.22, 1.35])),
        piece(new THREE.CylinderGeometry(0.24, 0.17, 0.42, 14), 0x8e5238, [-2.5, 0.21, 0.4]),
        ...crate(2.7, 0.5, 0.5, 0x5d4a86, 0xb8452c), ...crate(3.32, 0.5, 0.5, 0x3e6b48, 0xc98d2e), ...crate(3.94, 0.5, 0.5, 0x5d4a86, 0x6f8a3a),
        ...crate(2.7, 0.02, 0.85, 0x3e6b48, 0x8b6b45), ...crate(3.32, 0.02, 0.85, 0x5d4a86, 0xb5a24a), ...crate(3.94, 0.02, 0.85, 0x343638, 0x7b3b52),
        piece(box(1.95, 0.05, 0.42), 0x6a5a44, [3.32, 0.46, 0.5]), ...[-0.9, 0.9].map((d) => piece(box(0.05, 0.46, 0.38), 0x4d4133, [3.32 + d, 0.23, 0.5])),
        piece(new THREE.CylinderGeometry(0.05, 0.05, 2.9, 10), 0xc9c4b4, [5.25, 1.5, 0.07]),
      ],
    };
  },
  // Serving window under a half-raised red shutter, drinks fridge and ice-cream chest outside.
  kiosk: (w) => {
    const hatch: Opening = { x: -0.7, y: 1.68, w: 2.3, h: 1.25 };
    const door: Opening = { x: 1.45, y: 1.06, w: 0.9, h: 2.06 };
    const red = 0x7f2420;
    return {
      panes: [hatch, door],
      // On the front edge of the roof over the entrance, where it can be read from the lane.
      sign: { x: 0, y: 3.12, z: FIXTURES.terrace.size[1] + 0.32, w: w * 0.72, h: 0.56, ground: '#1d3f6e', ink: '#f3f0e4' },
      solids: [
        ...frame(hatch, STEEL, 0, false), ...frame(door, 0x3a3f42, 0, false),
        ...Array.from({ length: 6 }, (_, i) => piece(box(2.3, 0.065, 0.03), new THREE.Color(red).multiplyScalar(i % 2 ? 0.8 : 1), [-0.7, 2.27 - i * 0.07, 0.09])),
        piece(box(2.55, 0.24, 0.24), red, [-0.7, 2.44, 0.12]), piece(box(2.6, 0.06, 0.48), 0x9a9b98, [-0.7, 1.02, 0.24]),
        piece(box(2.3, 0.95, 0.02), 0xb9ae98, [-0.7, 0.5, 0.02]),
        ...Array.from({ length: 9 }, (_, i) => piece(box(0.16, 0.2, 0.09), [0xa83c2f, 0xc79c33, 0x41724a, 0x365f8c, 0xb06a2c][i % 5]!, [-1.65 + i * 0.235, 1.15, 0.12])),
        piece(box(w * 0.74, 0.62, 0.06), 0xd3d0c6, [0, 3.12, FIXTURES.terrace.size[1] + 0.28]), ...[-1.4, 1.4].map((x) => piece(box(0.05, 0.4, 0.05), STEEL, [x, 2.95, FIXTURES.terrace.size[1] + 0.22])),
        // Fridge, chest and the board with prices.
        piece(box(0.72, 1.92, 0.66), 0x8a2622, [2.75, 0.98, 0.4]), piece(box(0.6, 1.45, 0.02), 0x20292d, [2.75, 0.95, 0.735]),
        ...[0.45, 0.8, 1.15, 1.5].flatMap((y) => Array.from({ length: 6 }, (_, i) => piece(new THREE.CylinderGeometry(0.036, 0.036, 0.2, 8), [0x7d1d1a, 0x2d5f36, 0xb9772b, 0x9fb4bd][(i + Math.round(y * 4)) % 4]!, [2.52 + i * 0.092, y, 0.748]))),
        piece(box(1.25, 0.8, 0.62), 0xcfd2d0, [-3, 0.44, 0.42]), piece(box(1.18, 0.03, 0.56), 0x58727d, [-3, 0.855, 0.42]), piece(box(1.27, 0.22, 0.01), 0x2c5a86, [-3, 0.55, 0.735]),
        ...posters(-2.55, 1.75, [[0, 0, 0.5, 0.75, 0x23282a], [0, 0.22, 0.4, 0.09, 0xd8d0b2], [-0.03, 0, 0.32, 0.04, 0xaaa58f], [0, -0.12, 0.38, 0.04, 0xaaa58f], [-0.05, -0.24, 0.28, 0.04, 0xaaa58f]]),
        ...seat(-1.5, 1.5, 0.4, 0xc9c7bf), ...seat(-0.5, 1.75, -0.3, 0xc9c7bf), ...seat(0.3, 1.45, 0.1, 0x7c8f86),
        // On the gable above: air conditioner, louvre and the pipes beside them.
        ...cooler(-1.3, 3.95), piece(box(0.62, 0.62, 0.05), 0x4a3b30, [0.3, 4.95, 0.03]), ...[0, 1, 2, 3, 4].map((i) => piece(box(0.54, 0.035, 0.05), 0x7a6552, [0.3, 4.74 + i * 0.105, 0.07], [0.5, 0, 0])),
        piece(box(0.75, 0.55, 0.04), 0x9d9a8d, [0.55, 3.85, 0.03]), piece(pipe(6.5, 0.014, 6), 0x6d6a61, [0.5, 3.45, 0.04], [0, 0, PI / 2]), piece(pipe(3.4, 0.035), 0xc4bda9, [4.35, 1.7, 0.06]),
      ],
    };
  },
  // Falafel booth: a wide hatch with a steel counter, tubs of salad, sauce bottles and a price board.
  falafel: (w) => {
    const hatch: Opening = { x: -0.45, y: 1.62, w: 2.7, h: 1.12 };
    return {
      panes: [hatch],
      sign: { x: 0, y: 3.08, z: 0.13, w: w * 0.8, h: 0.62, ground: '#f3c53a', ink: '#8c1f1b' },
      solids: [
        ...frame(hatch, STEEL, 0, false), piece(box(2.95, 0.05, 0.5), 0xb4b9ba, [-0.45, 1.02, 0.25]), piece(box(2.95, 0.1, 0.02), 0x9ba1a3, [-0.45, 0.96, 0.5]),
        piece(box(w * 0.8 + 0.12, 0.72, 0.1), 0xd3d0c6, [0, 3.08, 0.07]), ...[-1.4, 1.4].map((x) => piece(box(0.05, 0.45, 0.05), STEEL, [x, 2.8, 0.04])),
        // Salads in steel tubs behind a low glass, then tahini, hot sauce and a pile of pitas.
        ...[0xb8432c, 0x6f9440, 0x7a2f55, 0xd9c98f, 0xc98d2e, 0x8fa857].flatMap((c, i) => [
          piece(box(0.24, 0.1, 0.3), 0xa9afb0, [-1.55 + i * 0.27, 1.09, 0.24]), piece(new THREE.SphereGeometry(0.105, 10, 5, 0, PI * 2, 0, PI / 2).scale(1, 0.5, 1.2), c, [-1.55 + i * 0.27, 1.14, 0.24]),
        ]),
        ...[0xe9e2cf, 0xe9e2cf, 0xa32a1e, 0x4d7a33].flatMap((c, i) => [piece(new THREE.CylinderGeometry(0.035, 0.04, 0.2, 10), c, [0.2 + i * 0.1, 1.15, 0.33]), piece(new THREE.ConeGeometry(0.03, 0.07, 8), 0xf0ede4, [0.2 + i * 0.1, 1.285, 0.33])]),
        ...Array.from({ length: 6 }, (_, i) => piece(new THREE.CylinderGeometry(0.095, 0.095, 0.022, 14), i % 2 ? 0xd9b98a : 0xcfa974, [0.74 + (i % 2) * 0.02, 1.06 + i * 0.024, 0.2])),
        piece(box(0.16, 0.12, 0.12), 0x8a8f90, [-1.72, 1.1, 0.42]), piece(box(0.12, 0.03, 0.1), 0xf0eee6, [-1.72, 1.17, 0.42]),
        // Price board, a poster below it and a drinks fridge beside the hatch.
        ...posters(1.55, 1.75, [[0, 0, 0.62, 0.9, 0x22312b], [0, 0.34, 0.46, 0.08, 0xe6d9a8], ...[0.18, 0.06, -0.06, -0.18, -0.3].map((y, i): [number, number, number, number, number] => [-0.04 - (i % 2) * 0.03, y, 0.42 - (i % 2) * 0.08, 0.035, 0xb9b7a4])]),
        piece(box(0.62, 1.1, 0.5), 0xb02a24, [1.62, 0.57, 0.3]), piece(box(0.52, 0.86, 0.02), 0x1d272b, [1.62, 0.6, 0.555]),
        ...[0.3, 0.58, 0.84].flatMap((y) => Array.from({ length: 5 }, (_, i) => piece(new THREE.CylinderGeometry(0.036, 0.036, 0.17, 8), [0x9c211d, 0x2d6b3c, 0xc98a2b, 0xb8c4c9][(i + Math.round(y * 5)) % 4]!, [1.42 + i * 0.1, y, 0.565]))),
      ],
    };
  },
  // A row of dark aluminium windows looking into the covered seating; the sign stands on a pole above its roof.
  restaurant: (w) => {
    const count = Math.floor((w / 2 - 1.6) / 2.6);
    const wins: Opening[] = [-1, 1].flatMap((s) => Array.from({ length: count }, (_, i) => ({ x: s * (2.7 + i * 2.6), y: 1.5, w: 1.9, h: 1.5 })));
    const door: Opening = { x: 0, y: 1.12, w: 2, h: 2.2 };
    const front = FIXTURES.terrace.size[1];
    const chimney = (x: number, z: number, top: number) => [
      piece(pipe(top - 3, 0.11, 12), 0xa7abab, [x, (top + 3) / 2, z]), piece(new THREE.ConeGeometry(0.2, 0.16, 12), 0x8d9191, [x, top + 0.14, z]), piece(pipe(0.1, 0.13, 12), 0x8d9191, [x, top - 0.3, z]),
    ];
    return {
      panes: [...wins, door],
      sign: { x: 3.4, y: 4.35, z: front - 0.26, w: 4.4, h: 1.25, ground: '#efeee8', ink: '#7a1f22' },
      solids: [
        ...wins.flatMap((o) => frame(o, 0x2a2c2d, 1)), ...frame(door, 0x2a2c2d, 1, false), piece(box(2.3, 0.05, 0.7), 0x8d8678, [0, 0.025, 0.35]),
        piece(box(4.6, 1.42, 0.1), 0xdcdbd4, [3.4, 4.35, front - 0.32]), ...[1.7, 5.1].map((x) => piece(pipe(1.9, 0.05), 0xdcdbd4, [x, 3.95, front - 0.42])),
        ...chimney(6.3, -5.4, 6.1), ...chimney(-7.4, -3.4, 5.4), ...chimney(-5.7, -8.4, 5.2),
        // Menu board beside the way in.
        piece(box(0.55, 0.85, 0.03), 0x1f2422, [1.9, 0.62, front + 0.5], [-0.18, 0, 0]), ...[0, 1, 2, 3].map((i) => piece(box(0.38 - (i % 2) * 0.1, 0.025, 0.005), 0xb9b49f, [1.9, 0.86 - i * 0.12, front + 0.475 + i * 0.022], [-0.18, 0, 0])),
      ],
    };
  },
};

/** What a passer-by makes out through the glass: lit shelves of goods, or set tables. */
function interior(kind: ShopKind): THREE.Texture {
  return canvasTexture(512, (c) => {
    const back = c.createLinearGradient(0, 0, 0, 512);
    for (const [at, tone] of [[0, '#5d574a'], [0.35, '#3a352c'], [1, '#14120f']] as const) back.addColorStop(at, tone);
    c.fillStyle = back;
    c.fillRect(0, 0, 512, 512);
    const goods = ['#8d3a2e', '#b58a3a', '#4f6f46', '#3f5f7c', '#b9b2a0', '#6b3f55', '#a4612f', '#d2cbb4'];
    c.filter = 'blur(2.2px)';
    if (kind === 'restaurant') {
      c.fillStyle = '#5b4028';
      c.fillRect(0, 250, 512, 262);
      for (let i = 0; i < 5; i++) {
        const x = 50 + i * 104;
        c.fillStyle = '#cfc6b0';
        c.beginPath();
        c.ellipse(x, 372 + (i % 2) * 40, 42, 10, 0, 0, PI * 2);
        c.fill();
        c.fillStyle = '#2a1d14';
        for (const d of [-46, 40]) c.fillRect(x + d, 340 + (i % 2) * 40, 8, 90);
        const glow = c.createRadialGradient(x, 92, 2, x, 92, 46);
        glow.addColorStop(0, '#ffe2a6');
        glow.addColorStop(1, 'rgba(255,200,110,0)');
        c.fillStyle = glow;
        c.fillRect(x - 50, 40, 100, 110);
      }
    } else {
      // Deep, dim shelves: bottles, bags and boxes of different heights, some gaps, and a counter in front.
      for (let row = 0; row < 6; row++) {
        const y = 96 + row * 66;
        const light = 0.62 - row * 0.07;
        c.fillStyle = '#12100d';
        c.fillRect(0, y - 52, 512, 52);
        for (let x = 2; x < 508;) {
          const n = positionHash(x + 0.5, row * 13 + kind.length);
          const w = 7 + n * 15;
          const h = 14 + positionHash(row + 0.3, x) * 32;
          if (positionHash(x, row + 41) < 0.12) {
            x += w * 2; // sold out
            continue;
          }
          c.globalAlpha = light * (0.55 + positionHash(x, 9) * 0.45);
          c.fillStyle = goods[Math.floor(positionHash(row, x + 5) * 97) % goods.length]!;
          c.beginPath();
          c.roundRect(x, y - h, w, h, n > 0.6 ? [w / 2, w / 2, 0, 0] : 2);
          c.fill();
          c.globalAlpha *= 0.6;
          c.fillStyle = '#ddd6c2';
          c.fillRect(x + 1, y - h * 0.62, w - 2, h * 0.24);
          x += w + 1.5;
        }
        c.globalAlpha = 1;
        c.fillStyle = '#4a4439';
        c.fillRect(0, y, 512, 4);
      }
      c.fillStyle = '#1d1712';
      c.fillRect(60, 380, 260, 132);
      c.fillStyle = 'rgba(245,240,220,0.75)';
      for (const x of [90, 330]) c.fillRect(x, 12, 110, 7);
    }
  });
}

export function buildShops(map: GameMap): THREE.Object3D[] {
  const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0e1416, roughness: 0.05, transparent: true, opacity: 0.5, envMapIntensity: 1.6 });
  const inside = new Map<ShopKind, THREE.Material>();
  return map.shopfronts.map((shop: Shopfront) => {
    const group = new THREE.Group();
    group.position.set(shop.at[0], 0, shop.at[1]);
    group.rotation.y = shop.yaw;
    const { solids, panes, sign } = FRONTS[shop.kind](shop.width);
    const body = new THREE.Mesh(joined(solids), solid);
    body.castShadow = body.receiveShadow = true;
    let view = inside.get(shop.kind);
    if (!view) {
      const texture = interior(shop.kind);
      inside.set(shop.kind, (view = new THREE.MeshStandardMaterial({ map: texture, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 0.16, roughness: 1 })));
      const lit = view as THREE.MeshStandardMaterial;
      lit.userData.night = () => { lit.emissiveIntensity = 0.95; };
    }
    for (const { x, y, w, h } of panes) {
      const pane = new THREE.PlaneGeometry(w, h).translate(x, y, 0.012);
      // Goods keep their size whatever the size of the window.
      const uv = pane.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / 2.7, uv.getY(i) * (h / 2.3) + 0.04);
      group.add(new THREE.Mesh(pane, view), new THREE.Mesh(pane.clone().translate(0, 0, 0.022), glass));
    }
    const wide = shop.kind === 'grocery' ? sign.w * 0.53 : sign.w;
    const plate = new THREE.PlaneGeometry(wide, sign.h).translate(sign.x, sign.y, sign.z ?? (shop.kind === 'grocery' ? 0.148 : 0.082));
    const paint = new THREE.MeshStandardMaterial({ map: signTexture(shop.text, sign.ground, sign.ink, wide / sign.h), roughness: 0.5 });
    paint.userData.night = () => Object.assign(paint, { emissive: new THREE.Color(0xffffff), emissiveMap: paint.map, emissiveIntensity: 0.6 });
    const board = new THREE.Mesh(plate, paint);
    group.add(body, board);
    return group;
  });
}
