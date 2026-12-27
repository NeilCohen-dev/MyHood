import * as THREE from 'three';

/** Shop sign with slightly faded paint. */
export function signTexture(text: string, ground: string, ink: string, aspect: number): THREE.Texture {
  const canvas = document.createElement('canvas');
  const width = Math.round(176 * aspect);
  canvas.width = width;
  canvas.height = 176;
  const c = canvas.getContext('2d')!;
  c.fillStyle = ground;
  c.fillRect(0, 0, width, 176);
  c.fillStyle = ink;
  c.font = '900 120px Arial, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.direction = 'rtl';
  c.fillText(text, width / 2, 94, width * 0.92);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Draws text to a canvas. Names never pass through HTML, so they cannot inject markup. */
export function textTexture(text: string): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#1f5fa8';
  c.fillRect(0, 0, 512, 128);
  c.strokeStyle = '#fff';
  c.lineWidth = 8;
  c.strokeRect(8, 8, 496, 112);
  c.fillStyle = '#fff';
  c.font = '700 62px Arial, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.direction = 'rtl';
  c.fillText(text, 256, 68, 460);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
