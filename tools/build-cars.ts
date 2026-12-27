/**
 * Turns the car models in src/config/carModels.ts into small files the game can draw by the hundred:
 * fetched once into private/cars, checked, turned nose to -z, scaled to real size, split into parts and simplified.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
// @ts-expect-error three ships this file without types
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { CABIN_FILE, CABIN_FINISHES, CABIN_MATERIAL, CABIN_SEALS, CABIN_SOURCE, CABIN_SPECIAL, CABIN_WHEEL } from '../src/config/cabin.ts';
import { CAR_ASSET_ROOT, CAR_LEVELS, CAR_MODELS, CAR_PARTS, type CarModel, type CarPart } from '../src/config/carModels.ts';

const HOST = 'https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/';
const RAW = join('private', 'cars');
const OUT = join('public', CAR_ASSET_ROOT);
const PLATE = new THREE.Color(0xf0bc1d); // left blank on purpose

/** Loose triangles: three corners each, with position, normal and colour. */
interface Soup { position: number[]; normal: number[]; color: number[] }
interface Indexed { position: Float32Array; normal: Float32Array; color: Float32Array; index: Uint32Array }

async function original(name: string, model: CarModel): Promise<Buffer> {
  const path = join(RAW, `${name}.glb`);
  if (!existsSync(path)) {
    const response = await fetch(HOST + model.file, { headers: { 'User-Agent': 'asset-fetch/0.1' } });
    if (!response.ok) throw new Error(`${name}: download failed with ${response.status}`);
    await mkdir(RAW, { recursive: true });
    await writeFile(path, Buffer.from(await response.arrayBuffer()));
  }
  const data = await readFile(path);
  if (createHash('sha256').update(data).digest('hex') !== model.sha256) throw new Error(`${name}: the file is not the one that was checked`);
  return data;
}

/** Reads the shapes only. Pictures are cut out first: they are not used, and could show real number plates. */
async function open(data: Buffer): Promise<THREE.Object3D> {
  const size = data.readUInt32LE(12);
  const json = JSON.parse(data.toString('utf8', 20, 20 + size));
  for (const key of ['images', 'textures', 'samplers', 'animations', 'skins']) delete json[key];
  for (const node of json.nodes) delete node.skin;
  json.materials = json.materials.map((m: any) => ({ name: m.name, pbrMetallicRoughness: { baseColorFactor: m.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1] } }));
  const gltf = await new GLTFLoader().parseAsync(glb(json, data.subarray(20 + size + 8)), '');
  gltf.scene.updateMatrixWorld(true);
  return gltf.scene;
}

function glb(json: object, binary: Uint8Array): ArrayBuffer {
  const pad = (n: number) => (4 - (n % 4)) % 4;
  const text = Buffer.from(JSON.stringify(json));
  const [a, b] = [text.length + pad(text.length), binary.length + pad(binary.length)];
  const out = Buffer.alloc(28 + a + b);
  out.write('glTF', 0);
  [2, out.length, a].forEach((v, i) => out.writeUInt32LE(v, 4 + i * 4));
  out.write('JSON', 16);
  out.fill(' ', 20, 20 + a);
  text.copy(out, 20);
  out.writeUInt32LE(b, 20 + a);
  out.write('BIN\0', 24 + a);
  out.set(binary, 28 + a);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.length) as ArrayBuffer;
}

const partOf = (material: string, { parts }: CarModel): CarPart | null =>
  parts.drop?.test(material) ? null : (['glass', 'inside', 'paint', 'shine'] as const).find((p) => parts[p].test(material)) ?? 'trim';

/** Stands the car on the ground, nose to -z, in metres. */
function upright(scene: THREE.Object3D, model: CarModel): THREE.Matrix4 {
  const boxOf = (match: (name: string) => boolean) => {
    const box = new THREE.Box3();
    scene.traverse((o) => { if (o instanceof THREE.Mesh && match(o.material.name)) box.expandByObject(o, true); });
    return box;
  };
  const whole = boxOf((n) => partOf(n, model) !== null);
  const size = whole.getSize(new THREE.Vector3());
  const middle = whole.getCenter(new THREE.Vector3());
  const tail = boxOf((n) => model.parts.tail.test(n)).getCenter(new THREE.Vector3()).sub(middle);
  const yaw = size.x > size.z ? (tail.x > 0 ? -Math.PI / 2 : Math.PI / 2) : tail.z > 0 ? 0 : Math.PI;
  const scale = model.length / Math.max(size.x, size.z);
  return new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(scale, scale, scale)).multiply(new THREE.Matrix4().makeTranslation(-middle.x, -whole.min.y, -middle.z));
}

