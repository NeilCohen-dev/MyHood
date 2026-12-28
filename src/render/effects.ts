import * as THREE from 'three';
import type { RayHit, Surface, Vec3 } from '../sim/shotWorld.ts';
import { canvasTexture } from './canvasTextures.ts';

const PARTICLES = 700;
const HOLES = 160;
const SCORCHES = 12;
const CASES = 40;
const TRACERS = 16;

interface Particle {
  at: THREE.Vector3; velocity: THREE.Vector3; color: THREE.Color;
  age: number; life: number; size: number; grow: number; drag: number; gravity: number; spin: number; turn: number;
  /** Opacity at birth; `glow` 1 only adds light, 0 covers what is behind. */
  alpha: number; glow: number; seed: number;
}
interface Case { at: THREE.Vector3; velocity: THREE.Vector3; turn: THREE.Euler; spin: THREE.Vector3; floor: number; age: number }
interface Tracer { from: THREE.Vector3; to: THREE.Vector3; age: number; life: number }

/** Colour of the dust each surface gives off, in the light of the scene. */
const DUST: Record<Surface, readonly [number, number, number]> = {
  wall: [0.95, 0.86, 0.72], ground: [0.5, 0.41, 0.3], roof: [0.72, 0.34, 0.22], wood: [0.42, 0.33, 0.22], metal: [0.5, 0.5, 0.5],
};
const UP = new THREE.Vector3(0, 1, 0);
const spread = (by: number) => (Math.random() - 0.5) * 2 * by;

/** Bullet holes, dust, sparks, empty cases, tracers and explosions. Every kind has a fixed number of pieces that are used again and again. */
export class Effects {
  readonly group = new THREE.Group();
  private readonly particles: Particle[] = Array.from({ length: PARTICLES }, () => ({
    at: new THREE.Vector3(), velocity: new THREE.Vector3(), color: new THREE.Color(), age: 1, life: 0, size: 0, grow: 0, drag: 0, gravity: 0, spin: 0, turn: 0, alpha: 0, glow: 0, seed: 0,
  }));
  private nextParticle = 0;
  private readonly cloud: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly holes: THREE.InstancedMesh;
  private readonly scorches: THREE.InstancedMesh;
  private nextHole = 0;
  private nextScorch = 0;
  private readonly caseMesh: THREE.InstancedMesh;
  private readonly cases: Case[] = [];
  private nextCase = 0;
  private readonly tracerMesh: THREE.InstancedMesh;
  private readonly tracers: Tracer[] = [];
  private nextTracer = 0;
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly one = new THREE.Vector3(1, 1, 1);

