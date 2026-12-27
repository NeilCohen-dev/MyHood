import type { CarModelName } from '../config/carModels.ts';

type Curve = readonly (readonly [t: number, value: number])[];
export interface CarShape {
  length: number;
  width: number;
  floor: number;
  /** Height of the bonnet, window sill and boot, from nose (0) to tail (1). */
  belt: Curve;
  /** Roof line; the cabin exists between its first and last point. */
  roof: Curve;
}

/** Measured on the models with `npm run cars:build -- --profile`, in metres. The driver's view is built inside these lines. */
export const SHAPES: Record<CarModelName, CarShape> = {
  swift: {
    length: 3.85, width: 1.74, floor: 0.22,
    belt: [[0, 0.5], [0.02, 0.8], [0.05, 0.91], [0.1, 0.97], [0.22, 1.03], [0.5, 1.01], [0.8, 1.04], [0.97, 1.03], [1, 0.7]],
    roof: [[0.22, 1.03], [0.41, 1.45], [0.52, 1.51], [0.7, 1.5], [0.9, 1.42], [0.98, 1.04]],
  },
  tucson: {
    length: 4.475, width: 1.82, floor: 0.3,
    belt: [[0, 0.6], [0.03, 0.96], [0.1, 1.07], [0.2, 1.12], [0.26, 1.13], [0.5, 1.15], [0.8, 1.2], [0.97, 1.15], [1, 0.8]],
    roof: [[0.26, 1.13], [0.43, 1.54], [0.55, 1.62], [0.7, 1.61], [0.9, 1.53], [0.98, 1.16]],
  },
};

export function sample(curve: Curve, t: number): number {
  for (let i = 1; i < curve.length; i++) {
    const [t0, v0] = curve[i - 1]!;
    const [t1, v1] = curve[i]!;
    if (t <= t1) {
      const k = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
      return v0 + (v1 - v0) * k * k * (3 - 2 * k) * 0.35 + (v1 - v0) * k * 0.65;
    }
  }
  return curve.at(-1)![1];
}

/** Rounded plan view: the corners pull in at nose and tail. */
const halfWidth = (s: CarShape, t: number) => (s.width / 2) * (1 - 0.32 * Math.max(0, 1 - t / 0.09) ** 2.2 - 0.22 * Math.max(0, 1 - (1 - t) / 0.06) ** 2.2);

export function cabinStations(s: CarShape, inset: number) {
  const [first, last] = [s.roof[0]![0], s.roof.at(-1)![0]];
  return Array.from({ length: 25 }, (_, i) => {
    const t = first + ((last - first) * i) / 24;
    const w = halfWidth(s, 0.5);
    const base = sample(s.belt, t) - 0.03;
    const top = Math.max(base + 0.02, sample(s.roof, t) - inset);
    const k = (top - base) / (Math.max(...s.roof.map((p) => p[1])) - base);
    return { t, z: (t - 0.5) * s.length, base, top, foot: w * 0.9, head: w * (0.9 - 0.17 * k) };
  });
}
