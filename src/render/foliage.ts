import * as THREE from 'three';
import { ROAD_WIDTH } from '../config/mapConfig.ts';
import { PALETTE } from '../config/palette.ts';
import { STREETSCAPE } from '../config/streetStyles.ts';
import { depthInside, distanceToPolyline, pointInPolygon, positionHash } from '../map/geometry.ts';
import { groundHeight } from '../map/terrain.ts';
import type { GameMap, TreeKind } from '../map/types.ts';
import type { Assets } from './assets.ts';
import { detail, instanced, photoMaterial, placeInstance, type Spot } from './meshBuilder.ts';
import { byTile } from './tiles.ts';

/** Trees are modelled 1 unit tall and scaled per tree. */
type GrownTree = Exclude<TreeKind, 'palm'>;
const SHAPES: Record<GrownTree, { variants: number; near: number; far: number; card: number; colors: readonly number[] }> = {
  leafy: { variants: 3, near: 1250, far: 210, card: 0.12, colors: PALETTE.leaves },
  sparse: { variants: 2, near: 620, far: 150, card: 0.1, colors: [PALETTE.sparse] },
  cypress: { variants: 1, near: 900, far: 170, card: 0.085, colors: [PALETTE.cypress] },
  autumn: { variants: 1, near: 800, far: 170, card: 0.11, colors: PALETTE.autumn },
  pine: { variants: 1, near: 900, far: 180, card: 0.085, colors: [PALETTE.pine] },
};
const REFRESH_DISTANCE = 4;

type Random = () => number;
const seeded = (seed: number): Random => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

/** Past this many times the detail distance a crown is a handful of large cards. */
const DISTANT = 3;

interface Batch {
  spots: Spot[];
  /** The same plants from detailed to simplest; each plant is always drawn by exactly one of them. */
  levels: THREE.InstancedMesh[];
}

/** All trees and hedge leaves. Trees close to the player are detailed; the rest use few, larger leaf cards. */
export class Foliage {
  readonly objects: THREE.Object3D[] = [];
  private readonly batches: Batch[] = [];
  private readonly time = { value: 0 };
  private readonly detailDistance: number;
  private last: { x: number; z: number } | null = null;

  constructor(map: GameMap, assets: Assets, detailDistance: number, night: boolean) {
    this.detailDistance = detailDistance;
    const texture = leafClusterTexture();
    const leaves = leafMaterial(texture, this.time, night ? 0.035 : 1);
    const shadow = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: texture, alphaTest: 0.4, side: THREE.DoubleSide });
    const bark = photoMaterial(assets.textures.bark);

    for (const [kind, shape] of Object.entries(SHAPES) as [GrownTree, (typeof SHAPES)[GrownTree]][]) {
      const trees = map.trees.filter((t) => t.kind === kind);
      for (let variant = 0; variant < shape.variants; variant++) {
        const spots = trees.filter((_, i) => i % shape.variants === variant).map(({ at: [x, z], height }): Spot => {
          const hash = positionHash(x, z);
          const color = new THREE.Color(shape.colors[Math.floor(hash * shape.colors.length)]!).multiplyScalar(0.68 + positionHash(z, x) * 0.32);
          const wide = height * (0.92 + hash * 0.2) * (kind === 'pine' ? 0.62 : 1);
          return { x, y: groundHeight(map.hills, x, z), z, yaw: hash * Math.PI * 2, scale: [wide, height, wide], color: color.getHex() };
        });
        if (spots.length === 0) continue;
        const model = growTree(kind, 101 + variant * 977 + kind.length * 31, shape);
        for (const tile of byTile(spots)) {
          const wood = instanced(model.wood, bark, tile.map(({ color: _, ...s }) => s));
          const batch = leafBatch(model.leaves, leaves, shadow, tile);
          this.batches.push(batch);
          this.objects.push(wood, ...batch.levels);
        }
      }
    }
    for (const hedge of hedges(map, leaves, shadow)) {
      this.batches.push(hedge);
      this.objects.push(...hedge.levels);
    }
    this.objects.push(...shrubs(map, leaves), ...tufts(map));
  }

  update(x: number, z: number, seconds: number): void {
    this.time.value = seconds;
    if (this.last && Math.hypot(x - this.last.x, z - this.last.z) < REFRESH_DISTANCE) return;
    this.last = { x, z };
    const away = (s: Spot) => Math.hypot(s.x - x, s.z - z);
    for (const { spots, levels } of this.batches) {
      // Leaves hide a lot: drawn last and nearest first, most of what they cover is never shaded.
      spots.sort((a, b) => away(a) - away(b));
      const closest = away(spots[0]!);
      const simplest = levels.at(-1)!;
      if (closest > this.detailDistance * DISTANT && simplest.count === spots.length) continue; // far, and drawn that way already
      const counts = levels.map(() => 0);
      for (const spot of spots) {
        const d = away(spot);
        const level = Math.min(levels.length - 1, d < this.detailDistance ? 0 : d < this.detailDistance * DISTANT ? 1 : 2);
        placeInstance(levels[level]!, counts[level]!++, spot);
      }
      levels.forEach((mesh, level) => {
        mesh.count = counts[level]!;
        mesh.visible = mesh.count > 0;
        mesh.renderOrder = 1 + level + closest / 1e4;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      });
    }
  }
}

