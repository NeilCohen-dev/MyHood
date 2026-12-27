import * as THREE from 'three';
import { positionHash } from '../map/geometry.ts';

/** Side of the repeating square, in metres. */
export const STONEWORK_METRES = 3.2;

/** Rough limestone rubble set in mortar, as in the low walls along the street. Drawn once and repeated. */
export function stonework(): THREE.MeshStandardMaterial {
  const size = 768;
  const [columns, rows] = [11, 13];
  const height = new Float32Array(size * size);
  const colour = new Uint8ClampedArray(size * size * 4);
  const wrap = (v: number, n: number) => ((v % n) + n) % n;
  const grain = (x: number, y: number, cells: number) => {
    const [u, v] = [(x / size) * cells, (y / size) * cells];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [f, g] = [u - i, v - j];
    const at = (a: number, b: number) => positionHash(wrap(i + a, cells) + cells, wrap(j + b, cells) * 1.7);
    return (at(0, 0) * (1 - f) + at(1, 0) * f) * (1 - g) + (at(0, 1) * (1 - f) + at(1, 1) * f) * g;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const bend = grain(x, y, 24) - 0.5;
      const u = (x / size) * columns + bend * 0.28;
      const v = (y / size) * rows + bend * 0.28;
      let first = 9;
      let second = 9;
      let stone = 0;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const [cx, cy] = [Math.floor(u) + i, Math.floor(v) + j];
          const [kx, ky] = [wrap(cx, columns), wrap(cy, rows)];
          const dx = cx + 0.18 + 0.64 * positionHash(kx + 0.3, ky + 5.1) - u;
          const dy = cy + 0.18 + 0.64 * positionHash(kx + 7.7, ky + 0.9) - v;
          const d = Math.hypot(dx, dy);
          if (d < first) {
            second = first;
            first = d;
            stone = positionHash(kx * 3.1 + 1, ky * 2.3 + 2);
          } else if (d < second) second = d;
        }
      }
      const rise = Math.min(1, Math.max(0, (second - first - 0.05) / 0.22));
      const fine = grain(x, y, 96) * 0.6 + grain(x, y, 192) * 0.4;
      const i = y * size + x;
      height[i] = Math.sqrt(rise) * 1.6 + fine * 0.35;
      const lit = (rise > 0 ? 0.74 + stone * 0.24 : 0.6) * (0.84 + fine * 0.26) * (0.72 + 0.28 * Math.min(1, rise * 3 + (rise === 0 ? 0.7 : 0)));
      const warm = positionHash(stone * 91, 3);
      colour.set([245 * lit, (226 + 10 * (1 - warm)) * lit, (182 + 34 * (1 - warm)) * lit, 255], i * 4);
    }
  }
  const relief = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = height[y * size + wrap(x - 1, size)]! - height[y * size + wrap(x + 1, size)]!;
      const dy = height[wrap(y + 1, size) * size + x]! - height[wrap(y - 1, size) * size + x]!;
      const n = Math.hypot(dx, dy, 0.55);
      relief.set([(dx / n) * 127 + 128, (dy / n) * 127 + 128, (0.55 / n) * 127 + 128, 255], (y * size + x) * 4);
    }
  }
  const texture = (data: Uint8ClampedArray, space: THREE.ColorSpace) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), size, size), 0, 0);
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = space;
    t.anisotropy = 8;
    return t;
  };
  return new THREE.MeshStandardMaterial({ map: texture(colour, THREE.SRGBColorSpace), normalMap: texture(relief, THREE.NoColorSpace), roughness: 0.95, vertexColors: true });
}
