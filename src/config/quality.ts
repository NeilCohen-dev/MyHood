/** What the player can trade for speed. */
export const QUALITY = {
  low: { label: 'נמוכה', pixelRatio: 1, shadowMapSize: 1024, shadowRange: 40, treeDetailDistance: 14, smallDetailDistance: 45, anisotropy: 2, occlusion: false },
  medium: { label: 'בינונית', pixelRatio: 1.5, shadowMapSize: 2048, shadowRange: 60, treeDetailDistance: 26, smallDetailDistance: 75, anisotropy: 8, occlusion: true },
  high: { label: 'גבוהה', pixelRatio: 1.75, shadowMapSize: 4096, shadowRange: 80, treeDetailDistance: 34, smallDetailDistance: 110, anisotropy: 16, occlusion: true },
} as const;
export type QualityName = keyof typeof QUALITY;
export const QUALITY_NAMES = Object.keys(QUALITY) as QualityName[];
export const DEFAULT_QUALITY: QualityName = 'high';
