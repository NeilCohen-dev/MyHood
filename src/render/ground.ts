import * as THREE from 'three';
import { FIXTURES } from '../config/fixtures.ts';
import { ROAD_WIDTH } from '../config/mapConfig.ts';
import { PALETTE } from '../config/palette.ts';
import { STREETSCAPE } from '../config/streetStyles.ts';
import { boundingBox, distanceToPolyline, orientedBox, pointInPolygon, positionHash, signedArea } from '../map/geometry.ts';
import type { AreaKind, GameMap, Point, Road } from '../map/types.ts';
import type { Assets } from './assets.ts';
import { buildHills } from './hills.ts';
import { MeshBuilder, photoMaterial } from './meshBuilder.ts';

const MASK_SIZE = 4096;
const APRON = 320;
const PAVED = new Set<AreaKind>(['plaza', 'playground', 'island']);
const SHADE_SIZE = 2048;

/**
 * The ground, level except for the hills laid over it, whose material is chosen per pixel from a painted plan of the map.
 * Red is asphalt, green paving; blue is paint on asphalt and grass elsewhere; black is soil.
 */
export function buildGround(map: GameMap, { textures }: Assets, anisotropy: number): THREE.Object3D[] {
  const mask = new THREE.CanvasTexture(paintMask(map));
  mask.anisotropy = anisotropy;
  mask.flipY = false;
  const shade = new THREE.CanvasTexture(paintShade(map));
  shade.flipY = false;
  const layers = [textures.asphalt, textures.paving, textures.grass, textures.soil];
  const material = new THREE.MeshStandardMaterial({ roughness: 0.93 });
  // Lets three set up normal-map support; the real normals are mixed in the shader below.
  material.normalMap = textures.asphalt.normal;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMask = { value: mask };
    shader.uniforms.uShade = { value: shade };
    shader.uniforms.uHalf = { value: map.halfSize };
    layers.forEach((layer, i) => {
      shader.uniforms[`uColor${i}`] = { value: layer.color };
      if (i > 0) shader.uniforms[`uNormal${i}`] = { value: layer.normal };
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround; varying vec3 vSlope;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = position.xz; vSlope = normal;');
    const at = (i: number) => `vGround / ${layers[i]!.metres.toFixed(2)}`;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vGround; varying vec3 vSlope;
        uniform sampler2D uMask, uShade, uColor0, uColor1, uColor2, uColor3, uNormal1, uNormal2, uNormal3;
        uniform float uHalf;
        vec4 gWeight; float gPaint;
        float gHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float gNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), f.x), f.y);
        }`)
      .replace('#include <map_fragment>', `
        vec3 mask = texture2D(uMask, vGround / (2.0 * uHalf) + 0.5).rgb;
        if (max(abs(vGround.x), abs(vGround.y)) > uHalf) mask = vec3(0.0, 0.0, 0.5);
        float broad = gNoise(vGround * 0.13) * 0.6 + gNoise(vGround * 0.7) * 0.4;
        float asphalt = smoothstep(0.35, 0.65, mask.r);
        float paving = smoothstep(0.35, 0.65, mask.g) * (1.0 - asphalt);
        float rest = 1.0 - asphalt - paving;
        float grass = smoothstep(0.3, 0.62, broad + (mask.b - 0.5) * 0.9) * rest;
        gWeight = vec4(asphalt, paving, grass, rest - grass);
        // Road paint is worn: it breaks up where the noise is high.
        gPaint = asphalt * smoothstep(0.3, 0.7, mask.b) * (0.55 + 0.4 * gNoise(vGround * 9.0));
        vec3 ground = texture2D(uColor0, ${at(0)}).rgb * vec3(0.63, 0.62, 0.6) * gWeight.x
          + texture2D(uColor1, ${at(1)}).rgb * vec3(1.24, 0.97, 0.86) * gWeight.y
          + texture2D(uColor2, ${at(2)}).rgb * mix(vec3(0.85, 0.95, 0.7), vec3(0.5, 0.78, 0.36), smoothstep(0.6, 0.85, mask.b)) * gWeight.z
          + texture2D(uColor3, ${at(3)}).rgb * vec3(1.05, 0.98, 0.88) * gWeight.w;
        ground = mix(vec3(dot(ground, vec3(0.3, 0.59, 0.11))), ground, 0.72);
        // Large stains hide the repetition of the tiles.
        ground *= 0.78 + 0.4 * broad;
        ground *= 1.0 - 0.22 * asphalt * smoothstep(0.62, 0.8, gNoise(vGround * 0.45 + 31.0));
        // Oil and tyre marks along the lanes, then the soft dark that gathers beside walls and under trees.
        ground *= 1.0 - 0.16 * asphalt * smoothstep(0.55, 0.85, gNoise(vGround * vec2(2.3, 2.1) + 7.0));
        ground *= mix(0.42, 1.0, texture2D(uShade, vGround / (2.0 * uHalf) + 0.5).r);
        diffuseColor.rgb = mix(ground, vec3(0.78, 0.77, 0.73), gPaint);`)
      .replace('#include <normal_fragment_maps>', `
        vec3 relief = texture2D(normalMap, ${at(0)}).xyz * gWeight.x + texture2D(uNormal1, ${at(1)}).xyz * gWeight.y
          + texture2D(uNormal2, ${at(2)}).xyz * gWeight.z + texture2D(uNormal3, ${at(3)}).xyz * gWeight.w;
        relief = relief * 2.0 - 1.0;
        // Texture x runs east and texture y runs south, both along the slope.
        vec3 up = normalize(vSlope);
        vec3 relieved = normalize(vec3(up.y, -up.x, 0.0)) * relief.x + up * relief.z - normalize(vec3(0.0, -up.z, up.y)) * relief.y;
        normal = normalize((viewMatrix * vec4(normalize(relieved), 0.0)).xyz);`);
  };
  const size = (map.halfSize + APRON) * 2;
  const plane = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(plane, material);
  ground.receiveShadow = true;
  material.addEventListener('dispose', () => {
    mask.dispose();
    shade.dispose();
  });
  return [ground, ...buildHills(map.hills, material), buildPaint(map), buildKerbs(map, textures.concrete)];
}

const css = (r: number, g: number, b: number) => `rgb(${r} ${g} ${b})`;

function paintMask(map: GameMap): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = MASK_SIZE;
  const c = canvas.getContext('2d')!;
  c.fillStyle = css(0, 0, 128);
  c.fillRect(0, 0, MASK_SIZE, MASK_SIZE);
  const scale = MASK_SIZE / (map.halfSize * 2);
  c.setTransform(scale, 0, 0, scale, MASK_SIZE / 2, MASK_SIZE / 2);
  c.lineCap = c.lineJoin = 'round';
  const trace = (points: readonly Point[]) => {
    c.beginPath();
    for (const [x, z] of points) c.lineTo(x, z);
  };
  const stroke = (road: Road, width: number, color: string) => {
    trace(road.points);
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke();
  };
  for (const area of map.areas) {
    trace(area.polygon);
    c.fillStyle = css(0, 0, 255);
    if (area.kind === 'dirt' || area.kind === 'orchard') c.fillStyle = css(0, 0, area.kind === 'dirt' ? 30 : 70);
    if (!PAVED.has(area.kind) && area.kind !== 'parking') c.fill();
  }
  // Watered gardens close to the homes, dry ground further away.
  for (const { footprint } of map.buildings) {
    if (positionHash(footprint[0]![1], footprint[0]![0]) > 0.75) continue;
    trace([...footprint, footprint[0]!, footprint[1]!]);
    c.lineWidth = 17;
    c.strokeStyle = css(0, 0, 215);
    c.stroke();
  }
  // Paved yard around each house, wider at some than at others.
  for (const { footprint } of map.buildings) {
    trace([...footprint, footprint[0]!, footprint[1]!]);
    c.lineWidth = 2.6 + positionHash(...footprint[0]!) * 5;
    c.strokeStyle = css(0, 255, 0);
    c.stroke();
  }
  for (const area of map.areas) {
    if (!PAVED.has(area.kind)) continue;
    trace(area.polygon);
    c.fillStyle = css(0, 255, 0);
    c.fill();
  }
  // Lawns reach right up to the paving around a building.
  for (const area of map.areas) {
    if (area.kind !== 'lawn') continue;
    trace(area.polygon);
    c.fillStyle = css(0, 0, 255);
    c.fill();
  }
  const driven = map.roads.filter((r) => r.kind === 'main' || r.kind === 'street' || r.kind === 'lane');
  for (const road of map.roads) if (road.kind === 'path') stroke(road, ROAD_WIDTH.path, css(0, 255, 0));
  for (const road of driven) stroke(road, ROAD_WIDTH[road.kind] + STREETSCAPE.sidewalkWidth * 2, css(0, 255, 0));
  // Car parks are asphalt, also where a footpath leads through them or they reach the road across the pavement.
  for (const area of map.areas) {
    if (area.kind !== 'parking') continue;
    trace(area.polygon);
    c.fillStyle = css(255, 0, 0);
    c.fill();
  }
  for (const road of map.roads) if (road.kind !== 'path') stroke(road, ROAD_WIDTH[road.kind], css(255, 0, 0));

  for (const { at, u } of parkingBays(map)) {
    trace(orientedBox(at, u, BAY_LENGTH / 2, STREETSCAPE.bayWidth / 2));
    c.fillStyle = css(0, 255, 0);
    c.fill();
  }

  // Traffic islands lie on top of the asphalt.
  for (const area of map.areas) {
    if (area.kind !== 'island') continue;
    trace(area.polygon);
    c.fillStyle = css(0, 0, 105);
    c.fill();
  }
  return canvas;
}

const BAY_LENGTH = STREETSCAPE.carSlot;

/** Paved bays under the cars parked along main streets. */
function parkingBays(map: GameMap): { at: Point; u: Point }[] {
  const main = map.roads.filter((r) => r.kind === 'main');
  const offset = ROAD_WIDTH.main / 2 + STREETSCAPE.bayOffset;
  return map.cars.filter(({ at }) => main.some((r) => Math.abs(distanceToPolyline(at[0], at[1], r.points) - offset) < 0.2))
    .map(({ at, yaw }) => ({ at, u: [-Math.sin(yaw), -Math.cos(yaw)] }));
}

/** Road paint as thin shapes just above the ground, so its edges stay sharp. */
function buildPaint(map: GameMap): THREE.Mesh {
  const mesh = new MeshBuilder();
  const white = new THREE.Color(0.74, 0.73, 0.69);
  const quad = (ring: readonly Point[]) => mesh.flatPolygon(ring, 0.012, white);
  zebraStripes(map.roads).forEach(quad);
  const islands = map.areas.filter((a) => a.kind === 'island').map((a) => a.polygon);
  const rings = map.roads.filter((r) => r.kind === 'lane').flatMap((r) => r.points);
  for (const road of map.roads) {
    if (road.kind !== 'main') continue;
    let along = 0;
    for (let i = 0; i + 1 < road.points.length; i++) {
      const [a, b] = [road.points[i]!, road.points[i + 1]!];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const u: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      for (let t = 2.5 - (along % 5); t < length; t += 5) {
        const at: Point = [a[0] + u[0] * t, a[1] + u[1] * t];
        if (t < 1 || t > length - 1 || rings.some((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) < 11)) continue;
        if (islands.some((ring) => pointInPolygon(at[0], at[1], ring) || distanceToPolyline(at[0], at[1], ring, true) < 2.2)) continue;
        quad(orientedBox(at, u, 1, 0.065));
      }
      along += length;
    }
  }
  for (const { kind, polygon } of map.areas) if (kind === 'pitch' && polygon.length === 4 && signedArea(polygon) > 2500) footballLines(polygon).forEach(quad);
  for (const { kind, at, yaw } of map.fixtures) {
    const along: Point = [Math.sin(yaw), Math.cos(yaw)];
    const [w, d] = FIXTURES[kind].size;
    if (kind === 'bayLine') quad(orientedBox(at, along, d / 2, w / 2));
    if (kind === 'crossing') for (let x = -w / 2 + 0.3; x < w / 2; x += 0.95) quad(orientedBox([at[0] + along[1] * x, at[1] - along[0] * x], along, d / 2, 0.25));
    if (kind === 'disabledBay') disabledBay(at, along, w, d).forEach(([ring, blue]) => mesh.flatPolygon(ring, blue ? 0.011 : 0.013, blue ? BLUE : white));
  }
  for (const { at, u } of parkingBays(map)) {
    for (const s of [-1, 1]) quad(orientedBox([at[0] + (u[0] * s * BAY_LENGTH) / 2, at[1] + (u[1] * s * BAY_LENGTH) / 2], [-u[1], u[0]], STREETSCAPE.bayWidth / 2, 0.05));
  }
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGround;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vGround;
        float pHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float pNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(pHash(i), pHash(i + vec2(1, 0)), f.x), mix(pHash(i + vec2(0, 1)), pHash(i + vec2(1, 1)), f.x), f.y);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Worn by tyres: speckled everywhere, bare in patches.
        diffuseColor.a = (0.62 + 0.38 * pNoise(vGround * 60.0)) * mix(0.35, 0.95, smoothstep(0.25, 0.6, pNoise(vGround * 2.2) * 0.6 + pNoise(vGround * 11.0) * 0.4));`);
  };
  const paint = mesh.build(material, false);
  paint.renderOrder = 1;
  return paint;
}

