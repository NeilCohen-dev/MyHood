import * as THREE from 'three';
import { DIALS } from '../config/cabin.ts';
import { canvasTexture } from './canvasTextures.ts';

const START = Math.PI * 1.25;
/** Direction of a value on a dial, `part` from 0 to 1; zero is at the lower left and it runs clockwise. */
const angleAt = (part: number) => START - DIALS.sweep * part;
const FACE = 512;

/** Thousands of turns a minute that go with a speed in km/h. */
export function engineTurns(kmh: number): number {
  const speed = Math.abs(kmh);
  const gear = DIALS.gears.findIndex((top) => speed < top);
  const top = DIALS.gears[gear < 0 ? DIALS.gears.length - 1 : gear]!;
  return Math.max(DIALS.idleTurns, (speed / top) * DIALS.shiftTurns);
}

/** Black face with white figures, as printed on a real instrument. */
function face(top: number, step: number, unit: string, red = Infinity): THREE.Texture {
  return canvasTexture(FACE, (c) => {
    const m = FACE / 2;
    const ground = c.createRadialGradient(m, m, 20, m, m, m);
    for (const [at, tone] of [[0, '#17191c'], [0.7, '#0d0e10'], [1, '#050506']] as const) ground.addColorStop(at, tone);
    c.fillStyle = ground;
    c.fillRect(0, 0, FACE, FACE);
    c.translate(m, m);
    const steps = Math.round(top / step);
    const tick = (part: number, from: number, to: number, width: number, colour: string) => {
      const a = angleAt(part);
      c.beginPath();
      c.moveTo(Math.cos(a) * from, -Math.sin(a) * from);
      c.lineTo(Math.cos(a) * to, -Math.sin(a) * to);
      c.lineWidth = width;
      c.strokeStyle = colour;
      c.stroke();
    };
    if (red < top) {
      c.beginPath();
      c.arc(0, 0, 226, -angleAt(red / top), -angleAt(1));
      c.lineWidth = 16;
      c.strokeStyle = '#c0251c';
      c.stroke();
    }
    for (let i = 0; i <= steps * 5; i++) {
      const part = i / (steps * 5);
      const big = i % 5 === 0;
      tick(part, big ? 200 : 216, 236, big ? 6 : 2.5, part * top >= red ? '#ff5a48' : '#eceef0');
    }
    c.fillStyle = '#f2f3f4';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `600 ${top > 20 ? 34 : 48}px Arial, sans-serif`;
    for (let i = 0; i <= steps; i++) {
      const a = angleAt(i / steps);
      c.fillText(String(i * step), Math.cos(a) * 164, -Math.sin(a) * 164);
    }
    c.fillStyle = '#a9adb1';
    c.font = '500 26px Arial, sans-serif';
    c.fillText(unit, 0, 112);
  });
}

const lit = (map: THREE.Texture, glow: number) => new THREE.MeshStandardMaterial({ color: 0xffffff, map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: glow, roughness: 0.6 });

/** A flat round or square picture seen from the driver's seat, standing where a piece of the cabin was. */
export interface Plane { centre: THREE.Vector3; facing: THREE.Quaternion; width: number; height: number }

/** Finds the plane of a flat piece and how it is turned towards the driver. */
export function planeOf(positions: readonly THREE.Vector3[], normal: THREE.Vector3): Plane {
  const right = new THREE.Vector3(1, 0, 0).addScaledVector(normal, -normal.x).normalize();
  const up = normal.clone().cross(right);
  const box = new THREE.Box2();
  const flat = new THREE.Vector2();
  let depth = -Infinity;
  for (const p of positions) {
    box.expandByPoint(flat.set(p.dot(right), p.dot(up)));
    depth = Math.max(depth, p.dot(normal));
  }
  const [middle, size] = [box.getCenter(new THREE.Vector2()), box.getSize(new THREE.Vector2())];
  return {
    centre: right.clone().multiplyScalar(middle.x).addScaledVector(up, middle.y).addScaledVector(normal, depth),
    facing: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, normal)),
    width: size.x, height: size.y,
  };
}

function needle(radius: number): THREE.Mesh {
  const shape = new THREE.Shape([[-0.04, -0.08], [0.04, -0.08], [0.016, 0.82], [-0.016, 0.82]].map(([x, y]) => new THREE.Vector2(x! * radius, y! * radius)));
  return new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: 0xe23b1e, emissive: 0xff3a1a, emissiveIntensity: 0.7, roughness: 0.5 }));
}

/** The two instruments with their moving needles, and the small display between them. */
export class Dials {
  readonly group = new THREE.Group();
  private readonly turnsNeedle: THREE.Mesh;
  private readonly speedNeedle: THREE.Mesh;
  private readonly display: CanvasRenderingContext2D;
  private readonly displayTexture: THREE.CanvasTexture;
  private written = '';
  private turns: number = DIALS.idleTurns;
  private speed = 0;

