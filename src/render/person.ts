import * as THREE from 'three';
import { BONES, GAIT, JOINTS, type BoneName } from '../config/people.ts';
import { WEAPON_MODELS } from '../config/weaponModels.ts';
import { GUNS, WEAPON_IDS, type GunId, type WeaponId } from '../config/weapons.ts';
import type { HandState } from '../sim/arsenal.ts';
import type { Figure } from './figure.ts';
import { buildHands } from './hands.ts';
import { buildKnife } from './knife.ts';
import { keepTorchOff, torchless } from './torchless.ts';
import { MuzzleFlash } from './muzzleFlash.ts';
import type { WeaponMeshes, WeaponPart } from './weaponModels.ts';

/** What the hands are doing, as the simulation sees it. */
export interface HandsPose {
  weapon: WeaponId | null;
  state: HandState;
  /** How far equipping, reloading or throwing has come, 0 to 1. */
  progress: number;
  /** 0 at the hip, 1 at the eye. */
  aim: number;
  /** Metres per second over the ground. */
  speed: number;
  running: boolean;
  /** How far a blow with the knife has come, 0 to 1; null without one. */
  knife: number | null;
}

/** One moment of a person, as the simulation sees it. */
export interface PersonPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  vx: number;
  vz: number;
  crouch: number;
  grounded: boolean;
  /** Seconds since death; 0 while alive. */
  deadFor: number;
  /** Compared to an ordinary person. */
  size?: number;
  hands?: HandsPose;
  /** Reaches out with both arms and drags the feet. `strike` runs from 0 to 1 during a blow. */
  prowl?: { strike: number; seed: number };
  /** A body that falls or flies: how far it leans back from upright, and how wildly the limbs swing (0 to 1). */
  tumble?: { tilt: number; loose: boolean; flail: number };
}

