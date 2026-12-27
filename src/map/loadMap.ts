import { MAP_LIMITS } from '../config/mapConfig.ts';
import type { GameMap } from './types.ts';
import { validateMap } from './validateMap.ts';

/** The real neighborhood stays out of Git; the made-up demo map is the fallback. */
const MAP_URLS = ['maps/local/neighborhood.json', 'maps/demo.json'] as const;

export async function loadMap(signal: AbortSignal): Promise<GameMap> {
  for (const url of MAP_URLS) {
    const response = await fetch(url, { signal });
    if (response.status === 404) continue;
    if (!response.ok) throw new Error(`Map request failed with ${response.status}`);
    const body = await response.text();
    if (body.length > MAP_LIMITS.maxBytes) throw new Error('Map file is too large');
    return validateMap(JSON.parse(body));
  }
  throw new Error('No map file found');
}
