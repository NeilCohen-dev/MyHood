import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { CABIN_FILE } from '../config/cabin.ts';
import { CAR_ASSET_ROOT, CAR_LEVELS, CAR_MODEL_NAMES, CAR_PARTS, type CarModelName, type CarPart } from '../config/carModels.ts';
import type { WeaponId } from '../config/weapons.ts';
import { loadWeapons, type WeaponMeshes } from './weaponModels.ts';
import { ASSET_ROOT, TEXTURE_SETS, type TextureName } from '../config/assetList.ts';

export interface TextureSet {
  color: THREE.Texture;
  normal: THREE.Texture;
  /** Red is ambient occlusion, green roughness, blue metalness. */
  arm: THREE.Texture;
  metres: number;
}

export interface Assets {
  textures: Record<TextureName, TextureSet>;
  sky: THREE.DataTexture;
  /** Unit vector towards the sun in the sky photo, so shadows agree with it. */
  sunDirection: THREE.Vector3;
  /** Average colour just above the horizon; distant things fade to it. */
  horizon: THREE.Color;
  coveredCar: THREE.Mesh[];
  cars: Record<CarModelName, CarLevels>;
  /** The inside of the driven car, a shape for every finish. */
  cabin: ReadonlyMap<string, THREE.BufferGeometry>;
  weapons: Record<WeaponId, WeaponMeshes>;
}

/** The shapes of one car model at each distance. */
export type CarLevels = Record<(typeof CAR_LEVELS)[number]['name'], Partial<Record<CarPart, THREE.BufferGeometry>>>;

/** Loads everything shared by all maps. The result lives as long as the page. */
export async function loadAssets(): Promise<Assets> {
  const loader = new THREE.TextureLoader();
  const load = async (path: string, colour: boolean) => {
    const texture = await loader.loadAsync(`${ASSET_ROOT}/${path}`);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    if (colour) texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  };
  const names = Object.keys(TEXTURE_SETS) as TextureName[];
  const [sets, sky, car, cars, cabin, weapons] = await Promise.all([
    Promise.all(names.map(async (name) => {
      const [color, normal, arm] = await Promise.all([
        load(`${name}/color.jpg`, true), load(`${name}/normal.jpg`, false), load(`${name}/arm.jpg`, false),
      ]);
      return [name, { color, normal, arm, metres: TEXTURE_SETS[name].metres }] as const;
    })),
    new HDRLoader().loadAsync(`${ASSET_ROOT}/sky.hdr`),
    new GLTFLoader().loadAsync(`${ASSET_ROOT}/coveredCar/model.gltf`),
    Promise.all(CAR_MODEL_NAMES.map(async (name) => [name, await loadCar(name)] as const)),
    new GLTFLoader().loadAsync(`${CAR_ASSET_ROOT}/${CABIN_FILE}`),
    loadWeapons(),
  ]);
  sky.mapping = THREE.EquirectangularReflectionMapping;
  const coveredCar: THREE.Mesh[] = [];
  car.scene.updateMatrixWorld(true);
  car.scene.traverse((o) => {
    if (o instanceof THREE.Mesh) coveredCar.push(o);
  });
  return {
    textures: Object.fromEntries(sets) as Assets['textures'],
    sky,
    sunDirection: brightestDirection(sky),
    horizon: horizonColor(sky),
    coveredCar,
    cars: Object.fromEntries(cars) as Assets['cars'],
    cabin: new Map(cabin.scene.children.flatMap((o) => (o instanceof THREE.Mesh ? [[o.name, o.geometry] as const] : []))),
    weapons,
  };
}

async function loadCar(name: CarModelName): Promise<CarLevels> {
  const { scene } = await new GLTFLoader().loadAsync(`${CAR_ASSET_ROOT}/${name}.glb`);
  return Object.fromEntries(CAR_LEVELS.map((level) => [level.name, Object.fromEntries(CAR_PARTS.flatMap((part) => {
    const mesh = scene.getObjectByName(`${level.name}-${part}`);
    return mesh instanceof THREE.Mesh ? [[part, mesh.geometry]] : [];
  }))])) as CarLevels;
}

function brightestDirection(sky: THREE.DataTexture): THREE.Vector3 {
  const { data, width, height } = sky.image as { data: Uint16Array | Float32Array; width: number; height: number };
  let best = -1;
  let at = 0;
  for (let i = 0; i < width * height; i++) {
    // Half-float bit patterns sort like the numbers they hold, so no decoding is needed.
    const light = data[i * 4]! + data[i * 4 + 1]! + data[i * 4 + 2]!;
    if (light > best) {
      best = light;
      at = i;
    }
  }
  const u = ((at % width) + 0.5) / width;
  const row = (Math.floor(at / width) + 0.5) / height;
  const v = sky.flipY ? 1 - row : row;
  const elevation = Math.abs((v - 0.5) * Math.PI); // a sun below the horizon only means flipped rows
  const azimuth = (u - 0.5) * Math.PI * 2;
  return new THREE.Vector3(Math.cos(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.sin(azimuth) * Math.cos(elevation));
}

function horizonColor(sky: THREE.DataTexture): THREE.Color {
  const { data, width, height } = sky.image as { data: Uint16Array; width: number; height: number };
  const row = Math.floor(height * 0.485); // rows run from the top of the sky down
  const sum = [0, 0, 0];
  for (let x = 0; x < width; x++) {
    for (let k = 0; k < 3; k++) sum[k]! += Math.min(4, THREE.DataUtils.fromHalfFloat(data[(row * width + x) * 4 + k]!));
  }
  return new THREE.Color(sum[0]! / width, sum[1]! / width, sum[2]! / width);
}
