import * as THREE from 'three';
import { ROAD_WIDTH } from '../config/mapConfig.ts';
import { PALETTE } from '../config/palette.ts';
import { NIGHT } from '../config/times.ts';
import { STREETSCAPE } from '../config/streetStyles.ts';
import { closestOnSegment, distanceToPolyline, positionHash } from '../map/geometry.ts';
import type { GameMap, Point, Road } from '../map/types.ts';
import type { Assets } from './assets.ts';
import { archRailing } from './fixtures.ts';
import { instanced, MeshBuilder, plasterMaterial, type Spot } from './meshBuilder.ts';
import { stonework, STONEWORK_METRES } from './stonework.ts';
import { textTexture } from './textTexture.ts';

const POLE_HEIGHT = 8.2;
const CROSSARM_HEIGHT = 7.7;
const WIRES = [-0.7, 0, 0.7];

export function buildFurniture(map: GameMap, assets: Assets): THREE.Object3D[] {
  return [...buildGardenWalls(map, assets), ...buildPowerLines(map, assets), ...buildLamps(map), ...buildBins(map), ...buildSigns(map.roads)];
}

function buildGardenWalls(map: GameMap, { textures }: Assets): THREE.Object3D[] {
  const field = new MeshBuilder();
  const plaster = new MeshBuilder();
  const caps = new MeshBuilder();
  const panels = new MeshBuilder();
  const arches: Spot[] = [];
  const white = new THREE.Color(0.75, 0.72, 0.66);
  const rubble = new THREE.Color(1, 1, 1);
  const foot = new THREE.Color(0.55, 0.52, 0.47);
  const t = STREETSCAPE.barrierThickness;
  for (const { from, to, height, kind } of map.barriers) {
    if (kind === 'hedge') continue;
    if (kind === 'fieldStone') {
      field.beam(from, to, 0, height * 0.4, t + 0.12, rubble, STONEWORK_METRES, foot);
      field.beam(from, to, height * 0.4, height, t + 0.12, rubble, STONEWORK_METRES);
    } else if (kind === 'plaster') {
      const tint = new THREE.Color(PALETTE.plaster[Math.floor(positionHash(Math.round(from[0] / 20), Math.round(from[1] / 20)) * 5)]).multiplyScalar(0.8);
      plaster.beam(from, to, 0, height, t, tint, textures.plaster.metres, tint.clone().multiplyScalar(0.6));
      caps.beam(from, to, height, height + 0.06, t + 0.1, white, 3);
    } else if (kind === 'railing') {
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const spans = Math.max(1, Math.round(length / 1.7));
      for (let i = 0; i < spans; i++) {
        const k = (i + 0.5) / spans;
        arches.push({ x: from[0] + (to[0] - from[0]) * k, y: 0, z: from[1] + (to[1] - from[1]) * k, yaw: Math.atan2(from[1] - to[1], to[0] - from[0]), scale: [(length / spans - 0.1) / 1.6, height, 1] });
      }
    } else if (kind === 'picket') {
      // White ribbed metal sheets, slightly arched on top, on a stained concrete foot.
      const base = 0.62;
      const grey = new THREE.Color(0.52, 0.48, 0.4);
      plaster.beam(from, to, 0, base, t + 0.02, grey, textures.plaster.metres, grey.clone().multiplyScalar(0.6));
      const color = new THREE.Color(0.86, 0.86, 0.83);
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const at = (d: number): Point => [from[0] + ((to[0] - from[0]) * d) / length, from[1] + ((to[1] - from[1]) * d) / length];
      for (const y of [base + 0.16, height - 0.28]) panels.beam(from, to, y, y + 0.05, 0.03, color.clone().multiplyScalar(0.8), 1);
      const pales = Math.max(1, Math.round(length / 0.13));
      for (let i = 0; i < pales; i++) {
        const middle = (length * (i + 0.5)) / pales;
        const arch = 0.16 * Math.sin((Math.PI * (i + 0.5)) / pales);
        panels.beam(at(middle - 0.058), at(middle + 0.058), base + 0.03, height - 0.12 + arch, i % 2 ? 0.05 : 0.035, color, 1);
      }
    } else {
      // A stone foot with slatted metal panels above, as along the real street.
      const base = 0.55;
      field.beam(from, to, 0, base, t + 0.04, rubble, STONEWORK_METRES, foot);
      const color = new THREE.Color(kind === 'panel' ? PALETTE.panel : PALETTE.darkPanel);
      const gap = 0.115;
      for (let y = base + 0.03; y + 0.095 < height; y += gap) panels.beam(from, to, y, y + 0.095, 0.03, color, 1);
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const posts = Math.max(1, Math.round(length / 2));
      for (let i = 0; i <= posts; i++) {
        const at = (d: number): Point => [from[0] + ((to[0] - from[0]) * d) / length, from[1] + ((to[1] - from[1]) * d) / length];
        const middle = Math.min(length - 0.03, Math.max(0.03, (length * i) / posts));
        panels.beam(at(middle - 0.03), at(middle + 0.03), base, height + 0.02, 0.07, color, 1);
      }
    }
  }
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.1 });
  return [
    ...(arches.length ? [instanced(archRailing(), metal, arches)] : []),
    field.build(stonework()),
    plaster.build(plasterMaterial(textures.plaster)),
    caps.build(plasterMaterial(textures.plaster), false),
    panels.build(metal),
  ];
}

