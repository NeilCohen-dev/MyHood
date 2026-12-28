/** Every number a weapon plays by. Units: metres, seconds, radians; `rate` is rounds per minute. */
export const GUN_IDS = ['pistol', 'uzi', 'm16', 'tavor', 'shotgun', 'sniper'] as const;
export type GunId = (typeof GUN_IDS)[number];
export const WEAPON_IDS = [...GUN_IDS, 'grenade'] as const;
export type WeaponId = (typeof WEAPON_IDS)[number];

/** What a player can carry: one long gun, one pistol and some grenades. The order is that of the number keys. */
export const SLOTS = ['long', 'side', 'grenade'] as const;
export type Slot = (typeof SLOTS)[number];

export interface GunSpec {
  /** Shown on screen. */
  name: string;
  slot: 'long' | 'side';
  automatic: boolean;
  rate: number;
  magazine: number;
  /** Spare rounds that come with the gun, and the most a player can carry for it. */
  reserve: number;
  maxReserve: number;
  /** Per bullet up to `fullDamage` metres, falling to half at `range`. */
  damage: number;
  fullDamage: number;
  range: number;
  /** Bullets per shot. */
  pellets: number;
  /** Half-angle of the cone bullets land in. `bloom` is added by every shot, up to `maxBloom`, and fades in `settle` seconds. */
  spread: { hip: number; aim: number; moving: number; bloom: number; maxBloom: number; settle: number };
  /** Kick of the view for every shot, and how fast it comes back (per second). */
  recoil: { up: number; side: number; recover: number };
  /** Seconds for a whole magazine, or for one round when loaded one by one. */
  reload: number;
  oneByOne?: boolean;
  /** Seconds to take it in hand, and to raise it to the eye. */
  equip: number;
  aim: number;
  /** Magnification while aiming. `scope` covers the screen with a telescopic sight. */
  zoom: number;
  scope?: boolean;
}

export const GUNS: Readonly<Record<GunId, GunSpec>> = {
  pistol: {
    name: 'Pistol', slot: 'side', automatic: false, rate: 420, magazine: 15, reserve: 45, maxReserve: 90, damage: 26, fullDamage: 20, range: 90, pellets: 1,
    spread: { hip: 0.013, aim: 0.0035, moving: 0.012, bloom: 0.006, maxBloom: 0.03, settle: 0.3 },
    recoil: { up: 0.022, side: 0.006, recover: 9 }, reload: 1.7, equip: 0.35, aim: 0.14, zoom: 1.2,
  },
  uzi: {
    name: 'Uzi', slot: 'long', automatic: true, rate: 600, magazine: 32, reserve: 96, maxReserve: 192, damage: 21, fullDamage: 22, range: 110, pellets: 1,
    spread: { hip: 0.02, aim: 0.008, moving: 0.01, bloom: 0.004, maxBloom: 0.03, settle: 0.35 },
    recoil: { up: 0.0125, side: 0.007, recover: 6 }, reload: 2.1, equip: 0.45, aim: 0.18, zoom: 1.2,
  },
  m16: {
    name: 'M16', slot: 'long', automatic: true, rate: 750, magazine: 30, reserve: 90, maxReserve: 180, damage: 30, fullDamage: 60, range: 350, pellets: 1,
    spread: { hip: 0.022, aim: 0.0022, moving: 0.016, bloom: 0.0035, maxBloom: 0.026, settle: 0.35 },
    recoil: { up: 0.0155, side: 0.005, recover: 6 }, reload: 2.3, equip: 0.6, aim: 0.22, zoom: 1.35,
  },
  tavor: {
    name: 'Tavor', slot: 'long', automatic: true, rate: 850, magazine: 30, reserve: 90, maxReserve: 180, damage: 28, fullDamage: 50, range: 300, pellets: 1,
    spread: { hip: 0.017, aim: 0.003, moving: 0.011, bloom: 0.0038, maxBloom: 0.026, settle: 0.32 },
    recoil: { up: 0.0135, side: 0.006, recover: 6.5 }, reload: 2.5, equip: 0.5, aim: 0.19, zoom: 1.35,
  },
  shotgun: {
    name: 'Shotgun', slot: 'long', automatic: false, rate: 72, magazine: 6, reserve: 18, maxReserve: 36, damage: 14, fullDamage: 9, range: 45, pellets: 9,
    spread: { hip: 0.045, aim: 0.034, moving: 0.006, bloom: 0, maxBloom: 0, settle: 0.3 },
    recoil: { up: 0.055, side: 0.012, recover: 6 }, reload: 0.55, oneByOne: true, equip: 0.6, aim: 0.22, zoom: 1.15,
  },
  sniper: {
    name: 'Sniper Rifle', slot: 'long', automatic: false, rate: 44, magazine: 5, reserve: 15, maxReserve: 30, damage: 95, fullDamage: 200, range: 600, pellets: 1,
    spread: { hip: 0.05, aim: 0.0003, moving: 0.02, bloom: 0, maxBloom: 0, settle: 0.4 },
    recoil: { up: 0.05, side: 0.008, recover: 5 }, reload: 3, equip: 0.8, aim: 0.3, zoom: 4.5, scope: true,
  },
};