const { lerp, smoothstep: smooth, clamp } = THREE.MathUtils;
const dead = (pose: PersonPose) => pose.deadFor > 0;
const ease = (from: number, to: number, speed: number, dt: number) => to + (from - to) * Math.exp(-speed * dt);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const v3 = (p: readonly [number, number, number], side = 1) => new THREE.Vector3(p[0] * side, p[1], p[2]);
const length = (a: readonly [number, number, number], b: readonly [number, number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Turns the direction and hinge a limb was modelled with into the ones it has now. */
class Turn {
  private readonly rest = new THREE.Matrix4();
  private static readonly m = new THREE.Matrix4();
  private static readonly x = new THREE.Vector3();
  private static readonly y = new THREE.Vector3();
  private static readonly z = new THREE.Vector3();

  constructor(dir: THREE.Vector3, hinge: THREE.Vector3) {
    this.rest.copy(Turn.basis(dir, hinge)).transpose();
  }

  apply(to: THREE.Quaternion, dir: THREE.Vector3, hinge: THREE.Vector3): void {
    to.setFromRotationMatrix(Turn.basis(dir, hinge).multiply(this.rest));
  }

  private static basis(dir: THREE.Vector3, hinge: THREE.Vector3): THREE.Matrix4 {
    Turn.y.copy(dir).normalize();
    Turn.x.crossVectors(Turn.y, hinge).normalize();
    Turn.z.crossVectors(Turn.x, Turn.y);
    return Turn.m.makeBasis(Turn.x, Turn.y, Turn.z);
  }
}

/** Two bones and the hinge between them: knees point forwards, elbows back. */
class TwoBones {
  readonly middle = new THREE.Vector3();
  readonly end = new THREE.Vector3();
  private readonly upperTurn: Turn;
  private readonly lowerTurn: Turn;
  private readonly l1: number;
  private readonly l2: number;
  private readonly dir = new THREE.Vector3();
  private readonly out = new THREE.Vector3();

  constructor(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, hinge: THREE.Vector3) {
    this.l1 = a.distanceTo(b);
    this.l2 = b.distanceTo(c);
    this.upperTurn = new Turn(b.clone().sub(a), hinge);
    this.lowerTurn = new Turn(c.clone().sub(b), hinge);
  }

  /** Reaches from `root` towards `target`, as far as the limb goes. */
  solve(root: THREE.Vector3, target: THREE.Vector3, hinge: THREE.Vector3, upper: THREE.Bone, lower: THREE.Bone): void {
    const { l1, l2, dir, out } = this;
    dir.copy(target).sub(root);
    const d = clamp(dir.length(), Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.998);
    dir.normalize();
    out.copy(hinge).addScaledVector(dir, -hinge.dot(dir)).normalize();
    const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const bulge = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    this.middle.copy(root).addScaledVector(dir, along).addScaledVector(out, bulge);
    this.end.copy(root).addScaledVector(dir, d);
    upper.position.copy(root);
    lower.position.copy(this.middle);
    this.upperTurn.apply(upper.quaternion, dir.copy(this.middle).sub(root), out);
    this.lowerTurn.apply(lower.quaternion, dir.copy(this.end).sub(this.middle), out);
  }
}

const REST: Record<BoneName, THREE.Vector3> = {
  pelvis: v3(JOINTS.pelvis), chest: v3(JOINTS.chest), head: v3(JOINTS.neck),
  upperArmR: v3(JOINTS.shoulder), foreArmR: v3(JOINTS.elbow), upperArmL: v3(JOINTS.shoulder, -1), foreArmL: v3(JOINTS.elbow, -1),
  thighR: v3(JOINTS.hip), shinR: v3(JOINTS.knee), footR: v3(JOINTS.ankle), thighL: v3(JOINTS.hip, -1), shinL: v3(JOINTS.knee, -1), footL: v3(JOINTS.ankle, -1),
};
const LEG = length(JOINTS.hip, JOINTS.knee) + length(JOINTS.knee, JOINTS.ankle);
/** Where the wrists are on the modelled hands that hold a weapon (hands.ts). */
const [GRIP_WRIST, CRADLE_WRIST] = [new THREE.Vector3(0.04, -0.055, 0.113), new THREE.Vector3(-0.06, -0.078, 0.1)];

interface Held { root: THREE.Group; parts: Record<WeaponPart, THREE.Group> }
/** What a person can carry in their hands. */
export interface Armoury { weapons: Record<WeaponId, WeaponMeshes> }

/** A whole person who walks, runs, crouches, holds weapons and falls. Every joint follows from the pose; nothing is played back. */
export class Person {
  readonly group = new THREE.Group();
  private readonly bones: Record<BoneName, THREE.Bone>;
  private readonly arms: [right: TwoBones, left: TwoBones];
  private readonly legs: [right: TwoBones, left: TwoBones];
  private readonly loose: Record<'right' | 'left', THREE.Object3D[]> = { right: [], left: [] };
  private readonly carry = new THREE.Group();
  private readonly held: Record<WeaponId, Held> | null;
  private readonly gloves: { grip: THREE.Object3D; cradle: THREE.Object3D } | null = null;
  private readonly knife: THREE.Mesh | null;
  private readonly flash: MuzzleFlash | null;
  private readonly skeleton: THREE.Skeleton;
  private shown: WeaponId | null = null;
  /** Which way the feet point; the rest of the body turns ahead of them. */
  private feet: number | null = null;
  private turning = false;
  private steps = 0;
  private pace = 0;
  private side = 0;
  private lowered = 0;
  private loading = 0;
  private armed = 0;
  private kick = 0;
  private sinceShot = 10;
  private flinch = 0;
  private air = 0;

  constructor(figure: Figure, armoury?: Armoury) {
    this.bones = Object.fromEntries(BONES.map((name) => [name, new THREE.Bone()])) as Record<BoneName, THREE.Bone>;
    const list = BONES.map((name) => this.bones[name]);
    this.group.add(...list);
    this.skeleton = new THREE.Skeleton(list, BONES.map((name) => new THREE.Matrix4().makeTranslation(REST[name].clone().negate())));
    for (const { geometry, material, hand } of figure.meshes) {
      const mesh = new THREE.SkinnedMesh(geometry, material);
      mesh.bind(this.skeleton, new THREE.Matrix4());
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false; // the renderer hides whole people instead
      this.group.add(mesh);
      if (hand) this.loose[hand].push(mesh);
    }
    const [back, ahead] = [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)];
    const arm = (s: number) => new TwoBones(v3(JOINTS.shoulder, s), v3(JOINTS.elbow, s), v3(JOINTS.wrist, s), back);
    const leg = (s: number) => new TwoBones(v3(JOINTS.hip, s), v3(JOINTS.knee, s), v3(JOINTS.ankle, s), ahead);
    this.arms = [arm(1), arm(-1)];
    this.legs = [leg(1), leg(-1)];
    this.group.add(this.carry);
    this.held = armoury ? this.hang(armoury) : null;
    this.flash = armoury ? new MuzzleFlash() : null;
    this.knife = armoury ? buildKnife() : null;
    if (this.knife) this.group.add(this.knife);
    if (this.flash) {
      const { grip, cradle } = buildHands();
      // Only the gloves: the arms are this person's own.
      this.gloves = { grip: grip.children[0]!, cradle: cradle.children[0]! };
      this.carry.add(this.gloves.grip, this.gloves.cradle, this.flash.group);
      for (const glove of [...Object.values(this.gloves), this.knife!]) {
        glove.castShadow = glove.receiveShadow = true;
        if (glove instanceof THREE.Mesh) keepTorchOff(glove.material as THREE.Material);
      }
    }
  }

  private hang({ weapons }: Armoury): Record<WeaponId, Held> {
    return Object.fromEntries(WEAPON_IDS.map((id) => {
      const root = new THREE.Group();
      const parts = { body: new THREE.Group(), magazine: new THREE.Group(), slide: new THREE.Group() };
      root.add(parts.body, parts.magazine, parts.slide);
      for (const { part, geometry, material } of weapons[id]) {
        const mesh = new THREE.Mesh(geometry, torchless(material));
        mesh.castShadow = mesh.receiveShadow = true;
        parts[part].add(mesh);
      }
      root.visible = false;
      this.carry.add(root);
      return [id, { root, parts }];
    })) as Record<WeaponId, Held>;
  }

  fire(gun: GunId): void {
    this.kick += GUNS[gun].recoil.up * 1.6;
    this.sinceShot = 0;
    this.flash?.fire();
  }

  /** Forgets the last pose, for a body that is used for somebody else. */
  reset(): void {
    this.feet = null;
    this.turning = false;
    this.steps = this.pace = this.side = this.kick = this.flinch = this.air = 0;
  }

  /** A blow that throws the upper body back for a moment. */
  hit(): void {
    this.flinch = 1;
  }

  update(pose: PersonPose, dt: number): void {
    const { bones } = this;
    const { hands, prowl } = pose;
    const dead = pose.deadFor > 0;
    const weapon = dead ? null : hands?.weapon ?? null;
    const size = pose.size ?? 1;
    // Long legs take fewer steps.
    const speed = Math.hypot(pose.vx, pose.vz) / size;
    this.group.scale.setScalar(size);
    this.show(weapon);
    this.sinceShot += dt;
    this.kick = ease(this.kick, 0, 13, dt);
    this.flinch = ease(this.flinch, 0, 6, dt);
    this.pace = ease(this.pace, speed, 11, dt);
    this.air = ease(this.air, pose.grounded ? 0 : 1, 12, dt);
    this.armed = ease(this.armed, weapon ? 1 : 0, 9, dt);
    this.lowered = ease(this.lowered, hands?.running && hands.state !== 'reloading' ? 1 : 0, 8, dt);
    this.loading = ease(this.loading, hands?.state === 'reloading' ? 1 : 0, 9, dt);

    // The feet wait until the look has turned far enough, and always follow while walking.
    this.feet ??= pose.yaw;
    const moving = speed > 0.4;
    let twist = wrap(pose.yaw - this.feet);
    if (Math.abs(twist) > GAIT.turnAfter) this.turning = true;
    if (Math.abs(twist) < 0.08) this.turning = false;
    if ((moving || this.turning) && !dead) this.feet += twist * (1 - Math.exp(-(moving ? 10 : GAIT.turnSpeed) * dt));
    twist = clamp(wrap(pose.yaw - this.feet), -1.1, 1.1);
    const [sin, cos] = [Math.sin(this.feet), Math.cos(this.feet)];
    // Movement seen from the feet: to the right and ahead.
    const [right, ahead] = moving ? [(pose.vx * cos - pose.vz * sin) / (speed * size), (-pose.vx * sin - pose.vz * cos) / (speed * size)] : [0, 0];
    this.side = ease(this.side, right, 9, dt);

    const { tumble } = pose;
    // Someone who is thrown goes limp at once.
    const down = dead ? Math.min(1, pose.deadFor / (tumble?.loose ? GAIT.limp : GAIT.fall)) : 0;
    if (tumble) this.feet += wrap(pose.yaw - this.feet) * (1 - Math.exp(-14 * dt));
    const fallen = down * down * (3 - 2 * down);
    this.group.position.set(pose.x, pose.y + (tumble ? 0 : 0.11 * fallen), pose.z);
    this.group.rotation.set(tumble ? tumble.tilt : -1.5 * fallen * (prowl ? -1 : 1), this.feet, 0.18 * fallen, 'YXZ');

    // Steps: each foot stands still on the ground half of the time and swings forward in the other half.
    const cycle = GAIT.stride + GAIT.strideBySpeed * this.pace;
    const stepping = Math.min(1, this.pace / 1.2);
    const shuffle = this.turning && !moving ? 0.6 : 0;
    this.steps = (this.steps + ((speed + shuffle * 1.4) * dt) / cycle) % 1;
    const run = smooth(this.pace, 3, 7);
    const crouch = pose.crouch * (1 - fallen);
    const bob = Math.abs(Math.sin(this.steps * Math.PI * 2)) * 0.035 * stepping;
    const buckle = tumble?.loose ? 0 : Math.sin(Math.PI * down) * 0.22;
    const hipHeight = JOINTS.pelvis[1] - 0.025 - 0.035 * stepping - 0.05 * run + bob - crouch * 0.4 - buckle - (prowl ? 0.05 : 0);
    const limp = prowl ? Math.sin(this.steps * Math.PI * 2 + prowl.seed) : 0;
    const pelvis = bones.pelvis.position.set(limp * 0.03 * stepping, hipHeight, crouch * 0.05);
    bones.pelvis.rotation.set(-0.05 * run - crouch * 0.35, -this.side * 0.45 * Math.sign(ahead || 1) + twist * 0.25, limp * 0.05, 'YXZ');

    const lean = -(GAIT.lean * this.pace * Math.max(-0.4, ahead) + crouch * 0.62 + (prowl ? 0.28 : 0)) + this.flinch * 0.4 + this.kick * 0.5;
    const look = clamp(pose.pitch, -1.1, 1.1) * (1 - fallen);
    const turn = bones.chest.rotation.set(lean + look * 0.3 * this.armed, twist * 0.75 - 0.16 * this.armed * (1 - this.lowered) + Math.sin(this.steps * Math.PI * 2) * 0.1 * stepping * (1 - this.armed), -this.side * 0.05 + limp * 0.09, 'YXZ');
    bones.chest.position.copy(new THREE.Vector3(0, JOINTS.chest[1] - JOINTS.pelvis[1], 0).applyEuler(bones.pelvis.rotation).add(pelvis));
    const onChest = (p: THREE.Vector3) => p.applyEuler(turn).add(bones.chest.position);
    bones.head.position.copy(onChest(REST.head.clone().sub(REST.chest)));
    const tilt = prowl ? 0.22 * Math.sin(prowl.seed * 7) : 0;
    bones.head.rotation.set(look * 0.75 + (prowl ? 0.12 : 0) - (hands?.aim ?? 0) * 0.1 * this.armed + 0.35 * fallen, twist, tilt - (hands?.aim ?? 0) * 0.12 * this.armed, 'YXZ');

    this.placeLegs(pose, { cycle, stepping, run, right, ahead, crouch, shuffle, fallen });
    this.placeArms(pose, weapon, { twist, look, stepping, run, fallen, onChest }, dt);
    this.group.updateMatrixWorld(true);
  }

  private placeLegs(pose: PersonPose, s: { cycle: number; stepping: number; run: number; right: number; ahead: number; crouch: number; shuffle: number; fallen: number }): void {
    const { bones } = this;
    const sides = [[1, this.legs[0], bones.thighR, bones.shinR, bones.footR], [-1, this.legs[1], bones.thighL, bones.shinL, bones.footL]] as const;
    for (const [side, leg, thigh, shin, foot] of sides) {
      const hip = new THREE.Vector3(JOINTS.hip[0] * side, JOINTS.hip[1] - JOINTS.pelvis[1], 0).applyEuler(bones.pelvis.rotation).add(bones.pelvis.position);
      const phase = (this.steps + (side > 0 ? 0 : 0.5)) % 1;
      const stand = lerp(0.58, 0.4, s.run);
      const reach = Math.min((s.cycle * stand) / 2, 0.52) * s.stepping;
      const swinging = phase >= stand;
      const t = swinging ? (phase - stand) / (1 - stand) : phase / stand;
      const slide = swinging ? lerp(-reach, reach, smooth(t, 0, 1)) : lerp(reach, -reach, t);
      const drag = pose.prowl && side > 0 ? 0.35 : 1;
      const lift = swinging ? Math.sin(Math.PI * t) * ((GAIT.lift + GAIT.liftBySpeed * this.pace) * s.stepping * drag + 0.05 * s.shuffle) : 0;
      // Behind a runner the heel rises towards the seat.
      const kickBack = swinging ? Math.sin(Math.PI * Math.min(1, t * 1.4)) * 0.2 * s.run * Math.max(0, s.ahead) : 0;
      // At rest one foot stands a little ahead, more so in a crouch or with a weapon.
      const stance = (1 - s.stepping) * (0.05 + 0.07 * this.armed + 0.14 * s.crouch) * -side;
      const target = new THREE.Vector3(
        (JOINTS.ankle[0] + 0.02 * (1 - s.stepping) + 0.05 * s.crouch) * side + slide * s.right,
        JOINTS.ankle[1] + lift + kickBack + this.air * (side > 0 ? 0.3 : 0.16),
        JOINTS.ankle[2] - slide * s.ahead - stance + this.air * (side > 0 ? 0.02 : 0.2),
      );
      if (s.fallen > 0) target.lerp(new THREE.Vector3((0.13 + (side > 0 ? 0.12 : 0)) * side, JOINTS.ankle[1] + (side > 0 ? 0.1 : 0.02), (side > 0 ? 0.09 : 0.02) * (pose.prowl ? -1 : 1)), s.fallen);
      if (pose.tumble) target.add(this.swing(side, pose, 0.42));
      const pitch = (swinging ? lerp(-0.75, 0.3, smooth(t, 0.1, 0.9)) : lerp(0.25, -0.35, smooth(t, 0, 1)) * (t < 0.2 || t > 0.6 ? 1 : 0.2)) * s.stepping * Math.max(0.2, s.ahead) - this.air * 0.5 - 0.6 * s.fallen;
      // Heels leave the ground rather than the leg stretching.
      const far = target.distanceTo(hip) - LEG * 0.995;
      if (far > 0) target.lerp(hip, far / target.distanceTo(hip));
      const knee = new THREE.Vector3(0.12 * side + 0.25 * s.crouch * side, 0.1, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), bones.pelvis.rotation.y * 0.6);
      leg.solve(hip, target, knee, thigh, shin);
      foot.position.copy(leg.end);
      foot.rotation.set(pitch, -0.1 * side + bones.pelvis.rotation.y * 0.6, 0, 'YXZ');
    }
  }

  /** Limbs of a flying body swing about; each its own way. */
  private swing(which: number, { tumble, deadFor }: PersonPose, far: number): THREE.Vector3 {
    const t = deadFor * 11 + which * 2.1;
    return new THREE.Vector3(Math.sin(t * 0.8) * 0.5, Math.abs(Math.sin(t * 0.6)) * 0.6, Math.sin(t)).multiplyScalar(far * tumble!.flail);
  }

  private placeArms(pose: PersonPose, weapon: WeaponId | null, s: { twist: number; look: number; stepping: number; run: number; fallen: number; onChest: (p: THREE.Vector3) => THREE.Vector3 }, dt: number): void {
    const { bones, carry } = this;
    const { hands, prowl } = pose;
    const swing = Math.sin(this.steps * Math.PI * 2);
    const targets = ([1, -1] as const).map((side) => {
      const shoulder = s.onChest(new THREE.Vector3(JOINTS.shoulder[0] * side, JOINTS.shoulder[1] - JOINTS.chest[1], JOINTS.shoulder[2]));
      let wrist: THREE.Vector3;
      if (prowl) {
        // Groping forwards; a blow swings down from above.
        const reach = side > 0 ? 1 : 0.86;
        const blow = Math.sin(Math.PI * prowl.strike);
        wrist = new THREE.Vector3(0.02 * side - 0.1 * side * blow, -0.1 + 0.05 * Math.sin(this.steps * 6.28 + side + prowl.seed) + 0.34 * blow * (prowl.strike < 0.5 ? 1 : -0.4), -0.45 * reach);
      } else {
        const front = -0.03 - side * -swing * (0.13 + 0.17 * s.run) * s.stepping;
        wrist = new THREE.Vector3((0.075 - 0.07 * s.run) * side, lerp(-0.515, -0.24, s.run * s.stepping) + this.air * 0.12, front - 0.16 * s.run * s.stepping);
        wrist.x += this.air * 0.16 * side;
      }
      wrist.applyAxisAngle(new THREE.Vector3(0, 1, 0), bones.chest.rotation.y).add(shoulder);
      if (s.fallen > 0) wrist.lerp(shoulder.clone().add(new THREE.Vector3(0.4 * side, side > 0 ? 0.12 : -0.3, 0.12)), s.fallen);
      if (pose.tumble) wrist.add(this.swing(-side * 1.7, pose, 0.34));
      return { shoulder, wrist };
    }) as [{ shoulder: THREE.Vector3; wrist: THREE.Vector3 }, { shoulder: THREE.Vector3; wrist: THREE.Vector3 }];

    carry.visible = weapon !== null;
    let leftHolds = false;
    if (weapon && hands) {
      const model = WEAPON_MODELS[weapon];
      const gun = weapon === 'grenade' ? null : GUNS[weapon];
      const long = gun?.slot === 'long';
      const aim = smooth(hands.aim, 0, 1);
      const { state, progress: p } = hands;
      const swap = state === 'equipping' ? (1 - p) ** 2 : 0;
      const wind = state === 'throwing' ? smooth(p, 0, 0.55) - smooth(p, 0.6, 1) * 1.7 : 0;
      const low = this.lowered;
      // Measured from between the shoulders, turned with the look.
      const at = new THREE.Vector3(
        lerp(long ? 0.185 : 0.12, long ? 0.09 : 0.03, aim) - 0.02 * low,
        lerp(long ? -0.25 : -0.24, 0.17 - model.sight, aim) - 0.09 * low - 0.35 * swap + Math.max(0, wind) * 0.42,
        lerp(long ? -0.27 : -0.36, long ? -0.33 : -0.47, aim) + 0.06 * low + this.kick * 0.9 + Math.max(0, wind) * 0.5 + Math.min(0, wind) * 0.22,
      );
      const facing = new THREE.Euler(s.look + this.kick * 0.8 - 0.55 * low - swap * 0.8 + this.loading * 0.22 + (long ? 0 : 0.03), s.twist + (long ? 0.62 : 0.2) * low, -this.loading * 0.35, 'YXZ');
      at.applyEuler(new THREE.Euler(s.look, s.twist, 0, 'YXZ'));
      carry.position.copy(s.onChest(new THREE.Vector3(0, JOINTS.shoulder[1] - JOINTS.chest[1], 0))).add(at);
      carry.quaternion.setFromEuler(facing);

      const { parts } = this.held![weapon];
      const load = state === 'reloading' ? p : 0;
      const out = gun?.oneByOne ? 0 : load < 0.5 ? smooth(load, 0.14, 0.34) : 1 - smooth(load, 0.52, 0.72);
      parts.magazine.position.set(0, -0.3 * out, 0.06 * out);
      parts.magazine.visible = out < 0.97;
      const byHand = gun?.scope === true;
      const bolt = byHand ? smooth(this.sinceShot, 0.35, 0.6) - smooth(this.sinceShot, 0.7, 0.95) : Math.max(0, 1 - this.sinceShot / 0.07);
      parts.slide.position.z = (model.slide?.travel ?? 0) * bolt;

      const { grip, cradle } = this.gloves!;
      grip.position.set(0, 0, 0);
      if (byHand && model.port) {
        const reach = smooth(this.sinceShot, 0.15, 0.35) - smooth(this.sinceShot, 0.95, 1.15);
        grip.position.set((model.port[0] + 0.02) * reach, model.port[1] * reach, model.port[2] * reach + parts.slide.position.z);
      }
      targets[0].wrist.copy(GRIP_WRIST).add(grip.position).applyQuaternion(carry.quaternion).add(carry.position);
      cradle.visible = leftHolds = model.support !== undefined;
      if (model.support && model.port) {
        const away = gun?.oneByOne ? (state === 'reloading' ? Math.sin(Math.PI * Math.min(1, p)) : 0) : smooth(load, 0.02, 0.14) * (1 - smooth(load, 0.76, 0.92));
        const [a, b] = [model.support, model.port];
        cradle.position.set(lerp(a[0], b[0], away), lerp(a[1], b[1], away) - 0.3 * out, lerp(a[2], b[2], away) + 0.06 * out);
        targets[1].wrist.copy(CRADLE_WRIST).add(cradle.position).applyQuaternion(carry.quaternion).add(carry.position);
      }
      this.flash!.update(model.muzzle, dt);
    }
    const knife = dead(pose) ? null : hands?.knife ?? null;
    if (this.knife) this.knife.visible = knife !== null;
    if (knife !== null) {
      leftHolds = false;
      if (this.gloves) this.gloves.cradle.visible = false;
      // Drawn back beside the shoulder, then thrust across to the front.
      const [back, out] = [smooth(knife, 0, 0.2) * (1 - smooth(knife, 0.2, 0.36)), smooth(knife, 0.2, 0.36) * (1 - smooth(knife, 0.5, 1))];
      const reach = new THREE.Vector3(-0.1 * back + 0.2 * out, -0.18 + 0.2 * back + 0.1 * out, -0.2 + 0.2 * back - 0.38 * out);
      targets[1].wrist.copy(reach.applyEuler(new THREE.Euler(s.look, s.twist, 0, 'YXZ')).add(targets[1].shoulder));
      const ahead = new THREE.Vector3(0.25 * out, 0.5 - 0.5 * out, -1).normalize().applyEuler(new THREE.Euler(s.look, s.twist, 0, 'YXZ'));
      this.knife!.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), ahead);
      this.knife!.position.copy(targets[1].wrist).addScaledVector(ahead, 0.07);
    }
    for (const o of this.loose.right) o.visible = weapon === null;
    for (const o of this.loose.left) o.visible = !leftHolds;
    const back = (side: number) => new THREE.Vector3(0.55 * side, -0.75, 0.6).applyAxisAngle(new THREE.Vector3(0, 1, 0), bones.chest.rotation.y);
    this.arms[0].solve(targets[0].shoulder, targets[0].wrist, back(1), bones.upperArmR, bones.foreArmR);
    this.arms[1].solve(targets[1].shoulder, targets[1].wrist, back(-1), bones.upperArmL, bones.foreArmL);
  }

  private show(weapon: WeaponId | null): void {
    if (weapon === this.shown || !this.held) return;
    if (this.shown) this.held[this.shown].root.visible = false;
    if (weapon) this.held[weapon].root.visible = true;
    this.shown = weapon;
  }

  /** Places in the world, for tracers and empty cases. */
  muzzle(): THREE.Vector3 {
    return this.carry.localToWorld(new THREE.Vector3(...(this.shown ? WEAPON_MODELS[this.shown].muzzle : [0, 0, 0] as const)));
  }

  ejector(): THREE.Vector3 | null {
    const at = this.shown && WEAPON_MODELS[this.shown].eject;
    return at ? this.carry.localToWorld(new THREE.Vector3(...at)) : null;
  }

  /** The figure and the weapon models are shared and stay. */
  dispose(): void {
    this.flash?.dispose();
    this.skeleton.dispose();
    if (this.knife) {
      this.knife.geometry.dispose();
      (this.knife.material as THREE.Material).dispose();
    }
    if (this.gloves) {
      for (const glove of Object.values(this.gloves) as THREE.Mesh[]) {
        glove.geometry.dispose();
        (glove.material as THREE.Material).dispose();
      }
    }
    this.group.removeFromParent();
  }
}