  constructor() {
    this.cloud = buildCloud();
    const decal = (map: THREE.Texture, size: number, count: number) => {
      const material = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
      const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(size, size), material, count);
      mesh.receiveShadow = true;
      return mesh;
    };
    this.holes = decal(holeTexture(), 0.12, HOLES);
    this.scorches = decal(scorchTexture(), 4.4, SCORCHES);
    this.caseMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0055, 0.006, 0.034, 8).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xc79a45, metalness: 0.9, roughness: 0.3 }), CASES);
    this.tracerMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.6, 1.8), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }), TRACERS);
    for (const mesh of [this.holes, this.scorches, this.caseMesh, this.tracerMesh]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
    }
    this.scorches.renderOrder = 1;
    this.holes.renderOrder = 2;
    this.group.add(this.scorches, this.holes, this.caseMesh, this.tracerMesh, this.cloud);
  }

  /** How bright smoke and dust are: 1 by day. */
  set light(light: number) {
    this.cloud.material.uniforms.uLight!.value = light;
  }

  /** What a bullet leaves where it lands. `weight` below 1 makes it smaller, for pellets. */
  impact({ point, normal, surface }: RayHit, weight = 1): void {
    const out = new THREE.Vector3(...normal);
    const at = new THREE.Vector3(...point).addScaledVector(out, 0.01);
    // Cars may drive away, and thin metal would show the hole floating, so metal only throws sparks.
    if (surface !== 'metal') this.hole(at, out, surface, weight);
    const [r, g, b] = DUST[surface];
    const puffs = Math.max(1, Math.round((surface === 'metal' ? 1 : 5) * weight));
    for (let i = 0; i < puffs; i++) {
      const p = this.spawn(at, 0.35 + Math.random() * 0.5, 0.05 * weight + Math.random() * 0.05, 0.55 * weight, 0.55, 0);
      p.velocity.copy(out).multiplyScalar(0.5 + Math.random() * 1.6).add(new THREE.Vector3(spread(0.5), spread(0.5) + 0.25, spread(0.5)));
      p.drag = 4;
      p.gravity = 0.4;
      p.color.setRGB(r, g, b);
    }
    const hot = surface === 'metal';
    const chips = Math.round((hot ? 9 : 5) * weight);
    for (let i = 0; i < chips; i++) {
      const p = this.spawn(at, 0.25 + Math.random() * 0.35, hot ? 0.012 : 0.014, 0, 1, hot ? 1 : 0);
      p.velocity.copy(out).multiplyScalar(1.5 + Math.random() * 4).add(new THREE.Vector3(spread(2.2), spread(2.2) + 1, spread(2.2)));
      p.gravity = 9.8;
      if (hot) p.color.setRGB(9, 5.2, 1.8);
      else p.color.setRGB(r * 0.6, g * 0.6, b * 0.6);
    }
  }

  /** Blood where a body was hit: a dark mist, and drops thrown the way the blow went. `carried` along by a car, it stays ahead of the windscreen. */
  blood(point: Vec3, dir: Vec3, weight = 1, carried: Vec3 = [0, 0, 0]): void {
    const carry = new THREE.Vector3(...carried).multiplyScalar(1.3);
    const moving = carry.lengthSq() > 0;
    const at = new THREE.Vector3(...point).addScaledVector(carry, 0.03);
    const along = new THREE.Vector3(...dir);
    for (let i = 0; i < Math.ceil(4 * weight); i++) {
      const p = this.spawn(at, 0.25 + Math.random() * 0.3, 0.05, 0.5, 0.5, 0);
      p.velocity.copy(along).multiplyScalar(0.6 + Math.random() * 1.6).add(new THREE.Vector3(spread(0.5), spread(0.4), spread(0.5))).add(carry);
      p.drag = moving ? 0.3 : 4;
      p.color.setRGB(0.16, 0.012, 0.01);
    }
    for (let i = 0; i < Math.ceil(8 * weight); i++) {
      const p = this.spawn(at, 0.35 + Math.random() * 0.3, 0.012 + Math.random() * 0.012, 0, 0.95, 0);
      p.velocity.copy(along).multiplyScalar(1 + Math.random() * 3.5).add(new THREE.Vector3(spread(1.4), spread(1.2) + 0.9, spread(1.4))).add(carry);
      p.gravity = 9.8;
      p.color.setRGB(0.1, 0.006, 0.006);
    }
  }

  /** A bomber: a wet burst of dark mist, shreds and foul steam. */
  burst([x, y, z]: Vec3, floor: number): void {
    const at = new THREE.Vector3(x, y, z);
    for (let i = 0; i < 34; i++) {
      const p = this.spawn(at, 0.5 + Math.random() * 0.8, 0.35 + Math.random() * 0.45, 1.5, 0.75, 0);
      p.velocity.set(spread(6), spread(3) + 1.5, spread(6));
      p.drag = 4.5;
      if (i % 3) p.color.setRGB(0.17, 0.016, 0.012);
      else p.color.setRGB(0.3, 0.27, 0.08);
    }
    for (let i = 0; i < 60; i++) {
      const p = this.spawn(at, 0.6 + Math.random() * 0.8, 0.02 + Math.random() * 0.05, 0, 1, 0);
      p.velocity.set(spread(9), 1 + Math.random() * 7, spread(9));
      p.gravity = 9.8;
      p.color.setRGB(0.12 + Math.random() * 0.08, 0.01, 0.008);
    }
    this.scorch(x, floor, z);
  }

  /** One frame of a damaged car: `smoke` from 0 to 1, and flames once it burns. (x, y, z) is the bonnet. */
  smolder(x: number, y: number, z: number, smoke: number, burning: boolean, dt: number): void {
    const wide = burning ? 0.7 : 0.35;
    if (Math.random() < (5 + 20 * smoke) * dt) {
      const p = this.spawn(new THREE.Vector3(x + spread(wide), y, z + spread(wide)), 1.3 + Math.random() * 1.5, 0.22, 0.75, 0.2 + 0.42 * smoke, 0);
      p.velocity.set(spread(0.3) + 0.35, 1.3 + Math.random(), spread(0.3));
      p.drag = 0.5;
      const shade = 0.45 - 0.38 * smoke;
      p.color.setRGB(shade, shade, shade);
    }
    if (!burning) return;
    for (let due = 70 * dt; Math.random() < due; due--) {
      const p = this.spawn(new THREE.Vector3(x + spread(wide), y - 0.1, z + spread(wide)), 0.3 + Math.random() * 0.4, 0.2 + Math.random() * 0.16, 0.35, 0.42, 0.8);
      p.velocity.set(spread(0.3), 1.1 + Math.random() * 1.5, spread(0.3));
      p.color.setRGB(2.6, 0.62 + Math.random() * 0.45, 0.09);
    }
  }

  tracer(from: THREE.Vector3, to: Vec3): void {
    const end = new THREE.Vector3(...to);
    const length = from.distanceTo(end);
    if (length < 4) return;
    this.tracers[this.nextTracer] = { from: from.clone(), to: end, age: 0, life: Math.min(0.12, length / 900 + 0.02) };
    this.nextTracer = (this.nextTracer + 1) % TRACERS;
  }

  /** Smoke at the muzzle. */
  smoke(at: THREE.Vector3, ahead: THREE.Vector3): void {
    for (let i = 0; i < 2; i++) {
      const p = this.spawn(at, 0.5 + Math.random() * 0.4, 0.03, 0.28, 0.13, 0);
      p.velocity.copy(ahead).multiplyScalar(1.2 + Math.random()).add(new THREE.Vector3(spread(0.15), 0.25, spread(0.15)));
      p.drag = 3;
      p.color.setRGB(0.8, 0.8, 0.8);
    }
  }

  eject(at: THREE.Vector3, right: THREE.Vector3, floor: number): void {
    this.cases[this.nextCase] = {
      at: at.clone(), velocity: right.clone().multiplyScalar(1.6 + Math.random()).add(new THREE.Vector3(spread(0.3), 1.6 + Math.random() * 0.7, spread(0.3))),
      turn: new THREE.Euler(spread(3), spread(3), spread(3)), spin: new THREE.Vector3(spread(20), spread(20), spread(20)), floor, age: 0,
    };
    this.nextCase = (this.nextCase + 1) % CASES;
  }

  /** `big` is its size compared to a grenade. */
  explosion([x, y, z]: Vec3, floor: number, big = 1): void {
    const at = new THREE.Vector3(x, y + 0.2, z);
    const flash = this.spawn(at, 0.12, 3.2 * big, 10, 1, 1);
    flash.color.setRGB(14, 10, 6);
    for (let i = 0; i < 46; i++) {
      const p = this.spawn(at, 1.6 + Math.random() * 2.6, (0.7 + Math.random() * 0.7) * big, 0.95 * big, 0.62, 0);
      p.velocity.set(spread(5), 0.6 + Math.random() * 5.5, spread(5)).multiplyScalar(big);
      p.drag = 2.6;
      p.gravity = -0.5;
      const shade = 0.13 + Math.random() * 0.24;
      p.color.setRGB(shade * 1.05, shade, shade * 0.94);
    }
    // Drawn after the smoke, so the fire shines through it.
    for (let i = 0; i < 26; i++) {
      const p = this.spawn(at, (0.28 + Math.random() * 0.4) * big, (0.5 + Math.random() * 0.6) * big, 2.4, 0.9, 0.75);
      p.velocity.set(spread(6), Math.random() * 6, spread(6)).multiplyScalar(big);
      p.drag = 5;
      p.color.setRGB(6.5, 2.4 + Math.random(), 0.6);
    }
    for (let i = 0; i < 34; i++) {
      // Dust that rolls away along the ground.
      const a = (i / 34) * Math.PI * 2;
      const p = this.spawn(new THREE.Vector3(x, floor + 0.15, z), 1 + Math.random() * 1.3, 0.35, 1.3, 0.38, 0);
      p.velocity.set(Math.cos(a) * (6 + Math.random() * 5), 0.5, Math.sin(a) * (6 + Math.random() * 5));
      p.drag = 3.4;
      p.color.setRGB(0.62, 0.53, 0.41);
    }
    for (let i = 0; i < 46; i++) {
      const hot = i % 2 === 0;
      const p = this.spawn(at, 0.5 + Math.random() * 0.8, hot ? 0.03 : 0.045, 0, 1, hot ? 1 : 0);
      p.velocity.set(spread(13), 3 + Math.random() * 10, spread(13));
      p.gravity = 9.8;
      p.drag = 0.4;
      if (hot) p.color.setRGB(10, 4.6, 1.2);
      else p.color.setRGB(0.12, 0.1, 0.08);
    }
    if (y - floor > 1.2) return; // went off in the air
    this.scorch(x, floor, z);
  }

  private scorch(x: number, floor: number, z: number): void {
    this.matrix.compose(new THREE.Vector3(x, floor + 0.015, z), this.turn.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, Math.random() * 6)), this.one);
    this.scorches.setMatrixAt(this.nextScorch, this.matrix);
    this.nextScorch = (this.nextScorch + 1) % SCORCHES;
    this.scorches.count = Math.max(this.scorches.count, this.nextScorch || SCORCHES);
    this.scorches.instanceMatrix.needsUpdate = true;
  }

  update(dt: number): void {
    this.moveParticles(dt);
    this.moveCases(dt);
    this.moveTracers(dt);
  }

  dispose(): void {
    for (const mesh of [this.holes, this.scorches, this.caseMesh, this.tracerMesh, this.cloud]) {
      mesh.geometry.dispose();
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.map?.dispose();
      material.dispose();
      if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
    }
    this.group.removeFromParent();
  }

  private hole(at: THREE.Vector3, out: THREE.Vector3, surface: Surface, weight: number): void {
    const size = (surface === 'ground' ? 0.8 : 1) * (0.75 + Math.random() * 0.5) * (0.6 + weight * 0.4);
    this.turn.setFromUnitVectors(new THREE.Vector3(0, 0, 1), out).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.random() * 6));
    this.matrix.compose(at, this.turn, new THREE.Vector3(size, size, size));
    this.holes.setMatrixAt(this.nextHole, this.matrix);
    this.nextHole = (this.nextHole + 1) % HOLES;
    this.holes.count = Math.max(this.holes.count, this.nextHole || HOLES);
    this.holes.instanceMatrix.needsUpdate = true;
  }

  private spawn(at: THREE.Vector3, life: number, size: number, grow: number, alpha: number, glow: number): Particle {
    const p = this.particles[this.nextParticle]!;
    this.nextParticle = (this.nextParticle + 1) % PARTICLES;
    p.at.copy(at);
    p.velocity.set(0, 0, 0);
    Object.assign(p, { age: 0, life, size, grow, alpha, glow, drag: 0, gravity: 0, turn: Math.random() * 6, spin: spread(0.7), seed: Math.random() * 50 });
    return p;
  }

  private moveParticles(dt: number): void {
    const { geometry } = this.cloud;
    const [place, look, tint] = ['place', 'look', 'tint'].map((n) => geometry.getAttribute(n) as THREE.InstancedBufferAttribute) as [THREE.InstancedBufferAttribute, THREE.InstancedBufferAttribute, THREE.InstancedBufferAttribute];
    let count = 0;
    for (const p of this.particles) {
      if (p.age >= p.life) continue;
      p.age += dt;
      if (p.age >= p.life) continue;
      p.velocity.multiplyScalar(Math.exp(-p.drag * dt));
      p.velocity.y -= p.gravity * dt;
      p.at.addScaledVector(p.velocity, dt);
      p.size += p.grow * dt;
      p.turn += p.spin * dt;
      const left = 1 - p.age / p.life;
      place.setXYZW(count, p.at.x, p.at.y, p.at.z, p.size);
      look.setXYZW(count, p.turn, p.alpha * Math.min(1, left * 1.6) * Math.min(1, p.age * 30 + 0.3), p.glow, p.grow === 0 ? -1 : p.seed);
      tint.setXYZ(count, p.color.r, p.color.g, p.color.b);
      count++;
    }
    geometry.instanceCount = count;
    this.cloud.visible = count > 0;
    if (count > 0) for (const a of [place, look, tint]) a.needsUpdate = true;
  }

  private moveCases(dt: number): void {
    let moved = false;
    this.cases.forEach((c, i) => {
      if (c.age > 3) return;
      moved = true;
      c.age += dt;
      c.velocity.y -= 9.8 * dt;
      c.at.addScaledVector(c.velocity, dt);
      if (c.at.y < c.floor + 0.008) {
        c.at.y = c.floor + 0.008;
        c.velocity.set(c.velocity.x * 0.5, Math.abs(c.velocity.y) * 0.32, c.velocity.z * 0.5);
        c.spin.multiplyScalar(0.45);
        if (c.velocity.length() < 0.25) c.age = 4;
      }
      c.turn.set(c.turn.x + c.spin.x * dt, c.turn.y + c.spin.y * dt, c.turn.z + c.spin.z * dt);
      if (c.age > 3) c.turn.set(0, c.turn.y, 0); // lies flat
      this.matrix.compose(c.at, this.turn.setFromEuler(c.turn), this.one);
      this.caseMesh.setMatrixAt(i, this.matrix);
    });
    this.caseMesh.count = this.cases.length;
    if (moved) this.caseMesh.instanceMatrix.needsUpdate = true;
  }

  private moveTracers(dt: number): void {
    let count = 0;
    for (const t of this.tracers) {
      if (t.age >= t.life) continue;
      t.age += dt;
      const way = t.to.clone().sub(t.from);
      const length = way.length();
      const [head, tail] = [Math.min(1, t.age / t.life + 0.12), Math.max(0, t.age / t.life - 0.1)];
      if (head <= tail) continue;
      const middle = t.from.clone().addScaledVector(way, (head + tail) / 2);
      this.matrix.compose(middle, this.turn.setFromUnitVectors(UP, way.divideScalar(length)), new THREE.Vector3(0.012, length * (head - tail), 0.012));
      this.tracerMesh.setMatrixAt(count++, this.matrix);
    }
    this.tracerMesh.count = count;
    if (count) this.tracerMesh.instanceMatrix.needsUpdate = true;
  }
}

