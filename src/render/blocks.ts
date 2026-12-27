import * as THREE from 'three';
import { PALETTE } from '../config/palette.ts';
import { boundingBox, centroid, positionHash } from '../map/geometry.ts';
import { BLOCK_PLINTH } from '../map/streetscape.ts';
import type { Building, Point } from '../map/types.ts';
import { canvasTexture, slatTexture } from './canvasTextures.ts';
import { detail, instanced, MeshBuilder, type Spot } from './meshBuilder.ts';

/** Length of facade served by one staircase. */
const SECTION = 13.5;
/** Walls shorter than this are the blind ends of a block. */
export const BLOCK_FRONT = 13;
const LOGGIA = { width: 3, depth: 0.95 };
const pick = <T>(list: readonly T[], hash: number): T => list[Math.min(list.length - 1, Math.floor(hash * list.length))]!;

/** Repeated parts of the shared blocks built in the 1970s. */
export interface BlockParts {
  boxes: Spot[];
  slats: Spot[];
  slabs: Spot[];
  railings: Spot[];
  screens: Spot[];
  entrances: Spot[];
  boilers: Spot[];
  collectors: Spot[];
  racks: Spot[];
  dishes: Spot[];
}
export const noBlockParts = (): BlockParts => ({ boxes: [], slats: [], slabs: [], railings: [], screens: [], entrances: [], boilers: [], collectors: [], racks: [], dishes: [] });

/** Parts the blocks share with private houses. */
export interface SharedParts {
  windows: Spot[];
  shutters: Spot[];
  coolers: Spot[];
  bars: Spot[];
}

/** Where a building's random looks come from. Parts of one building (`way/12/0`, `way/12/1`) share it, so they match. */
export function lookSeed({ id, footprint }: Building): Point {
  const whole = /^way\/(\d+)\/\d+$/.exec(id);
  return whole ? [Number(whole[1]) % 997, Number(whole[1]) % 991] : centroid(footprint);
}

/** Facade, roof and stairs of one block. `street` is the edge that holds the entrances; `roofTop` is null for a tiled roof. */
export function addBlock(b: Building, street: number, plaster: MeshBuilder, parts: BlockParts, shared: SharedParts): void {
  const [cx, cz] = lookSeed(b);
  const hash = positionHash(cx, cz);
  const band = new THREE.Color(pick(PALETTE.blockBand, positionHash(cz, cx))).multiplyScalar(0.82);
  const panel = pick(PALETTE.blockPanel, hash);
  const storey = (b.height - BLOCK_PLINTH) / b.floors;
  b.footprint.forEach((p, edge) => {
    const q = b.footprint[(edge + 1) % b.footprint.length]!;
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (length < 1.5) return;
    const d: Point = [(q[0] - p[0]) / length, (q[1] - p[1]) / length];
    const n: Point = [d[1], -d[0]];
    const yaw = Math.atan2(n[0], n[1]);
    const at = (t: number, out = 0): { x: number; z: number; yaw: number } => ({ x: p[0] + d[0] * t + n[0] * out, z: p[1] + d[1] * t + n[1] * out, yaw });
    const ground = (t: number, out: number): Point => [p[0] + d[0] * t + n[0] * out, p[1] + d[1] * t + n[1] * out];

    // Concrete floor bands and joints between the cast wall panels.
    for (let floor = 0; floor <= b.floors; floor++) {
      const y = BLOCK_PLINTH + floor * storey;
      plaster.beam(ground(-0.05, 0.03), ground(length + 0.05, 0.03), y - 0.13, y + 0.13, 0.1, band, 3);
    }
    const sections = Math.max(1, Math.round(length / SECTION));
    const span = length / sections;
    for (let s = 0; s <= sections; s++) {
      const t = Math.min(length - 0.1, Math.max(0.1, s * span));
      plaster.beam(ground(t - 0.1, 0.03), ground(t + 0.1, 0.03), 0, b.height, 0.1, band, 3);
    }

    if (length < BLOCK_FRONT) return addGable(length, at, storey, b, shared);
    const isFront = edge === street;
    for (let s = 0; s < sections; s++) {
      const middle = (s + 0.5) * span;
      const wing = span / 2;
      if (isFront) addStairs(at, middle, b, parts);
      for (const side of [-1, 1]) {
        const loggia = middle + side * wing * 0.7;
        const small = middle + side * wing * (isFront ? 0.3 : 0.22);
        for (let floor = 0; floor < b.floors; floor++) {
          const y = BLOCK_PLINTH + floor * storey;
          const roll = positionHash(at(loggia).x + floor * 3.1, at(loggia).z);
          if (isFront || roll < 0.45) addLoggia(at, loggia, y, floor, storey, roll, panel, parts, shared);
          else addWindow(at(loggia), y, storey, 1.9, 1.25, roll, floor, shared);
          if (!isFront && side === 1) {
            // Slatted screen that hides the laundry balcony.
            parts.boxes.push({ ...at(small), y: y + 0.55, scale: [1.6, storey - 0.95, 0.55], color: panel });
            parts.slats.push({ ...at(small, 0.56), y: y + storey - 0.42, scale: [1.5, storey - 1.05, 1], color: 0xe8e4d8 });
          } else {
            addWindow(at(small), y, storey, roll > 0.5 ? 1.1 : 0.7, roll > 0.5 ? 1.15 : 0.75, roll, floor, shared);
            if (floor > 0 && roll > 0.55) parts.racks.push({ ...at(small), y: y + storey - 1.95 });
          }
          if (positionHash(at(small).z, at(small).x + floor) < 0.5) shared.coolers.push({ ...at((loggia + small) / 2 + side * 0.15), y: y + 0.75 + roll * 0.9 });
        }
      }
    }
  });
  if (b.roof !== 'tiled') addRoof(b, street, parts, plaster, band);
}

