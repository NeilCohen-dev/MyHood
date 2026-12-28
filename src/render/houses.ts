import * as THREE from 'three';
import { PALETTE } from '../config/palette.ts';
import { boundingBox, centroid, distanceToPolyline, pointInPolygon, positionHash, signedArea } from '../map/geometry.ts';
import type { Building, GameMap, Point } from '../map/types.ts';
import type { Assets } from './assets.ts';
import { addBlock, addBoiler, BLOCK_FRONT, buildBlockParts, lookSeed, noBlockParts } from './blocks.ts';
import { canvasTexture, slatTexture } from './canvasTextures.ts';
import { detail, instanced, MeshBuilder, photoMaterial, plasterMaterial, weathered, type Spot, type Vec3 } from './meshBuilder.ts';

const PITCH = Math.tan((27 * Math.PI) / 180);
const EAVES = 0.55;
/** Wide houses get a flatter roof instead of a towering one. */
const MAX_RISE = 2.3;
/** Tiles in front of a flat roof: how far they reach back, and how much they climb. */
const STREET_TILES = { depth: 3.8, rise: 1.6 };
const pick = <T>(list: readonly T[], hash: number): T => list[Math.min(list.length - 1, Math.floor(hash * list.length))]!;
const dim = (color: THREE.Color, by: number) => color.clone().multiplyScalar(by);

interface Details {
  windows: Spot[];
  shutters: Spot[];
  doors: Spot[];
  coolers: Spot[];
  tanks: Spot[];
  balconies: Spot[];
  bars: Spot[];
}

export function buildHouses(map: GameMap, { textures }: Assets): THREE.Object3D[] {
  const plaster = new MeshBuilder();
  const stone = new MeshBuilder();
  const tiles = new MeshBuilder();
  const slabs = new MeshBuilder();
  const metal = new MeshBuilder();
  const details: Details = { windows: [], shutters: [], doors: [], coolers: [], tanks: [], balconies: [], bars: [] };
  const blocks = noBlockParts();

  for (const building of [...map.buildings, ...map.backdrop]) {
    const [cx, cz] = lookSeed(building);
    const hash = positionHash(cx, cz);
    const isStone = building.wall === 'stone';
    const walls = isStone ? stone : plaster;
    const metres = isStone ? textures.cutStone.metres : textures.plaster.metres;
    const isBlock = building.style === 'block';
    const tint = isStone ? PALETTE.stone : isBlock ? PALETTE.blockWall : building.style === 'shop' ? [PALETTE.shopWall] : PALETTE.plaster;
    const color = dim(new THREE.Color(pick(tint, hash)), isStone ? 1.35 : 0.8);
    // Blocks and shops have simple gables; hash picks between hip and gable elsewhere.
    const roofed = (building.roof === 'tiled' || building.roof === 'slate') && addTiledRoof(building, building.style === 'home' ? hash : 1, tiles, slabs, walls, color, metres, textures.roofTiles.metres);
    if (building.roof === 'metal') {
      addWalls(building, walls, color, metres, 0);
      addMetalRoof(building, hash, metal);
    } else {
      addWalls(building, walls, color, metres, roofed || building.roof === 'eaves' ? 0 : 0.8);
      if (building.roof === 'eaves') addStreetTiles(building, edgeFacingStreet(building, map), tiles, slabs, walls, color, metres, textures.roofTiles.metres);
      if (isBlock && roofed) addRidgeBoilers(building, blocks);
      else if (!roofed) addFlatRoof(building, slabs, isBlock ? null : details);
      else if (building.style === 'home' && hash < 0.55) addRoofTank(building, details);
    }
    if (isBlock) addBlock(building, edgeFacingStreet(building, map), plaster, blocks, details);
    else if (building.style === 'home') addDetails(building, map, details);
    else addShopWalls(building, map, details);
  }

  const trim = new THREE.MeshStandardMaterial({ color: PALETTE.trim, roughness: 0.6 });
  return [
    plaster.build(plasterMaterial(textures.plaster)),
    stone.build(weathered(photoMaterial(textures.cutStone), 0.7)),
    tiles.build(weathered(photoMaterial(textures.roofTiles), 0.72)),
    slabs.build(plasterMaterial(textures.plaster)),
    metal.build(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.25, map: ribTexture(), side: THREE.DoubleSide })),
    detail(windowBars(), new THREE.MeshStandardMaterial({ color: PALETTE.trim, roughness: 0.5 }), details.bars),
    instanced(windowFrame(), trim, details.windows, false),
    instanced(new THREE.PlaneGeometry(0.92, 0.92).translate(0, 0, 0.045),
      windowGlass(), details.windows, false),
    instanced(new THREE.BoxGeometry(0.94, 1, 0.05).translate(0, -0.5, 0.075),
      new THREE.MeshStandardMaterial({ color: PALETTE.shutter, roughness: 0.7, map: slatTexture() }), details.shutters, false),
    instanced(new THREE.BoxGeometry(1, 2.15, 0.1).translate(0, 1.075, 0.03), new THREE.MeshStandardMaterial({ roughness: 0.55 }), details.doors, false),
    instanced(new THREE.BoxGeometry(0.85, 0.6, 0.34).translate(0, 0, 0.27), coolerMaterials(), details.coolers, false),
    instanced(new THREE.CylinderGeometry(0.27, 0.27, 1.25, 16).rotateZ(Math.PI / 2).translate(0, 1.15, -0.5),
      new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.4 }), details.tanks),
    instanced(new THREE.BoxGeometry(1.15, 0.06, 1.7).rotateX(0.75).translate(0, 0.6, 0.35),
      new THREE.MeshPhysicalMaterial({ color: 0x131c2c, roughness: 0.15 }), details.tanks),
    instanced(balcony(), trim, details.balconies),
    ...buildBlockParts(blocks, trim),
  ];
}

