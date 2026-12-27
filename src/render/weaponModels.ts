import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WEAPON_MODELS, type WeaponModel } from '../config/weaponModels.ts';
import { WEAPON_IDS, type WeaponId } from '../config/weapons.ts';

export const WEAPON_PARTS = ['body', 'magazine', 'slide'] as const;
export type WeaponPart = (typeof WEAPON_PARTS)[number];
/** Few enough pieces to draw cheaply: one mesh for every moving part and material. */
export type WeaponMeshes = readonly { part: WeaponPart; geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }[];

export async function loadWeapons(): Promise<Record<WeaponId, WeaponMeshes>> {
  const loader = new GLTFLoader();
  const entries = await Promise.all(WEAPON_IDS.map(async (id) => {
    const { scene } = await loader.loadAsync(WEAPON_MODELS[id].path);
    return [id, prepare(scene, WEAPON_MODELS[id])] as const;
  }));
  return Object.fromEntries(entries) as Record<WeaponId, WeaponMeshes>;
}

function prepare(scene: THREE.Object3D, model: WeaponModel): WeaponMeshes {
  scene.updateMatrixWorld(true);
  const root = model.root ? scene.getObjectByName(model.root) : scene;
  if (!root) throw new Error(`${model.title}: no object called ${model.root}`);
  const place = new THREE.Matrix4().makeTranslation(-model.grip[0], -model.grip[1], -model.grip[2])
    .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...model.turn, 'ZYX')).scale(new THREE.Vector3().setScalar(model.scale)))
    .multiply(root.matrixWorld.clone().invert());
  const groups = new Map<string, { part: WeaponPart; material: THREE.MeshStandardMaterial; pieces: THREE.BufferGeometry[] }>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const names = [o.name, o.parent?.name ?? ''];
    const is = (match?: RegExp) => !!match && names.some((n) => match.test(n));
    if (is(model.drop)) return;
    const part: WeaponPart = is(model.magazine) ? 'magazine' : is(model.slide?.match) ? 'slide' : 'body';
    const material = readable(o.material as THREE.MeshStandardMaterial);
    const geometry = new THREE.BufferGeometry();
    const from = o.geometry as THREE.BufferGeometry;
    for (const name of ['position', 'normal', ...(material.map ? ['uv'] : [])]) geometry.setAttribute(name, from.getAttribute(name).clone());
    geometry.setIndex(from.index);
    geometry.applyMatrix4(place.clone().multiply(o.matrixWorld));
    if (part === 'magazine' && model.magazineShift) geometry.translate(...model.magazineShift);
    const key = `${part} ${material.uuid}`;
    const group = groups.get(key);
    if (group) group.pieces.push(geometry);
    else groups.set(key, { part, material, pieces: [geometry] });
  });
  return [...groups.values()].map(({ part, material, pieces }) => ({ part, material, geometry: mergeGeometries(pieces) }));
}

/** One file describes its colours in an old way that three.js no longer reads. */
function readable(material: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const old = material.userData.gltfExtensions?.KHR_materials_pbrSpecularGlossiness as { diffuseFactor: number[] } | undefined;
  if (!old) return material;
  const [r, g, b] = old.diffuseFactor as [number, number, number];
  material.color.setRGB(r, g, b);
  material.roughness = 0.55;
  material.metalness = 0;
  return material;
}
