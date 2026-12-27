/**
 * Builds public/maps/local/neighborhood.json from OpenStreetMap.
 *   npm run map:import               use the cached download if there is one
 *   npm run map:import -- --refresh  download again (sends only the coordinates in .env)
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { loadEnvFile } from 'node:process';
import { MAP_LIMITS } from '../src/config/mapConfig.ts';
import { STREET_STYLES } from '../src/config/streetStyles.ts';
import { readMeasured, type Measured } from '../src/map/measured.ts';
import { readPlace, type Place } from '../src/map/place.ts';
import { osmToMap, type MapSource } from '../src/map/osmToMap.ts';
import type { ObservedStyles } from '../src/map/streetscape.ts';
import { validateMap } from '../src/map/validateMap.ts';

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const OUTPUT = 'public/maps/local/neighborhood.json';
const STYLES = 'private/street-styles.json';
/** Measured outlines and heights. Optional and private; without it floors are guessed from size. */
const HEIGHTS = 'private/building-heights.json';
/** Boundary, shops, playground and other things people know about the place. Optional and private. */
const PLACE = 'private/place.json';
const MAX_DOWNLOAD = 30_000_000;

function readSource(): MapSource {
  if (existsSync('.env')) loadEnvFile('.env');
  const read = (key: string, min: number, max: number): number => {
    const value = Number(process.env[key] || NaN);
    if (!(value >= min && value <= max)) throw new Error(`${key} in .env must be a number from ${min} to ${max}`);
    return value;
  };
  return {
    name: (process.env.MAP_NAME ?? '').slice(0, MAP_LIMITS.maxNameLength),
    lat: read('MAP_LAT', -85, 85),
    lon: read('MAP_LON', -180, 180),
    halfSize: read('MAP_HALF_SIZE', 100, MAP_LIMITS.maxHalfSize),
  };
}

async function download({ lat, lon, halfSize }: MapSource): Promise<string> {
  const dLat = halfSize / 111_195;
  const dLon = dLat / Math.cos((lat * Math.PI) / 180);
  const box = [lat - dLat, lon - dLon, lat + dLat, lon + dLon].map((v) => v.toFixed(6)).join(',');
  const query = `[out:json][timeout:50][bbox:${box}];(way["building"];way["highway"];way["leisure"];way["amenity"="parking"];);out geom tags;`;
  const response = await fetch(OVERPASS_URL, {
    method: 'POST',
    headers: { 'User-Agent': 'neighborhood-map-importer/0.1' },
    body: new URLSearchParams({ data: query }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`Overpass answered ${response.status}; wait a minute and try again`);
  const body = await response.text();
  if (body.length > MAX_DOWNLOAD) throw new Error('Overpass response is too large');
  return body;
}

/** Looks of streets seen in photos: { "street name": "style" }. Optional and private. */
async function readStyles(): Promise<ObservedStyles> {
  if (!existsSync(STYLES)) return {};
  const styles: unknown = JSON.parse(await readFile(STYLES, 'utf8'));
  if (typeof styles !== 'object' || styles === null) throw new Error(`${STYLES} must hold an object`);
  for (const [street, style] of Object.entries(styles)) {
    if (!Object.hasOwn(STREET_STYLES, style)) throw new Error(`${STYLES}: unknown style for ${street}`);
  }
  return styles as ObservedStyles;
}

async function readHeights({ lat, lon }: MapSource): Promise<Measured[]> {
  if (!existsSync(HEIGHTS)) return [];
  const raw: unknown = JSON.parse(await readFile(HEIGHTS, 'utf8'));
  const place = raw as { lat?: unknown; lon?: unknown } | null;
  if (place?.lat !== lat || place.lon !== lon) {
    console.warn(`${HEIGHTS} belongs to another place, so floors are guessed from size`);
    return [];
  }
  return readMeasured(raw);
}

async function readPlaceFile({ lat, lon }: MapSource): Promise<Place | null> {
  if (!existsSync(PLACE)) return null;
  const raw = JSON.parse(await readFile(PLACE, 'utf8')) as { lat?: unknown; lon?: unknown };
  if (raw?.lat === lat && raw.lon === lon) return readPlace(raw);
  console.warn(`${PLACE} belongs to another place, so the map is a plain square`);
  return null;
}

const source = readSource();
const cache = `private/osm-${source.lat}_${source.lon}_${source.halfSize}.json`;
if (process.argv.includes('--refresh') || !existsSync(cache)) {
  const body = await download(source);
  JSON.parse(body);
  await mkdir('private', { recursive: true });
  await writeFile(cache, body);
}
const map = validateMap(osmToMap(JSON.parse(await readFile(cache, 'utf8')), source, await readStyles(), await readHeights(source), await readPlaceFile(source)));
if (map.buildings.length === 0) throw new Error('No buildings found here; check the coordinates');
await mkdir('public/maps/local', { recursive: true });
await writeFile(OUTPUT, JSON.stringify(map));
console.log(
  `${OUTPUT}: ${map.buildings.length} buildings, ${map.backdrop.length} beyond the edge, ${map.roads.length} road pieces, ${map.trees.length} trees, ${map.barriers.length} garden walls, ${map.cars.length} cars, ${map.powerLines.length} power lines, ${map.lamps.length} lamps, ${map.fixtures.length} fixtures, ${map.weapons.length} weapons`,
);