function sort(scene: THREE.Object3D, model: CarModel): Record<CarPart, Soup> {
  const out = Object.fromEntries(CAR_PARTS.map((p) => [p, { position: [], normal: [], color: [] }])) as unknown as Record<CarPart, Soup>;
  const place = upright(scene, model);
  const v = new THREE.Vector3();
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const part = partOf(o.material.name, model);
    if (!part) return;
    const matrix = place.clone().multiply(o.matrixWorld);
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry) as THREE.BufferGeometry;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
    const turn = new THREE.Matrix3().getNormalMatrix(matrix);
    const repaint = model.recolor?.find(([match]) => match.test(o.material.name));
    const color = part === 'paint' ? new THREE.Color(1, 1, 1) : repaint ? new THREE.Color(repaint[1]) : (o.material.color as THREE.Color);
    const mirrored = matrix.determinant() < 0;
    const corners = [0, 1, 2].map(() => new THREE.Vector3());
    for (let i = 0; i < p.count; i += 3) {
      corners.forEach((c, k) => c.fromBufferAttribute(p, i + k).applyMatrix4(matrix));
      const to = part === 'inside' ? fromInside(v.copy(corners[0]!).add(corners[1]!).add(corners[2]!).divideScalar(3)) : part;
      if (!to) continue;
      for (const k of mirrored ? [0, 2, 1] : [0, 1, 2]) {
        out[to].position.push(...corners[k]!.toArray());
        out[to].normal.push(...v.fromBufferAttribute(n, i + k).applyMatrix3(turn).normalize().toArray());
        out[to].color.push(color.r, color.g, color.b);
      }
    }
  });
  return out;
}

/** Some files give the tyres and the seats one material: what lies low and to the side is a tyre, what lies under the floor is never seen. */
const fromInside = (at: THREE.Vector3): CarPart | null => (at.y > 0.72 ? 'inside' : Math.abs(at.x) > 0.6 ? 'trim' : at.y > 0.4 ? 'inside' : null);

function addPlates({ position, normal, color }: Soup, { plates }: CarModel): void {
  for (const [[y, z], out] of [[plates.front, -1], [plates.rear, 1]] as const) {
    const g = new THREE.BoxGeometry(0.52, 0.115, 0.012).translate(0, y, z + out * 0.006).toNonIndexed();
    position.push(...g.getAttribute('position').array);
    normal.push(...g.getAttribute('normal').array);
    for (let i = 0; i < 36; i++) color.push(PLATE.r, PLATE.g, PLATE.b);
  }
}

/** Shares corners that agree in place, direction and colour. */
function weld({ position, normal, color }: Soup): Indexed {
  const seen = new Map<string, number>();
  const kept: number[] = [];
  const index = new Uint32Array(position.length / 3);
  for (let i = 0; i < index.length; i++) {
    const at = i * 3;
    let key = '';
    for (let k = at; k < at + 3; k++) key += `${Math.round(position[k]! * 5000)},${Math.round(normal[k]! * 12)},${Math.round(color[k]! * 60)},`;
    let id = seen.get(key);
    if (id === undefined) {
      id = kept.length;
      seen.set(key, id);
      kept.push(i);
    }
    index[i] = id;
  }
  const pick = (from: number[]) => Float32Array.from({ length: kept.length * 3 }, (_, i) => from[kept[Math.floor(i / 3)]! * 3 + (i % 3)]!);
  return { position: pick(position), normal: pick(normal), color: pick(color), index };
}

function simplify(mesh: Indexed, triangles: number, close: boolean): Indexed {
  if (mesh.index.length <= triangles * 3) return mesh;
  const weight = close ? [0.5, 0.5, 0.5] : [0.15, 0.15, 0.15];
  let index = mesh.index;
  // Allow a little more change each time, so that small loose pieces go before the shape itself suffers.
  for (const error of [0.002, 0.004, 0.008, 0.015, 0.03]) {
    if (index.length <= triangles * 3 * 1.05) break;
    [index] = MeshoptSimplifier.simplifyWithAttributes(mesh.index, mesh.position, 3, mesh.normal, 3, weight, null, triangles * 3, error, ['Prune', 'Permissive']);
  }
  if (index.length > triangles * 3 * 1.3) [index] = MeshoptSimplifier.simplifySloppy(index, mesh.position, 3, null, triangles * 3, 0.05);
  const [remap, count] = MeshoptSimplifier.compactMesh(index);
  const move = (from: Float32Array) => {
    const to = new Float32Array(count * 3);
    (remap as Uint32Array).forEach((id, i) => { if (id !== 0xffffffff) to.set(from.subarray(i * 3, i * 3 + 3), id * 3); });
    return to;
  };
  return { position: move(mesh.position), normal: move(mesh.normal), color: move(mesh.color), index };
}

