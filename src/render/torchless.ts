import * as THREE from 'three';

/** The light sum of a material with only the glow that spot lights throw back. */
export const TORCHLESS = THREE.ShaderChunk.lights_fragment_begin.replace('getSpotLightInfo( spotLight, geometryPosition, directLight );', 'getSpotLightInfo( spotLight, geometryPosition, directLight ); directLight.color *= 0.07;');

/** The torch belongs to the person who carries it; at arm's length it would bleach their own hands and gun. */
export function keepTorchOff<T extends THREE.Material>(material: T): T {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, gl) => {
    before.call(material, shader, gl);
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', TORCHLESS);
  };
  material.customProgramCacheKey = () => `${key}|torchless`;
  return material;
}

const copies = new WeakMap<THREE.Material, THREE.Material>();
/** The same for a material that others use too: they keep the original. */
export function torchless(material: THREE.Material): THREE.Material {
  let copy = copies.get(material);
  if (!copy) copies.set(material, (copy = keepTorchOff(material.clone())));
  return copy;
}
