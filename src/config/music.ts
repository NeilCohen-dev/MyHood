/** Music that follows the danger. Levels 0 to 1, pitches in hertz, times in seconds. */
export const MUSIC = {
  volume: 0.42,
  /** How long it takes to follow a change. */
  rise: 1.6,
  fall: 4,
  /** Heartbeat: seconds between beats when calm and at the worst. */
  beat: [1.05, 0.44],
  /** From this tension on each part joins in, and where it reaches its full level. */
  drone: [0.02, 0.5],
  heart: [0.1, 0.45],
  ticks: [0.4, 0.8],
  strings: [0.55, 1],
  /** Two low notes a half step apart, and high ones that rub against each other. */
  root: 55,
  high: [659.3, 698.5, 987.8],
} as const;

/** What makes a moment tense; adds up to at most 1. */
export const TENSION = {
  calm: 0.07,
  /** Of a wave, growing until `waves`. */
  wave: 0.2,
  later: 0.35,
  waves: 12,
  /** Zombies within `near` metres; `crowd` of them count in full. */
  close: 0.4,
  near: 22,
  crowd: 7,
  wounded: 0.15,
  boss: 0.85,
} as const;
