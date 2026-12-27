import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** One coloured piece of a small model. Turns are applied x, then y, then z, before moving. */
export function piece(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation, at: readonly [number, number, number], turn: readonly [number, number, number] = [0, 0, 0]): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  flat.rotateX(turn[0]).rotateY(turn[1]).rotateZ(turn[2]).translate(...at);
  const tint = new THREE.Color(color);
  const colors = new Float32Array(flat.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([tint.r, tint.g, tint.b], i);
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  flat.deleteAttribute('uv');
  return flat;
}

export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
export const pipe = (length: number, radius = 0.035, sides = 8) => new THREE.CylinderGeometry(radius, radius, length, sides);

/** Joins pieces into one geometry, so a whole model costs one draw call. */
export function joined(pieces: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const result = mergeGeometries(pieces);
  if (!result) throw new Error('Model pieces do not match');
  for (const p of pieces) p.dispose();
  return result;
}
