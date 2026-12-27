import type { GunId } from './weapons.ts';

/** How a shot is built from noise and a falling tone. Frequencies in hertz, times in seconds, levels 0 to 1. */
export interface ShotSound {
  level: number;
  /** The sharp start: higher is thinner. */
  crack: number;
  /** The weight of the shot: where the falling tone starts, and how long it lasts. */
  thump: number;
  body: number;
  /** Echo between the houses. */
  tail: number;
  /** Seconds after the shot when the action is worked by hand, for pumps and bolts. */
  action?: number;
}

export const SHOT_SOUNDS: Readonly<Record<GunId, ShotSound>> = {
  pistol: { level: 0.62, crack: 2300, thump: 190, body: 0.13, tail: 0.34 },
  uzi: { level: 0.5, crack: 2000, thump: 170, body: 0.1, tail: 0.24 },
  m16: { level: 0.72, crack: 2900, thump: 150, body: 0.14, tail: 0.44 },
  tavor: { level: 0.7, crack: 2600, thump: 165, body: 0.13, tail: 0.4 },
  shotgun: { level: 0.95, crack: 1300, thump: 115, body: 0.26, tail: 0.75, action: 0.34 },
  sniper: { level: 1, crack: 3300, thump: 125, body: 0.24, tail: 1.05, action: 0.4 },
};

export const AUDIO = {
  volume: 0.55,
  /** Metres per second; a far explosion is seen before it is heard. */
  speed: 343,
  /** Distance at which an explosion is half as loud. */
  blastHalf: 22,
  /** The same for a groan. */
  groanHalf: 9,
} as const;
