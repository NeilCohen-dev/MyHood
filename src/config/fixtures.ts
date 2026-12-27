import type { FixtureKind, Point } from '../map/types.ts';

export interface FixtureShape {
  /** Collision box in metres, across and along the front. */
  size: readonly [width: number, depth: number];
  /** Thin posts that block instead of the whole box, for things players walk under. */
  posts?: readonly Point[];
  /** How high it blocks bullets; the material decides what a hit looks like, metal when left out. */
  height: number;
  surface?: 'wall' | 'wood';
}

/** Closed on three sides and open in the middle of the front; the back leans on a building. */
const terraceWalls = ([w, d]: readonly [number, number], door: number): Point[] => {
  const posts: Point[] = [];
  for (let x = -w / 2; x <= w / 2; x += 0.4) if (Math.abs(x) > door / 2) posts.push([x, d / 2]);
  for (let z = -d / 2; z < d / 2; z += 0.4) posts.push([-w / 2, z], [w / 2, z]);
  return posts;
};
/** The covered seating runs along the whole restaurant. */
const TERRACE = [22.4, 5.6] as const;
/** An open roof that carries the terrace's roof on along the wall; its last bay rests on the terrace. */
const PORCH = [11, TERRACE[1]] as const;

/** Shade sails over the playground: wedges around one mast, tied to a ring of poles. */
export const CANOPY = { radius: 13, sails: 12, rim: 3.5, top: 5.6 } as const;
const canopyPoles: Point[] = [[0, 0], ...Array.from({ length: CANOPY.sails }, (_, i): Point => {
  const a = (i * 2 * Math.PI) / CANOPY.sails;
  return [Math.cos(a) * CANOPY.radius, Math.sin(a) * CANOPY.radius];
})];

/** Cloth over a whole sports court, hung in bays between two rows of poles. */
export const COURT_SHADE = { size: [50, 18], bays: 4, height: 6.2 } as const;
const courtPoles = Array.from({ length: COURT_SHADE.bays + 1 }, (_, i) => (i / COURT_SHADE.bays - 0.5) * COURT_SHADE.size[0])
  .flatMap((x): Point[] => [[x, -COURT_SHADE.size[1] / 2], [x, COURT_SHADE.size[1] / 2]]);

/** What players bump into. The drawings in render/fixtures.ts follow the same sizes. */
export const FIXTURES: Readonly<Record<FixtureKind, FixtureShape>> = {
  slide: { size: [1.9, 4.6], height: 1.4 },
  swings: { size: [4, 1.9], posts: [[-1.9, -0.85], [-1.9, 0.85], [1.9, -0.85], [1.9, 0.85]], height: 2.2 },
  climber: { size: [2.4, 2.4], height: 1.9 },
  seesaw: { size: [0.5, 2.8], height: 0.6, surface: 'wood' },
  spring: { size: [0.45, 0.9], height: 0.8 },
  shade: { size: [9, 8], posts: [[-4.4, -3.9], [4.4, -3.9], [-4.4, 3.9], [4.4, 3.9]], height: 3 },
  bench: { size: [1.7, 0.6], height: 0.46, surface: 'wood' },
  parasolTable: { size: [1.5, 1.5], height: 0.74 },
  fountain: { size: [0.5, 0.5], height: 0.95, surface: 'wall' },
  boulder: { size: [1.3, 1], height: 0.7, surface: 'wall' },
  board: { size: [1.3, 0.2], height: 1.9 },
  cabinet: { size: [1, 0.45], height: 1.3 },
  bin: { size: [0.5, 0.5], height: 0.95 },
  pylon: { size: [0.9, 0.9], height: 3.2, surface: 'wall' },
  arch: { size: [1.6, 0.1], height: 1 },
  roadblock: { size: [2, 0.6], height: 0.8, surface: 'wall' },
  monument: { size: [1.7, 0.9], height: 1.6, surface: 'wall' },
  bush: { size: [1.6, 1.6], height: 0.5, surface: 'wood' },
  /** Paint only: no posts, so nothing blocks. */
  bayLine: { size: [0.1, 4.8], posts: [], height: 0.01 },
  terrace: { size: TERRACE, posts: terraceWalls(TERRACE, 2.4), height: 1.1 },
  porch: { size: PORCH, posts: [-PORCH[0] / 2 + 0.1, -PORCH[0] / 6, PORCH[0] / 6].map((x): Point => [x, PORCH[1] / 2]), height: 3 },
  cafeTable: { size: [1.1, 1.1], height: 0.74, surface: 'wood' },
  roundaboutSign: { size: [0.3, 0.3], posts: [[0, 0]], height: 2 },
  busStop: { size: [0.3, 0.3], posts: [[0, 0]], height: 2.8 },
  busShelter: { size: [3.6, 0.6], height: 2.3 },
  canopy: { size: [CANOPY.radius * 2, CANOPY.radius * 2], posts: canopyPoles, height: 3.5 },
  playhouse: { size: [2.2, 2.2], height: 1.8, surface: 'wood' },
  awning: { size: [4.2, 3.4], posts: [[-2, -1.6], [2, -1.6], [-2, 1.6], [2, 1.6]], height: 2.4 },
  planter: { size: [0.62, 0.62], height: 0.6, surface: 'wall' },
  jar: { size: [0.8, 0.8], height: 0.8, surface: 'wall' },
  picnic: { size: [1.8, 1.5], height: 0.75, surface: 'wood' },
  disabledBay: { size: [3.6, 5.4], posts: [], height: 0.01 },
  crossing: { size: [4.4, 2.6], posts: [], height: 0.01 },
  courtShade: { size: COURT_SHADE.size, posts: courtPoles, height: COURT_SHADE.height },
  sail: { size: [12, 9], posts: [[-5.9, -4.4], [5.9, -4.4], [-5.9, 4.4], [5.9, 4.4]], height: 3 },
  /** A street kiosk of painted sheet metal; its shopfront hangs on the front wall. */
  booth: { size: [4.4, 2.4], height: 2.6 },
  /** The town's round water tank; stands outside the boundary. */
  reservoir: { size: [34, 34], height: 9, surface: 'wall' },
};
