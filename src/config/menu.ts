/** The film behind the entry screen: slow rides along the streets while zombies come closer. */
export const MENU_FILM = {
  shots: 6,
  seconds: 11,
  /** Fading to black between two shots takes this long on each side. */
  fade: 1.1,
  /** Metres the camera covers per second, and its height at both ends of a shot. */
  ride: 1.1,
  height: [1.2, 2.6],
  pitch: 0.03,
  zombies: 9,
  /** Where they start, metres ahead of the camera, and how far to the sides. */
  ahead: [9, 34],
  aside: 3.4,
  walk: [0.55, 1.15],
  embers: 34,
  /** The title lands undisturbed before the map is built, seconds. */
  after: 1.4,
} as const;
