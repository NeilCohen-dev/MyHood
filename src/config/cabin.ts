import type { CarModelName } from './carModels.ts';

/**
 * The inside of the driven car. The shapes are the real cabin of the Suzuki Swift model (config/carModels.ts);
 * the file gives them all one flat black, so the finish of every piece is listed here, by its number in the file.
 */
export const CABIN_SOURCE = 'swift' satisfies CarModelName;
export const CABIN_MATERIAL = /_Interior$/;

/** How a surface answers light. Each becomes one material. */
export const CABIN_SURFACES = {
  matte: { roughness: 0.86, metalness: 0, env: 0.9 },
  plastic: { roughness: 0.6, metalness: 0, env: 0.9 },
  cloth: { roughness: 1, metalness: 0, env: 0.8 },
  gloss: { roughness: 0.1, metalness: 0, env: 0.9 },
  satin: { roughness: 0.5, metalness: 0.5, env: 0.6 },
  metal: { roughness: 0.28, metalness: 0.75, env: 1 },
} as const;
export type CabinSurface = keyof typeof CABIN_SURFACES;
export const CABIN_SURFACE_NAMES = Object.keys(CABIN_SURFACES) as CabinSurface[];

interface Finish {
  surface: CabinSurface;
  color: number;
  pieces: readonly number[];
}
export const CABIN_FINISHES = {
  dash: { surface: 'matte', color: 0x26272a, pieces: [5, 42, 14, 63, 89, 76, 81, 46, 59, 75, 64, 54] },
  parts: { surface: 'plastic', color: 0x1b1c1e, pieces: [0, 1, 7, 13, 15, 72, 78, 70, 90, 51, 91, 56, 60, 71, 28, 45, 49, 53, 84, 97, 95, 57, 96, 9, 39, 83, 52, 62, 65, 18, 32, 34, 21, 12, 8] },
  leather: { surface: 'plastic', color: 0x202124, pieces: [47, 41, 43, 48] },
  piano: { surface: 'gloss', color: 0x0c0d0e, pieces: [22, 17, 93, 82, 98, 77, 4, 25] },
  silver: { surface: 'metal', color: 0xb4b8bb, pieces: [94, 88, 61, 19, 44, 16, 2, 50, 101] },
  rimInsert: { surface: 'satin', color: 0x6a6d70, pieces: [69] },
  icons: { surface: 'matte', color: 0x85898c, pieces: [92, 66, 87] },
  seatMiddle: { surface: 'cloth', color: 0x3b3e43, pieces: [35] },
  seatSide: { surface: 'cloth', color: 0x222327, pieces: [11, 73, 10, 23] },
  carpet: { surface: 'cloth', color: 0x1d1e20, pieces: [58, 100] },
  lining: { surface: 'cloth', color: 0xb9b6ae, pieces: [3, 40, 74, 36, 38] },
  hatch: { surface: 'matte', color: 0x2c2d30, pieces: [30, 33, 26, 86, 24] },
  mirror: { surface: 'metal', color: 0x9fb0ba, pieces: [37] },
  display: { surface: 'gloss', color: 0x0a0c10, pieces: [31, 29] },
} as const satisfies Record<string, Finish>;

/** Pieces that turn with the steering wheel, pieces with a live picture on them, and the maker's emblem. */
export const CABIN_WHEEL: readonly number[] = [47, 69, 41, 43, 88, 92, 66, 87];
export const CABIN_SPECIAL = { badge: [68], dials: [67], screen: [31] } as const satisfies Record<string, readonly number[]>;
export type CabinSpecial = keyof typeof CABIN_SPECIAL;
export type CabinFinish = keyof typeof CABIN_FINISHES;
/** The outside of the car shares one piece with the window seals; only this box of it belongs inside, metres. */
export const CABIN_SEALS = { piece: 8, min: [-0.88, 0.7, -0.75], max: [0.88, 1.6, 1.4] } as const;
export const CABIN_FILE = 'cabin.glb';

/** Where the driver's eyes are, and how the cabin is stretched to fit another car. */
export const CABIN_EYE = [-0.33, 1.25, 0.2] as const;
export const CABIN_FIT: Record<CarModelName, { scale: readonly [number, number, number]; offset: readonly [number, number, number] }> = {
  swift: { scale: [1, 1, 1], offset: [0, 0, 0] },
  tucson: { scale: [1.05, 1, 1.02], offset: [0, 0.1, 0.02] },
};

/** What the dials show. The engine is only a picture: it follows the speed and never changes it. */
export const DIALS = {
  /** Kilometres per hour at the end of the scale. */
  topSpeed: 220,
  /** Thousands of turns a minute at the end of the scale, where the red begins, and standing still. */
  topTurns: 8,
  redTurns: 6.5,
  idleTurns: 0.8,
  /** Speed at which each gear gives way to the next, and the turns reached there. */
  gears: [16, 32, 52, 78, 110],
  shiftTurns: 3.4,
  /** The needles run round this much of the dial, radians. */
  sweep: Math.PI * 1.5,
  /** How quickly the needles follow, per second. */
  follow: 9,
} as const;