/** Touchlines, halfway line, centre circle and penalty areas of a football field. */
function footballLines(polygon: readonly Point[]): Point[][] {
  const { centre, axis: [ux, uz], halfLength, halfWidth } = boundingBox(polygon);
  const [L, W] = [halfLength - 3, halfWidth - 3];
  const at = (l: number, w: number): Point => [centre[0] + ux * l - uz * w, centre[1] + uz * l + ux * w];
  const along = (l: number, w: number, half: number) => orientedBox(at(l, w), [ux, uz], half, 0.06);
  const across = (l: number, w: number, half: number) => orientedBox(at(l, w), [-uz, ux], half, 0.06);
  const circle = Array.from({ length: 36 }, (_, i) => (i * Math.PI) / 18);
  const [boxDepth, boxHalf] = [L * 0.3, W * 0.58];
  return [
    along(0, W, L), along(0, -W, L), across(L, 0, W), across(-L, 0, W), across(0, 0, W),
    ...[1, -1].flatMap((s) => [across(s * (L - boxDepth), 0, boxHalf), along(s * (L - boxDepth / 2), boxHalf, boxDepth / 2), along(s * (L - boxDepth / 2), -boxHalf, boxDepth / 2)]),
    ...circle.map((a) => orientedBox(at(Math.cos(a) * 7, Math.sin(a) * 7), [-ux * Math.sin(a) - uz * Math.cos(a), -uz * Math.sin(a) + ux * Math.cos(a)], 0.65, 0.06)),
  ];
}

