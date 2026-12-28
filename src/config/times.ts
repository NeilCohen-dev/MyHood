export const TIMES = ['day', 'night'] as const;
export type TimeOfDay = (typeof TIMES)[number];

/** The light of each time of day. Colours are sRGB, directions point towards the sun or moon. By day the sky photo decides them. */
export const NIGHT = {
  exposure: 1.5,
  saturation: 1.02,
  contrast: 1.16,
  fogDensity: 0.0065,
  fog: 0x0b1220,
  moon: { color: 0x9fbbea, intensity: 0.85, towards: [-0.45, 0.72, 0.53] },
  /** Light of the whole sky on everything, and the brightness of the sky itself. */
  sky: 0.85,
  background: 0.85,
  bounce: { above: 0x5a6f9c, below: 0x2a2620, intensity: 0.34 },
  /** Smoke and dust compared to daylight. */
  dust: 0.14,
  glint: 0.22,
  /** Daylight left on the linings of a car. */
  cabin: 0.16,
  /** Real lamps that follow the player from post to post; all others only glow. */
  lamps: { low: 2, medium: 3, high: 4 },
  lamp: { color: 0xffbd73, intensity: 85, reach: 30, height: 6.9, arm: 0.78 },
  shop: { color: 0xffd9a0, intensity: 13, height: 2.7, ahead: 1.8 },
  /** The torch is thought to hang behind its owner, who casts no shadow: that lights things near and far more evenly. */
  torch: { color: 0xf3f0e4, intensity: 44, reach: 70, angle: 0.42, soft: 0.85, decay: 1.1, ahead: -0.9, height: 1.55 },
  headlights: { color: 0xfff1d6, intensity: 420, reach: 95, angle: 0.62, soft: 0.8, decay: 1.6, ahead: 2.1, height: 0.75 },
  flash: { color: 0xffb060, intensity: 60, reach: 22, seconds: 0.05 },
} as const;
