export const DIFFICULTY_IDS = ['easy', 'normal', 'hard', 'nightmare'] as const;
export type DifficultyId = (typeof DIFFICULTY_IDS)[number];

export interface Difficulty {
  name: string;
  blurb: string;
  /** Zombies in the first wave, and how many more come with every wave after it. */
  first: number;
  more: number;
  /** Most of them on their feet at once. */
  crowd: number;
  /** Seconds between two arrivals. */
  every: number;
  health: number;
  /** Slowest and fastest at the start, and a limit however many waves pass; metres per second. */
  speed: readonly [slowest: number, fastest: number, limit: number];
  /** Taken from the player by one blow, in percent. */
  damage: number;
  /** Health given back for a cleared wave, in percent. */
  heal: number;
  score: number;
}

export const DIFFICULTIES: Readonly<Record<DifficultyId, Difficulty>> = {
  easy: { name: 'Easy', blurb: 'Slow and few. Learn the streets.', first: 5, more: 2, crowd: 10, every: 1.8, health: 70, speed: [1.5, 2.5, 4], damage: 7, heal: 50, score: 1 },
  normal: { name: 'Normal', blurb: 'They walk. Then they jog.', first: 7, more: 3, crowd: 14, every: 1.3, health: 100, speed: [1.9, 3.4, 5.4], damage: 11, heal: 35, score: 1.5 },
  hard: { name: 'Hard', blurb: 'Fast, tough and many.', first: 10, more: 4, crowd: 19, every: 0.9, health: 125, speed: [2.6, 4.8, 6.8], damage: 16, heal: 25, score: 2 },
  nightmare: { name: 'Nightmare', blurb: 'They run. You had better.', first: 14, more: 5, crowd: 24, every: 0.6, health: 150, speed: [3.6, 6.4, 8], damage: 24, heal: 15, score: 3 },
};

export type Mode = { kind: 'roam' } | { kind: 'zombies'; difficulty: DifficultyId };

export const ZOMBIE = {
  radius: 0.34,
  /** Seconds before the first wave and between two of them. */
  calm: 6,
  pause: 20,
  /** Added by every wave: share of health, and metres per second. */
  tougher: 0.1,
  faster: 0.22,
  /** Reaching the player starts a blow; it lands after `lands` seconds on anyone still within `reach`. */
  reach: 1.25,
  carReach: 2.5,
  blow: 0.85,
  lands: 0.4,
  /** A bullet slows them down to this share for so many seconds. */
  stagger: { share: 0.25, seconds: 0.35 },
  /** Damage of a bullet to the head compared to the body. */
  head: 4,
  /** Damage of a grenade compared to what a living person takes. */
  blast: 2.2,
  turn: 6,
  /** However late the wave: a runner always gets away. */
  fastest: 8.2,
  /** They arrive at these distances along the streets, metres. */
  arrive: [22, 48],
  /** Forgotten after so many seconds without a way to the player, or without getting anywhere; another comes instead. */
  lost: 4,
  /** How long the dead stay. */
  lies: 14,
  /** A car kills whoever it hits from this speed up, and loses this share of its own. */
  car: { from: 1.5, slows: 0.06 },
  groanEvery: 5,
  points: { kill: 100, head: 50, wave: 250 },
  /** Squares the way is searched on, metres, and how far around the player. */
  cell: 0.8,
  around: 56,
} as const;