const BLUE = new THREE.Color(0.07, 0.25, 0.5);
/** Blue bay with a white border and the wheelchair sign, facing the way in. */
function disabledBay(at: Point, along: Point, w: number, d: number): [Point[], boolean][] {
  const local = (x: number, z: number): Point => [at[0] + along[1] * x + along[0] * z, at[1] - along[0] * x + along[1] * z];
  const bar = (x: number, z: number, half: number, thick: number, turn = 0) => orientedBox(local(x, z), [along[1] * Math.cos(turn) + along[0] * Math.sin(turn), -along[0] * Math.cos(turn) + along[1] * Math.sin(turn)], half, thick);
  const arc = Array.from({ length: 12 }, (_, i) => 0.35 + (i * 4.4) / 12);
  return [
    [bar(0, 0, w / 2, d / 2), true],
    ...([bar(0, d / 2, w / 2, 0.06), bar(0, -d / 2, w / 2, 0.06), bar(w / 2, 0, 0.06, d / 2), bar(-w / 2, 0, 0.06, d / 2),
      // Head, back, seat, leg and wheel.
      bar(-0.12, -0.78, 0.12, 0.12), bar(-0.1, -0.28, 0.07, 0.36), bar(0.14, 0.02, 0.26, 0.07), bar(0.44, 0.3, 0.07, 0.3), bar(0.55, 0.58, 0.15, 0.06), bar(0.08, -0.3, 0.2, 0.05),
      ...arc.map((a) => bar(-0.05 + Math.cos(a) * 0.5, 0.25 + Math.sin(a) * 0.5, 0.11, 0.05, a + Math.PI / 2)),
    ].map((ring): [Point[], boolean] => [ring, false])),
  ];
}