function leafBatch(levels: readonly THREE.BufferGeometry[], leaves: THREE.Material, shadow: THREE.Material, spots: Spot[]): Batch {
  return {
    spots,
    levels: levels.map((geometry, i) => {
      const mesh = instanced(geometry, leaves, spots);
      if (i < levels.length - 1) mesh.count = 0; // everything starts out simple
      mesh.visible = mesh.count > 0;
      mesh.customDepthMaterial = shadow;
      return mesh;
    }),
  };
}

/** Lobed leaves on twigs, lit from above. Many of these cards make a crown. */
function leafClusterTexture(): THREE.Texture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  const random = seeded(4242);
  c.fillStyle = 'rgba(120,130,90,0)';
  c.fillRect(0, 0, size, size);
  c.strokeStyle = '#6b5a40';
  c.lineCap = 'round';
  const leaves: { x: number; y: number; r: number; turn: number; light: number }[] = [];
  for (let i = 0; i < 15; i++) {
    const angle = (i / 15) * Math.PI * 2 + random() * 0.4;
    const reach = 120 + random() * 112;
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(256, 256);
    c.lineTo(256 + dx * reach, 256 + dy * reach);
    c.stroke();
    // Leaflets sit in pairs along each twig.
    for (let d = 14; d < reach; d += 13) {
      for (const side of [-1, 1]) {
        const out = 9 + random() * 7;
        leaves.push({
          x: 256 + dx * d - dy * out * side, y: 256 + dy * d + dx * out * side, r: 13 + random() * 8,
          turn: angle + side * (0.75 + random() * 0.5), light: 0.5 + (d / 232) * 0.25 + random() * 0.32,
        });
      }
    }
  }
  for (const leaf of leaves) {
    c.save();
    c.translate(leaf.x, leaf.y);
    c.rotate(leaf.turn);
    const tone = Math.min(255, Math.round(225 * leaf.light));
    c.fillStyle = `rgb(${Math.round(tone * (0.9 + random() * 0.1))} ${tone} ${Math.round(tone * 0.84)})`;
    c.beginPath();
    c.moveTo(-leaf.r, 0);
    c.quadraticCurveTo(-leaf.r * 0.1, -leaf.r * 0.62, leaf.r * 1.1, 0);
    c.quadraticCurveTo(-leaf.r * 0.1, leaf.r * 0.62, -leaf.r, 0);
    c.fill();
    c.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function leafMaterial(map: THREE.Texture, time: { value: number }, daylight: number): THREE.MeshPhysicalMaterial {
  const material = new THREE.MeshPhysicalMaterial({
    map, vertexColors: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1, specularIntensity: 0.12, envMapIntensity: 1.5,
  });
  material.alphaToCoverage = true;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uDaylight = { value: daylight };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <project_vertex>', `
        vec4 worldAt = instanceMatrix * vec4(transformed, 1.0);
        float gust = sin(uTime * 1.3 + worldAt.x * 0.35 + worldAt.z * 0.2) * 0.035 + sin(uTime * 4.1 + worldAt.x * 2.0 + worldAt.y * 2.4) * 0.012;
        worldAt.xz += gust * smoothstep(0.8, 5.0, worldAt.y);
        vec4 mvPosition = modelViewMatrix * worldAt;
        gl_Position = projectionMatrix * mvPosition;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uDaylight;')
      // Cards are lit by the shape of the crown, not by which side of the card is seen.
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
      // Sunlight coming through the leaves.
      .replace('#include <emissivemap_fragment>', `
        totalEmissiveRadiance += diffuseColor.rgb * vec3(0.3, 0.36, 0.14) * uDaylight;`);
  };
  return material;
}

