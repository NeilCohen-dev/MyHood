/** The camera behind the player, metres from the eyes. The simulation uses it too, so bullets go where the crosshair is. */
export const CHASE = {
  back: 3.6,
  up: 0.72,
  side: 0.6,
  /** The same with a gun raised to the eye. */
  aiming: { back: 1.6, up: -0.02, side: 0.5 },
  /** Kept between the camera and a wall behind it. */
  gap: 0.22,
  /** Closer to the head than this, the player is not drawn. */
  hide: 0.65,
  /** Things nearer than this in front of the crosshair do not turn the gun sideways. */
  nearest: 3,
  /** Return to full distance after a wall let go, per second. */
  settle: 7,
  /** Raising a telescopic sight moves the view into the eye between these. */
  scope: [0.35, 0.75],
  /** After dying the view rises this far over the body. */
  farewell: { up: 0.7, pitch: -0.6 },
} as const;
