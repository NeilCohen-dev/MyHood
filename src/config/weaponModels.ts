import type { WeaponId } from './weapons.ts';

type Triple = readonly [x: number, y: number, z: number];

/**
 * How each weapon looks. Shapes are turned so the barrel points to -z, scaled to metres and moved so the trigger hand is at the origin.
 * `npm run weapons:fetch` puts the Objaverse files in place, `npm run assets:fetch` the ones from polyhaven.com.
 */
export interface WeaponModel {
  title: string;
  author: string;
  /** Where the file is served. */
  path: string;
  /** Page of the original and its place in the open Objaverse collection; left out for CC0 files from polyhaven.com. */
  objaverse?: { source: string; file: string; sha256: string };
  /** Object whose own axes the turn starts from; the whole scene when left out. */
  root?: string;
  /** Turns around x, y and z in this order, radians. */
  turn: Triple;
  scale: number;
  /** The trigger hand, measured in the turned and scaled model. */
  grip: Triple;
  drop?: RegExp;
  magazine?: RegExp;
  /** Where a magazine that the file shows beside the gun belongs. */
  magazineShift?: Triple;
  /** The part that jumps back with every shot, and how far. */
  slide?: { match: RegExp; travel: number };
  /** Where the bullet leaves, from the grip. */
  muzzle: Triple;
  /** Where the grip is held in front of the eye at the hip, and how far away while aiming. */
  hip: Triple;
  aimDistance: number;
  /** Height of the sights above the grip. */
  sight: number;
  /** What the other hand holds, and where it goes to load; left out for one hand. */
  support?: Triple;
  port?: Triple;
  /** Where empty cases fly out. */
  eject?: Triple;
}

const PI = Math.PI;
export const WEAPON_MODELS: Readonly<Record<WeaponId, WeaponModel>> = {
  pistol: {
    title: 'Service Pistol', author: 'Mateusz Sadek', path: 'assets/polyhaven/pistol/model.gltf',
    turn: [0, PI / 2, 0], scale: 1, grip: [0, 0, 0], drop: /magazine_empty|bullet|_b$/, magazine: /magazine/, magazineShift: [0, 0, -0.1], slide: { match: /slide/, travel: 0.03 },
    muzzle: [0, 0.06, -0.178], hip: [0.12, -0.15, -0.4], aimDistance: 0.4, sight: 0.08, port: [-0.02, -0.1, 0], eject: [0.015, 0.07, -0.02],
  },
  uzi: {
    title: 'UZI', author: 'creationwasteland', path: 'assets/weapons/uzi.glb',
    objaverse: { source: 'https://sketchfab.com/3d-models/fde60adc8aff4c61b6a8bea1f9e0743f', file: '000-157/fde60adc8aff4c61b6a8bea1f9e0743f.glb', sha256: 'd04f66ffad5eeec1f8e8bddcb06d29f7470900e2ee46884f7c72f2c07792504a' },
    root: 'RootNode', turn: [0, 0, 0], scale: 1, grip: [0, 0, 0], magazine: /clip_|clip$/, slide: { match: /slide|bolt/, travel: 0.03 },
    muzzle: [0, 0.08, -0.3], hip: [0.12, -0.19, -0.38], aimDistance: 0.24, sight: 0.114, support: [0, 0.055, -0.155], port: [0, -0.1, 0], eject: [0.025, 0.1, -0.04],
  },
  m16: {
    title: 'M16 Assault Rifle', author: 'jeandiz', path: 'assets/weapons/m16.glb',
    objaverse: { source: 'https://sketchfab.com/3d-models/339d0f7b21024387853dd926a5d51b50', file: '000-152/339d0f7b21024387853dd926a5d51b50.glb', sha256: '0901ae9b055666dc32a0123af8f6cd057695e9caba7d480edfc660ffd962eab7' },
    root: 'RootNode', turn: [0, 0, 0], scale: 0.00114, grip: [0, -0.1, 0.075], magazine: /MAGAZINE/, slide: { match: /BOLT/, travel: 0.05 },
    muzzle: [0, 0.099, -0.635], hip: [0.115, -0.235, -0.36], aimDistance: 0.2, sight: 0.174, support: [0, 0.095, -0.31], port: [0, -0.04, -0.14], eject: [0.03, 0.09, -0.09],
  },
  tavor: {
    title: 'Low-Poly Tavor Tar-21', author: 'TastyTony', path: 'assets/weapons/tavor.glb',
    objaverse: { source: 'https://sketchfab.com/3d-models/42ce28f1f3594cc58c80ae276e337eb5', file: '000-077/42ce28f1f3594cc58c80ae276e337eb5.glb', sha256: '818440bb16c6bf66500bb251f24c141a7650cb15b23cfb0a0401d73db2b0aecd' },
    turn: [0, PI / 2, 0], scale: 1.04, grip: [0, 0, 0],
    muzzle: [0, 0.048, -0.355], hip: [0.12, -0.195, -0.37], aimDistance: 0.3, sight: 0.146, support: [0, 0.03, -0.185], port: [0, -0.1, 0.16], eject: [0.03, 0.06, 0.1],
  },
  shotgun: {
    title: 'Remington 870 Shotgun', author: 'Urpo', path: 'assets/weapons/shotgun.glb',
    objaverse: { source: 'https://sketchfab.com/3d-models/05a6a02909ee4fcfa5cde3d76cb067f0', file: '000-029/05a6a02909ee4fcfa5cde3d76cb067f0.glb', sha256: 'a171c1f1618f40fbaffae75148932d5dff5286e0d884bec14478e0dbaec2614a' },
    root: 'Collada_visual_scene_group', turn: [0, PI, 0], scale: 0.5, grip: [0, 0, 0.22],
    muzzle: [0, 0.081, -0.72], hip: [0.11, -0.16, -0.26], aimDistance: 0.2, sight: 0.1, support: [0, 0.045, -0.43], port: [0, 0.03, -0.17], eject: [0.03, 0.06, -0.16],
  },
  sniper: {
    title: 'Bolt Action Rifle 7.62', author: 'Mateusz Sadek', path: 'assets/polyhaven/sniper/model.gltf',
    turn: [0, PI / 2, 0], scale: 1, grip: [0, 0.005, 0.35], drop: /bullet/, slide: { match: /bolt_[ab]$/, travel: 0.09 },
    muzzle: [0, 0.047, -0.947], hip: [0.11, -0.15, -0.27], aimDistance: 0.2, sight: 0.08, support: [0, 0.03, -0.4], port: [0, 0.06, -0.1], eject: [0.03, 0.06, -0.1],
  },
  grenade: {
    title: 'Grenade', author: 'so_O', path: 'assets/weapons/grenade.glb',
    objaverse: { source: 'https://sketchfab.com/3d-models/020c61b503d04e09b6de4946d822a8fc', file: '000-069/020c61b503d04e09b6de4946d822a8fc.glb', sha256: '4256a7c58355453cf4e78bf40e8e6ba2d133d93420be724b3ad1d9c7e42d8d7f' },
    turn: [0, 0, 0], scale: 0.0018, grip: [0, 0.045, 0],
    muzzle: [0, 0, 0], hip: [0.13, -0.13, -0.36], aimDistance: 0.36, sight: 0,
  },
};

export const WEAPON_CREDITS = `Weapons (CC BY 4.0): ${Object.values(WEAPON_MODELS).filter((m) => m.objaverse).map((m) => `${m.title} – ${m.author}`).join(' · ')} · sketchfab.com`;