interface TreeModel {
  wood: THREE.BufferGeometry;
  /** From detailed to simplest. */
  leaves: THREE.BufferGeometry[];
}

function growTree(kind: GrownTree, seed: number, shape: (typeof SHAPES)[GrownTree]): TreeModel {
  const random = seeded(seed);
  const limbs: { from: THREE.Vector3; to: THREE.Vector3; r0: number; r1: number }[] = [];
  const tips: THREE.Vector3[] = [];
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  if (kind === 'cypress') {
    limbs.push({ from: v(0, 0, 0), to: v(0, 0.95, 0), r0: 0.022, r1: 0.004 });
  } else {
    const fork = kind === 'pine' ? 0.62 : kind === 'sparse' ? 0.3 : 0.27;
    const top = v((random() - 0.5) * 0.04, fork, (random() - 0.5) * 0.04);
    limbs.push({ from: v(0, -0.02, 0), to: v(top.x * 0.4, fork * 0.45, top.z * 0.4), r0: 0.031, r1: 0.022 });
    limbs.push({ from: v(top.x * 0.4, fork * 0.45, top.z * 0.4), to: top, r0: 0.022, r1: 0.021 });
    const count = 5;
    for (let i = 0; i < count; i++) {
      const angle = ((i + random() * 0.6) / count) * Math.PI * 2;
      const lean = i === 0 ? 0.05 : 0.13 + random() * 0.1;
      const elbow = v(top.x + Math.cos(angle) * lean, fork + 0.1 + random() * 0.14, top.z + Math.sin(angle) * lean);
      limbs.push({ from: top, to: elbow, r0: 0.015, r1: 0.009 });
      for (let j = 0; j < 4; j++) {
        const a = angle + (random() - 0.5) * 2.4;
        const reach = 0.08 + random() * 0.13;
        const tip = v(elbow.x + Math.cos(a) * reach, Math.min(0.88, elbow.y + 0.02 + random() * (kind === 'pine' ? 0.12 : 0.32)), elbow.z + Math.sin(a) * reach);
        limbs.push({ from: elbow, to: tip, r0: 0.009, r1: 0.003 });
        tips.push(tip);
      }
    }
  }

  const centre = v(0, kind === 'cypress' ? 0.5 : kind === 'pine' ? 0.76 : 0.62, 0);
  const place = (): THREE.Vector3 => {
    if (kind === 'cypress') {
      const h = random() ** 1.15;
      const r = 0.105 * Math.sin(Math.PI * Math.min(1, 0.16 + h * 0.84)) ** 0.75 * (0.72 + random() * 0.3);
      const a = random() * Math.PI * 2;
      return v(Math.cos(a) * r, 0.07 + h * 0.91, Math.sin(a) * r);
    }
    const tip = tips[Math.floor(random() * tips.length)]!;
    const spread = kind === 'sparse' || kind === 'pine' ? 0.12 : 0.17;
    const offset = v(random() - 0.5, (random() - 0.5) * 0.8, random() - 0.5).normalize().multiplyScalar(spread * Math.cbrt(random()));
    return tip.clone().add(offset);
  };
  const near = leafCards(shape.near, shape.card, centre, place, random);
  const far = leafCards(shape.far, shape.card * Math.sqrt(shape.near / shape.far) * 0.86, centre, place, random);
  const distant = leafCards(Math.round(shape.far * 0.36), shape.card * Math.sqrt(shape.near / shape.far) * 1.12, centre, place, random);
  return { wood: woodGeometry(limbs), leaves: [near, far, distant] };
}