/** Sheds and roofed yards: a corrugated sheet that slopes gently and sticks out a little. */
function addMetalRoof(b: Building, hash: number, metal: MeshBuilder): void {
  const { centre, axis: [ux, uz], halfLength, halfWidth } = boundingBox(b.footprint);
  const L = halfLength + 0.3;
  const W = halfWidth + 0.35;
  const at = (l: number, w: number): Vec3 => [centre[0] + ux * l - uz * w, b.height + 0.12 + w * 0.09, centre[1] + uz * l + ux * w];
  const color = new THREE.Color(pick(PALETTE.metalRoof, hash));
  metal.quad([at(-L, -W), at(L, -W), at(L, W), at(-L, W)], [0, 1, 0], color, [[-L, 0], [L, 0], [L, 1], [-L, 1]]);
}

/** Solar panel and water tank standing on the ridge of a tiled roof. */
function addRoofTank(b: Building, details: Details): void {
  const { centre, axis, halfLength, halfWidth } = boundingBox(b.footprint);
  const along = Math.max(0, halfLength - halfWidth) * 0.5;
  const rise = Math.min(MAX_RISE, (halfWidth + EAVES) * PITCH);
  details.tanks.push({ x: centre[0] + axis[0] * along, y: b.height + rise - 0.35, z: centre[1] + axis[1] * along });
}

/** The sides of a shop that face no street: high vents and air conditioners. */
function addShopWalls(b: Building, map: GameMap, out: Details): void {
  b.footprint.forEach((p, i) => {
    const q = b.footprint[(i + 1) % b.footprint.length]!;
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (map.shopfronts.some((s) => distanceToPolyline(s.at[0], s.at[1], [p, q]) < 0.4)) return;
    const [dx, dz] = [(q[0] - p[0]) / length, (q[1] - p[1]) / length];
    const yaw = Math.atan2(dz, -dx);
    for (let t = 2; t < length - 1.5; t += 4.2) {
      const [x, z] = [p[0] + dx * t, p[1] + dz * t];
      const others = map.buildings.some((o) => o !== b && pointInPolygon(x + dz * 0.5, z - dx * 0.5, o.footprint));
      if (others) continue;
      const hash = positionHash(x, z);
      if (hash < 0.45) out.coolers.push({ x, y: 2.3, z, yaw });
      else if (hash < 0.8) {
        out.windows.push({ x, y: 2.1, z, yaw, scale: [1.3, 0.8, 1] });
        out.bars.push({ x, y: 2.1, z, yaw, scale: [1.3, 0.8, 1] });
      }
    }
  });
}