type At = (t: number, out?: number) => { x: number; z: number; yaw: number };

function addWindow(spot: { x: number; z: number; yaw: number }, y: number, storey: number, w: number, h: number, roll: number, floor: number, shared: SharedParts): void {
  const cy = y + storey - 0.45 - h / 2;
  shared.windows.push({ ...spot, y: cy, scale: [w, h, 1] });
  shared.shutters.push({ ...spot, y: cy + h / 2 - 0.04, scale: [w, h * [0.2, 1, 0.5, 0.3][Math.floor(roll * 13) % 4]!, 1] });
  if (floor === 0) shared.bars.push({ ...spot, y: cy, scale: [w, h, 1] });
}

/** Most owners have closed their balcony with white slats over the years; some left it open behind a railing. */
function addLoggia(at: At, t: number, y: number, floor: number, storey: number, roll: number, panel: number, parts: BlockParts, shared: SharedParts): void {
  const { width, depth } = LOGGIA;
  if (floor === 0) return addWindow(at(t), y, storey, 2, 1.25, roll, 0, shared);
  if (roll < 0.55) {
    parts.boxes.push({ ...at(t), y: y - 0.1, scale: [width, storey - 0.12, depth], color: panel });
    const drop = storey - 1.35;
    if (roll < 0.4) parts.slats.push({ ...at(t, depth), y: y + storey - 0.3, scale: [width - 0.15, drop, 1], color: 0xf7f5ee });
    else for (const s of [-0.75, 0.75]) shared.windows.push({ ...at(t + s, depth), y: y + storey - 0.3 - drop / 2, scale: [1.45, drop, 1] });
  } else {
    parts.slabs.push({ ...at(t), y, color: panel });
    if (roll > 0.8) parts.railings.push({ ...at(t), y });
    else parts.boxes.push({ ...at(t, depth - 0.12), y: y + 0.02, scale: [width, 0.95, 0.12], color: panel });
    shared.windows.push({ ...at(t), y: y + 1.12, scale: [2.3, 2.05, 1] });
    shared.shutters.push({ ...at(t), y: y + 2.12, scale: [2.3, roll > 0.7 ? 0.5 : 1.5, 1] });
  }
}

/** Staircase behind a wall of pierced concrete blocks, with the shared entrance below. */
function addStairs(at: At, t: number, b: Building, parts: BlockParts): void {
  parts.entrances.push({ ...at(t), y: 0 });
  parts.boxes.push({ ...at(t), y: 2.75, scale: [3, 0.14, 1.3], color: 0xe9e2d2 });
  const bottom = 2.95;
  const top = b.height - 0.25;
  const rows = Math.max(1, Math.round((top - bottom) / 2.4));
  for (let i = 0; i < rows; i++) parts.screens.push({ ...at(t, 0.02), y: bottom + ((top - bottom) * i) / rows, scale: [2.3, (top - bottom) / rows, 1] });
}