function pack(meshes: { name: string; mesh: Indexed }[], model: CarModel): Buffer {
  const chunks: Buffer[] = [];
  const json: any = {
    asset: { version: '2.0', extras: { title: model.title, author: model.author, source: model.source, license: 'CC-BY-4.0', changes: 'simplified, recoloured, number plates blanked' } },
    scene: 0, scenes: [{ nodes: meshes.map((_, i) => i) }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [],
  };
  let offset = 0;
  const add = (data: Buffer, accessor: object, target: number, byteStride?: number) => {
    json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.length, target, byteStride });
    json.accessors.push({ bufferView: json.bufferViews.length - 1, ...accessor });
    const padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
    chunks.push(padded);
    offset += padded.length;
    return json.accessors.length - 1;
  };
  for (const { name, mesh } of meshes) {
    const count = mesh.position.length / 3;
    const box = new THREE.Box3().setFromArray(mesh.position);
    const bytes = (from: Float32Array, scale: number) => Buffer.from(Int8Array.from({ length: count * 4 }, (_, i) => (i % 4 === 3 ? 0 : Math.round(from[Math.floor(i / 4) * 3 + (i % 4)]! * scale))).buffer);
    const wide = count > 65535;
    const index = wide ? mesh.index : Uint16Array.from(mesh.index);
    json.meshes.push({ name, primitives: [{
      attributes: {
        POSITION: add(Buffer.from(mesh.position.buffer), { componentType: 5126, count, type: 'VEC3', min: box.min.toArray(), max: box.max.toArray() }, 34962),
        NORMAL: add(bytes(mesh.normal, 127), { componentType: 5120, normalized: true, count, type: 'VEC3' }, 34962, 4),
        COLOR_0: add(bytes(mesh.color, 255), { componentType: 5121, normalized: true, count, type: 'VEC3' }, 34962, 4),
      },
      indices: add(Buffer.from(index.buffer), { componentType: wide ? 5125 : 5123, count: index.length, type: 'SCALAR' }, 34963),
    }] });
    json.nodes.push({ name, mesh: json.meshes.length - 1 });
  }
  json.buffers.push({ byteLength: offset });
  return Buffer.from(glb(json, Buffer.concat(chunks)));
}

/** The inside of one car, a mesh for every finish; what turns with the steering wheel and what carries a picture is kept apart. */
function cabin(scene: THREE.Object3D, model: CarModel): { name: string; mesh: Indexed }[] {
  const place = upright(scene, model);
  const pieces: THREE.Mesh[] = [];
  scene.traverse((o) => { if (o instanceof THREE.Mesh && CABIN_MATERIAL.test(o.material.name)) pieces.push(o); });
  const special = new Set<number>(Object.values(CABIN_SPECIAL).flat());
  const groups = new Map<string, number[]>(Object.entries(CABIN_SPECIAL).map(([name, list]) => [name, [...list]]));
  for (const [finish, { pieces: list }] of Object.entries(CABIN_FINISHES)) {
    for (const i of list) {
      if (special.has(i)) continue;
      const name = `${CABIN_WHEEL.includes(i) ? 'wheel' : 'still'}-${finish}`;
      groups.set(name, [...(groups.get(name) ?? []), i]);
    }
  }
  const seals = new THREE.Box3(new THREE.Vector3(...CABIN_SEALS.min), new THREE.Vector3(...CABIN_SEALS.max));
  return [...groups].map(([name, list]) => {
    const soup: Soup = { position: [], normal: [], color: [] };
    for (const i of list) {
      const piece = pieces[i]!;
      const g = (piece.geometry.index ? piece.geometry.toNonIndexed() : piece.geometry.clone()).applyMatrix4(place.clone().multiply(piece.matrixWorld)) as THREE.BufferGeometry;
      const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
      const one: Soup = { position: [], normal: [], color: [] };
      const v = new THREE.Vector3();
      for (let t = 0; t < p.count; t += 3) {
        if (i === CABIN_SEALS.piece && ![0, 1, 2].every((k) => seals.containsPoint(v.fromBufferAttribute(p, t + k)))) continue;
        for (let k = t; k < t + 3; k++) {
          one.position.push(p.getX(k), p.getY(k), p.getZ(k));
          one.normal.push(...v.fromBufferAttribute(n, k).normalize().toArray());
          one.color.push(1, 1, 1);
        }
      }
      const { position, normal, color, index } = weld(one);
      // A millimetre is about a pixel from the driver's seat; the wheel is closest and must stay round.
      const loss = CABIN_WHEEL.includes(i) ? 0.0003 : 0.0011;
      const [kept] = MeshoptSimplifier.simplifyWithAttributes(index, position, 3, normal, 3, [0.12, 0.12, 0.12], null, 0, loss, ['ErrorAbsolute', 'Prune', 'Permissive']);
      for (const id of kept as Uint32Array) {
        soup.position.push(...position.subarray(id * 3, id * 3 + 3));
        soup.normal.push(...normal.subarray(id * 3, id * 3 + 3));
        soup.color.push(...color.subarray(id * 3, id * 3 + 3));
      }
    }
    return { name, mesh: weld(soup) };
  });
}

