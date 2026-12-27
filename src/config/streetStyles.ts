import type { BarrierKind, TreeKind } from '../map/types.ts';

export interface BuildingStyle {
  /** First rule whose area (m²) is larger than the footprint wins; one of its floor counts is picked. */
  floors: readonly { upTo: number; options: readonly number[] }[];
  tiledRoofShare: number;
  stoneShare: number;
}

export interface StreetStyle {
  /** Null when the street itself says nothing about the buildings beside it. */
  buildings: BuildingStyle | null;
  treeSpacing: number;
  treeSize: readonly [min: number, max: number];
  treeKinds: readonly TreeKind[];
  barriers: readonly BarrierKind[];
  /** Share of parking places taken, on the right and left of the road. */
  parked: readonly [number, number];
  powerLines: boolean;
  lampSpacing: number;
  /** Shared blocks stand behind a hedge instead of on an open lawn. */
  hedgedBlocks?: boolean;
}

const HOUSES: BuildingStyle = {
  floors: [
    { upTo: 45, options: [1] },
    { upTo: 130, options: [1, 1, 2] },
    { upTo: Infinity, options: [2, 2, 2, 1] },
  ],
  /** Counted on the 2026 aerial photo: every home has tiles, except those named in the place file. */
  tiledRoofShare: 1,
  stoneShare: 0.4,
};

/** Looks taken from street photos. Which street has which look is private map data. */
export const STREET_STYLES = {
  leafyHouses: {
    buildings: HOUSES,
    treeSpacing: 10, treeSize: [7, 10.5], treeKinds: ['leafy'],
    barriers: ['fieldStone', 'panel', 'plaster', 'plaster', 'panel', 'hedge'],
    parked: [0.7, 0.3], powerLines: true, lampSpacing: 32,
  },
  mixedHouses: {
    buildings: HOUSES,
    treeSpacing: 13, treeSize: [6, 9], treeKinds: ['sparse', 'leafy', 'sparse', 'cypress'],
    barriers: ['darkPanel', 'fieldStone', 'plaster', 'hedge'],
    parked: [0.85, 0.1], powerLines: true, lampSpacing: 34,
  },
  apartments: {
    buildings: {
      floors: [
        { upTo: 120, options: [1] },
        { upTo: 260, options: [2, 3] },
        { upTo: Infinity, options: [6, 7, 8] },
      ],
      tiledRoofShare: 0,
      stoneShare: 1,
    },
    treeSpacing: 8, treeSize: [5, 6.5], treeKinds: ['leafy'],
    barriers: ['hedge', 'plaster'],
    parked: [0.6, 0.5], powerLines: false, lampSpacing: 28,
  },
  /** The main street: cars in paved bays on both sides, big trees, high hedges. */
  mainStreet: {
    buildings: null,
    treeSpacing: 7.5, treeSize: [6.5, 11], treeKinds: ['leafy', 'leafy', 'sparse', 'leafy', 'leafy', 'cypress'],
    barriers: ['hedge', 'hedge', 'plaster', 'hedge', 'panel', 'hedge'],
    parked: [0.88, 0.85], powerLines: true, lampSpacing: 27, hedgedBlocks: true,
  },
  avenue: {
    buildings: null,
    treeSpacing: 12, treeSize: [5, 9], treeKinds: ['leafy', 'cypress', 'leafy', 'sparse'],
    barriers: [],
    parked: [0, 0], powerLines: false, lampSpacing: 30,
  },
} as const satisfies Record<string, StreetStyle>;

export type StyleName = keyof typeof STREET_STYLES;
export const FALLBACK_STYLE = 'leafyHouses' satisfies StyleName;

export const STREETSCAPE = {
  sidewalkWidth: 2.4,
  carSlot: 6.1,
  /** On main streets cars stand half off the road, in paved bays; posts and trees stand behind those. */
  bayOffset: 0.1,
  bayWidth: 2.1,
  behindBays: 1.65,
  junctionClearance: 6,
  /** Keeps parked cars off traffic islands and squares. */
  reservedClearance: 4,
  poleSpacing: 34,
  /** Private yards: a wall in front, one towards each neighbour and one at the back. */
  shortestLot: 5,
  yardReach: 14,
  gateWidth: 3,
  lotDepth: 34,
  backdropDepth: 75,
  barrierThickness: 0.22,
  barrierHeight: { fieldStone: 1.15, plaster: 1.85, panel: 1.8, darkPanel: 1.9, picket: 1.7, railing: 0.95, hedge: 2.2 },
  gardenGrid: 7.5,
  gardenTreeChance: 0.56,
  /** Tiled roofs end here; larger buildings are halls. */
  largestTiledHome: 700,
  /** Two-storey homes whose upper storey is smaller, beside a roof terrace. */
  setBackShare: 0.16,
  /** Fruit trees: metres between rows and within a row, and how far past the boundary they are planted. */
  orchard: { row: 5.4, step: 4.2, depth: 48, height: [2.7, 3.7] },
} as const;