function leafCards(count: number, size: number, centre: THREE.Vector3, place: () => THREE.Vector3, random: Random): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const uv: number[] = [];
  const turn = new THREE.Quaternion();
  for (let i = 0; i < count; i++) {
    const at = place();
    const out = at.clone().sub(centre);
    const depth = Math.min(1, out.length() / 0.36);
    // Leaves deep inside and underneath the crown get less light.
    const shade = 0.4 + 0.42 * depth + 0.22 * Math.min(1, Math.max(0, (at.y - 0.35) / 0.5));
    const facing = out.normalize().add(new THREE.Vector3(0, 0.45, 0)).normalize();
    turn.setFromEuler(new THREE.Euler(random() * 6.3, random() * 6.3, random() * 6.3));
    const s = size * (0.75 + random() * 0.5) * 0.5;
    const corners = [[-s, -s], [s, -s], [s, s], [-s, s]].map(([x, y]) => new THREE.Vector3(x, y, 0).applyQuaternion(turn).add(at));
    for (const k of [0, 1, 2, 0, 2, 3]) {
      position.push(...corners[k]!.toArray());
      normal.push(facing.x, facing.y, facing.z);
      color.push(shade, shade, shade);
      uv.push(k === 1 || k === 2 ? 1 : 0, k >= 2 ? 1 : 0);
    }
  }
  return attributes(position, normal, color, uv);
}

function woodGeometry(limbs: readonly { from: THREE.Vector3; to: THREE.Vector3; r0: number; r1: number }[]): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const uv: number[] = [];
  const sides = 8;
  for (const { from, to, r0, r1 } of limbs) {
    const axis = to.clone().sub(from);
    const length = axis.length();
    axis.normalize();
    const side = new THREE.Vector3(axis.y > 0.9 ? 1 : 0, axis.y > 0.9 ? 0 : 1, 0).cross(axis).normalize();
    const other = axis.clone().cross(side);
    const ring = (k: number) => side.clone().multiplyScalar(Math.cos((k / sides) * Math.PI * 2)).addScaledVector(other, Math.sin((k / sides) * Math.PI * 2));
    for (let k = 0; k < sides; k++) {
      const [n0, n1] = [ring(k), ring(k + 1)];
      const quad = [
        { p: from, n: n0, r: r0, u: k, v: 0 }, { p: from, n: n1, r: r0, u: k + 1, v: 0 },
        { p: to, n: n1, r: r1, u: k + 1, v: 1 }, { p: to, n: n0, r: r1, u: k, v: 1 },
      ];
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const c = quad[i]!;
        position.push(...c.p.clone().addScaledVector(c.n, c.r).toArray());
        normal.push(c.n.x, c.n.y, c.n.z);
        color.push(0.5, 0.46, 0.41);
        uv.push(c.u / sides, c.v * length * 6);
      }
    }
  }
  return attributes(position, normal, color, uv);
}

/** Box hedges are clipped shrubs: cards packed along each hedge wall. */
function hedges(map: GameMap, material: THREE.Material, shadow: THREE.MeshDepthMaterial): Batch[] {
  const spots: Spot[] = [];
  const edge = 2.6;
  const roadblocks = map.fixtures.filter((f) => f.kind === 'roadblock').map((f) => f.at);
  const rows = [
    ...map.barriers.filter((b) => b.kind === 'hedge'),
    // The playable area ends in a tall hedge.
    ...map.boundary.map((from, i) => ({ from, to: map.boundary[(i + 1) % map.boundary.length]!, height: edge })),
  ];
  for (const { from, to, height } of rows) {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const yaw = Math.atan2(-(to[1] - from[1]), to[0] - from[0]);
    const pieces = Math.max(1, Math.round(length / 1.3));
    for (let i = 0; i < pieces; i++) {
      const t = (i + 0.5) / pieces;
      const x = from[0] + (to[0] - from[0]) * t;
      const z = from[1] + (to[1] - from[1]) * t;
      if (height === edge && roadblocks.some((p) => Math.hypot(p[0] - x, p[1] - z) < 1.7)) continue; // the road stays open to the eye
      const hash = positionHash(x, z);
      const color = new THREE.Color(PALETTE.leaves[Math.floor(hash * 3)]!).multiplyScalar(0.55).getHex();
      spots.push({ x, y: groundHeight(map.hills, x, z), z, yaw: yaw + (hash < 0.5 ? Math.PI : 0), scale: [length / pieces / 1.3, height * (0.95 + hash * 0.1), 1], color });
    }
  }
  if (spots.length === 0) return [];
  const random = seeded(77);
  const centre = new THREE.Vector3(0, 0.45, 0);
  const levels = ([[150, 0.42], [34, 0.8]] as const).map(([cards, size]) =>
    leafCards(cards, size, centre, () => new THREE.Vector3((random() - 0.5) * 1.4, random() * 0.95, (random() - 0.5) * 0.6), random),
  );
  return byTile(spots).map((tile) => leafBatch(levels, material, shadow, tile));
}

