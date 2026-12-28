export const BREED_IDS = ['walker', 'runner', 'brute', 'bomber', 'boss'] as const;
export type BreedId = (typeof BREED_IDS)[number];

/** What sets one kind of zombie apart. Health, speed and damage multiply those of the chosen difficulty. */
export interface Breed {
  health: number;
  speed: number;
  damage: number;
  /** Height and width compared to a person. */
  size: number;
  /** First wave it comes in, and how often from then on compared to the others. */
  from: number;
  share: number;
  /** How much a bullet slows it down: 1 as anyone, 0 not at all. */
  stagger: number;
  /** How much of a car's speed it takes away, compared to a walker; the same goes for the dent it leaves. */
  mass: number;
  /** Points and money for bringing it down, compared to a walker. */
  worth: number;
}

export const BREEDS: Readonly<Record<BreedId, Breed>> = {
  walker: { health: 1, speed: 1, damage: 1, size: 1, from: 1, share: 10, stagger: 1, mass: 1, worth: 1 },
  runner: { health: 0.55, speed: 1.5, damage: 0.8, size: 0.95, from: 2, share: 4, stagger: 1, mass: 0.8, worth: 1.2 },
  brute: { health: 4.5, speed: 0.72, damage: 2, size: 1.2, from: 3, share: 1.5, stagger: 0.25, mass: 5, worth: 3 },
  bomber: { health: 0.8, speed: 1.12, damage: 0, size: 1.06, from: 4, share: 1.8, stagger: 0.8, mass: 1.2, worth: 1.5 },
  boss: { health: 13, speed: 0.85, damage: 3, size: 1.45, from: 5, share: 0, stagger: 0, mass: 14, worth: 12 },
};

export const BOSS = {
  /** Comes with every so many waves. */
  every: 5,
  /** Every now and then it charges: seconds between, how long, and how much faster. */
  charge: { every: 7, seconds: 2.2, speed: 2.3 },
  /** Reaches farther than others. */
  reach: 0.7,
  /** It survives a car: damage for every metre per second, and seconds until the next bump counts. */
  car: { damage: 26, again: 0.8 },
} as const;

/** Runs up, swells and bursts. It bursts when it is brought down, too. */
export const BOMBER = {
  trigger: 2.3,
  fuse: 0.75,
  blast: { damage: 58, radius: 5 },
} as const;
