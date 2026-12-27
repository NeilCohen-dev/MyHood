import * as THREE from 'three';
import { HANDS } from '../config/gameConfig.ts';
import { canvasTexture } from './canvasTextures.ts';

/** The fire in front of a barrel. Lives in the space of the weapon it belongs to. */
export class MuzzleFlash {
  readonly group = new THREE.Group();
  private left = 0;

  /** `patch` may change the material, as for things drawn close to the eye. */
  constructor(patch: <T extends THREE.Material>(material: T) => T = (m) => m) {
    // Burning gas: many soft tongues laid over each other, without a hard edge anywhere.
    const tongue = (c: CanvasRenderingContext2D, x: number, y: number, angle: number, length: number, width: number, strength: number) => {
      c.save();
      c.translate(x, y);
      c.rotate(angle);
      c.scale(length, width);
      const glow = c.createRadialGradient(0.35, 0, 0, 0.5, 0, 0.5);
      glow.addColorStop(0, `rgb(255 214 150 / ${strength}%)`);
      glow.addColorStop(0.35, `rgb(226 128 50 / ${strength * 0.5}%)`);
      glow.addColorStop(1, 'rgb(90 30 5 / 0%)');
      c.fillStyle = glow;
      c.fillRect(0, -0.5, 1, 1);
      c.restore();
    };
    const star = canvasTexture(128, (c) => {
      c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 9; i++) tongue(c, 64, 64, i * 2.4 + Math.sin(i * 5) * 0.4, 34 + ((i * 41) % 28), 13 + ((i * 17) % 9), 46);
      for (const [r, a] of [[46, 34], [24, 80]] as const) {
        const core = c.createRadialGradient(64, 64, 0, 64, 64, r);
        core.addColorStop(0, `rgb(255 236 196 / ${a}%)`);
        core.addColorStop(1, 'rgb(160 70 20 / 0%)');
        c.fillStyle = core;
        c.fillRect(0, 0, 128, 128);
      }
    });
    const jet = canvasTexture(128, (c) => {
      c.globalCompositeOperation = 'lighter';
      for (const [off, length, width, strength] of [[0, 126, 46, 70], [-5, 96, 30, 60], [6, 104, 26, 55], [0, 60, 34, 90]] as const) tongue(c, 64 + off, 126, -Math.PI / 2, length, width, strength);
    });
    const material = (map: THREE.Texture) => patch(new THREE.MeshBasicMaterial({ map, color: new THREE.Color(7, 5.6, 4.4), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    const [front, side] = [material(star), material(jet)];
    this.group.add(new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), front));
    for (const turn of [0, Math.PI / 3, (Math.PI * 2) / 3]) {
      this.group.add(new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.2).translate(0, 0.1, 0).rotateX(-Math.PI / 2).rotateZ(turn), side));
    }
    this.group.visible = false;
  }

  fire(): void {
    this.left = HANDS.flashSeconds;
    this.group.rotation.z = Math.random() * Math.PI * 2;
    this.group.scale.setScalar(0.8 + Math.random() * 0.5);
  }

  update(at: readonly [number, number, number], dt: number): void {
    this.left -= dt;
    this.group.visible = this.left > 0;
    this.group.position.set(...at);
  }

  dispose(): void {
    for (const child of this.group.children) {
      const { geometry, material } = child as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
      geometry.dispose();
      material.map?.dispose();
      material.dispose();
    }
  }
}
