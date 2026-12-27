/** Free CC0 materials from polyhaven.com, fetched by `npm run assets:fetch`. */
export const TEXTURE_SETS = {
  asphalt: { id: 'asphalt_04', metres: 5, resolution: '2k' },
  paving: { id: 'brick_floor_003', metres: 2, resolution: '2k' },
  cutStone: { id: 'stone_tile_wall', metres: 3, resolution: '2k' },
  fieldStone: { id: 'pavement_02', metres: 2.4, resolution: '2k' },
  plaster: { id: 'beige_wall_001', metres: 3, resolution: '2k' },
  roofTiles: { id: 'clay_roof_tiles_02', metres: 2.6, resolution: '2k' },
  concrete: { id: 'concrete_pavement', metres: 3, resolution: '1k' },
  soil: { id: 'grass_path_3', metres: 4, resolution: '1k' },
  grass: { id: 'leafy_grass', metres: 3, resolution: '1k' },
  bark: { id: 'japanese_sycamore', metres: 1.2, resolution: '1k' },
} as const;
export type TextureName = keyof typeof TEXTURE_SETS;

export const SKY = { id: 'kloofendal_43d_clear_puresky', resolution: '4k' } as const;
/** Whole models, by the folder they are kept in. */
export const MODELS = {
  coveredCar: { id: 'covered_car', resolution: '1k' },
  pistol: { id: 'service_pistol', resolution: '1k' },
  sniper: { id: 'bolt_action_rifle_7_62', resolution: '1k' },
} as const;
export const ASSET_ROOT = 'assets/polyhaven';