function buildPowerLines(map: GameMap, { textures }: Assets): THREE.Object3D[] {
  const poles: Spot[] = [];
  const cable: number[] = [];
  for (const line of map.powerLines) {
    const wireAt = line.map(([x, z], i) => {
      const [px, pz] = line[Math.max(0, i - 1)]!;
      const [nx, nz] = line[Math.min(line.length - 1, i + 1)]!;
      const yaw = Math.atan2(nx - px, nz - pz);
      poles.push({ x, y: 0, z, yaw });
      return WIRES.map((w) => new THREE.Vector3(x + Math.cos(yaw) * w, CROSSARM_HEIGHT + 0.22, z - Math.sin(yaw) * w));
    });
    for (let i = 0; i + 1 < line.length; i++) {
      WIRES.forEach((_, w) => {
        const a = wireAt[i]![w]!;
        const b = wireAt[i + 1]![w]!;
        const sag = a.distanceTo(b) * 0.022;
        const at = (t: number) => a.clone().lerp(b, t).setY(a.y - sag * 4 * t * (1 - t));
        for (let s = 0; s < 10; s++) cable.push(...at(s / 10).toArray(), ...at((s + 1) / 10).toArray());
      });
    }
  }
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a7a66, map: textures.bark.color, normalMap: textures.bark.normal, roughness: 0.95 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x3b3f40, roughness: 0.5 });
  const wires = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(cable, 3));
  return [
    instanced(new THREE.CylinderGeometry(0.1, 0.14, POLE_HEIGHT, 12).translate(0, POLE_HEIGHT / 2, 0), wood, poles),
    instanced(new THREE.BoxGeometry(1.7, 0.12, 0.1).translate(0, CROSSARM_HEIGHT, 0.12), wood, poles),
    ...WIRES.map((w) => instanced(new THREE.CylinderGeometry(0.035, 0.05, 0.18, 8).translate(w, CROSSARM_HEIGHT + 0.14, 0.12), dark, poles, false)),
    new THREE.LineSegments(wires, new THREE.LineBasicMaterial({ color: 0x1b1d1f })),
  ];
}

/** Where the lamp posts stand; the arm of each reaches over the nearest road. */
export const lampSpots = (map: GameMap): Spot[] => map.lamps.map(([x, z]): Spot => {
  let yaw = 0;
  let best = Infinity;
  for (const road of map.roads) {
    if (road.kind === 'path') continue;
    for (let i = 0; i + 1 < road.points.length; i++) {
      const [cx, cz] = closestOnSegment(x, z, road.points[i]!, road.points[i + 1]!);
      const d = Math.hypot(cx - x, cz - z);
      if (d >= best) continue;
      best = d;
      yaw = Math.atan2(cx - x, cz - z); // the arm reaches over the road
    }
  }
  return { x, y: 0, z, yaw };
});

/** Tall two-coloured posts with a short arm and a round lamp, as along the real streets. */
function buildLamps(map: GameMap): THREE.Object3D[] {
  const spots = lampSpots(map);
  const metal = new THREE.MeshStandardMaterial({ color: PALETTE.lampPost, roughness: 0.5, metalness: 0.3 });
  const top = new THREE.MeshStandardMaterial({ color: PALETTE.lampPostTop, roughness: 0.5, metalness: 0.3 });
  const head = new THREE.MeshStandardMaterial({ color: 0xb9bcb8, roughness: 0.4, metalness: 0.4 });
  const globe = new THREE.MeshPhysicalMaterial({ color: 0xf6efdc, roughness: 0.25, clearcoat: 0.6 });
  globe.userData.night = () => Object.assign(globe, { emissive: new THREE.Color(NIGHT.lamp.color), emissiveIntensity: 6 });
  return [
    instanced(new THREE.CylinderGeometry(0.085, 0.1, 2.7, 12).translate(0, 1.35, 0), metal, spots),
    instanced(new THREE.CylinderGeometry(0.055, 0.08, 4.6, 12).translate(0, 5, 0), top, spots),
    instanced(new THREE.CylinderGeometry(0.03, 0.03, 0.75, 8).rotateX(Math.PI / 2 - 0.2).translate(0, 7.24, 0.33), top, spots),
    instanced(new THREE.SphereGeometry(0.27, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1).translate(0, 7.28, 0.78), head, spots),
    instanced(new THREE.SphereGeometry(0.22, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 0.7, 1).translate(0, 7.28, 0.78), globe, spots),
  ];
}

