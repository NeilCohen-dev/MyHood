import type { RoadKind } from '../map/types.ts';

/** Hard limits applied to every map file before the game uses it. */
export const MAP_LIMITS = {
  maxBytes: 5_000_000,
  minHalfSize: 50,
  maxHalfSize: 500,
  maxBuildings: 2000,
  maxRoads: 2000,
  maxAreas: 500,
  maxProps: 5000,
  maxPowerLines: 500,
  maxShopfronts: 60,
  maxHills: 20,
  maxWeapons: 100,
  /** Rise per metre; steeper ground looks like a wall and could be walked up all the same. */
  maxSlope: 0.6,
  maxPointsPerShape: 1000,
  maxHeight: 150,
  maxNameLength: 100,
} as const;

export const ROAD_WIDTH: Record<RoadKind, number> = {
  main: 8.4,
  street: 7.4,
  lane: 5.2,
  service: 4,
  path: 2.2,
};

export const FLOOR_HEIGHT = 3;