/** The short ends are almost blank: one column of small windows, or nothing. */
function addGable(length: number, at: At, storey: number, b: Building, shared: SharedParts): void {
  const spot = at(length / 2);
  if (positionHash(spot.x, spot.z) < 0.35 || length < 5) return;
  for (let floor = 0; floor < b.floors; floor++) {
    addWindow(at(length * 0.3), BLOCK_PLINTH + floor * storey, storey, 0.7, 0.75, positionHash(spot.x + floor, spot.z), floor, shared);
    addWindow(at(length * 0.7), BLOCK_PLINTH + floor * storey, storey, 1.1, 1.15, positionHash(spot.z + floor, spot.x), floor, shared);
  }
}

/** Rows of white boilers with their collectors facing south, and the hut where the stairs reach the roof. */
function addRoof(b: Building, street: number, parts: BlockParts, plaster: MeshBuilder, band: THREE.Color): void {
  const { centre, axis: [ux, uz], halfLength, halfWidth } = boundingBox(b.footprint);
  const at = (l: number, w: number): Point => [centre[0] + ux * l - uz * w, centre[1] + uz * l + ux * w];
  // Tiles along the street push the boilers to the back half.
  const [p, q] = [b.footprint[street]!, b.footprint[(street + 1) % b.footprint.length]!];
  const front = Math.sign((p[0] + q[0] - centre[0] * 2) * -uz + (p[1] + q[1] - centre[1] * 2) * ux) || 1;
  const rows = b.roof === 'eaves' ? [-front * 0.72, -front * 0.22] : [-0.58, 0.58];
  const sections = Math.max(1, Math.round((halfLength * 2) / SECTION));
  for (let s = 0; s < sections; s++) {
    const l = ((s + 0.5) / sections) * halfLength * 2 - halfLength;
    plaster.beam(at(l - 1.4, 0), at(l + 1.4, 0), b.height, b.height + 2.1, 2.6, band, 3);
    const [dx, dz] = at(l + 2.1, halfWidth * 0.2);
    if (positionHash(dx, dz) < 0.7) parts.dishes.push({ x: dx, y: b.height, z: dz, yaw: Math.PI * 0.95 });
  }
  const wanted = Math.min(b.floors * sections * 2, Math.floor((halfLength * 2 - 2) / 2.3) * 2);
  for (let i = 0; i < wanted; i++) {
    const l = (((i >> 1) + 0.5) / Math.ceil(wanted / 2)) * (halfLength * 2 - 2) - halfLength + 1;
    const [x, z] = at(l, halfWidth * rows[i % 2]!);
    addBoiler(x, b.height + 0.4, z, parts); // on a stand, so they show above the parapet
  }
}

export function addBoiler(x: number, y: number, z: number, parts: BlockParts): void {
  const size = 0.9 + positionHash(x, z) * 0.25;
  parts.boilers.push({ x, y, z, scale: [size, size, size] });
  parts.collectors.push({ x, y, z });
}

