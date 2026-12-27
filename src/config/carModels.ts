import type { CarKind } from '../map/types.ts';

/**
 * Real cars parked around the neighborhood, prepared by `npm run cars:build`.
 * Made by Sketchfab users and shared under CC BY 4.0, so the authors must be credited wherever the game is shown.
 * The files come from the open Objaverse collection, which holds the same models.
 */
export interface CarModel {
  title: string;
  author: string;
  /** Page of the original model. */
  source: string;
  file: string;
  sha256: string;
  /** Real length in metres, nose to tail. */
  length: number;
  /** Which materials of the file become which part. The first match counts; anything else is dull trim. */
  parts: { drop?: RegExp; paint: RegExp; glass: RegExp; inside: RegExp; shine: RegExp; tail: RegExp };
  /** Better colours for some materials. */
  recolor?: readonly (readonly [material: RegExp, color: number])[];
  /** Middle of the front and rear number plates: height, and distance from the middle of the car. */
  plates: { front: readonly [y: number, z: number]; rear: readonly [y: number, z: number] };
}

export const CAR_MODELS = {
  swift: {
    title: 'Suzuki Swift',
    author: 'Casacade Models',
    source: 'https://sketchfab.com/3d-models/218c3c0c6afd4d0eb343bd50d8868fd0',
    file: '000-007/218c3c0c6afd4d0eb343bd50d8868fd0.glb',
    sha256: 'c52d180486fb5a49b4d0327c8f2583647eead4699334388540914e9b41e40fbf',
    length: 3.85,
    parts: {
      drop: /License_Plate|DEFOGER|BREAKS|HEADLIGHT_GLASS/,
      paint: /Pearl_Ablaze_Red/,
      glass: /PARTS_GLASS/,
      inside: /Interior/,
      shine: /CHROME|LIGHTS|WHEEL_BLACK_MAT|MIRROR|GLOSSY/,
      tail: /TAILLIGHT/,
    },
    recolor: [[/WHEEL_BLACK_MAT/, 0x1a1b1d]],
    plates: { front: [0.5, -1.93], rear: [0.52, 1.93] },
  },
  tucson: {
    title: '2015 Hyundai Tucson',
    author: 'razor24',
    source: 'https://sketchfab.com/3d-models/7674a3bd168a451daf73fc0a33d39589',
    file: '000-037/7674a3bd168a451daf73fc0a33d39589.glb',
    sha256: '4011dfd49efe2735387b66d131975488b936a4f241c1bbfb621a685ec8fa16f7',
    length: 4.475,
    parts: {
      paint: /varnish/,
      glass: /^glass/,
      inside: /sits_leather|panel|interior/,
      shine: /metal|chrome|light|lamp|mirror|blinker/,
      tail: /brakelights/,
    },
    plates: { front: [0.5, -2.25], rear: [0.85, 2.25] },
  },
} as const satisfies Record<string, CarModel>;

export type CarModelName = keyof typeof CAR_MODELS;
export const CAR_MODEL_NAMES = Object.keys(CAR_MODELS) as CarModelName[];
/** The models each kind of car on the map is drawn with. */
export const MODELS_FOR: Record<Exclude<CarKind, 'covered'>, readonly CarModelName[]> = { hatch: ['swift'], suv: ['tucson'], van: ['tucson'] };
export const CAR_CREDITS = `Cars (CC BY 4.0, simplified): ${Object.values(CAR_MODELS).map((m) => `${m.title} – ${m.author}`).join(' · ')} · sketchfab.com`;
export const CAR_ASSET_ROOT = 'assets/cars';

export const CAR_PARTS = ['paint', 'trim', 'shine', 'glass', 'inside'] as const;
export type CarPart = (typeof CAR_PARTS)[number];
/** Triangles allowed per part, from close up to far away. `until` is where a level ends, in small-detail distances (config/quality.ts). */
export const CAR_LEVELS = [
  { name: 'near', until: 0.22, triangles: { paint: 9000, trim: 10000, shine: 7000, glass: 900, inside: 4000 } },
  { name: 'mid', until: 0.85, triangles: { paint: 2400, trim: 2000, shine: 1300, glass: 300, inside: 0 } },
  { name: 'far', until: 2.1, triangles: { paint: 700, trim: 450, shine: 250, glass: 100, inside: 0 } },
] as const satisfies readonly { name: string; until: number; triangles: Record<CarPart, number> }[];
