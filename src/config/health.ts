/** Every number that decides how much a player can take. Metres, seconds, metres per second. */
export const HEALTH = {
  full: 100,
  /** Time between dying and the end screen, to see what happened. */
  deathSeconds: 2.6,
  /** From here down the screen warns. */
  low: 30,
} as const;

/** Speed lost in one blow: up to `safe` only the car suffers, from `fatal` nobody survives. */
export const CRASH = {
  safe: 4.5,
  fatal: 19,
  /** A car rarely stops within one tick, so losses this many ticks apart count as one blow. */
  ticks: 3,
} as const;

/** What bullets and blasts meet: a head on top of an upright body. */
export const BODY = {
  radius: 0.27,
  headRadius: 0.14,
  /** Top of the head above the eyes. */
  crown: 0.12,
  /** Share of the height that is legs. */
  legs: 0.45,
  /** How much worse or milder a bullet is, by where it lands. */
  factor: { head: 2.5, body: 1, legs: 0.7 },
  /** Share of the damage that gets through to someone inside a car. */
  inCar: 0.5,
} as const;

/** What being hurt looks like. */
export const HURT_VIEW = {
  /** Shaking for the loss of all health at once, radians. */
  shake: 0.16,
  flashSeconds: 0.7,
  /** How long an arc keeps pointing at where it came from, and how many at once. */
  markSeconds: 1.6,
  marks: 4,
  /** Falling down when dying: seconds, height of the eyes at the end, and how far the head tips. */
  fall: { seconds: 0.75, eye: 0.3, roll: 1.2, pitch: 0.12 },
  /** The same for a driver, who only slumps. */
  slump: { roll: 0.3, pitch: -0.55 },
  /** How dark the picture gets before the end screen. */
  dark: 0.6,
} as const;