/** Garden bushes near the houses and along the inside of garden walls. Decoration only; players walk through them. */
function shrubs(map: GameMap, material: THREE.Material): THREE.Object3D[] {
  const spots: Spot[] = [];
  const add = (x: number, z: number) => {
    const hash = positionHash(x, z);
    const size = 0.7 + positionHash(z, x) * 1.1;
    const color = new THREE.Color(PALETTE.shrubs[Math.floor(hash * PALETTE.shrubs.length)]!).multiplyScalar(0.7);
    spots.push({ x, y: groundHeight(map.hills, x, z), z, yaw: hash * 40, scale: [size * 1.1, size, size * 1.1], color: color.getHex() });
  };
  for (const { kind, at: [x, z] } of map.fixtures) {
    if (kind === 'planter') for (const a of [0, 2.1, 4.2]) spots.push({ x: x + Math.cos(a) * 0.12, y: 0.5 + a * 0.12, z: z + Math.sin(a) * 0.12, yaw: a + x, scale: [0.75, 0.8, 0.75], color: new THREE.Color(PALETTE.shrubs[1]!).multiplyScalar(0.85).getHex() });
    if (kind !== 'bush') continue;
    // One large bush, grown from several smaller ones.
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      const r = i ? 0.75 : 0;
      spots.push({ x: x + Math.cos(a) * r, y: groundHeight(map.hills, x, z) + (i % 3 === 0 ? 0.45 : 0), z: z + Math.sin(a) * r, yaw: a, scale: [1.5, 1.35, 1.5], color: new THREE.Color(PALETTE.shrubs[i % 2]!).multiplyScalar(0.8).getHex() });
    }
  }
  const onDrive = (x: number, z: number) => map.roads.some((r) => distanceToPolyline(x, z, r.points) < ROAD_WIDTH[r.kind] / 2 + (r.kind === 'main' || r.kind === 'street' ? STREETSCAPE.sidewalkWidth + 0.5 : 0.7));
  const paved = map.areas.filter((a) => a.kind !== 'park' && a.kind !== 'pitch').map((a) => a.polygon);
  const atShop = (x: number, z: number) => map.shopfronts.some((s) => Math.hypot(s.at[0] - x, s.at[1] - z) < s.width / 2 + 1);
  for (const { footprint, base } of map.buildings) {
    if (base) continue;
    footprint.forEach((p, i) => {
      const q = footprint[(i + 1) % footprint.length]!;
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
      for (let t = 1; t < length - 0.5; t += 1.9) {
        const x = p[0] + ((q[0] - p[0]) * t + (q[1] - p[1]) * 0.9) / length;
        const z = p[1] + ((q[1] - p[1]) * t - (q[0] - p[0]) * 0.9) / length;
        if (positionHash(x, z) < 0.24 && !onDrive(x, z) && !atShop(x, z) && !paved.some((ring) => pointInPolygon(x, z, ring))) add(x, z);
      }
    });
  }
  const streets = map.roads.filter((r) => r.kind !== 'path');
  const toStreet = (x: number, z: number) => Math.min(...streets.map((r) => distanceToPolyline(x, z, r.points) - ROAD_WIDTH[r.kind] / 2));
  for (const { from, to, kind } of map.barriers) {
    if (kind === 'hedge' || kind === 'railing') continue;
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    for (const side of [0.85, -0.85]) {
      for (let t = 0.8; t < length; t += 1.7) {
        const x = from[0] + ((to[0] - from[0]) * t + (to[1] - from[1]) * side) / length;
        const z = from[1] + ((to[1] - from[1]) * t - (to[0] - from[0]) * side) / length;
        if (positionHash(x, z) >= 0.42 || onDrive(x, z) || paved.some((ring) => pointInPolygon(x, z, ring))) continue;
        // Bushes grow on the garden side of a wall, not on the pavement in front of it.
        const wall = toStreet(from[0] + ((to[0] - from[0]) * t) / length, from[1] + ((to[1] - from[1]) * t) / length);
        if (wall > 6 || toStreet(x, z) > wall - 0.4) add(x, z);
      }
    }
  }
  if (spots.length === 0) return [];
  const random = seeded(909);
  const geometry = leafCards(120, 0.36, new THREE.Vector3(0, 0.35, 0), () => {
    const a = random() * Math.PI * 2;
    const r = 0.46 * Math.sqrt(random());
    return new THREE.Vector3(Math.cos(a) * r, 0.08 + random() * 0.85 * (1 - r), Math.sin(a) * r);
  }, random);
  return [detail(geometry, material, spots)];
}

