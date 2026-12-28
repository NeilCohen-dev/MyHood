import * as THREE from 'three';
import { NIGHT } from '../config/times.ts';

/** A clear night: stars, a soft band of light over the town, and the moon where the moonlight comes from. */
export function nightSky(): THREE.Texture {
  const [w, h] = [4096, 2048];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const c = canvas.getContext('2d')!;
  const sky = c.createLinearGradient(0, 0, 0, h);
  for (const [at, tone] of [[0, '#060b18'], [0.3, '#0b1426'], [0.44, '#182338'], [0.5, '#332f38'], [0.505, '#14161a'], [1, '#0d0e10']] as const) sky.addColorStop(at, tone);
  c.fillStyle = sky;
  c.fillRect(0, 0, w, h);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2600; i++) {
    const v = random() ** 0.8 * 0.47;
    const bright = random() ** 7;
    c.globalAlpha = (0.18 + 0.82 * bright) * Math.min(1, (0.49 - v) * 7);
    c.fillStyle = ['#ffffff', '#cfdcff', '#ffe9cf'][Math.floor(random() * 3)]!;
    const size = 0.55 + bright * 1;
    // Near the top of the picture a dot covers a thin slice of sky, so it is drawn wider.
    c.beginPath();
    c.ellipse(random() * w, v * h, size / Math.max(0.15, Math.sin(v * Math.PI)), size, 0, 0, Math.PI * 2);
    c.fill();
  }
  c.globalAlpha = 1;
  const [x, y, z] = new THREE.Vector3(...NIGHT.moon.towards).normalize().toArray();
  const [mx, my] = [(Math.atan2(z, x) / (Math.PI * 2) + 0.5) * w, (0.5 - Math.asin(y) / Math.PI) * h];
  const wide = 1 / Math.cos(Math.asin(y));
  const round = (r: number, fill: string | CanvasGradient) => {
    c.save();
    c.translate(mx, my);
    c.scale(wide, 1);
    c.fillStyle = fill;
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fill();
    c.restore();
  };
  const halo = c.createRadialGradient(0, 0, 8, 0, 0, 180);
  halo.addColorStop(0, 'rgb(190 208 255 / 55%)');
  halo.addColorStop(0.2, 'rgb(150 175 235 / 16%)');
  halo.addColorStop(1, 'rgb(120 150 220 / 0%)');
  round(180, halo);
  round(15, '#fffaf0');
  for (const [dx, dy, r] of [[-4, -4, 4.4], [4.5, 2, 3.2], [-2, 6.2, 2.6]] as const) {
    c.fillStyle = 'rgb(176 182 196 / 55%)';
    c.beginPath();
    c.ellipse(mx + dx * wide, my + dy, r * wide, r, 0, 0, Math.PI * 2);
    c.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
}