  constructor(left: Plane, right: Plane) {
    this.turnsNeedle = this.dial(left, face(DIALS.topTurns, 1, 'x1000 r/min', DIALS.redTurns));
    this.speedNeedle = this.dial(right, face(DIALS.topSpeed, 20, 'km/h'));
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [192, 288];
    this.display = canvas.getContext('2d')!;
    this.displayTexture = new THREE.CanvasTexture(canvas);
    this.displayTexture.colorSpace = THREE.SRGBColorSpace;
    const gap = left.centre.distanceTo(right.centre) - (left.width + right.width) / 2;
    const width = gap * 0.62;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(width, width * 1.5), lit(this.displayTexture, 0.8));
    board.position.copy(left.centre).lerp(right.centre, 0.5).add(new THREE.Vector3(0, 0, 0.006).applyQuaternion(left.facing));
    board.quaternion.copy(left.facing);
    this.group.add(board);
    this.write('P', 0);
  }

  update(speed: number, dt: number): void {
    const kmh = Math.abs(speed) * 3.6;
    const follow = 1 - Math.exp(-DIALS.follow * dt);
    this.speed += (kmh - this.speed) * follow;
    this.turns += (engineTurns(kmh) - this.turns) * follow;
    this.speedNeedle.rotation.z = angleAt(Math.min(1, this.speed / DIALS.topSpeed)) - Math.PI / 2;
    this.turnsNeedle.rotation.z = angleAt(Math.min(1, this.turns / DIALS.topTurns)) - Math.PI / 2;
    this.write(speed < -0.1 ? 'R' : kmh < 0.5 ? 'P' : 'D', Math.round(kmh));
  }

  /** Pictures belong to the materials that the cockpit frees; the canvas is freed here. */
  dispose(): void {
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) (o.material as THREE.MeshStandardMaterial).map?.dispose(); });
  }

  private dial({ centre, facing, width }: Plane, map: THREE.Texture): THREE.Mesh {
    const radius = width / 2;
    const holder = new THREE.Group();
    holder.position.copy(centre);
    holder.quaternion.copy(facing);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(radius * 1.02, 48).translate(0, 0, 0.001), lit(map, 0.55));
    const hand = needle(radius);
    hand.position.z = 0.004;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.13, radius * 0.15, 0.004, 24).rotateX(Math.PI / 2).translate(0, 0, 0.005), new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.3 }));
    holder.add(disc, hand, cap);
    this.group.add(holder);
    return hand;
  }

  /** Drawn again only when what it says changes. */
  private write(gear: string, kmh: number): void {
    const text = `${gear}${kmh}`;
    if (text === this.written) return;
    this.written = text;
    const c = this.display;
    c.fillStyle = '#07090c';
    c.fillRect(0, 0, 192, 288);
    c.textAlign = 'center';
    c.fillStyle = '#f4f6f8';
    c.font = '600 92px Arial, sans-serif';
    c.fillText(String(kmh), 96, 128);
    c.font = '500 26px Arial, sans-serif';
    c.fillStyle = '#9aa3ab';
    c.fillText('km/h', 96, 162);
    c.fillStyle = '#2c3238';
    c.fillRect(24, 186, 144, 2);
    ['P', 'R', 'N', 'D'].forEach((g, i) => {
      c.fillStyle = g === gear ? '#ffffff' : '#525a62';
      c.font = `${g === gear ? 700 : 500} ${g === gear ? 44 : 32}px Arial, sans-serif`;
      c.fillText(g, 36 + i * 40, 240);
    });
    this.displayTexture.needsUpdate = true;
  }
}

/** Home page of the screen in the middle of the dashboard. */
export function homeScreen(): THREE.Texture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [768, 432];
  const c = canvas.getContext('2d')!;
  const back = c.createLinearGradient(0, 0, 768, 432);
  back.addColorStop(0, '#14202e');
  back.addColorStop(1, '#080c12');
  c.fillStyle = back;
  c.fillRect(0, 0, 768, 432);
  c.textAlign = 'center';
  c.direction = 'ltr';
  c.fillStyle = '#f0f3f6';
  c.font = '300 92px Arial, sans-serif';
  c.fillText(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), 384, 130);
  ([['Maps', '#2f7fd6'], ['Radio', '#d2632c'], ['Phone', '#2f9e58'], ['Settings', '#6b7480']] as const).forEach(([name, colour], i) => {
    const x = 114 + i * 180;
    c.fillStyle = colour;
    c.beginPath();
    c.roundRect(x - 58, 196, 116, 116, 24);
    c.fill();
    c.strokeStyle = c.fillStyle = '#ffffff';
    c.lineWidth = 8;
    c.lineCap = c.lineJoin = 'round';
    c.beginPath();
    if (i === 0) for (const [dx, dy] of [[0, -32], [26, 28], [0, 14], [-26, 28], [0, -32]] as const) c.lineTo(x + dx, 254 + dy);
    if (i === 1) for (const [dx, h] of [[-30, 14], [-10, 32], [10, 22], [30, 36]] as const) { c.moveTo(x + dx, 254 - h); c.lineTo(x + dx, 254 + h); }
    if (i === 2) { c.moveTo(x - 24, 230); c.quadraticCurveTo(x - 20, 274, x + 24, 280); }
    if (i === 3) for (const dy of [-22, 0, 22]) { c.moveTo(x - 28, 254 + dy); c.lineTo(x + 28, 254 + dy); }
    c.stroke();
    c.fillStyle = '#c9d0d7';
    c.font = '500 30px Arial, sans-serif';
    c.fillText(name, x, 360);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export const pictureOn = (plane: Plane, map: THREE.Texture, glow: number): THREE.Mesh => {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(plane.width, plane.height).translate(0, 0, 0.0015), lit(map, glow));
  mesh.position.copy(plane.centre);
  mesh.quaternion.copy(plane.facing);
  return mesh;
};
