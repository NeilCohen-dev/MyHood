/** Puts the weapon models from the open Objaverse collection in place. Each file is fetched once and must be the one that was checked. */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { WEAPON_MODELS } from '../src/config/weaponModels.ts';

const HOST = 'https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/';

for (const [name, { path, objaverse }] of Object.entries(WEAPON_MODELS)) {
  if (!objaverse) continue;
  const raw = join('private', 'weapons', `${name}.glb`);
  if (!existsSync(raw)) {
    const response = await fetch(HOST + objaverse.file, { headers: { 'User-Agent': 'asset-fetch/0.1' } });
    if (!response.ok) throw new Error(`${name}: download failed with ${response.status}`);
    await mkdir(dirname(raw), { recursive: true });
    await writeFile(raw, Buffer.from(await response.arrayBuffer()));
  }
  const data = await readFile(raw);
  if (createHash('sha256').update(data).digest('hex') !== objaverse.sha256) throw new Error(`${name}: the file is not the one that was checked`);
  const out = join('public', path);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, data);
  console.log(`${out}: ${(data.length / 1e6).toFixed(1)} MB`);
}