/** Crossings on every street that ends in a roundabout. */
function zebraStripes(roads: readonly Road[]): Point[][] {
  const rings = roads.filter((r) => r.kind === 'lane').flatMap((r) => r.points);
  const stripes: Point[][] = [];
  for (const road of roads) {
    if (road.kind !== 'main' && road.kind !== 'street') continue;
    for (const [end, next] of [[road.points[0]!, road.points[1]!], [road.points.at(-1)!, road.points.at(-2)!]] as const) {
      const length = Math.hypot(next[0] - end[0], next[1] - end[1]);
      if (length < 7 || !rings.some((p) => Math.hypot(p[0] - end[0], p[1] - end[1]) < 0.5)) continue;
      const u: Point = [(next[0] - end[0]) / length, (next[1] - end[1]) / length];
      const half = ROAD_WIDTH[road.kind] / 2 - 0.3;
      for (let w = -half; w < half; w += 1) {
        stripes.push(orientedBox([end[0] + u[0] * 6.2 - u[1] * (w + 0.25), end[1] + u[1] * 6.2 + u[0] * (w + 0.25)], u, 1.6, 0.27));
      }
    }
  }
  return stripes;
}

/** Ambient shade baked from the plan: dark close to walls and trunks, fading out over a metre or two. */
function paintShade(map: GameMap): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SHADE_SIZE;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, SHADE_SIZE, SHADE_SIZE);
  const scale = SHADE_SIZE / (map.halfSize * 2);
  const layer = (blur: number, alpha: number, paint: () => void) => {
    c.save();
    c.setTransform(scale, 0, 0, scale, SHADE_SIZE / 2, SHADE_SIZE / 2);
    c.filter = `blur(${(blur * scale).toFixed(1)}px)`;
    c.fillStyle = c.strokeStyle = `rgba(0,0,0,${alpha})`;
    paint();
    c.restore();
  };
  // One path per layer keeps the slow blur to a handful of passes.
  const rings = (list: readonly (readonly Point[])[]) => {
    c.beginPath();
    for (const ring of list) {
      ring.forEach(([x, z], i) => (i ? c.lineTo(x, z) : c.moveTo(x, z)));
      c.closePath();
    }
    c.fill();
  };
  const homes = map.buildings.filter((b) => !b.base).map((b) => b.footprint);
  layer(1.6, 0.55, () => rings(homes));
  layer(0.5, 0.5, () => rings(homes));
  layer(0.45, 0.55, () => {
    c.beginPath();
    for (const { from, to } of map.barriers) {
      c.moveTo(from[0], from[1]);
      c.lineTo(to[0], to[1]);
    }
    c.lineWidth = 0.6;
    c.stroke();
  });
  layer(0.9, 0.4, () => rings(map.trees.map(({ at: [x, z] }) => [[x - 1.2, z - 1.2], [x + 1.2, z - 1.2], [x + 1.2, z + 1.2], [x - 1.2, z + 1.2]] as Point[])));
  return canvas;
}