/** Two rows of boilers along the ridge, one on each slope. */
function addRidgeBoilers(b: Building, blocks: ReturnType<typeof noBlockParts>): void {
  const { centre, axis, halfLength, halfWidth } = boundingBox(b.footprint);
  const rise = Math.min(MAX_RISE, (halfWidth + EAVES) * PITCH);
  for (let l = 2.2 - halfLength; l < halfLength - 1; l += 2.9) {
    const w = (positionHash(l, halfWidth) < 0.5 ? -1 : 1) * 0.9;
    addBoiler(centre[0] + axis[0] * l - axis[1] * w, b.height + rise * (1 - 0.9 / halfWidth) - 0.3, centre[1] + axis[1] * l + axis[0] * w, blocks);
  }
}

function addWalls(b: Building, mesh: MeshBuilder, color: THREE.Color, metres: number, parapet: number): void {
  const foot = dim(color, 0.62);
  const under = dim(color, 0.8);
  let u = 0;
  b.footprint.forEach((p, i) => {
    const q = b.footprint[(i + 1) % b.footprint.length]!;
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (length < 0.01) return;
    const normal: Vec3 = [(q[1] - p[1]) / length, 0, -(q[0] - p[0]) / length];
    // Dirt and shade gather where the wall meets the ground and the eaves.
    const low = b.base + 0.7;
    mesh.wall(p, q, b.base, low, normal, color, metres, u, b.base ? color : foot);
    const top = b.height + parapet;
    if (parapet) {
      mesh.wall(p, q, low, top, normal, color, metres, u);
      mesh.wall(p, q, b.height, top, [-normal[0], 0, -normal[2]], color, metres, u);
    } else {
      mesh.wall(p, q, low, top - 0.7, normal, color, metres, u);
      mesh.wall(p, q, top - 0.7, top, normal, under, metres, u, color);
    }
    u += length;
  });
}

