/**
 * Downloads the CC0 materials in src/config/assetList.ts into public/assets/polyhaven.
 * Files already present are kept. Each download is checked against the published MD5.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import { ASSET_ROOT, MODELS, SKY, TEXTURE_SETS } from '../src/config/assetList.ts';

const OUT = join('public', ASSET_ROOT);
const HEADERS = { 'User-Agent': 'cc0-asset-fetch/0.1' };
const DOWNLOAD_HOST = 'dl.polyhaven.org';

interface RemoteFile { url: string; size: number; md5: string }
type Job = { file: RemoteFile; to: string };

async function listing(id: string): Promise<any> {
  const response = await fetch(`https://api.polyhaven.com/files/${id}`, { headers: HEADERS });
  if (!response.ok) throw new Error(`${id}: listing failed with ${response.status}`);
  return response.json();
}

async function save({ file, to }: Job): Promise<number> {
  const path = normalize(join(OUT, to));
  if (!path.startsWith(normalize(OUT))) throw new Error(`Refusing to write outside ${OUT}: ${to}`);
  if (existsSync(path)) return 0;
  if (new URL(file.url).host !== DOWNLOAD_HOST) throw new Error(`Unexpected download host: ${file.url}`);
  const response = await fetch(file.url, { headers: HEADERS });
  if (!response.ok) throw new Error(`${to}: download failed with ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (createHash('md5').update(data).digest('hex') !== file.md5) throw new Error(`${to}: checksum mismatch`);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
  return data.length;
}

const jobs: Job[] = [];
await Promise.all([
  ...Object.entries(TEXTURE_SETS).map(async ([name, set]) => {
    const files = await listing(set.id);
    for (const [key, map] of [['Diffuse', 'color'], ['nor_gl', 'normal'], ['arm', 'arm']] as const) {
      jobs.push({ file: files[key][set.resolution].jpg, to: `${name}/${map}.jpg` });
    }
  }),
  listing(SKY.id).then((files) => void jobs.push({ file: files.hdri[SKY.resolution].hdr, to: 'sky.hdr' })),
  ...Object.entries(MODELS).map(async ([folder, { id, resolution }]) => {
    const model = (await listing(id)).gltf[resolution].gltf;
    jobs.push({ file: model, to: `${folder}/model.gltf` });
    for (const [name, file] of Object.entries(model.include)) jobs.push({ file: file as RemoteFile, to: `${folder}/${name}` });
  }),
]);

let bytes = 0;
const queue = [...jobs];
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let job = queue.shift(); job; job = queue.shift()) {
    const saved = await save(job);
    bytes += saved;
  }
}));
console.log(`${jobs.length} files ready in ${OUT}, ${(bytes / 1e6).toFixed(0)} MB downloaded`);
