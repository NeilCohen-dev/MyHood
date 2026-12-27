import * as THREE from 'three';
import { FIXTURES } from '../config/fixtures.ts';
import type { GameMap } from '../map/types.ts';
import { box, joined, piece, pipe } from './parts.ts';

const [WIDTH, DEPTH] = FIXTURES.terrace.size;
const W = WIDTH / 2;
const D = DEPTH / 2;
/** The roof leans on the wall behind and falls towards the front, so rain runs off. */
const [BACK, FRONT] = [3.25, 2.7];
const BAYS = 16;
const BAY = WIDTH / BAYS;
/** Half the width of the way in: the two middle bays, where the clear sheet is rolled up. */
const DOOR = BAY;
const FOOT = 0.92;
const SIDE_BAYS = 4;
const roofAt = (z: number) => BACK + ((FRONT - BACK) * (z + D)) / DEPTH;
const PITCH = Math.atan((BACK - FRONT) / DEPTH);

/** Restaurant seating in front of the building: white posts and roof panels, closed against rain by clear sheets over frosted panels. */
export function buildTerraces(map: GameMap): THREE.Object3D[] {
  const spots = map.fixtures.filter((f) => f.kind === 'terrace' || f.kind === 'porch');
  if (spots.length === 0) return [];
  const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide });
  const plastic = new THREE.MeshPhysicalMaterial({ color: 0xdde4e2, roughness: 0.1, transparent: true, opacity: 0.2, envMapIntensity: 1.3, side: THREE.DoubleSide, depthWrite: false });
  const frosted = new THREE.MeshStandardMaterial({ color: 0x9fb1b9, roughness: 0.55, transparent: true, opacity: 0.86, side: THREE.DoubleSide });
  const parts = [[frameGeometry(), solid], [panes(FOOT + 0.05, FRONT - 0.22, true), plastic], [panes(0.22, FOOT, false), frosted]] as const;
  const porch = [[porchGeometry(), solid]] as const;
  return spots.map(({ kind, at: [x, z], yaw }) => {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = yaw;
    for (const [geometry, material] of kind === 'porch' ? porch : parts) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = material !== plastic;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  });
}

const WHITE = 0xe3e2dc;
const ALUMINIUM = 0x3b3f42;

/** Insulated roof panels, no two weathered alike, with a raised seam between them and a gutter in front. */
function roof(width: number): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const slope = Math.hypot(DEPTH + 0.5, BACK - FRONT);
  const bays = Math.round(width / BAY);
  const bay = width / bays;
  for (let i = 0; i < bays; i++) {
    const x = -width / 2 + bay * (i + 0.5);
    const tone = new THREE.Color(0xe4e3dc).multiplyScalar(0.84 + 0.16 * Math.abs(Math.sin(i * 2.7)));
    parts.push(piece(box(bay - 0.03, 0.07, slope), tone, [x, roofAt(0.12) + 0.06, 0.12], [PITCH, 0, 0]));
    parts.push(piece(box(0.05, 0.035, slope), 0xc9c8c1, [x + bay / 2, roofAt(0.12) + 0.11, 0.12], [PITCH, 0, 0]));
  }
  parts.push(piece(box(width + 0.1, 0.24, 0.06), WHITE, [0, FRONT - 0.04, D + 0.36]), piece(pipe(width, 0.05), WHITE, [0, FRONT - 0.16, D + 0.42], [0, 0, Math.PI / 2]));
  return parts;
}

/** Roof over the kiosk's entrance, in one line with the restaurant's: open sides, white posts, beams underneath. */
function porchGeometry(): THREE.BufferGeometry {
  const { size: [width], posts = [] } = FIXTURES.porch;
  const parts = [...roof(width), piece(box(width, 0.12, 0.08), WHITE, [0, FRONT - 0.1, D]), piece(box(width, 0.12, 0.06), WHITE, [0, BACK - 0.06, -D + 0.05])];
  for (const [x, z] of posts) {
    parts.push(piece(box(0.09, FRONT, 0.09), WHITE, [x, FRONT / 2, z]), piece(box(0.22, 0.03, 0.22), 0x8b8d8a, [x, 0.03, z]));
    parts.push(piece(box(0.07, 0.1, DEPTH), 0xd2d1ca, [x, roofAt(0) - 0.03, 0], [PITCH, 0, 0]));
  }
  for (const x of [-width / 3, 0, width / 3]) parts.push(piece(box(1.2, 0.05, 0.1), 0xf6f4e8, [x, roofAt(-0.4) - 0.02, -0.4]));
  return joined(parts);
}

function frameGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [piece(box(WIDTH, 0.04, DEPTH), 0xb3a48c, [0, 0.02, 0]), ...roof(WIDTH)];
  const wall = (length: number, bays: number, put: (along: number) => { at: readonly [number, number]; turn: number }, open: (along: number) => boolean) => {
    for (let i = 0; i <= bays; i++) {
      const along = -length / 2 + (length * i) / bays;
      if (Math.abs(along) < 0.01 && open(0)) continue;
      const { at: [x, z], turn } = put(along);
      const thick = i % 4 === 0;
      parts.push(piece(box(thick ? 0.09 : 0.05, FRONT, 0.07), thick ? WHITE : ALUMINIUM, [x, FRONT / 2, z], [0, turn, 0]));
    }
    for (let i = 0; i < bays; i++) {
      const along = -length / 2 + (length * (i + 0.5)) / bays;
      const { at: [x, z], turn } = put(along);
      parts.push(piece(box(length / bays, 0.09, 0.07), ALUMINIUM, [x, FRONT - 0.2, z], [0, turn, 0]));
      if (open(along)) continue;
      parts.push(piece(box(length / bays, 0.05, 0.08), ALUMINIUM, [x, FOOT + 0.02, z], [0, turn, 0]), piece(box(length / bays, 0.22, 0.16), 0xa89a82, [x, 0.11, z], [0, turn, 0]));
    }
  };
  wall(WIDTH, BAYS, (a) => ({ at: [a, D], turn: 0 }), (a) => Math.abs(a) < DOOR);
  for (const s of [-1, 1]) wall(DEPTH, SIDE_BAYS, (a) => ({ at: [s * W, a], turn: Math.PI / 2 }), () => false);
  // The rolled-up sheet over the way in; strip lights and beams under the roof.
  parts.push(piece(pipe(DOOR * 2 - 0.1, 0.08, 10), 0xb9beba, [0, FRONT - 0.32, D - 0.05], [0, 0, Math.PI / 2]));
  for (let x = -W + 2 * BAY; x < W - BAY; x += 2 * BAY) {
    parts.push(piece(box(0.07, 0.1, DEPTH), 0xd2d1ca, [x, roofAt(0) - 0.03, 0], [PITCH, 0, 0]));
    parts.push(piece(box(1.2, 0.05, 0.1), 0xf6f4e8, [x + BAY, roofAt(-0.4) - 0.02, -0.4]));
  }
  return joined(parts);
}

/** Every pane between two heights; slack plastic ripples, which is what makes the sky break up in it. */
function panes(from: number, to: number, slack: boolean): THREE.BufferGeometry {
  const height = to - from;
  const pane = (width: number, at: [number, number, number], turn: number) => {
    const g = new THREE.PlaneGeometry(width, height, slack ? 10 : 1, slack ? 5 : 1);
    const p = g.getAttribute('position');
    if (slack) for (let i = 0; i < p.count; i++) p.setZ(i, 0.018 * Math.sin((p.getX(i) + at[0] + at[2]) * 7 + p.getY(i) * 1.3) + 0.012 * Math.sin(p.getY(i) * 5));
    g.computeVertexNormals();
    return piece(g, 0xffffff, at, [0, turn, 0]);
  };
  const y = from + height / 2;
  const front = Array.from({ length: BAYS }, (_, i) => -W + BAY * (i + 0.5)).filter((x) => Math.abs(x) > DOOR);
  const side = Array.from({ length: SIDE_BAYS }, (_, i) => -D + (DEPTH / SIDE_BAYS) * (i + 0.5));
  return joined([...front.map((x) => pane(BAY - 0.05, [x, y, D], 0)), ...[-1, 1].flatMap((s) => side.map((z) => pane(DEPTH / SIDE_BAYS - 0.05, [s * W, y, z], Math.PI / 2)))]);
}