/** All smoke, dust and sparks in one draw: flat pieces that always face the eye. */
function buildCloud(): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [name, size] of [['place', 4], ['look', 4], ['tint', 3]] as const) {
    geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(PARTICLES * size), size).setUsage(THREE.DynamicDrawUsage));
  }
  geometry.instanceCount = 0;
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, uniforms: { uLight: { value: 1 } },
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `
      attribute vec4 place, look; attribute vec3 tint; varying vec2 vAt; varying vec4 vLook; varying vec3 vTint;
      void main() {
        vAt = position.xy; vLook = look; vTint = tint;
        float s = sin(look.x), c = cos(look.x);
        vec4 eye = viewMatrix * vec4(place.xyz, 1.0);
        eye.xy += mat2(c, s, -s, c) * position.xy * place.w;
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: `
      varying vec2 vAt; varying vec4 vLook; varying vec3 vTint; uniform float uLight;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float r = length(vAt);
        if (r > 1.0) discard;
        float cover = 1.0 - smoothstep(0.55, 1.0, r), shade = 1.0;
        if (vLook.w >= 0.0) {
          vec2 p = vAt * 1.7 + vLook.w;
          float n = noise(p) * 0.55 + noise(p * 2.3) * 0.3 + noise(p * 5.1) * 0.15;
          cover = smoothstep(0.0, 0.55, (1.0 - r) * 1.15 - (1.0 - n) * 0.62 + 0.12);
          shade = 0.62 + n * 0.62;
        }
        float a = cover * vLook.y;
        gl_FragColor = vec4(vTint * mix(uLight, 1.0, vLook.z) * shade * a, a * (1.0 - vLook.z));
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  mesh.visible = false;
  return mesh;
}

