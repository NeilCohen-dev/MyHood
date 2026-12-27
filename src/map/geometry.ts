import type { Point, Road } from './types.ts';

export function signedArea(ring: readonly Point[]): number {
  let sum = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    sum += a[0] * b[1] - b[0] * a[1];
  });
  return sum / 2;
}

export function centroid(points: readonly Point[]): Point {
  let x = 0;
  let z = 0;
  for (const p of points) {
    x += p[0];
    z += p[1];
  }
  return [x / points.length, z / points.length];
}

export function pointInPolygon(x: number, z: number, ring: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[j]!;
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

export function closestOnSegment(x: number, z: number, a: Point, b: Point): Point {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / lengthSq));
  return [a[0] + dx * t, a[1] + dz * t];
}

export function distanceToPolyline(x: number, z: number, points: readonly Point[], closed = false): number {
  let best = Infinity;
  const segments = closed ? points.length : points.length - 1;
  for (let i = 0; i < segments; i++) {
    const c = closestOnSegment(x, z, points[i]!, points[(i + 1) % points.length]!);
    best = Math.min(best, Math.hypot(x - c[0], z - c[1]));
  }
  return best;
}

/** Name of the closest named road within `maxDistance`, or null. */
export function nearestRoadName(x: number, z: number, roads: readonly Road[], maxDistance: number): string | null {
  let best = maxDistance;
  let name: string | null = null;
  for (const road of roads) {
    if (!road.name) continue;
    const d = distanceToPolyline(x, z, road.points);
    if (d < best) {
      best = d;
      name = road.name;
    }
  }
  return name;
}

/** Repeatable 0..1 value from a position, so re-importing gives the same map. */
export function positionHash(x: number, z: number): number {
  let h = Math.imul(Math.round(x * 100), 374761393) ^ Math.imul(Math.round(z * 100), 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Rectangle around `centre`, with `axis` (unit length) along its long side. Positive signed area. */
export function orientedBox(centre: Point, axis: Point, halfLength: number, halfWidth: number): Point[] {
  const [ux, uz] = axis;
  const corner = (l: number, w: number): Point => [centre[0] + ux * l - uz * w, centre[1] + uz * l + ux * w];
  return [corner(-halfLength, -halfWidth), corner(halfLength, -halfWidth), corner(halfLength, halfWidth), corner(-halfLength, halfWidth)];
}

/** Smallest rectangle that holds the ring, with its longer side along `axis`. */
export function boundingBox(ring: readonly Point[]): { centre: Point; axis: Point; halfLength: number; halfWidth: number } {
  let best = { centre: ring[0]!, axis: [1, 0] as Point, halfLength: 0, halfWidth: 0 };
  let bestArea = Infinity;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.01) return;
    const u: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const along = ring.map((p) => p[0] * u[0] + p[1] * u[1]);
    const across = ring.map((p) => -p[0] * u[1] + p[1] * u[0]);
    const [l0, l1, w0, w1] = [Math.min(...along), Math.max(...along), Math.min(...across), Math.max(...across)];
    const area = (l1 - l0) * (w1 - w0);
    if (area >= bestArea) return;
    bestArea = area;
    const [l, w] = [(l0 + l1) / 2, (w0 + w1) / 2];
    const centre: Point = [u[0] * l - u[1] * w, u[1] * l + u[0] * w];
    best = l1 - l0 >= w1 - w0
      ? { centre, axis: u, halfLength: (l1 - l0) / 2, halfWidth: (w1 - w0) / 2 }
      : { centre, axis: [-u[1], u[0]], halfLength: (w1 - w0) / 2, halfWidth: (l1 - l0) / 2 };
  });
  return best;
}

/** Distance to the ring's edge: positive inside, negative outside. */
export function depthInside(x: number, z: number, ring: readonly Point[]): number {
  const d = distanceToPolyline(x, z, ring, true);
  return pointInPolygon(x, z, ring) ? d : -d;
}

/** Where segment a-b crosses c-d, or null. */
export function crossing(a: Point, b: Point, c: Point, d: Point): Point | null {
  const [rx, rz, sx, sz] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
  const cross = rx * sz - rz * sx;
  if (Math.abs(cross) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / cross;
  const u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / cross;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + rx * t, a[1] + rz * t] : null;
}
