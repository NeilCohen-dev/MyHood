import * as THREE from 'three';
import type { Point } from '../map/types.ts';

export type Vec3 = readonly [number, number, number];
export type Uv = readonly [number, number];
type Shade = THREE.Color | readonly THREE.Color[];

/** Collects coloured, textured triangles into one mesh, to keep draw calls low. */
export class MeshBuilder {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly uv: number[] = [];

  /** `shade` is one colour or one per corner. Winding is corrected to face along `normal`. */
  triangle(corners: readonly [Vec3, Vec3, Vec3], normal: Vec3, shade: Shade, uvs: readonly [Uv, Uv, Uv] = [[0, 0], [0, 0], [0, 0]]): void {
    const [a, b, c] = corners;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const facing =
      (u[1] * v[2] - u[2] * v[1]) * normal[0] + (u[2] * v[0] - u[0] * v[2]) * normal[1] + (u[0] * v[1] - u[1] * v[0]) * normal[2];
    for (const i of facing >= 0 ? [0, 1, 2] : [0, 2, 1]) {
      const color = shade instanceof THREE.Color ? shade : shade[i]!;
      this.position.push(...corners[i]!);
      this.normal.push(...normal);
      this.color.push(color.r, color.g, color.b);
      this.uv.push(...uvs[i]!);
    }
  }

  /** Four corners in order around the edge. */
  quad(c: readonly [Vec3, Vec3, Vec3, Vec3], normal: Vec3, shade: Shade, uv: readonly [Uv, Uv, Uv, Uv] = [[0, 0], [0, 0], [0, 0], [0, 0]]): void {
    const s = (i: number) => (shade instanceof THREE.Color ? shade : shade[i]!);
    this.triangle([c[0], c[1], c[2]], normal, [s(0), s(1), s(2)], [uv[0], uv[1], uv[2]]);
    this.triangle([c[0], c[2], c[3]], normal, [s(0), s(2), s(3)], [uv[0], uv[2], uv[3]]);
  }

  /** Upright rectangle over a ground line, textured in metres. */
  wall(a: Point, b: Point, y0: number, y1: number, normal: Vec3, shade: THREE.Color, metres: number, u0 = 0, footShade = shade): void {
    const u1 = u0 + Math.hypot(b[0] - a[0], b[1] - a[1]);
    const m = metres;
    this.quad(
      [[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], normal,
      [footShade, footShade, shade, shade], [[u0 / m, y0 / m], [u1 / m, y0 / m], [u1 / m, y1 / m], [u0 / m, y1 / m]],
    );
  }

  flatPolygon(ring: readonly Point[], y: number, color: THREE.Color, metres = 1, up = true): void {
    const contour = ring.map(([x, z]) => new THREE.Vector2(x, z));
    for (const face of THREE.ShapeUtils.triangulateShape(contour, [])) {
      const [a, b, c] = face.map((i) => ring[i]!) as [Point, Point, Point];
      const at = (p: Point): Vec3 => [p[0], y, p[1]];
      const uv = (p: Point): Uv => [p[0] / metres, p[1] / metres];
      this.triangle([at(a), at(b), at(c)], [0, up ? 1 : -1, 0], color, [uv(a), uv(b), uv(c)]);
    }
  }

  /** Box standing on the line a-b, used for walls, kerbs and beams. */
  beam(a: Point, b: Point, y0: number, y1: number, thickness: number, shade: THREE.Color, metres: number, footShade = shade): void {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.01) return;
    const nx = -(b[1] - a[1]) / length;
    const nz = (b[0] - a[0]) / length;
    const h = thickness / 2;
    const p = (q: Point, s: number): Point => [q[0] + nx * h * s, q[1] + nz * h * s];
    this.wall(p(a, 1), p(b, 1), y0, y1, [nx, 0, nz], shade, metres, 0, footShade);
    this.wall(p(a, -1), p(b, -1), y0, y1, [-nx, 0, -nz], shade, metres, 0, footShade);
    this.wall(p(a, 1), p(a, -1), y0, y1, [-nz, 0, nx], shade, metres, 0, footShade);
    this.wall(p(b, 1), p(b, -1), y0, y1, [nz, 0, -nx], shade, metres, 0, footShade);
    this.flatPolygon([p(a, 1), p(b, 1), p(b, -1), p(a, -1)], y1, shade, metres);
  }

  get isEmpty(): boolean {
    return this.position.length === 0;
  }

  geometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return geometry;
  }

  build(material: THREE.Material, castShadow = true): THREE.Mesh {
    const mesh = new THREE.Mesh(this.geometry(), material);
    mesh.receiveShadow = true;
    mesh.castShadow = castShadow;
    return mesh;
  }
}