/** Heights along the middle and the window line, to fill in the driver's view (src/render/carShape.ts). */
function profile(parts: Record<CarPart, Indexed>, length: number): string {
  const rows: string[] = [];
  for (let t = 0; t <= 1.001; t += 0.05) {
    const z = (t - 0.5) * length;
    let [top, sill, side] = [0, 9, 0];
    const scan = (mesh: Indexed, each: (x: number, y: number) => void) => {
      for (let i = 0; i < mesh.position.length; i += 3) if (Math.abs(mesh.position[i + 2]! - z) < length * 0.025) each(Math.abs(mesh.position[i]!), mesh.position[i + 1]!);
    };
    for (const p of [parts.paint, parts.glass]) scan(p, (x, y) => { if (x < 0.35) top = Math.max(top, y); });
    scan(parts.paint, (x, y) => { if (y < 0.9) side = Math.max(side, x); });
    scan(parts.glass, (x, y) => { if (x > 0.5 && y > 0.75) sill = Math.min(sill, y); });
    rows.push(`${t.toFixed(2)} top ${top.toFixed(2)} sill ${sill === 9 ? '-' : sill.toFixed(2)} half ${side.toFixed(2)}`);
  }
  return rows.join('\n  ');
}

await MeshoptSimplifier.ready;
MeshoptSimplifier.useExperimentalFeatures = true;
await mkdir(OUT, { recursive: true });
for (const [name, model] of Object.entries<CarModel>(CAR_MODELS)) {
  const scene = await open(await original(name, model));
  if (name === CABIN_SOURCE) {
    const inside = cabin(scene, model);
    const file = pack(inside, model);
    await writeFile(join(OUT, CABIN_FILE), file);
    console.log(`${CABIN_FILE}: ${(file.length / 1e6).toFixed(2)} MB, ${inside.reduce((sum, { mesh }) => sum + mesh.index.length / 3, 0)} triangles`);
  }
  const soup = sort(scene, model);
  addPlates(soup.trim, model);
  const whole = Object.fromEntries(CAR_PARTS.map((p) => [p, weld(soup[p])])) as Record<CarPart, Indexed>;
  const meshes = CAR_LEVELS.flatMap((level, i) => CAR_PARTS.filter((p) => level.triangles[p] > 0 && whole[p].index.length > 0)
    .map((p) => ({ name: `${level.name}-${p}`, mesh: simplify(whole[p], level.triangles[p], i === 0) })));
  const file = pack(meshes, model);
  await writeFile(join(OUT, `${name}.glb`), file);
  const box = new THREE.Box3().setFromArray(whole.paint.position);
  console.log(`${name}: ${(file.length / 1e6).toFixed(2)} MB, paint from ${box.min.toArray().map((v) => v.toFixed(2))} to ${box.max.toArray().map((v) => v.toFixed(2))}`);
  console.log(' ', meshes.map(({ name: n, mesh }) => `${n} ${mesh.index.length / 3}`).join(', '));
  if (process.argv.includes('--profile')) console.log(' ', profile(whole, model.length));
}