/** Pale spiky plants that fill the traffic islands. */
function tufts(map: GameMap): THREE.Object3D[] {
  const spots: Spot[] = [];
  const taken = [...map.fixtures.filter((f) => f.kind === 'bush').map((f) => ({ at: f.at, r: 1.5 })), ...map.trees.filter((t) => t.kind === 'palm').map((t) => ({ at: t.at, r: 0.55 }))];
  for (const { polygon } of map.areas.filter((a) => a.kind === 'island')) {
    const [xs, zs] = [polygon.map((p) => p[0]), polygon.map((p) => p[1])];
    for (let x = Math.min(...xs); x < Math.max(...xs); x += 0.42) {
      for (let z = Math.min(...zs); z < Math.max(...zs); z += 0.42) {
        const hash = positionHash(x, z);
        const [px, pz] = [x + hash * 0.3, z + positionHash(z, x) * 0.3];
        if (hash < 0.22 || depthInside(px, pz, polygon) < 0.3 || taken.some((t) => Math.hypot(t.at[0] - px, t.at[1] - pz) < t.r)) continue;
        const size = 0.65 + hash * 0.6;
        spots.push({ x: px, y: 0.02, z: pz, yaw: hash * 40, scale: [size, size, size], color: new THREE.Color(0x8d9a62).lerp(new THREE.Color(0x5d7440), positionHash(px, pz)).getHex() });
      }
    }
  }
  if (spots.length === 0) return [];
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const uv: number[] = [];
  const random = seeded(515);
  for (let i = 0; i < 26; i++) {
    const a = random() * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const reach = 0.12 + random() * 0.3;
    const tall = 0.62 - reach * 0.75 + random() * 0.1;
    const at = (r: number, y: number, w: number) => [c * r - s * w, y, s * r + c * w];
    const [a0, a1] = [at(0.02, 0, -0.014), at(0.02, 0, 0.014)];
    const [b0, b1] = [at(reach * 0.5, tall * 0.85, -0.011), at(reach * 0.5, tall * 0.85, 0.011)];
    const tip = at(reach, tall, 0);
    for (const [corner, shade] of [[a0, 0.35], [a1, 0.35], [b1, 0.9], [a0, 0.35], [b1, 0.9], [b0, 0.9], [b0, 0.9], [b1, 0.9], [tip, 1.15]] as const) {
      position.push(...corner);
      normal.push(c * 0.4, 0.92, s * 0.4);
      color.push(shade, shade, shade);
      uv.push(0, 0);
    }
  }
  return [detail(attributes(position, normal, color, uv), new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 }), spots)];
}

function attributes(position: number[], normal: number[], color: number[], uv: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geometry;
}
