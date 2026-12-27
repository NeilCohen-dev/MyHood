import type { WeaponId } from '../config/weapons.ts';

/** Local metres around the map centre. x grows east, z grows south. */
export type Point = readonly [x: number, z: number];

export const ROAD_KINDS = ['main', 'street', 'lane', 'service', 'path'] as const;
/** `lane` is a single one-way lane: roundabouts and the short pieces leading into them. */
export type RoadKind = (typeof ROAD_KINDS)[number];
/** A `lawn` is mown and watered, with a low edge; nothing is scattered on it. `dirt` is bare soil; an `orchard` is planted in rows. */
export const AREA_KINDS = ['park', 'pitch', 'parking', 'playground', 'plaza', 'island', 'lawn', 'dirt', 'orchard'] as const;
export type AreaKind = (typeof AREA_KINDS)[number];
export const TREE_KINDS = ['leafy', 'sparse', 'cypress', 'autumn', 'pine', 'palm'] as const;
export type TreeKind = (typeof TREE_KINDS)[number];
export const BARRIER_KINDS = ['fieldStone', 'plaster', 'panel', 'darkPanel', 'picket', 'railing', 'hedge'] as const;
export type BarrierKind = (typeof BARRIER_KINDS)[number];
export const CAR_KINDS = ['hatch', 'suv', 'van', 'covered'] as const;
export type CarKind = (typeof CAR_KINDS)[number];

/** `slate` is a tiled roof in grey; `eaves` is a flat roof with a strip of tiles sloping down to the street. */
export const ROOF_KINDS = ['tiled', 'flat', 'metal', 'eaves', 'slate'] as const;
export type RoofKind = (typeof ROOF_KINDS)[number];
/** Private homes have yards; blocks are shared flats on open lawns; shops only show their shopfronts. */
export const BUILDING_STYLES = ['home', 'block', 'shop'] as const;
export type BuildingStyleKind = (typeof BUILDING_STYLES)[number];
export const FIXTURE_KINDS = [
  'slide', 'swings', 'climber', 'seesaw', 'spring', 'shade', 'bench', 'parasolTable', 'fountain', 'boulder', 'board', 'cabinet', 'bin', 'pylon', 'arch', 'roadblock',
  'monument', 'bush', 'bayLine', 'terrace', 'cafeTable', 'roundaboutSign', 'busStop', 'busShelter',
  'canopy', 'playhouse', 'awning', 'planter', 'jar', 'picnic', 'disabledBay', 'crossing', 'porch', 'courtShade', 'sail', 'reservoir', 'booth',
] as const;
export type FixtureKind = (typeof FIXTURE_KINDS)[number];

/** A weapon lying in the world. */
export interface WeaponSpot {
  kind: WeaponId;
  at: Point;
  yaw: number;
  /** Height above the ground, for the top of a bench or a table. */
  up: number;
}

export interface Building {
  id: string;
  /** Closed ring without the repeated last point, positive signed area. */
  footprint: Point[];
  /** Where the walls start: 0 on the ground, higher for an upper storey set back from the one below. */
  base: number;
  /** Top of the walls above the ground, without the roof. */
  height: number;
  floors: number;
  roof: RoofKind;
  wall: 'plaster' | 'stone';
  style: BuildingStyleKind;
}
export interface Road {
  name: string;
  kind: RoadKind;
  points: Point[];
}
export interface Area {
  name: string;
  kind: AreaKind;
  polygon: Point[];
}
export interface Tree {
  at: Point;
  height: number;
  kind: TreeKind;
}
export interface Barrier {
  from: Point;
  to: Point;
  height: number;
  kind: BarrierKind;
}
export interface Car {
  at: Point;
  /** Heading; 0 faces north, like the player. */
  yaw: number;
  kind: CarKind;
}

/** Playground equipment, street furniture and other single objects. Sizes are in config/fixtures.ts. */
export interface Fixture {
  kind: FixtureKind;
  at: Point;
  /** Turn around the vertical axis; at 0 the front faces south. */
  yaw: number;
}
/** A rounded rise in the ground; everything around it is level. */
export interface Hill {
  at: Point;
  /** Half the length and half the width at the foot. */
  radii: readonly [number, number];
  yaw: number;
  height: number;
}
export const SHOP_KINDS = ['grocery', 'kiosk', 'restaurant', 'falafel'] as const;
export type ShopKind = (typeof SHOP_KINDS)[number];
export interface Shopfront {
  kind: ShopKind;
  /** Middle of the front, on the wall. */
  at: Point;
  yaw: number;
  width: number;
  text: string;
}

export const MAP_VERSION = 6;
export interface GameMap {
  version: typeof MAP_VERSION;
  name: string;
  attribution: string;
  /** The drawn plan is the square from -halfSize to +halfSize on both axes. */
  halfSize: number;
  /** Players stay inside this ring. */
  boundary: Point[];
  spawn: Point;
  buildings: Building[];
  /** Buildings past the boundary, only seen from afar. */
  backdrop: Building[];
  roads: Road[];
  areas: Area[];
  trees: Tree[];
  barriers: Barrier[];
  cars: Car[];
  /** Each line is a row of poles joined by cables. */
  powerLines: Point[][];
  lamps: Point[];
  fixtures: Fixture[];
  shopfronts: Shopfront[];
  hills: Hill[];
  weapons: WeaponSpot[];
}
