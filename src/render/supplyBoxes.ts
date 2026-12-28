import * as THREE from 'three';
import type { SupplyKind } from '../config/supplies.ts';
import type { Supply } from '../sim/supplies.ts';
import { canvasTexture } from './canvasTextures.ts';
import { box, joined, piece, pipe } from './parts.ts';

const SEEN_FROM = 90;
/** Colour of the case, of its marking, and of the light around it. */
const LOOKS: Readonly<Record<SupplyKind, readonly [body: number, mark: number, glow: readonly [number, number, number]]>> = {
  medkit: [0x1d7a45, 0xf2f1ea, [0.5, 1.5, 0.8]],
  double: [0x3d4030, 0xd8a21f, [2.4, 1.5, 0.4]],
  ammo: [0x3d4030, 0x4a93c9, [0.5, 1.3, 2.6]],
  nuke: [0x3d4030, 0xc42f22, [2.8, 0.6, 0.4]],
};

/** A first-aid case, or a steel ammunition box with a coloured band. */
function shape(kind: SupplyKind): THREE.BufferGeometry {
  const [body, mark] = LOOKS[kind];
  if (kind === 'medkit') {
    return joined([
      piece(box(0.44, 0.3, 0.15), body, [0, 0.15, 0]), piece(box(0.45, 0.012, 0.16), 0x12351f, [0, 0.17, 0]),
      ...[1, -1].flatMap((s) => [piece(box(0.17, 0.05, 0.006), mark, [0, 0.15, s * 0.078]), piece(box(0.05, 0.17, 0.007), mark, [0, 0.15, s * 0.078])]),
      piece(box(0.16, 0.02, 0.03), 0x15181a, [0, 0.35, 0]), ...[-0.07, 0.07].map((x) => piece(box(0.02, 0.05, 0.03), 0x15181a, [x, 0.32, 0])),
      ...[-0.13, 0.13].map((x) => piece(box(0.04, 0.05, 0.02), 0xb9bdbd, [x, 0.18, 0.08])),
    ]);
  }
  return joined([
    piece(box(0.32, 0.2, 0.17), body, [0, 0.1, 0]), piece(box(0.335, 0.03, 0.185), 0x2e3125, [0, 0.215, 0]),
    piece(box(0.324, 0.05, 0.174), mark, [0, 0.11, 0]),
    piece(pipe(0.17, 0.008, 6), 0x24261f, [0, 0.265, 0], [0, 0, Math.PI / 2]), ...[-0.08, 0.08].map((x) => piece(pipe(0.045, 0.008, 6), 0x24261f, [x, 0.245, 0])),
    piece(box(0.02, 0.09, 0.05), 0x24261f, [0.168, 0.18, 0]),
  ]);
}

/** First-aid kits and bonuses on the ground. */
export class SupplyBoxes {
  readonly group = new THREE.Group();
  private readonly shown = new Map<number, THREE.Group>();
  private readonly shapes = new Map<SupplyKind, { box: THREE.BufferGeometry; glow: THREE.SpriteMaterial }>();
  private readonly paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 });
  private readonly halo = canvasTexture(64, (c) => {
    const glow = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    glow.addColorStop(0, 'rgb(255 255 255 / 55%)');
    glow.addColorStop(0.35, 'rgb(255 255 255 / 16%)');
    glow.addColorStop(1, 'rgb(255 255 255 / 0%)');
    c.fillStyle = glow;
    c.fillRect(0, 0, 64, 64);
  });

  update(supplies: readonly Supply[], x: number, z: number, seconds: number): void {
    const gone = new Set(this.shown.keys());
    for (const s of supplies) {
      if (s.away > 0 || Math.hypot(s.x - x, s.z - z) > SEEN_FROM) continue;
      gone.delete(s.id);
      let node = this.shown.get(s.id);
      if (!node) this.shown.set(s.id, (node = this.build(s)));
      // Bonuses that are about to go blink.
      node.visible = s.stays === null || s.stays > 6 || s.stays % 0.6 > 0.22;
      if (s.stays !== null) node.rotation.y = seconds * 0.8;
    }
    for (const id of gone) {
      this.shown.get(id)!.removeFromParent();
      this.shown.delete(id);
    }
    for (const { glow } of this.shapes.values()) glow.opacity = 0.6 + 0.3 * Math.sin(seconds * 2.6);
  }

  private build({ kind, x, y, z, id }: Supply): THREE.Group {
    let look = this.shapes.get(kind);
    if (!look) {
      const glow = new THREE.SpriteMaterial({ map: this.halo, color: new THREE.Color(...LOOKS[kind][2]), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
      this.shapes.set(kind, (look = { box: shape(kind), glow }));
    }
    const node = new THREE.Group();
    const mesh = new THREE.Mesh(look.box, this.paint);
    mesh.castShadow = mesh.receiveShadow = true;
    const glow = new THREE.Sprite(look.glow);
    glow.position.y = 0.45;
    glow.scale.setScalar(kind === 'medkit' ? 0.95 : 1.3);
    node.add(mesh, glow);
    node.position.set(x, y, z);
    node.rotation.y = id * 1.7;
    this.group.add(node);
    return node;
  }

  dispose(): void {
    for (const { box: g, glow } of this.shapes.values()) {
      g.dispose();
      glow.dispose();
    }
    this.halo.dispose();
    this.paint.dispose();
    this.group.removeFromParent();
  }
}
