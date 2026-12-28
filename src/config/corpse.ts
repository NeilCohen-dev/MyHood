/** How bodies fall, fly and lie. Metres, seconds, radians. */
export const CORPSE = {
  /** From the feet to the middle of the body, and half of its length. */
  middle: 0.95,
  half: 0.82,
  /** Height of the middle when lying, and how thick a lying body is for bullets. */
  lies: 0.13,
  thick: 0.24,
  /** Falling over without being pushed. */
  topple: 0.8,
  gravity: 9.8,
  drag: 0.25,
  /** Speed kept when landing: upwards and along the ground. */
  bounce: 0.3,
  slide: 0.7,
  /** Sliding to a stop on the ground, per second. */
  friction: 3.5,
  /** How strongly a body on the ground turns until it lies flat, and how fast that calms down. */
  settle: 70,
  calm: 12,
  /** Landing faster than this can be heard. */
  heard: 1.6,
  /** Fastest a body ever flies. */
  fastest: 24,
  /** Being run over: share of the car's speed, upward speed at least and per metre per second, tumbling the same way. */
  thrown: { share: 1.18, up: 2.4, upBySpeed: 0.2, aside: 2.2, spin: 3, spinBySpeed: 0.42 },
  /** A car that drives over a lying body bumps it. */
  bumped: { share: 0.4, up: 1.3 },
  /** A bullet in a body on the ground: upward speed for its damage, at most, and along its way. */
  shot: { up: 0.7, upByDamage: 0.032, most: 2.3, along: 0.9, turn: 1.7 },
  /** A grenade: speed for each percent of damage it would do. */
  blast: 0.05,
} as const;
