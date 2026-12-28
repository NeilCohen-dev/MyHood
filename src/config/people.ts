import type { BreedId } from './breeds.ts';

type P = readonly [x: number, y: number, z: number];

/** Joints of a person standing with the arms a little out, metres; they face -z and their right is +x. Left ones are mirrored. */
export const JOINTS = {
  pelvis: [0, 0.96, 0],
  chest: [0, 1.12, 0],
  neck: [0, 1.5, 0.012],
  shoulder: [0.185, 1.44, 0.012],
  elbow: [0.366, 1.218, 0.012],
  wrist: [0.53, 1.017, 0.012],
  hip: [0.095, 0.93, 0],
  knee: [0.105, 0.51, -0.012],
  ankle: [0.11, 0.09, 0.012],
  toe: [0.122, 0.045, -0.15],
} as const satisfies Record<string, P>;

export const BONES = ['pelvis', 'chest', 'head', 'upperArmR', 'foreArmR', 'upperArmL', 'foreArmL', 'thighR', 'shinR', 'footR', 'thighL', 'shinL', 'footL'] as const;
export type BoneName = (typeof BONES)[number];

/** Clothes and skin of one kind of person. Colours are sRGB. */
export interface Outfit {
  skin: number;
  hair: number;
  top: number;
  legs: number;
  shoes: number;
  soles: number;
  gloves: number | null;
  hood: boolean;
  /** Torn, stained and bitten. */
  rotten: boolean;
  /** Edge of the grid the shapes are cut on: people seen in numbers get by with a coarser one. */
  detail: number;
  /** Added all around the trunk and limbs, metres. */
  bulk?: number;
  /** Radius of a swollen belly. */
  belly?: number;
}

/** Stand-in until the friends' own characters arrive. */
export const PLAYER_OUTFIT: Outfit = {
  skin: 0xb98a68, hair: 0x1d1713, top: 0x4b5044, legs: 0x2b3547, shoes: 0x2a2a2c, soles: 0xc9c5bb, gloves: 0x232528, hood: true, rotten: false, detail: 0.012,
};

/** Zombies. Seen in numbers, so the shapes are coarser. */
export const ZOMBIE_OUTFITS: readonly Outfit[] = [
  { skin: 0x7f8568, hair: 0x2a241e, top: 0x8d8b80, legs: 0x35363b, shoes: 0x26231f, soles: 0x6b665c, gloves: null, hood: false, rotten: true, detail: 0.024 },
  { skin: 0x8b8b72, hair: 0x15120f, top: 0x5c2e2a, legs: 0x33405a, shoes: 0x3a3a3d, soles: 0x8a867c, gloves: null, hood: true, rotten: true, detail: 0.024 },
  { skin: 0x76806c, hair: 0x6a655c, top: 0x3c4a5e, legs: 0x5a5140, shoes: 0x2b211a, soles: 0x3d3830, gloves: null, hood: false, rotten: true, detail: 0.024 },
  // Runner: thin.
  { skin: 0x9a9484, hair: 0x1a1512, top: 0x2f5450, legs: 0x23262b, shoes: 0x5a2a26, soles: 0xb8b4a8, gloves: null, hood: false, rotten: true, detail: 0.024, bulk: -0.007 },
  // Brute: a heavy man in work clothes.
  { skin: 0x6f755f, hair: 0x1b1714, top: 0x33372f, legs: 0x262b36, shoes: 0x1c1a18, soles: 0x2f2b27, gloves: null, hood: false, rotten: true, detail: 0.024, bulk: 0.034, belly: 0.13 },
  // Bomber: swollen and sallow.
  { skin: 0xa39a55, hair: 0x4a4233, top: 0x8c8a4c, legs: 0x4a4438, shoes: 0x2b2722, soles: 0x57524a, gloves: null, hood: false, rotten: true, detail: 0.024, bulk: 0.012, belly: 0.205 },
  // Boss.
  { skin: 0x5d5148, hair: 0x0d0b0a, top: 0x2a1614, legs: 0x17181b, shoes: 0x0f0f10, soles: 0x1c1b1a, gloves: null, hood: true, rotten: true, detail: 0.022, bulk: 0.042, belly: 0.12 },
];

/** The outfits each kind of zombie comes in, by number. */
export const BREED_OUTFITS: Readonly<Record<BreedId, readonly number[]>> = { walker: [0, 1, 2], runner: [3], brute: [4], bomber: [5], boss: [6] };

/** How people move. For show only. */
export const GAIT = {
  /** Metres covered by two steps, at rest and for every metre per second. */
  stride: 0.85,
  strideBySpeed: 0.25,
  /** How high a foot is lifted, and how far the body leans into a run, per metre per second. */
  lift: 0.05,
  liftBySpeed: 0.022,
  lean: 0.022,
  /** The feet stay put until the look has turned this far. */
  turnAfter: 0.85,
  turnSpeed: 7,
  /** Seconds to fall over. */
  fall: 0.8,
  /** The same for someone who is thrown. */
  limp: 0.2,
} as const;
