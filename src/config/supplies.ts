export const BONUS_IDS = ['double', 'ammo', 'nuke'] as const;
export type BonusId = (typeof BONUS_IDS)[number];
export type SupplyKind = 'medkit' | BonusId;

/** Things that help whoever walks over them. Metres and seconds. */
export const SUPPLIES = {
  reach: 1.3,
  carReach: 2.4,
  medkit: { heal: 50, returnAfter: 75, /** Kept apart from each other, and how many there are at most. */ apart: 58, most: 16 },
  bonus: {
    /** Chance that a zombie leaves one, and the shortest time between two. */
    chance: 0.06,
    pause: 12,
    stays: 26,
    /** Double damage lasts this long. */
    double: 20,
    /** Share of a boss's health that the bomb takes. */
    boss: 0.35,
  },
} as const;

export const BONUS_NAMES: Readonly<Record<BonusId, readonly [title: string, line: string]>> = {
  double: ['DOUBLE DAMAGE', 'For 20 seconds'],
  ammo: ['MAX AMMO', 'Every gun is full'],
  nuke: ['STREET BOMB', 'Nobody is left standing'],
};