/** Hipped or gabled tile roof. Only footprints close to a rectangle get one; returns whether it did. */
function addTiledRoof(
  b: Building, hash: number, tiles: MeshBuilder, slabs: MeshBuilder, walls: MeshBuilder,
  wallColor: THREE.Color, wallMetres: number, metres: number,
): boolean {
  const box = boundingBox(b.footprint);
  if (signedArea(b.footprint) < box.halfLength * box.halfWidth * 4 * 0.74) return false;
  const { centre, axis: [ux, uz] } = box;
  const L = box.halfLength + EAVES;
  const W = box.halfWidth + EAVES;
  const y0 = b.height - 0.05;
  const rise = Math.min(MAX_RISE, W * PITCH);
  const pitch = rise / W;
  const gabled = hash > 0.6;
  const ridge = gabled ? L : Math.max(0.05, L - W);
  const at = (l: number, w: number, y: number): Vec3 => [centre[0] + ux * l - uz * w, y, centre[1] + uz * l + ux * w];
  const color = b.roof === 'slate' ? new THREE.Color(...PALETTE.slateRoof) : new THREE.Color(pick(PALETTE.roofTiles, positionHash(centre[1], centre[0])));
  const n = Math.hypot(1, pitch);
  const slope = W * n;

  for (const s of [1, -1]) {
    const normal: Vec3 = [(-uz * s * pitch) / n, 1 / n, (ux * s * pitch) / n];
    tiles.quad(
      [at(-L, W * s, y0), at(L, W * s, y0), at(ridge, 0, y0 + rise), at(-ridge, 0, y0 + rise)], normal, color,
      [[-L / metres, 0], [L / metres, 0], [ridge / metres, slope / metres], [-ridge / metres, slope / metres]],
    );
    if (gabled) {
      const l = (L - EAVES) * s;
      const w = W - EAVES;
      // The tiles are already above the wall's corners, so the gable starts with a low band and closes right under them.
      const [low, top] = [y0 + EAVES * pitch, y0 + rise];
      const uv = (a: number, y: number): [number, number] => [a / wallMetres, y / wallMetres];
      const out: Vec3 = [ux * s, 0, uz * s];
      walls.quad([at(l, -w, y0), at(l, w, y0), at(l, w, low), at(l, -w, low)], out, wallColor, [uv(-w, y0), uv(w, y0), uv(w, low), uv(-w, low)]);
      walls.triangle([at(l, -w, low), at(l, w, low), at(l, 0, top)], out, wallColor, [uv(-w, low), uv(w, low), uv(0, top)]);
      // The tiles seen from below at the open end.
      for (const side of [1, -1]) {
        slabs.quad([at(L * s, W * side, y0 - 0.04), at(l, W * side, y0 - 0.04), at(l, 0, y0 + rise - 0.04), at(L * s, 0, y0 + rise - 0.04)],
          [0, -1, 0], dim(new THREE.Color(0xffffff), 0.6));
      }
    } else {
      const run = L - ridge;
      const m = Math.hypot(1, rise / run);
      tiles.triangle([at(L * s, -W, y0), at(L * s, W, y0), at(ridge * s, 0, y0 + rise)],
        [(ux * s * (rise / run)) / m, 1 / m, (uz * s * (rise / run)) / m], color,
        [[-W / metres, 0], [W / metres, 0], [0, (run * m) / metres]]);
    }
  }
  const corner = (l: number, w: number): Point => {
    const p = at(l, w, 0);
    return [p[0], p[2]];
  };
  // Shops show dark rafters, homes a painted edge. A gable end is open, so its edge climbs with the tiles.
  const wooden = b.style === 'shop';
  const edge = wooden ? new THREE.Color(0.1, 0.07, 0.05) : new THREE.Color(0.68, 0.65, 0.59);
  const end = gabled ? L - EAVES : L;
  const eaves = [corner(-L, -W), corner(L, -W), corner(L, W), corner(-L, W)];
  slabs.flatPolygon([corner(-end, -W), corner(end, -W), corner(end, W), corner(-end, W)], y0 - (wooden ? 0.03 : 0.1), dim(edge, wooden ? 1.6 : 0.6), 3, false);
  eaves.forEach((p, i) => {
    if (!gabled || i % 2 === 0) slabs.beam(p, eaves[(i + 1) % 4]!, y0 - 0.1, y0 + 0.025, 0.06, edge, 3);
  });
  for (const s of gabled ? [1, -1] : []) {
    for (const side of [1, -1]) {
      for (const [out, facing] of [[L, 1], [L - 0.06, -1]] as const) {
        slabs.quad([at(out * s, W * side, y0 - 0.13), at(out * s, 0, y0 + rise - 0.13), at(out * s, 0, y0 + rise + 0.03), at(out * s, W * side, y0 + 0.03)], [ux * s * facing, 0, uz * s * facing], edge);
      }
    }
  }
  if (wooden) {
    for (let l = 0.3 - L; l < L; l += 0.75) for (const side of [1, -1]) slabs.beam(corner(l, side * (W - EAVES)), corner(l, side * (W - 0.05)), y0 - 0.17, y0 - 0.03, 0.09, edge, 3);
  }
  // Ridge cap.
  tiles.beam(corner(-ridge, 0), corner(ridge, 0), y0 + rise - 0.06, y0 + rise + 0.07, 0.24, color, metres);
  return true;
}