export function buildBlockParts(parts: BlockParts, trim: THREE.Material): THREE.Object3D[] {
  const plain = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  const { width, depth } = LOGGIA;
  const slab = new MeshBuilder();
  const white = new THREE.Color(1, 1, 1);
  const shade = new THREE.Color(0.55, 0.53, 0.5);
  const floorRing: Point[] = [[-width / 2, 0], [width / 2, 0], [width / 2, depth], [-width / 2, depth]];
  slab.flatPolygon(floorRing, -0.14, shade, 1, false);
  slab.flatPolygon(floorRing, 0.02, white);
  slab.beam([-width / 2, depth - 0.03], [width / 2, depth - 0.03], -0.14, 0.02, 0.06, white, 1);
  for (const x of [-width / 2 + 0.04, width / 2 - 0.04]) slab.beam([x, 0], [x, depth], -0.14, 0.97, 0.08, white, 1);
  const frame = (paint: (m: MeshBuilder) => void) => {
    const m = new MeshBuilder();
    paint(m);
    return m.geometry();
  };
  const railing = frame((m) => {
    for (let x = -width / 2; x <= width / 2 + 0.01; x += 0.12) m.beam([x - 0.01, depth - 0.04], [x + 0.01, depth - 0.04], 0, 0.95, 0.02, white, 1);
    for (const y of [0.05, 0.92]) m.beam([-width / 2, depth - 0.04], [width / 2, depth - 0.04], y, y + 0.05, 0.05, white, 1);
  });
  const rack = frame((m) => {
    for (const x of [-0.7, 0.7]) m.beam([x, 0], [x, 0.65], 0, 0.03, 0.03, white, 1);
    for (const z of [0.15, 0.3, 0.45, 0.62]) m.beam([-0.75, z], [0.75, z], 0.03, 0.045, 0.012, white, 1);
  });
  const metal = new THREE.MeshStandardMaterial({ color: 0x9a9d9c, roughness: 0.5, metalness: 0.5, vertexColors: true });
  return [
    instanced(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0.5), plain, parts.boxes),
    instanced(new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0.02), new THREE.MeshStandardMaterial({ roughness: 0.65, map: slatTexture() }), parts.slats, false),
    instanced(slab.geometry(), new THREE.MeshStandardMaterial({ roughness: 0.85, vertexColors: true }), parts.slabs),
    detail(railing, new THREE.MeshStandardMaterial({ color: 0x3a3d3d, roughness: 0.5, vertexColors: true }), parts.railings),
    instanced(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0.04), new THREE.MeshStandardMaterial({ roughness: 0.95, map: screenBlockTexture() }), parts.screens, false),
    instanced(new THREE.PlaneGeometry(2.4, 2.65).translate(0, 1.33, 0.04), new THREE.MeshStandardMaterial({ roughness: 0.5, map: entranceTexture() }), parts.entrances, false),
    instanced(new THREE.CylinderGeometry(0.29, 0.29, 1.25, 14).translate(0, 1.35, -0.45), new THREE.MeshStandardMaterial({ color: 0xf6f6f2, roughness: 0.4 }), parts.boilers),
    instanced(new THREE.BoxGeometry(1.05, 0.06, 1.75).rotateX(0.72).translate(0, 0.65, 0.45), new THREE.MeshPhysicalMaterial({ color: 0x131c2c, roughness: 0.15 }), parts.collectors),
    detail(new THREE.BoxGeometry(0.75, 0.75, 0.6).translate(0, 0.38, -0.45), metal.clone(), parts.boilers),
    detail(rack, metal, parts.racks),
    detail(new THREE.SphereGeometry(0.5, 14, 6, 0, Math.PI * 2, 0, 1.1).rotateX(Math.PI / 2 - 0.5).translate(0, 1.2, -0.2), trim, parts.dishes),
  ];
}

/** Hollow concrete blocks laid on their side, as on the staircases of old Israeli blocks. */
const screenBlockTexture = () => canvasTexture(256, (c) => {
  c.fillStyle = '#c9b999';
  c.fillRect(0, 0, 256, 256);
  const step = 32;
  for (let row = 0; row < 8; row++) {
    for (let col = -1; col < 8; col++) {
      const x = col * step + (row % 2 ? step / 2 : 0);
      const y = row * step;
      c.fillStyle = '#e0d2b4';
      c.fillRect(x + 1, y + 1, step - 2, step - 2);
      const hole = c.createLinearGradient(x, y + 6, x, y + 26);
      hole.addColorStop(0, '#241f19');
      hole.addColorStop(1, '#5b5042');
      c.fillStyle = hole;
      c.fillRect(x + 6, y + 7, step - 12, step - 14);
    }
  }
});

const entranceTexture = () => canvasTexture(256, (c) => {
  c.fillStyle = '#3a342c';
  c.fillRect(0, 0, 256, 256);
  // Post boxes on the left, a glazed iron door on the right.
  c.fillStyle = '#8d8a80';
  for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) c.fillRect(18 + x * 26, 70 + y * 20, 23, 17);
  c.fillStyle = '#e8e4d6';
  c.fillRect(108, 18, 136, 238);
  c.fillStyle = '#4d6068';
  for (const x of [118, 180]) for (const y of [30, 104, 178]) c.fillRect(x, y, 54, 66);
  c.strokeStyle = '#d9d4c4';
  c.lineWidth = 3;
  for (let x = 118; x < 236; x += 13) {
    c.beginPath();
    c.moveTo(x, 30);
    c.lineTo(x, 244);
    c.stroke();
  }
});