export interface Spot {
  x: number;
  y: number;
  z: number;
  yaw?: number;
  /** Which way is up, for things that stand square on a slope. */
  up?: Vec3;
  scale?: Vec3;
  color?: THREE.ColorRepresentation;
}

export function instanced(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], spots: readonly Spot[], castShadow = true): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, spots.length));
  mesh.count = spots.length;
  spots.forEach((spot, i) => placeInstance(mesh, i, spot));
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  if (spots.length) mesh.computeBoundingSphere();
  return mesh;
}

const matrix = new THREE.Matrix4();
const turn = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
/** The turn that tips something upright onto a slope. */
export const lean = (up: Vec3) => new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(...up));
export function placeInstance(mesh: THREE.InstancedMesh, i: number, s: Spot): void {
  const [sx, sy, sz] = s.scale ?? [1, 1, 1];
  turn.setFromAxisAngle(UP, s.yaw ?? 0);
  if (s.up) turn.premultiply(lean(s.up));
  matrix.compose(new THREE.Vector3(s.x, s.y, s.z), turn, new THREE.Vector3(sx, sy, sz));
  mesh.setMatrixAt(i, matrix);
  if (s.color !== undefined) mesh.setColorAt(i, new THREE.Color(s.color));
}

/** Small parts that nobody can make out from afar: only the copies close to the player are drawn. `reach` stretches that distance for larger parts; copies nearer than `from` are left to a finer version. */
export function detail(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], spots: readonly Spot[], reach = 1, castShadow = false, from = 0): THREE.InstancedMesh {
  const mesh = instanced(geometry, material, spots, castShadow);
  mesh.frustumCulled = false;
  mesh.userData.spots = spots;
  mesh.userData.showNear = (x: number, z: number, distance: number) => {
    let n = 0;
    for (const spot of spots) {
      const away = Math.hypot(spot.x - x, spot.z - z) / distance;
      if (away >= from && away < reach) placeInstance(mesh, n++, spot);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  return mesh;
}

/** Physically based material from a photographed texture set. */
export function photoMaterial(set: { color: THREE.Texture; normal: THREE.Texture; arm: THREE.Texture }, options: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: set.color, normalMap: set.normal, roughnessMap: set.arm, aoMap: set.arm, vertexColors: true, ...options,
  });
}

/** Painted plaster: relief from the photo, colour only from the tint, since the photo itself is dark beige. */
export function plasterMaterial(set: { normal: THREE.Texture; arm: THREE.Texture }): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ normalMap: set.normal, roughnessMap: set.arm, vertexColors: true });
  // Real plaster is never one flat colour: broad fading, fine grain and rain streaks running down.
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vAt;
        float wHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float wNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(wHash(i), wHash(i + vec2(1, 0)), f.x), mix(wHash(i + vec2(0, 1)), wHash(i + vec2(1, 1)), f.x), f.y);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float along = vAt.x * 0.8 + vAt.z * 0.6;
        float fade = wNoise(vec2(along * 0.35, vAt.y * 0.5)) * 0.6 + wNoise(vec2(along * 1.7, vAt.y * 1.4)) * 0.4;
        float streak = smoothstep(0.62, 0.95, wNoise(vec2(along * 5.0, vAt.y * 0.35)));
        float grain = wNoise(vec2(along, vAt.y) * 28.0);
        diffuseColor.rgb *= (0.88 + 0.17 * fade) * (0.97 + 0.06 * grain);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.8, 0.77, 0.71), streak * 0.55);`);
  };
  return material;
}

/** Pulls a photographed material towards grey and breaks it up with large stains, so repeats and strong colours do not show. */
export function weathered(material: THREE.MeshStandardMaterial, saturation: number): THREE.MeshStandardMaterial {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vAt;
        float sHash(vec3 p) { p = fract(p * vec3(0.1031, 0.103, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
        float sNoise(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(sHash(i), sHash(i + vec3(1, 0, 0)), f.x), mix(sHash(i + vec3(0, 1, 0)), sHash(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(sHash(i + vec3(0, 0, 1)), sHash(i + vec3(1, 0, 1)), f.x), mix(sHash(i + vec3(0, 1, 1)), sHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, ${saturation.toFixed(2)});
        float stain = sNoise(vAt * 0.55) * 0.6 + sNoise(vAt * 2.1) * 0.4;
        diffuseColor.rgb *= 0.62 + 0.62 * stain;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.12, 0.1), 0.4 * smoothstep(0.62, 0.85, sNoise(vAt * vec3(1.3, 0.8, 1.3) + 17.0)));`);
  };
  return material;
}