/** Raised kerb stones; red and white beside junctions, where parking is forbidden. */
function buildKerbs(map: GameMap, concrete: Assets['textures']['concrete']): THREE.Mesh {
  const mesh = new MeshBuilder();
  const [plain, white] = PALETTE.kerb.map((c) => new THREE.Color(c).multiplyScalar(2.1)) as [THREE.Color, THREE.Color];
  const red = new THREE.Color(PALETTE.kerbRed).multiplyScalar(1.9);
  const driven = map.roads.filter((r) => r.kind !== 'path');
  const bays = parkingBays(map);
  const carParks = map.areas.filter((a) => a.kind === 'parking').map((a) => a.polygon);
  const inBay = (x: number, z: number) => bays.some(({ at, u }) => {
    const [dx, dz] = [x - at[0], z - at[1]];
    return Math.abs(dx * u[0] + dz * u[1]) < BAY_LENGTH / 2 && Math.abs(dz * u[0] - dx * u[1]) < STREETSCAPE.bayWidth / 2 + 0.2;
  });
  for (const road of driven) {
    if (road.kind === 'service') continue;
    const offset = ROAD_WIDTH[road.kind] / 2 + 0.07;
    for (const side of [-1, 1]) {
      let stone = 0;
      for (let i = 0; i + 1 < road.points.length; i++) {
        const a = road.points[i]!;
        const b = road.points[i + 1]!;
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const ux = (b[0] - a[0]) / length;
        const uz = (b[1] - a[1]) / length;
        const at = (t: number, out = 0): Point => [a[0] + ux * t - uz * (offset + out) * side, a[1] + uz * t + ux * (offset + out) * side];
        for (let t = 0; t < length; t += 1, stone++) {
          const end = Math.min(length, t + 1);
          const [x, z] = at((t + end) / 2);
          let gap = Infinity;
          for (const other of driven) {
            const d = distanceToPolyline(x, z, other.points) - ROAD_WIDTH[other.kind] / 2;
            if (other === road ? d < 0.05 : true) gap = Math.min(gap, other === road ? -1 : d);
          }
          if (gap < 0.05 || carParks.some((ring) => pointInPolygon(x, z, ring))) continue;
          if (inBay(x, z)) {
            // The kerb steps back behind the bay; a flat pale strip marks the edge of the road.
            const [back, edge] = [STREETSCAPE.bayOffset + STREETSCAPE.bayWidth / 2 + 0.02, STREETSCAPE.bayOffset - STREETSCAPE.bayWidth / 2 - 0.1];
            mesh.beam(at(t, back), at(end - 0.015, back), 0, 0.13, 0.16, plain, concrete.metres);
            mesh.beam(at(t, edge), at(end - 0.01, edge), 0, 0.018, 0.34, white, concrete.metres);
            continue;
          }
          const nearJunction = gap < 7;
          const color = nearJunction ? (stone % 2 ? red : white) : plain;
          mesh.beam(at(t), at(end - 0.015), 0, 0.13, 0.16, color, concrete.metres);
        }
      }
    }
  }
  const isOpen = (x: number, z: number, own: readonly Point[]) => carParks.some((ring) => ring !== own && pointInPolygon(x, z, ring))
    || driven.some((r) => distanceToPolyline(x, z, r.points) < ROAD_WIDTH[r.kind] / 2 + (r.kind === 'service' ? 0.4 : STREETSCAPE.sidewalkWidth + 0.2));
  const islands = PALETTE.islandKerb.map((c) => new THREE.Color(c).multiplyScalar(2.1));
  for (const { kind, polygon } of map.areas) {
    if (kind !== 'island' && kind !== 'parking' && kind !== 'lawn') continue;
    let stone = 0;
    polygon.forEach((a, i) => {
      const b = polygon[(i + 1) % polygon.length]!;
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const at = (t: number): Point => [a[0] + ((b[0] - a[0]) * t) / length, a[1] + ((b[1] - a[1]) * t) / length];
      for (let t = 0; t < length; t += 1) {
        const [from, to] = [at(t), at(Math.min(length, t + 0.985))];
        if (kind === 'island') mesh.beam(from, to, 0, 0.15, 0.18, islands[stone++ % 2]!, concrete.metres);
        else if (kind === 'lawn') mesh.beam(from, to, 0, 0.1, 0.14, plain, concrete.metres);
        // A low edge of pale stones keeps car parks apart from the paving around them, open where cars drive through.
        else if (!isOpen((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, polygon)) mesh.beam(from, to, 0, 0.045, 0.2, plain, concrete.metres);
      }
    });
  }
  return mesh.build(photoMaterial(concrete), false);
}