/** A strip of tiles that slopes down to the street in front of a flat roof. */
function addStreetTiles(b: Building, edge: number, tiles: MeshBuilder, slabs: MeshBuilder, walls: MeshBuilder, wallColor: THREE.Color, wallMetres: number, metres: number): void {
  const [p, q] = [b.footprint[edge]!, b.footprint[(edge + 1) % b.footprint.length]!];
  const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const [dx, dz] = [(q[0] - p[0]) / length, (q[1] - p[1]) / length];
  const { depth, rise } = STREET_TILES;
  const [low, high] = [b.height - 0.05, b.height - 0.05 + rise];
  const at = (t: number, back: number, y: number): Vec3 => [p[0] + dx * t - dz * back, y, p[1] + dz * t + dx * back];
  const n = Math.hypot(depth + EAVES, rise);
  const color = new THREE.Color(PALETTE.roofTiles[0]!);
  tiles.quad([at(0, -EAVES, low), at(length, -EAVES, low), at(length, depth, high), at(0, depth, high)],
    [(dz * rise) / n, (depth + EAVES) / n, (-dx * rise) / n], color, [[0, 0], [length / metres, 0], [length / metres, n / metres], [0, n / metres]]);
  const uv = (a: number, y: number): [number, number] => [a / wallMetres, y / wallMetres];
  walls.quad([at(0, depth, b.height), at(length, depth, b.height), at(length, depth, high), at(0, depth, high)], [-dz, 0, dx], wallColor, [uv(0, b.height), uv(length, b.height), uv(length, high), uv(0, high)]);
  const start = low + (rise * EAVES) / (depth + EAVES);
  for (const [t, s] of [[0, -1], [length, 1]] as const) {
    walls.quad([at(t, 0, low), at(t, depth, low), at(t, depth, high - 0.02), at(t, 0, start - 0.02)], [dx * s, 0, dz * s], wallColor, [uv(0, low), uv(depth, low), uv(depth, high), uv(0, start)]);
  }
  const trim = new THREE.Color(0.68, 0.65, 0.59);
  slabs.quad([at(0, -EAVES, low - 0.05), at(length, -EAVES, low - 0.05), at(length, 0, low - 0.05), at(0, 0, low - 0.05)], [0, -1, 0], dim(trim, 0.6));
  const [a, c] = [at(0, -EAVES, 0), at(length, -EAVES, 0)];
  slabs.beam([a[0], a[2]], [c[0], c[2]], low - 0.1, low + 0.025, 0.06, trim, 3);
}

function addFlatRoof(b: Building, slabs: MeshBuilder, details: Details | null): void {
  slabs.flatPolygon(b.footprint, b.height, new THREE.Color(PALETTE.flatRoof), 3);
  if (!details) return;
  const [cx, cz] = centroid(b.footprint);
  const wanted = Math.min(6, Math.floor(signedArea(b.footprint) / 60));
  for (let i = 0; i < wanted; i++) {
    const corner = b.footprint[Math.floor((i * b.footprint.length) / wanted)]!;
    const x = cx + (corner[0] - cx) * 0.55;
    const z = cz + (corner[1] - cz) * 0.55;
    if (pointInPolygon(x, z, b.footprint)) details.tanks.push({ x, y: b.height, z });
  }
}