/** Wheeled rubbish bins standing against garden walls. Decoration only: they are too thin to block anyone. */
function buildBins(map: GameMap): THREE.Object3D[] {
  const spots: Spot[] = [];
  for (const { from, to } of map.barriers) {
    if (positionHash(from[0] + 2, from[1]) > 0.1) continue;
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (length < 2) continue;
    const nx = (to[1] - from[1]) / length;
    const nz = -(to[0] - from[0]) / length;
    const x = (from[0] + to[0]) / 2;
    const z = (from[1] + to[1]) / 2;
    // The street side is the one nearer to a road.
    const gap = (s: number) => Math.min(...map.roads.map((r) => distanceToPolyline(x + nx * s, z + nz * s, r.points)));
    const side = gap(0.45) < gap(-0.45) ? 0.45 : -0.45;
    spots.push({ x: x + nx * side, y: 0, z: z + nz * side, yaw: Math.atan2(nx * side, nz * side) });
  }
  const green = new THREE.MeshStandardMaterial({ color: PALETTE.bin, roughness: 0.55 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1f1d, roughness: 0.7 });
  const body = new THREE.CylinderGeometry(0.4, 0.31, 0.92, 4).rotateY(Math.PI / 4).scale(1, 1, 1.1).translate(0, 0.56, 0);
  return [
    instanced(body, green, spots),
    instanced(new THREE.BoxGeometry(0.62, 0.07, 0.7).rotateX(0.06).translate(0, 1.05, 0), green, spots),
    instanced(new THREE.CylinderGeometry(0.1, 0.1, 0.56, 12).rotateZ(Math.PI / 2).translate(0, 0.1, -0.24), dark, spots),
  ];
}

/** Street-name plates at the ends of each named road, at most one of a name per 60 m. */
function buildSigns(roads: readonly Road[]): THREE.Object3D[] {
  const placed: { name: string; x: number; z: number }[] = [];
  const objects: THREE.Object3D[] = [];
  const faces = new Map<string, THREE.MeshStandardMaterial>();
  const metal = new THREE.MeshStandardMaterial({ color: 0x8b9093, roughness: 0.4, metalness: 0.7 });
  const plate = new THREE.BoxGeometry(1.05, 0.3, 0.025).translate(0, 2.55, 0);
  const posts: Spot[] = [];
  for (const road of roads) {
    if (!road.name || road.kind === 'path') continue;
    for (const [end, next] of [[road.points[0]!, road.points[1]!], [road.points.at(-1)!, road.points.at(-2)!]] as const) {
      const length = Math.hypot(next[0] - end[0], next[1] - end[1]) || 1;
      const ux = (next[0] - end[0]) / length;
      const uz = (next[1] - end[1]) / length;
      const along = Math.min(8, length / 2);
      const side = ROAD_WIDTH[road.kind] / 2 + 0.6;
      const x = end[0] + ux * along - uz * side;
      const z = end[1] + uz * along + ux * side;
      if (placed.some((p) => p.name === road.name && Math.hypot(p.x - x, p.z - z) < 60)) continue;
      placed.push({ name: road.name, x, z });
      posts.push({ x, y: 0, z });
      let face = faces.get(road.name);
      if (!face) {
        const map = textTexture(road.name);
        faces.set(road.name, (face = new THREE.MeshStandardMaterial({ map, roughness: 0.4 })));
      }
      const mesh = new THREE.Mesh(plate, [metal, metal, metal, metal, face, face]);
      mesh.position.set(x, 0, z);
      mesh.rotation.y = Math.atan2(ux, uz); // readable when walking along the street
      mesh.castShadow = true;
      objects.push(mesh);
    }
  }
  objects.push(instanced(new THREE.CylinderGeometry(0.03, 0.03, 2.75, 8).translate(0, 1.375, -0.04), metal, posts));
  return objects;
}