export const GRENADE = {
  name: 'Grenade',
  carry: 4,
  damage: 160,
  /** No damage beyond this. */
  radius: 9,
  fuse: 2.8,
  speed: 15,
  /** Thrown a little higher than the player looks. */
  lift: 0.16,
  gravity: 9.8,
  size: 0.045,
  /** Speed kept when bouncing, straight on and along the surface. */
  bounce: 0.38,
  slide: 0.72,
  /** Below this speed it stays where it lies. */
  rest: 0.7,
  /** Seconds between the click and the hand opening, and until the next one is ready. */
  throwDelay: 0.32,
  equip: 0.45,
  /** Grenades in the air at once; more are refused. */
  maxLive: 12,
} as const;

/** The knife that is always at hand. */
export const MELEE = {
  /** The whole blow, when it lands, and until the next one. */
  seconds: 0.5,
  lands: 0.15,
  again: 0.62,
  reach: 1.95,
  /** Cosine of the angle to either side of the look it still reaches. */
  aside: 0.55,
  damage: 60,
  /** Pushes back this fast, and dazes for so long. */
  push: 7,
  daze: 0.9,
} as const;

export const COMBAT = {
  /** Walking speed while a gun is raised to the eye. */
  aimWalkSpeed: 3,
  /** A click this long before a gun is ready still counts. */
  triggerBuffer: 0.12,
} as const;

export const PICKUP = {
  reach: 2,
  /** Seconds until a weapon from the map is back in its place. */
  returnAfter: 60,
  /** Weapons put down by a player stay this long; the oldest go first past the limit. */
  dropStays: 120,
  maxDropped: 12,
} as const;

export const nameOf = (weapon: WeaponId): string => (weapon === 'grenade' ? GRENADE.name : GUNS[weapon].name);
export const slotOf = (weapon: WeaponId): Slot => (weapon === 'grenade' ? 'grenade' : GUNS[weapon].slot);

/** Heights bullets meet, for things whose collision is a flat outline. */
export const SOLID = {
  lamp: 7.2,
  pole: 8.2,
  /** Share of a tree that is trunk. Bullets pass through leaves. */
  trunk: 0.45,
  /** The box of a parked car: up to the bonnet over its whole length, and the smaller cabin above. */
  car: { width: 0.94, bonnet: 0.92, roof: 1.5, cabin: { length: 2.3, width: 1.35, back: 0.25 } },
  /** Low wall around a flat roof. */
  parapet: 0.8,
  /** Tiled roofs climb this much per metre from the edge, up to `maxRise`. */
  roof: { pitch: 0.51, maxRise: 2.3, minFill: 0.74 },
} as const;
