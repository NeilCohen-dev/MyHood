import * as THREE from 'three';
import { positionHash } from '../map/geometry.ts';
import type { GameMap } from '../map/types.ts';
import type { Assets } from './assets.ts';
import { instanced, type Spot } from './meshBuilder.ts';

const FRONDS = 84;
const SEGMENTS = 6;

/** Date palms, one unit tall and scaled per tree: a rough trunk, a skirt of cut stems and arching fronds. */
export function buildPalms(map: GameMap, { textures }: Assets): THREE.Object3D[] {
  const spots = map.trees.filter((t) => t.kind === 'palm').map(({ at: [x, z], height }): Spot => {
    const hash = positionHash(x, z);
    return { x, y: 0, z, yaw: hash * 6.28, scale: [height, height, height] };
  });
  if (spots.length === 0) return [];
  const leaf = frondTexture();
  const green = new THREE.MeshStandardMaterial({ map: leaf, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.75, vertexColors: true });
  green.alphaToCoverage = true;
  const fronds = instanced(frondGeometry(), green, spots);
  fronds.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leaf, alphaTest: 0.35, side: THREE.DoubleSide });
  return [instanced(trunkGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, normalMap: textures.bark.normal }), spots), fronds];
}

/** A trunk covered in the stumps of old fronds: overlapping scales, each a little different, thicker under the crown. */
function trunkGeometry(): THREE.BufferGeometry {
  const [around, rows, steps, top] = [66, 44, 5, 0.735];
  const position: number[] = [];
  const color: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const scales = 11;
  const [dark, light] = [new THREE.Color(0x241c15), new THREE.Color(0x7a6650)];
  const tone = new THREE.Color();
  for (let j = 0; j <= rows * steps; j++) {
    const v = j / steps;
    for (let i = 0; i <= around; i++) {
      const row = Math.min(rows - 1, Math.floor(v));
      const u = ((i % around) / around) * scales + (row % 2) * 0.5;
      const cell = Math.floor(u) % scales;
      const hash = positionHash(cell + 1, row + 3);
      const across = Math.abs(u - Math.floor(u) - 0.5) * 2;
      const up = v - row;
      // Each stump leans outwards towards its cut end and stops at its own height.
      const cut = 0.72 + hash * 0.28;
      const stump = up < cut ? (up / cut) ** 0.8 * (1 - across ** 2.4) : 0;
      const h = (j / (rows * steps)) * top;
      const crown = Math.max(0, (h - 0.6) / 0.135);
      const r = 0.0245 + 0.006 * Math.max(0, 1 - h * 14) + crown * 0.012 + stump * (0.0052 + hash * 0.004) * (1 + crown);
      const turn = (i / around) * Math.PI * 2;
      position.push(Math.cos(turn) * r, h, Math.sin(turn) * r);
      tone.lerpColors(dark, light, Math.min(1, stump * (0.45 + hash * 0.6)));
      color.push(tone.r, tone.g, tone.b);
      uv.push((i / around) * 3, h * 20);
      if (j < rows * steps && i < around) {
        const k = j * (around + 1) + i;
        index.push(k, k + around + 1, k + 1, k + 1, k + around + 1, k + around + 2);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function frondGeometry(): THREE.BufferGeometry {
  const position: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  for (let i = 0; i < FRONDS; i++) {
    const turn = i * 2.39996;
    const age = i / FRONDS; // young fronds stand up, old ones hang
    const reach = 0.27 + positionHash(i, 7) * 0.1;
    let pitch = 1.35 - age * 1.55;
    let r = 0.012;
    let y = 0.735 - age * 0.02;
    const rows: { r: number; y: number }[] = [{ r, y }];
    for (let s = 0; s < SEGMENTS; s++) {
      r += (Math.cos(pitch) * reach) / SEGMENTS;
      y += (Math.sin(pitch) * reach) / SEGMENTS;
      pitch -= 0.2 + age * 0.06;
      rows.push({ r, y });
    }
    const tone = 0.4 + (1 - age) * 0.34 + positionHash(i, 3) * 0.1;
    for (let s = 0; s < SEGMENTS; s++) {
      // Two half blades per piece, folded along the stem.
      for (const side of [-1, 1]) {
        const at = (k: number, w: number) => {
          const row = rows[k]!;
          const across = w * 0.042 * side;
          return [Math.cos(turn) * row.r - Math.sin(turn) * across, row.y - Math.abs(w) * 0.016, Math.sin(turn) * row.r + Math.cos(turn) * across];
        };
        const corner = [at(s, 0), at(s + 1, 0), at(s + 1, 1), at(s, 1)];
        const texture = [[0.5, s / SEGMENTS], [0.5, (s + 1) / SEGMENTS], [0.5 + side * 0.5, (s + 1) / SEGMENTS], [0.5 + side * 0.5, s / SEGMENTS]];
        for (const k of [0, 1, 2, 0, 2, 3]) {
          position.push(...corner[k]!);
          uv.push(...texture[k]!);
          color.push(tone * 0.92, tone, tone * 0.82);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Stem in the middle with narrow leaflets pointing outwards and towards the tip. */
function frondTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 512;
  const c = canvas.getContext('2d')!;
  c.fillStyle = 'rgba(110,130,80,0)';
  c.fillRect(0, 0, 128, 512);
  c.lineCap = 'round';
  for (let i = 0; i < 100; i++) {
    const y = 500 - i * 4.8; // canvas y runs down, texture v runs up
    const length = 62 * Math.sin(Math.PI * Math.min(1, 0.2 + (i / 100) * 0.8)) ** 0.6 * (0.78 + positionHash(i, 5) * 0.24);
    for (const side of [-1, 1]) {
      c.strokeStyle = `rgb(${120 + (i % 3) * 12} ${142 + (i % 4) * 9} ${86 + (i % 3) * 8})`;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(64, y);
      c.lineTo(64 + side * length, y - length * 0.55);
      c.stroke();
    }
  }
  c.strokeStyle = '#a9a26c';
  c.lineWidth = 5;
  c.beginPath();
  c.moveTo(64, 512);
  c.lineTo(64, 14);
  c.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