function holeTexture(): THREE.Texture {
  return canvasTexture(128, (c) => {
    // Chipped plaster around a dark hole.
    const ring = (radius: number, rough: number, fill: string) => {
      c.beginPath();
      for (let i = 0; i <= 22; i++) {
        const r = radius * (1 + Math.sin(i * 7.3) * rough + Math.sin(i * 3.1) * rough * 0.7);
        c.lineTo(64 + Math.cos((i / 22) * Math.PI * 2) * r, 64 + Math.sin((i / 22) * Math.PI * 2) * r);
      }
      c.fillStyle = fill;
      c.fill();
    };
    ring(40, 0.2, 'rgb(150 142 130 / 45%)');
    ring(28, 0.18, 'rgb(112 104 94 / 85%)');
    ring(17, 0.12, '#2c2824');
    ring(11, 0.08, '#070605');
  });
}

function scorchTexture(): THREE.Texture {
  return canvasTexture(256, (c) => {
    const glow = c.createRadialGradient(128, 128, 8, 128, 128, 120);
    glow.addColorStop(0, 'rgb(10 9 8 / 90%)');
    glow.addColorStop(0.35, 'rgb(18 16 14 / 66%)');
    glow.addColorStop(1, 'rgb(30 26 22 / 0%)');
    c.fillStyle = glow;
    c.fillRect(0, 0, 256, 256);
    c.strokeStyle = 'rgb(8 7 6 / 30%)';
    for (let i = 0; i < 70; i++) {
      const a = i * 2.4;
      c.lineWidth = 1 + (i % 4);
      c.beginPath();
      c.moveTo(128 + Math.cos(a) * 24, 128 + Math.sin(a) * 24);
      c.lineTo(128 + Math.cos(a) * (60 + ((i * 29) % 55)), 128 + Math.sin(a) * (60 + ((i * 29) % 55)));
      c.stroke();
    }
  });
}
