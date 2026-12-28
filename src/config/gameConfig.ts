/** Every tunable gameplay number lives here. Units: metres, seconds, radians. */
export const SIM = {
  tickRate: 60,
  /** Longest frame the loop will try to catch up on (e.g. after a tab switch). */
  maxFrameSeconds: 0.25,
} as const;

export const PLAYER = {
  radius: 0.4,
  eyeHeight: 1.65,
  crouchEyeHeight: 0.95,
  /** Seconds to go all the way down or up. */
  crouchTime: 0.18,
  walkSpeed: 5,
  sprintSpeed: 8.5,
  crouchSpeed: 2.4,
  acceleration: 50,
  airAcceleration: 12,
  jumpSpeed: 5,
  gravity: 14,
  maxPitch: Math.PI / 2 - 0.02,
} as const;

export const TREE = { trunkRadius: 0.28 } as const;
export const POST_RADIUS = 0.16;
/** Collision box shared by every parked car. */
export const CAR = { length: 4.4, width: 1.8 } as const;

/** Speeds follow the player's, so tuning running also tunes driving. */
export const VEHICLE = {
  maxSpeed: PLAYER.sprintSpeed * 2.5,
  reverseSpeed: 6,
  acceleration: 8,
  reverseAcceleration: 5,
  braking: 16,
  handbrake: 20,
  /** Slowing down with no pedal pressed. */
  coasting: 2.2,
  maxSteer: 0.6,
  /** How fast the front wheels turn, radians per second. */
  steerRate: 1.7,
  /** Sideways acceleration the tyres can hold. */
  sideGrip: 8,
  wheelbase: 2.6,
  /** Distance of the rear axle behind the middle. */
  rearAxle: 1.3,
  /** The car collides as three circles along its length. */
  hull: [-1.3, 0, 1.3],
  hullRadius: CAR.width / 2,
  longestStep: 0.3,
  /** How close to a car the player must stand to get in. */
  reach: 1.4,
  /** Getting out is possible below this speed. */
  exitSpeed: 1.5,
  /** Where the driver gets out: metres to the right and ahead of the middle, best first. */
  exits: [[-1.45, 0.1], [1.45, 0.1], [0, -2.75], [0, 2.75]],
  /** How far the driver can turn their head to either side. */
  headTurn: 2.3,
} as const;

/** What a car can take. Health is in percent. */
export const CAR_HEALTH = {
  full: 100,
  /** Below these it smokes, and barely pulls. */
  smokes: 55,
  limps: 28,
  limpPower: 0.5,
  /** Lost per metre per second lost in a crash beyond `safe`. */
  safe: 3,
  crash: 4,
  /** Lost for a body, at any speed and per metre per second. */
  body: 0.8,
  bodyBySpeed: 0.1,
  /** Share of a bullet's, a blast's and a blow's damage that harms it. */
  bullet: 0.2,
  blast: 0.75,
  maul: 0.3,
  /** Seconds from catching fire to blowing up. */
  burns: 5.5,
  /** Getting out of a burning car is possible at this speed. */
  bailSpeed: 7,
  explosion: { damage: 210, radius: 10 },
} as const;

/** What the driver sees and feels. */
export const CAR_VIEW = {
  /** Losing less than this in one blow is a scrape: no bang. */
  crashSpeed: 2,
  /** Turns of the steering wheel for every turn of the front wheels. */
  steeringRatio: 5,
  /** Camera nod per metre per second lost in a crash, radians. */
  shakePerSpeed: 0.012,
  /** The same for hitting somebody, per metre per second driven. */
  shakePerBody: 0.0022,
  maxShake: 0.12,
  shakeFade: 7,
} as const;

export const INPUT = {
  mouseSensitivity: 0.0022,
  /** Shortest time between two wheel steps, milliseconds. */
  wheelPause: 180,
} as const;

export const VIEW = {
  fov: 72,
  near: 0.15,
  far: 1200,
  fogDensity: 0.0022,
  exposure: 1.42,
  /** Developing the picture: below 1 is duller than the raw colours, contrast above 1 is deeper. */
  saturation: 1.24,
  contrast: 1.42,
  sunIntensity: 6.2,
  skyLight: 0.62,
  /** Brightness of the visible sky only. */
  skyBrightness: 1.5,
  /** Sunlight thrown back by the ground; without it shaded walls go black. */
  groundBounce: 1.8,
} as const;

/** How a weapon in hand moves. Only for show: nothing here changes where bullets go. */
export const HANDS = {
  /** Field of view the weapon is drawn with; the world's wide view would stretch it. */
  fov: 52,
  /** Metres it swings with every step, and steps per metre walked. */
  bob: 0.011,
  stride: 1.15,
  /** Lag behind a fast turn, metres per radian per second. */
  sway: 0.006,
  maxSway: 0.03,
  /** Backward jump with a shot, metres per radian of recoil, and how fast it settles. */
  kick: 1.5,
  settle: 13,
  flashSeconds: 0.05,
} as const;

/** Shaking of the view after an explosion: strongest beside it, gone at `reach` metres. */
export const BLAST_VIEW = { shake: 0.09, reach: 38, fade: 5 } as const;