/** Dark glass; at night somebody is home behind a good part of it. */
function windowGlass(): THREE.Material {
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x33424a, roughness: 0.05, metalness: 0.4, envMapIntensity: 1.5 });
  glass.userData.night = () => {
    glass.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vHome; varying vec2 vPane;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 home = floor(instanceMatrix[3].xyz * 4.0);
          float roll = fract(sin(dot(home, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          vPane = position.xy + 0.5;
          vHome = step(0.66, roll) * (0.35 + 0.65 * fract(roll * 17.0)) * mix(vec3(1.0, 0.62, 0.3), vec3(0.86, 0.9, 1.0), step(0.8, fract(roll * 31.0)));`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vHome; varying vec2 vPane;')
        // Brighter near the ceiling, with soft folds of a curtain.
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vHome * (0.3 + 0.5 * vPane.y) * (0.86 + 0.14 * sin(vPane.x * 40.0));');
    };
    glass.customProgramCacheKey = () => 'windows at night';
  };
  return glass;
}

function addDetails(b: Building, map: GameMap, out: Details): void {
  const { floors } = b;
  const plinth = b.base ? 0.05 : 0.3;
  const storey = (b.height - b.base - plinth) / floors;
  const annex = b.roof === 'metal';
  const tower = floors > 4;
  const doorEdge = b.base ? -1 : edgeFacingStreet(b, map);
  b.footprint.forEach((p, i) => {
    const q = b.footprint[(i + 1) % b.footprint.length]!;
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (length < 1.8) return;
    const dx = (q[0] - p[0]) / length;
    const dz = (q[1] - p[1]) / length;
    const normal: Point = [dz, -dx];
    const yaw = Math.atan2(normal[0], normal[1]);
    const bays = Math.max(1, Math.floor(length / (tower ? 3.4 : 3.8)));
    const doorBay = i === doorEdge ? Math.floor(bays / 2) : -1;
    for (let floor = 0; floor < floors; floor++) {
      for (let bay = 0; bay < bays; bay++) {
        const t = (length * (bay + 0.5)) / bays;
        const x = p[0] + dx * t;
        const z = p[1] + dz * t;
        const hash = positionHash(x + floor * 1.7, z);
        const y = b.base + floor * storey + plinth;
        if (floor === 0 && bay === doorBay) {
          out.doors.push({ x, y: 0.05, z, yaw, color: pick(PALETTE.door, hash) });
          continue;
        }
        if (tower && floor > 0 && bay % 2 === 0 && length > 7) out.balconies.push({ x, y, z, yaw });
        if (hash < (annex ? 0.6 : 0.12)) continue; // a plain bay now and then
        const wide = hash > 0.62;
        const w = wide ? 1.9 : hash > 0.3 ? 1.2 : 0.65;
        const h = hash > 0.3 ? 1.25 : 0.7;
        const cy = y + Math.min(2.15, storey - 0.35) - h / 2;
        out.windows.push({ x, y: cy, z, yaw, scale: [w, h, 1] });
        if (floor === 0 && !b.base && !tower && positionHash(z + 2, x) < 0.45) out.bars.push({ x, y: cy, z, yaw, scale: [w, h, 1] });
        const drop = [0.16, 0.16, 0.45, 1, 0.3][Math.floor(positionHash(z, x + floor) * 5)]!;
        out.shutters.push({ x, y: cy + h / 2 - 0.04, z, yaw, scale: [w, h * drop, 1] });
        if (positionHash(x, z + floor * 3) < 0.16 && length / bays > w + 1.6) {
          const s = t + w / 2 + 0.75;
          out.coolers.push({ x: p[0] + dx * s, y: y + 0.55, z: p[1] + dz * s, yaw });
        }
      }
    }
  });
}

function edgeFacingStreet(b: Building, map: GameMap): number {
  let best = Infinity;
  let edge = 0;
  b.footprint.forEach((p, i) => {
    const q = b.footprint[(i + 1) % b.footprint.length]!;
    // The entrances of a block are never in its short ends.
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) < (b.style === 'block' ? BLOCK_FRONT : 3)) return;
    const x = (p[0] + q[0]) / 2;
    const z = (p[1] + q[1]) / 2;
    for (const road of map.roads) {
      const d = distanceToPolyline(x, z, road.points);
      if (d < best) {
        best = d;
        edge = i;
      }
    }
  });
  return edge;
}

/** Unit window frame with a sill, facing +z; scaled to size per window. */
function windowFrame(): THREE.BufferGeometry {
  const mesh = new MeshBuilder();
  const white = new THREE.Color(1, 1, 1);
  const bar = (x0: number, x1: number, y0: number, y1: number, depth: number) => {
    const z = depth;
    mesh.quad([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, 1], white);
    mesh.quad([[x0, y0, 0], [x0, y0, z], [x0, y1, z], [x0, y1, 0]], [-1, 0, 0], white);
    mesh.quad([[x1, y0, 0], [x1, y0, z], [x1, y1, z], [x1, y1, 0]], [1, 0, 0], white);
    mesh.quad([[x0, y1, 0], [x1, y1, 0], [x1, y1, z], [x0, y1, z]], [0, 1, 0], white);
    mesh.quad([[x0, y0, 0], [x1, y0, 0], [x1, y0, z], [x0, y0, z]], [0, -1, 0], white);
  };
  bar(-0.5, -0.45, -0.5, 0.5, 0.08);
  bar(0.45, 0.5, -0.5, 0.5, 0.08);
  bar(-0.5, 0.5, 0.44, 0.5, 0.1);
  bar(-0.025, 0.025, -0.5, 0.5, 0.065);
  bar(-0.55, 0.55, -0.56, -0.48, 0.16);
  return mesh.geometry();
}

/** Security bars in front of a unit window. */
function windowBars(): THREE.BufferGeometry {
  const mesh = new MeshBuilder();
  const white = new THREE.Color(1, 1, 1);
  const strip = (x0: number, x1: number, y0: number, y1: number) => mesh.quad([[x0, y0, 0.2], [x1, y0, 0.2], [x1, y1, 0.2], [x0, y1, 0.2]], [0, 0, 1], white);
  for (let i = 0; i <= 9; i++) strip(-0.54 + i * 0.12 - 0.008, -0.54 + i * 0.12 + 0.008, -0.55, 0.55);
  for (const y of [-0.55, 0, 0.54]) strip(-0.55, 0.55, y - 0.012, y + 0.012);
  return mesh.geometry();
}

function balcony(): THREE.BufferGeometry {
  const mesh = new MeshBuilder();
  const white = new THREE.Color(1, 1, 1);
  mesh.flatPolygon([[-1.7, 0], [1.7, 0], [1.7, 1.5], [-1.7, 1.5]], -0.18, white, 1, false);
  mesh.flatPolygon([[-1.7, 0], [1.7, 0], [1.7, 1.5], [-1.7, 1.5]], 0, white);
  mesh.beam([-1.7, 1.45], [1.7, 1.45], -0.18, 1, 0.1, white, 1);
  mesh.beam([-1.65, 0], [-1.65, 1.45], -0.18, 1, 0.1, white, 1);
  mesh.beam([1.65, 0], [1.65, 1.45], -0.18, 1, 0.1, white, 1);
  return mesh.geometry();
}

function ribTexture(): THREE.Texture {
  const texture = canvasTexture(64, (c) => {
    const shade = c.createLinearGradient(0, 0, 64, 0);
    for (const [at, tone] of [[0, '#8c8c8c'], [0.25, '#ffffff'], [0.55, '#e4e4e4'], [1, '#8c8c8c']] as const) shade.addColorStop(at, tone);
    c.fillStyle = shade;
    c.fillRect(0, 0, 64, 64);
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.repeat.set(5, 1);
  return texture;
}

function coolerMaterials(): THREE.Material[] {
  const plain = new THREE.MeshStandardMaterial({ color: 0xe9e7e0, roughness: 0.5 });
  const front = new THREE.MeshStandardMaterial({ roughness: 0.5, map: canvasTexture(128, (c) => {
    c.fillStyle = '#e9e7e0';
    c.fillRect(0, 0, 128, 128);
    c.fillStyle = '#3a3d3e';
    c.beginPath();
    c.ellipse(50, 64, 38, 52, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#c9c8c2';
    c.lineWidth = 2;
    for (let r = 6; r < 40; r += 6) {
      c.beginPath();
      c.ellipse(50, 64, r, r * 1.36, 0, 0, Math.PI * 2);
      c.stroke();
    }
  }) });
  return [plain, plain, plain, plain, front, plain];
}
